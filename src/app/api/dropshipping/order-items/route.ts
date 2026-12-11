import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { computeOrderProfit } from '@/lib/dropshipping/profit';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orderId = url.searchParams.get('orderId');
  if (!orderId) return NextResponse.json({ error: 'Order ID required' }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });

  const admin = createAdminClient();
  const { data: order } = await admin.from('orders').select('*').eq('id', orderId).single();
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  const { data: merchant } = await admin.from('merchants').select('id').eq('id', order.merchant_id).eq('user_id', user.id).maybeSingle();
  if (!merchant) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });

  const { data: items } = await admin.from('order_items')
    .select('*, products(supplier, supplier_cost, supplier_shipping_cost, currency_code, metadata)')
    .eq('order_id', orderId);

  const enriched = (items || []).map((item: any) => {
    const hasSnapshot = item.supplier_unit_cost_usd != null;
    return {
      ...item,
      supplier: item.products?.supplier || null,
      supplier_cost: hasSnapshot ? item.supplier_unit_cost_usd : (item.products?.supplier_cost ?? null),
      supplier_cost_is_snapshot: hasSnapshot,
      supplier_cost_currency: hasSnapshot ? 'USD' : (item.products?.metadata?.supplier_cost_currency || null),
      cost_status: item.cost_status || (hasSnapshot ? 'verified' : 'legacy_unverified'),
    };
  });

  const profit = computeOrderProfit(order, enriched);
  return NextResponse.json({ items: enriched, profit });
}
