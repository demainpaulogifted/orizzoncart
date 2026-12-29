import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { THEMES } from '@/lib/themes';
import { MarketplaceBottomNav } from '@/components/marketplace/MarketplaceBottomNav';
import { parseAffinityCookie, rankActiveStores } from '@/lib/active-stores-feed';
import { getMarketplaceCountryCode } from '@/lib/geo/marketplace-country';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Verified Sellers Nigeria — Trusted Stores on OrizzonCart Marketplace',
  description: 'Shop only from verified Nigerian sellers on OrizzonCart. Every store is identity-checked, payment-verified and actively managed. Browse trusted fashion, tech, beauty and food stores now.',
  keywords: ['verified sellers Nigeria','trusted online stores Nigeria','verified Nigerian merchants','safe online shopping Nigeria','OrizzonCart verified stores','legit online stores Nigeria'],
  alternates: { canonical: 'https://orizzoncart.com.ng/marketplace/verified-sellers-nigeria' },
  robots: { index: true, follow: true },
  openGraph: { title: 'Verified Sellers Nigeria — OrizzonCart Marketplace', description: 'Only verified, active Nigerian stores. Identity-checked. Payment-verified. Shop with confidence.', url: 'https://orizzoncart.com.ng/marketplace/verified-sellers-nigeria', siteName: 'OrizzonCart Marketplace', type: 'website' },
};

const themeList: any[] = Object.values(THEMES);
function themeFor(themeId: string | null | undefined) { return (THEMES as any)[themeId as any] || themeList[0]; }
function activityLabel(iso: string | null | undefined): string {
  if (!iso) return 'Quiet lately';
  const age = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(age)) return 'Quiet lately';
  const mins = Math.floor(age / 60000);
  if (mins < 5) return 'Active now';
  if (mins < 60) return `Active ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Active ${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `Active ${days}d ago`;
  return 'Quiet lately';
}

const VERIFICATION_STEPS = [
  { icon: '🪪', title: 'Identity Verification', text: 'We confirm the merchant\'s real identity and contact details before they can sell.' },
  { icon: '🏛️', title: 'Business Registration', text: 'CAC-registered businesses are flagged. We verify company registration numbers where provided.' },
  { icon: '💳', title: 'Payment Setup Verified', text: 'Merchants must connect a valid Paystack or Flutterwave account and pass our activation check.' },
  { icon: '📦', title: 'Active Product Listing', text: 'Only stores with live, priced products appear in the Marketplace — no empty shells.' },
  { icon: '📍', title: 'Location Confirmed', text: 'Physical business addresses are recorded and displayed on store profiles.' },
  { icon: '⭐', title: 'Customer Reviews', text: 'Buyers rate stores after delivery. Low-rated sellers are reviewed and may be suspended.' },
];

const jsonLd = { '@context': 'https://schema.org', '@graph': [
  { '@type': 'WebPage', name: 'Verified Sellers Nigeria — OrizzonCart Marketplace', description: 'Browse only verified, identity-checked Nigerian sellers on OrizzonCart Marketplace.', url: 'https://orizzoncart.com.ng/marketplace/verified-sellers-nigeria' },
  { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: 'https://orizzoncart.com.ng/' }, { '@type': 'ListItem', position: 2, name: 'Verified Sellers Nigeria', item: 'https://orizzoncart.com.ng/marketplace/verified-sellers-nigeria' }] },
]};

export default async function VerifiedSellersNigeriaPage() {
  const countryCode = await getMarketplaceCountryCode();
  const admin = createAdminClient();
  const cookieStore = await cookies();
  const sessionSeed = cookieStore.get('mkt_seed')?.value || 'guest';
  const affinityIds = parseAffinityCookie(cookieStore.get('mkt_affinity')?.value);
  const { data: merchants } = await admin.from('merchants').select('id, store_slug, store_name, logo_url, theme_id, last_dashboard_at, cac_number, business_about').eq('is_on_marketplace', true).eq('payment_receiving_status', 'ACTIVE').eq('is_verified', true).eq('is_active', true).eq('merchant_type', 'physical').eq('country_code', countryCode);
  const ranked = rankActiveStores(merchants || [], affinityIds, sessionSeed);

  return (<>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    <div className="min-h-screen bg-gray-50 pb-24">
      <header className="bg-gradient-to-br from-green-700 via-emerald-700 to-teal-700 text-white">
        <div className="max-w-3xl mx-auto px-4 py-10 text-center">
          <nav className="mb-6 text-left"><Link href="/" className="text-sm text-green-200 hover:text-white">← OrizzonCart Marketplace</Link></nav>
          <span className="inline-block bg-white/15 text-xs font-bold px-4 py-1.5 rounded-full mb-4">✅ Identity-Checked · Payment-Verified · Actively Managed</span>
          <h1 className="text-3xl sm:text-4xl font-extrabold leading-tight mb-4">Verified Sellers in Nigeria —<br/>Shop With Complete Confidence</h1>
          <p className="text-green-100 text-base max-w-xl mx-auto mb-6">Every store below has passed OrizzonCart&apos;s verification process. Real businesses, real products, real accountability.</p>
          <div className="flex flex-wrap gap-3 justify-center">
            <Link href="/marketplace/categories" className="px-6 py-3 bg-white text-green-700 font-bold rounded-full hover:bg-green-50 transition shadow-lg">🛍️ Browse Products</Link>
            <Link href="/signup" className="px-6 py-3 bg-yellow-400 text-gray-900 font-bold rounded-full hover:bg-yellow-300 transition shadow-lg">🏪 Become a Verified Seller</Link>
          </div>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-8 space-y-10">
        <section>
          <h2 className="text-2xl font-extrabold text-gray-900 mb-2 text-center">How OrizzonCart Verification Works</h2>
          <p className="text-center text-gray-500 text-sm mb-5">Six checks every seller must pass before appearing in the Marketplace</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {VERIFICATION_STEPS.map((s) => (<div key={s.title} className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm"><span className="text-2xl">{s.icon}</span><h3 className="font-bold text-gray-900 mt-2">{s.title}</h3><p className="text-sm text-gray-600 mt-1">{s.text}</p></div>))}
          </div>
        </section>
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-2xl font-extrabold text-gray-900">🟢 Live Verified Stores</h2>
            <span className="text-sm font-bold text-green-700 bg-green-50 px-3 py-1 rounded-full">{ranked.length} active</span>
          </div>
          {ranked.length === 0 ? (<div className="bg-white border rounded-2xl p-10 text-center text-gray-500 text-sm">Verified stores are onboarding. Check back soon!</div>) : (
            <div className="space-y-3">
              {ranked.slice(0, 20).map((m: any, index: number) => {
                const t = themeFor(m.theme_id);
                const label = activityLabel(m.last_dashboard_at);
                const isHot = label === 'Active now' || label.includes('m ago');
                return (<Link key={m.id} href={`/marketplace/store/${m.store_slug}`} className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm hover:shadow-md transition">
                  <span className="w-7 text-center text-xs font-extrabold text-gray-400">#{index + 1}</span>
                  {m.logo_url ? (<img src={m.logo_url} alt="" className="h-12 w-12 rounded-full object-cover border border-gray-100" />) : (<span className="flex h-12 w-12 items-center justify-center rounded-full text-sm font-extrabold text-white" style={{ backgroundColor: t.variables['--color-primary'] }}>{m.store_name?.[0]?.toUpperCase() || 'S'}</span>)}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-extrabold text-gray-900">{m.store_name}</p>
                      <span className="shrink-0 text-[9px] font-extrabold bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full">✅ Verified</span>
                      {m.cac_number && (<span className="shrink-0 text-[9px] font-bold bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded-full">🏛️ CAC</span>)}
                    </div>
                    <p className={`text-xs font-bold ${isHot ? 'text-green-600' : 'text-gray-400'}`}>{label}</p>
                    {m.business_about && (<p className="text-xs text-gray-500 truncate mt-0.5">{String(m.business_about).slice(0, 80)}</p>)}
                  </div>
                  <span className="shrink-0 rounded-full px-3 py-1.5 text-[10px] font-extrabold text-white" style={{ backgroundColor: t.variables['--color-primary'] }}>View Store →</span>
                </Link>);
              })}
            </div>
          )}
          {ranked.length > 20 && (<div className="text-center mt-4"><Link href="/marketplace/stores" className="text-sm font-bold text-purple-700 hover:underline">View all {ranked.length} verified stores →</Link></div>)}
        </section>
        <section className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
          <h2 className="text-xl font-extrabold text-gray-900 mb-4 text-center">Your Buyer Protection on OrizzonCart</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
            <div><p className="text-3xl mb-2">↩️</p><p className="font-bold text-sm text-gray-900">7-Day Returns</p><p className="text-xs text-gray-500 mt-1">Change-of-mind returns on eligible items</p></div>
            <div><p className="text-3xl mb-2">🔒</p><p className="font-bold text-sm text-gray-900">Secure Payments</p><p className="text-xs text-gray-500 mt-1">Paystack &amp; Flutterwave — licensed processors</p></div>
            <div><p className="text-3xl mb-2">📞</p><p className="font-bold text-sm text-gray-900">Marketplace Support</p><p className="text-xs text-gray-500 mt-1">Report issues — we hold sellers accountable</p></div>
          </div>
        </section>
        <section className="bg-gradient-to-r from-green-700 to-teal-700 rounded-2xl p-8 text-center text-white">
          <h2 className="text-2xl font-extrabold mb-3">Want to Become a Verified Seller?</h2>
          <p className="text-green-100 mb-5">Join OrizzonCart Marketplace and gain the trust badge that helps you sell more.</p>
          <Link href="/signup" className="inline-block px-8 py-3 bg-white text-green-700 font-bold rounded-full hover:bg-green-50 transition shadow-lg">Create Free Store →</Link>
        </section>
      </main>
      <MarketplaceBottomNav active="home" />
    </div>
  </>);
}
