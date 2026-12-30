import { ADSENSE_REVIEW_MODE } from "@/lib/review-mode";
import { isStorefrontActivated } from "@/lib/storefront-status";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient as createAdminClient } from "@/lib/supabase/admin";
import { getMarketplaceCountryCode } from "@/lib/geo/marketplace-country";

export const dynamic = "force-dynamic";

const COOKIE_NAME = "orz_shared_cart_id";
const COOKIE_DOMAIN = ".orizzoncart.com.ng";
const MAX_QUANTITY = 99;

function getCartId(request: NextRequest) {
  const existing = request.cookies.get(COOKIE_NAME)?.value;

  // Only accept a UUID, never arbitrary cookie contents.
  if (existing && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)) {
    return { cartId: existing, isNew: false };
  }

  return { cartId: randomUUID(), isNew: true };
}

function attachCartCookie(response: NextResponse, request: NextRequest, cartId: string) {
  const hostname = request.nextUrl.hostname;
  const options: {
    httpOnly: boolean;
    secure: boolean;
    sameSite: "lax";
    path: string;
    maxAge: number;
    domain?: string;
  } = {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 90,
  };

  // Share the cookie only across OrizzonCart's configured parent domain.
  // Do not set a domain for localhost development.
  if (
    hostname === "orizzoncart.com.ng" ||
    hostname.endsWith(".orizzoncart.com.ng")
  ) {
    options.domain = COOKIE_DOMAIN;
  }

  response.cookies.set(COOKIE_NAME, cartId, options);
  return response;
}

function safeQuantity(value: unknown) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 1;
  return Math.max(1, Math.min(MAX_QUANTITY, Math.floor(number)));
}

function findVariant(variants: unknown, variantId: string) {
  if (!Array.isArray(variants)) return null;
  return variants.find((variant: any) =>
    String(variant?.id || variant?.vid || "") === variantId
  ) || null;
}

function variantPrice(variant: any, productPrice: unknown) {
  const price = Number(variant?.sellingPrice);
  return Number.isFinite(price) && price >= 0
    ? price
    : Number(productPrice || 0);
}

function variantStock(variant: any) {
  const stock = Number(variant?.inventory);
  return Number.isFinite(stock) ? Math.max(0, stock) : null;
}

async function readCart(cartId: string, countryCode: string) {
  const admin = createAdminClient();

  const { data: rows, error } = await admin
    .from("marketplace_cart_items")
    .select("id, cart_id, merchant_id, product_id, variant_id, variant_name, quantity")
    .eq("cart_id", cartId);

  if (error) throw error;
  if (!rows?.length) return [];

  const productIds = [...new Set(rows.map((row) => row.product_id))];
  const merchantIds = [...new Set(rows.map((row) => row.merchant_id))];

  const merchantsQuery = admin
    .from("merchants")
    .select("id, store_name, store_slug, country_code, currency_code, whatsapp_number, is_active, is_verified, is_on_marketplace, payment_receiving_status, cart_status, checkout_status, maintenance_expires_at")
    .in("id", merchantIds);

  const [{ data: products, error: productError }, { data: merchants, error: merchantError }] =
    await Promise.all([
      admin
        .from("products")
        .select("id, name, price, currency_code, images, is_digital, is_active, merchant_id, variants, supplier")
        .in("id", productIds),
      ADSENSE_REVIEW_MODE ? merchantsQuery : merchantsQuery.eq("country_code", countryCode),
    ]);

  if (productError) throw productError;
  if (merchantError) throw merchantError;

  const productById = new Map((products || []).map((p) => [String(p.id), p]));
  const merchantById = new Map((merchants || []).map((m) => [String(m.id), m]));

  return rows.flatMap((row) => {
    const product = productById.get(String(row.product_id));
    const merchant = merchantById.get(String(row.merchant_id));

    // Do not display deleted, inactive, or mismatched products.
    if (
      !product ||
      !merchant ||
      product.is_active !== true ||
      String(product.merchant_id) !== String(row.merchant_id)
    ) {
      return [];
    }

    const variantId = String(row.variant_id || "");
    const variant = variantId
      ? findVariant(product.variants, variantId)
      : null;

    // A selected variant must still exist on the active product.
    if (variantId && !variant) return [];
    if (!variantId && Array.isArray(product.variants) && product.variants.length) {
      return [];
    }

    const price = variant
      ? variantPrice(variant, product.price)
      : Number(product.price || 0);
    const variantName = String(
      variant?.name || variant?.nameen || row.variant_name || ""
    );

    return [{
      id: row.id,
      product_id: String(row.product_id),
      variant_id: variantId,
      variant_name: variantName,
      merchant_id: String(row.merchant_id),
      merchant_name: merchant.store_name || merchant.store_slug || "Store",
      merchant_slug: merchant.store_slug || "",
      merchant_whatsapp: (merchant as any).whatsapp_number || null,
      storefront_active: isStorefrontActivated(merchant),
      currency_code: (product as any).currency_code || merchant.currency_code || "NGN",
      name: product.name,
      price,
      image: variant?.image || product.images,
      is_digital: Boolean(product.is_digital),
      supplier: product.supplier || null,
      quantity: row.quantity,
      line_total: price * row.quantity,
    }];
  });
}

export async function GET(request: NextRequest) {
  try {
    const { cartId, isNew } = getCartId(request);
    const countryCode = await getMarketplaceCountryCode();
    const items = await readCart(cartId, countryCode);
    const response = NextResponse.json({ items });

    return isNew
      ? attachCartCookie(response, request, cartId)
      : response;
  } catch (error) {
    console.error("Shared cart GET failed:", error);
    return NextResponse.json(
      { error: "Could not load your cart." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const slug = String(body.slug || "").trim();
    const productId = String(body.product_id || "").trim();
    const requestedVariantId = String(body.variant_id || "").trim();
    const quantityToAdd = safeQuantity(body.quantity);

    if (!slug || !productId) {
      return NextResponse.json(
        { error: "Store slug and product ID are required." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    const { data: merchant, error: merchantError } = await admin
      .from("merchants")
      .select("id, store_slug, country_code, is_active, is_verified, is_on_marketplace, payment_receiving_status, cart_status, checkout_status, maintenance_expires_at")
      .eq("store_slug", slug)
      .maybeSingle();

    if (merchantError) throw merchantError;
    if (!merchant) {
      return NextResponse.json({ error: "Store not found." }, { status: 404 });
    }
    const countryCode = await getMarketplaceCountryCode();
    if (!ADSENSE_REVIEW_MODE && merchant.country_code !== countryCode) {
      return NextResponse.json({ error: "This store is not part of your selected country marketplace." }, { status: 403 });
    }

    const expired =
      merchant.maintenance_expires_at &&
      new Date(merchant.maintenance_expires_at) < new Date();

    if (
      merchant.is_active !== true ||
      merchant.is_verified !== true ||
      merchant.is_on_marketplace !== true ||
      merchant.payment_receiving_status !== "ACTIVE" ||
      merchant.cart_status !== "ENABLED" ||
      merchant.checkout_status !== "ENABLED" ||
      !!expired
    ) {
      return NextResponse.json(
        { error: ADSENSE_REVIEW_MODE
            ? "This store has not activated online ordering yet. Please contact the seller on WhatsApp."
            : "This store is in showcase mode and is not accepting orders yet." },
        { status: 403 }
      );
    }

    const { data: product, error: productError } = await admin
      .from("products")
      .select("id, merchant_id, is_active, price, stock, track_inventory, variants")
      .eq("id", productId)
      .eq("merchant_id", merchant.id)
      .maybeSingle();

    if (productError) throw productError;
    if (!product || product.is_active !== true) {
      return NextResponse.json(
        { error: "This product is unavailable." },
        { status: 404 }
      );
    }

    const variants = Array.isArray(product.variants) ? product.variants : [];
    const selectedVariant = requestedVariantId
      ? findVariant(variants, requestedVariantId)
      : null;

    if (variants.length && !selectedVariant) {
      return NextResponse.json(
        { error: "Select a valid product variant before adding it to your cart." },
        { status: 400 }
      );
    }
    if (!variants.length && requestedVariantId) {
      return NextResponse.json(
        { error: "This product does not have selectable variants." },
        { status: 400 }
      );
    }

    const selectedStock = selectedVariant ? variantStock(selectedVariant) : null;
    const trackInventory = product.track_inventory !== false;

    if (
      trackInventory &&
      selectedStock !== null &&
      selectedStock < quantityToAdd
    ) {
      return NextResponse.json(
        { error: "The selected variant does not have enough stock." },
        { status: 409 }
      );
    }

    const variantName = String(
      selectedVariant?.name || selectedVariant?.nameen || ""
    );
    const cartVariantId = selectedVariant
      ? String(selectedVariant.id || selectedVariant.vid || "")
      : "";

    const { cartId, isNew } = getCartId(request);

    const { data: existing, error: existingError } = await admin
      .from("marketplace_cart_items")
      .select("id, quantity")
      .eq("cart_id", cartId)
      .eq("merchant_id", String(merchant.id))
      .eq("product_id", productId)
      .eq("variant_id", cartVariantId)
      .maybeSingle();

    if (existingError) throw existingError;

    const newQuantity = Math.min(
      MAX_QUANTITY,
      (existing?.quantity || 0) + quantityToAdd
    );

    if (
      trackInventory &&
      selectedStock !== null &&
      newQuantity > selectedStock
    ) {
      return NextResponse.json(
        { error: "Your cart quantity would exceed the available variant stock." },
        { status: 409 }
      );
    }

    const { error: saveError } = await admin
      .from("marketplace_cart_items")
      .upsert(
        {
          cart_id: cartId,
          merchant_id: String(merchant.id),
          product_id: productId,
          variant_id: cartVariantId,
          variant_name: variantName,
          quantity: newQuantity,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "cart_id,merchant_id,product_id,variant_id" }
      );

    if (saveError) throw saveError;

    const items = await readCart(cartId, countryCode);
    const response = NextResponse.json({ items });

    return isNew
      ? attachCartCookie(response, request, cartId)
      : response;
  } catch (error) {
    console.error("Shared cart POST failed:", error);
    return NextResponse.json(
      { error: "Could not add this product to your cart." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const productId = String(body.product_id || "").trim();
    const merchantId = String(body.merchant_id || "").trim();
    const variantId = String(body.variant_id || "").trim();
    const quantity = Number(body.quantity);

    if (!productId || !merchantId || !Number.isFinite(quantity)) {
      return NextResponse.json(
        { error: "Product, store, and valid quantity are required." },
        { status: 400 }
      );
    }

    const { cartId, isNew } = getCartId(request);
    const countryCode = await getMarketplaceCountryCode();
    const admin = createAdminClient();

    if (quantity <= 0) {
      const { error } = await admin
        .from("marketplace_cart_items")
        .delete()
        .eq("cart_id", cartId)
        .eq("merchant_id", merchantId)
        .eq("product_id", productId)
        .eq("variant_id", variantId);

      if (error) throw error;
    } else {
      const { data: product, error: productError } = await admin
        .from("products")
        .select("id, price, stock, track_inventory, variants")
        .eq("id", productId)
        .eq("merchant_id", merchantId)
        .maybeSingle();

      if (productError) throw productError;
      if (!product) {
        return NextResponse.json({ error: "Product is unavailable." }, { status: 404 });
      }

      const variants = Array.isArray(product.variants) ? product.variants : [];
      const selectedVariant = variantId
        ? findVariant(variants, variantId)
        : null;

      if ((variants.length && !selectedVariant) || (!variants.length && variantId)) {
        return NextResponse.json({ error: "The selected variant is unavailable." }, { status: 409 });
      }

      const selectedStock = selectedVariant ? variantStock(selectedVariant) : null;
      const requestedQuantity = safeQuantity(quantity);

      if (
        product.track_inventory !== false &&
        selectedStock !== null &&
        requestedQuantity > selectedStock
      ) {
        return NextResponse.json(
          { error: "Requested quantity exceeds available variant stock." },
          { status: 409 }
        );
      }

      const { error } = await admin
        .from("marketplace_cart_items")
        .update({
          quantity: requestedQuantity,
          updated_at: new Date().toISOString(),
        })
        .eq("cart_id", cartId)
        .eq("merchant_id", merchantId)
        .eq("product_id", productId)
        .eq("variant_id", variantId);

      if (error) throw error;
    }

    const items = await readCart(cartId, countryCode);
    const response = NextResponse.json({ items });

    return isNew
      ? attachCartCookie(response, request, cartId)
      : response;
  } catch (error) {
    console.error("Shared cart PATCH failed:", error);
    return NextResponse.json(
      { error: "Could not update your cart." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json();
    const productId = String(body.product_id || "").trim();
    const merchantId = String(body.merchant_id || "").trim();
    const variantId = String(body.variant_id || "").trim();

    if (!productId || !merchantId) {
      return NextResponse.json(
        { error: "Product and store are required." },
        { status: 400 }
      );
    }

    const { cartId, isNew } = getCartId(request);
    const countryCode = await getMarketplaceCountryCode();
    const admin = createAdminClient();

    const { error } = await admin
      .from("marketplace_cart_items")
      .delete()
      .eq("cart_id", cartId)
      .eq("merchant_id", merchantId)
      .eq("product_id", productId)
      .eq("variant_id", variantId);

    if (error) throw error;

    const items = await readCart(cartId, countryCode);
    const response = NextResponse.json({ items });

    return isNew
      ? attachCartCookie(response, request, cartId)
      : response;
  } catch (error) {
    console.error("Shared cart DELETE failed:", error);
    return NextResponse.json(
      { error: "Could not remove this product." },
      { status: 500 }
    );
  }
}