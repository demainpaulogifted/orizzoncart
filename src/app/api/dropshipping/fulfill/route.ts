import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getCJAccessToken } from '@/lib/dropshipping/cj/server';
import { runFulfillment } from '@/lib/dropshipping/fulfillment';

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId) return NextResponse.json({ error: 'Order ID required' }, { status: 400 });

  const admin = createAdminClient();
  const { data: order, error } = await admin.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not load order' }, { status: 500 });
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const internalSecret = process.env.CRON_SECRET;
  const isInternal = !!internalSecret && request.headers.get('authorization') === `Bearer ${internalSecret}`;

  let merchant: any = null;
  if (isInternal) {
    const { data } = await admin.from('merchants').select('*').eq('id', order.merchant_id).maybeSingle();
    merchant = data;
    if (!merchant) return NextResponse.json({ error: 'Merchant not found' }, { status: 404 });
  } else {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });
    const { data } = await admin.from('merchants').select('*').eq('id', order.merchant_id).eq('user_id', user.id).maybeSingle();
    merchant = data;
    if (!merchant) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }

  const { data: connection } = await admin.from('dropshipping_connections')
    .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status, meta')
    .eq('merchant_id', merchant.id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
  if (!connection?.api_key || connection.api_key === 'estimation-mode') {
    return NextResponse.json({ error: 'CJ connection not found for this store.' }, { status: 409 });
  }

  const { data: items } = await admin.from('order_items')
    .select('*, products(supplier, supplier_product_id)').eq('order_id', orderId);
  const flatItems = (items || []).map((i: any) => ({ ...i, supplier: i.products?.supplier || null }));

  try {
    const token = await getCJAccessToken(connection, admin);
    const result = await runFulfillment(admin, { order, items: flatItems, merchant, connection, token, approveSupplierPayment: body?.approveSupplierPayment === true });
    return NextResponse.json(result.body, { status: result.status });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'CJ fulfilment failed.' }, { status: 502 });
  }
}
