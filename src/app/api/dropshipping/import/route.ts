import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';
import { getCJAccessToken, fetchCjProductDetail, fetchCjProductSpecs, fetchCjInventory } from '@/lib/dropshipping/cj/server';
import { normalizeCjVariants, resolveVariantPricing, validateStoreLocale, computeVariantMargin } from '@/lib/dropshipping/pricing';
import { getExchangeRateSnapshot } from '@/lib/currency/exchange-rate';
import { quotePricingFreightUSD } from '@/lib/dropshipping/freight';
import { loadMerchantPricingConfig, landedCostStore, validateApprovedPrice, verifyVariantSubmission } from '@/lib/dropshipping/advanced-pricing';
import { readCachedResearch } from '@/lib/dropshipping/retail-research';
import { buildCjDescriptionHtml } from '@/lib/products/description';

export const maxDuration = 60;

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
    const supplier = typeof body?.supplier === 'string' ? body.supplier.trim().toLowerCase() : '';
    const publish = body?.publish === true;
    if (supplier !== 'cj' || !productId || productId.length > 200) {
      return NextResponse.json({ error: 'A valid CJ product ID is required.' }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });
    // Ownership: resolved from the authenticated user, NEVER from a client merchantId.
    const merchant = await getActiveMerchant(user.id);
    if (!merchant) return NextResponse.json({ error: 'Select your active store first (store switcher).' }, { status: 404 });
    const locale = validateStoreLocale(merchant);
    if ('error' in locale) return NextResponse.json({ error: locale.error }, { status: 422 });

    const admin = createAdminClient();
    const { data: connection, error: connectionError } = await admin.from('dropshipping_connections')
      .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
      .eq('merchant_id', merchant.id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
    if (connectionError || !connection?.api_key || connection.api_key === 'estimation-mode') {
      return NextResponse.json({ error: 'Connect a valid CJ API account before importing products.' }, { status: 409 });
    }

    const { data: existing, error: duplicateError } = await admin.from('products').select('id')
      .eq('merchant_id', merchant.id).eq('supplier', 'cj').eq('supplier_product_id', productId).maybeSingle();
    if (duplicateError) return NextResponse.json({ error: 'Could not check existing imports.' }, { status: 500 });
    if (existing) return NextResponse.json({ error: 'This CJ product is already imported into this store.' }, { status: 409 });

    // Re-fetch authoritative CJ data. Client costs/FX/shipping/margins are never trusted.
    const token = await getCJAccessToken(connection, admin);
    const cj = await fetchCjProductDetail(productId, token);
    const specs = await fetchCjProductSpecs(productId, token);
    const inventory = await fetchCjInventory(productId, token);

    let variants = normalizeCjVariants(cj, specs, inventory?.byVid);
    if (!variants.length) return NextResponse.json({ error: 'CJ returned no product variants. Product was not imported.' }, { status: 422 });

    const submission = verifyVariantSubmission(variants, body?.pricing);
    if (!submission.ok) return NextResponse.json({ error: submission.error }, { status: 422 });

    const priced = resolveVariantPricing(variants, body?.pricing);
    if ('error' in priced) return NextResponse.json({ error: priced.error }, { status: 422 });
    variants = priced.variants;

    const title = String(cj.nameen || cj.productNameEn || specs?.productNameEn || '').trim().slice(0, 500);
    if (!title) return NextResponse.json({ error: 'CJ returned no product title.' }, { status: 422 });

    const fx = await getExchangeRateSnapshot(admin, locale.currency);
    if (!fx) return NextResponse.json({ error: 'Exchange rate is unavailable right now, so approved prices cannot be validated. Please try again shortly.' }, { status: 422 });

    const config = await loadMerchantPricingConfig(admin, merchant.id, locale.country, locale.currency);
    const origins = [...new Set([...(inventory?.origins || []), ...variants.map((v) => v.countryCode).filter(Boolean) as string[]])];
    const productProps = Array.isArray(cj.productProEnSet) ? cj.productProEnSet.filter((v: any) => typeof v === 'string' && v.trim()) : [];

    let freight;
    try {
      freight = await quotePricingFreightUSD(token, {
        variants: variants.map((v) => ({ vid: v.vid, sku: v.sku, weight: v.weight })),
        destinationCountry: locale.country, origins, productProps,
      });
    } catch {
      freight = { byVid: {} as Record<string, any>, unavailable: Object.fromEntries(variants.map((v) => [v.vid, 'QUOTE_FAILED'])), method: 'unavailable' as const, origins };
    }

    // Server-side recalculation + validation of every approved price.
    const failures: Array<{ vid: string; name: string; reason: string }> = [];
    const perVariant = variants.map((v) => {
      const shippingUsd = freight.byVid[v.vid]?.totalUSD ?? null;
      const landed = landedCostStore(v.priceUSD, shippingUsd, fx.rate);
      const check = validateApprovedPrice(v.sellingPrice, landed, config);
      if (!check.ok) failures.push({ vid: v.vid, name: v.variantKey || v.sku || v.vid, reason: check.reason || 'Invalid price.' });
      return {
        vid: v.vid, sku: v.sku, cjCostUsd: v.priceUSD, shippingUsd,
        shippingStatus: shippingUsd != null ? 'quoted' : 'unavailable',
        landedCostStore: landed, landedCostUsd: Math.round((v.priceUSD + (shippingUsd ?? 0)) * 100) / 100,
        minRequired: check.minRequired, approvedPrice: v.sellingPrice,
        marginPct: check.marginPct ?? null, profit: check.profit ?? null,
      };
    });
    if (failures.length) {
      return NextResponse.json({
        error: `Price validation failed for ${failures.length} variant(s): ${failures.slice(0, 5).map((f) => `${f.name} — ${f.reason}`).join(' | ')}`,
        variants: failures,
      }, { status: 422 });
    }

    const shippingIncomplete = variants.some((v) => !freight.byVid[v.vid]);
    const effectivePublish = publish && !shippingIncomplete;
    const shippingWarning = shippingIncomplete
      ? 'Shipping could not be quoted for some variants, so the product was saved as a draft. Real CJ freight is quoted at checkout; review prices before publishing.'
      : undefined;

    const margins = variants.map((v) => ({ vid: v.vid, ...computeVariantMargin(v.sellingPrice, v.priceUSD, fx.rate) }));

    const images = [...new Set([
      ...collectImages(cj.newImgList), ...collectImages(cj.bigimg), ...collectImages(cj.img),
      ...collectImages(specs?.productImageSet), ...collectImages(specs?.bigImage),
      ...variants.map((v) => v.image).filter(Boolean) as string[],
    ])].slice(0, 50).map((url) => ({ url }));
    const videos = collectImages(cj.videoList).slice(0, 10);
    const totalInventory = variants.reduce((s, v) => s + Math.max(0, v.inventory), 0);
    const categoryParts = String(cj.category || specs?.categoryName || '').split(/[>/]/);
    const category = categoryParts[categoryParts.length - 1]?.trim() || 'General';

    const description = buildCjDescriptionHtml(
      { ...cj, ...(specs || {}), description: cj.description || specs?.description },
      { productName: title, images: images.map((i) => i.url) },
    );

    const slugBase = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90) || 'cj-product';
    const slug = `${slugBase}-${crypto.randomUUID().slice(0, 8)}`;
    const cheapestCost = Math.min(...variants.filter((v) => v.priceUSD > 0).map((v) => v.priceUSD));
    const complete = variants.every((v) => Number(v.sellingPrice) > 0) && images.length > 0;
    const isActive = effectivePublish && complete;

    // Research snapshot for audit: read from the server cache only (never from the client).
    const research = await readCachedResearch(admin, { cjProductId: productId, productTitle: title, keywords: [], destinationCountry: locale.country, currency: locale.currency });

    const metadata = {
      source: 'cj-dropshipping', supplier: 'cj', supplier_product_id: productId,
      supplier_sku: String(cj.sku || specs?.productSku || ''),
      supplier_cost_currency: 'USD',
      supplier_product_properties: productProps,
      supplier_cost_verified_at: new Date().toISOString(),
      supplier_videos: videos, supplier_category: category,
      supplier_sale_status: String(cj.saleStatus ?? cj.status ?? '3'),
      supplier_inventory: totalInventory,
      supplier_shop_name: String(cj.shop_name || cj.supplierNameEn || ''),
      warehouse_origins: origins,
      supplier_warehouse_inventory: inventory?.rows || [],
      pricing_mode: body?.pricing?.mode === 'per-variant' ? 'per-variant' : 'uniform',
      exchange_rate_snapshot: fx,
      variant_margins: margins,
      margin_status: 'computed',
      pricing_review: {
        calculation_version: 'v2', config, destination_country: locale.country, currency: locale.currency,
        shipping: { method: freight.method, origins: freight.origins, unavailable: freight.unavailable },
        research: research ? { min: research.minPrice, max: research.maxPrice, avg: research.avgPrice, confidence: research.confidence, sources: research.sources, timestamp: research.timestamp, status: research.status } : null,
        per_variant: perVariant,
        approved_at: new Date().toISOString(),
      },
      imported_at: new Date().toISOString(),
      review_status: isActive ? 'published' : 'draft',
    };

    const { data: product, error: insertError } = await admin.from('products').insert({
      merchant_id: merchant.id, name: title, slug,
      description: description.text,
      description_html: description.html,
      description_original: String(cj.description ?? specs?.description ?? ''),
      description_format: 'html',
      price: Math.min(...variants.map((v) => Number(v.sellingPrice))),
      compare_at_price: null,
      sku: String(cj.sku || specs?.productSku || '').slice(0, 150) || null,
      inventory_quantity: totalInventory, stock: totalInventory, track_inventory: true,
      is_active: isActive, is_digital: false, requires_shipping: true,
      category: category.slice(0, 200), images, variants, options: [],
      supplier: 'cj', supplier_product_id: productId,
      supplier_cost: cheapestCost, supplier_shipping_cost: 0,
      currency_code: locale.currency, metadata,
      auto_sync_price: false, auto_sync_stock: true,
    }).select('id, name, slug, price, currency_code, supplier_product_id, supplier_cost, is_active').single();

    if (insertError) {
      if (insertError.code === '23505') return NextResponse.json({ error: 'This product has already been imported.' }, { status: 409 });
      console.error('[dropshipping/import] Insert failed:', insertError);
      return NextResponse.json({ error: 'Product import failed. Please try again.' }, { status: 500 });
    }

    // Auditable pricing trail (existing table). Best-effort: never fails a valid import.
    let auditSaved = true;
    try {
      const { error: auditError } = await admin.from('product_pricing_audit').insert(perVariant.map((p) => ({
        product_id: product.id, merchant_id: merchant.id,
        cj_product_id: productId, cj_variant_id: p.vid, cj_variant_sku: p.sku,
        cj_cost_usd: p.cjCostUsd, shipping_cost_usd: p.shippingUsd, shipping_status: p.shippingStatus,
        landed_cost: p.landedCostStore, landed_cost_usd: p.landedCostUsd,
        fx_rate: fx.rate, fx_provider: fx.provider,
        destination_country: locale.country, currency_code: locale.currency,
        research_price_range: research ? { min: research.minPrice, max: research.maxPrice, avg: research.avgPrice } : null,
        research_sources: research?.sources ?? null, research_timestamp: research?.timestamp ?? null,
        research_status: research?.status ?? 'not_available_at_import',
        target_margin: config.targetGrossMargin, min_gross_margin: config.minGrossMargin,
        min_profit_amount: config.minProfitAmount,
        min_profitable_price: p.minRequired,
        recommended_selling_price: p.approvedPrice,
        merchant_approved_selling_price: p.approvedPrice,
        pricing_calculation_version: 'v2',
      })));
      if (auditError) { auditSaved = false; console.error('[dropshipping/import] audit insert failed:', auditError); }
    } catch (e) { auditSaved = false; console.error('[dropshipping/import] audit insert failed:', e); }

    return NextResponse.json({
      success: true, product,
      imported: {
        verifiedByCJ: true, images: images.length, variants: variants.length,
        supplierCostCurrency: 'USD', storeCurrency: product.currency_code,
        published: isActive,
        reviewUrl: `/dashboard/products/${product.id}/description`,
        margins, fx,
        shipping: 'Real CJ freight is quoted at checkout for the customer destination.',
      },
      pricing: { validated: true, perVariant, shippingWarning, auditSaved, forcedDraft: publish && !effectivePublish },
    });
  } catch (error: any) {
    console.error('[dropshipping/import] Error:', error?.message || error);
    return NextResponse.json({ error: error?.message || 'CJ product import failed.' }, { status: 502 });
  }
}
