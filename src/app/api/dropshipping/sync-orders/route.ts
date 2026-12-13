import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getCJAccessToken, listCjOrders, fetchCjTracking } from '@/lib/dropshipping/cj/server';
import { runFulfillment } from '@/lib/dropshipping/fulfillment';
import { buildCjOrderUpdate, applyTrackingDetails } from '@/lib/dropshipping/order-sync';
import { buildCjShipmentUpdate, aggregateShipmentStatus } from '@/lib/dropshipping/fulfillment-parcels';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * CRON_SECRET-protected supplier ORDER sync (product sync stays at /api/dropshipping/sync).
 * 1) Reconciles paid CJ orders whose submission was lost/failed (retry-safe).
 * 2) Syncs CJ status, payment confirmation, tracking, shipped/delivered timestamps
 *    using EACH merchant's own CJ connection. Never crosses merchants.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const admin = createAdminClient();
  let reconciled = 0, synced = 0, failed = 0;
  const tokenCache = new Map<string, string>();

  async function merchantContext(merchantId: string) {
    const { data: merchant } = await admin.from('merchants')
      .select('id, user_id, country_code, currency_code').eq('id', merchantId).maybeSingle();
    const { data: connection } = await admin.from('dropshipping_connections')
      .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status, meta')
      .eq('merchant_id', merchantId).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
    if (!merchant || !connection?.api_key) return null;
    let token = tokenCache.get(connection.id);
    if (!token) { token = await getCJAccessToken(connection, admin); tokenCache.set(connection.id, token); }
    return { merchant, connection, token };
  }

  // 1) Reconcile paid orders with no supplier order yet (lost/failed fulfilment trigger).
  const { data: pending } = await admin.from('orders')
    .select('id, merchant_id').eq('payment_status', 'paid').eq('has_dropship_products', true)
    .is('supplier_order_id', null).in('supplier_fulfillment_status', ['pending', 'failed', 'awaiting_supplier_quote'])
    .limit(10);
  for (const row of pending || []) {
    try {
      const ctx = await merchantContext(row.merchant_id);
      if (!ctx) continue;
      const { data: order } = await admin.from('orders').select('*').eq('id', row.id).maybeSingle();
      const { data: items } = await admin.from('order_items').select('*').eq('order_id', row.id);
      if (!order || order.payment_status !== 'paid') continue;
      const r = await runFulfillment(admin, { order, items: items || [], merchant: ctx.merchant, connection: ctx.connection, token: ctx.token });
      if (r.status === 200) reconciled++; else failed++;
    } catch (e) { failed++; console.error('[CJ order-sync] reconcile failed:', e); }
  }

  // 2) Sync status/tracking for orders already submitted to CJ.
  const { data: submitted } = await admin.from('orders')
    .select('id, merchant_id, supplier_order_id, supplier_paid, supplier_fulfillment_status, supplier_shipped_at, supplier_delivered_at')
    .not('supplier_order_id', 'is', null)
    .not('supplier_fulfillment_status', 'in', '("delivered","refund_required")')
    .limit(50);
  for (const order of submitted || []) {
    try {
      const ctx = await merchantContext(order.merchant_id);
      if (!ctx) continue;
      const { count: shipCount } = await admin.from('order_supplier_shipments').select('id', { count: 'exact', head: true }).eq('order_id', order.id);
      if (shipCount && shipCount > 0) continue;
      const cjOrder = await listCjOrders(order.supplier_order_id, ctx.token);
      let fields = buildCjOrderUpdate(order, cjOrder);
      if (!fields) continue;
      const trackNumber = (fields as any).supplier_tracking_number || (cjOrder as any)?.trackNumber;
      if (trackNumber) {
        const tracking = await fetchCjTracking(String(trackNumber), ctx.token).catch(() => null);
        fields = applyTrackingDetails(fields, tracking);
      }
      const { error } = await admin.from('orders').update(fields).eq('id', order.id).eq('merchant_id', order.merchant_id);
      if (error) throw error;
      synced++;
    } catch (e) { failed++; console.error('[CJ order-sync] sync failed:', e); }
  }

  // Phase 2: sync per-parcel shipments and aggregate to parent orders.
  const { data: shipments } = await admin.from('order_supplier_shipments')
    .select('id, order_id, merchant_id, supplier_order_id, supplier_payment_status, fulfillment_status, tracking_number')
    .not('supplier_order_id', 'is', null)
    .not('fulfillment_status', 'in', '("delivered","refund_required")')
    .limit(100);
  const multiOrderIds = new Set<string>();
  for (const ship of shipments || []) {
    multiOrderIds.add(ship.order_id);
    try {
      const ctx = await merchantContext(ship.merchant_id);
      if (!ctx) continue;
      const cjOrder = await listCjOrders(ship.supplier_order_id, ctx.token);
      const upd = buildCjShipmentUpdate(ship, cjOrder);
      if (upd) {
        const trackNumber = upd.tracking_number || cjOrder?.trackNumber;
        if (trackNumber) {
          const tracking = await fetchCjTracking(String(trackNumber), ctx.token).catch(() => null);
          if (tracking?.lastMileCarrier) upd.tracking_carrier = String(tracking.lastMileCarrier);
          const tstat = String(tracking?.trackingStatus || '').toLowerCase();
          if (tstat.includes('deliver')) upd.fulfillment_status = 'delivered';
          else if (tstat.includes('transit') || tstat.includes('shipped') || tstat.includes('picked')) upd.fulfillment_status = 'shipped';
        }
        await admin.from('order_supplier_shipments').update(upd).eq('id', ship.id);
      }
      synced++;
    } catch (e) { failed++; console.error('[CJ order-sync] shipment sync failed:', e); }
  }
  for (const oid of multiOrderIds) {
    try {
      const { data: ships } = await admin.from('order_supplier_shipments').select('*').eq('order_id', oid);
      const agg = aggregateShipmentStatus(ships || []);
      await admin.from('orders').update({
        supplier_fulfillment_status: agg.status,
        supplier_paid: agg.paid,
        ...(agg.tracking_number ? { tracking_number: agg.tracking_number, supplier_tracking_number: agg.tracking_number } : {}),
      }).eq('id', oid);
    } catch (e) { failed++; }
  }

  return NextResponse.json({ success: true, reconciled, synced, failed });
}