import { ADS_ON_STOREFRONTS } from '@/lib/review-mode';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import Script from 'next/script';                       // ← added
import './globals.css';
import { Toaster } from 'sonner';
import { ConsentManager } from '@/components/privacy/ConsentManager';
import { MarketplaceAppExperience } from '@/components/marketplace/MarketplaceAppExperience';
import { MainSiteFooter } from '@/components/marketing/MainSiteFooter';
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Analytics } from '@vercel/analytics/next';

const SITE_URL = 'https://orizzoncart.com.ng';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),

  verification: {
    other: {
      'msvalidate.01': 'CBE3CDF646BFFFFE905F6C2101F5C076',
    },
    google: [
      '6s738DDvwCSuDEBbie8C5Uca7Uo99RKTy3cIy6ocuO8',
      '92mO2JeFRDsbhFyushVRZ161Gqm7kU6PLJLtWenv7j0',
    ],
  },

  title: {
    default: 'OrizzonCart — Own Your Sales | Build Your Online Store in Nigeria',
    template: '%s | OrizzonCart',
  },

  description:
    'OrizzonCart empowers businesses worldwide to launch beautiful, high-converting online stores in minutes. From local neighborhood shops to global digital brands, seamlessly accept payments, sell directly via WhatsApp, and manage orders with zero coding. Your store, your rules, your world.',

  keywords: [
    'OrizzonCart',
    'online store builder',
    'e-commerce platform',
    'create online store',
    'sell on WhatsApp',
    'multi-vendor marketplace',
    'no-code website builder',
    'accept payments Nigeria',
    'Paystack integration',
    'Flutterwave integration',
    'sell online Africa',
    'Naira payment gateway',
    'local business growth',
    'digital products store',
    'dropshipping Nigeria',
    'boutique website builder',
    'fashion store online',
    'electronics e-commerce',
    'food delivery website',
    'service booking platform',
    'online course platform',
    'sell ebooks online',
  ],

  applicationName: 'OrizzonCart',

  icons: {
    icon: '/icon-192.png',
    apple: '/icon-192.png',
  },

  openGraph: {
    title: 'OrizzonCart — Build Your Global Online Store in Minutes',
    description:
      'Empowering businesses worldwide to launch beautiful, high-converting online stores. Accept payments, sell via WhatsApp, and manage orders with zero coding.',
    siteName: 'OrizzonCart',
    url: SITE_URL,
    type: 'website',
    locale: 'en_US',
  },

  twitter: {
    card: 'summary_large_image',
    title: 'OrizzonCart — Build Your Global Online Store in Minutes',
    description:
      'Empowering businesses worldwide to launch beautiful, high-converting online stores with zero coding.',
  },

  robots: {
    index: true,
    follow: true,
  },

  other: {
    monetag: '383b1b3cac9bec94eba8e7baaca0cf22',
    'google-adsense-account': 'ca-pub-3957914903160068',
  },
};

export const viewport: Viewport = {
  themeColor: '#8B5CF6',
  width: 'device-width',
  initialScale: 1,
};

const brandSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'OrizzonCart',
      url: SITE_URL,
      logo: `${SITE_URL}/icon-192.png`,
      description:
        'OrizzonCart is a global, multi-tenant e-commerce platform empowering businesses of all sizes to create beautiful online stores, accept secure payments, and manage orders effortlessly.',
      sameAs: [
        'https://www.facebook.com/OrizzonCart',
        'https://www.instagram.com/orizzoncart',
        'https://x.com/orizzoncart',
      ],
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      url: SITE_URL,
      name: 'OrizzonCart',
      publisher: {
        '@id': `${SITE_URL}/#organization`,
      },
      potentialAction: {
        '@type': 'SearchAction',
        target: {
          '@type': 'EntryPoint',
          urlTemplate: `${SITE_URL}/search?q={search_term_string}`,
        },
        'query-input': 'required name=search_term_string',
      },
    },
  ],
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const requestHeaders = await headers();
  const appManifest =
    requestHeaders.get('x-app-manifest') || '/manifest.json';
  const showSiteFooter = requestHeaders.get('x-site-footer') === '1';

  const host = (requestHeaders.get('host') || '')
    .split(':')[0]
    .toLowerCase();

  const isMainSite =
    host === 'orizzoncart.com.ng' || host === 'www.orizzoncart.com.ng';
  const isMarketplace = appManifest === '/manifest-marketplace.json';
  const isMerchantStorefront =
    host.endsWith('.orizzoncart.com.ng') &&
    host !== 'www.orizzoncart.com.ng' &&
    host !== 'marketplace.orizzoncart.com.ng' &&
    !host.startsWith('admin.');

  return (
    <html lang="en">
      <head>
        <link rel="manifest" href={appManifest} />

        {isMarketplace && (
          <Script id="marketplace-install-event-capture" strategy="beforeInteractive">
            {`
              (function () {
                window.addEventListener('beforeinstallprompt', function (event) {
                  event.preventDefault();
                  window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__ = event;
                  window.dispatchEvent(new Event('orizzon-marketplace-install-ready'));
                });
              })();
            `}
          </Script>
        )}

        {(isMainSite || isMarketplace) && (
          <>
            <link
              rel="alternate"
              type="application/rss+xml"
              title={isMarketplace ? "OrizzonCart Marketplace RSS Feed" : "OrizzonCart Blog RSS Feed"}
              href={isMarketplace ? `${SITE_URL}/marketplace/rss.xml` : `${SITE_URL}/rss.xml`}
            />
            <link
              rel="alternate"
              type="application/atom+xml"
              title={isMarketplace ? "OrizzonCart Marketplace Atom Feed" : "OrizzonCart Blog Atom Feed"}
              href={isMarketplace ? `${SITE_URL}/marketplace/atom.xml` : `${SITE_URL}/atom.xml`}
            />
          </>
        )}

        {/* AdSense on the main domain only - merchant storefronts stay ad-free (NEXT_PUBLIC_ADS_ON_STOREFRONTS restores them) */}
        {(!isMerchantStorefront || ADS_ON_STOREFRONTS) && (
          <Script
            id="adsense-script"
            async
            strategy="afterInteractive"
            src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3957914903160068"
            crossOrigin="anonymous"
          />
        )}
      </head>

      <body className="antialiased">
        <ConsentManager
          enableAnalytics={isMainSite || isMarketplace}
          enableAds={isMainSite || isMarketplace || (isMerchantStorefront && ADS_ON_STOREFRONTS)}
          showSettingsButton={!isMarketplace}
        />

        {isMarketplace && <MarketplaceAppExperience />}

        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(brandSchema),
          }}
        />

        {children}

        {showSiteFooter && (
          <div className={isMarketplace ? 'pb-24' : undefined}>
            <MainSiteFooter />
          </div>
        )}

        <Toaster position="top-center" richColors />
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}