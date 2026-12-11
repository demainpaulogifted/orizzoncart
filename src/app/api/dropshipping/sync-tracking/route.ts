import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getCJAccessToken, listCjOrders, fetchCjTracking } from '@/lib/dropshipping/cj/server';
import { mapCjOrderStatus, isCjPaidStatus } from '@/lib/dropshipping/fulfillment';

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId) return NextResponse.json({ error: 'Order ID required' }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });

  const admin = createAdminClient();
  const { data: order } = await admin.from('orders')
    .select('id, merchant_id, supplier_order_id, supplier_tracking_number, supplier_paid, payment_status')
    .eq('id', orderId).maybeSingle();
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  const { data: merchant } = await admin.from('merchants').select('id').eq('id', order.merchant_id).eq('user_id', user.id).maybeSingle();
  if (!merchant) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  if (!order.supplier_order_id) return NextResponse.json({ error: 'No CJ supplier order ID is recorded' }, { status: 409 });

  const { data: connection } = await admin.from('dropshipping_connections')
    .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
    .eq('merchant_id', order.merchant_id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
  if (!connection?.api_key) return NextResponse.json({ error: 'CJ connection not found' }, { status: 409 });

  try {
    const token = await getCJAccessToken(connection, admin);
    const cjOrder = await listCjOrders(order.supplier_order_id, token);
    const cjStatus = cjOrder?.orderStatus || cjOrder?.status || '';
    const mapped = mapCjOrderStatus(cjStatus);
    const trackingNumber = order.supplier_tracking_number || cjOrder?.trackNumber || '';

    const updateData: Record<string, any> = {};
    if (mapped) updateData.supplier_fulfillment_status = mapped;
    if (isCjPaidStatus(cjStatus) && !order.supplier_paid) { updateData.supplier_paid = true; updateData.supplier_paid_at = new Date().toISOString(); }
    if (trackingNumber) { updateData.supplier_tracking_number = trackingNumber; updateData.tracking_number = trackingNumber; }
    if (mapped === 'shipped') { updateData.supplier_shipped_at = new Date().toISOString(); if (order.payment_status === 'paid') updateData.status = 'shipped'; }
    if (mapped === 'delivered') { updateData.supplier_delivered_at = new Date().toISOString(); if (order.payment_status === 'paid') updateData.status = 'delivered'; }

    let tracking: any = null;
    if (trackingNumber) {
      const t = await fetchCjTracking(trackingNumber, token);
      if (t) {
        const status = String(t.trackingStatus || '').toLowerCase();
        if (status.includes('deliver')) { updateData.supplier_fulfillment_status = 'delivered'; updateData.supplier_delivered_at = new Date().toISOString(); if (order.payment_status === 'paid') updateData.status = 'delivered'; }
        else if (status.includes('transit') || status.includes('picked') || status.includes('shipped')) { updateData.supplier_fulfillment_status = updateData.supplier_fulfillment_status === 'delivered' ? 'delivered' : 'shipped'; updateData.supplier_shipped_at = new Date().toISOString(); if (order.payment_status === 'paid' && updateData.status !== 'delivered') updateData.status = 'shipped'; }
        tracking = {
          tracking_number: t.trackingNumber || trackingNumber, status: t.trackingStatus || 'processing',
          last_mile_carrier: t.lastMileCarrier || null, last_mile_tracking_number: t.lastTrackNumber || null,
          delivery_time: t.deliveryTime || null,
        };
      }
    }

    if (Object.keys(updateData).length) {
      const { error } = await admin.from('orders').update(updateData).eq('id', orderId).eq('merchant_id', merchant.id);
      if (error) return NextResponse.json({ error: 'Could not save tracking update' }, { status: 500 });
    }

    return NextResponse.json({ success: true, cjStatus: cjStatus || null, supplierStatus: updateData.supplier_fulfillment_status || mapped || null, tracking,
      message: tracking ? undefined : 'CJ has not supplied tracking events yet.' });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'CJ tracking request failed' }, { status: 502 });
  }
}
