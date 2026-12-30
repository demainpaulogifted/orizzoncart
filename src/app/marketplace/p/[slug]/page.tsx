import { ADSENSE_REVIEW_MODE } from '@/lib/review-mode';
import { isStorefrontActivated } from '@/lib/storefront-status';
import { getMarketplaceCountryCode } from '@/lib/geo/marketplace-country';
import { notFound } from 'next/navigation';
import { formatCurrency } from '@/lib/format-currency';
import type { Metadata } from 'next';
import Link from 'next/link';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { MarketplaceBottomNav } from '@/components/marketplace/MarketplaceBottomNav';
import { TrackProductView } from '@/components/TrackProductView';
import { MarketplacePurchasePanel } from '@/components/marketplace/MarketplacePurchasePanel';
import { ProductImageGallery } from '@/components/marketplace/ProductImageGallery';
import ProductDescription from '@/components/products/ProductDescription';
import { resolveProductDescription } from '@/lib/products/description';

export const dynamic = 'force-dynamic';

const MAIN_URL = 'https://orizzoncart.com.ng';

type ProductMetadataProps = {
  params: Promise<{ slug: string }>;
};

function getProductImageUrls(images: unknown): string[] {
  if (!Array.isArray(images)) return [];

  const urls = new Set<string>();

  for (const image of images) {
    const candidate =
      typeof image === 'string'
        ? image
        : image && typeof image === 'object'
          ? (image as { url?: unknown; src?: unknown }).url ??
            (image as { url?: unknown; src?: unknown }).src
          : null;

    if (typeof candidate !== 'string' || !candidate.trim()) continue;

    try {
      const parsed = new URL(candidate.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        urls.add(parsed.toString());
      }
    } catch {
      // Ignore invalid product image URLs.
    }
  }

  return [...urls];
}

export async function generateMetadata({
  params,
}: ProductMetadataProps): Promise<Metadata> {
  const { slug } = await params;
  const admin = createAdminClient();

  const { data: product } = await admin
    .from('products')
    .select('name, slug, description, description_html, images, merchant_id, is_active, is_digital')
    .eq('slug', slug)
    .eq('is_active', true)
    .eq('is_digital', false)
    .maybeSingle();

  if (!product) {
    return {
      title: 'Product not found | OrizzonCart Marketplace',
      robots: { index: false, follow: false },
    };
  }

  const { data: merchant } = await admin
    .from('merchants')
    .select('store_name, is_active, is_verified, is_on_marketplace, payment_receiving_status, merchant_type')
    .eq('id', product.merchant_id)
    .maybeSingle();

  const indexable = ADSENSE_REVIEW_MODE
    ? Boolean(merchant && merchant.is_active && merchant.is_on_marketplace && merchant.merchant_type === 'physical')
    : Boolean(merchant && merchant.is_active && merchant.merchant_type === 'physical' && merchant.is_verified && merchant.is_on_marketplace && merchant.payment_receiving_status === 'ACTIVE');

  const pageUrl =
    `${MAIN_URL}/marketplace/p/${encodeURIComponent(product.slug || slug)}`;

  const resolved = resolveProductDescription(product);
  const description = String(
    resolved.text || `Shop ${product.name} on OrizzonCart Marketplace.`
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);

  const imageUrls = getProductImageUrls(product.images);

  return {
    title: `${product.name} from ${merchant?.store_name || 'a verified store'} | OrizzonCart`,
    description,
    alternates: { canonical: pageUrl },
    robots: { index: indexable, follow: true },
    openGraph: {
      title: `${product.name} from ${merchant?.store_name || 'a verified store'} | OrizzonCart`,
      description,
      url: pageUrl,
      siteName: 'OrizzonCart Marketplace',
      type: 'website',
      ...(imageUrls.length
        ? {
            images: imageUrls.slice(0, 4).map((url) => ({
              url,
              alt: product.name,
            })),
          }
        : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title: `${product.name} from ${merchant?.store_name || 'a verified store'} | OrizzonCart`,
      description,
      images: imageUrls.length ? imageUrls.slice(0, 4) : undefined,
    },
  };
}

export default async function MarketplaceProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const countryCode = await getMarketplaceCountryCode();
  const admin = createAdminClient();

  const { data: product } = await admin
    .from('products')
    .select('id, name, slug, price, currency_code, compare_at_price, description, description_html, images, merchant_id, is_active, variants, stock')
    .eq('slug', slug)
    .eq('is_active', true)
    .eq('is_digital', false)
    .maybeSingle();

  if (!product) notFound();

  const desc = resolveProductDescription(product);

  const { data: merchant } = await admin
    .from('merchants')
    .select('id, store_name, store_slug, logo_url, is_active, is_verified, is_on_marketplace, payment_receiving_status, merchant_type, whatsapp_number, cart_status, checkout_status, maintenance_expires_at')
    .eq('id', product.merchant_id)
    .maybeSingle();

  const storefrontActive = isStorefrontActivated(merchant);

  const productVisible = ADSENSE_REVIEW_MODE
    ? Boolean(merchant && merchant.is_active && merchant.is_on_marketplace && merchant.merchant_type === 'physical' && merchant.store_slug)
    : Boolean(merchant && merchant.is_active && merchant.merchant_type === 'physical' && merchant.is_verified && merchant.is_on_marketplace && merchant.payment_receiving_status === 'ACTIVE' && merchant.store_slug);

  if (!productVisible || !merchant) notFound();

  const moreQuery = admin
    .from('products')
    .select('id, name, slug, price, currency_code, images, merchants!inner(store_name, store_slug, is_on_marketplace, country_code, is_active, is_verified, payment_receiving_status, cart_status, checkout_status, maintenance_expires_at)')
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
        .eq('merchants.country_code', countryCode);

  // Water and oil: activated storefronts first, still-setting-up stores last.
  const moreOrdered = (more || []).slice().sort((a: any, b: any) => {
    const ta = isStorefrontActivated(a.merchants) ? 0 : 1;
    const tb = isStorefrontActivated(b.merchants) ? 0 : 1;
    return ta - tb;
  });

  const pageUrl = `${MAIN_URL}/marketplace/p/${encodeURIComponent(product.slug || slug)}`;
  const schemaImages = getProductImageUrls(product.images);
  const schemaPrice = Number(product.price);
  const offer = Number.isFinite(schemaPrice) && product.currency_code
    ? {
        '@type': 'Offer',
        url: pageUrl,
        price: schemaPrice,
        priceCurrency: product.currency_code,
        seller: {
          '@type': 'Organization',
          name: merchant.store_name,
          url: `${MAIN_URL}/marketplace/store/${encodeURIComponent(merchant.store_slug)}`,
        },
      }
    : undefined;
  const productSchema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    ...(desc.text ? { description: desc.text.slice(0, 5000) } : {}),
    ...(schemaImages.length ? { image: schemaImages } : {}),
    url: pageUrl,
    ...(offer ? { offers: offer } : {}),
  };
  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Marketplace', item: MAIN_URL },
      { '@type': 'ListItem', position: 2, name: merchant.store_name, item: `${MAIN_URL}/marketplace/store/${encodeURIComponent(merchant.store_slug)}` },
      { '@type': 'ListItem', position: 3, name: product.name, item: pageUrl },
    ],
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify([productSchema, breadcrumbSchema]).replace(/</g, '\\u003c') }} />
      <TrackProductView productId={product.id} source="marketplace" />

      <header className="sticky top-0 z-40 bg-gradient-to-r from-purple-700 to-blue-700 text-white shadow-md">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between">
          <Link href="/" className="font-extrabold text-lg tracking-tight">
            Orizzon<span className="text-yellow-300">Cart</span> Marketplace
          </Link>
          <Link href="/marketplace/categories" className="text-xs font-semibold bg-white/15 rounded-full px-3 py-1">
            Shop
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-4 space-y-5">
        <div className="bg-white rounded-2xl overflow-hidden border border-gray-200 shadow-sm">
          <ProductImageGallery images={product.images} alt={product.name} />

          <div className="p-4 space-y-3">
            <h1 className="text-xl font-extrabold text-gray-900">{product.name}</h1>
            <p className="text-2xl font-extrabold text-purple-700">
              {Array.isArray((product as any).variants) && (product as any).variants.length > 0 ? 'From ' : ''}{formatCurrency(product.price, (product as any).currency_code)}
              {product.compare_at_price && Number(product.compare_at_price) > Number(product.price) ? (
                <span className="ml-2 text-sm text-gray-400 line-through font-medium">
                  {formatCurrency(product.compare_at_price, (product as any).currency_code)}
                </span>
              ) : null}
            </p>

            {merchant ? (
              !ADSENSE_REVIEW_MODE || storefrontActive ? (
                <Link
                  href={'/marketplace/store/' + merchant.store_slug}
                  className="inline-flex items-center gap-2 text-sm text-gray-600"
                >
                  🏪 {merchant.store_name} • View profile
                </Link>
              ) : (
                <span className="inline-flex items-center gap-2 text-sm text-gray-600">
                  🏪 {merchant.store_name}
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
            />

            {(product.description || (product as any).description_html) ? (
              <div className="pt-1">
                <ProductDescription html={desc.html} text={desc.text} productName={product.name} />
              </div>
            ) : null}
          </div>
        </div>

        <section>
          <h2 className="font-extrabold text-lg mb-3">More to explore</h2>
          <div className="grid grid-cols-2 gap-3">
            {moreOrdered.map((p: any) => {
              const pimg = p.images && p.images[0] ? (p.images[0].url || p.images[0]) : null;
              const storeName = p.merchants?.store_name || 'Store';
              return (
                <Link
                  key={p.id}
                  href={'/marketplace/p/' + encodeURIComponent(p.slug)}
                  className="bg-white rounded-2xl overflow-hidden border border-gray-200 shadow-sm"
                >
                  <div className="aspect-square bg-gray-100">
                    {pimg ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={String(pimg)} alt={p.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-3xl text-gray-300">📦</div>
                    )}
                  </div>
                  <div className="p-2 space-y-1">
                    <p className="text-xs font-medium line-clamp-2">{p.name}</p>
                    <p className="text-sm font-extrabold text-purple-700">{formatCurrency(p.price, p.currency_code)}</p>
                    <p className="text-[10px] text-gray-400 truncate">🏪 {storeName}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </main>

      <MarketplaceBottomNav active="shop" />
    </div>
  );
}
