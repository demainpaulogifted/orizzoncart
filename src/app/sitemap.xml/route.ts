import sitemap from '../sitemap';

export async function GET() {
  const sitemapIndex = sitemap();
  
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapIndex
  .map((entry) => {
    let sitemapXml = `  <sitemap>
    <loc>${entry.url}</loc>`;
    
    if (entry.lastModified) {
      sitemapXml += `\n    <lastmod>${entry.lastModified instanceof Date ? entry.lastModified.toISOString() : entry.lastModified}</lastmod>`;
    }
    
    sitemapXml += '\n  </sitemap>';
    return sitemapXml;
  })
  .join('\n')}
</sitemapindex>`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
}
