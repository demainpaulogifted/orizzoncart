import type { MetadataRoute } from 'next';

export async function GET() {
  const MAIN_URL = 'https://orizzoncart.com.ng';

  const staticPages: MetadataRoute.Sitemap = [
    { url: MAIN_URL, changeFrequency: 'daily', priority: 1 },
    { url: `${MAIN_URL}/marketplace`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${MAIN_URL}/marketplace/categories`, changeFrequency: 'daily', priority: 0.8 },
    { url: `${MAIN_URL}/marketplace/stores`, changeFrequency: 'daily', priority: 0.8 },
    { url: `${MAIN_URL}/marketplace/flash-deals`, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${MAIN_URL}/marketplace/return-policy`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${MAIN_URL}/about`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${MAIN_URL}/contact`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${MAIN_URL}/terms`, changeFrequency: 'yearly', priority: 0.5 },
    { url: `${MAIN_URL}/privacy`, changeFrequency: 'yearly', priority: 0.5 },
    { url: `${MAIN_URL}/track-order`, changeFrequency: 'weekly', priority: 0.6 },
    { url: `${MAIN_URL}/login`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${MAIN_URL}/signup`, changeFrequency: 'monthly', priority: 0.6 },
  ];

  return new Response(
    generateSitemapXML(staticPages),
    {
      headers: {
        'Content-Type': 'application/xml',
        'Cache-Control': 'public, max-age=3600, s-maxage=3600',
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
