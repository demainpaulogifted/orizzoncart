import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCJAccessToken, fetchCjProductDetail, fetchCjProductSpecs, fetchCjInventory } from '@/lib/dropshipping/cj/server';
import { normalizeCjVariants } from '@/lib/dropshipping/pricing';
import { calculateVariantPricing, PricingConfig } from '@/lib/dropshipping/advanced-pricing';
import { researchRetailPrice } from '@/lib/dropshipping/retail-research';

export async function POST(req: NextRequest) {
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { cjProductId, destinationCountry, currency, merchantId } = body;

    const { data: settings } = await supabase.from('merchant_pricing_settings')
      .select('*').eq('merchant_id', merchantId).eq('country_code', destinationCountry).eq('currency_code', currency).single();

    const config: PricingConfig = {
      targetGrossMargin: settings?.target_gross_margin ?? 0.45,
      minGrossMargin: settings?.min_gross_margin ?? 0.20,
      fixedMarkup: settings?.fixed_markup ?? 0,
      minProfitAmount: settings?.min_profit_amount ?? 2.00,
      priceEndingRule: settings?.price_ending_rule ?? '.99',
      marketPositioning: settings?.market_positioning ?? 'competitive',
    };

    const { data: connection } = await supabase.from('dropshipping_connections')
      .select('*').eq('merchant_id', merchantId).eq('supplier', 'cj').single();
    if (!connection) return NextResponse.json({ error: 'CJ connection not found' }, { status: 404 });

    const token = await getCJAccessToken(connection, supabase);
    const detail = await fetchCjProductDetail(cjProductId, token);
    const specs = await fetchCjProductSpecs(cjProductId, token);
    const inventory = await fetchCjInventory(cjProductId, token);
    const variants = normalizeCjVariants(detail, specs, inventory?.byVid);

    const keywords = [detail.categoryName || '', detail.productStatus || ''].filter(Boolean);
    const research = await researchRetailPrice(detail.title || cjProductId, keywords, destinationCountry, currency);

    // TODO: Integrate with existing freight.ts for accurate destination shipping. Using flat estimate for now.
    const shippingAllocationUsd = 5.00; 
    const fxRateToStoreCurrency = 1.0; // TODO: Fetch from exchange_rate_snapshots if destination != store currency

    const variantPricing = variants.map(v => {
      const pricing = calculateVariantPricing(v.priceUSD, shippingAllocationUsd, research, config, fxRateToStoreCurrency);
      return { ...pricing, variantId: v.vid, variantSku: v.sku, variantName: v.name, stock: v.inventory };
    });

    return NextResponse.json({ product: { id: cjProductId, title: detail.title, image: detail.image, category: detail.categoryName }, research, config, variants: variantPricing });
  } catch (error: any) {
    console.error('Pricing research error:', error);
    return NextResponse.json({ error: error.message || 'Failed to research pricing' }, { status: 500 });
  }
}