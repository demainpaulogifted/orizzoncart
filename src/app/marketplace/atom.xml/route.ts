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
  const updated = new Date().toISOString();

  try {
    const products = await getMarketplaceProducts();

    const entries = products.map((product) => {
      const url = getMarketplaceProductUrl(product);
      const image = getProductImage(product.images);
      const description = String(product.description || product.name)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 4000);
      const productUpdated =
        product.updated_at && !Number.isNaN(Date.parse(product.updated_at))
          ? new Date(product.updated_at).toISOString()
          : updated;
      const price = Number(product.price);
      const priceText = Number.isFinite(price)
        ? `Price: NGN ${price.toFixed(2)}. `
        : '';

      return `<entry>
<title>${escapeXml(product.name)}</title>
<link href="${escapeXml(url)}" rel="alternate" />
<id>${escapeXml(url)}</id>
<updated>${productUpdated}</updated>
<summary>${escapeXml(`${priceText}${description} Availability: ${getProductAvailability(product)}.`)}</summary>
${image ? `<link href="${escapeXml(image)}" rel="enclosure" />` : ''}
</entry>`;
    }).join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>OrizzonCart Marketplace Products</title>
<id>${MAIN_URL}/marketplace/</id>
<link href="${MAIN_URL}/marketplace/atom.xml" rel="self" />
<link href="${MAIN_URL}/marketplace" rel="alternate" />
<updated>${updated}</updated>
${entries}
</feed>`;

    return new Response(xml, {
      headers: {
        'Content-Type': 'application/atom+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
      },
    });
  } catch (error) {
    console.error('Marketplace Atom feed generation failed:', error);
    return new Response('Marketplace Atom feed temporarily unavailable.', {
      status: 500,
    });
  }
}
