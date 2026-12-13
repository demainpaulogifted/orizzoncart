import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getCJAccessToken, listCjOrders, getCjOrderDetail, fetchCjTracking } from '@/lib/dropshipping/cj/server';
import { buildCjOrderUpdate, applyTrackingDetails } from '@/lib/dropshipping/order-sync';
import { buildCjShipmentUpdate, aggregateShipmentStatus } from '@/lib/dropshipping/fulfillment-parcels';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }); }
  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId) return NextResponse.json({ error: 'Order ID required' }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });

  const admin = createAdminClient();
  const { data: order } = await admin.from('orders')
    .select('id, merchant_id, supplier_order_id, supplier_paid, supplier_fulfillment_status, supplier_shipped_at, supplier_delivered_at, supplier_tracking_number')
    .eq('id', orderId).maybeSingle();
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const { data: merchant } = await admin.from('merchants').select('id').eq('id', order.merchant_id).eq('user_id', user.id).maybeSingle();
  if (!merchant) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  if (!order.supplier_order_id) return NextResponse.json({ error: 'No CJ supplier order ID is recorded' }, { status: 409 });

  // Merchant's OWN connection; shared client decrypts enc:v1 credentials correctly.
  const { data: connection } = await admin.from('dropshipping_connections')
    .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
    .eq('merchant_id', order.merchant_id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
  if (!connection?.api_key) return NextResponse.json({ error: 'CJ connection not found' }, { status: 409 });

  try {
    const token = await getCJAccessToken(connection, admin);
    // Phase 2: per-parcel tracking sync when shipments exist.
    const { data: ships } = await admin.from('order_supplier_shipments').select('*').eq('order_id', orderId);
    if (ships && ships.length) {
      for (const ship of ships) {
        if (!ship.supplier_order_id) continue;
        const cjOrderS = (await listCjOrders(ship.supplier_order_id, token)) || (await getCjOrderDetail(ship.supplier_order_id, token));
        const upd = buildCjShipmentUpdate(ship, cjOrderS);
        if (upd) {
          const trackNumber = upd.tracking_number || ship.tracking_number;
          if (trackNumber) {
            const tracking = await fetchCjTracking(String(trackNumber), token).catch(() => null);
            if (tracking?.lastMileCarrier) upd.tracking_carrier = String(tracking.lastMileCarrier);
            const tstat = String(tracking?.trackingStatus || '').toLowerCase();
            if (tstat.includes('deliver')) upd.fulfillment_status = 'delivered';
            else if (tstat.includes('transit') || tstat.includes('shipped') || tstat.includes('picked')) upd.fulfillment_status = 'shipped';
          }
          await admin.from('order_supplier_shipments').update(upd).eq('id', ship.id);
        }
      }
      const { data: freshShips } = await admin.from('order_supplier_shipments').select('*').eq('order_id', orderId);
      const agg = aggregateShipmentStatus(freshShips || []);
      await admin.from('orders').update({
        supplier_fulfillment_status: agg.status, supplier_paid: agg.paid,
        ...(agg.tracking_number ? { tracking_number: agg.tracking_number, supplier_tracking_number: agg.tracking_number } : {}),
      }).eq('id', orderId).eq('merchant_id', merchant.id);
      return NextResponse.json({ success: true, multiParcel: true, shipmentCount: ships.length, status: agg.status, tracking: agg.tracking_number || null });
    }

    const cjOrder = (await listCjOrders(order.supplier_order_id, token)) || (await getCjOrderDetail(order.supplier_order_id, token));
    let fields = buildCjOrderUpdate(order, cjOrder);
    if (!fields) return NextResponse.json({ success: true, tracking: null, message: 'CJ did not return this order yet.' });

    const trackingNumber = (fields as any).supplier_tracking_number || order.supplier_tracking_number || '';
    let tracking: any = null;
    if (trackingNumber) {
      tracking = await fetchCjTracking(String(trackingNumber), token).catch(() => null);
      fields = applyTrackingDetails(fields, tracking);
    }
    const { error: updateError } = await admin.from('orders').update(fields).eq('id', orderId).eq('merchant_id', merchant.id);
    if (updateError) return NextResponse.json({ error: 'Could not save tracking update' }, { status: 500 });

    return NextResponse.json({
      success: true,
      cjStatus: cjOrder?.orderStatus || null,
      supplierPaid: (fields as any).supplier_paid === true || order.supplier_paid === true,
      tracking: trackingNumber ? {
        tracking_number: trackingNumber,
        status: tracking?.trackingStatus || cjOrder?.orderStatus || 'processing',
        carrier: (fields as any).supplier_tracking_carrier || tracking?.lastMileCarrier || cjOrder?.logisticName || null,
        last_mile_carrier: tracking?.lastMileCarrier || null,
        last_mile_tracking_number: tracking?.lastTrackNumber || null,
        delivery_time: tracking?.deliveryTime || null,
      } : null,
      message: trackingNumber ? undefined : 'CJ has not supplied a tracking number yet.',
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'CJ tracking request failed' }, { status: 502 });
  }
}