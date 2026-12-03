import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';

function signCJRequest(params: Record<string, string>, secret: string): string {
  const sorted = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('&');
  return crypto.createHash('md5').update(sorted + secret).digest('hex');
}

async function getCJProductDetail(apiKey: string, apiSecret: string, productId: string) {
  const params: Record<string, string> = {
    method: 'cjdropshipping.product.detail',
    app_key: apiKey,
    timestamp: Math.floor(Date.now() / 1000).toString(),
    productId,
  };

  params.sign = signCJRequest(params, apiSecret);

  const res = await fetch('https://api.cjdropshipping.com/api/router.do', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });

  const data = await res.json();
  if (!res.ok || data.code !== 200) return null;

  return {
    cost: Number(data.data?.price || 0),
    in_stock: data.data?.status === '1' || data.data?.status === 'active',
  };
}

async function syncDropshipProducts(merchantId?: string) {
  const admin = createAdminClient();

  let productsQuery = admin
    .from('products')
    .select('id, merchant_id, price, supplier_cost, supplier_product_id, auto_sync_price, auto_sync_stock')
    .not('supplier', 'is', null)
    .eq('is_active', true);

  if (merchantId) {
    productsQuery = productsQuery.eq('merchant_id', merchantId);
  }

  const { data: products, error: productsError } = await productsQuery;

  if (productsError) {
    console.error('Dropshipping product lookup failed:', productsError);
    return NextResponse.json({ error: 'Unable to load products for sync.' }, { status: 500 });
  }

  if (!products?.length) {
    return NextResponse.json({
      success: true,
      updated: 0,
      hidden_out_of_stock: 0,
      message: 'No active dropship products to sync.',
    });
  }

  const merchantIds = [...new Set(products.map(product => product.merchant_id).filter(Boolean))];

  if (!merchantIds.length) {
    return NextResponse.json({ success: true, updated: 0, hidden_out_of_stock: 0 });
  }

  const { data: connections, error: connectionsError } = await admin
    .from('dropshipping_connections')
    .select('*')
    .in('merchant_id', merchantIds)
    .eq('supplier', 'cj')
    .eq('status', 'connected');

  if (connectionsError) {
    console.error('Dropshipping connection lookup failed:', connectionsError);
    return NextResponse.json({ error: 'Unable to load supplier connections.' }, { status: 500 });
  }

  const connMap = new Map((connections || []).map(connection => [connection.merchant_id, connection]));

  let updatedCount = 0;
  let outOfStockCount = 0;

  for (const product of products) {
    const conn = connMap.get(product.merchant_id);
    if (!conn || !product.supplier_product_id) continue;

    try {
      const details = await getCJProductDetail(
        conn.api_key,
        conn.api_secret || '',
        product.supplier_product_id
      );

      if (!details) continue;

      const updateData: Record<string, string | number | boolean> = {
        last_synced_at: new Date().toISOString(),
      };

      if (details.cost > 0 && details.cost !== product.supplier_cost) {
        updateData.supplier_cost = details.cost;

        if (product.auto_sync_price) {
          const oldCost = product.supplier_cost || 1;
          const markupRatio = product.price / oldCost;
          updateData.price = Math.round(details.cost * markupRatio);
        }
      }

      if (!details.in_stock && product.auto_sync_stock) {
        updateData.is_active = false;
        outOfStockCount++;
      }

      const { error: updateError } = await admin
        .from('products')
        .update(updateData)
        .eq('id', product.id);

      if (updateError) {
        console.error(`Failed to update product ${product.id}:`, updateError);
      } else {
        updatedCount++;
      }

      await new Promise(resolve => setTimeout(resolve, 200));
    } catch (error) {
      console.error(`Failed to sync product ${product.id}:`, error);
    }
  }

  return NextResponse.json({
    success: true,
    updated: updatedCount,
    hidden_out_of_stock: outOfStockCount,
  });
}

// Vercel Cron: sync all merchants, but only with the server-side cron secret.
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authorization = request.headers.get('authorization');

  if (!cronSecret || authorization !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return syncDropshipProducts();
}

// Dashboard button: sync only the signed-in merchant's active store.
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Not logged in' }, { status: 401 });
  }

  const merchant = await getActiveMerchant(user.id);

  if (!merchant) {
    return NextResponse.json({ error: 'No store found' }, { status: 404 });
  }

  return syncDropshipProducts(merchant.id);
}
