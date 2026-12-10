import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';

const CJ_API = 'https://developers.cjdropshipping.com/api2.0/v1';

async function getAccessToken(connection: any, admin: any) {
  let accessToken = connection.access_token || '';
  let refreshToken = connection.refresh_token || '';
  const expiry = connection.token_expires_at
    ? Date.parse(connection.token_expires_at)
    : 0;

  if (accessToken && Number.isFinite(expiry) && expiry > Date.now() + 5 * 60_000) {
    return accessToken;
  }

  const authenticate = async (path: string, payload: object) => {
    const response = await fetch(`${CJ_API}/authentication/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  };

  let result = refreshToken
    ? await authenticate('refreshAccessToken', { refreshToken })
    : await authenticate('getAccessToken', { apiKey: connection.api_key });

  if ((!result.response.ok || result.data.code !== 200 || !result.data.data?.accessToken) && refreshToken) {
    result = await authenticate('getAccessToken', { apiKey: connection.api_key });
  }

  if (!result.response.ok || result.data.code !== 200 || !result.data.data?.accessToken) {
    throw new Error(result.data.message || 'CJ authentication failed.');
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

  if (error) throw new Error('Could not save refreshed CJ credentials.');
  return accessToken;
}

async function cjPost(path: string, token: string, body: object) {
  const response = await fetch(`${CJ_API}${path}`, {
    method: 'POST',
    headers: {
      'CJ-Access-Token': token,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.code !== 200) {
    throw new Error(payload.message || `CJ request failed (${response.status}).`);
  }
  return payload.data;
}

async function getProductSnapshot(productId: string, token: string) {
  const detail = await cjPost('/product/productDetail/query', token, { id: productId });
  const variants = Array.isArray(detail?.stanProducts) ? detail.stanProducts : [];

  if (!variants.length) {
    throw new Error('CJ returned no variants for this product.');
  }

  const inventoryData = await fetch(
    `${CJ_API}/product/stock/getInventoryByPid?pid=${encodeURIComponent(productId)}`,
    {
      headers: { 'CJ-Access-Token': token, Accept: 'application/json' },
      cache: 'no-store',
    }
  );
  const inventoryPayload = await inventoryData.json().catch(() => ({}));

  if (!inventoryData.ok || inventoryPayload.code !== 200) {
    throw new Error(inventoryPayload.message || 'Could not retrieve CJ variant inventory.');
  }

  const inventoryRows = inventoryPayload.data?.variantInventories;

  if (!Array.isArray(inventoryRows)) {
    throw new Error('CJ returned an unexpected variant inventory response.');
  }

  const inventoryByVariant = new Map<string, number>();
  const warehouseInventoryMap = new Map<
    string,
    { vid: string; countryCode: string; inventory: number; verifiedWarehouse: number }
  >();

  for (const variantRow of inventoryRows) {
    const variantId = String(variantRow.vid || '').trim();

    if (!variantId || !Array.isArray(variantRow.inventory)) continue;

    for (const warehouse of variantRow.inventory) {
      const countryCode = String(warehouse.countryCode || '')
        .trim()
        .toUpperCase();
      const quantity = Number(warehouse.totalInventory);
      const verifiedWarehouse = Number(warehouse.verifiedWarehouse);

      if (
        !countryCode ||
        !/^[A-Z]{2}$/.test(countryCode) ||
        !Number.isFinite(quantity) ||
        quantity < 0 ||
        ![1, 2].includes(verifiedWarehouse)
      ) {
        continue;
      }

      const safeQuantity = Math.floor(quantity);

      // Only verified warehouses count as sellable inventory.
      if (verifiedWarehouse === 1) {
        inventoryByVariant.set(
          variantId,
          (inventoryByVariant.get(variantId) || 0) + safeQuantity
        );
      }

      const key = `${variantId}:${countryCode}:${verifiedWarehouse}`;
      const existing = warehouseInventoryMap.get(key);

      if (existing) {
        existing.inventory += safeQuantity;
      } else {
        warehouseInventoryMap.set(key, {
          vid: variantId,
          countryCode,
          inventory: safeQuantity,
          verifiedWarehouse,
        });
      }
    }
  }

  const warehouseInventory = Array.from(warehouseInventoryMap.values());

  const productProperties = Array.isArray(detail?.productProEnSet)
    ? detail.productProEnSet
        .filter((value: any) => typeof value === 'string' && value.trim())
        .map((value: string) => value.trim())
    : [];

  const normalizedVariants = variants.map((variant: any) => {
    const id = String(variant.id || '');
    const cost = Number(variant.sellprice || 0);
    const inventory = inventoryByVariant.get(id) || 0;

    return {
      id,
      vid: id,
      pid: String(variant.pid || productId),
      sku: String(variant.sku || ''),
      name: String(variant.nameen || ''),
      variantKey: String(variant.variantkey || ''),
      priceUSD: Number.isFinite(cost) ? cost : 0,
      inventory: Number.isFinite(inventory) ? inventory : 0,
      image: variant.img || null,
    };
  });

  const costs = normalizedVariants.map((v: any) => v.priceUSD).filter((v: number) => v > 0);
  if (!costs.length) throw new Error('CJ returned no valid variant supplier prices.');

  return {
    variants: normalizedVariants,
    supplierCost: Math.min(...costs),
    inventory: normalizedVariants.reduce((sum: number, v: any) => sum + v.inventory, 0),
    inStock: normalizedVariants.some((v: any) => v.inventory > 0),
    productProperties,
    warehouseInventory,
  };
}

async function syncDropshipProducts(merchantId?: string) {
  const admin = createAdminClient();

  let query = admin
    .from('products')
    .select('id, merchant_id, price, supplier_cost, supplier_product_id, variants, metadata, auto_sync_price, auto_sync_stock')
    .eq('supplier', 'cj')
    .eq('is_active', true)
    .not('supplier_product_id', 'is', null);

  if (merchantId) query = query.eq('merchant_id', merchantId);

  const { data: products, error } = await query;
  if (error) {
    console.error('[CJ sync] Product lookup failed:', error);
    return NextResponse.json({ error: 'Unable to load CJ products.' }, { status: 500 });
  }

  if (!products?.length) {
    return NextResponse.json({ success: true, updated: 0, failed: 0, message: 'No active CJ products.' });
  }

  const merchantIds = [...new Set(products.map((p: any) => p.merchant_id).filter(Boolean))];
  const { data: connections, error: connectionError } = await admin
    .from('dropshipping_connections')
    .select('*')
    .in('merchant_id', merchantIds)
    .eq('supplier', 'cj')
    .eq('status', 'connected');

  if (connectionError) {
    return NextResponse.json({ error: 'Unable to load CJ connections.' }, { status: 500 });
  }

  const connectionMap = new Map((connections || []).map((c: any) => [c.merchant_id, c]));
  const tokenMap = new Map<string, string>();
  let updated = 0;
  let failed = 0;
  let stockChanges = 0;
  let priceChanges = 0;

  for (const product of products) {
    try {
      const connection: any = connectionMap.get(product.merchant_id);
      if (!connection) throw new Error('No connected CJ account for this merchant.');

      let token: string | undefined = tokenMap.get(connection.id);
      if (!token) {
        const refreshedToken = await getAccessToken(connection, admin);
        tokenMap.set(connection.id, refreshedToken);
        token = refreshedToken;
      }
      if (!token) throw new Error('CJ access token is unavailable.');

      const snapshot = await getProductSnapshot(product.supplier_product_id, token);
      const oldVariants = Array.isArray(product.variants) ? product.variants : [];
      const oldVariantMap = new Map(oldVariants.map((v: any) => [String(v.id || v.vid || ''), v]));

      const mergedVariants = snapshot.variants.map((fresh: any) => {
        const old: any = oldVariantMap.get(fresh.id);
        return {
          ...old,
          ...fresh,
          // Keep any merchant-specific variant selling price fields intact.
          ...(old?.sellingPrice !== undefined ? { sellingPrice: old.sellingPrice } : {}),
        };
      });

      const oldCost = Number(product.supplier_cost || 0);
      const costChanged = Math.abs(snapshot.supplierCost - oldCost) > 0.000001;
      const oldStock = Number(product.metadata?.supplier_inventory ?? oldVariants.reduce(
        (sum: number, v: any) => sum + Math.max(0, Number(v.inventory || 0)), 0
      ));
      const stockChanged = snapshot.inventory !== oldStock;

      const updateData: Record<string, any> = {
        variants: mergedVariants,
        supplier_cost: snapshot.supplierCost,
        metadata: {
          ...(product.metadata || {}),
          supplier_cost_currency: 'USD',
          supplier_cost_verified_at: new Date().toISOString(),
          supplier_inventory: snapshot.inventory,
          supplier_stock_verified_at: new Date().toISOString(),
          supplier_product_properties: snapshot.productProperties,
          supplier_warehouse_inventory: snapshot.warehouseInventory,
          supplier_warehouse_inventory_verified_at: new Date().toISOString(),
          supplier_sale_status: 'checked',
        },
        last_synced_at: new Date().toISOString(),
      };

      if (product.auto_sync_stock) {
        updateData.inventory_quantity = snapshot.inventory;
        updateData.stock = snapshot.inventory;
        // Preserve the merchant's active/inactive listing decision.
      }

      // Supplier costs update automatically. Merchant selling price is deliberately preserved.
      if (costChanged) priceChanges++;
      if (stockChanged) stockChanges++;

      const { error: updateError } = await admin
        .from('products')
        .update(updateData)
        .eq('id', product.id);

      if (updateError) throw updateError;
      updated++;
      await new Promise(resolve => setTimeout(resolve, 250));
    } catch (err: any) {
      failed++;
      console.error(`[CJ sync] Product ${product.id} failed:`, err?.message || err);
    }
  }

  return NextResponse.json({
    success: failed === 0,
    updated,
    failed,
    supplier_price_updates: priceChanges,
    inventory_updates: stockChanges,
    merchant_selling_prices_preserved: true,
  });
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return syncDropshipProducts();
}

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });

  const merchant = await getActiveMerchant(user.id);
  if (!merchant) return NextResponse.json({ error: 'No active store found.' }, { status: 404 });

  return syncDropshipProducts(merchant.id);
}
