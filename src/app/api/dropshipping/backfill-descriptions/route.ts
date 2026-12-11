import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';
import { getCJAccessToken, fetchCjProductDetail } from '@/lib/dropshipping/cj/server';
import { buildCjDescriptionHtml, prepareDescription } from '@/lib/products/description';

async function backfill(merchantId?: string, limit = 40) {
  const admin = createAdminClient();
  let q = admin.from('products')
    .select('id, merchant_id, name, supplier_product_id, description, description_html, description_format, metadata')
    .eq('supplier', 'cj').not('supplier_product_id', 'is', null)
    .or('description_html.is.null,description_format.neq.html').limit(limit);
  if (merchantId) q = q.eq('merchant_id', merchantId);
  const { data: products } = await q;
  let fixed = 0, failed = 0;
  const conns = new Map<string, any>();
  for (const p of products || []) {
    const now = new Date().toISOString();
    try {
      let conn = conns.get(p.merchant_id);
      if (!conn) {
        const { data } = await admin.from('dropshipping_connections')
          .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
          .eq('merchant_id', p.merchant_id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
        conn = data; conns.set(p.merchant_id, conn);
      }
      let html: string, text: string, original: string | null = null;
      if (conn?.api_key) {
        try {
          const token = await getCJAccessToken(conn, admin);
          const detail = await fetchCjProductDetail(p.supplier_product_id, token);
          const built = buildCjDescriptionHtml(detail, { productName: p.name || 'Product', images: [] });
          html = built.html; text = built.text; original = String(detail.description ?? '');
        } catch {
          const prepared = prepareDescription(p.description || '', p.name || 'Product');
          html = prepared.html; text = prepared.text;
        }
      } else {
        const prepared = prepareDescription(p.description || '', p.name || 'Product');
        html = prepared.html; text = prepared.text;
      }
      await admin.from('products').update({
        description: text, description_html: html, description_format: 'html',
        ...(original != null ? { description_original: original } : {}),
        metadata: { ...(p.metadata || {}), description_sync: { status: 'backfilled', last_synced_at: now } },
      }).eq('id', p.id);
      fixed++;
    } catch { failed++; }
  }
  return { fixed, failed, remaining_hint: 'Re-run until fixed=0 to backfill all existing products.' };
}

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });
  const merchant = await getActiveMerchant(user.id);
  if (!merchant) return NextResponse.json({ error: 'Select your active store first.' }, { status: 404 });
  return NextResponse.json(await backfill(merchant.id, 200));
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json(await backfill(undefined, 40));
}
