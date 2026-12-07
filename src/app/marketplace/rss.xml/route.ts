import {
  MAIN_URL,
  escapeXml,
  getMarketplaceProducts,
  getMarketplaceProductUrl,
  getProductAvailability,
  getProductImage,
} from '@/lib/seo-feeds';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    const products = await getMarketplaceProducts();

    const items = products.map((product) => {
      const url = getMarketplaceProductUrl(product);
      const image = getProductImage(product.images);
      const description = String(product.description || product.name)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 4000);
      const price = Number(product.price);
      const priceText = Number.isFinite(price)
        ? `Price: NGN ${price.toFixed(2)}. `
        : '';
      const imageTag = image
        ? `<media:content url="${escapeXml(image)}" medium="image" />`
        : '';
      const pubDate =
        product.updated_at && !Number.isNaN(Date.parse(product.updated_at))
          ? `<pubDate>${new Date(product.updated_at).toUTCString()}</pubDate>`
          : '';

      return `<item>
<title>${escapeXml(product.name)}</title>
<link>${escapeXml(url)}</link>
<guid isPermaLink="true">${escapeXml(url)}</guid>
<description>${escapeXml(priceText + description)}</description>
${imageTag}
<category>${escapeXml(product.category || 'Products')}</category>
<availability>${escapeXml(getProductAvailability(product))}</availability>
${pubDate}
</item>`;
    }).join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
<channel>
<title>OrizzonCart Marketplace Products</title>
<link>${MAIN_URL}/marketplace</link>
<description>Products from eligible, verified OrizzonCart Marketplace stores.</description>
<language>en-ng</language>
<lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items}
</channel>
</rss>`;

    return new Response(xml, {
      headers: {
        'Content-Type': 'application/rss+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
      },
    });
  } catch (error) {
    console.error('Marketplace RSS feed generation failed:', error);
    return new Response('Marketplace RSS feed temporarily unavailable.', {
      status: 500,
    });
  }
}
