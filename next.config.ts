import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: '4mb',
    },
    // Avoid pulling unused modules from large barrel-export packages into route bundles.
    optimizePackageImports: ['lucide-react', 'date-fns', 'recharts'],
  },
  images: {
    // Serve original storage URLs directly; bypass Vercel optimization quota (402).
    unoptimized: true,
    remotePatterns: [
      { protocol: 'https', hostname: '**' },
    ],
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    deviceSizes: [360, 480, 640, 768, 1024, 1280],
  },
  // redirects removed: marketplace.orizzoncart.com.ng does not resolve on many mobile networks
};

export default nextConfig;
