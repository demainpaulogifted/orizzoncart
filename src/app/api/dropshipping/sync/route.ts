import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';
import { getCJAccessToken, fetchCjProductDetail, fetchCjInventory } from '@/lib/dropshipping/cj/server';
import { mergeVariantInventory, totalStock, shouldSyncDescription } from '@/lib/dropshipping/inventory';
import { buildCjDescriptionHtml, prepareDescription } from '@/lib/products/description';

function collectImages(value: any): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.flatMap(collectImages);
  if (typeof value === 'object') return collectImages(value.url || value.imageUrl || value.bigImage || value.img);
  if (typeof value !== 'string') return [];
  const s = value.trim();
  if (!s) return [];
  if (s.startsWith('[') || s.startsWith('{')) { try { return collectImages(JSON.parse(s)); } catch { return []; } }
  return s.split(',').map((x) => x.trim()).filter((x) => /^https?:\/\//i.test(x));
}

async function syncProducts(merchantId?: string) {
  const admin = createAdminClient();
  let query = admin.from('products')
    .select('id, name, merchant_id, price, supplier_cost, supplier_product_id, variants, metadata, is_active, description, description_html, description_format, auto_sync_stock')
    .eq('supplier', 'cj').not('supplier_product_id', 'is', null);
  if (merchantId) query = query.eq('merchant_id', merchantId);
  const { data: products, error } = await query;
  if (error) return NextResponse.json({ error: 'Unable to load CJ products.' }, { status: 500 });
  if (!products?.length) return NextResponse.json({ success: true, updated: 0, failed: 0, message: 'No CJ products.' });

  const merchantIds = [...new Set(products.map((p: any) => p.merchant_id))];
  const { data: connections } = await admin.from('dropshipping_connections')
    .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
    .in('merchant_id', merchantIds).eq('supplier', 'cj').eq('status', 'connected');
  const connByMerchant = new Map((connections || []).map((c: any) => [c.merchant_id, c]));
  const tokenByConn = new Map<string, string>();

  let updated = 0, failed = 0, stockChanges = 0, descSynced = 0;
  for (const product of products) {
    const now = new Date().toISOString();
    try {
      const connection: any = connByMerchant.get(product.merchant_id);
      if (!connection?.api_key) throw new Error('No connected CJ account.');
      let token = tokenByConn.get(connection.id);
      if (!token) { token = await getCJAccessToken(connection, admin); tokenByConn.set(connection.id, token); }

      const inventory = await fetchCjInventory(product.supplier_product_id, token);
      if (!inventory) throw new Error('CJ inventory unavailable (will retry next run).');
      const merged = mergeVariantInventory(product.variants || [], inventory.byVid);
      const stock = totalStock(merged);
      const oldStock = Number(product.metadata?.supplier_inventory ?? totalStock(product.variants || []));
      if (stock !== oldStock) stockChanges++;

      const updateData: Record<string, any> = {
        variants: merged,
        inventory_quantity: stock,
        stock,
        last_synced_at: now,
        metadata: {
          ...(product.metadata || {}),
          supplier_inventory: stock,
          supplier_stock_verified_at: now,
          supplier_warehouse_inventory: inventory.rows,
          warehouse_origins: inventory.origins,
          sync_error: null,
        },
      };

      // Automatic description sync (preserves merchant customizations; corrects existing products).
      if (shouldSyncDescription(product.metadata)) {
        try {
          const detail = await fetchCjProductDetail(product.supplier_product_id, token);
          const images = [...new Set([...collectImages(detail.newImgList), ...collectImages(detail.bigimg), ...collectImages(detail.img), ...merged.map((v: any) => v.image).filter(Boolean)])];
          const built = buildCjDescriptionHtml(detail, { productName: product.name || detail.nameen || 'Product', images });
          updateData.description = built.text;
          updateData.description_html = built.html;
          updateData.description_original = String(detail.description ?? '');
          updateData.description_format = 'html';
          updateData.metadata.description_sync = { status: 'synced', last_synced_at: now };
          descSynced++;
        } catch (descErr: any) {
          // CJ detail failed: at least sanitize any legacy raw HTML so it never displays as text.
          if (!product.description_html && product.description) {
            const prepared = prepareDescription(product.description, product.name || 'Product');
            updateData.description = prepared.text;
            updateData.description_html = prepared.html;
            updateData.description_format = 'html';
            updateData.metadata.description_sync = { status: 'sanitized_local', last_synced_at: now, error: String(descErr?.message || descErr) };
          } else {
            updateData.metadata.description_sync = { status: 'error', last_synced_at: now, error: String(descErr?.message || descErr) };
          }
        }
      }

      const { error: upErr } = await admin.from('products').update(updateData).eq('id', product.id);
      if (upErr) throw upErr;
      updated++;
    } catch (err: any) {
      failed++;
      await admin.from('products').update({
        metadata: { ...(product.metadata || {}), sync_error: String(err?.message || err).slice(0, 300), sync_error_at: now },
      }).eq('id', product.id);
    }
  }
  return NextResponse.json({ success: failed === 0, updated, failed, inventory_updates: stockChanges, descriptions_synced: descSynced, merchant_selling_prices_preserved: true, merchant_disabled_products_preserved: true });
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return syncProducts();
}

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });
  const merchant = await getActiveMerchant(user.id);
  if (!merchant) return NextResponse.json({ error: 'Select your active store first.' }, { status: 404 });
  return syncProducts(merchant.id);
}
