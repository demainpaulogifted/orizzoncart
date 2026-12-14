import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';
import { getCJAccessToken, fetchCjProductDetail, fetchCjProductSpecs, fetchCjInventory } from '@/lib/dropshipping/cj/server';
import { normalizeCjVariants, validateStoreLocale, computeVariantMargin } from '@/lib/dropshipping/pricing';
import { getExchangeRateSnapshot } from '@/lib/currency/exchange-rate';
import { buildCjDescriptionHtml } from '@/lib/products/description';
import { explainPricing } from '@/lib/dropshipping/pricing-explanation';

function collectImages(value: any): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.flatMap(collectImages);
  if (typeof value === 'object') return collectImages(value.url || value.imageUrl || value.bigImage || value.img);
  if (typeof value !== 'string') return [];
  const input = value.trim();
  if (!input) return [];
  if (input.startsWith('[') || input.startsWith('{')) { try { return collectImages(JSON.parse(input)); } catch { return []; } }
  return input.split(',').map((s) => s.trim()).filter((s) => /^https?:\/\//i.test(s));
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const productId = typeof body?.productId === 'string' ? body.productId.trim() : '';
    if (!productId || productId.length > 200) return NextResponse.json({ error: 'A valid CJ product ID is required.' }, { status: 400 });

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });
    const merchant = await getActiveMerchant(user.id);
    if (!merchant) return NextResponse.json({ error: 'Select your active store first (store switcher).' }, { status: 404 });
    const locale = validateStoreLocale(merchant);
    if ('error' in locale) return NextResponse.json({ error: locale.error }, { status: 422 });

    const admin = createAdminClient();
    const { data: connection } = await admin.from('dropshipping_connections')
      .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
      .eq('merchant_id', merchant.id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
    if (!connection?.api_key || connection.api_key === 'estimation-mode') {
      return NextResponse.json({ error: 'Connect a valid CJ API account before importing products.' }, { status: 409 });
    }

    const { data: existing } = await admin.from('products').select('id')
      .eq('merchant_id', merchant.id).eq('supplier', 'cj').eq('supplier_product_id', productId).maybeSingle();

    const token = await getCJAccessToken(connection, admin);
    const detail = await fetchCjProductDetail(productId, token);
    const specs = await fetchCjProductSpecs(productId, token);
    const inventory = await fetchCjInventory(productId, token);
    const variants = normalizeCjVariants(detail, specs, inventory?.byVid);
    if (!variants.length) return NextResponse.json({ error: 'CJ returned no product variants.' }, { status: 422 });

    const fx = await getExchangeRateSnapshot(admin, locale.currency);
    const title = String(detail.nameen || detail.productNameEn || specs?.productNameEn || '').trim().slice(0, 500);
    const images = [...new Set([
      ...collectImages(detail.newImgList), ...collectImages(detail.bigimg), ...collectImages(detail.img),
      ...collectImages(specs?.productImageSet), ...collectImages(specs?.bigImage),
      ...variants.map((v) => v.image).filter(Boolean) as string[],
    ])].slice(0, 50);
    const origins = [...new Set([
      ...(inventory?.origins || []),
      ...variants.map((v) => v.countryCode).filter(Boolean) as string[],
    ])];
    const description = buildCjDescriptionHtml({ ...detail, ...(specs || {}), description: detail.description || specs?.description }, { productName: title, images });

    const cheapestCostUsd = variants.reduce((m, v) => (v.priceUSD > 0 && v.priceUSD < m ? v.priceUSD : m), Infinity);
    const pricingExplanation = await explainPricing({ costUsd: Number.isFinite(cheapestCostUsd) ? cheapestCostUsd : 0, fxRate: fx?.rate ?? null, currency: locale.currency });
    let symbol = locale.currency;
    try { symbol = (new Intl.NumberFormat('en', { style: 'currency', currency: locale.currency }).formatToParts(0).find((p) => p.type === 'currency')?.value) || locale.currency; } catch {}

    return NextResponse.json({
      alreadyImported: Boolean(existing),
      store: { id: merchant.id, name: merchant.store_name, country: locale.country, currency: locale.currency, symbol },
      product: { id: productId, title, sku: String(detail.sku || specs?.productSku || ''), images: images.slice(0, 8), category: String(detail.category || specs?.categoryName || '').split(/[>/]/).pop()?.trim() || 'General' },
      variants: variants.map((v) => ({ ...v, margin: computeVariantMargin(undefined, v.priceUSD, fx?.rate ?? null) })),
      fx,
      pricingExplanation,
      warehouseOrigins: origins,
      shipping: { status: 'quoted_at_checkout', note: 'Real CJ freight is quoted for the customer\'s actual destination and quantity at checkout. No estimated shipping is shown.' },
      descriptionHtml: description.html,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Could not load CJ product preview.' }, { status: 502 });
  }
}
