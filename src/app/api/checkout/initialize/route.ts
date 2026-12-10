import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { generateOrderNumber } from '@/lib/utils';
import { ensureOrizzonPay } from '@/lib/paystack-engine';
import { getMarketplaceCountryCode } from '@/lib/geo/marketplace-country';
import { decryptMerchantSecret } from '@/lib/payments/merchant-credentials';
import {
  getShippingZoneForState,
  getShippingZoneFee,
} from '@/lib/shipping-utils';
import { resolveMerchantProvider, validateProviderSupport } from '@/lib/payments/provider-capabilities';
import { initializeFlutterwavePayment } from '@/lib/payments/flutterwave-engine';
import { getPayPalToken, createPayPalOrder, type PayPalEnv } from '@/lib/payments/paypal-engine';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const {
      store_slug,
      items,
      customer,
      shipping_mode,
    } = body;

    const supabase = createAdminClient();

    const { data: merchant, error: merchantError } = await supabase
      .from('merchants')
      .select(`
        id,
        store_name,
        store_slug,
        country_code,
        currency_code,
        is_active,
        is_verified,
        is_on_marketplace,
        payment_receiving_status,
        cart_status,
        checkout_status,
        maintenance_expires_at,
        bank_name,
        account_number,
        paystack_subaccount_code,
        split_code_platform,
        payout_method,
        preferred_gateway,
        shipping_flat_fee
      `)
      .eq('store_slug', store_slug)
      .single();

    if (merchantError || !merchant) {
      return NextResponse.json(
        { error: 'Store not found.' },
        { status: 404 }
      );
    }

    const marketplaceCountry = await getMarketplaceCountryCode();

    const merchantCountry = String(
      merchant.country_code || ''
    ).toUpperCase();

    const currencyCode = String(
      merchant.currency_code || ''
    ).toUpperCase();

    if (!merchantCountry || !currencyCode) {
      return NextResponse.json(
        { error: 'This store has not configured its country and currency.' },
        { status: 400 }
      );
    }

    if (merchantCountry !== marketplaceCountry) {
      return NextResponse.json(
        {
          error:
            'This store does not belong to your selected country marketplace.',
        },
        { status: 403 }
      );
    }

    // [mp] NG-only gate removed; provider capabilities validated below.

    const expired =
      merchant.maintenance_expires_at &&
      new Date(merchant.maintenance_expires_at) < new Date();

    if (
      expired ||
      merchant.is_active !== true ||
      merchant.is_verified !== true ||
      merchant.is_on_marketplace !== true ||
      merchant.payment_receiving_status !== 'ACTIVE' ||
      merchant.cart_status !== 'ENABLED' ||
      merchant.checkout_status !== 'ENABLED'
    ) {
      return NextResponse.json(
        {
          error:
            'This store is in showcase mode and is not accepting orders yet.',
        },
        { status: 403 }
      );
    }

    // [mp-resolution] Load this merchant's encrypted credentials for every provider.
    const { data: creds, error: credsError } = await supabase
      .from('merchant_payment_credentials')
      .select(
        'provider, client_id, environment, secret_ciphertext, secret_iv, secret_auth_tag'
      )
      .eq('merchant_id', merchant.id);

    if (credsError) throw credsError;

    const credFor = (p: string) =>
      (creds || []).find((c: any) => c.provider === p) || null;

    const hasBank = Boolean(
      merchant.bank_name && merchant.account_number
    );

    const platformKey =
      process.env.ORIZZONCART_PAY_SECRET_KEY ||
      process.env.PLATFORM_PAYSTACK_SECRET_KEY ||
      null;

    const resolved = resolveMerchantProvider({
      preferred_gateway: merchant.preferred_gateway,
      payout_method: merchant.payout_method,
      country_code: merchantCountry,
      currency_code: currencyCode,
      hasPaystackCredentials: Boolean(credFor('paystack')),
      hasFlutterwaveCredentials: Boolean(credFor('flutterwave')),
      hasPaypalCredentials: Boolean(credFor('paypal')),
      hasBank,
      platformPaystackAvailable: Boolean(platformKey),
    });

    if ('error' in resolved) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }

    const { provider, arrangement } = resolved;

    const support = validateProviderSupport(
      provider,
      merchantCountry,
      currencyCode
    );
    if (!support.ok) {
      return NextResponse.json({ error: support.reason }, { status: 400 });
    }

    const credential = credFor(provider);

    let secretKey: string | null = null;
    let splitCode: string | null = null;

    if (provider === 'paystack') {
      if (arrangement === 'own_keys') {
        if (!credential) {
          return NextResponse.json(
            {
              error:
                'Your Paystack account is not configured. Please reconnect your Paystack credentials in Payment Settings.',
            },
            { status: 400 }
          );
        }
        if (
          credential.environment !== 'live' &&
          credential.environment !== 'sandbox'
        ) {
          return NextResponse.json(
            { error: 'Invalid Paystack credential environment.' },
            { status: 400 }
          );
        }
        secretKey = decryptMerchantSecret(credential);
      } else {
        const enriched = await ensureOrizzonPay(merchant);
        secretKey = platformKey;
        splitCode = enriched.split_code_platform || null;
      }
      if (!secretKey) {
        return NextResponse.json(
          { error: 'Payment gateway not configured.' },
          { status: 500 }
        );
      }
    }

    const productIds = (items || [])
      .map((item: any) => item.product_id)
      .filter(Boolean);

    if (!productIds.length) {
      return NextResponse.json(
        { error: 'Your cart is empty.' },
        { status: 400 }
      );
    }

    const { data: products, error: productsError } = await supabase
      .from('products')
      .select(
        'id, name, price, is_active, is_digital, supplier, supplier_product_id, variants, stock, track_inventory, allow_backorders'
      )
      .in('id', productIds)
      .eq('merchant_id', merchant.id);

    if (productsError) throw productsError;

    const validProducts = (products || []).filter(
      (product: any) => product.is_active
    );

    if (!validProducts.length) {
      return NextResponse.json(
        { error: 'No available products in your cart.' },
        { status: 400 }
      );
    }

    const hasUnreadyPhysicalDropshipItems = validProducts.some(
      (product: any) =>
        product.supplier &&
        product.supplier_product_id &&
        product.is_digital !== true
    );

    if (hasUnreadyPhysicalDropshipItems) {
      return NextResponse.json(
        {
          error:
            'Supplier-shipped products are temporarily unavailable for checkout while shipping and fulfillment are being verified. Please try again later.',
          code: 'SUPPLIER_FULFILLMENT_NOT_READY',
        },
        { status: 409 }
      );
    }

    let subtotal = 0;
    const orderItems: any[] = [];

    for (const item of items || []) {
      const product = validProducts.find(
        (p: any) => p.id === item.product_id
      );

      if (!product) {
        return NextResponse.json(
          { error: 'A product in your cart is no longer available.' },
          { status: 400 }
        );
      }

      const quantity = Number(item.quantity);

      if (!Number.isInteger(quantity) || quantity < 1) {
        return NextResponse.json(
          { error: 'Invalid product quantity.' },
          { status: 400 }
        );
      }

      const variants = Array.isArray(product.variants)
        ? product.variants
        : [];
      const requestedVariantId = String(item.variant_id || '').trim();

      let selectedVariant: any = null;

      if (variants.length > 0) {
        if (!requestedVariantId) {
          return NextResponse.json(
            { error: `Please select an option for ${product.name}.` },
            { status: 400 }
          );
        }

        selectedVariant = variants.find((variant: any) =>
          String(variant.id || '') === requestedVariantId ||
          String(variant.vid || '') === requestedVariantId
        );

        if (!selectedVariant) {
          return NextResponse.json(
            { error: `The selected option for ${product.name} is unavailable.` },
            { status: 400 }
          );
        }
      } else if (requestedVariantId) {
        return NextResponse.json(
          { error: `The selected option for ${product.name} is invalid.` },
          { status: 400 }
        );
      }

      const price = Number(
        selectedVariant?.sellingPrice ?? product.price
      );

      if (!Number.isFinite(price) || price <= 0) {
        return NextResponse.json(
          { error: 'Invalid product price.' },
          { status: 400 }
        );
      }

      const tracksInventory = product.track_inventory !== false;
      const allowsBackorders = product.allow_backorders === true;
      const rawStock = selectedVariant
        ? selectedVariant.inventory
        : product.stock;
      const availableStock = Number(rawStock);

      if (
        tracksInventory &&
        !allowsBackorders &&
        Number.isFinite(availableStock) &&
        quantity > availableStock
      ) {
        return NextResponse.json(
          {
            error: `Only ${Math.max(0, availableStock)} unit(s) of ${selectedVariant?.name || product.name} are currently available.`,
          },
          { status: 400 }
        );
      }

      const variantData = selectedVariant
        ? {
            variant_id: String(selectedVariant.id || selectedVariant.vid || ''),
            variant_name: String(selectedVariant.name || item.variant_name || ''),
            vid: String(selectedVariant.vid || selectedVariant.id || ''),
            pid: String(selectedVariant.pid || ''),
            sku: String(selectedVariant.sku || ''),
          }
        : {};

      subtotal += price * quantity;

      orderItems.push({
        product_id: product.id,
        product_name: product.name,
        product_sku: selectedVariant?.sku
          ? String(selectedVariant.sku)
          : null,
        variant_data: variantData,
        quantity,
        unit_price: price,
        total_price: price * quantity,
      });
    }

    if (!orderItems.length || subtotal <= 0) {
      return NextResponse.json(
        { error: 'Your cart contains no valid products.' },
        { status: 400 }
      );
    }

    // ==========================================
    // SHIPPING / DELIVERY CALCULATION
    // ==========================================

    const normalizedShippingMode = String(
      shipping_mode || 'DELIVERY'
    )
      .trim()
      .toUpperCase();

    const isPickup = normalizedShippingMode === 'PICKUP';

    const isNeighbourhood =
      normalizedShippingMode === 'LOCAL' ||
      normalizedShippingMode === 'NEIGHBOURHOOD' ||
      normalizedShippingMode === 'NEIGHBORHOOD';

    const isStandardDelivery =
      !isPickup && !isNeighbourhood;

    const customerCountry =
      new Intl.DisplayNames(['en'], { type: 'region' }).of(merchantCountry) ||
      merchantCountry;

    // Never trust the shipping fee supplied by the browser.
    let finalShippingCost = 0;

    let supplierShippingCost = 0;

    let selectedShippingZone: any = null;

    let shippingMethodLabel = 'Standard delivery';

    if (isPickup) {
      shippingMethodLabel = 'Store pickup';
    } else if (isNeighbourhood) {
      shippingMethodLabel = 'Local / neighbourhood delivery';
    }

    const hasDropshipItems = validProducts.some(
      (p: any) => p.supplier && p.supplier_product_id
    );

    // Supplier freight is intentionally not estimated here.
    // A verified CJ quote requires the selected variant VID and origin country.
    // Keep supplierShippingCost at zero until that workflow is implemented.

    // Recalculate merchant delivery charges using server-side settings.
    if (isStandardDelivery) {
      const { data: zones, error: zonesError } =
        await supabase
          .from('shipping_zones')
          .select('*')
          .eq('merchant_id', merchant.id);

      if (zonesError) {
        console.error(
          'Failed to retrieve merchant shipping zones:',
          zonesError
        );

        return NextResponse.json(
          { error: 'Could not verify this store delivery fee. Please try again.' },
          { status: 500 }
        );
      }

      if (zones && zones.length > 0) {
        if (!customer?.state) {
          return NextResponse.json(
            { error: 'Enter your state to calculate the delivery fee.' },
            { status: 400 }
          );
        }

        selectedShippingZone =
          getShippingZoneForState(
            zones,
            customer.state
          );

        if (!selectedShippingZone) {
          return NextResponse.json(
            {
              error:
                'This merchant does not currently deliver to your selected state.',
            },
            { status: 400 }
          );
        }

        finalShippingCost = getShippingZoneFee(
          selectedShippingZone,
          subtotal
        );

        shippingMethodLabel =
          selectedShippingZone.zone_name ||
          'Standard delivery';
      } else {
        const legacyFlatFee = merchantCountry === 'NG' ? null // Legacy 2500 wiped - merchant must configure : 0;
        const configuredFlatFee = Number(
          merchant.shipping_flat_fee ?? legacyFlatFee
        );

        finalShippingCost =
          Number.isFinite(configuredFlatFee) && configuredFlatFee >= 0
            ? configuredFlatFee
            : legacyFlatFee;
      }
    }

    // Pickup and local delivery do not incur merchant standard delivery fees.
    if (isPickup || isNeighbourhood) {
      finalShippingCost = 0;
      supplierShippingCost = 0;
      selectedShippingZone = null;
    }

    // Merchant delivery fees remain customer-facing.
    // Supplier freight is tracked separately only after a verified quote.

    
    // Handover Section 5: Validate product currency matches merchant currency
    const productCurrency = item.currency_code || merchant.currency_code;
    if (productCurrency !== merchant.currency_code) {
      return NextResponse.json({ error: 'Product currency mismatch. Please contact the store.' }, { status: 400 });
    }
    
    const totalAmount =
      subtotal + finalShippingCost;

    // ==========================================
    // SHIPPING ADDRESS / ORDER METADATA
    // ==========================================

    const shippingAddress = {
      address_line1:
        isPickup
          ? 'Store pickup'
          : customer?.address_line1 ||
            'Digital delivery — no shipping required',

      address_line2:
        customer?.address_line2 || '',

      city: customer?.city || 'N/A',

      state: customer?.state || 'N/A',

      country: customerCountry,

      shipping_method: normalizedShippingMode,

      shipping_method_label: shippingMethodLabel,

      delivery_zone_id:
        selectedShippingZone?.id || null,

      delivery_zone_name:
        selectedShippingZone?.zone_name || null,

      delivery_fee: finalShippingCost,

      pickup_address:
        isPickup
          ? customer?.pickup_address || null
          : null,
    };

    // ==========================================
    // CREATE ORDER
    // ==========================================

    
    // Handover Section C: Reject checkout if merchant hasn't configured shipping
    if (finalShippingCost === null || finalShippingCost === undefined || isNaN(finalShippingCost)) {
      return NextResponse.json({ error: 'Merchant shipping not configured. Please contact store.' }, { status: 400 });
    }
    
    const { data: order, error: orderError } =
      await supabase
        .from('orders')
        .insert({
          order_number: generateOrderNumber(),

          merchant_id: merchant.id,
          currency_code: merchant.currency_code,

          customer_name:
            customer?.name || 'Customer',

          customer_email:
            customer?.email || '',

          customer_phone:
            customer?.phone || '',

          subtotal,

          shipping_cost: finalShippingCost,

          supplier_shipping_cost:
            supplierShippingCost,

          shipping_country: customerCountry,

          total_amount: totalAmount,

          currency: currencyCode,

          status: 'pending',

          payment_status: 'pending',

          payment_provider: provider,

          payment_environment:
            arrangement === 'orizzonpay'
              ? 'live'
              : credential?.environment || null,

          shipping_address: shippingAddress,

          tracking_number: `TRK-${Math.random()
            .toString(36)
            .substring(2, 8)
            .toUpperCase()}`,
        })
        .select()
        .single();

    if (orderError) throw orderError;

    const { error: itemsError } =
      await supabase
        .from('order_items')
        .insert(
          orderItems.map((item: any) => ({
            ...item,
            order_id: order.id,
          }))
        );

    if (itemsError) throw itemsError;

    if (hasDropshipItems) {
      await supabase
        .from('orders')
        .update({
          has_dropship_products: true,
          supplier_fulfillment_status: 'pending',
        })
        .eq('id', order.id);
    }

    const reference =
      `ORD-${order.id.substring(0, 8)}-${Date.now()}`;

    await supabase
      .from('orders')
      .update({
        payment_intent_id: reference,
      })
      .eq('id', order.id);

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://marketplace.orizzoncart.com.ng';

    const buildBody = (
      split: string | null
    ) => {
      const paymentBody: any = {
        email:
          customer?.email ||
          'customer@orizzoncart.com.ng',

        amount: Math.round(
          totalAmount * 100
        ),

        currency: currencyCode,

        reference,

        callback_url:
          `${appUrl}/checkout/success?order=${encodeURIComponent(order.id)}` +
          `&reference=${encodeURIComponent(reference)}`,

        metadata: {
          order_id: order.id,
          merchant_id: merchant.id,
          currency_code: merchant.currency_code,
          type: 'customer_order',
        },
      };

      if (split) {
        paymentBody.split_code = split;
      }

      return paymentBody;
    };

    // ==========================================
    // INITIALIZE PAYSTACK
    // ==========================================

    const failOrder = async () => {
      await supabase
        .from('orders')
        .update({ payment_status: 'failed', status: 'cancelled' })
        .eq('id', order.id)
        .eq('payment_status', 'pending');
    };

    // [mp-init]
    if (provider === 'paystack') {
    let paystackRes = await fetch(
      'https://api.paystack.co/transaction/initialize',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          buildBody(splitCode)
        ),
        cache: 'no-store',
      }
    );

    let paystackData =
      await paystackRes.json();

    // Recreate split if Paystack rejects it.
    if (
      !paystackData.status &&
      splitCode &&
      /split/i.test(
        paystackData.message || ''
      )
    ) {
      await supabase
        .from('merchants')
        .update({
          paystack_subaccount_code: null,
          split_code_platform: null,
        })
        .eq('id', merchant.id);

      const fresh = await ensureOrizzonPay({
        ...merchant,
        paystack_subaccount_code: null,
        split_code_platform: null,
      });

      splitCode =
        fresh.split_code_platform || null;

      paystackRes = await fetch(
        'https://api.paystack.co/transaction/initialize',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(
            buildBody(splitCode)
          ),
          cache: 'no-store',
        }
      );

      paystackData =
        await paystackRes.json();
    }

    if (
      !paystackRes.ok ||
      !paystackData.status
    ) {
      console.error(
        'Paystack initialization failed:',
        paystackData
      );

      await supabase
        .from('orders')
        .update({
          payment_status: 'failed',
          status: 'cancelled',
        })
        .eq('id', order.id);

      throw new Error(
        paystackData.message ||
          'Paystack payment initialization failed.'
      );
    }

    // ==========================================
    // SUCCESS RESPONSE
    // ==========================================

    return NextResponse.json({
      authorization_url:
        paystackData.data.authorization_url,

      order_id: order.id,

      reference,
    });
    }

    if (provider === 'flutterwave') {
      if (!credential) {
        await failOrder();
        return NextResponse.json(
          { error: 'Your Flutterwave account is not configured.' },
          { status: 400 }
        );
      }
      const fwSecret = decryptMerchantSecret(credential);
      const verifyUrl =
        `${appUrl}/api/checkout/verify?order=${encodeURIComponent(order.id)}` +
        `&tx_ref=${encodeURIComponent(reference)}`;
      try {
        const { link } = await initializeFlutterwavePayment(fwSecret, {
          tx_ref: reference,
          amount: totalAmount,
          currency: currencyCode,
          redirect_url: verifyUrl,
          customer: {
            email: customer?.email || 'customer@orizzoncart.com.ng',
            name: customer?.name || 'Customer',
          },
          meta: {
            order_id: order.id,
            merchant_id: merchant.id,
          currency_code: merchant.currency_code,
            type: 'customer_order',
          },
        });
        return NextResponse.json({
          authorization_url: link,
          order_id: order.id,
          reference,
          provider,
        });
      } catch (fwError: any) {
        await failOrder();
        throw fwError;
      }
    }

    if (provider === 'paypal') {
      if (!credential) {
        await failOrder();
        return NextResponse.json(
          { error: 'Your PayPal account is not configured.' },
          { status: 400 }
        );
      }
      const ppSecret = decryptMerchantSecret(credential);
      const ppEnv = (credential.environment === 'live' ? 'live' : 'sandbox') as PayPalEnv;
      const ppToken = await getPayPalToken(credential.client_id, ppSecret, ppEnv);
      const returnUrl =
        `${appUrl}/api/checkout/paypal/capture?reference=${encodeURIComponent(reference)}`;
      const cancelUrl =
        `${appUrl}/checkout/${encodeURIComponent(merchant.store_slug)}?payment=cancelled`;
      try {
        const { id, approvalUrl } = await createPayPalOrder(ppToken, ppEnv, {
          reference,
          orderId: order.id,
          amount: totalAmount,
          currency: currencyCode,
          returnUrl,
          cancelUrl,
        });
        await supabase
          .from('orders')
          .update({ provider_transaction_id: id })
          .eq('id', order.id);
        return NextResponse.json({
          authorization_url: approvalUrl,
          approval_url: approvalUrl,
          order_id: order.id,
          reference,
          provider,
        });
      } catch (ppError: any) {
        await failOrder();
        throw ppError;
      }
    }

    return NextResponse.json(
      { error: 'Unsupported payment provider.' },
      { status: 400 }
    );

  } catch (error: any) {
    console.error(
      'Checkout error:',
      error
    );

    return NextResponse.json(
      {
        error:
          error.message ||
          'Checkout failed.',
      },
      { status: 500 }
    );
  }
}