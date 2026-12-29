import type { MetadataRoute } from 'next';
import { createClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const MAIN_URL = 'https://orizzoncart.com.ng';

  const marketplacePages: MetadataRoute.Sitemap = [
    { url: `${MAIN_URL}/marketplace`, changeFrequency: 'daily', priority: 1 },
    { url: `${MAIN_URL}/marketplace/categories`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${MAIN_URL}/marketplace/stores`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${MAIN_URL}/marketplace/flash-deals`, changeFrequency: 'hourly', priority: 0.9 },
  ];

  // Add category pages
  const categories = ['Fashion', 'Tech', 'Home', 'Beauty', 'Foods', 'Digital', 'Health', 'Kids', 'Sports', 'Automotive', 'Books', 'Crafts', 'Pets', 'Garden', 'Jewelry'];
  
  for (const cat of categories) {
    marketplacePages.push({
      url: `${MAIN_URL}/marketplace/categories?cat=${encodeURIComponent(cat)}`,
      changeFrequency: 'daily',
      priority: 0.8,
    });
  }


  // High-value SEO landing pages (added by SEO boost script)
  marketplacePages.push(
    { url: `${MAIN_URL}/marketplace/online-shopping-nigeria`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${MAIN_URL}/marketplace/verified-sellers-nigeria`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${MAIN_URL}/marketplace/fashion-stores-lagos`, changeFrequency: 'daily', priority: 0.9 },
  );
    return new Response(
    generateSitemapXML(marketplacePages),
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

