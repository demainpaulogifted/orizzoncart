import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getCJAccessToken } from '@/lib/dropshipping/cj/server';
import { runFulfillment } from '@/lib/dropshipping/fulfillment';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }); }
  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId) return NextResponse.json({ error: 'Order ID required' }, { status: 400 });

  const admin = createAdminClient();
  const cronSecret = process.env.CRON_SECRET;
  const isSystem = !!cronSecret && request.headers.get('authorization') === `Bearer ${cronSecret}`;

  let approveSupplierPayment = false;
  if (!isSystem) {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });
    const { data: orderRow } = await admin.from('orders').select('merchant_id').eq('id', orderId).maybeSingle();
    if (!orderRow) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    const { data: merchant } = await admin.from('merchants').select('id').eq('id', orderRow.merchant_id).eq('user_id', user.id).maybeSingle();
    if (!merchant) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    approveSupplierPayment = body?.approveSupplierPayment === true;
  }

  const { data: order, error } = await admin.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not load order' }, { status: 500 });
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  // Clear any stale fulfilment error (e.g. an old NO_CJ_ITEMS) before a fresh attempt.
  await admin.from('orders').update({ supplier_fulfillment_error: null }).eq('id', order.id);

  const { data: items } = await admin.from('order_items').select('*').eq('order_id', order.id);
  const { data: merchant } = await admin.from('merchants')
    .select('id, user_id, country_code, currency_code').eq('id', order.merchant_id).maybeSingle();
  if (!merchant) return NextResponse.json({ error: 'Merchant not found' }, { status: 404 });

  const { data: connection } = await admin.from('dropshipping_connections')
    .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status, meta')
    .eq('merchant_id', order.merchant_id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
  if (!connection?.api_key) {
    return NextResponse.json({ error: 'CJ is not connected for this store.', code: 'CJ_NOT_CONNECTED' }, { status: 409 });
  }

  let token: string;
  try { token = await getCJAccessToken(connection, admin); }
  catch (e: any) { return NextResponse.json({ error: e?.message || 'CJ authentication failed.', code: 'CJ_AUTH_FAILED' }, { status: 502 }); }

  const result = await runFulfillment(admin, { order, items: items || [], merchant, connection, token, approveSupplierPayment });
  return NextResponse.json(result.body, { status: result.status });
}