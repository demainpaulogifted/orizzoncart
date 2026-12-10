import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export async function POST(request: Request) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const orderId = body?.orderId;
  if (!orderId || typeof orderId !== 'string') {
    return NextResponse.json({ error: 'Order ID required' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Not logged in' }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: order, error: orderError } = await admin
    .from('orders')
    .select('id, merchant_id, supplier_paid')
    .eq('id', orderId)
    .maybeSingle();

  if (orderError) {
    return NextResponse.json({ error: 'Could not verify order' }, { status: 500 });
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

  // Never mark a supplier as paid using unverified freight or mixed currencies.
  // This endpoint remains locked until verified supplier-cost and freight
  // snapshots are stored against the order in the order's currency.
  return NextResponse.json(
    {
      error: 'Supplier payment confirmation is temporarily locked. Supplier costs and freight must first be verified in the order currency.',
      code: 'SUPPLIER_COSTS_NOT_VERIFIED',
    },
    { status: 409 }
  );
}
