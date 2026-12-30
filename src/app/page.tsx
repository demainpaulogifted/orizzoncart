import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';
import { isStorefrontActivated } from '@/lib/storefront-status';

import AdSenseFeedCard from '@/components/ads/AdSenseFeedCard';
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

export const dynamic = 'force-dynamic';

const MAIN_URL = 'https://orizzoncart.com.ng';

export const metadata = {
  title: 'OrizzonCart Marketplace — Shop Verified Nigerian Stores Online',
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
    title: 'OrizzonCart Marketplace — Shop Verified Nigerian Stores',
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

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  let s = seed >>> 0;

  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }

  return a;
}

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
        typeof value === 'string' && /^https?:\/\//i.test(value.trim())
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
  const bucket = Math.floor(Date.now() / (6 * 60 * 60 * 1000));
  const seed = hashString(sessionSeed + ':' + String(bucket));

  const merchantQuery = admin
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
        .limit(60)
    : { data: [] as any[] };

  const byId = new Map(rankedMerchants.map((m: any) => [m.id, m]));
  const merchantRank = new Map(rankedMerchants.map((m: any, i: number) => [m.id, i]));

  const productRows = (products || []).map((p: any) => ({
    ...p,
    merchant: byId.get(p.merchant_id),
  }));

  function scoreProduct(p: any) {
    const affinity = affinityIds.indexOf(p.merchant_id) >= 0 ? 0 : 1;
    const mRank = merchantRank.has(p.merchant_id)
      ? (merchantRank.get(p.merchant_id) as number)
      : 999;
    const created = p.created_at ? new Date(p.created_at).getTime() : 0;

    return { affinity: affinity, mRank: mRank, created: created };
  }

  const sortedProducts = productRows.slice().sort(function (a, b) {
    const sa = scoreProduct(a);
    const sb = scoreProduct(b);

    if (sa.affinity !== sb.affinity) return sa.affinity - sb.affinity;
    if (sa.mRank !== sb.mRank) return sa.mRank - sb.mRank;

    return sb.created - sa.created;
  });

  const windowed: any[] = [];

  for (let i = 0; i < sortedProducts.length; i += 6) {
    const chunk = sortedProducts.slice(i, i + 6);
    windowed.push.apply(windowed, seededShuffle(chunk, seed + i));
  }

  const all = windowed;
  const now = Date.now();

  // Only active Flash Deals (discounted price only here)
  const deals = all.filter(function (p: any) {
    if (!p.is_flash_deal || p.flash_deal_price == null) return false;
    if (Number(p.flash_deal_price) >= Number(p.price)) return false;

    if (p.flash_deal_ends_at) {
      const ends = new Date(p.flash_deal_ends_at).getTime();
      if (ends < now) return false;
    }

    return true;
  });

  // Keep active Flash Deals out of normal product sections.
  const regularProducts = all.filter(function (p: any) {
    return !deals.some(function (deal: any) {
      return deal.id === p.id;
    });
  });

  const fresh = regularProducts.slice(0, 10);
  const discover = regularProducts.slice(4, 34);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: 'OrizzonCart Marketplace',
        url: `${MAIN_URL}/`,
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
                url: `${MAIN_URL}${productUrl(p.merchant && p.merchant.store_slug, p.slug)}`,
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
                {ADSENSE_REVIEW_MODE ? 'All stores • prices as posted' : 'Verified sellers • ' + countryCode}
              </span>
            </div>

            <form action="/marketplace/categories" method="GET">
              <input
                name="q"
                placeholder="Search products, stores, categories…"
                className="w-full rounded-full px-4 py-2 text-sm text-gray-900 bg-white shadow-inner outline-none"
              />
            </form>
          </div>
        </header>

        <main className="max-w-3xl mx-auto px-4 space-y-4 pt-3">
          <h1 className="sr-only">
            OrizzonCart Marketplace — Shop Verified Nigerian Stores Online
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
                <h2 className="font-extrabold text-lg">🟢 Active Stores</h2>

                <Link
                  href="/marketplace/stores"
                  className="shrink-0 text-xs font-extrabold text-purple-700 hover:text-purple-900"
                >
                  See all →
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
                          View Profile →
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          <section>
            <h2 className="font-extrabold text-lg mb-3">✨ Fresh For You</h2>

            {fresh.length === 0 ? (
              <div className="bg-white border rounded-2xl p-10 text-center text-gray-500 text-sm">
                No products yet. Merchants are onboarding! 🏪
              </div>
            ) : (
              <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4">
                {insertShuffledFeedAds(
                  fresh,
                  'home-fresh:' + new Date().toISOString().slice(0, 10)
                ).map(function (entry: any) {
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
                            📦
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
                          🏪 {p.merchant && p.merchant.store_name}
                        </p>
                      </div>
                    </a>
                  );
                })}
              </div>
            )}
          </section>

          <div className="grid grid-cols-3 gap-2 text-center text-[10px] font-bold text-gray-600">
            <div className="bg-white border rounded-xl p-3">✅ Verified sellers</div>
            <div className="bg-white border rounded-xl p-3">🔒 Secure payments</div>
            <div className="bg-white border rounded-xl p-3">📍 Trackable delivery</div>
          </div>

          {discover.length > 0 && (
            <section>
              <h2 className="font-extrabold text-lg mb-3">🧭 Discover</h2>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {insertShuffledFeedAds(
                  discover,
                  'home-discover:' + new Date().toISOString().slice(0, 10)
                ).map(function (entry: any) {
                  if (entry.type === 'ad') {
                    return (
                      <AdSenseFeedCard
                        key={entry.key}
                        className="min-h-[220px]"
                      />
                    );
                  }

                  const p: any = entry.product;
                  const t = themeFor(p.merchant && p.merchant.theme_id);
                  const img = p.images && p.images[0] ? p.images[0].url : null;
                  const storeSlug = p.merchant && p.merchant.store_slug;

                  return (
                    <a
                      key={'d-' + p.id}
                      href={productUrl(storeSlug, p.slug)}
                      className="bg-white rounded-2xl overflow-hidden border border-gray-200 shadow-sm hover:shadow-md"
                    >
                      <div className="relative aspect-square bg-gray-100">
                        {img ? (
                          <SafeImage src={img} alt={p.name} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-gray-300 text-3xl">
                            📦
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
                          🏪 {p.merchant && p.merchant.store_name}
                        </p>
                      </div>
                    </a>
                  );
                })}
              </div>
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
