const MAIN_URL = "https://orizzoncart.com.ng";

export const revalidate = 86400;

export async function GET() {
  const sitemapFiles = [
    "sitemap-static.xml",
    "sitemap-blog.xml",
    "sitemap-marketplace.xml",
    "sitemap-products.xml",
    "sitemap-stores.xml",
  ];

  const sitemapEntries = sitemapFiles
    .map(
      (file) => `
  <sitemap>
    <loc>${MAIN_URL}/${file}</loc>
    <lastmod>${new Date().toISOString()}</lastmod>
  </sitemap>`
    )
    .join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${sitemapEntries}
</sitemapindex>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
}
