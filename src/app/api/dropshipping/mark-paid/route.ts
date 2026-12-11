import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getCJAccessToken, listCjOrders } from '@/lib/dropshipping/cj/server';
import { isCjPaidStatus, mapCjOrderStatus } from '@/lib/dropshipping/fulfillment';

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId) return NextResponse.json({ error: 'Order ID required' }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });

  const admin = createAdminClient();
  const { data: order } = await admin.from('orders').select('id, merchant_id, supplier_order_id, supplier_paid').eq('id', orderId).maybeSingle();
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  const { data: merchant } = await admin.from('merchants').select('id').eq('id', order.merchant_id).eq('user_id', user.id).maybeSingle();
  if (!merchant) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  if (!order.supplier_order_id) return NextResponse.json({ error: 'No CJ supplier order exists yet. Forward the order to CJ first.', code: 'NO_SUPPLIER_ORDER' }, { status: 409 });

  const { data: connection } = await admin.from('dropshipping_connections')
    .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
    .eq('merchant_id', order.merchant_id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
  if (!connection?.api_key) return NextResponse.json({ error: 'CJ connection not found' }, { status: 409 });

  try {
    const token = await getCJAccessToken(connection, admin);
    const cjOrder = await listCjOrders(order.supplier_order_id, token);
    const cjStatus = cjOrder?.orderStatus || cjOrder?.status || '';
    // Customer payment is NOT proof CJ was paid - only CJ's own status counts.
    if (!isCjPaidStatus(cjStatus)) {
      return NextResponse.json({ error: 'CJ has not confirmed supplier payment for this order yet.', code: 'CJ_PAYMENT_NOT_CONFIRMED', cjStatus: cjStatus || 'unknown' }, { status: 409 });
    }
    const mapped = mapCjOrderStatus(cjStatus);
    await admin.from('orders').update({
      supplier_paid: true,
      supplier_paid_at: new Date().toISOString(),
      supplier_fulfillment_status: mapped || 'processing',
      ...(cjOrder?.trackNumber ? { supplier_tracking_number: cjOrder.trackNumber, tracking_number: cjOrder.trackNumber } : {}),
    }).eq('id', orderId).eq('merchant_id', merchant.id);
    return NextResponse.json({ success: true, cjStatus, supplierStatus: mapped || 'processing' });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Could not verify CJ payment.' }, { status: 502 });
  }
}
