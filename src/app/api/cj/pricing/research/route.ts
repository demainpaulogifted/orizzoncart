import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';
import { getCJAccessToken, fetchCjProductDetail, fetchCjProductSpecs, fetchCjInventory } from '@/lib/dropshipping/cj/server';
import { normalizeCjVariants, validateStoreLocale } from '@/lib/dropshipping/pricing';
import { getExchangeRateSnapshot } from '@/lib/currency/exchange-rate';
import { quotePricingFreightUSD } from '@/lib/dropshipping/freight';
import { calculateVariantPricing, loadMerchantPricingConfig } from '@/lib/dropshipping/advanced-pricing';
import { researchRetailPriceCached } from '@/lib/dropshipping/retail-research';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });

    // Ownership is resolved from the authenticated session + active-store cookie.
    // A client-supplied merchantId is NEVER trusted.
    const merchant = await getActiveMerchant(user.id);
    if (!merchant) return NextResponse.json({ error: 'Select your active store first (store switcher).' }, { status: 404 });
    const locale = validateStoreLocale(merchant);
    if ('error' in locale) return NextResponse.json({ error: locale.error }, { status: 422 });

    const body = await req.json().catch(() => ({}));
    const cjProductId = typeof body?.productId === 'string' ? body.productId.trim() : '';
    if (!cjProductId || cjProductId.length > 200) return NextResponse.json({ error: 'A valid CJ product ID is required.' }, { status: 400 });

    const admin = createAdminClient();
    const { data: connection } = await admin.from('dropshipping_connections')
      .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
      .eq('merchant_id', merchant.id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
    if (!connection?.api_key || connection.api_key === 'estimation-mode') {
      return NextResponse.json({ error: 'Connect a valid CJ API account before pricing products.' }, { status: 409 });
    }

    const { data: existing } = await admin.from('products').select('id')
      .eq('merchant_id', merchant.id).eq('supplier', 'cj').eq('supplier_product_id', cjProductId).maybeSingle();

    const token = await getCJAccessToken(connection, admin);
    const detail = await fetchCjProductDetail(cjProductId, token);
    const specs = await fetchCjProductSpecs(cjProductId, token);
    const inventory = await fetchCjInventory(cjProductId, token);
    const variants = normalizeCjVariants(detail, specs, inventory?.byVid);
    if (!variants.length) return NextResponse.json({ error: 'CJ returned no product variants.' }, { status: 422 });

    const config = await loadMerchantPricingConfig(admin, merchant.id, locale.country, locale.currency);
    const fx = await getExchangeRateSnapshot(admin, locale.currency);
    const origins = [...new Set([...(inventory?.origins || []), ...variants.map((v) => v.countryCode).filter(Boolean) as string[]])];
    const productProps = Array.isArray(detail.productProEnSet) ? detail.productProEnSet.filter((v: any) => typeof v === 'string' && v.trim()) : [];

    let freight;
    try {
      freight = await quotePricingFreightUSD(token, {
        variants: variants.map((v) => ({ vid: v.vid, sku: v.sku, weight: v.weight })),
        destinationCountry: locale.country, origins, productProps,
      });
    } catch {
      freight = { byVid: {} as Record<string, any>, unavailable: Object.fromEntries(variants.map((v) => [v.vid, 'QUOTE_FAILED'])), method: 'unavailable' as const, origins };
    }

    const title = String(detail.nameen || detail.productNameEn || specs?.productNameEn || '').trim().slice(0, 500) || cjProductId;
    const keywords = [String(detail.categoryName || detail.category || specs?.categoryName || '').split(/[>/]/).pop()?.trim() || ''].filter(Boolean);
    const research = await researchRetailPriceCached(admin, {
      cjProductId, productTitle: title, keywords, destinationCountry: locale.country, currency: locale.currency,
    });

    const priced = variants.map((v) => calculateVariantPricing(
      { variantId: v.vid, variantSku: v.sku, variantName: v.variantKey || v.name, cjCostUsd: v.priceUSD, shippingUsd: freight.byVid[v.vid]?.totalUSD ?? null, stock: v.inventory },
      research, config, fx?.rate ?? null, locale.currency,
    ));

    return NextResponse.json({
      product: { id: cjProductId, title, image: variants.find((v) => v.image)?.image || null, category: String(detail.category || specs?.categoryName || '').split(/[>/]/).pop()?.trim() || 'General', sku: String(detail.sku || specs?.productSku || '') },
      store: { id: merchant.id, name: merchant.store_name, country: locale.country, currency: locale.currency },
      fx, research, config,
      shipping: { method: freight.method, origins: freight.origins, unavailable: freight.unavailable, note: 'Per-unit CJ freight to your store country. Customer checkout quotes remain independent.' },
      variants: priced,
      alreadyImported: Boolean(existing),
    });
  } catch (error: any) {
    console.error('[cj/pricing/research] error:', error?.message || error);
    return NextResponse.json({ error: error?.message || 'Failed to calculate pricing.' }, { status: 502 });
  }
}
