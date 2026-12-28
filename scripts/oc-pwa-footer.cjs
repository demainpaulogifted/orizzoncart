'use strict';
/* OrizzonCart v3: lock installed PWAs to the Marketplace + shared footer everywhere. CRLF-safe, atomic. */
const fs = require('fs');
const path = require('path');
const OPS = [["src/app/marketplace/page.tsx", "    <main className=\"min-h-screen bg-[#f8f5ff] text-slate-900\">\n      {/* Sticky header */}", "    <main className=\"min-h-screen bg-[#f8f5ff] text-slate-900\">\n      {/* Installed PWA / home-screen app must always open the Marketplace, never this landing page */}\n      <script\n        dangerouslySetInnerHTML={{\n          __html: \"(function(){try{var m=function(q){return window.matchMedia&&window.matchMedia(q).matches};if(m('(display-mode: standalone)')||m('(display-mode: minimal-ui)')||m('(display-mode: window-controls-overlay)')||navigator.standalone===true||document.referrer.indexOf('android-app://')===0){window.location.replace('/');}}catch(e){}})();\",\n        }}\n      />\n      {/* Sticky header */}", 1], ["public/sw.js", "const CACHE = 'orizzoncart-marketplace-v6';", "const CACHE = 'orizzoncart-marketplace-v7';", 1], ["public/sw.js", "const isMarketplaceWorker = registrationPath === '/';", "const isMarketplaceWorker = registrationPath === '/';\nconst isLegacyMarketplaceWorker = registrationPath === '/marketplace';", 1], ["public/sw.js", "self.addEventListener('activate', (event) => {\n  event.waitUntil((async () => {\n    const keys = await caches.keys();", "self.addEventListener('activate', (event) => {\n  event.waitUntil((async () => {\n    // Legacy '/marketplace'-scoped worker (pre-swap installs): wipe its caches and\n    // retire it so installed PWAs fall through to the network and the root worker.\n    if (isLegacyMarketplaceWorker) {\n      const legacyKeys = await caches.keys();\n      await Promise.all(\n        legacyKeys\n          .filter((key) => key.startsWith(CACHE_PREFIX))\n          .map((key) => caches.delete(key))\n      );\n      await self.registration.unregister();\n      return;\n    }\n    const keys = await caches.keys();", 1], ["src/middleware.ts", "  requestHeaders.set(\n    'x-app-manifest',\n    isMarketplacePath ? '/manifest-marketplace.json' : '/manifest.json'\n  );", "  requestHeaders.set(\n    'x-app-manifest',\n    isMarketplacePath ? '/manifest-marketplace.json' : '/manifest.json'\n  );\n\n  // Shared site footer on public browsing pages (pages that render their own footer are excluded).\n  const hasOwnFooter =\n    pathname === '/marketplace' ||\n    pathname === '/orizzoncart-journey' ||\n    pathname === '/about' ||\n    pathname === '/platform' ||\n    pathname === '/blog' ||\n    pathname.startsWith('/blog/') ||\n    pathname === '/terms' ||\n    pathname === '/privacy' ||\n    pathname === '/contact';\n  const isPublicBrowse =\n    pathname === '/' ||\n    pathname.startsWith('/marketplace/') ||\n    pathname === '/track-order';\n  requestHeaders.set(\n    'x-site-footer',\n    isMainHost && isPublicBrowse && !hasOwnFooter ? '1' : '0'\n  );", 1], ["src/app/layout.tsx", "import { MarketplaceAppExperience } from '@/components/marketplace/MarketplaceAppExperience';", "import { MarketplaceAppExperience } from '@/components/marketplace/MarketplaceAppExperience';\nimport { MainSiteFooter } from '@/components/marketing/MainSiteFooter';", 1], ["src/app/layout.tsx", "  const appManifest =\n    requestHeaders.get('x-app-manifest') || '/manifest.json';", "  const appManifest =\n    requestHeaders.get('x-app-manifest') || '/manifest.json';\n  const showSiteFooter = requestHeaders.get('x-site-footer') === '1';", 1], ["src/app/layout.tsx", "        {children}\n\n        <Toaster position=\"top-center\" richColors />", "        {children}\n\n        {showSiteFooter && (\n          <div className={isMarketplace ? 'pb-24' : undefined}>\n            <MainSiteFooter />\n          </div>\n        )}\n\n        <Toaster position=\"top-center\" richColors />", 1]];
const norm = (f) => f.split(path.sep).join('/');
const mem = new Map(), disk = new Map();
function get(f) { f = norm(f); if (!mem.has(f)) { const raw = fs.readFileSync(f, 'utf8'); disk.set(f, raw); mem.set(f, raw.replace(/\r\n/g, '\n')); } return mem.get(f); }
function lit(f, o, r, n) {
  const s = get(f); const c = s.split(o).length - 1;
  if (c !== n) throw new Error('PATTERN COUNT ' + f + ': expected ' + n + ', found ' + c + ' for [' + o.slice(0, 90) + ']');
  mem.set(norm(f), s.split(o).join(r));
}
for (const [f, o, r, n] of OPS) lit(f, o, r, n);

/* Verify everything before writing. */
const land = get('src/app/marketplace/page.tsx');
const sw = get('public/sw.js');
const mw = get('src/middleware.ts');
const lay = get('src/app/layout.tsx');
if (!land.includes('display-mode: standalone') || !land.includes("window.location.replace('/')")) throw new Error('PWA bounce missing on landing page');
if (land.indexOf('display-mode') > land.indexOf('Sticky header')) throw new Error('PWA bounce must run before page content');
if (!sw.includes('isLegacyMarketplaceWorker') || !sw.includes('orizzoncart-marketplace-v7') || !sw.includes('self.registration.unregister()')) throw new Error('Legacy worker kill-switch missing');
if (!mw.includes('x-site-footer') || !mw.includes('hasOwnFooter')) throw new Error('Footer flag missing in middleware');
if (!lay.includes("import { MainSiteFooter } from '@/components/marketing/MainSiteFooter';") || !lay.includes('<MainSiteFooter />') || !lay.includes('showSiteFooter')) throw new Error('Footer render missing in layout');
const blk = lay.slice(lay.indexOf('{showSiteFooter && ('), lay.indexOf('<Toaster'));
if ((blk.match(/\(/g) || []).length !== (blk.match(/\)/g) || []).length) throw new Error('Footer JSX unbalanced');

let written = 0;
for (const [f, s] of mem) {
  const raw = disk.get(f);
  if (raw.replace(/\r\n/g, '\n') === s) continue;
  fs.writeFileSync(f, raw.includes('\r\n') ? s.replace(/\n/g, '\r\n') : s);
  written++; console.log('updated ' + f);
}
console.log('');
console.log('DONE: ' + written + ' files updated.');
console.log('1. Installed PWAs opening /marketplace now auto-jump to the Marketplace at /.');
console.log('2. Legacy /marketplace service worker retires itself and clears old caches.');
console.log('3. Landing-page footer now renders on the Marketplace home and all public browsing pages.');
