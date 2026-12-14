import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';
import { getExchangeRateSnapshot } from '@/lib/currency/exchange-rate';
import { recommendedSellingPriceStore } from '@/lib/pricing-config';

/** Merchant-approved recalculation. Only touches auto-priced CJ products; NEVER manual prices. */
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });
  const merchant = await getActiveMerchant(user.id);
  if (!merchant) return NextResponse.json({ error: 'Select your active store first.' }, { status: 404 });
  const admin = createAdminClient();
  const currency = String(merchant.currency_code || '').toUpperCase();
  const fx = await getExchangeRateSnapshot(admin, currency);
  if (!fx) return NextResponse.json({ error: 'Exchange rate unavailable; try again shortly.' }, { status: 422 });
  const { data: products } = await admin.from('products')
    .select('id, supplier_cost, manual_price, pricing_source')
    .eq('merchant_id', merchant.id).eq('supplier', 'cj')
    .eq('manual_price', false).eq('pricing_source', 'auto');
  let updated = 0;
  for (const p of products || []) {
    const cost = Number(p.supplier_cost);
    if (!Number.isFinite(cost) || cost <= 0) continue;
    const price = recommendedSellingPriceStore(cost, fx.rate);
    const { error } = await admin.from('products').update({ price }).eq('id', p.id).eq('manual_price', false);
    if (!error) updated++;
  }
  return NextResponse.json({ success: true, updated, skippedManual: true });
}
