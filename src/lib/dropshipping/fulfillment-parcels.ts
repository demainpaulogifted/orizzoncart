/**
 * Phase 2: multi-parcel CJ fulfilment.
 * Creates one CJ supplier order per parcel, records each in
 * order_supplier_shipments, pays each independently, and aggregates
 * parcel status back onto the parent order. Preserves all payment gates.
 * Self-contained: does not import from fulfilment.ts (avoids cycles).
 */
import * as cjServer from '@/lib/dropshipping/cj/server';
import { quoteCjShippingPackages } from '@/lib/dropshipping/freight-packages';
import { isQuoteFresh } from '@/lib/dropshipping/freight';
import { filterPermittedOptions } from '@/lib/dropshipping/shipping-settings';

const CLAIM_STALE_MS = 10 * 60_000;
const RANK: Record<string, number> = { pending: 0, awaiting_supplier_quote: 1, submitted: 2, awaiting_payment_approval: 3, processing: 4, shipped: 5, delivered: 6 };

export function mapCjStatus(cjStatus: unknown): string | null {
  const s = String(cjStatus || '').toUpperCase();
  if (['CREATED', 'IN_CART'].includes(s)) return 'submitted';
  if (s === 'UNPAID') return 'awaiting_payment_approval';
  if (s === 'UNSHIPPED') return 'processing';
  if (s === 'SHIPPED') return 'shipped';
  if (s === 'DELIVERED') return 'delivered';
  if (s === 'CANCELLED') return 'refund_required';
  return null;
}

export function isCjPaid(cjStatus: unknown): boolean {
  return ['UNSHIPPED', 'SHIPPED', 'DELIVERED'].includes(String(cjStatus || '').toUpperCase());
}

export function buildCjShipmentUpdate(ship: any, cjOrder: any, now = new Date()): Record<string, any> | null {
  if (!cjOrder) return null;
  const status = String(cjOrder.orderStatus || cjOrder.status || '');
  const mapped = mapCjStatus(status);
  const paid = isCjPaid(status) || Boolean(cjOrder.paymentDate);
  const fields: Record<string, any> = {};
  if (paid && ship.supplier_payment_status !== 'paid') {
    fields.supplier_payment_status = 'paid';
    fields.supplier_paid_at = now.toISOString();
  }
  const track = cjOrder.trackNumber ? String(cjOrder.trackNumber) : '';
  if (track) fields.tracking_number = track;
  if (cjOrder.logisticName) fields.tracking_carrier = String(cjOrder.logisticName);
  const current = String(ship.fulfillment_status || '');
  if (mapped === 'refund_required') fields.fulfillment_status = mapped;
  else if (mapped && (RANK[mapped] ?? -1) >= (RANK[current] ?? -1)) fields.fulfillment_status = mapped;
  return Object.keys(fields).length ? fields : null;
}

export function aggregateShipmentStatus(ships: any[]): { status: string; paid: boolean; tracking_number: string | null } {
  if (!ships.length) return { status: 'pending', paid: false, tracking_number: null };
  let allDelivered = true, anyShipped = false, anyFailed = false, anyPaid = false;
  const tracks: string[] = [];
  for (const s of ships) {
    const st = String(s.fulfillment_status || '');
    if (st !== 'delivered') allDelivered = false;
    if (st === 'shipped' || st === 'delivered') anyShipped = true;
    if (st === 'failed' || st === 'refund_required') anyFailed = true;
    if (s.supplier_payment_status === 'paid' || s.supplier_paid === true) anyPaid = true;
    if (s.tracking_number) tracks.push(String(s.tracking_number));
  }
  const status = anyFailed ? 'failed' : allDelivered ? 'delivered' : anyShipped ? 'shipped' : anyPaid ? 'processing' : 'submitted';
  return { status, paid: anyPaid, tracking_number: tracks.length ? tracks.join(', ') : null };
}

export async function runMultiParcelFulfillment(admin: any, ctx: {
  order: any; items: any[]; merchant: any; connection: any; token: string;
  approveSupplierPayment?: boolean; settings: any; auth: any;
}): Promise<{ status: number; body: any }> {
  const { order, merchant, token, settings, auth } = ctx;
  const sandbox = cjServer.sandboxOrders();
  const save = async (fields: any) => { await admin.from('orders').update(fields).eq('id', order.id).eq('merchant_id', merchant.id); };
  const address = order.shipping_address || {};
  const cjItems = ctx.items;

  try {
    // Verify variants + inventory against CJ before submitting any parcel.
    const productIds = [...new Set(cjItems.map((i: any) => i.product_id))];
    const { data: products } = await admin.from('products').select('id, supplier_product_id').in('id', productIds);
    const detailCache = new Map<string, any>();
    for (const item of cjItems) {
      const product = (products || []).find((p: any) => p.id === item.product_id);
      if (!product?.supplier_product_id) throw Object.assign(new Error('CJ product link missing.'), { code: 'CJ_PRODUCT_MISSING' });
      if (!detailCache.has(product.supplier_product_id)) detailCache.set(product.supplier_product_id, await cjServer.fetchCjProductDetail(product.supplier_product_id, token));
      const detail = detailCache.get(product.supplier_product_id);
      const variants = Array.isArray(detail?.stanProducts) ? detail.stanProducts : Array.isArray(detail?.variants) ? detail.variants : [];
      const live = variants.find((v: any) => String(v.id || v.vid) === String(item.cj_vid));
      if (!live) throw Object.assign(new Error('CJ variant no longer exists.'), { code: 'CJ_VARIANT_NOT_VERIFIED' });
      const stock = Number(live.totalInventory ?? live.inventory ?? Infinity);
      if (Number.isFinite(stock) && stock < Number(item.quantity)) throw Object.assign(new Error('Insufficient CJ inventory.'), { code: 'CJ_INVENTORY_INSUFFICIENT' });
    }

    const destination = {
      countryCode: String(order.shipping_country_code || merchant.country_code || '').toUpperCase(),
      province: String(address.state || ''), zip: String(address.zip || address.postal_code || ''), houseNumber: '',
    };

    // Resolve parcels: prefer stored selections, re-quote when missing/stale.
    const quote = order.supplier_shipping_quote || {};
    let packages: any[] = Array.isArray(quote.packages) ? quote.packages : [];
    const storedParcels: any[] = Array.isArray(quote.selectedParcels) ? quote.selectedParcels : [];
    const fresh = isQuoteFresh(quote.expiresAt) && quote.destination?.countryCode === destination.countryCode;
    if (!packages.length || !fresh) {
      const requote = await quoteCjShippingPackages(admin, {
        merchantId: merchant.id,
        storeCurrency: String(order.currency_code || order.currency || merchant.currency_code || '').toUpperCase(),
        items: cjItems.map((i: any) => ({ vid: i.cj_vid, quantity: Number(i.quantity), product_id: i.product_id })),
        destination, orderId: order.id,
      });
      packages = requote.packages;
    }
    if (!packages.length) throw Object.assign(new Error('No shippable parcels for this order.'), { code: 'NO_SHIPPING_OPTIONS' });

    const plans = packages.map((p: any) => {
      const permitted = filterPermittedOptions(p.options, settings.allowedShippingMethods);
      if (!permitted.length) throw Object.assign(new Error('No permitted shipping method for a parcel.'), { code: 'NO_SHIPPING_OPTIONS' });
      const storedSel = storedParcels.find((s: any) => s.group_key === p.group_key);
      const chosen = (storedSel && permitted.find((o: any) => o.logisticName === storedSel.option?.logisticName && o.origin === storedSel.origin)) || permitted[0];
      return { group_key: p.group_key, origin: p.origin, option: chosen, items: p.items };
    });

    await save({ supplier_fulfillment_status: 'awaiting_supplier_quote' });

    // Submit one CJ order per parcel with an atomic per-parcel claim.
    const baseNumber = String(order.order_number).slice(0, 45);
    for (let pi = 0; pi < plans.length; pi++) {
      const plan = plans[pi];
      const groupKey = plan.group_key || ('P' + (pi + 1));
      const parcelNumber = (baseNumber + '-' + groupKey).slice(0, 50);
      const option = plan.option;

      let { data: shipRow } = await admin.from('order_supplier_shipments')
        .select('*').eq('order_id', order.id).eq('group_key', groupKey).maybeSingle();
      if (!shipRow) {
        const { data: ins, error: insErr } = await admin.from('order_supplier_shipments').insert({
          order_id: order.id, merchant_id: merchant.id, group_key: groupKey,
          origin_country_code: option.origin, logistic_name: option.logisticName,
          items: plan.items, quoted_cost_usd: option.totalUSD,
          shipping_cost_usd: option.totalUSD, fx_snapshot: quote.fx || null,
          fulfillment_status: 'pending',
        }).select('*').single();
        if (insErr || !ins) throw Object.assign(new Error('Could not record parcel shipment.'), { code: 'SHIPMENT_INSERT_FAILED' });
        shipRow = ins;
      }
      if (shipRow.supplier_order_id) continue;

      const staleCutoff = new Date(Date.now() - CLAIM_STALE_MS).toISOString();
      const { data: claimed } = await admin.from('order_supplier_shipments')
        .update({ submission_claimed_at: new Date().toISOString() })
        .eq('id', shipRow.id).is('supplier_order_id', null)
        .or('submission_claimed_at.is.null,submission_claimed_at.lt.' + staleCutoff)
        .select('id').maybeSingle();
      if (!claimed) return { status: 409, body: { error: 'Another request is already submitting this parcel to CJ.', code: 'SUPPLIER_SUBMISSION_IN_PROGRESS' } };

      try {
        const existing = await cjServer.findCjOrderByStoreNumber(parcelNumber, token);
        let cjOrderId = existing?.orderId ? String(existing.orderId) : null;
        let cjShipmentId = existing?.shipmentOrderId ? String(existing.shipmentOrderId) : null;
        if (!cjOrderId) {
          const products = plan.items.map((pi2: any) => {
            const match = cjItems.find((ci: any) => ci.cj_vid === pi2.vid);
            return { vid: pi2.vid, quantity: Number(pi2.quantity), storeLineItemId: match ? String(match.id) : undefined };
          });
          const created = await cjServer.createCjOrder({
            orderNumber: parcelNumber,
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
            remark: 'OrizzonCart order ' + order.order_number + ' parcel ' + groupKey,
            payType: auth.authorized ? 2 : 3,
            isSandbox: sandbox ? 1 : 0,
            logisticName: option.logisticName,
            fromCountryCode: option.origin,
            platform: 'Api',
            products,
          }, token);
          const reasons = created?.interceptOrderReasons || [];
          if (!created?.orderId || reasons.length) {
            await admin.from('order_supplier_shipments').update({ submission_claimed_at: null, fulfillment_status: 'failed', fulfillment_error: reasons.map((r: any) => r.message).join('; ') || 'CJ did not return an order ID.' }).eq('id', shipRow.id);
            throw Object.assign(new Error('CJ rejected parcel ' + groupKey + '.'), { code: 'CJ_ORDER_REJECTED' });
          }
          cjOrderId = String(created.orderId);
          cjShipmentId = created.shipmentOrderId ? String(created.shipmentOrderId) : null;
        }
        await admin.from('order_supplier_shipments').update({
          supplier_order_id: cjOrderId,
          supplier_shipment_order_id: cjShipmentId,
          fulfillment_status: 'submitted',
          submission_claimed_at: null,
        }).eq('id', shipRow.id);
        if (!auth.authorized) { try { await cjServer.addCjOrderToCart(cjOrderId, token); } catch (e) {} }
      } catch (e: any) {
        await admin.from('order_supplier_shipments').update({ submission_claimed_at: null }).eq('id', shipRow.id);
        throw e;
      }
    }

    // Mirror the first parcel CJ id onto the order for backward compatibility.
    const { data: ships } = await admin.from('order_supplier_shipments').select('*').eq('order_id', order.id).order('group_key');
    const firstWithCj = (ships || []).find((s: any) => s.supplier_order_id);
    if (firstWithCj?.supplier_order_id && !order.supplier_order_id) {
      order.supplier_order_id = String(firstWithCj.supplier_order_id);
      await save({ supplier_order_id: order.supplier_order_id, supplier_shipment_order_id: firstWithCj.supplier_shipment_order_id || null });
    }

    // Pay each parcel's CJ order when authorized; then aggregate status.
    for (const ship of ships || []) {
      if (!ship.supplier_order_id) continue;
      let cjOrder = await cjServer.listCjOrders(ship.supplier_order_id, token);
      let cjStatus = String(cjOrder?.orderStatus || cjOrder?.status || '');
      const unpaidish = ['CREATED', 'IN_CART', 'UNPAID'].includes(cjStatus.toUpperCase());
      if (auth.authorized && !sandbox && ship.supplier_payment_status !== 'paid' && unpaidish) {
        await cjServer.payCjOrderBalance(ship.supplier_order_id, token);
        await admin.from('order_supplier_shipments').update({ supplier_payment_status: 'paid', supplier_paid_at: new Date().toISOString() }).eq('id', ship.id);
        cjOrder = await cjServer.listCjOrders(ship.supplier_order_id, token);
      }
      const upd = buildCjShipmentUpdate(ship, cjOrder) || {};
      await admin.from('order_supplier_shipments').update(upd).eq('id', ship.id);
    }

    const { data: freshShips } = await admin.from('order_supplier_shipments').select('*').eq('order_id', order.id);
    const agg = aggregateShipmentStatus(freshShips || []);
    await save({
      supplier_fulfillment_status: agg.status,
      supplier_paid: agg.paid,
      ...(agg.tracking_number ? { tracking_number: agg.tracking_number, supplier_tracking_number: agg.tracking_number } : {}),
    });

    return { status: 200, body: {
      success: true, sandbox, multiParcel: true, shipmentCount: (freshShips || []).length,
      supplierStatus: agg.status, supplierPaid: agg.paid,
      paymentAuthorization: auth.reason, paymentAuthorizationSource: auth.source,
      trackingNumbers: agg.tracking_number ? agg.tracking_number.split(', ') : [],
      nextStep: agg.paid ? 'CJ is processing/shipping the parcels.' : 'Approve supplier payment or pay in My CJ.',
    } };
  } catch (error: any) {
    await save({ supplier_fulfillment_status: 'failed', supplier_fulfillment_error: String(error?.message || error).slice(0, 500) });
    return { status: 502, body: { error: error?.message || 'Multi-parcel fulfilment failed.', code: error?.code || 'CJ_FULFILLMENT_ERROR' } };
  }
}
