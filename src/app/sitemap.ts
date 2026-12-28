import type { MetadataRoute } from 'next';
import { createClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const MAIN_URL = 'https://orizzoncart.com.ng';
const PAGE_SIZE = 1000;
const MERCHANT_BATCH_SIZE = 100;

type MerchantRow = {
  id: string;
  store_slug: string | null;
  updated_at?: string | null;
};

type ProductRow = {
  id: string;
  slug: string | null;
  updated_at?: string | null;
  images?: unknown;
};

function getProductImageUrls(images: unknown): string[] {
  if (!Array.isArray(images)) return [];

  const urls = new Set<string>();

  for (const image of images) {
    const candidate =
      typeof image === 'string'
        ? image
        : image && typeof image === 'object'
          ? (
              image as {
                url?: unknown;
                src?: unknown;
              }
            ).url ??
            (
              image as {
                url?: unknown;
                src?: unknown;
              }
            ).src
          : null;

    if (typeof candidate !== 'string' || !candidate.trim()) continue;

    try {
      const parsed = new URL(candidate.trim());

      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        urls.add(parsed.toString());
      }
    } catch {
      // Skip invalid, relative, data and blob URLs.
    }
  }

  return [...urls].slice(0, 1000);
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticPages: MetadataRoute.Sitemap = [
    { url: MAIN_URL, changeFrequency: 'daily', priority: 1 },
    { url: `${MAIN_URL}/marketplace`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${MAIN_URL}/marketplace/categories`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${MAIN_URL}/marketplace/stores`, changeFrequency: 'daily', priority: 0.8 },
    { url: `${MAIN_URL}/marketplace/flash-deals`, changeFrequency: 'hourly', priority: 0.8 },
    { url: `${MAIN_URL}/marketplace/return-policy`, changeFrequency: 'monthly', priority: 0.6 },

    { url: `${MAIN_URL}/about`, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${MAIN_URL}/contact`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${MAIN_URL}/terms`, changeFrequency: 'yearly', priority: 0.5 },
    { url: `${MAIN_URL}/privacy`, changeFrequency: 'yearly', priority: 0.5 },
    { url: `${MAIN_URL}/orizzoncart-journey`, changeFrequency: 'weekly', priority: 0.5 },
    { url: `${MAIN_URL}/platform`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${MAIN_URL}/blog`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${MAIN_URL}/blog/start-online-store-nigeria`, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${MAIN_URL}/blog/where-to-sell-products-online-nigeria`, changeFrequency: 'monthly', priority: 0.9 },
    { url: `${MAIN_URL}/blog/how-to-find-customers-online-nigeria`, changeFrequency: 'monthly', priority: 0.9 },
    { url: `${MAIN_URL}/blog/whatsapp-automated-store-nigeria`, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${MAIN_URL}/blog/nigerian-online-payments-reconciliation`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${MAIN_URL}/blog/product-photography-descriptions-nigeria`, changeFrequency: 'monthly', priority: 0.7 },
  ];

  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    console.error('Marketplace sitemap: Supabase server credentials are missing.');
    return staticPages;
  }

  const supabase = createClient();
  const merchants: MerchantRow[] = [];

  // Paginate merchants so the Supabase default row limit cannot silently
  // remove eligible stores from the sitemap.
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('merchants')
      .select('id, store_slug, updated_at, merchant_type')
      .eq('payment_receiving_status', 'ACTIVE')
      .eq('is_active', true)
      .eq('is_verified', true)
      .eq('is_on_marketplace', true)
      .eq('merchant_type', 'physical')
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error('Marketplace sitemap merchant query failed:', error.message);
      break;
    }

    const batch = (data || []) as MerchantRow[];
    merchants.push(...batch);

    if (batch.length < PAGE_SIZE) break;
  }

  const merchantPages: MetadataRoute.Sitemap = merchants
    .filter((merchant) => merchant.store_slug)
    .map((merchant) => ({
      url: `${MAIN_URL}/marketplace/store/${encodeURIComponent(merchant.store_slug!)}`,
      ...(merchant.updated_at
        ? { lastModified: new Date(merchant.updated_at) }
        : {}),
      changeFrequency: 'daily' as const,
      priority: 0.8,
    }));

  const merchantIds = merchants.map((merchant) => merchant.id).filter(Boolean);
  const productPages: MetadataRoute.Sitemap = [];

  // Batch merchant IDs and paginate products. This includes every active
  // product belonging to an eligible Marketplace merchant.
  for (
    let merchantOffset = 0;
    merchantOffset < merchantIds.length;
    merchantOffset += MERCHANT_BATCH_SIZE
  ) {
    const merchantBatch = merchantIds.slice(
      merchantOffset,
      merchantOffset + MERCHANT_BATCH_SIZE
    );

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await supabase
        .from('products')
        .select('id, slug, updated_at, images')
        .eq('is_active', true)
        .eq('is_digital', false)
        .in('merchant_id', merchantBatch)
        .order('id', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.error('Marketplace sitemap product query failed:', error.message);
        break;
      }

      const batch = (data || []) as ProductRow[];

      for (const product of batch) {
        if (!product.slug) continue;

        const imageUrls = getProductImageUrls(product.images);

        productPages.push({
          url: `${MAIN_URL}/marketplace/p/${encodeURIComponent(product.slug)}`,
          ...(product.updated_at
            ? { lastModified: new Date(product.updated_at) }
            : {}),
          ...(imageUrls.length ? { images: imageUrls } : {}),
          changeFrequency: 'weekly',
          priority: 0.7,
        });
      }

      if (batch.length < PAGE_SIZE) break;
    }
  }

  const allPages = [
    ...staticPages,
    ...merchantPages,
    ...productPages,
  ];

  const seen = new Set<string>();

  return allPages.filter((entry) => {
    if (seen.has(entry.url)) return false;
    seen.add(entry.url);
    return true;
  });
}
