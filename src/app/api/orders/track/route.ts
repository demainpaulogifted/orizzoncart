import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export async function GET(request: NextRequest) {
  const code = (
    request.nextUrl.searchParams.get('code') || ''
  )
    .trim()
    .toUpperCase();

  if (!code) {
    return NextResponse.json(
      { error: 'missing' },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  const { data, error } = await admin
    .from('orders')
    .select(`
      order_number,
      tracking_number,
      status,
      payment_status,
      created_at,
      subtotal,
      shipping_cost,
      total_amount,
      currency,
      customer_name,
      shipping_address,
      order_items(product_name, quantity),
      merchants(store_name)
    `)
    .or(
      `order_number.eq.${code},tracking_number.eq.${code}`
    )
    .maybeSingle();

  if (error) {
    console.error('Order tracking lookup failed:', error);

    return NextResponse.json(
      { error: 'lookup_failed' },
      { status: 500 }
    );
  }

  if (!data) {
    return NextResponse.json(
      { error: 'not_found' },
      { status: 404 }
    );
  }

  const shippingAddress =
    typeof data.shipping_address === 'string'
      ? (() => {
          try {
            return JSON.parse(data.shipping_address);
          } catch {
            return {};
          }
        })()
      : data.shipping_address || {};

  const shippingMethod =
    shippingAddress.shipping_method || 'DELIVERY';

  const shippingMethodLabel =
    shippingAddress.shipping_method_label ||
    (shippingMethod === 'PICKUP'
      ? 'Store pickup'
      : shippingMethod === 'LOCAL' ||
          /neigh/i.test(shippingMethod)
        ? 'Local delivery'
        : shippingMethod === 'DIGITAL'
          ? 'Digital delivery'
          : 'Standard delivery');

  const deliveryFee =
    shippingAddress.delivery_fee !== undefined &&
    shippingAddress.delivery_fee !== null
      ? Number(shippingAddress.delivery_fee)
      : Number(data.shipping_cost || 0);

  return NextResponse.json({
    order: {
      ...data,

      shipping_address: shippingAddress,

      shipping_method: shippingMethod,

      shipping_method_label: shippingMethodLabel,

      delivery_zone_name:
        shippingAddress.delivery_zone_name || null,

      delivery_zone_id:
        shippingAddress.delivery_zone_id || null,

      delivery_fee: deliveryFee,

      pickup_address:
        shippingAddress.pickup_address || null,

      local_delivery_label:
        shippingAddress.local_delivery_label || null,
    },
  });
}