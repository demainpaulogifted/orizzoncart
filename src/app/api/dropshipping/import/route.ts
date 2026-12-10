import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';

const CJ_API = 'https://developers.cjdropshipping.com/api2.0/v1';

function collectImages(value: any): string[] {
  if (!value) return [];

  if (Array.isArray(value)) {
    return value.flatMap(collectImages);
  }

  if (typeof value === 'object') {
    return collectImages(value.url || value.imageUrl || value.bigImage || value.img);
  }

  if (typeof value !== 'string') return [];

  const input = value.trim();
  if (!input) return [];

  if (input.startsWith('[') || input.startsWith('{')) {
    try {
      return collectImages(JSON.parse(input));
    } catch {
      return [];
    }
  }

  return input
    .split(',')
    .map(item => item.trim())
    .filter(item => /^https?:\/\//i.test(item));
}

async function getCJAccessToken(connection: any, admin: any) {
  const expiry = connection.token_expires_at
    ? Date.parse(connection.token_expires_at)
    : 0;

  if (
    connection.access_token &&
    Number.isFinite(expiry) &&
    expiry > Date.now() + 300000
  ) {
    return connection.access_token;
  }

  async function authenticate(path: string, payload: object) {
    const response = await fetch(`${CJ_API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });

    const data = await response.json().catch(() => ({}));
    return { response, data };
  }

  let result = connection.refresh_token
    ? await authenticate('/authentication/refreshAccessToken', {
        refreshToken: connection.refresh_token,
      })
    : await authenticate('/authentication/getAccessToken', {
        apiKey: connection.api_key,
      });

  if (
    (!result.response.ok || result.data.code !== 200 ||
      !result.data.data?.accessToken) &&
    connection.refresh_token
  ) {
    result = await authenticate('/authentication/getAccessToken', {
      apiKey: connection.api_key,
    });
  }

  if (
    !result.response.ok ||
    result.data.code !== 200 ||
    !result.data.data?.accessToken
  ) {
    throw new Error(result.data.message || 'CJ authentication failed.');
  }

  const tokenData = result.data.data;
  const expiryValue = tokenData.accessTokenExpiryDate;
  const expiryDate = expiryValue && Number.isFinite(Date.parse(expiryValue))
    ? new Date(expiryValue).toISOString()
    : null;

  const { error } = await admin
    .from('dropshipping_connections')
    .update({
      access_token: tokenData.accessToken,
      refresh_token: tokenData.refreshToken || connection.refresh_token || null,
      token_expires_at: expiryDate,
      last_verified_at: new Date().toISOString(),
    })
    .eq('id', connection.id)
    .eq('merchant_id', connection.merchant_id);

  if (error) throw new Error('Could not save CJ authentication credentials.');

  return tokenData.accessToken;
}

async function fetchCJProduct(productId: string, token: string) {
  const response = await fetch(`${CJ_API}/product/productDetail/query`, {
    method: 'POST',
    headers: {
      'CJ-Access-Token': token,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ id: productId }),
    cache: 'no-store',
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok || result.code !== 200 || !result.data) {
    throw new Error(result.message || 'CJ could not verify this product.');
  }

  const product = result.data;

  if (String(product.id || '') !== productId) {
    throw new Error('CJ product ID verification failed.');
  }

  if (String(product.saleStatus) !== '3') {
    throw new Error('This CJ product is not currently approved for sale.');
  }

  return product;
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);

    const productId = typeof body?.productId === 'string'
      ? body.productId.trim()
      : '';

    const supplier = typeof body?.supplier === 'string'
      ? body.supplier.trim().toLowerCase()
      : '';

    const sellingPrice = Number(body?.sellingPrice);

    if (supplier !== 'cj' || !productId || productId.length > 200) {
      return NextResponse.json(
        { error: 'A valid CJ product ID is required.' },
        { status: 400 }
      );
    }

    if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
      return NextResponse.json(
        { error: 'Enter a valid selling price.' },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });
    }

    const merchant = await getActiveMerchant(user.id);

    if (!merchant) {
      return NextResponse.json({ error: 'No active store was found.' }, { status: 404 });
    }

    const admin = createAdminClient();

    const { data: connection, error: connectionError } = await admin
      .from('dropshipping_connections')
      .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
      .eq('merchant_id', merchant.id)
      .eq('supplier', 'cj')
      .eq('status', 'connected')
      .maybeSingle();

    if (connectionError || !connection?.api_key ||
        connection.api_key === 'estimation-mode') {
      return NextResponse.json(
        { error: 'Connect a valid CJ API account before importing products.' },
        { status: 409 }
      );
    }

    const { data: existing, error: duplicateError } = await admin
      .from('products')
      .select('id')
      .eq('merchant_id', merchant.id)
      .eq('supplier', 'cj')
      .eq('supplier_product_id', productId)
      .maybeSingle();

    if (duplicateError) {
      return NextResponse.json(
        { error: 'Could not check existing imports.' },
        { status: 500 }
      );
    }

    if (existing) {
      return NextResponse.json(
        { error: 'This CJ product is already imported into this store.' },
        { status: 409 }
      );
    }

    const token = await getCJAccessToken(connection, admin);
    const cj = await fetchCJProduct(productId, token);

    const variantsSource = Array.isArray(cj.stanProducts)
      ? cj.stanProducts
      : [];

    const variants = variantsSource.slice(0, 200).map((variant: any) => ({
      id: String(variant.id || ''),
      vid: String(variant.id || ''),
      pid: String(variant.pid || productId),
      sku: String(variant.sku || ''),
      name: String(variant.nameen || ''),
      variantKey: String(variant.variantkey || ''),
      priceUSD: Number(variant.sellprice || 0),
      sellingPrice,
      inventory: Number(variant.totalInventory || 0),
      image: /^https?:\/\//i.test(String(variant.img || ''))
        ? variant.img
        : null,
      weight: Number(variant.weight || 0),
    }));

    const prices = variants
      .map((variant: any) => variant.priceUSD)
      .filter((price: number) => Number.isFinite(price) && price > 0);

    const fallbackCost = Number(cj.sellprice || 0);
    const supplierCostUSD = prices.length
      ? Math.min(...prices)
      : fallbackCost;

    if (!Number.isFinite(supplierCostUSD) || supplierCostUSD <= 0) {
      return NextResponse.json(
        { error: 'CJ did not return a valid supplier price. Product was not imported.' },
        { status: 422 }
      );
    }

    if (!variants.length) {
      return NextResponse.json(
        { error: 'CJ returned no product variants. Product was not imported.' },
        { status: 422 }
      );
    }

    const title = String(cj.nameen || cj.name || '').trim().slice(0, 500);

    if (!title) {
      return NextResponse.json(
        { error: 'CJ returned no product title.' },
        { status: 422 }
      );
    }

    const images = [...new Set([
      ...collectImages(cj.newImgList),
      ...collectImages(cj.bigimg),
      ...collectImages(cj.img),
      ...variants.map((variant: any) => variant.image).filter(Boolean),
    ])].slice(0, 50).map(url => ({ url }));

    const videos = collectImages(cj.videoList).slice(0, 10);

    const inventory = variants.reduce(
      (total: number, variant: any) => total + Math.max(0, variant.inventory),
      0
    );

    const categoryParts = String(cj.category || '').split('>');
    const category = categoryParts[categoryParts.length - 1]?.trim() || 'General';

    const slugBase = title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 90) || 'cj-product';

    const slug = `${slugBase}-${crypto.randomUUID().slice(0, 8)}`;

    const metadata = {
      source: 'cj-dropshipping',
      supplier: 'cj',
      supplier_product_id: productId,
      supplier_sku: String(cj.sku || ''),
      supplier_cost_currency: 'USD',
      supplier_product_properties: Array.isArray(cj.productProEnSet)
        ? cj.productProEnSet
            .filter((value: any) => typeof value === 'string' && value.trim())
            .map((value: string) => value.trim())
        : [],
      supplier_cost_verified_at: new Date().toISOString(),
      supplier_videos: videos,
      supplier_category: category,
      supplier_sale_status: String(cj.saleStatus),
      supplier_inventory: inventory,
      supplier_shop_name: String(cj.shop_name || cj.supplierNameEn || ''),
      imported_at: new Date().toISOString(),
    };

    const { data: product, error: insertError } = await admin
      .from('products')
      .insert({
        merchant_id: merchant.id,
        name: title,
        slug,
        description: String(cj.description || ''),
        price: sellingPrice,
        compare_at_price: sellingPrice,
        sku: String(cj.sku || '').slice(0, 150) || null,
        inventory_quantity: inventory,
        stock: inventory,
        track_inventory: true,
        is_active: true,
        is_digital: false,
        requires_shipping: true,
        category: category.slice(0, 200),
        images,
        variants,
        options: [],
        supplier: 'cj',
        supplier_product_id: productId,
        supplier_cost: supplierCostUSD,
        supplier_shipping_cost: 0,
        currency_code: String(merchant.currency_code || 'NGN').toUpperCase(),
        metadata,
        auto_sync_price: false,
        auto_sync_stock: true,
      })
      .select('id, name, slug, price, currency_code, supplier_product_id, supplier_cost')
      .single();

    if (insertError) {
      console.error('[dropshipping/import] Insert failed:', insertError);

      if (insertError.code === '23505') {
        return NextResponse.json(
          { error: 'This product has already been imported.' },
          { status: 409 }
        );
      }

      return NextResponse.json(
        { error: 'Product import failed. Please try again.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      product,
      imported: {
        verifiedByCJ: true,
        images: images.length,
        variants: variants.length,
        supplierCostCurrency: 'USD',
        storeCurrency: product.currency_code,
        shipping: 'Must be calculated separately using a CJ shipping quote.',
      },
    });
  } catch (error: any) {
    console.error('[dropshipping/import] Error:', error?.message || error);

    return NextResponse.json(
      { error: error?.message || 'CJ product import failed.' },
      { status: 502 }
    );
  }
}
