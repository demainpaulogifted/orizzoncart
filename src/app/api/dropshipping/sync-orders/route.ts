import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getCJAccessToken, listCjOrders, fetchCjTracking } from '@/lib/dropshipping/cj/server';
import { runFulfillment } from '@/lib/dropshipping/fulfillment';
import { buildCjOrderUpdate, applyTrackingDetails } from '@/lib/dropshipping/order-sync';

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

  return NextResponse.json({ success: true, reconciled, synced, failed });
}