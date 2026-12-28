'use strict';
/* OrizzonCart: Marketplace -> '/' ; seller landing -> '/marketplace'. v2: CRLF-safe. */
const fs = require('fs');
const path = require('path');
const DATA = {"OPS": {"PRE": [["src/components/storefront/MerchantHeader.tsx", "href=\"/marketplace\"", "href=\"https://orizzoncart.com.ng/\"", 1]], "POST": [["src/app/marketplace/page.tsx", "alternates: { canonical: 'https://orizzoncart.com.ng' }", "alternates: { canonical: 'https://orizzoncart.com.ng/marketplace' }", 1], ["src/app/marketplace/page.tsx", "\n    url: 'https://orizzoncart.com.ng',", "\n    url: 'https://orizzoncart.com.ng/marketplace',", 1], ["src/app/marketplace/page.tsx", "\n            url: 'https://orizzoncart.com.ng',", "\n            url: 'https://orizzoncart.com.ng/marketplace',", 1], ["src/app/page.tsx", "url: `${MAIN_URL}/marketplace`,", "url: `${MAIN_URL}/`,", 1], ["src/app/orizzoncart-journey/page.tsx", "canonical: 'https://orizzoncart.com.ng/orizzoncart-journey'", "canonical: 'https://orizzoncart.com.ng/marketplace'", 1], ["src/components/dashboard/DashboardSidebar.tsx", "'/marketplace?install=1'", "'/?install=1'", 1], ["src/components/dashboard/DashboardSidebar.tsx", "\"/marketplace?install=1\"", "\"/?install=1\"", 1], ["src/app/api/marketplace-ai/route.ts", "'Home: /marketplace',", "'Home: /',", 1], ["src/app/dashboard/settings/marketplace/page.tsx", "Your products will appear on orizzoncart.com.ng/marketplace", "Your products will appear on orizzoncart.com.ng", 1], ["src/lib/notify.ts", "href=\"${APP_URL}/marketplace\"", "href=\"${APP_URL}/\"", 1], ["src/lib/notify.ts", "`${APP_URL}/marketplace`,", "`${APP_URL}/`,", 1], ["src/app/marketplace/rss.xml/route.ts", "<link>${MAIN_URL}/marketplace</link>", "<link>${MAIN_URL}/</link>", 1], ["src/app/marketplace/atom.xml/route.ts", "href=\"${MAIN_URL}/marketplace\"", "href=\"${MAIN_URL}/\"", 1], ["src/app/sitemap.ts", "{ url: `${MAIN_URL}/marketplace`, changeFrequency: 'daily', priority: 1 }", "{ url: `${MAIN_URL}/marketplace`, changeFrequency: 'weekly', priority: 0.7 }", 1], ["src/app/sitemap.ts", "{ url: `${MAIN_URL}/orizzoncart-journey`, changeFrequency: 'weekly', priority: 0.9 }", "{ url: `${MAIN_URL}/orizzoncart-journey`, changeFrequency: 'weekly', priority: 0.5 }", 1]], "MW": [["// Canonical Marketplace address: orizzoncart.com.ng/marketplace.", "// Canonical Marketplace address: orizzoncart.com.ng/ (Marketplace home).", 1], ["    if (pathname === '/' || pathname === '') {\n      url.pathname = '/marketplace';\n    } else if (pathname === '/robots.txt' || pathname === '/sitemap.xml') {", "    if (pathname === '/' || pathname === '' || pathname === '/marketplace') {\n      url.pathname = '/';\n    } else if (pathname === '/robots.txt' || pathname === '/sitemap.xml') {", 1], ["  const isMarketplacePath = pathname === '/marketplace' || pathname.startsWith('/marketplace/') || isMarketplaceHost;", "  const isMainHost =\n    hostname === 'orizzoncart.com.ng' ||\n    hostname === 'www.orizzoncart.com.ng' ||\n    (!hostname.endsWith('.orizzoncart.com.ng') && !isMarketplaceHost);\n\n  // Marketplace home lives at '/'; '/marketplace' is now the seller landing page.\n  const isMarketplacePath =\n    (isMainHost && pathname === '/') ||\n    pathname.startsWith('/marketplace/') ||\n    isMarketplaceHost;", 1], ["    if (pathname === '/' || pathname === '') {\n      url.pathname = '/marketplace';\n      return NextResponse.rewrite(url, { request: { headers: requestHeaders } });\n    }", "    if (pathname === '/' || pathname === '') {\n      return NextResponse.next({ request: { headers: requestHeaders } });\n    }", 1]], "SW": [["const CACHE = 'orizzoncart-marketplace-v5';", "const CACHE = 'orizzoncart-marketplace-v6';", 1], ["// Only the /marketplace registration handles Marketplace page requests.", "// Only the root registration handles Marketplace page requests.", 1], ["const isMarketplaceWorker = registrationPath === '/marketplace';", "const isMarketplaceWorker = registrationPath === '/';", 1], ["const SHELL = [\n  '/marketplace',", "const SHELL = [\n  '/',", 1], ["return pathname === '/marketplace' || pathname.startsWith('/marketplace/');", "return pathname === '/' || pathname.startsWith('/marketplace/');", 1], ["await caches.match('/marketplace') ||", "await caches.match('/') ||", 1], ["data: { url: data.url || '/marketplace' },", "data: { url: data.url || '/' },", 1], ["(event.notification.data && event.notification.data.url) || '/marketplace';", "(event.notification.data && event.notification.data.url) || '/';", 1]], "AE": ["      navigator.serviceWorker.register('/sw.js', { scope: '/marketplace' })\n        .catch((error) => console.error('Marketplace service worker:', error));", "      navigator.serviceWorker.register('/sw.js', { scope: '/' })\n        .catch((error) => console.error('Marketplace service worker:', error));\n\n      // Retire the legacy /marketplace-scoped worker from older installs.\n      navigator.serviceWorker.getRegistrations()\n        .then((regs) => {\n          for (const reg of regs) {\n            try {\n              if (new URL(reg.scope).pathname === '/marketplace') {\n                void reg.unregister();\n              }\n            } catch {}\n          }\n        })\n        .catch(() => {});", 1], "IH": ["window.location.replace('https://marketplace.orizzoncart.com.ng/');", "window.location.replace('https://orizzoncart.com.ng/');", 1]}, "SKIP": ["middleware.ts", "sitemap.ts", "MarketplaceAppExperience.tsx"]};
const OPS = DATA.OPS, SKIP = DATA.SKIP;
const norm = (f) => f.split(path.sep).join('/');
const mem = new Map(), disk = new Map();
function get(f) { f = norm(f); if (!mem.has(f)) { const raw = fs.readFileSync(f, 'utf8'); disk.set(f, raw); mem.set(f, raw.replace(/\r\n/g, '\n')); } return mem.get(f); }
function set(f, s) { mem.set(norm(f), s); }
function lit(f, o, r, n) {
  const s = get(f); const c = s.split(o).length - 1;
  if (c !== n) throw new Error('PATTERN COUNT ' + f + ': expected ' + n + ', found ' + c + ' for [' + o.slice(0, 90) + ']');
  set(f, s.split(o).join(r));
}
function swap(a, b) { const A = get(a), B = get(b); set(a, B); set(b, A); }

/* 1) Swap the two pages and their loading skeletons (all imports are @/ aliases, so this is safe). */
swap('src/app/page.tsx', 'src/app/marketplace/page.tsx');
swap('src/app/loading.tsx', 'src/app/marketplace/loading.tsx');

/* 2) Storefront header link must be absolute before the generic pass (subdomains!). */
for (const [f, o, r, n] of OPS.PRE) lit(f, o, r, n);

/* 3) Retarget every exact '/marketplace' home link and absolute marketplace-home URL to '/'. */
const EXACT = /(["'`])\/marketplace\1/g;
const ABS = /https:\/\/orizzoncart\.com\.ng\/marketplace(?![\/\w-])/g;
let links = 0;
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(e.name) && !SKIP.includes(e.name)) {
      const s = get(p);
      const n = (s.match(EXACT) || []).length + (s.match(ABS) || []).length;
      if (n) { links += n; set(p, s.replace(EXACT, '$1/$1').replace(ABS, 'https://orizzoncart.com.ng/')); }
    }
  }
})('src');

/* 4) Metadata, canonicals, sitemap, emails, feeds, AI nav map. */
for (const [f, o, r, n] of OPS.POST) lit(f, o, r, n);

/* 5) Middleware: legacy subdomain -> '/', manifest/PWA detection for the new root. */
for (const [o, r, n] of OPS.MW) lit('src/middleware.ts', o, r, n);

/* 6) Service worker + PWA manifest + install experience. */
for (const [o, r, n] of OPS.SW) lit('public/sw.js', o, r, n);
lit('src/components/marketplace/MarketplaceAppExperience.tsx', OPS.AE[0], OPS.AE[1], 1);
lit('public/index.html', OPS.IH[0], OPS.IH[1], 1);
const man = JSON.parse(get('public/manifest-marketplace.json'));
man.start_url = '/'; man.scope = '/';
set('public/manifest-marketplace.json', JSON.stringify(man, null, 2) + '\n');

/* 7) Verify before writing anything. */
const rootPg = get('src/app/page.tsx'), landPg = get('src/app/marketplace/page.tsx');
if (!rootPg.includes('MarketplacePage') || !rootPg.includes("canonical: 'https://orizzoncart.com.ng/'")) throw new Error('Root marketplace page verification failed');
if (!landPg.includes('OrizzonCartJourneyPage') || !landPg.includes("canonical: 'https://orizzoncart.com.ng/marketplace'")) throw new Error('Landing page verification failed');
if (!get('src/app/loading.tsx').includes('MarketplaceSkeleton')) throw new Error('Loading skeleton swap failed');
const bad = [];
(function walk2(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk2(p);
    else if (/\.(ts|tsx)$/.test(e.name) && e.name !== 'middleware.ts' && e.name !== 'MarketplaceAppExperience.tsx') {
      if (/(["'`])\/marketplace\1/.test(get(p))) bad.push(norm(p));
    }
  }
})('src');
if (bad.length) throw new Error('Leftover /marketplace home links: ' + bad.join(', '));
if (get('public/sw.js').includes("'/marketplace'")) throw new Error('sw.js still points at /marketplace home');

/* 8) Write only real changes, preserving each file's original line endings. */
let written = 0;
for (const [f, s] of mem) {
  const raw = disk.get(f);
  if (raw.replace(/\r\n/g, '\n') === s) continue;
  fs.writeFileSync(f, raw.includes('\r\n') ? s.replace(/\n/g, '\r\n') : s);
  written++; console.log('updated ' + f);
}
console.log('');
console.log('DONE: ' + written + ' files updated, ' + links + ' marketplace links retargeted to /.');
console.log('https://orizzoncart.com.ng/            -> Marketplace (what AdSense reviews)');
console.log('https://orizzoncart.com.ng/marketplace -> seller landing page');
