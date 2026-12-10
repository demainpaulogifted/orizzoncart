import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const ref =
    request.nextUrl.searchParams.get('ref') || '';

  const admin = createAdminClient();

  const { data: order, error } = await admin
    .from('orders')
    .select(`
      id,
      order_number,
      subtotal,
      shipping_cost,
      total_amount,
      currency,
      payment_status,
      payment_intent_id,
      tracking_number,
      customer_name,
      shipping_address,
      order_items(
        product_id,
        product_name,
        quantity,
        total_price,
        variant_data,
        products(
          is_digital,
          digital_file_url,
          digital_file_name
        )
      ),
      merchants(store_name, store_slug)
    `)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('Could not fetch public order:', error);

    return NextResponse.json(
      { error: 'Could not retrieve order.' },
      { status: 500 }
    );
  }

  if (!order) {
    return NextResponse.json(
      { error: 'Order not found' },
      { status: 404 }
    );
  }

  if (order.payment_status !== 'paid') {
    return NextResponse.json(
      { error: 'Order not paid' },
      { status: 403 }
    );
  }

  if (
    order.payment_intent_id &&
    ref !== order.payment_intent_id
  ) {
    return NextResponse.json(
      { error: 'Invalid reference' },
      { status: 403 }
    );
  }

  const orderItems =
    (order.order_items || []) as any[];

  const digitalFiles = orderItems
    .filter(
      (item) =>
        item.products?.is_digital &&
        item.products?.digital_file_url
    )
    .map((item) => ({
      name:
        item.products.digital_file_name ||
        item.product_name,
      url: item.products.digital_file_url,
    }));

  const merchantData = Array.isArray(order.merchants)
    ? order.merchants[0]
    : order.merchants;

  const shippingAddress =
    typeof order.shipping_address === 'string'
      ? (() => {
          try {
            return JSON.parse(order.shipping_address);
          } catch {
            return {};
          }
        })()
      : order.shipping_address || {};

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
      : Number(order.shipping_cost || 0);

  return NextResponse.json({
    order_number: order.order_number,

    store_name: merchantData?.store_name || '',

    store_slug: merchantData?.store_slug || '',

    customer_name: order.customer_name,

    subtotal: order.subtotal,

    shipping_cost: order.shipping_cost,

    total_amount: order.total_amount,

    currency_code: order.currency || 'NGN',

    tracking_number: order.tracking_number,

    shipping_method: shippingMethod,

    shipping_method_label: shippingMethodLabel,

    delivery_zone_name:
      shippingAddress.delivery_zone_name || null,

    delivery_zone_id:
      shippingAddress.delivery_zone_id || null,

    delivery_fee: deliveryFee,

    shipping_address: shippingAddress,

    pickup_address:
      shippingAddress.pickup_address || null,

    local_delivery_label:
      shippingAddress.local_delivery_label || null,

    items: orderItems.map((item) => {
      const variantData = item.variant_data || {};

      return {
        product_id: item.product_id,
        name: item.product_name,
        quantity: item.quantity,
        total: item.total_price,
        variant_id: variantData.variant_id || '',
        variant_name: variantData.variant_name || '',
      };
    }),

    digital_files: digitalFiles,
  });
}