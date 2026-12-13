import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCJAccessToken, fetchCjProductDetail, fetchCjProductSpecs, fetchCjInventory } from '@/lib/dropshipping/cj/server';
import { normalizeCjVariants } from '@/lib/dropshipping/pricing';
import { calculateVariantPricing, loadMerchantPricingConfig } from '@/lib/dropshipping/advanced-pricing';
import { researchRetailPrice } from '@/lib/dropshipping/retail-research';
import { getExchangeRateSnapshot } from '@/lib/currency/exchange-rate';

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { cjProductId, merchantId } = body;
    const destinationCountry = String(body.destinationCountry || '').toUpperCase();
    const currency = String(body.currency || '').toUpperCase();
    if (!cjProductId || !merchantId || !destinationCountry || !currency) {
      return NextResponse.json({ error: 'cjProductId, merchantId, destinationCountry and currency are required.' }, { status: 400 });
    }

    // Uses .maybeSingle() + normalizePricingConfig internally — no 500 when a merchant has no settings row yet.
    const config = await loadMerchantPricingConfig(supabase, merchantId, destinationCountry, currency);

    const { data: connection } = await supabase.from('dropshipping_connections')
      .select('*').eq('merchant_id', merchantId).eq('supplier', 'cj').maybeSingle();
    if (!connection) return NextResponse.json({ error: 'CJ connection not found' }, { status: 404 });

    const token = await getCJAccessToken(connection, supabase);
    const detail = await fetchCjProductDetail(cjProductId, token);
    const specs = await fetchCjProductSpecs(cjProductId, token);
    const inventory = await fetchCjInventory(cjProductId, token);
    const variants = normalizeCjVariants(detail, specs, inventory?.byVid);

    const research = await researchRetailPrice({
      productTitle: detail.title || cjProductId,
      keywords: [detail.categoryName || ''].filter(Boolean),
      destinationCountry,
      currency,
    });

    // Real USD→store-currency snapshot; null makes the engine return 'fx_unavailable' instead of wrong prices.
    const fx = await getExchangeRateSnapshot(supabase, currency);

    const variantPricing = variants.map((v) =>
      calculateVariantPricing(
        {
          variantId: v.vid,
          variantSku: v.sku,
          variantName: v.name,
          cjCostUsd: v.priceUSD,
          shippingUsd: null, // no fabricated freight — engine flags 'unavailable' + warns the merchant
          stock: v.inventory,
        },
        research,
        config,
        fx?.rate ?? null,
        currency,
      )
    );

    return NextResponse.json({
      product: { id: cjProductId, title: detail.title, image: detail.image, category: detail.categoryName },
      research,
      config,
      fx: fx ? { rate: fx.rate, provider: fx.provider, fetchedAt: fx.fetched_at } : null,
      variants: variantPricing,
    });
  } catch (error: any) {
    console.error('Pricing research error:', error);
    return NextResponse.json({ error: error.message || 'Failed to research pricing' }, { status: 500 });
  }
}
