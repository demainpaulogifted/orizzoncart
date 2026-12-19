import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get('slug');

  if (!slug) {
    return NextResponse.json(
      { error: 'slug required' },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  const { data: merchant } = await admin
    .from('merchants')
    .select(
      'id, country_code, currency_code, is_active, is_verified, is_on_marketplace, cart_status, checkout_status, payment_receiving_status, maintenance_expires_at, shipping_mode, shipping_flat_fee, shipping_pickup_address, shipping_offer_delivery, shipping_offer_pickup, shipping_offer_local, shipping_local_label'
    )
    .eq('store_slug', slug)
    .single();

  if (!merchant) {
    return NextResponse.json(
      { error: 'Store not found' },
      { status: 404 }
    );
  }

  // Load the merchant's delivery zones. Select '*' so this works whether the
  // table stores the amount as 'fee' or 'flat_fee'; both are normalised below.
  const { data: zones, error: zonesError } = await admin
    .from('shipping_zones')
    .select('*')
    .eq('merchant_id', merchant.id)
    .order('created_at', { ascending: true });

  if (zonesError) {
    console.error(
      'Could not load merchant delivery zones:',
      zonesError
    );

    return NextResponse.json(
      { error: 'Could not load store delivery options.' },
      { status: 500 }
    );
  }

  const normalizedZones = (zones || []).map((z: any) => {
    const rawFee = z.flat_fee ?? z.fee ?? null;
    const states = Array.isArray(z.states)
      ? z.states
      : z.state
        ? [z.state]
        : [];
    const fee = rawFee == null ? null : Number(rawFee);
    return {
      id: z.id,
      zone_name: z.zone_name || 'Delivery',
      states,
      flat_fee: fee,
      fee,
      free_shipping_threshold:
        z.free_shipping_threshold == null
          ? null
          : Number(z.free_shipping_threshold),
      is_default: z.is_default === true || states.length === 0,
    };
  });

  const expired =
    merchant.maintenance_expires_at &&
    new Date(merchant.maintenance_expires_at) < new Date();

  const showcase =
    merchant.is_active !== true ||
    merchant.is_verified !== true ||
    merchant.is_on_marketplace !== true ||
    merchant.cart_status !== 'ENABLED' ||
    merchant.checkout_status !== 'ENABLED' ||
    merchant.payment_receiving_status !== 'ACTIVE' ||
    !!expired;

  const { data: products } = await admin
    .from('products')
    .select(
      'id, name, price, description, images, is_digital, category'
    )
    .eq('merchant_id', merchant.id)
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  const countryCode = String(merchant.country_code || 'NG').toUpperCase();
  const currencyCode = String(merchant.currency_code || 'NGN').toUpperCase();
  const legacyFlatFee = merchant.shipping_flat_fee ?? (countryCode === 'NG' ? null : 0);

  return NextResponse.json({
    store: {
      country_code: countryCode,
      currency_code: currencyCode,
    },
    products: products || [],
    showcase,
    shipping: {
      // Legacy fields (old checkout compatibility)
      mode: merchant.shipping_mode || 'FLAT',
      flat_fee: legacyFlatFee,
      pickup_address:
        merchant.shipping_pickup_address || '',

      // Merchant delivery options
      delivery: merchant.shipping_offer_delivery !== false,
      delivery_fee: legacyFlatFee,
      pickup: merchant.shipping_offer_pickup === true,
      local: merchant.shipping_offer_local === true,
      local_label:
        merchant.shipping_local_label ||
        'Neighbourhood - free delivery',

      // Merchant delivery zones (normalised: fee + flat_fee always match)
      zones: normalizedZones,
    },
  });
}