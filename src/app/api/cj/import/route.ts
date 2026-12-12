import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient(); // FIXED: Added await
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { merchantId, product, variants, research, config } = body;

    // 1. Strict Validation (FIXED: Explicitly typed 'v')
    if (!product?.id) return NextResponse.json({ error: 'Missing CJ product ID' }, { status: 400 });
    for (const v of variants) {
      if (!v.variantId) return NextResponse.json({ error: `Missing variant ID for ${v.variantName}` }, { status: 400 });
      if (v.cjCostUsd == null || v.cjCostUsd <= 0) return NextResponse.json({ error: `Invalid cost for variant ${v.variantName}` }, { status: 400 });
      if (v.recommendedSellingPrice == null || v.recommendedSellingPrice <= 0) return NextResponse.json({ error: `Invalid selling price for variant ${v.variantName}` }, { status: 400 });
      if (!v.overrideMargin && v.expectedMarginPct < (config.minGrossMargin * 100)) {
        return NextResponse.json({ error: `Variant ${v.variantName} margin (${v.expectedMarginPct}%) is below minimum (${config.minGrossMargin * 100}%). Adjust price or enable override.`, variant: v.variantName }, { status: 400 });
      }
    }

    // 2. Insert Product
    const { data: newProduct, error: productError } = await supabase.from('products').insert({
      merchant_id: merchantId,
      title: product.title,
      description: product.description || '',
      category: product.category,
      supplier: 'cj',
      supplier_product_id: product.id,
      currency_code: research.currency,
      variants: variants.map((v: any) => ({
        id: v.variantId, 
        sku: v.variantSku, 
        name: v.variantName,
        price: v.recommendedSellingPrice, 
        cost_usd: v.cjCostUsd, 
        inventory: v.stock,
      })),
      status: 'active',
    }).select().single();

    if (productError) throw productError;

    // 3. Insert Auditable Pricing Trail (FIXED: Explicitly typed 'v')
    const auditRecords = variants.map((v: any) => ({
      product_id: newProduct.id, 
      cj_product_id: product.id, 
      cj_variant_id: v.variantId,
      cj_cost_usd: v.cjCostUsd, 
      landed_cost: v.landedCost,
      destination_country: research.market, 
      currency_code: research.currency,
      research_price_range: { min: research.minPrice, max: research.maxPrice, avg: research.avgPrice },
      research_sources: research.sources, 
      research_timestamp: research.timestamp,
      target_margin: config.targetGrossMargin, 
      min_profitable_price: v.minProfitablePrice,
      recommended_selling_price: v.recommendedSellingPrice,
      merchant_approved_selling_price: v.recommendedSellingPrice,
      pricing_calculation_version: 'v1',
    }));

    await supabase.from('product_pricing_audit').insert(auditRecords);

    return NextResponse.json({ success: true, product: newProduct });
  } catch (error: any) {
    console.error('Import error:', error);
    return NextResponse.json({ error: error.message || 'Failed to import product' }, { status: 500 });
  }
}