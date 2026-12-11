/**
 * CJ supplier fulfilment workflow with idempotency + payment authorization.
 * Default: CJ SANDBOX orders (isSandbox=1, simulated payment, no real charges).
 * Live orders require CJ_ALLOW_LIVE_ORDERS=true.
 * Balance payment requires explicit per-order approval OR connection opt-in,
 * AND CJ_ALLOW_LIVE_PAYMENTS=true. Supplier paid is ONLY set after CJ confirms.
 */
import * as cjServer from '@/lib/dropshipping/cj/server';
import { quoteCjShipping, selectShippingOption, isQuoteFresh, convertedFreight } from '@/lib/dropshipping/freight';
import { getExchangeRateSnapshot } from '@/lib/currency/exchange-rate';
import { computeItemCostSnapshot } from '@/lib/dropshipping/pricing';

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
  { authorized: boolean; reason: string } {
  if (input.sandbox) return { authorized: false, reason: 'Sandbox order - CJ simulates payment automatically; no balance is touched.' };
  if (!input.livePaymentsEnv) return { authorized: false, reason: 'Live supplier payment is disabled (CJ_ALLOW_LIVE_PAYMENTS is not true). Pay manually in My CJ, then verify.' };
  if (input.approveSupplierPayment === true) return { authorized: true, reason: 'Merchant explicitly approved this order\'s supplier payment.' };
  if (input.autoPayEnabled === true) return { authorized: true, reason: 'Merchant enabled automatic supplier payment for this connection.' };
  return { authorized: false, reason: 'Awaiting merchant supplier-payment approval.' };
}

export interface FulfillmentDeps {
  fetchDetail: typeof cjServer.fetchCjProductDetail;
  createOrder: typeof cjServer.createCjOrder;
  addCart: typeof cjServer.addCjOrderToCart;
  listOrders: typeof cjServer.listCjOrders;
  quote: typeof quoteCjShipping;
  fx: typeof getExchangeRateSnapshot;
}
const realDeps: FulfillmentDeps = {
  fetchDetail: cjServer.fetchCjProductDetail, createOrder: cjServer.createCjOrder,
  addCart: cjServer.addCjOrderToCart, listOrders: cjServer.listCjOrders,
  quote: quoteCjShipping, fx: getExchangeRateSnapshot,
};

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
  const cjItems = (input.items || []).filter((i: any) => i.supplier === 'cj');
  if (!cjItems.length) return { status: 409, body: { error: 'No CJ items on this order.', code: 'NO_CJ_ITEMS' } };
  for (const item of cjItems) {
    if (!item.cj_vid || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 1) {
      return { status: 422, body: { error: 'A CJ variant ID or quantity is missing on an order item.', code: 'CJ_VARIANT_NOT_VERIFIED' } };
    }
  }
  if (!address.address_line1 || !address.city || !(order.shipping_country_code || merchant.country_code)) {
    return { status: 422, body: { error: 'Customer delivery address is incomplete.', code: 'ADDRESS_INCOMPLETE' } };
  }

  try {
    // 1) Verify product/VID/inventory against CJ right now.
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

      // 2) Backfill immutable cost snapshots if the creation route didn't record them.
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

    // 3) Fresh verified freight for the actual destination (reuse only a fresh matching quote).
    const destination = {
      countryCode: String(order.shipping_country_code || merchant.country_code || '').toUpperCase(),
      province: String(address.state || ''), zip: String(address.zip || address.postal_code || ''), houseNumber: '',
    };
    let selected = order.supplier_shipping_quote?.selected || null;
    const storedQuoteFresh = isQuoteFresh(order.supplier_shipping_quote?.expiresAt) &&
      order.supplier_shipping_quote?.destination?.countryCode === destination.countryCode;
    if (!selected || !storedQuoteFresh) {
      const quote = await deps.quote(admin, {
        merchantId: merchant.id, storeCurrency: String(order.currency_code || order.currency || merchant.currency_code || '').toUpperCase(),
        items: cjItems.map((i: any) => ({ vid: i.cj_vid, quantity: Number(i.quantity), product_id: i.product_id })),
        destination,
      });
      selected = selectShippingOption(quote.options, order.supplier_shipping_method);
      if (!selected) throw Object.assign(new Error('No verified shipping option for this order.'), { code: 'NO_SHIPPING_OPTIONS' });
      const freightStore = convertedFreight(selected, quote.fx);
      await save({
        supplier_shipping_cost_usd: selected.totalUSD, supplier_shipping_method: selected.logisticName,
        supplier_shipping_quote: { selected, options: quote.options, fx: quote.fx, quotedAt: quote.quotedAt, expiresAt: quote.expiresAt, quoteId: quote.quoteId, destination },
        ...(freightStore != null ? { supplier_shipping_cost: freightStore } : {}),
      });
    }
    await save({ supplier_fulfillment_status: 'awaiting_supplier_quote' });

    // 4) Payment authorization decision (never touches balance without it).
    const auth = decidePaymentAuthorization({
      approveSupplierPayment: input.approveSupplierPayment,
      autoPayEnabled: connection?.meta?.settings?.auto_pay_enabled === true,
      sandbox, livePaymentsEnv: cjServer.livePaymentsAllowed(),
    });

    // 5) Create the CJ order ONCE (idempotent via stored supplier_order_id).
    if (!order.supplier_order_id) {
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
        logisticName: selected.logisticName,
        fromCountryCode: selected.origin,
        platform: 'Api',
        products: cjItems.map((i: any) => ({ vid: i.cj_vid, quantity: Number(i.quantity), storeLineItemId: String(i.id) })),
      }, token);
      const reasons = created?.interceptOrderReasons || [];
      if (!created?.orderId || reasons.length) {
        await save({ supplier_fulfillment_status: 'failed', supplier_fulfillment_error: reasons.map((r: any) => r.message).join('; ') || 'CJ did not return an order ID.' });
        return { status: 422, body: { error: 'CJ rejected the order.', code: 'CJ_ORDER_REJECTED', reasons } };
      }
      order.supplier_order_id = String(created.orderId);
      await save({
        supplier_order_id: order.supplier_order_id, supplier_sandbox: sandbox,
        supplier_fulfillment_status: 'submitted', supplier_fulfillment_error: null,
        ...(input.approveSupplierPayment ? { supplier_payment_approved_at: new Date().toISOString(), supplier_payment_approved_by: merchant.user_id || null } : {}),
      });
      if (!auth.authorized) { try { await deps.addCart(order.supplier_order_id, token); } catch { /* may already be in cart */ } }
    }

    // 6) Verify actual CJ state - supplier_paid ONLY when CJ confirms a paid status.
    const cjOrder = await deps.listOrders(order.supplier_order_id, token);
    const cjStatus = cjOrder?.orderStatus || cjOrder?.status || '';
    const mapped = mapCjOrderStatus(cjStatus);
    const paid = isCjPaidStatus(cjStatus);
    const fields: any = {};
    if (paid && !order.supplier_paid) { fields.supplier_paid = true; fields.supplier_paid_at = new Date().toISOString(); }
    if (cjOrder?.trackNumber) { fields.supplier_tracking_number = cjOrder.trackNumber; fields.tracking_number = cjOrder.trackNumber; }
    fields.supplier_fulfillment_status = paid ? (mapped || 'processing') : (auth.authorized && !sandbox ? 'awaiting_payment_approval' : (mapped || 'awaiting_payment_approval'));
    if (mapped === 'shipped') { fields.supplier_shipped_at = new Date().toISOString(); fields.status = 'shipped'; }
    if (mapped === 'delivered') { fields.supplier_delivered_at = new Date().toISOString(); fields.status = 'delivered'; }
    await save(fields);

    return { status: 200, body: {
      success: true, sandbox, supplierOrderId: order.supplier_order_id, cjStatus,
      supplierStatus: fields.supplier_fulfillment_status, supplierPaid: paid || order.supplier_paid === true,
      paymentAuthorization: auth.reason, trackingNumber: cjOrder?.trackNumber || null,
      nextStep: paid ? 'CJ is processing/shipping. Sync tracking for updates.'
        : sandbox ? 'Sandbox order submitted (simulated payment). Sync tracking to refresh CJ status.'
        : 'Pay this order in My CJ (Orders Picking), or approve supplier payment here. Then use "I paid - verify".',
    } };
  } catch (error: any) {
    await save({ supplier_fulfillment_status: 'failed', supplier_fulfillment_error: String(error?.message || error).slice(0, 500) });
    return { status: error?.code === 'NO_SHIPPING_OPTIONS' || String(error?.code || '').startsWith('CJ_') ? 422 : 502,
      body: { error: error?.message || 'CJ fulfilment failed.', code: error?.code || 'CJ_FULFILLMENT_ERROR' } };
  }
}
