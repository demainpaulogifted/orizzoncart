import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getActiveMerchant } from '@/lib/active-merchant';
import { quoteCjShipping, selectShippingOption, convertedFreight } from '@/lib/dropshipping/freight';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });
    const merchant = await getActiveMerchant(user.id);
    if (!merchant) return NextResponse.json({ error: 'Select your active store first.' }, { status: 404 });

    const admin = createAdminClient();
    const destination = {
      countryCode: String(body?.destination?.countryCode || body?.countryCode || '').toUpperCase(),
      province: String(body?.destination?.province || body?.province || ''),
      zip: String(body?.destination?.zip || body?.zip || ''),
      houseNumber: String(body?.destination?.houseNumber || ''),
    };

    let items: Array<{ vid: string; quantity: number; product_id?: string }> = [];
    const productId: string | null = typeof body?.productId === 'string' ? body.productId : null;

    if (body?.orderId) {
      const { data: order } = await admin.from('orders').select('id, merchant_id').eq('id', body.orderId).maybeSingle();
      if (!order || order.merchant_id !== merchant.id) return NextResponse.json({ error: 'Order not found in your active store.' }, { status: 404 });
      const { data: rows } = await admin.from('order_items').select('product_id, quantity, cj_vid, variant_id, products(supplier, variants)').eq('order_id', order.id);
      for (const r of rows || []) {
        if ((r as any).products?.supplier !== 'cj') continue;
        const vid = String((r as any).cj_vid || (r as any).variant_id || '');
        if (vid) items.push({ vid, quantity: Number((r as any).quantity), product_id: (r as any).product_id });
      }
    } else if (Array.isArray(body?.items) && body.items.length) {
      items = body.items.map((i: any) => ({ vid: String(i.vid || ''), quantity: Number(i.quantity), product_id: i.product_id }));
    } else if (productId) {
      const { data: product } = await admin.from('products').select('id, variants').eq('id', productId).eq('merchant_id', merchant.id).maybeSingle();
      if (!product) return NextResponse.json({ error: 'Product not found in your active store.' }, { status: 404 });
      const vid = String(body?.vid || product.variants?.[0]?.vid || product.variants?.[0]?.id || '');
      if (!vid) return NextResponse.json({ error: 'A CJ variant ID is required.' }, { status: 400 });
      items = [{ vid, quantity: Math.max(1, Number(body?.quantity) || 1), product_id: product.id }];
    }

    if (!items.length) return NextResponse.json({ error: 'No CJ items to quote.' }, { status: 400 });

    const quote = await quoteCjShipping(admin, {
      merchantId: merchant.id, storeCurrency: String(merchant.currency_code || '').toUpperCase(),
      items, destination, origins: Array.isArray(body?.origins) ? body.origins : [],
    });
    const selected = selectShippingOption(quote.options, body?.method, body?.origin);
    const storeCost = selected ? convertedFreight(selected, quote.fx) : null;

    if (body?.orderId && selected) {
      await admin.from('orders').update({
        supplier_shipping_cost_usd: selected.totalUSD,
        supplier_shipping_method: selected.logisticName,
        supplier_shipping_quote: { selected, options: quote.options, fx: quote.fx, quotedAt: quote.quotedAt, expiresAt: quote.expiresAt, quoteId: quote.quoteId, destination },
        ...(storeCost != null ? { supplier_shipping_cost: storeCost } : {}),
      }).eq('id', body.orderId).eq('merchant_id', merchant.id);
    }

    return NextResponse.json({
      verified: true, options: quote.options, selected, fx: quote.fx,
      shipping_cost: storeCost, shipping_cost_usd: selected?.totalUSD ?? null,
      quotedAt: quote.quotedAt, expiresAt: quote.expiresAt, quoteId: quote.quoteId,
      note: storeCost == null ? 'Exchange rate unavailable - display conversion pending; USD quote is verified.' : undefined,
    });
  } catch (error: any) {
    const code = error?.code || 'SUPPLIER_FREIGHT_UNAVAILABLE';
    return NextResponse.json({ error: error?.message || 'CJ freight quotation failed.', code }, { status: code === 'NO_SHIPPING_OPTIONS' || code === 'WAREHOUSE_ORIGIN_UNKNOWN' ? 422 : 502 });
  }
}
