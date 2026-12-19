import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { getMarketplaceCountryCode } from '@/lib/geo/marketplace-country';
import { quoteCjShippingPackages } from '@/lib/dropshipping/freight-packages';
import { readCjSettings, filterPermittedOptions } from '@/lib/dropshipping/shipping-settings';
import { toCustomerOptions } from '@/lib/dropshipping/checkout-quote';
import { getShippingZoneForState, getShippingZoneFee, hasConfiguredZoneFee } from '@/lib/shipping-utils';

export const dynamic = 'force-dynamic';

/**
 * Customer-facing CJ multi-parcel quotation. Each warehouse/carrier parcel is
 * quoted separately with real CJ freight; one FX snapshot prices all parcels.
 * Unshippable items are named so the customer can remove them. No invented
 * shipping, no fallback to the merchant flat fee when CJ items are present.
 */
export async function POST(request: NextRequest) {
  let cjIdentified = false;
  try {
    const body = await request.json();
    const storeSlug = String(body?.store_slug || '').trim();
    const items = Array.isArray(body?.items) ? body.items : [];
    const state = String(body?.destination?.state || '').trim();
    const zip = String(body?.destination?.zip || body?.destination?.postal_code || '').trim();
    if (!storeSlug || !items.length) return NextResponse.json({ error: 'Store and cart items are required.' }, { status: 400 });
    if (items.length > 20) return NextResponse.json({ error: 'Too many items for one quotation.' }, { status: 400 });

    const admin = createAdminClient();
    const { data: merchant } = await admin.from('merchants')
      .select('id, store_slug, country_code, currency_code, is_active, is_verified, is_on_marketplace, payment_receiving_status, cart_status, checkout_status, maintenance_expires_at, shipping_flat_fee')
      .eq('store_slug', storeSlug).maybeSingle();
    if (!merchant) return NextResponse.json({ error: 'Store not found.' }, { status: 404 });

    const marketplaceCountry = await getMarketplaceCountryCode();
    const merchantCountry = String(merchant.country_code || '').toUpperCase();
    const currencyCode = String(merchant.currency_code || '').toUpperCase();
    if (!merchantCountry || !currencyCode) return NextResponse.json({ error: 'This store has not configured its country and currency.' }, { status: 400 });
    if (merchantCountry !== marketplaceCountry) return NextResponse.json({ error: 'This store does not belong to your selected country marketplace.' }, { status: 403 });
    const expired = merchant.maintenance_expires_at && new Date(merchant.maintenance_expires_at) < new Date();
    if (expired || merchant.is_active !== true || merchant.is_verified !== true || merchant.is_on_marketplace !== true ||
      merchant.payment_receiving_status !== 'ACTIVE' || merchant.cart_status !== 'ENABLED' || merchant.checkout_status !== 'ENABLED') {
      return NextResponse.json({ error: 'This store is in showcase mode and is not accepting orders yet.' }, { status: 403 });
    }

    const productIds = [...new Set(items.map((i: any) => String(i.product_id || '')).filter(Boolean))];
    const { data: products } = await admin.from('products')
      .select('id, name, price, is_active, is_digital, supplier, supplier_product_id, variants, stock, track_inventory, allow_backorders')
      .in('id', productIds).eq('merchant_id', merchant.id);
    const valid = (products || []).filter((p: any) => p.is_active);
    const nameById = new Map<string, string>(valid.map((p: any) => [String(p.id), String(p.name || '')]));

    const cjItems: Array<{ vid: string; quantity: number; product_id: string }> = [];
    let nonCjPhysicalSubtotal = 0;
    for (const item of items) {
      const product = valid.find((p: any) => p.id === item.product_id);
      if (!product) return NextResponse.json({ error: 'A product in your cart is no longer available.' }, { status: 400 });
      const quantity = Number(item.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return NextResponse.json({ error: 'Invalid product quantity.' }, { status: 400 });
      const variants = Array.isArray(product.variants) ? product.variants : [];
      const requested = String(item.variant_id || '').trim();
      const variant = variants.length ? variants.find((v: any) => String(v.id || '') === requested || String(v.vid || '') === requested) : null;
      if (variants.length && !variant) return NextResponse.json({ error: `The selected option for ${product.name} is unavailable.` }, { status: 400 });
      if (!variants.length && requested) return NextResponse.json({ error: `The selected option for ${product.name} is invalid.` }, { status: 400 });
      if (product.supplier === 'cj') {
        const vid = String(variant?.vid || variant?.id || '');
        if (!vid) return NextResponse.json({ error: 'CJ variant could not be verified for a cart item. Re-import or re-select the product.', has_cj_items: true }, { status: 400 });
        cjItems.push({ vid, quantity, product_id: product.id });
      } else if (product.is_digital !== true) {
        const price = Number(variant?.sellingPrice ?? product.price);
        nonCjPhysicalSubtotal += (Number.isFinite(price) ? price : 0) * quantity;
      }
    }

    if (!cjItems.length) return NextResponse.json({ has_cj_items: false });
    cjIdentified = true;

    const { data: connection } = await admin.from('dropshipping_connections')
      .select('id, meta').eq('merchant_id', merchant.id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
    const permitted = readCjSettings(connection).allowedShippingMethods;

    let quote;
    try {
      quote = await quoteCjShippingPackages(admin, {
        merchantId: merchant.id, storeCurrency: currencyCode, items: cjItems,
        destination: { countryCode: merchantCountry, province: state, zip },
      });
    } catch (e: any) {
      return NextResponse.json({ error: e?.message || 'Verified supplier delivery is unavailable for this destination.', code: e?.code || 'SUPPLIER_FREIGHT_UNAVAILABLE', has_cj_items: true, unshippable: e?.unshippable || [] }, { status: 422 });
    }

    const packages: any[] = [];
    for (const p of quote.packages) {
      const opts = filterPermittedOptions(p.options, permitted);
      if (!opts.length) {
        return NextResponse.json({ error: `No CJ delivery method is available for the parcel from ${p.origin}. Delivery is unavailable.`, code: 'NO_SHIPPING_OPTIONS', has_cj_items: true }, { status: 422 });
      }
      const customer = toCustomerOptions(opts, quote.fx);
      if (!customer) return NextResponse.json({ error: 'Exchange rate unavailable - supplier delivery cannot be priced in your store currency yet. Please try again shortly.', code: 'FX_UNAVAILABLE', has_cj_items: true }, { status: 422 });
      packages.push({
        group_key: p.group_key, origin: p.origin,
        items: p.items.map((i: any) => ({ ...i, product_name: nameById.get(String(i.product_id)) || '' })),
        options: customer,
      });
    }
    const unshippable = (quote.unshippable || []).map((u: any) => ({ ...u, product_name: nameById.get(String(u.product_id)) || '' }));

    let merchantFee: number | null = 0;
    let merchantLabel = 'Store delivery';
    if (nonCjPhysicalSubtotal > 0) {
      const { data: zones } = await admin.from('shipping_zones').select('*').eq('merchant_id', merchant.id);
      if (zones && zones.length > 0) {
        if (!state) { merchantFee = null; merchantLabel = 'Enter your state to calculate the store delivery fee'; }
        else {
          const zone = getShippingZoneForState(zones, state);
          if (!zone) return NextResponse.json({ error: 'This merchant does not currently deliver to your selected state.', has_cj_items: true }, { status: 400 });
          if (!hasConfiguredZoneFee(zone)) return NextResponse.json({ error: 'Merchant delivery not configured. Please contact store.', has_cj_items: true }, { status: 400 });
          merchantFee = getShippingZoneFee(zone, nonCjPhysicalSubtotal);
          merchantLabel = zone.zone_name || merchantLabel;
        }
      } else {
        const legacyFlatFee = merchantCountry === 'NG' ? null : 0;
        const configured = merchant.shipping_flat_fee == null ? legacyFlatFee : Number(merchant.shipping_flat_fee);
        if (configured === null || !Number.isFinite(configured) || configured < 0) {
          return NextResponse.json({ error: 'Merchant delivery not configured. Please contact store.', has_cj_items: true }, { status: 400 });
        }
        merchantFee = configured;
      }
    }

    return NextResponse.json({
      has_cj_items: true,
      currency: currencyCode,
      destination_country: merchantCountry,
      packages,
      unshippable,
      shipping_quote_id: quote.quoteId,
      shipping_quote_quoted_at: quote.quotedAt,
      shipping_quote_expires_at: quote.expiresAt,
      merchant_delivery_fee: merchantFee,
      merchant_delivery_label: merchantLabel,
      fx: quote.fx ? { rate: quote.fx.rate, provider: quote.fx.provider, fetched_at: quote.fx.fetched_at } : null,
    });
  } catch (e: any) {
    console.error('Shipping options error:', e);
    return NextResponse.json({ error: e?.message || 'Could not quote delivery.', ...(cjIdentified ? { has_cj_items: true } : {}) }, { status: 500 });
  }
}
