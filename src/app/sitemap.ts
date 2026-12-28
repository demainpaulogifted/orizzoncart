import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.SitemapIndex {
  const MAIN_URL = 'https://orizzoncart.com.ng';

  return [
    {
      url: `${MAIN_URL}/sitemap-static.xml`,
      lastModified: new Date(),
    },
    {
      url: `${MAIN_URL}/sitemap-blog.xml`,
      lastModified: new Date(),
    },
    {
      url: `${MAIN_URL}/sitemap-marketplace.xml`,
      lastModified: new Date(),
    },
    {
      url: `${MAIN_URL}/sitemap-products.xml`,
      lastModified: new Date(),
    },
    {
      url: `${MAIN_URL}/sitemap-stores.xml`,
      lastModified: new Date(),
    },
  ];
}
