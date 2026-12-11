import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';
import { prepareDescription } from '@/lib/products/description';

export async function PATCH(request: Request) {
  const body = await request.json().catch(() => null);
  const productId = typeof body?.productId === 'string' ? body.productId.trim() : '';
  const input = typeof body?.html === 'string' ? body.html : typeof body?.text === 'string' ? body.text : '';
  const preview = body?.preview === true;

  if (!productId) return NextResponse.json({ error: 'Product ID required.' }, { status: 400 });
  if (input.length > 400000) return NextResponse.json({ error: 'Description too large.' }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });

  const merchant = await getActiveMerchant(user.id);
  if (!merchant) return NextResponse.json({ error: 'Select your active store first (store switcher).' }, { status: 404 });

  const admin = createAdminClient();
  const { data: product } = await admin.from('products')
    .select('id, name, merchant_id, metadata').eq('id', productId).eq('merchant_id', merchant.id).maybeSingle();
  if (!product) return NextResponse.json({ error: 'Product not found in your active store.' }, { status: 404 });

  const { html, text } = prepareDescription(input, product.name);
  if (preview) return NextResponse.json({ html, text });

  const { error } = await admin.from('products')
    .update({ description: text, description_html: html, description_format: 'html', metadata: { ...(product.metadata || {}), description_merchant_edited: true, description_sync: { status: 'merchant_edited', last_synced_at: new Date().toISOString() } } })
    .eq('id', productId).eq('merchant_id', merchant.id);
  if (error) return NextResponse.json({ error: 'Could not save description.' }, { status: 500 });
  return NextResponse.json({ success: true, html, text });
}
