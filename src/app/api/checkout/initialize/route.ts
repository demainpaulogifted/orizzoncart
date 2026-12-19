import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { generateOrderNumber } from '@/lib/utils';
import { ensureOrizzonPay } from '@/lib/paystack-engine';
import { getMarketplaceCountryCode } from '@/lib/geo/marketplace-country';
import { decryptMerchantSecret } from '@/lib/payments/merchant-credentials';
import { getShippingZoneForState, getShippingZoneFee, hasConfiguredZoneFee } from '@/lib/shipping-utils';
import { resolveMerchantProvider, validateProviderSupport } from '@/lib/payments/provider-capabilities';
import { initializeFlutterwavePayment } from '@/lib/payments/flutterwave-engine';
import { getPayPalToken, createPayPalOrder, type PayPalEnv } from '@/lib/payments/paypal-engine';
import { quoteCjShippingPackages } from '@/lib/dropshipping/freight-packages';
import { convertUsd, round2 } from '@/lib/currency/exchange-rate';
import { readCjSettings, filterPermittedOptions } from '@/lib/dropshipping/shipping-settings';
import { validatePackageSelections, toCustomerOptions } from '@/lib/dropshipping/checkout-quote';
import { computeItemCostSnapshot } from '@/lib/dropshipping/pricing';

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

    // Only CJ dropshipping is implemented; other suppliers stay blocked.
    const hasUnsupportedDropshipItems = validProducts.some(
      (product: any) =>
        product.supplier &&
        product.supplier !== 'cj' &&
        product.supplier_product_id &&
        product.is_digital !== true
    );

    if (hasUnsupportedDropshipItems) {
      return NextResponse.json(
        {
          error:
            'This supplier is not yet supported for checkout. Only CJ dropshipping is currently available.',
          code: 'SUPPLIER_NOT_SUPPORTED',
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

      const isCj = product.supplier === 'cj';
      const cjVid = isCj ? String(selectedVariant?.vid || selectedVariant?.id || '') : '';
      if (isCj && !cjVid) {
        return NextResponse.json(
          { error: 'CJ variant could not be verified for a cart item. Re-import or re-select the product.' },
          { status: 400 }
        );
      }
      const unitCostUsd = isCj ? Number(selectedVariant?.priceUSD ?? NaN) : NaN;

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
        variant_id: String(selectedVariant?.id || selectedVariant?.vid || ''),
        variant_name: String(selectedVariant?.name || item.variant_name || ''),
        cj_vid: cjVid || null,
        supplier_unit_cost_usd: Number.isFinite(unitCostUsd) && unitCostUsd > 0 ? unitCostUsd : null,
        supplier_currency: isCj ? 'USD' : null,
        cost_status: isCj ? 'pending_fx' : 'not_applicable',
      });
    }

    if (!orderItems.length || subtotal <= 0) {
      return NextResponse.json(
        { error: 'Your cart contains no valid products.' },
        { status: 400 }
      );
    }

    // Revalidate CJ stock against the supplier before accepting payment.
    const cjStockItems = orderItems.filter((oi: any) => oi.cj_vid);
    if (cjStockItems.length) {
      const { fetchCjInventory, getCJAccessToken } = await import('@/lib/dropshipping/cj/server');
      const { data: cjConn } = await supabase.from('dropshipping_connections')
        .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
        .eq('merchant_id', merchant.id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
      if (!cjConn?.api_key) return NextResponse.json({ error: 'Could not verify supplier stock. Please try again.', code: 'CJ_STOCK_UNVERIFIED' }, { status: 503 });
      let cjToken: string;
      try { cjToken = await getCJAccessToken(cjConn, supabase); }
      catch { return NextResponse.json({ error: 'Could not verify supplier stock. Please try again.', code: 'CJ_STOCK_UNVERIFIED' }, { status: 503 }); }
      const invByProduct = new Map<string, any>();
      for (const oi of cjStockItems) {
        const prod = validProducts.find((p: any) => p.id === oi.product_id);
        if (!prod?.supplier_product_id) continue;
        if (!invByProduct.has(prod.supplier_product_id)) {
          const inv = await fetchCjInventory(prod.supplier_product_id, cjToken);
          if (!inv) return NextResponse.json({ error: 'Could not verify supplier stock. Please try again.', code: 'CJ_STOCK_UNVERIFIED' }, { status: 503 });
          invByProduct.set(prod.supplier_product_id, inv);
        }
        const available = invByProduct.get(prod.supplier_product_id).byVid.get(String(oi.cj_vid)) ?? 0;
        if (available < oi.quantity) {
          return NextResponse.json({ error: `Only ${Math.max(0, available)} unit(s) of ${oi.product_name} are currently available from the supplier.`, code: 'CJ_STOCK_INSUFFICIENT' }, { status: 400 });
        }
      }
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

    // Verified CJ freight for the ACTUAL destination + immutable FX snapshot.
    let supplierQuote: any = null;
    let fxCostSnapshot: any = null;
    const cjItems = orderItems.filter((oi: any) => oi.cj_vid);

    if (cjItems.length && (isPickup || isNeighbourhood)) {
      return NextResponse.json(
        { error: 'CJ dropship products require standard delivery (not pickup or local delivery).', code: 'CJ_REQUIRES_DELIVERY' },
        { status: 400 }
      );
    }

    if (cjItems.length && isStandardDelivery) {
      const quoteId = String(body.shipping_quote_id || '').trim();
      const legacyMethod = String(body.supplier_shipping_method || '').trim();
      const legacyOrigin = String(body.supplier_origin || '').trim() || null;
      let selections: Array<{ group_key: string; logistic_name: string; origin: string }> | null =
        Array.isArray(body.supplier_shipping_selections) ? body.supplier_shipping_selections : null;
      if (!quoteId) {
        return NextResponse.json(
          { error: 'Please choose one of the available CJ delivery options before paying.', code: 'SHIPPING_SELECTION_REQUIRED' },
          { status: 400 }
        );
      }
      const quoteItems = cjItems.map((oi: any) => ({ vid: oi.cj_vid, quantity: oi.quantity, product_id: oi.product_id }));
      const { data: storedQuote } = await supabase.from('dropshipping_shipping_quotes')
        .select('id, destination, options, selected, fx, quoted_at, expires_at, items, packages')
        .eq('id', quoteId).eq('merchant_id', merchant.id).maybeSingle();

      // Fresh server-verified quote. Browser amounts/carriers/origins/FX are never trusted.
      try {
        supplierQuote = await quoteCjShippingPackages(supabase, {
          merchantId: merchant.id,
          storeCurrency: currencyCode,
          items: quoteItems,
          destination: {
            countryCode: merchantCountry,
            province: customer?.state || '',
            zip: customer?.zip || customer?.postal_code || '',
            houseNumber: '',
          },
        });
      } catch (quoteError: any) {
        return NextResponse.json(
          { error: quoteError?.message || 'Verified supplier delivery is unavailable for this destination.', code: quoteError?.code || 'SUPPLIER_FREIGHT_UNAVAILABLE' },
          { status: 422 }
        );
      }
      // ONE recorded FX snapshot for freight AND item cost snapshots.
      fxCostSnapshot = supplierQuote.fx;

      const { data: cjConnection } = await supabase.from('dropshipping_connections')
        .select('meta').eq('merchant_id', merchant.id).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
      const permitted = readCjSettings(cjConnection).allowedShippingMethods;

      if (!selections && legacyMethod && supplierQuote.packages.length === 1) {
        const p0 = supplierQuote.packages[0];
        selections = [{ group_key: p0.group_key, logistic_name: legacyMethod, origin: legacyOrigin || p0.origin }];
      }
      if (!selections || !selections.length) {
        return NextResponse.json(
          { error: 'Please choose one delivery option for each parcel before paying.', code: 'SHIPPING_SELECTION_REQUIRED' },
          { status: 400 }
        );
      }
      const check = validatePackageSelections({
        stored: storedQuote ? { expiresAt: storedQuote.expires_at, packages: storedQuote.packages, destination: storedQuote.destination } : null,
        freshPackages: supplierQuote.packages,
        selections, destinationCountry: merchantCountry, permitted,
      });
      if (!check.ok) {
        return NextResponse.json({
          error: check.reason,
          code: check.code,
          shipping_packages: supplierQuote.packages.map((p: any) => ({
            group_key: p.group_key, origin: p.origin, items: p.items,
            options: toCustomerOptions(filterPermittedOptions(p.options, permitted), supplierQuote.fx) || [],
          })),
          shipping_quote_id: supplierQuote.quoteId,
          shipping_quote_expires_at: supplierQuote.expiresAt,
          currency: currencyCode,
        }, { status: 409 });
      }
      supplierQuote.selectedParcels = check.selected;
      supplierQuote.selected = {
        ...check.selected[0].option,
        logisticName: check.selected.map((s: any) => `${s.option.logisticName} (${s.origin})`).join(' + '),
        totalUSD: check.totalUSD,
      };
      const freightStore = convertUsd(check.totalUSD, fxCostSnapshot);
      if (freightStore == null) {
        return NextResponse.json({ error: 'Exchange rate unavailable - supplier delivery cannot be priced in your store currency yet. Please try again shortly.', code: 'FX_UNAVAILABLE' }, { status: 422 });
      }
      supplierShippingCost = freightStore;
    }

    // Merchant delivery zones: full subtotal for ordinary orders (unchanged);
    // for mixed CJ/non-CJ carts, only the non-CJ physical part. Never omitted.
    const nonCjPhysicalSubtotal = orderItems
      .filter((oi: any) => !oi.cj_vid && validProducts.find((p: any) => p.id === oi.product_id)?.is_digital !== true)
      .reduce((s: number, oi: any) => s + oi.total_price, 0);
    const zoneBase = cjItems.length ? nonCjPhysicalSubtotal : subtotal;
    if (isStandardDelivery && zoneBase > 0) {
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

        if (!hasConfiguredZoneFee(selectedShippingZone)) {
          return NextResponse.json(
            { error: 'Merchant delivery not configured. Please contact store.' },
            { status: 400 }
          );
        }

        finalShippingCost = getShippingZoneFee(
          selectedShippingZone,
          zoneBase
        );

        shippingMethodLabel =
          selectedShippingZone.zone_name ||
          'Standard delivery';
      } else {
        const legacyFlatFee = merchantCountry === 'NG' ? null : 0;

        const configuredFlatFee =
          merchant.shipping_flat_fee == null
            ? legacyFlatFee
            : Number(merchant.shipping_flat_fee);

        if (
          configuredFlatFee === null ||
          !Number.isFinite(configuredFlatFee) ||
          configuredFlatFee < 0
        ) {
          return NextResponse.json(
            { error: 'Merchant delivery not configured. Please contact store.' },
            { status: 400 }
          );
        }

        finalShippingCost = configuredFlatFee;
      }
    }

    if (isPickup || isNeighbourhood) {
      finalShippingCost = 0;
      supplierShippingCost = 0;
      selectedShippingZone = null;
    }

    // CJ freight added exactly once, on top of any merchant fee for non-CJ items.
    if (cjItems.length && isStandardDelivery && supplierQuote?.selected) {
      const allCj = orderItems.every((oi: any) => oi.cj_vid);
      finalShippingCost = round2((finalShippingCost || 0) + supplierShippingCost);
      shippingMethodLabel = allCj ? 'CJ supplier delivery' : 'CJ supplier delivery + store delivery';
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

      zip: customer?.zip || customer?.postal_code || '',

      country: customerCountry,

      supplier_delivery_fee: supplierShippingCost || 0,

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

    if (finalShippingCost === null || finalShippingCost === undefined || isNaN(finalShippingCost)) {
      return NextResponse.json({ error: 'Merchant delivery not configured. Please contact store.' }, { status: 400 });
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

          shipping_cost: finalShippingCost ?? 0,

          supplier_shipping_cost:
            supplierShippingCost,

          supplier_shipping_cost_usd: supplierQuote?.selected?.totalUSD ?? null,
          supplier_shipping_method: supplierQuote?.selected?.logisticName ?? null,
          supplier_shipping_quote: supplierQuote ? { selected: supplierQuote.selected, selectedParcels: supplierQuote.selectedParcels, packages: supplierQuote.packages, options: supplierQuote.options, fx: supplierQuote.fx, quotedAt: supplierQuote.quotedAt, expiresAt: supplierQuote.expiresAt, quoteId: supplierQuote.quoteId, destination: supplierQuote.destination } : null,
          supplier_fx_snapshot: fxCostSnapshot,
          shipping_country_code: merchantCountry,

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
          orderItems.map((item: any) => {
            const snap = computeItemCostSnapshot(item.supplier_unit_cost_usd, item.quantity, fxCostSnapshot?.rate ?? null);
            return {
              ...item,
              order_id: order.id,
              supplier_cost_order_currency: snap.lineCostStore,
              exchange_rate: fxCostSnapshot?.rate ?? null,
              exchange_rate_provider: fxCostSnapshot?.provider ?? null,
              exchange_rate_fetched_at: fxCostSnapshot?.fetched_at ?? null,
              supplier_cost_recorded_at: item.supplier_unit_cost_usd != null ? new Date().toISOString() : null,
              cost_status: item.cj_vid ? (snap.lineCostStore != null ? 'verified_at_checkout' : 'unresolved') : item.cost_status,
            };
          })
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

    const failOrder = async () => {
      await supabase
        .from('orders')
        .update({ payment_status: 'failed', status: 'cancelled' })
        .eq('id', order.id)
        .eq('payment_status', 'pending');
    };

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