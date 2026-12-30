const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();

const TOKENS = {
  "{{BULLET}}": String.fromCharCode(0x2022),
  "{{ARROW}}": String.fromCharCode(0x2192),
  "{{ELLIPSIS}}": String.fromCharCode(0x2026),
  "{{EMDASH}}": String.fromCharCode(0x2014),
  "{{GREEN}}": String.fromCodePoint(0x1F7E2),
  "{{SPARK}}": String.fromCharCode(0x2728),
  "{{COMPASS}}": String.fromCodePoint(0x1F9ED),
  "{{STORE}}": String.fromCodePoint(0x1F3EA),
  "{{BOX}}": String.fromCodePoint(0x1F4E6),
  "{{CHECK}}": String.fromCharCode(0x2705),
  "{{LOCK}}": String.fromCodePoint(0x1F512),
  "{{PIN}}": String.fromCodePoint(0x1F4CD)
};
function fin(s) { for (const k of Object.keys(TOKENS)) s = s.split(k).join(TOKENS[k]); return s; }

const files = {};
const original = {};
const failures = [];
const log = [];
const crlf = {};
function lf(s) { return s.replace(/\r\n/g, "\n"); }

function load(rel) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) { failures.push("MISSING FILE: " + rel); files[rel] = ""; original[rel] = ""; return; }
  let t = fs.readFileSync(p, "utf8");
  if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
  crlf[rel] = t.includes("\r\n");
  t = lf(t);
  files[rel] = t; original[rel] = t;
}
function op(rel, label, marker, find, replacement) {
  if (typeof find === 'string') find = lf(find);
  replacement = lf(replacement);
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
function write(rel, content) {
  const p = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, fin(content), "utf8");
}

const CATS = "src/app/marketplace/categories/page.tsx";
const PROD = "src/app/marketplace/p/[slug]/page.tsx";
const FLASH = "src/app/marketplace/flash-deals/page.tsx";
const MW = "src/middleware.ts";
const PAGE = "src/app/page.tsx";
const FEED = "src/components/marketplace/MarketplaceInfiniteFeed.tsx";

[CATS, PROD, FLASH, MW].forEach(load);
if (!fs.existsSync(path.join(ROOT, "src/lib/storefront-status.ts"))) failures.push("MISSING src/lib/storefront-status.ts (run earlier patches first)");
if (!fs.existsSync(path.join(ROOT, "src/lib/review-mode.ts"))) failures.push("MISSING src/lib/review-mode.ts (run earlier patches first)");

/* ---------- Categories: tier sort ---------- */
op(CATS, "import helper", "import { isStorefrontActivated } from '@/lib/storefront-status';",
  "import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';",
  String.raw`import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';
import { isStorefrontActivated } from '@/lib/storefront-status';`);

op(CATS, "select tier fields", "maintenance_expires_at",
  "'id, store_slug, store_name, theme_id, last_dashboard_at, country_code'",
  "'id, store_slug, store_name, theme_id, last_dashboard_at, country_code, is_active, is_on_marketplace, is_verified, payment_receiving_status, cart_status, checkout_status, maintenance_expires_at'");

op(CATS, "tier sort", "isStorefrontActivated(byId.get(a.merchant_id))",
  String.raw`    list = (data || [])
      .filter((p: any) => matchesCategory(p, cat))
      .filter((p: any) => matchesSearch(p, byId.get(p.merchant_id), q));`,
  String.raw`    list = (data || [])
      .filter((p: any) => matchesCategory(p, cat))
      .filter((p: any) => matchesSearch(p, byId.get(p.merchant_id), q));

    // Water and oil: activated storefronts on top, still-setting-up stores below.
    list = list.slice().sort((a: any, b: any) => {
      const ta = isStorefrontActivated(byId.get(a.merchant_id)) ? 0 : 1;
      const tb = isStorefrontActivated(byId.get(b.merchant_id)) ? 0 : 1;
      return ta - tb;
    });`);

/* ---------- Product page: More to explore tier sort ---------- */
op(PROD, "inner select tier fields", "merchants!inner(store_name, store_slug, is_on_marketplace, country_code, is_active",
  "merchants!inner(store_name, store_slug, is_on_marketplace, country_code)",
  "merchants!inner(store_name, store_slug, is_on_marketplace, country_code, is_active, is_verified, payment_receiving_status, cart_status, checkout_status, maintenance_expires_at)");

op(PROD, "moreOrdered sort", "moreOrdered",
  "        .eq('merchants.country_code', countryCode);",
  String.raw`        .eq('merchants.country_code', countryCode);

  // Water and oil: activated storefronts first, still-setting-up stores last.
  const moreOrdered = (more || []).slice().sort((a: any, b: any) => {
    const ta = isStorefrontActivated(a.merchants) ? 0 : 1;
    const tb = isStorefrontActivated(b.merchants) ? 0 : 1;
    return ta - tb;
  });`);

op(PROD, "map uses moreOrdered", "moreOrdered.map",
  "(more || []).map((p: any) => {",
  "moreOrdered.map((p: any) => {");

/* ---------- Flash deals: review mode + tier sort + currency fix ---------- */
op(FLASH, "imports", "import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';",
  "import { formatCurrency } from '@/lib/format-currency';",
  String.raw`import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';
import { isStorefrontActivated } from '@/lib/storefront-status';
import { formatCurrency } from '@/lib/format-currency';`);

op(FLASH, "merchants query", "? await merchantQuery",
  /const \{ data: merchants \} = await admin[\s\S]*?\.eq\('country_code', countryCode\);/,
  String.raw`const merchantQuery = admin
    .from('merchants')
    .select('id, store_name, store_slug, is_active, is_on_marketplace, is_verified, payment_receiving_status, cart_status, checkout_status, maintenance_expires_at')
    .eq('is_on_marketplace', true)
    .eq('is_active', true)
    .eq('merchant_type', 'physical');

  const { data: merchants } = ADSENSE_REVIEW_MODE
    ? await merchantQuery
    : await merchantQuery
        .eq('country_code', countryCode)
        .eq('payment_receiving_status', 'ACTIVE')
        .eq('is_verified', true);`);

op(FLASH, "select currency", "is_flash_deal, currency_code",
  "'id, name, slug, price, images, merchant_id, flash_deal_price, flash_deal_ends_at, is_flash_deal'",
  "'id, name, slug, price, images, merchant_id, flash_deal_price, flash_deal_ends_at, is_flash_deal, currency_code'");

op(FLASH, "deals tier sort", "isStorefrontActivated(a.merchant)",
  /\.map\(\(p: any\) => \(\{\s*\.\.\.p,\s*merchant: merchantMap\.get\(p\.merchant_id\),\s*\}\)\);/,
  String.raw`.map((p: any) => ({
        ...p,
        merchant: merchantMap.get(p.merchant_id),
      }));

    // Water and oil: activated storefronts first, still-setting-up stores last.
    deals = deals.slice().sort((a: any, b: any) => {
      const ta = isStorefrontActivated(a.merchant) ? 0 : 1;
      const tb = isStorefrontActivated(b.merchant) ? 0 : 1;
      return ta - tb;
    });`);

/* ---------- Middleware: no footer on home (idempotent) ---------- */
op(MW, "footer off home", "Home uses an infinite feed",
  /const isPublicBrowse =\s*pathname === '\/' \|\|\s*pathname\.startsWith\('\/marketplace\/'\)/,
  "// Home uses an infinite feed - no shared footer there.\n  const isPublicBrowse =\n    pathname.startsWith('/marketplace/')");

/* ---------- Home page rewrite: tiers + fixed Active Stores select ---------- */
const pageContent = `import AdSenseFeedCard from '@/components/ads/AdSenseFeedCard';
import { insertShuffledFeedAds } from '@/lib/adsense-feed';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { THEMES } from '@/lib/themes';
import { ProductCardAddButton } from '@/components/marketplace/ProductCardAddButton';
import { SafeImage } from '@/components/ui/SafeImage';
import { MarketplaceBottomNav } from '@/components/marketplace/MarketplaceBottomNav';
import { FlashSaleBanner } from '@/components/marketplace/FlashSaleBanner';
import { VisitorPushOptIn } from '@/components/marketplace/VisitorPushOptIn';
import { parseAffinityCookie, rankActiveStores } from '@/lib/active-stores-feed';
import { getMarketplaceCountryCode } from '@/lib/geo/marketplace-country';
import { getCurrencySymbol } from '@/lib/geo/country-currency';
import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';
import { isStorefrontActivated } from '@/lib/storefront-status';
import { MarketplaceInfiniteFeed, type FeedProduct } from '@/components/marketplace/MarketplaceInfiniteFeed';

export const dynamic = 'force-dynamic';

const MAIN_URL = 'https://orizzoncart.com.ng';

export const metadata = {
  title: 'OrizzonCart Marketplace {{EMDASH}} Shop Verified Nigerian Stores Online',
  description:
    'OrizzonCart Marketplace brings verified Nigerian stores together: fashion, tech, beauty, foods and more. Flash deals daily, secure payments, trackable delivery. Shop the OrizzonCart Marketplace today.',
  keywords: [
    'OrizzonCart Marketplace',
    'orizzoncart marketplace',
    'OrizzonCart market',
    'marketplace app Nigeria',
    'verified Nigerian sellers',
  ],
  alternates: { canonical: 'https://orizzoncart.com.ng/' },
  openGraph: {
    title: 'OrizzonCart Marketplace {{EMDASH}} Shop Verified Nigerian Stores',
    description:
      'Flash deals daily from verified Nigerian businesses. Secure payments and trackable delivery in one app.',
    url: 'https://orizzoncart.com.ng/',
    siteName: 'OrizzonCart Marketplace',
    type: 'website',
    images: [{ url: '/marketplace-og.jpg', width: 1200, height: 630, alt: 'OrizzonCart Marketplace' }],
  },
};

const themeList: any[] = Object.values(THEMES);

function themeFor(themeId: string | null | undefined) {
  return (THEMES as any)[themeId as any] || themeList[0];
}

const CATEGORIES = [
  'Fashion',
  'Tech',
  'Home',
  'Beauty',
  'Foods',
  'Digital',
  'Health',
  'Kids',
  'Sports',
  'Automotive',
  'Books',
  'Crafts',
  'Pets',
  'Garden',
  'Jewelry',
];

function productUrl(_storeSlug: string | undefined, slug: string) {
  if (!slug) return '#';
  return '/marketplace/p/' + encodeURIComponent(slug);
}

function productImageUrls(images: unknown): string[] {
  if (!Array.isArray(images)) return [];

  const urls = images
    .map((image: any) =>
      typeof image === 'string' ? image : image?.url || image?.src
    )
    .filter(
      (value: unknown): value is string =>
        typeof value === 'string' && /^https?:\\/\\//i.test(value.trim())
    )
    .map((value) => value.trim());

  return [...new Set(urls)];
}

function categoryChipHref(cat: string) {
  return '/marketplace/categories?cat=' + encodeURIComponent(cat);
}

export default async function MarketplacePage() {
  const countryCode = await getMarketplaceCountryCode();
  const admin = createAdminClient();

  const cookieStore = await cookies();
  const sessionSeed = cookieStore.get('mkt_seed')?.value || 'guest';
  const dayKey = new Date().toISOString().slice(0, 10);

  const merchantQuery = admin
    .from('merchants')
    .select('id, store_slug, store_name, logo_url, theme_id, last_dashboard_at, country_code, currency_code, is_active, is_on_marketplace, is_verified, payment_receiving_status, cart_status, checkout_status, maintenance_expires_at')
    .eq('is_on_marketplace', true)
    .eq('is_active', true)
    .eq('merchant_type', 'physical');

  const { data: merchants } = ADSENSE_REVIEW_MODE
    ? await merchantQuery
    : await merchantQuery
        .eq('country_code', countryCode)
        .eq('payment_receiving_status', 'ACTIVE')
        .eq('is_verified', true);

  const affinityIds = parseAffinityCookie(cookieStore.get('mkt_affinity')?.value);

  const rankedMerchants = rankActiveStores(merchants || [], affinityIds, sessionSeed);
  const profileEligible = ADSENSE_REVIEW_MODE
    ? rankedMerchants.filter((m: any) => isStorefrontActivated(m))
    : rankedMerchants;
  const displayMerchants = profileEligible.slice(0, 10);
  const merchantIds = rankedMerchants.map((m: any) => m.id);

  const { data: products } = merchantIds.length
    ? await admin
        .from('products')
        .select(
          'id, name, slug, price, compare_at_price, images, merchant_id, currency_code, created_at, is_flash_deal, flash_deal_price, flash_deal_ends_at'
        )
        .not('currency_code', 'is', null)
        .neq('currency_code', '')
        .in('merchant_id', merchantIds)
        .eq('is_active', true)
        .eq('is_digital', false)
        .order('created_at', { ascending: false })
        .limit(1500)
    : { data: [] as any[] };

  const byId = new Map(rankedMerchants.map((m: any) => [m.id, m]));

  // Newest first (query order is created_at desc).
  const productRows = (products || []).map((p: any) => ({
    ...p,
    merchant: byId.get(p.merchant_id),
  }));

  const now = Date.now();

  function isDeal(p: any) {
    if (!p.is_flash_deal || p.flash_deal_price == null) return false;
    if (Number(p.flash_deal_price) >= Number(p.price)) return false;
    if (p.flash_deal_ends_at) {
      const ends = new Date(p.flash_deal_ends_at).getTime();
      if (ends < now) return false;
    }
    return true;
  }

  const dealIds = new Set(productRows.filter(isDeal).map((p: any) => p.id));
  const regularProducts = productRows.filter((p: any) => !dealIds.has(p.id));

  // Water and oil: activated storefronts on top, still-setting-up stores below.
  const activatedRegular = regularProducts.filter((p: any) => isStorefrontActivated(p.merchant));
  const pendingRegular = regularProducts.filter((p: any) => !isStorefrontActivated(p.merchant));

  // Fresh For You: strictly the newest products from activated stores, never shuffled.
  const fresh = activatedRegular.slice(0, 10);

  function toFeedRow(p: any): FeedProduct {
    const t = themeFor(p.merchant && p.merchant.theme_id);
    return {
      id: String(p.id),
      slug: p.slug,
      name: p.name,
      price: Number(p.price) || 0,
      currency: p.currency_code || 'NGN',
      img: productImageUrls(p.images)[0] || null,
      store: (p.merchant && p.merchant.store_name) || '',
      storeSlug: (p.merchant && p.merchant.store_slug) || '',
      color: t.variables['--color-primary'],
      tier: isStorefrontActivated(p.merchant) ? 0 : 1,
    };
  }

  const feedProducts: FeedProduct[] = activatedRegular.map(toFeedRow).concat(pendingRegular.map(toFeedRow));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: 'OrizzonCart Marketplace',
        url: \`\${MAIN_URL}/\`,
        potentialAction: {
          '@type': 'SearchAction',
          target: 'https://orizzoncart.com.ng/marketplace/categories?q={search_term_string}',
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'ItemList',
        itemListElement: fresh.slice(0, 20).map(function (p: any, i: number) {
          return {
            '@type': 'ListItem',
            position: i + 1,
            item: {
              '@type': 'Product',
              name: p.name,
              image: productImageUrls(p.images),
              offers: {
                '@type': 'Offer',
                price: Number(p.price),
                priceCurrency: p.currency_code || 'NGN',
                url: \`\${MAIN_URL}\${productUrl(p.merchant && p.merchant.store_slug, p.slug)}\`,
                availability: 'https://schema.org/InStock',
              },
            },
          };
        }),
      },
    ],
  };

  return (
    <>
      <VisitorPushOptIn />

      <div className="min-h-screen bg-gray-50 pb-24">
        <header className="sticky top-0 z-50 bg-gradient-to-r from-purple-700 to-blue-700 text-white shadow-md">
          <div className="max-w-3xl mx-auto px-3 py-2 space-y-1.5">
            <div className="flex items-center justify-between">
              <Link href="/" className="font-extrabold text-base tracking-tight">
                Orizzon<span className="text-yellow-300">Cart</span> Marketplace
              </Link>

              <span className="text-[9px] bg-white/15 rounded-full px-2 py-1 font-semibold">
                {ADSENSE_REVIEW_MODE ? 'All stores {{BULLET}} prices as posted' : 'Verified sellers {{BULLET}} ' + countryCode}
              </span>
            </div>

            <form action="/marketplace/categories" method="GET">
              <input
                name="q"
                placeholder="Search products, stores, categories{{ELLIPSIS}}"
                className="w-full rounded-full px-4 py-2 text-sm text-gray-900 bg-white shadow-inner outline-none"
              />
            </form>
          </div>
        </header>

        <main className="max-w-3xl mx-auto px-4 space-y-4 pt-3">
          <h1 className="sr-only">
            OrizzonCart Marketplace {{EMDASH}} Shop Verified Nigerian Stores Online
          </h1>

          <FlashSaleBanner />

          <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4">
            {CATEGORIES.map(function (c) {
              return (
                <Link
                  key={c}
                  href={categoryChipHref(c)}
                  className="shrink-0 px-4 py-2 bg-white border border-gray-200 rounded-full text-xs font-bold text-gray-700 hover:border-purple-400 hover:text-purple-700"
                >
                  {c}
                </Link>
              );
            })}
          </div>

          {displayMerchants.length > 0 && (
            <section>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="font-extrabold text-lg">{{GREEN}} Active Stores</h2>

                <Link
                  href="/marketplace/stores"
                  className="shrink-0 text-xs font-extrabold text-purple-700 hover:text-purple-900"
                >
                  See all {{ARROW}}
                </Link>
              </div>

              <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4">
                {displayMerchants.map(function (m: any) {
                  const t = themeFor(m.theme_id);

                  return (
                    <Link
                      key={m.id}
                      href={'/marketplace/store/' + m.store_slug}
                      className="shrink-0 w-36 bg-white rounded-xl overflow-hidden border border-gray-200 shadow-sm hover:shadow-md"
                    >
                      <div
                        className="h-1.5"
                        style={{ backgroundColor: t.variables['--color-primary'] }}
                      />

                      <div className="p-2">
                        <div className="flex items-center gap-1.5">
                          {m.logo_url ? (
                            <img
                              src={m.logo_url}
                              className="w-7 h-7 rounded-full object-cover"
                              alt=""
                            />
                          ) : (
                            <span
                              className="w-7 h-7 rounded-full text-white text-[10px] font-extrabold flex items-center justify-center"
                              style={{ backgroundColor: t.variables['--color-primary'] }}
                            >
                              {(m.store_name && m.store_name[0]
                                ? m.store_name[0]
                                : 'S'
                              ).toUpperCase()}
                            </span>
                          )}

                          <p className="text-[11px] font-bold truncate">{m.store_name}</p>
                        </div>

                        <p
                          className="mt-1.5 text-[9px] font-bold text-center rounded-full py-1 text-white"
                          style={{ backgroundColor: t.variables['--color-primary'] }}
                        >
                          View Profile {{ARROW}}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          <section>
            <h2 className="font-extrabold text-lg mb-3">{{SPARK}} Fresh For You</h2>

            {fresh.length === 0 ? (
              <div className="bg-white border rounded-2xl p-10 text-center text-gray-500 text-sm">
                No new products from activated stores yet. {{STORE}}
              </div>
            ) : (
              <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4">
                {insertShuffledFeedAds(fresh, 'home-fresh:' + dayKey).map(function (entry: any) {
                  if (entry.type === 'ad') {
                    return (
                      <AdSenseFeedCard
                        key={entry.key}
                        className="shrink-0 w-36 min-h-[190px]"
                      />
                    );
                  }

                  const p: any = entry.product;
                  const t = themeFor(p.merchant && p.merchant.theme_id);
                  const img = p.images && p.images[0] ? p.images[0].url : null;
                  const storeSlug = p.merchant && p.merchant.store_slug;

                  return (
                    <a
                      key={p.id}
                      href={productUrl(storeSlug, p.slug)}
                      className="shrink-0 w-36 bg-white rounded-xl overflow-hidden border border-gray-200 shadow-sm hover:shadow-md"
                    >
                      <div className="relative aspect-square bg-gray-100">
                        {img ? (
                          <SafeImage src={img} alt={p.name} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-gray-300 text-3xl">
                            {{BOX}}
                          </div>
                        )}
                      </div>

                      <div className="p-2 space-y-1">
                        <p className="text-xs font-medium line-clamp-2">{p.name}</p>

                        <p
                          className="text-sm font-extrabold"
                          style={{ color: t.variables['--color-primary'] }}
                        >
                          {getCurrencySymbol(p.currency_code || 'NGN')}
                          {Number(p.price).toLocaleString()}
                        </p>

                        <ProductCardAddButton productId={p.id} storeSlug={storeSlug || ''} productSlug={p.slug} />

                        <p className="text-[10px] text-gray-400 truncate">
                          {{STORE}} {p.merchant && p.merchant.store_name}
                        </p>
                      </div>
                    </a>
                  );
                })}
              </div>
            )}
          </section>

          <div className="grid grid-cols-3 gap-2 text-center text-[10px] font-bold text-gray-600">
            <div className="bg-white border rounded-xl p-3">{{CHECK}} Verified sellers</div>
            <div className="bg-white border rounded-xl p-3">{{LOCK}} Secure payments</div>
            <div className="bg-white border rounded-xl p-3">{{PIN}} Trackable delivery</div>
          </div>

          {feedProducts.length > 0 && (
            <section>
              <h2 className="font-extrabold text-lg mb-3">{{COMPASS}} Discover</h2>
              <MarketplaceInfiniteFeed products={feedProducts} seedKey={dayKey} />
            </section>
          )}
        </main>

        <MarketplaceBottomNav active="home" />
      </div>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
    </>
  );
}
`;

/* ---------- Infinite feed rewrite: tiers never mix ---------- */
const feedContent = `'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { SafeImage } from '@/components/ui/SafeImage';
import { ProductCardAddButton } from '@/components/marketplace/ProductCardAddButton';
import AdSenseFeedCard from '@/components/ads/AdSenseFeedCard';
import { insertShuffledFeedAds } from '@/lib/adsense-feed';
import { formatCurrency } from '@/lib/format-currency';

export type FeedProduct = {
  id: string;
  slug: string;
  name: string;
  price: number;
  currency: string;
  img: string | null;
  store: string;
  storeSlug: string;
  color: string;
  tier: number;
};

const PAGE_SIZE = 64;
const VIEWED_KEY = 'orz_viewed_products';
const VIEWED_CAP = 800;

function readViewed(): Set<string> {
  try {
    const raw = localStorage.getItem(VIEWED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function recordViewed(id: string) {
  try {
    const raw = localStorage.getItem(VIEWED_KEY);
    const arr: string[] = raw ? JSON.parse(raw) : [];
    const next = arr.filter((x) => x !== id);
    next.push(id);
    localStorage.setItem(VIEWED_KEY, JSON.stringify(next.slice(-VIEWED_CAP)));
  } catch {}
}

function shuffled<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

export function MarketplaceInfiniteFeed({
  products,
  seedKey,
}: {
  products: FeedProduct[];
  seedKey: string;
}) {
  const [ordered, setOrdered] = useState<FeedProduct[]>(products);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const idBySlug = useMemo(() => {
    const m = new Map<string, string>();
    products.forEach((p) => m.set(p.slug, p.id));
    return m;
  }, [products]);

  // Water and oil: tier 0 (activated stores) always above tier 1 (still setting up).
  // Within each tier: unviewed products first, fresh random order on every load.
  useEffect(() => {
    const viewed = readViewed();
    const order = (arr: FeedProduct[]) => {
      const unviewed = arr.filter((p) => !viewed.has(p.id));
      const seen = arr.filter((p) => viewed.has(p.id));
      return shuffled(unviewed).concat(shuffled(seen));
    };
    const top = products.filter((p) => p.tier === 0);
    const bottom = products.filter((p) => p.tier !== 0);
    setOrdered(order(top).concat(order(bottom)));
    setVisible(PAGE_SIZE);
  }, [products]);

  // Record every product open on this page (feed + Fresh For You) as viewed.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      const a = target && target.closest
        ? (target.closest('a[href^="/marketplace/p/"]') as HTMLAnchorElement | null)
        : null;
      if (!a) return;
      const href = a.getAttribute('href') || '';
      let slug = '';
      try {
        slug = decodeURIComponent(href.split('/marketplace/p/')[1] || '');
      } catch {
        return;
      }
      const id = idBySlug.get(slug);
      if (id) recordViewed(id);
    }
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [idBySlug]);

  const entries = useMemo(() => {
    const top = ordered.filter((p) => p.tier === 0);
    const bottom = ordered.filter((p) => p.tier !== 0);
    const topEntries: any[] = insertShuffledFeedAds(top, 'home-feed:' + seedKey);
    if (!bottom.length) return topEntries;
    const bottomEntries: any[] = insertShuffledFeedAds(bottom, 'home-feed-pending:' + seedKey).map(
      (e: any) => ({ ...e, key: 'b-' + e.key })
    );
    const divider = top.length ? [{ type: 'divider', key: 'tier-divider' }] : [];
    return topEntries.concat(divider, bottomEntries);
  }, [ordered, seedKey]);

  // Auto-load the next batch when the visitor nears the end of the grid.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (obs) => {
        if (obs.some((o) => o.isIntersecting)) {
          setVisible((v) => Math.min(v + PAGE_SIZE, entries.length));
        }
      },
      { rootMargin: '1600px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [entries.length, visible]);

  const shown = entries.slice(0, visible);
  const done = visible >= entries.length;

  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {shown.map((entry: any) => {
          if (entry.type === 'divider') {
            return (
              <div
                key={entry.key}
                className="col-span-full mt-2 rounded-xl border border-dashed border-gray-300 bg-gray-100 px-3 py-2 text-center text-[11px] font-bold text-gray-500"
              >
                More from stores still setting up - order via WhatsApp
              </div>
            );
          }
          if (entry.type === 'ad') {
            return <AdSenseFeedCard key={entry.key} className="min-h-[220px]" />;
          }
          const p: FeedProduct = entry.product;
          return (
            <a
              key={'f-' + p.id}
              href={'/marketplace/p/' + encodeURIComponent(p.slug)}
              className="bg-white rounded-2xl overflow-hidden border border-gray-200 shadow-sm hover:shadow-md"
            >
              <div className="relative aspect-square bg-gray-100">
                {p.img ? (
                  <SafeImage src={p.img} alt={p.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-300 text-3xl">
                    {{BOX}}
                  </div>
                )}
              </div>
              <div className="p-2 space-y-1">
                <p className="text-xs font-medium line-clamp-2">{p.name}</p>
                <p className="text-sm font-extrabold" style={{ color: p.color }}>
                  {formatCurrency(p.price, p.currency)}
                </p>
                <ProductCardAddButton productId={p.id} storeSlug={p.storeSlug} productSlug={p.slug} />
                <p className="text-[10px] text-gray-400 truncate">
                  {{STORE}} {p.store}
                </p>
              </div>
            </a>
          );
        })}
      </div>

      {!done && (
        <div
          ref={sentinelRef}
          className="h-14 flex items-center justify-center text-xs font-semibold text-gray-400"
        >
          Loading more products...
        </div>
      )}

      {done && entries.length > PAGE_SIZE && (
        <p className="py-6 text-center text-xs text-gray-400">
          You have seen everything for now. New products are added daily - check back soon.
        </p>
      )}
    </div>
  );
}
`;

/* ---------- Validate everything before writing anything ---------- */
if (failures.length) {
  console.error("FAILED - NOTHING WAS WRITTEN. Fix or report these:");
  failures.forEach((f) => console.error("  " + f));
  process.exit(1);
}

let written = 0;
for (const rel of Object.keys(files)) {
  if (files[rel] !== original[rel]) {
    fs.writeFileSync(path.join(ROOT, rel), crlf[rel] ? files[rel].replace(/\n/g, "\r\n") : files[rel], "utf8");
    written++;
  }
}

const rewrites = {};
rewrites[PAGE] = lf(fin(pageContent));
rewrites[FEED] = lf(fin(feedContent));
for (const rel of Object.keys(rewrites)) {
  const p = path.join(ROOT, rel);
  let cur = null;
  if (fs.existsSync(p)) {
    cur = fs.readFileSync(p, "utf8");
    if (cur.charCodeAt(0) === 0xFEFF) cur = cur.slice(1);
    cur = lf(cur);
  }
  if (cur !== rewrites[rel]) { write(rel, rewrites[rel]); written++; log.push("WROTE " + rel); }
  else log.push("SKIP (identical) " + rel);
}

log.forEach((l) => console.log(l));
console.log("");
console.log("ALL CHECKS PASSED. Files updated: " + written);
console.log("Next: npx tsc --noEmit   then   npm run dev");