import type { MetadataRoute } from 'next';

const MAIN_URL = 'https://orizzoncart.com.ng';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/admin/',
        '/dashboard/',
        '/api/',
        '/onboarding/',
        '/checkout/',
        '/login',
        '/signup',
        '/forgot-password',
        '/reset-password',
        '/payment/',
        '/marketplace/cart',
        '/marketplace/orders',
        '/marketplace/profile',
        '/marketplace/login',
        '/marketplace/signup',
        '/marketplace/checkout',
        '/marketplace/payment',
        '/*?add=',
        '/*?cart=',
      ],
    },
    sitemap: `${MAIN_URL}/sitemap.xml`,
  };
}
