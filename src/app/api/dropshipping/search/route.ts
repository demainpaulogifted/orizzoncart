import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';
import { getCJAccessToken } from '@/lib/dropshipping/cj/server';

const CJ_API = 'https://developers.cjdropshipping.com/api2.0/v1';

async function obtainAccessToken(connection: any, admin: any) {
  let accessToken = connection.access_token || '';
  let refreshToken = connection.refresh_token || '';
  const expiresAt = connection.token_expires_at
    ? Date.parse(connection.token_expires_at)
    : 0;

  if (accessToken && Number.isFinite(expiresAt) && expiresAt > Date.now() + 5 * 60_000) {
    return { accessToken, error: null as string | null };
  }

  const authenticate = async (url: string, payload: object) => {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      return { response, data };
    } catch {
      return { response: null, data: {} };
    }
  };

  let result = refreshToken
    ? await authenticate(`${CJ_API}/authentication/refreshAccessToken`, { refreshToken })
    : await authenticate(`${CJ_API}/authentication/getAccessToken`, { apiKey: connection.api_key });

  if ((!result.response?.ok || result.data.code !== 200 || !result.data.data?.accessToken) && refreshToken) {
    result = await authenticate(`${CJ_API}/authentication/getAccessToken`, {
      apiKey: connection.api_key,
    });
  }

  if (!result.response?.ok || result.data.code !== 200 || !result.data.data?.accessToken) {
    return {
      accessToken: '',
      error: result.data.message || 'CJ authentication failed. Reconnect your CJ account.',
    };
  }

  accessToken = result.data.data.accessToken;
  refreshToken = result.data.data.refreshToken || refreshToken;

  const { error } = await admin
    .from('dropshipping_connections')
    .update({
      access_token: accessToken,
      refresh_token: refreshToken || null,
      token_expires_at: result.data.data.accessTokenExpiryDate || null,
      last_verified_at: new Date().toISOString(),
    })
    .eq('id', connection.id);

  if (error) {
    return { accessToken: '', error: 'CJ token refreshed, but OrizzonCart could not save it. Check the connection database migration.' };
  }

  return { accessToken, error: null as string | null };
}

function normalizeProduct(product: any) {
  const rawImages = [
    product.bigImage,
    ...(Array.isArray(product.imageList) ? product.imageList : []),
    ...(Array.isArray(product.images) ? product.images : []),
  ].filter(Boolean);

  const images = [...new Set(rawImages.map((image: any) =>
    typeof image === 'string' ? image : image.imageUrl || image.url || image.bigImage
  ).filter((url: unknown): url is string =>
    typeof url === 'string' && /^https?:\/\//i.test(url)
  ))];

  const videos = Array.isArray(product.videoList)
    ? product.videoList.map((video: any) =>
        typeof video === 'string' ? video : video.videoUrl || video.url
      ).filter((url: unknown): url is string =>
        typeof url === 'string' && /^https?:\/\//i.test(url)
      )
    : [];

  const cost = Number(product.nowPrice ?? product.discountPrice ?? product.sellPrice ?? 0);

  return {
    supplier_product_id: String(product.id || product.productId || product.sku || ''),
    title: product.nameEn || product.productNameEn || product.name || 'Untitled CJ product',
    description: product.description || product.productDescEn || '',
    images: images.map((url) => ({ url })),
    videos,
    cost: Number.isFinite(cost) ? cost : 0,
    shipping_cost: 0,
    category: product.categoryName || product.categoryNameEn || 'General',
    sku: product.sku || '',
    spu: product.spu || '',
    inStock: Number(product.stock ?? product.inventory ?? 0) > 0,
    raw: product,
  };
}

export async function POST(request: Request) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'A valid JSON request body is required.' }, { status: 400 });
  }

  const supplier = typeof body?.supplier === 'string' ? body.supplier : '';
  const keyword = typeof body?.keyword === 'string' ? body.keyword.trim() : '';
  const page = Math.max(1, Math.min(1000, Number.parseInt(String(body?.page ?? '1'), 10) || 1));
  const size = Math.max(1, Math.min(100, Number.parseInt(String(body?.size ?? '20'), 10) || 20));
  const countryCode = typeof body?.countryCode === 'string'
    ? body.countryCode.trim().toUpperCase()
    : '';

  if (!supplier) {
    return NextResponse.json({ error: 'A supplier is required.' }, { status: 400 });
  }
  if (supplier !== 'cj') {
    return NextResponse.json({ error: 'This supplier is not supported by this search route yet.' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });

  const merchant = await getActiveMerchant(user.id);
  if (!merchant) return NextResponse.json({ error: 'No active store was found.' }, { status: 404 });

  const admin = createAdminClient();
  const { data: connection, error: connectionError } = await admin
    .from('dropshipping_connections')
    .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
    .eq('merchant_id', merchant.id)
    .eq('supplier', 'cj')
    .eq('status', 'connected')
    .maybeSingle();

  if (connectionError) {
    return NextResponse.json({ error: 'Could not load the CJ connection.' }, { status: 500 });
  }
  if (!connection?.api_key) {
    return NextResponse.json({
      error: 'CJ is not connected to this OrizzonCart store. Connect CJ in your store dashboard.',
    }, { status: 400 });
  }

  let token: string;
  try { token = await getCJAccessToken(connection, admin); }
  catch (e: any) { return NextResponse.json({ error: e?.message || 'CJ authentication failed.' }, { status: 502 }); }

  const params = new URLSearchParams({
    page: String(page),
    size: String(size),
    features: 'enable_description,enable_category,enable_video',
  });
  if (keyword) params.set('keyWord', keyword);
  if (countryCode) params.set('countryCode', countryCode);

  let response: Response;
  try {
    response = await fetch(`${CJ_API}/product/listV2?${params.toString()}`, {
      headers: {
        'CJ-Access-Token': token,
        Accept: 'application/json',
      },
      cache: 'no-store',
    });
  } catch {
    return NextResponse.json({ error: 'Could not reach CJ product search. Try again.' }, { status: 502 });
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.code !== 200) {
    return NextResponse.json(
      { error: payload.message || `CJ product search failed (HTTP ${response.status}).` },
      { status: response.status >= 400 && response.status < 500 ? response.status : 502 },
    );
  }

  const content = payload.data?.content;
  const productList = Array.isArray(content)
    ? content.flatMap((group: any) =>
        Array.isArray(group?.productList) ? group.productList : []
      )
    : Array.isArray(payload.data?.productList)
      ? payload.data.productList
      : [];

  const products = productList
    .map(normalizeProduct)
    .filter((product: any) => product.supplier_product_id && product.title);

  const total = Number(
    payload.data?.totalRecords ?? payload.data?.total ?? payload.data?.totalCount ?? products.length
  );
  const totalPages = Number(payload.data?.totalPages ?? 0);

  return NextResponse.json({
    products,
    source: 'cj-api-v2',
    page,
    size,
    total: Number.isFinite(total) ? total : products.length,
    hasMore: Number.isFinite(totalPages) && totalPages > 0
      ? page < totalPages
      : products.length === size,
  });
}
