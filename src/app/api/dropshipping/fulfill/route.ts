import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export async function POST(request: Request) {
  let body: any;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';

  if (!orderId) {
    return NextResponse.json({ error: 'Order ID required' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Not logged in' }, { status: 401 });
  }

  const admin = createAdminClient();

  const { data: order, error } = await admin
    .from('orders')
    .select('id, merchant_id, supplier_fulfillment_status')
    .eq('id', orderId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'Could not load order' }, { status: 500 });
  }

  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }

  const { data: merchant } = await admin
    .from('merchants')
    .select('id')
    .eq('id', order.merchant_id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!merchant) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }

  return NextResponse.json({
    error: 'Supplier fulfillment is temporarily paused while the CJ API 2.0 order flow is completed.',
    code: 'CJ_V2_FULFILLMENT_NOT_READY',
    orderId,
    supplierStatus: order.supplier_fulfillment_status || 'pending',
    nextStep: 'CJ variant verification, live shipping quotation and merchant-approved order submission are required.',
  }, { status: 409 });
}
