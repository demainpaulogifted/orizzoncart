/**
 * CJ supplier fulfilment: atomic submission claim, reconciliation by store
 * orderNumber, balance payment for already-created unpaid orders (payBalanceV2),
 * and CJ-confirmed payment status only.
 * Gates preserved: CJ_ALLOW_LIVE_ORDERS, CJ_ALLOW_LIVE_PAYMENTS, explicit
 * per-order approval OR connection auto-pay opt-in. Customer payment alone
 * NEVER authorizes a supplier balance deduction.
 */
import * as cjServer from '@/lib/dropshipping/cj/server';
import { quoteCjShipping, selectShippingOption, isQuoteFresh, convertedFreight, type FreightOption } from '@/lib/dropshipping/freight';
import { getExchangeRateSnapshot } from '@/lib/currency/exchange-rate';
import { computeItemCostSnapshot } from '@/lib/dropshipping/pricing';
import { readCjSettings, filterPermittedOptions } from '@/lib/dropshipping/shipping-settings';
import { buildCjOrderUpdate } from '@/lib/dropshipping/order-sync';
import { runMultiParcelFulfillment } from '@/lib/dropshipping/fulfillment-parcels';

export const SUPPLIER_STATUSES = ['pending','awaiting_supplier_quote','awaiting_payment_approval','submitted','supplier_paid','processing','shipped','delivered','failed','refund_required'] as const;

export function mapCjOrderStatus(cjStatus: unknown): string | null {
  const s = String(cjStatus || '').toUpperCase();
  if (['CREATED', 'IN_CART'].includes(s)) return 'submitted';
  if (s === 'UNPAID') return 'awaiting_payment_approval';
  if (s === 'UNSHIPPED') return 'processing';
  if (s === 'SHIPPED') return 'shipped';
  if (s === 'DELIVERED') return 'delivered';
  if (s === 'CANCELLED') return 'refund_required';
  return null;
}

export function isCjPaidStatus(cjStatus: unknown): boolean {
  return ['UNSHIPPED', 'SHIPPED', 'DELIVERED'].includes(String(cjStatus || '').toUpperCase());
}

export function decidePaymentAuthorization(input: { approveSupplierPayment?: boolean; autoPayEnabled?: boolean; sandbox: boolean; livePaymentsEnv: boolean }):
  { authorized: boolean; reason: string; source: 'one_time_approval' | 'connection_auto_pay' | null } {
  if (input.sandbox) return { authorized: false, reason: 'Sandbox order - CJ simulates payment automatically; no balance is touched.', source: null };
  if (!input.livePaymentsEnv) return { authorized: false, reason: 'Live supplier payment is disabled (CJ_ALLOW_LIVE_PAYMENTS is not true). Pay manually in My CJ, then verify.', source: null };
  if (input.approveSupplierPayment === true) return { authorized: true, reason: "Merchant explicitly approved this order's supplier payment.", source: 'one_time_approval' };
  if (input.autoPayEnabled === true) return { authorized: true, reason: 'Merchant enabled automatic supplier payment for this connection.', source: 'connection_auto_pay' };
  return { authorized: false, reason: 'Awaiting merchant supplier-payment approval.', source: null };
}

export interface FulfillmentDeps {
  fetchDetail: typeof cjServer.fetchCjProductDetail;
  createOrder: typeof cjServer.createCjOrder;
  addCart: typeof cjServer.addCjOrderToCart;
  listOrders: typeof cjServer.listCjOrders;
  payBalance: typeof cjServer.payCjOrderBalance;
  findByNumber: typeof cjServer.findCjOrderByStoreNumber;
  quote: typeof quoteCjShipping;
  fx: typeof getExchangeRateSnapshot;
}
const realDeps: FulfillmentDeps = {
  fetchDetail: cjServer.fetchCjProductDetail, createOrder: cjServer.createCjOrder,
  addCart: cjServer.addCjOrderToCart, listOrders: cjServer.listCjOrders,
  payBalance: cjServer.payCjOrderBalance, findByNumber: cjServer.findCjOrderByStoreNumber,
  quote: quoteCjShipping, fx: getExchangeRateSnapshot,
};

const CLAIM_STALE_MS = 10 * 60_000;

/** Atomic row-level claim: only ONE concurrent request can create the CJ order. */
async function claimSubmission(admin: any, orderId: string, merchantId: string): Promise<boolean> {
  const staleCutoff = new Date(Date.now() - CLAIM_STALE_MS).toISOString();
  const { data } = await admin.from('orders')
    .update({ supplier_submission_claimed_at: new Date().toISOString() })
    .eq('id', orderId).eq('merchant_id', merchantId)
    .is('supplier_order_id', null)
    .or(`supplier_submission_claimed_at.is.null,supplier_submission_claimed_at.lt.${staleCutoff}`)
    .select('id').maybeSingle();
  return !!data;
}

export async function runFulfillment(admin: any, input: {
  order: any; items: any[]; merchant: any; connection: any; token: string;
  approveSupplierPayment?: boolean;
}, deps: FulfillmentDeps = realDeps): Promise<{ status: number; body: any }> {
  const { order, merchant, connection, token } = input;
  const sandbox = cjServer.sandboxOrders();
  const save = async (fields: any) => { await admin.from('orders').update(fields).eq('id', order.id).eq('merchant_id', merchant.id); };

  if (order.payment_status !== 'paid') {
    return { status: 409, body: { error: 'Customer payment has not been verified yet.', code: 'CUSTOMER_PAYMENT_NOT_VERIFIED' } };
  }
  const address = order.shipping_address || {};
  if (String(address.shipping_method || '').toUpperCase() === 'PICKUP') {
    return { status: 409, body: { error: 'Pickup orders cannot be dropshipped.', code: 'PICKUP_NOT_DROPSHIPPABLE' } };
  }
  // CJ items are marked by cj_vid at checkout (the supplier column is not persisted
  // on order_items). Accept either so paid CJ orders are never misread as NO_CJ_ITEMS.
  const cjItems = (input.items || []).filter((i: any) =>
    i.supplier === 'cj' || (i.cj_vid && String(i.cj_vid).trim() !== '')
  );
  if (!cjItems.length) return { status: 409, body: { error: 'No CJ items on this order.', code: 'NO_CJ_ITEMS' } };
  for (const item of cjItems) {
    if (!item.cj_vid || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 1) {
      return { status: 422, body: { error: 'A CJ variant ID or quantity is missing on an order item.', code: 'CJ_VARIANT_NOT_VERIFIED' } };
    }
  }
  if (!address.address_line1 || !address.city || !(order.shipping_country_code || merchant.country_code)) {
    return { status: 422, body: { error: 'Customer delivery address is incomplete.', code: 'ADDRESS_INCOMPLETE' } };
  }

  const settings = readCjSettings(connection);
  const auth = decidePaymentAuthorization({
    approveSupplierPayment: input.approveSupplierPayment,
    autoPayEnabled: settings.autoPayEnabled,
    sandbox, livePaymentsEnv: cjServer.livePaymentsAllowed(),
  });

  // Phase 2: route multi-parcel orders to per-parcel fulfillment.
  const _selectedParcels: any[] = Array.isArray(order.supplier_shipping_quote?.selectedParcels) ? order.supplier_shipping_quote.selectedParcels : [];
  if (_selectedParcels.length > 1) {
    return runMultiParcelFulfillment(admin, { order, items: cjItems, merchant, connection, token, approveSupplierPayment: input.approveSupplierPayment, settings, auth });
  }

  try {
    // 1) Verify product/VID/inventory against CJ right now + backfill cost snapshots.
    const productIds = [...new Set(cjItems.map((i: any) => i.product_id))];
    const { data: products } = await admin.from('products').select('id, supplier_product_id, variants').in('id', productIds);
    const detailCache = new Map<string, any>();
    for (const item of cjItems) {
      const product = (products || []).find((p: any) => p.id === item.product_id);
      if (!product?.supplier_product_id) throw Object.assign(new Error('CJ product link missing.'), { code: 'CJ_PRODUCT_MISSING' });
      if (!detailCache.has(product.supplier_product_id)) detailCache.set(product.supplier_product_id, await deps.fetchDetail(product.supplier_product_id, token));
      const detail = detailCache.get(product.supplier_product_id);
      const variants = Array.isArray(detail?.stanProducts) ? detail.stanProducts : Array.isArray(detail?.variants) ? detail.variants : [];
      const live = variants.find((v: any) => String(v.id || v.vid) === String(item.cj_vid));
      if (!live) throw Object.assign(new Error(`CJ variant ${item.cj_vid} no longer exists.`), { code: 'CJ_VARIANT_NOT_VERIFIED' });
      const stock = Number(live.totalInventory ?? live.inventory ?? Infinity);
      if (Number.isFinite(stock) && stock < Number(item.quantity)) throw Object.assign(new Error(`Insufficient CJ inventory for ${item.cj_vid}.`), { code: 'CJ_INVENTORY_INSUFFICIENT' });

      if (item.supplier_unit_cost_usd == null || item.supplier_cost_order_currency == null || item.cost_status === 'pending_fx') {
        const unitUsd = Number(live.sellprice ?? live.variantSellPrice ?? NaN);
        const fx = await deps.fx(admin, String(order.currency_code || order.currency || merchant.currency_code || '').toUpperCase());
        const snap = computeItemCostSnapshot(Number.isFinite(unitUsd) && unitUsd > 0 ? unitUsd : null, Number(item.quantity), fx?.rate ?? null);
        await admin.from('order_items').update({
          cj_vid: item.cj_vid,
          supplier_unit_cost_usd: snap.lineCostUSD != null ? unitUsd : null,
          supplier_currency: 'USD',
          supplier_cost_order_currency: snap.lineCostStore,
          exchange_rate: fx?.rate ?? null, exchange_rate_provider: fx?.provider ?? null, exchange_rate_fetched_at: fx?.fetched_at ?? null,
          supplier_cost_recorded_at: new Date().toISOString(),
          cost_status: snap.lineCostStore != null ? 'verified_at_fulfilment' : 'unresolved',
        }).eq('id', item.id);
        item.supplier_unit_cost_usd = unitUsd; item.supplier_cost_order_currency = snap.lineCostStore; item.cost_status = snap.lineCostStore != null ? 'verified_at_fulfilment' : 'unresolved';
        if (fx && !order.supplier_fx_snapshot) { await save({ supplier_fx_snapshot: fx }); order.supplier_fx_snapshot = fx; }
      }
    }

    // 2) Freight: reuse the customer's fresh stored selection; otherwise re-quote.
    const destination = {
      countryCode: String(order.shipping_country_code || merchant.country_code || '').toUpperCase(),
      province: String(address.state || ''), zip: String(address.zip || address.postal_code || ''), houseNumber: '',
    };
    let selected: FreightOption | null = order.supplier_shipping_quote?.selected || null;
    const storedQuoteFresh = isQuoteFresh(order.supplier_shipping_quote?.expiresAt) &&
      order.supplier_shipping_quote?.destination?.countryCode === destination.countryCode;
    const permittedStored = selected && filterPermittedOptions([selected], settings.allowedShippingMethods).length === 1;
    if (!selected || !storedQuoteFresh || !permittedStored) {
      const quote = await deps.quote(admin, {
        merchantId: merchant.id, storeCurrency: String(order.currency_code || order.currency || merchant.currency_code || '').toUpperCase(),
        items: cjItems.map((i: any) => ({ vid: i.cj_vid, quantity: Number(i.quantity), product_id: i.product_id })),
        destination, orderId: order.id,
      });
      const permitted = filterPermittedOptions(quote.options, settings.allowedShippingMethods);
      if (!permitted.length) throw Object.assign(new Error('No verified shipping option for this order.'), { code: 'NO_SHIPPING_OPTIONS' });
      const customerMethod = order.supplier_shipping_method || order.supplier_shipping_quote?.selected?.logisticName || null;
      if (customerMethod) {
        selected = permitted.find((o) => o.logisticName === customerMethod) || null;
        if (!selected) throw Object.assign(new Error('The shipping method selected at checkout is no longer available from CJ.'), { code: 'SHIPPING_METHOD_UNAVAILABLE' });
      } else {
        selected = selectShippingOption(permitted); // legacy orders without a recorded customer choice
      }
      if (!selected) throw Object.assign(new Error('No verified shipping option for this order.'), { code: 'NO_SHIPPING_OPTIONS' });
      const freightStore = convertedFreight(selected, quote.fx);
      await save({
        supplier_shipping_cost_usd: selected.totalUSD, supplier_shipping_method: selected.logisticName,
        supplier_shipping_quote: { selected, options: quote.options, fx: quote.fx, quotedAt: quote.quotedAt, expiresAt: quote.expiresAt, quoteId: quote.quoteId, destination },
        ...(freightStore != null ? { supplier_shipping_cost: freightStore } : {}),
      });
    }
    await save({ supplier_fulfillment_status: 'awaiting_supplier_quote' });

    // 3) Submit ONCE: atomic claim + reconciliation by store orderNumber.
    if (!order.supplier_order_id) {
      const claimed = await claimSubmission(admin, order.id, merchant.id);
      if (!claimed) {
        return { status: 409, body: { error: 'Another request is already submitting this order to CJ.', code: 'SUPPLIER_SUBMISSION_IN_PROGRESS' } };
      }
      try {
        // Reconcile first: CJ may have created the order before a network failure.
        const existing = await deps.findByNumber(String(order.order_number).slice(0, 50), token);
        if (existing?.orderId) {
          order.supplier_order_id = String(existing.orderId);
          await save({
            supplier_order_id: order.supplier_order_id,
            supplier_shipment_order_id: existing.shipmentOrderId ? String(existing.shipmentOrderId) : null,
            supplier_sandbox: sandbox, supplier_fulfillment_status: 'submitted',
            supplier_fulfillment_error: null, supplier_submission_claimed_at: null,
          });
        } else {
          const created = await deps.createOrder({
            orderNumber: String(order.order_number).slice(0, 50),
            shippingZip: destination.zip || undefined,
            shippingCountryCode: destination.countryCode,
            shippingCountry: String(address.country || order.shipping_country || destination.countryCode),
            shippingProvince: String(address.state || address.city || ''),
            shippingCity: String(address.city || ''),
            shippingPhone: String(order.customer_phone || ''),
            shippingCustomerName: String(order.customer_name || 'Customer'),
            shippingAddress: String(address.address_line1 || ''),
            shippingAddress2: String(address.address_line2 || ''),
            email: String(order.customer_email || ''),
            remark: `OrizzonCart order ${order.order_number}`,
            payType: auth.authorized ? 2 : 3,
            isSandbox: sandbox ? 1 : 0,
            logisticName: selected!.logisticName,
            fromCountryCode: selected!.origin,
            platform: 'Api',
            products: cjItems.map((i: any) => ({ vid: i.cj_vid, quantity: Number(i.quantity), storeLineItemId: String(i.id) })),
          }, token);
          const reasons = created?.interceptOrderReasons || [];
          if (!created?.orderId || reasons.length) {
            await save({ supplier_fulfillment_status: 'failed', supplier_submission_claimed_at: null, supplier_fulfillment_error: reasons.map((r: any) => r.message).join('; ') || 'CJ did not return an order ID.' });
            return { status: 422, body: { error: 'CJ rejected the order.', code: 'CJ_ORDER_REJECTED', reasons } };
          }
          // Save the CJ order ID IMMEDIATELY.
          order.supplier_order_id = String(created.orderId);
          await save({
            supplier_order_id: order.supplier_order_id,
            supplier_shipment_order_id: created.shipmentOrderId ? String(created.shipmentOrderId) : null,
            supplier_sandbox: sandbox, supplier_fulfillment_status: 'submitted',
            supplier_fulfillment_error: null, supplier_submission_claimed_at: null,
            ...(auth.authorized && auth.source ? {
              supplier_payment_approved_at: new Date().toISOString(),
              supplier_payment_approved_by: merchant.user_id || null,
              supplier_payment_authorization_source: auth.source,
            } : {}),
          });
          if (!auth.authorized) { try { await deps.addCart(order.supplier_order_id, token); } catch { /* may already be in cart */ } }
        }
      } catch (e: any) {
        const uncertain = e?.name === 'TimeoutError' || e?.name === 'AbortError' || /fetch failed|network|ECONNRESET|socket/i.test(String(e?.message || ''));
        if (!uncertain) {
          // Genuine failure: release the claim so a retry can proceed safely.
          await save({ supplier_submission_claimed_at: null });
        } else {
          // Uncertain: try to reconcile immediately; otherwise keep the claim so the
          // next attempt (after the stale window) reconciles by orderNumber first.
          const existing = await deps.findByNumber(String(order.order_number).slice(0, 50), token).catch(() => null);
          if (existing?.orderId) {
            order.supplier_order_id = String(existing.orderId);
            await save({ supplier_order_id: order.supplier_order_id, supplier_sandbox: sandbox, supplier_fulfillment_status: 'submitted', supplier_fulfillment_error: null, supplier_submission_claimed_at: null });
          }
        }
        throw e;
      }
    }

    // 4) Pay an ALREADY-CREATED unpaid order when authorized — never recreate it.
    let cjOrder = await deps.listOrders(order.supplier_order_id, token);
    let cjStatus = String(cjOrder?.orderStatus || cjOrder?.status || '');
    const unpaidish = ['CREATED', 'IN_CART', 'UNPAID'].includes(cjStatus.toUpperCase());
    if (auth.authorized && !sandbox && !order.supplier_paid && unpaidish) {
      await deps.payBalance(order.supplier_order_id, token);
      await save({
        supplier_payment_approved_at: order.supplier_payment_approved_at || new Date().toISOString(),
        supplier_payment_approved_by: merchant.user_id || null,
        supplier_payment_authorization_source: auth.source,
      });
      cjOrder = await deps.listOrders(order.supplier_order_id, token);
      cjStatus = String(cjOrder?.orderStatus || cjOrder?.status || '');
    }

    // 5) supplier_paid ONLY when CJ itself confirms payment.
    const fields = buildCjOrderUpdate(order, cjOrder) || {};
    const paid = fields.supplier_paid === true || order.supplier_paid === true;
    if (!paid && !fields.supplier_fulfillment_status) fields.supplier_fulfillment_status = 'awaiting_payment_approval';
    await save(fields);

    return { status: 200, body: {
      success: true, sandbox, supplierOrderId: order.supplier_order_id, cjStatus,
      supplierStatus: fields.supplier_fulfillment_status || order.supplier_fulfillment_status,
      supplierPaid: paid, paymentAuthorization: auth.reason, paymentAuthorizationSource: auth.source,
      trackingNumber: fields.supplier_tracking_number || cjOrder?.trackNumber || null,
      nextStep: paid ? 'CJ is processing/shipping. Sync tracking for updates.'
        : sandbox ? 'Sandbox order submitted (simulated payment). Sync tracking to refresh CJ status.'
        : 'Approve supplier payment here (one-time), enable automatic payment in CJ settings, or pay in My CJ and use "I paid - verify".',
    } };
  } catch (error: any) {
    await save({ supplier_fulfillment_status: 'failed', supplier_fulfillment_error: String(error?.message || error).slice(0, 500) });
    return { status: error?.code === 'NO_SHIPPING_OPTIONS' || String(error?.code || '').startsWith('CJ_') || error?.code === 'SHIPPING_METHOD_UNAVAILABLE' ? 422 : 502,
      body: { error: error?.message || 'CJ fulfilment failed.', code: error?.code || 'CJ_FULFILLMENT_ERROR' } };
  }
}