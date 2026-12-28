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
  const storePages: MetadataRoute.Sitemap = [];

  // Paginate merchants
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('merchants')
      .select('id, store_slug, updated_at')
      .eq('payment_receiving_status', 'ACTIVE')
      .eq('is_active', true)
      .eq('is_verified', true)
      .eq('is_on_marketplace', true)
      .eq('merchant_type', 'physical')
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error || !data) break;

    for (const merchant of data) {
      if (!merchant.store_slug) continue;

      storePages.push({
        url: `${MAIN_URL}/marketplace/store/${encodeURIComponent(merchant.store_slug)}`,
        ...(merchant.updated_at ? { lastModified: new Date(merchant.updated_at) } : {}),
        changeFrequency: 'daily',
        priority: 0.8,
      });
    }

    if (data.length < PAGE_SIZE) break;
  }

  return new Response(
    generateSitemapXML(storePages),
    {
      headers: {
        'Content-Type': 'application/xml',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800',
      },
    }
  );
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
