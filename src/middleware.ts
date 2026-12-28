import { NextRequest, NextResponse } from 'next/server';

const PLATFORM_PATHS = [
  '/dashboard', '/admin', '/api', '/login', '/signup', '/onboarding',
  '/forgot-password', '/reset-password', '/checkout', '/payment',
  '/track-order', '/about', '/contact', '/privacy', '/terms', '/d/',
  '/invite',
  '/icon.png', '/apple-icon.png', '/manifest.webmanifest', '/manifest.json', '/manifest-marketplace.json',
  '/sw.js', '/robots.txt', '/sitemap.xml',
  '/sitemap.txt', '/rss.xml', '/atom.xml',
];

const MARKETPLACE_HOSTS = new Set([
  'marketplace.orizzoncart.com.ng',
  'www.marketplace.orizzoncart.com.ng',
]);

export function middleware(req: NextRequest) {
  const requestHeaders = new Headers(req.headers);
  const host = (req.headers.get('host') || '').toLowerCase();
  const { pathname } = req.nextUrl;

  // Canonical Marketplace address: orizzoncart.com.ng/ (Marketplace home).
  const hostname = host.split(':')[0];

  // Redirect the legacy Marketplace subdomain to the main-domain path.
  if (MARKETPLACE_HOSTS.has(hostname)) {
    const url = req.nextUrl.clone();
    url.protocol = 'https:';
    url.hostname = 'orizzoncart.com.ng';

    if (pathname === '/' || pathname === '' || pathname === '/marketplace') {
      url.pathname = '/';
    } else if (pathname === '/robots.txt' || pathname === '/sitemap.xml') {
      url.pathname = pathname;
    } else if (pathname === '/sitemap.txt') {
      url.pathname = '/sitemap.xml';
    } else if (pathname.startsWith('/merchantprofile/')) {
      const slug = pathname.slice('/merchantprofile/'.length);
      url.pathname = `/marketplace/store/${slug}`;
    } else if (
      pathname === '/marketplace' ||
      pathname.startsWith('/marketplace/')
    ) {
      url.pathname = pathname;
    } else {
      url.pathname = `/marketplace${pathname}`;
    }

    return NextResponse.redirect(url, 308);
  }

  // Keep every www URL on the single canonical non-www main domain.
  if (hostname === 'www.orizzoncart.com.ng') {
    const url = req.nextUrl.clone();
    url.protocol = 'https:';
    url.hostname = 'orizzoncart.com.ng';
    return NextResponse.redirect(url, 308);
  }

  // Retire the old text sitemap URL without leaving a duplicate sitemap.
  if (hostname === 'orizzoncart.com.ng' && pathname === '/sitemap.txt') {
    const url = req.nextUrl.clone();
    url.pathname = '/sitemap.xml';
    return NextResponse.redirect(url, 308);
  }

  const isMarketplaceHost = MARKETPLACE_HOSTS.has(hostname);

  // Invite deep link: /invite/{code} → cookie + signup (except join/dashboard)
  {
    const inviteMatch = pathname.match(/^\/invite\/([a-z0-9]+)$/i);
    if (inviteMatch) {
      const code = inviteMatch[1].toLowerCase();
      if (code !== 'join' && code !== 'dashboard') {
        const url = req.nextUrl.clone();
        url.pathname = '/signup';
        url.searchParams.set('ref', code);
        const res = NextResponse.redirect(url);
        res.cookies.set('invite_ref', code, {
          path: '/',
          maxAge: 60 * 60 * 24 * 30,
          sameSite: 'lax',
        });
        return res;
      }
    }
  }

  const isMainHost =
    hostname === 'orizzoncart.com.ng' ||
    hostname === 'www.orizzoncart.com.ng' ||
    (!hostname.endsWith('.orizzoncart.com.ng') && !isMarketplaceHost);

  // Marketplace home lives at '/'; '/marketplace' is now the seller landing page.
  const isMarketplacePath =
    (isMainHost && pathname === '/') ||
    pathname.startsWith('/marketplace/') ||
    isMarketplaceHost;

  requestHeaders.set(
    'x-app-manifest',
    isMarketplacePath ? '/manifest-marketplace.json' : '/manifest.json'
  );

  // Shared site footer on public browsing pages (pages that render their own footer are excluded).
  const hasOwnFooter =
    pathname === '/marketplace' ||
    pathname === '/orizzoncart-journey' ||
    pathname === '/about' ||
    pathname === '/platform' ||
    pathname === '/blog' ||
    pathname.startsWith('/blog/') ||
    pathname === '/terms' ||
    pathname === '/privacy' ||
    pathname === '/contact';
  const isPublicBrowse =
    pathname === '/' ||
    pathname.startsWith('/marketplace/') ||
    pathname === '/track-order';
  requestHeaders.set(
    'x-site-footer',
    isMainHost && isPublicBrowse && !hasOwnFooter ? '1' : '0'
  );

  if (isMarketplaceHost) {
    const url = req.nextUrl.clone();

    if (pathname === '/' || pathname === '') {
      return NextResponse.next({ request: { headers: requestHeaders } });
    }

    if (pathname.startsWith('/merchantprofile/')) {
      const slug = pathname.replace('/merchantprofile/', '');
      url.pathname = `/marketplace/store/${slug}`;
      return NextResponse.rewrite(url, { request: { headers: requestHeaders } });
    }

    const isPlatformPath = PLATFORM_PATHS.some(
      (p) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`)
    );

    if (!isPlatformPath && pathname !== '/ads.txt' && !pathname.startsWith('/marketplace') && !pathname.startsWith('/api') && !pathname.startsWith('/_next')) {
      url.pathname = `/marketplace${pathname === '/' ? '' : pathname}`;
      return NextResponse.rewrite(url, { request: { headers: requestHeaders } });
    }

    const res = NextResponse.next({ request: { headers: requestHeaders } });
    if (!req.cookies.get('mkt_seed')) {
      res.cookies.set('mkt_seed', Math.random().toString(36).slice(2, 10), {
        maxAge: 60 * 60 * 24 * 7,
        path: '/',
        sameSite: 'lax',
      });
    }
    return res;
  }

  const res = NextResponse.next({ request: { headers: requestHeaders } });

  if (!req.cookies.get('mkt_seed')) {
    res.cookies.set('mkt_seed', Math.random().toString(36).slice(2, 10), {
      maxAge: 60 * 60 * 24 * 7,
      path: '/',
      sameSite: 'lax',
    });
  }

  const isWildcard =
    host.endsWith('.orizzoncart.com.ng') &&
    !host.startsWith('www.') &&
    !MARKETPLACE_HOSTS.has(host);

  if (isWildcard) {
    const sub = host.replace('.orizzoncart.com.ng', '');
    if (sub && sub !== '*' && sub !== 'marketplace') {
      const isPlatformPath = PLATFORM_PATHS.some(
        (p) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`)
      );
      const alreadyStorePath = pathname.startsWith('/store/');

      if (!isPlatformPath && !alreadyStorePath) {
        const url = req.nextUrl.clone();
        url.pathname = '/store/' + sub + (pathname === '/' ? '' : pathname);
        return NextResponse.rewrite(url);
      }
    }
  }

  return res;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
