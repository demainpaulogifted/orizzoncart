import type { MetadataRoute } from 'next';
import { createClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const MAIN_URL = 'https://orizzoncart.com.ng';
  const PAGE_SIZE = 1000;

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return new Response(
      '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',
      { headers: { 'Content-Type': 'application/xml' } }
    );
  }

  const supabase = createClient();
  const productPages: MetadataRoute.Sitemap = [];

  // Paginate products
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('products')
      .select('id, slug, updated_at, images')
      .eq('is_active', true)
      .eq('is_digital', false)
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error || !data) break;

    for (const product of data) {
      if (!product.slug) continue;

      const imageUrls = getProductImageUrls(product.images);

      productPages.push({
        url: `${MAIN_URL}/marketplace/p/${encodeURIComponent(product.slug)}`,
        ...(product.updated_at ? { lastModified: new Date(product.updated_at) } : {}),
        changeFrequency: 'weekly',
        priority: 0.7,
      });
    }

    if (data.length < PAGE_SIZE) break;
  }

  return new Response(
    generateSitemapXML(productPages),
    {
      headers: {
        'Content-Type': 'application/xml',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800',
      },
    }
  );
}

function getProductImageUrls(images: unknown): string[] {
  if (!Array.isArray(images)) return [];

  const urls = new Set<string>();

  for (const image of images) {
    const candidate =
      typeof image === 'string'
        ? image
        : image && typeof image === 'object'
          ? (image as { url?: unknown }).url ?? (image as { src?: unknown }).src
          : null;

    if (typeof candidate !== 'string' || !candidate.trim()) continue;

    try {
      const parsed = new URL(candidate.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        urls.add(parsed.toString());
      }
    } catch {
      // Skip invalid URLs
    }
  }

  return [...urls].slice(0, 5);
}

function generateSitemapXML(entries: MetadataRoute.Sitemap): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries
  .map((entry) => {
    let xml = `  <url>
    <loc>${entry.url}</loc>`;
    
    if (entry.lastModified) {
      xml += `\n    <lastmod>${entry.lastModified instanceof Date ? entry.lastModified.toISOString() : entry.lastModified}</lastmod>`;
    }
    
    if (entry.changeFrequency) {
      xml += `\n    <changefreq>${entry.changeFrequency}</changefreq>`;
    }
    
    if (entry.priority !== undefined) {
      xml += `\n    <priority>${entry.priority}</priority>`;
    }
    
    xml += '\n  </url>';
    return xml;
  })
  .join('\n')}
</urlset>`;
}
