import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getCJAccessToken, listCjOrders, getCjOrderDetail } from '@/lib/dropshipping/cj/server';
import { runFulfillment } from '@/lib/dropshipping/fulfillment';
import { buildCjOrderUpdate } from '@/lib/dropshipping/order-sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Merchant-only. Two actions:
 *  - { approvePayment: true } -> authorize + pay an already-created unpaid CJ
 *    order via the official payBalanceV2 flow (runFulfillment), respecting all gates.
 *  - default -> verify-only: ask CJ; supplier_paid is set ONLY when CJ confirms.
 */
export async function POST(request: Request) {
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request body' }, { status: 400 }); }
  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId) return NextResponse.json({ error: 'Order ID required' }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });

  const admin = createAdminClient();
  const { data: order, error } = await admin.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not verify order' }, { status: 500 });
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const { data: merchant } = await admin.from('merchants')
    .select('id, user_id, country_code, currency_code').eq('id', order.merchant_id).eq('user_id', user.id).maybeSingle();
  if (!merchant) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });

  if (!order.supplier_order_id) {
    return NextResponse.json({ error: 'No CJ supplier order exists yet. Forward the order to CJ first.', code: 'NO_SUPPLIER_ORDER' }, { status: 409 });
  }

  const { data: connection } = await admin.from('dropshipping_connections')
    .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status, meta')
    .eq('merchant_id', order.merchant_id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
  if (!connection?.api_key) return NextResponse.json({ error: 'CJ connection not found', code: 'CJ_NOT_CONNECTED' }, { status: 409 });

  let token: string;
  try { token = await getCJAccessToken(connection, admin); }
  catch (e: any) { return NextResponse.json({ error: e?.message || 'CJ authentication failed' }, { status: 502 }); }

  if (body?.approvePayment === true) {
    const { data: items } = await admin.from('order_items').select('*').eq('order_id', order.id);
    const result = await runFulfillment(admin, { order, items: items || [], merchant, connection, token, approveSupplierPayment: true });
    return NextResponse.json(result.body, { status: result.status });
  }

  // Verify-only path: CJ is the sole authority for supplier payment confirmation.
  const cjOrder = (await listCjOrders(order.supplier_order_id, token)) || (await getCjOrderDetail(order.supplier_order_id, token));
  if (!cjOrder) {
    return NextResponse.json({ error: 'CJ did not return this order. Nothing was marked paid.', code: 'CJ_ORDER_NOT_FOUND' }, { status: 502 });
  }
  const fields = buildCjOrderUpdate(order, cjOrder) || {};
  await admin.from('orders').update(fields).eq('id', order.id).eq('merchant_id', merchant.id);
  const paid = fields.supplier_paid === true || order.supplier_paid === true;
  return NextResponse.json({
    success: true, supplierPaid: paid,
    cjStatus: cjOrder.orderStatus || cjOrder.status || null,
    trackingNumber: fields.supplier_tracking_number || cjOrder.trackNumber || null,
    message: paid ? 'CJ confirms the supplier order is paid.' : 'CJ has not confirmed payment yet. Nothing was marked paid.',
  });
}