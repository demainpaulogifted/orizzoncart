import type { Metadata } from 'next';
import Link from 'next/link';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { THEMES } from '@/lib/themes';
import { MarketplaceBottomNav } from '@/components/marketplace/MarketplaceBottomNav';
import { ProductCardAddButton } from '@/components/marketplace/ProductCardAddButton';
import { SafeImage } from '@/components/ui/SafeImage';
import { getMarketplaceCountryCode } from '@/lib/geo/marketplace-country';
import { getCurrencySymbol } from '@/lib/geo/country-currency';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Fashion Stores Lagos — Shop Nigerian Fashion on OrizzonCart',
  description: 'Discover the best fashion stores in Lagos on OrizzonCart Marketplace. Shop clothing, shoes, accessories and more from verified Lagos-based Nigerian fashion sellers. Secure checkout, fast delivery.',
  keywords: ['fashion stores Lagos','Lagos fashion stores','clothing stores Lagos Nigeria','buy clothes online Lagos','Nigerian fashion online','Lagos boutique online','fashion marketplace Nigeria','OrizzonCart fashion'],
  alternates: { canonical: 'https://orizzoncart.com.ng/marketplace/fashion-stores-lagos' },
  robots: { index: true, follow: true },
  openGraph: { title: 'Fashion Stores Lagos — OrizzonCart Marketplace', description: 'Top Lagos fashion stores in one place. Verified sellers, secure payments, fast Lagos delivery.', url: 'https://orizzoncart.com.ng/marketplace/fashion-stores-lagos', siteName: 'OrizzonCart Marketplace', type: 'website' },
};

const themeList: any[] = Object.values(THEMES);
function themeFor(themeId: string | null | undefined) { return (THEMES as any)[themeId as any] || themeList[0]; }
function productImageUrls(images: unknown): string[] {
  if (!Array.isArray(images)) return [];
  return images.map((image: any) => typeof image === 'string' ? image : image?.url || image?.src).filter((v: unknown): v is string => typeof v === 'string' && /^https?:\/\//i.test(v.trim())).map((v: string) => v.trim());
}

const FASHION_CATEGORIES = [
  { name: "Women's Fashion", emoji: '👗', cat: 'Fashion' },
  { name: "Men's Fashion", emoji: '👔', cat: 'Fashion' },
  { name: 'Shoes & Sneakers', emoji: '👟', cat: 'Fashion' },
  { name: 'Bags & Accessories', emoji: '👜', cat: 'Fashion' },
  { name: 'Traditional Wear', emoji: '🧥', cat: 'Fashion' },
  { name: 'Jewelry', emoji: '💍', cat: 'Jewelry' },
];

const jsonLd = { '@context': 'https://schema.org', '@graph': [
  { '@type': 'WebPage', name: 'Fashion Stores Lagos — OrizzonCart Marketplace', description: 'Browse fashion stores in Lagos. Clothing, shoes, accessories from verified Nigerian sellers.', url: 'https://orizzoncart.com.ng/marketplace/fashion-stores-lagos' },
  { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: 'https://orizzoncart.com.ng/' }, { '@type': 'ListItem', position: 2, name: 'Fashion Stores Lagos', item: 'https://orizzoncart.com.ng/marketplace/fashion-stores-lagos' }] },
]};

export default async function FashionStoresLagosPage() {
  const countryCode = await getMarketplaceCountryCode();
  const admin = createAdminClient();
  const { data: merchants } = await admin.from('merchants').select('id, store_name, store_slug, logo_url, theme_id').eq('is_on_marketplace', true).eq('payment_receiving_status', 'ACTIVE').eq('is_verified', true).eq('is_active', true).eq('merchant_type', 'physical').eq('country_code', countryCode);
  const merchantIds = (merchants || []).map((m: any) => m.id);
  const merchantMap = new Map((merchants || []).map((m: any) => [m.id, m]));
  let fashionProducts: any[] = [];
  if (merchantIds.length) {
    const { data } = await admin.from('products').select('id, name, slug, price, currency_code, images, merchant_id, category').in('merchant_id', merchantIds).eq('is_active', true).eq('is_digital', false).not('currency_code', 'is', null).neq('currency_code', '').order('created_at', { ascending: false }).limit(200);
    fashionProducts = (data || []).filter((p: any) => { const hay = `${p.category || ''} ${p.name || ''}`.toLowerCase(); return ['fashion','cloth','wear','dress','shirt','shoe','bag','jewel','accessor','ankara','lace','suit','gown','skirt','trouser','jeans','sneaker','heel','sandals'].some(kw => hay.includes(kw)); }).map((p: any) => ({ ...p, merchant: merchantMap.get(p.merchant_id) })).slice(0, 24);
  }

  return (<>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    <div className="min-h-screen bg-gray-50 pb-24">
      <header className="bg-gradient-to-br from-pink-600 via-rose-600 to-red-600 text-white">
        <div className="max-w-3xl mx-auto px-4 py-10 text-center">
          <nav className="mb-6 text-left"><Link href="/" className="text-sm text-pink-200 hover:text-white">← OrizzonCart Marketplace</Link></nav>
          <span className="inline-block bg-white/15 text-xs font-bold px-4 py-1.5 rounded-full mb-4">👗 Lagos&apos;s Best Fashion — All in One Place</span>
          <h1 className="text-3xl sm:text-4xl font-extrabold leading-tight mb-4">Fashion Stores in Lagos —<br/>Shop Nigerian Style Online</h1>
          <p className="text-pink-100 text-base max-w-xl mx-auto mb-6">Discover clothing, shoes, bags and accessories from verified Lagos-based fashion sellers. Secure payments. Fast Lagos delivery.</p>
          <div className="flex flex-wrap gap-3 justify-center">
            <Link href="/marketplace/categories?cat=Fashion" className="px-6 py-3 bg-white text-pink-700 font-bold rounded-full hover:bg-pink-50 transition shadow-lg">🛍️ Shop Fashion Now</Link>
            <Link href="/marketplace/stores" className="px-6 py-3 bg-yellow-400 text-gray-900 font-bold rounded-full hover:bg-yellow-300 transition shadow-lg">🏪 Browse All Stores</Link>
          </div>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-8 space-y-10">
        <section>
          <h2 className="text-2xl font-extrabold text-gray-900 mb-5 text-center">Shop by Fashion Category</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {FASHION_CATEGORIES.map((c) => (<Link key={c.name} href={`/marketplace/categories?cat=${encodeURIComponent(c.cat)}`} className="bg-white border border-gray-200 rounded-2xl p-4 text-center shadow-sm hover:shadow-md hover:border-pink-300 transition"><span className="text-3xl block mb-2">{c.emoji}</span><p className="font-bold text-gray-900 text-sm">{c.name}</p></Link>))}
          </div>
        </section>
        <section>
          <h2 className="text-2xl font-extrabold text-gray-900 mb-5">🔥 Trending Fashion in Lagos</h2>
          {fashionProducts.length === 0 ? (<div className="bg-white border rounded-2xl p-10 text-center text-gray-500 text-sm">Fashion products are being added. Check back soon!</div>) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {fashionProducts.map((p: any) => {
                const t = themeFor(p.merchant?.theme_id);
                const imgs = productImageUrls(p.images);
                const img = imgs[0] || null;
                return (<div key={p.id} className="bg-white rounded-2xl overflow-hidden border border-gray-200 shadow-sm">
                  <Link href={`/marketplace/p/${encodeURIComponent(p.slug)}`}>
                    <div className="relative aspect-square bg-gray-100">{img ? (<SafeImage src={img} alt={p.name} className="w-full h-full object-cover" />) : (<div className="w-full h-full flex items-center justify-center text-gray-300 text-3xl">👗</div>)}</div>
                    <div className="p-2 space-y-1">
                      <p className="text-xs font-medium line-clamp-2 text-gray-800">{p.name}</p>
                      <p className="text-sm font-extrabold" style={{ color: t.variables['--color-primary'] }}>{getCurrencySymbol(p.currency_code || 'NGN')}{Number(p.price).toLocaleString()}</p>
                      <p className="text-[10px] text-gray-400 truncate">🏪 {p.merchant?.store_name}</p>
                    </div>
                  </Link>
                  <div className="px-2 pb-2"><ProductCardAddButton productId={p.id} storeSlug={p.merchant?.store_slug || ''} productSlug={p.slug} /></div>
                </div>);
              })}
            </div>
          )}
          <div className="text-center mt-4"><Link href="/marketplace/categories?cat=Fashion" className="text-sm font-bold text-pink-700 hover:underline">View all fashion products →</Link></div>
        </section>
        <section className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
          <h2 className="text-xl font-extrabold text-gray-900 mb-4 text-center">Why Lagos Shoppers Choose OrizzonCart for Fashion</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[{ icon: '✅', title: 'Verified Lagos Sellers', text: 'Every fashion store is identity-verified and actively selling — no ghost shops.' },{ icon: '🚚', title: 'Fast Lagos Delivery', text: 'Most Lagos fashion stores offer same-day or next-day delivery within the city.' },{ icon: '💳', title: 'Pay Your Way', text: 'Card, bank transfer, USSD — Paystack and Flutterwave make checkout seamless.' },{ icon: '↩️', title: 'Easy Returns', text: 'Wrong size? Changed your mind? 7-day return window on eligible fashion items.' }].map((item) => (<div key={item.title} className="flex gap-3"><span className="text-xl shrink-0">{item.icon}</span><div><h3 className="font-bold text-gray-900 text-sm">{item.title}</h3><p className="text-xs text-gray-600">{item.text}</p></div></div>))}
          </div>
        </section>
        <section className="bg-gradient-to-r from-pink-600 to-rose-600 rounded-2xl p-8 text-center text-white">
          <h2 className="text-2xl font-extrabold mb-3">Own a Fashion Store in Lagos?</h2>
          <p className="text-pink-100 mb-5">List your products on OrizzonCart Marketplace and reach fashion lovers across Lagos and Nigeria.</p>
          <Link href="/signup" className="inline-block px-8 py-3 bg-white text-pink-700 font-bold rounded-full hover:bg-pink-50 transition shadow-lg">Open Free Fashion Store →</Link>
        </section>
      </main>
      <MarketplaceBottomNav active="home" />
    </div>
  </>);
}
