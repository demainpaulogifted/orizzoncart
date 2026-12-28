import type { MetadataRoute } from 'next';

export async function GET() {
  const MAIN_URL = 'https://orizzoncart.com.ng';

  const blogPages: MetadataRoute.Sitemap = [
    { url: `${MAIN_URL}/blog`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${MAIN_URL}/blog/how-to-find-customers-online-nigeria`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${MAIN_URL}/blog/start-online-store-nigeria`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${MAIN_URL}/blog/where-to-sell-products-online-nigeria`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${MAIN_URL}/blog/whatsapp-automated-store-nigeria`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${MAIN_URL}/blog/nigerian-online-payments-reconciliation`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${MAIN_URL}/blog/product-photography-descriptions-nigeria`, changeFrequency: 'weekly', priority: 0.7 },
  ];

  return new Response(
    generateSitemapXML(blogPages),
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
