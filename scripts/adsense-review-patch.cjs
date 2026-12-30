/**
 * OrizzonCart - AdSense Review Mode patch.
 * Idempotent: safe to re-run. Validates ALL patterns before writing anything.
 * Reverse after AdSense approval: NEXT_PUBLIC_ADSENSE_REVIEW_MODE="false" + redeploy.
 */
const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const B = String.fromCharCode(0x2022);        // bullet
const STORE = String.fromCodePoint(0x1F3EA);  // store emoji

const files = {};
const original = {};
const failures = [];
const log = [];

function load(rel) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) { failures.push("MISSING FILE: " + rel); files[rel] = ""; original[rel] = ""; return; }
  let t = fs.readFileSync(p, "utf8");
  if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
  files[rel] = t; original[rel] = t;
}

function op(rel, label, marker, find, replacement) {
  const c = files[rel];
  if (c.includes(marker)) { log.push("SKIP (already applied) " + rel + " :: " + label); return; }
  let idx = -1, len = 0;
  if (find instanceof RegExp) {
    const m = find.exec(c);
    if (m) { idx = m.index; len = m[0].length; }
  } else {
    idx = c.indexOf(find); len = find.length;
  }
  if (idx < 0) { failures.push("PATTERN NOT FOUND: " + rel + " :: " + label); return; }
  files[rel] = c.slice(0, idx) + replacement + c.slice(idx + len);
  log.push("OK   " + rel + " :: " + label);
}

function addImports(rel, lines) {
  const c = files[rel];
  const missing = lines.filter((l) => !c.includes(l));
  if (!missing.length) { log.push("SKIP imports " + rel); return; }
  const block = missing.join("\n") + "\n";
  const m = /^(['"])use client\1[^\n]*\n/.exec(c);
  files[rel] = m ? c.slice(0, m[0].length) + block + c.slice(m[0].length) : block + c;
  log.push("OK   imports " + rel);
}

const PAGE = "src/app/page.tsx";
const CATS = "src/app/marketplace/categories/page.tsx";
const STORES = "src/app/marketplace/stores/page.tsx";
const SP = "src/app/marketplace/store/[store_slug]/page.tsx";
const PP = "src/app/marketplace/p/[slug]/page.tsx";
const RT = "src/app/api/marketplace-cart/route.ts";
const CC = "src/lib/marketplace-cart-client.ts";
const CP = "src/app/marketplace/cart/page.tsx";
const LY = "src/app/layout.tsx";

[PAGE, CATS, STORES, SP, PP, RT, CC, CP, LY].forEach(load);

addImports(PAGE, ["import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';", "import { isStorefrontActivated } from '@/lib/storefront-status';"]);
addImports(CATS, ["import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';"]);
addImports(STORES, ["import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';"]);
addImports(SP, ["import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';", "import { isStorefrontActivated } from '@/lib/storefront-status';"]);
addImports(PP, ["import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';", "import { isStorefrontActivated } from '@/lib/storefront-status';"]);
addImports(RT, ['import { ADSENSE_REVIEW_MODE } from "@/lib/review-mode";', 'import { isStorefrontActivated } from "@/lib/storefront-status";']);
addImports(CP, ['import { ADSENSE_REVIEW_MODE } from "@/lib/review-mode";', 'import { buildCartOrderMessage } from "@/lib/whatsapp";', 'import { MarketplaceWhatsAppButton } from "@/components/marketplace/MarketplaceWhatsAppButton";']);
addImports(LY, ["import { ADS_ON_STOREFRONTS } from '@/lib/review-mode';"]);

op(PAGE, "merchants query", "? await merchantQuery",
  /const \{ data: merchants \} = await admin[\s\S]*?\.eq\('merchant_type', 'physical'\);/,
  String.raw`const merchantQuery = admin
    .from('merchants')
    .select('id, store_slug, store_name, logo_url, theme_id, last_dashboard_at, country_code, currency_code, is_verified, payment_receiving_status, cart_status, checkout_status, maintenance_expires_at')
    .eq('is_on_marketplace', true)
    .eq('is_active', true)
    .eq('merchant_type', 'physical');

  const { data: merchants } = ADSENSE_REVIEW_MODE
    ? await merchantQuery
    : await merchantQuery
        .eq('country_code', countryCode)
        .eq('payment_receiving_status', 'ACTIVE')
        .eq('is_verified', true);`);

op(PAGE, "profiles gated", "profileEligible",
  "const displayMerchants = rankedMerchants.slice(0, 10);",
  String.raw`const profileEligible = ADSENSE_REVIEW_MODE
    ? rankedMerchants.filter((m: any) => isStorefrontActivated(m))
    : rankedMerchants;
  const displayMerchants = profileEligible.slice(0, 10);`);

op(PAGE, "header badge", "All stores",
  /Verified sellers[^{]*\{countryCode\}/,
  "{ADSENSE_REVIEW_MODE ? 'All stores " + B + " prices as posted' : 'Verified sellers " + B + " ' + countryCode}");

op(CATS, "merchants query", "? await merchantQuery",
  /const \{ data: merchants \} = await admin[\s\S]*?\.eq\('merchant_type', 'physical'\);/,
  String.raw`const merchantQuery = admin
    .from('merchants')
    .select('id, store_slug, store_name, theme_id, last_dashboard_at, country_code')
    .eq('is_on_marketplace', true)
    .eq('is_active', true)
    .eq('merchant_type', 'physical');

  const { data: merchants } = ADSENSE_REVIEW_MODE
    ? await merchantQuery
    : await merchantQuery
        .eq('country_code', countryCode)
        .eq('payment_receiving_status', 'ACTIVE')
        .eq('is_verified', true);`);

op(STORES, "stores query", "storesQuery",
  /const \{ data: merchants \} = await admin[\s\S]*?\.eq\('country_code', countryCode\);/,
  String.raw`const storesQuery = admin
    .from('merchants')
    .select('id, store_slug, store_name, logo_url, theme_id, last_dashboard_at')
    .eq('is_on_marketplace', true)
    .eq('payment_receiving_status', 'ACTIVE')
    .eq('is_verified', true)
    .eq('is_active', true)
    .eq('merchant_type', 'physical');

  const { data: merchants } = ADSENSE_REVIEW_MODE
    ? await storesQuery.eq('cart_status', 'ENABLED').eq('checkout_status', 'ENABLED')
    : await storesQuery.eq('country_code', countryCode);`);

op(SP, "metadata country", "(ADSENSE_REVIEW_MODE || merchant.country_code",
  "merchant.country_code === countryCode",
  "(ADSENSE_REVIEW_MODE || merchant.country_code === countryCode)");

op(SP, "page country gate", "!ADSENSE_REVIEW_MODE && m &&",
  "if (m && m.country_code !== countryCode)",
  "if (!ADSENSE_REVIEW_MODE && m && m.country_code !== countryCode)");

op(SP, "eligible", "isStorefrontActivated(m)",
  /const eligible =\s*m\.is_active &&[\s\S]*?m\.is_on_marketplace;/,
  String.raw`const eligible = ADSENSE_REVIEW_MODE
  ? isStorefrontActivated(m) && m.merchant_type === 'physical'
  : m.is_active &&
    m.merchant_type === 'physical' &&
    m.is_verified &&
    m.payment_receiving_status === 'ACTIVE' &&
    m.is_on_marketplace;`);

op(PP, "merchant select", "whatsapp_number, cart_status",
  "'id, store_name, store_slug, logo_url, is_active, is_verified, is_on_marketplace, payment_receiving_status, merchant_type'",
  "'id, store_name, store_slug, logo_url, is_active, is_verified, is_on_marketplace, payment_receiving_status, merchant_type, whatsapp_number, cart_status, checkout_status, maintenance_expires_at'");

op(PP, "visibility gate", "productVisible",
  /if \(\s*!merchant \|\|[\s\S]*?\)\s*\{\s*notFound\(\);\s*\}/,
  String.raw`const storefrontActive = isStorefrontActivated(merchant);

  const productVisible = ADSENSE_REVIEW_MODE
    ? Boolean(merchant && merchant.is_active && merchant.is_on_marketplace && merchant.merchant_type === 'physical' && merchant.store_slug)
    : Boolean(merchant && merchant.is_active && merchant.merchant_type === 'physical' && merchant.is_verified && merchant.is_on_marketplace && merchant.payment_receiving_status === 'ACTIVE' && merchant.store_slug);

  if (!productVisible) notFound();`);

op(PP, "indexable", "const indexable = ADSENSE_REVIEW_MODE",
  /const indexable = Boolean\([\s\S]*?\);/,
  String.raw`const indexable = ADSENSE_REVIEW_MODE
    ? Boolean(merchant && merchant.is_active && merchant.is_on_marketplace && merchant.merchant_type === 'physical')
    : Boolean(merchant && merchant.is_active && merchant.merchant_type === 'physical' && merchant.is_verified && merchant.is_on_marketplace && merchant.payment_receiving_status === 'ACTIVE');`);

op(PP, "more query", "moreQuery",
  /const \{ data: more \} = await admin[\s\S]*?\.limit\(24\);/,
  String.raw`const moreQuery = admin
    .from('products')
    .select('id, name, slug, price, currency_code, images, merchants!inner(store_name, store_slug, is_on_marketplace, country_code)')
    .eq('is_active', true)
    .eq('merchants.is_on_marketplace', true)
    .eq('merchants.is_active', true)
    .eq('merchants.merchant_type', 'physical')
    .eq('is_digital', false)
    .neq('id', product.id)
    .order('created_at', { ascending: false })
    .limit(24);

  const { data: more } = ADSENSE_REVIEW_MODE
    ? await moreQuery
    : await moreQuery
        .eq('merchants.is_verified', true)
        .eq('merchants.payment_receiving_status', 'ACTIVE')
        .eq('merchants.country_code', countryCode);`);

op(PP, "profile link + panel", "canOrder={storefrontActive}",
  /\{merchant \? \(\s*<Link[\s\S]*?\) : null\}\s*<MarketplacePurchasePanel[\s\S]*?\/>/,
  String.raw`{merchant ? (
              !ADSENSE_REVIEW_MODE || storefrontActive ? (
                <Link
                  href={'/marketplace/store/' + merchant.store_slug}
                  className="inline-flex items-center gap-2 text-sm text-gray-600"
                >
                  ${STORE} {merchant.store_name} ${B} View profile
                </Link>
              ) : (
                <span className="inline-flex items-center gap-2 text-sm text-gray-600">
                  ${STORE} {merchant.store_name}
                </span>
              )
            ) : null}

            <MarketplacePurchasePanel
              product={product}
              storeSlug={merchant?.store_slug || ''}
              currency={(product as any).currency_code}
              storeName={merchant?.store_name || ''}
              whatsappNumber={(merchant as any)?.whatsapp_number || ''}
              canOrder={storefrontActive}
            />`);

op(RT, "readCart queries", "const merchantsQuery",
  /const \[\{ data: products, error: productError \}, \{ data: merchants, error: merchantError \}\] =\s*await Promise\.all\(\[[\s\S]*?\]\);/,
  String.raw`const merchantsQuery = admin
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
    ]);`);

op(RT, "item fields", "merchant_whatsapp:",
  'merchant_slug: merchant.store_slug || "",',
  String.raw`merchant_slug: merchant.store_slug || "",
      merchant_whatsapp: (merchant as any).whatsapp_number || null,
      storefront_active: isStorefrontActivated(merchant),`);

op(RT, "posted currency", "(product as any).currency_code || merchant.currency_code",
  'currency_code: merchant.currency_code || "NGN",',
  'currency_code: (product as any).currency_code || merchant.currency_code || "NGN",');

op(RT, "POST country gate", "!ADSENSE_REVIEW_MODE && merchant.country_code",
  "if (merchant.country_code !== countryCode) {",
  "if (!ADSENSE_REVIEW_MODE && merchant.country_code !== countryCode) {");

op(RT, "showcase message", "has not activated online ordering yet",
  '{ error: "This store is in showcase mode and is not accepting orders yet." },',
  String.raw`{ error: ADSENSE_REVIEW_MODE
            ? "This store has not activated online ordering yet. Please contact the seller on WhatsApp."
            : "This store is in showcase mode and is not accepting orders yet." },`);

op(CC, "item type", "storefront_active?: boolean;",
  "merchant_slug: string;",
  String.raw`merchant_slug: string;
  merchant_whatsapp?: string | null;
  storefront_active?: boolean;`);

op(CP, "group type", "merchant_whatsapp: string | null;",
  "merchant_slug: string;",
  String.raw`merchant_slug: string;
          merchant_whatsapp: string | null;
          storefront_active: boolean;`);

op(CP, "group init", "merchant_whatsapp: item.merchant_whatsapp",
  "merchant_slug: item.merchant_slug,",
  String.raw`merchant_slug: item.merchant_slug,
          merchant_whatsapp: item.merchant_whatsapp || null,
          storefront_active: item.storefront_active !== false,`);

op(CP, "checkout link gate", "(!ADSENSE_REVIEW_MODE || merchantCart.storefront_active)",
  /<Link\s*href=\{getStoreUrl\(merchantCart\.merchant_slug\)\}[\s\S]*?<\/Link>/,
  String.raw`{(!ADSENSE_REVIEW_MODE || merchantCart.storefront_active) && (
                      <Link
                        href={getStoreUrl(merchantCart.merchant_slug)}
                        className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-purple-600 hover:text-purple-800"
                      >
                        View store & checkout
                        <ExternalLink size={13} />
                      </Link>
                    )}`);

op(CP, "whatsapp order block", "Send this order on WhatsApp",
  /\{formatCurrency\(storeSubtotal, merchantCart\.items\[0\]\?\.currency_code\)\}\s*<\/span>\s*<\/div>/,
  String.raw`{formatCurrency(storeSubtotal, merchantCart.items[0]?.currency_code)}
                    </span>
                  </div>

                  {ADSENSE_REVIEW_MODE && (
                    <div className="border-t border-gray-100 bg-white px-3 py-2.5">
                      <MarketplaceWhatsAppButton
                        phone={merchantCart.merchant_whatsapp}
                        message={buildCartOrderMessage({
                          storeName: merchantCart.merchant_name,
                          storeUrl: getStoreUrl(merchantCart.merchant_slug),
                          currency: merchantCart.items[0]?.currency_code || "NGN",
                          subtotal: storeSubtotal,
                          items: merchantCart.items.map((i) => ({
                            name: i.name,
                            variantName: i.variant_name,
                            quantity: i.quantity,
                            price: i.price,
                            lineTotal: i.line_total,
                          })),
                        })}
                        label="Send this order on WhatsApp"
                        fullWidth
                      />
                    </div>
                  )}`);

op(CP, "info box", "Order via WhatsApp",
  /<h2 className="text-sm font-bold text-purple-900">\s*Checkout separately with each store\s*<\/h2>\s*<p className="mt-1 text-xs leading-5 text-gray-700">[\s\S]*?<\/p>/,
  String.raw`<h2 className="text-sm font-bold text-purple-900">
                {ADSENSE_REVIEW_MODE
                  ? "Order via WhatsApp - checkout lives in each store"
                  : "Checkout separately with each store"}
              </h2>
              <p className="mt-1 text-xs leading-5 text-gray-700">
                {ADSENSE_REVIEW_MODE
                  ? "There is no checkout on the marketplace. Send your cart to the seller on WhatsApp, or open their store to check out there. Prices stay in each seller's posted currency."
                  : "Select 'View store & checkout' above to see the store information, delivery details and payment options, then complete your order directly in that store. There is no combined checkout for different stores."}
              </p>`);

op(LY, "ads comment", "merchant storefronts stay ad-free",
  /\{\/\* AdSense script[\s\S]*?\*\//,
  "{/* AdSense on the main domain only - merchant storefronts stay ad-free (NEXT_PUBLIC_ADS_ON_STOREFRONTS restores them) */");

op(LY, "ads script gate", "(!isMerchantStorefront || ADS_ON_STOREFRONTS)",
  /<Script\s*id="adsense-script"[\s\S]*?\/>/,
  String.raw`{(!isMerchantStorefront || ADS_ON_STOREFRONTS) && (
          <Script
            id="adsense-script"
            async
            strategy="afterInteractive"
            src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3957914903160068"
            crossOrigin="anonymous"
          />
        )}`);

op(LY, "consent enableAds", "(isMerchantStorefront && ADS_ON_STOREFRONTS)",
  "enableAds={isMainSite || isMarketplace || isMerchantStorefront}",
  "enableAds={isMainSite || isMarketplace || (isMerchantStorefront && ADS_ON_STOREFRONTS)}");

/* ---------- New / rewritten files ---------- */
const created = {};

created["src/lib/review-mode.ts"] = String.raw`/**
 * MASTER SWITCH - AdSense review mode.
 * ON (default): global feed, WhatsApp ordering, gated profiles, ad-free storefronts.
 * REVERSE after AdSense approval: set NEXT_PUBLIC_ADSENSE_REVIEW_MODE="false"
 * in .env.local AND in Vercel env vars, then redeploy. Nothing else to touch.
 */
export const ADSENSE_REVIEW_MODE =
  process.env.NEXT_PUBLIC_ADSENSE_REVIEW_MODE !== "false";

/** Merchant storefront subdomains are ad-free. Set "true" to restore ads there. */
export const ADS_ON_STOREFRONTS =
  process.env.NEXT_PUBLIC_ADS_ON_STOREFRONTS === "true";
`;

created["src/lib/storefront-status.ts"] = String.raw`/**
 * Single source of truth for "storefront activated".
 * Mirrors the storefront isShowcaseMode check and the cart API order block.
 * Change the requirement HERE only.
 */
export function isStorefrontActivated(merchant: any): boolean {
  if (!merchant) return false;
  const expired =
    merchant.maintenance_expires_at &&
    new Date(merchant.maintenance_expires_at) < new Date();
  return (
    merchant.is_active === true &&
    merchant.is_verified === true &&
    merchant.is_on_marketplace === true &&
    merchant.payment_receiving_status === "ACTIVE" &&
    merchant.cart_status === "ENABLED" &&
    merchant.checkout_status === "ENABLED" &&
    !expired
  );
}
`;

created["src/lib/whatsapp.ts"] = String.raw`import { formatCurrency } from "@/lib/format-currency";

/** Same normalization ConfirmWithSeller already uses (0XXXXXXXXXX -> 234...). */
export function normalizeWhatsAppNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let n = String(raw).replace(/[^\d+]/g, "");
  if (n.startsWith("+")) n = n.slice(1);
  if (n.startsWith("00")) n = n.slice(2);
  if (n.startsWith("0") && n.length === 11) n = "234" + n.slice(1);
  if (n.length < 10) return null;
  return n;
}

export function waLink(phone: string | null | undefined, message: string): string | null {
  const n = normalizeWhatsAppNumber(phone);
  return n ? "https://wa.me/" + n + "?text=" + encodeURIComponent(message) : null;
}

export function buildProductInquiryMessage(opts: {
  productName: string;
  price: number;
  currency: string;
  variantName?: string;
  quantity: number;
  productUrl: string;
}): string {
  const variant = opts.variantName ? " (" + opts.variantName + ")" : "";
  return (
    "Hi, I'm interested in *" + opts.productName + "*" + variant +
    "\nQty: " + opts.quantity +
    "\nPrice: " + formatCurrency(opts.price, opts.currency) + " each" +
    (opts.productUrl ? "\n\nProduct link: " + opts.productUrl : "") +
    "\n\nIs it still available?"
  );
}

export function buildCartOrderMessage(opts: {
  storeName: string;
  storeUrl: string;
  currency: string;
  subtotal: number;
  items: Array<{ name: string; variantName?: string; quantity: number; price: number; lineTotal: number }>;
}): string {
  const lines = opts.items.map((i) => {
    const variant = i.variantName ? " (" + i.variantName + ")" : "";
    return "- " + i.quantity + "x " + i.name + variant + " - " +
      formatCurrency(i.price, opts.currency) + " each = " +
      formatCurrency(i.lineTotal, opts.currency);
  });
  return (
    "Hello " + opts.storeName + ", I'd like to order from my OrizzonCart cart:\n\n" +
    lines.join("\n") +
    "\n\nSubtotal: " + formatCurrency(opts.subtotal, opts.currency) +
    "\nStore: " + opts.storeUrl +
    "\n\nPlease confirm availability, delivery and how to pay. Thank you!"
  );
}
`;

created["src/components/marketplace/MarketplaceWhatsAppButton.tsx"] = String.raw`"use client";

import { waLink } from "@/lib/whatsapp";

export function MarketplaceWhatsAppButton({
  phone,
  message,
  label = "Chat on WhatsApp",
  fullWidth = false,
  className = "",
}: {
  phone: string | null | undefined;
  message: string;
  label?: string;
  fullWidth?: boolean;
  className?: string;
}) {
  const href = waLink(phone, message);
  if (!href) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={
        (fullWidth ? "w-full " : "") +
        "inline-flex items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-sm font-extrabold text-white shadow-md transition hover:bg-green-700 active:scale-[0.99] " +
        className
      }
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
      </svg>
      {label}
    </a>
  );
}
`;

created["src/components/marketplace/MarketplacePurchasePanel.tsx"] = String.raw`'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { addSharedCartItem } from '@/lib/marketplace-cart-client';
import { formatCurrency } from '@/lib/format-currency';
import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';
import { buildProductInquiryMessage, normalizeWhatsAppNumber } from '@/lib/whatsapp';
import { MarketplaceWhatsAppButton } from './MarketplaceWhatsAppButton';

export function MarketplacePurchasePanel({
  product,
  storeSlug,
  currency,
  storeName = '',
  whatsappNumber = '',
  canOrder = true,
}: {
  product: any;
  storeSlug: string;
  currency: string;
  storeName?: string;
  whatsappNumber?: string;
  canOrder?: boolean;
}) {
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  const [selectedVariantId, setSelectedVariantId] = useState<string>(
    variants[0]?.id || variants[0]?.vid || ''
  );
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);

  const selected = variants.find((v: any) => (v.id || v.vid) === selectedVariantId) || null;
  const price = Number(selected?.sellingPrice ?? product?.price ?? 0);
  const stock = selected ? Number(selected.inventory ?? 0) : Number(product?.stock ?? 0);
  const trackInventory = product?.track_inventory !== false;
  const available = trackInventory ? stock > 0 : true;

  const allowCart = !ADSENSE_REVIEW_MODE || canOrder;
  const hasWhatsApp = Boolean(normalizeWhatsAppNumber(whatsappNumber));
  const waMessage = buildProductInquiryMessage({
    productName: product?.name || 'this product',
    price,
    currency,
    variantName: selected?.name || selected?.nameen || '',
    quantity: qty,
    productUrl: typeof window !== 'undefined' ? window.location.href : '',
  });

  async function addToCart() {
    if (variants.length && !selectedVariantId) {
      toast.error('Please select a variant');
      return;
    }
    setBusy(true);
    try {
      await addSharedCartItem(
        storeSlug,
        product.id,
        qty,
        selectedVariantId,
        selected?.name || selected?.nameen || selected?.variantKey || ''
      );
      toast.success('Added to cart');
    } catch (e: any) {
      toast.error(e?.message || 'Could not add to cart');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 pt-2 border-t border-gray-100 mt-4">
      {variants.length > 0 && (
        <div>
          <label className="text-xs font-bold text-gray-700 block mb-1.5">Options</label>
          <div className="flex flex-wrap gap-2">
            {variants.map((v: any) => {
              const id = v.id || v.vid;
              const vStock = Number(v.inventory ?? 0);
              const out = trackInventory && vStock <= 0;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={out}
                  onClick={() => {
                    setSelectedVariantId(id);
                    setQty(1);
                  }}
                  className={
                    'px-3 py-1.5 rounded-lg text-xs font-bold border ' +
                    (selectedVariantId === id
                      ? 'bg-purple-600 text-white border-purple-600'
                      : out
                      ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-purple-400')
                  }
                >
                  {v.name || v.nameen || v.variantKey || v.sku || id}
                  {out ? ' (out)' : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center gap-3">
        <p className="text-2xl font-extrabold text-purple-700">
          {formatCurrency(price, currency)}
        </p>
        <p className={'text-xs font-bold ' + (available ? 'text-green-600' : 'text-red-600')}>
          {available ? 'In stock (' + stock + ')' : 'Out of stock'}
        </p>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setQty((q) => Math.max(1, q - 1))}
          className="w-9 h-9 rounded-lg border border-gray-300 font-bold text-lg flex items-center justify-center hover:bg-gray-50"
        >
          -
        </button>
        <span className="w-8 text-center font-bold text-sm">{qty}</span>
        <button
          type="button"
          onClick={() => setQty((q) => Math.min(trackInventory ? stock : 99, q + 1))}
          className="w-9 h-9 rounded-lg border border-gray-300 font-bold text-lg flex items-center justify-center hover:bg-gray-50"
        >
          +
        </button>
      </div>

      {allowCart ? (
        <div className={ADSENSE_REVIEW_MODE && hasWhatsApp ? 'grid grid-cols-2 gap-2' : ''}>
          <button
            type="button"
            onClick={addToCart}
            disabled={busy || !available || !storeSlug}
            className="w-full rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 text-white font-extrabold py-3.5 text-sm shadow-md active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {busy ? 'Adding...' : 'Add to cart'}
          </button>
          {ADSENSE_REVIEW_MODE && (
            <MarketplaceWhatsAppButton phone={whatsappNumber} message={waMessage} label="WhatsApp" fullWidth />
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
            {storeName || 'This store'} hasn&apos;t activated online checkout yet.
            Chat with the seller on WhatsApp to order this item.
          </div>
          <MarketplaceWhatsAppButton phone={whatsappNumber} message={waMessage} label="Order on WhatsApp" fullWidth />
          {!hasWhatsApp && (
            <p className="text-xs text-gray-500 text-center">
              The seller has not added a WhatsApp number yet. Please check back later.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
`;

/* ---------- Validate everything before writing anything ---------- */
if (failures.length) {
  console.error("\nFAILED - NOTHING WAS WRITTEN. Fix or report these:");
  failures.forEach((f) => console.error("  " + f));
  process.exit(1);
}

let written = 0;
for (const rel of Object.keys(files)) {
  if (files[rel] !== original[rel]) {
    fs.writeFileSync(path.join(ROOT, rel), files[rel], "utf8");
    written++;
  }
}
for (const rel of Object.keys(created)) {
  const p = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  let cur = null;
  if (fs.existsSync(p)) {
    cur = fs.readFileSync(p, "utf8");
    if (cur.charCodeAt(0) === 0xFEFF) cur = cur.slice(1);
  }
  if (cur !== created[rel]) { fs.writeFileSync(p, created[rel], "utf8"); written++; log.push("WROTE " + rel); }
  else log.push("SKIP (identical) " + rel);
}

/* ---------- Ensure env flags exist ---------- */
const envPath = path.join(ROOT, ".env.local");
let env = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
let envChanged = false;
if (!env.includes("NEXT_PUBLIC_ADSENSE_REVIEW_MODE")) {
  env += '\n# AdSense review mode (set "false" after approval to restore everything)\nNEXT_PUBLIC_ADSENSE_REVIEW_MODE="true"\n';
  envChanged = true;
}
if (!env.includes("NEXT_PUBLIC_ADS_ON_STOREFRONTS")) {
  env += 'NEXT_PUBLIC_ADS_ON_STOREFRONTS="false"\n';
  envChanged = true;
}
if (envChanged) { fs.writeFileSync(envPath, env, "utf8"); log.push("WROTE .env.local flags"); }

log.forEach((l) => console.log(l));
console.log("\nALL CHECKS PASSED. Files updated: " + written);
console.log('Next: npx tsc --noEmit   then   npm run dev');
