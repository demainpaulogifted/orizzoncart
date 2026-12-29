import type { Metadata } from 'next';
import Link from 'next/link';
import { MarketplaceBottomNav } from '@/components/marketplace/MarketplaceBottomNav';

export const metadata: Metadata = {
  title: 'Online Shopping Nigeria — Shop Verified Stores on OrizzonCart',
  description: 'Shop online in Nigeria with confidence. Browse thousands of products from verified Nigerian sellers on OrizzonCart Marketplace. Fashion, tech, beauty, food — secure payments, trackable delivery.',
  keywords: ['online shopping Nigeria','shop online Nigeria','Nigerian online store','buy online Nigeria','verified sellers Nigeria','OrizzonCart Marketplace','e-commerce Nigeria','online marketplace Nigeria'],
  alternates: { canonical: 'https://orizzoncart.com.ng/marketplace/online-shopping-nigeria' },
  robots: { index: true, follow: true },
  openGraph: { title: 'Online Shopping Nigeria — OrizzonCart Marketplace', description: 'Browse verified Nigerian stores. Secure payments. Trackable delivery. Shop now.', url: 'https://orizzoncart.com.ng/marketplace/online-shopping-nigeria', siteName: 'OrizzonCart Marketplace', type: 'website' },
};

const BENEFITS = [
  { icon: '✅', title: 'Verified Sellers Only', text: 'Every store is identity-checked and payment-verified before listing.' },
  { icon: '🔒', title: 'Secure Payments', text: 'Pay safely via Paystack or Flutterwave — card, bank transfer, USSD.' },
  { icon: '📍', title: 'Trackable Delivery', text: 'Get a tracking number for every order. Know exactly where your package is.' },
  { icon: '⚡', title: 'Flash Deals Daily', text: 'Limited-time discounts from top Nigerian brands — updated every day.' },
  { icon: '🛍️', title: '15+ Categories', text: 'Fashion, Tech, Beauty, Food, Home, Health, Kids, Sports and more.' },
  { icon: '↩️', title: 'Returns Protected', text: '7-day change-of-mind returns. Wrong item? Full refund guaranteed.' },
];

const CATEGORIES = [
  { name: 'Fashion', emoji: '👗', desc: 'Clothing, shoes, accessories from Nigerian designers and boutiques.' },
  { name: 'Tech', emoji: '📱', desc: 'Phones, gadgets, accessories and electronics at competitive prices.' },
  { name: 'Beauty', emoji: '💄', desc: 'Skincare, makeup, hair products from trusted beauty brands.' },
  { name: 'Foods', emoji: '🍲', desc: 'Local delicacies, snacks, ingredients delivered to your door.' },
  { name: 'Home', emoji: '🏠', desc: 'Furniture, decor, kitchen essentials for every Nigerian home.' },
  { name: 'Health', emoji: '💊', desc: 'Wellness products, supplements and personal care items.' },
];

const FAQS: [string, string][] = [
  ['Is OrizzonCart safe for online shopping in Nigeria?', 'Yes. Every seller on OrizzonCart Marketplace is verified — we check their identity, business registration and payment setup before they can list products. Payments go through licensed processors (Paystack, Flutterwave).'],
  ['How do I pay for orders on OrizzonCart?', 'You can pay by card (Visa, Mastercard, Verve), bank transfer, or USSD through Paystack or Flutterwave at checkout. Your payment is confirmed automatically — no manual proof needed.'],
  ['Can I get a refund if something goes wrong?', 'Yes. You have 7 calendar days after delivery to request a change-of-mind return for eligible items. For wrong, damaged or defective products, the merchant must arrange a replacement or full refund.'],
  ['Which cities does OrizzonCart deliver to?', 'Delivery coverage depends on each merchant\'s configured zones. Most verified stores deliver within Lagos, Abuja, Port Harcourt and other major Nigerian cities. Check the product page for specific delivery areas.'],
  ['How do I track my OrizzonCart order?', 'After your order is dispatched, you receive a tracking number. Use it on our Track Order page (orizzoncart.com.ng/track-order) to see real-time delivery status.'],
  ['Can I sell my products on OrizzonCart Marketplace?', 'Absolutely! Create a free store at orizzoncart.com.ng/signup, add your products, connect your Paystack or Flutterwave account, and apply for Marketplace verification. Once approved, your products appear to thousands of shoppers.'],
];

const jsonLd = { '@context': 'https://schema.org', '@graph': [
  { '@type': 'WebPage', name: 'Online Shopping Nigeria — OrizzonCart Marketplace', description: 'Shop online in Nigeria from verified sellers. Secure payments, trackable delivery, flash deals daily.', url: 'https://orizzoncart.com.ng/marketplace/online-shopping-nigeria', isPartOf: { '@type': 'WebSite', name: 'OrizzonCart', url: 'https://orizzoncart.com.ng' } },
  { '@type': 'FAQPage', mainEntity: FAQS.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: 'https://orizzoncart.com.ng/' }, { '@type': 'ListItem', position: 2, name: 'Online Shopping Nigeria', item: 'https://orizzoncart.com.ng/marketplace/online-shopping-nigeria' }] },
]};

export default function OnlineShoppingNigeriaPage() {
  return (<>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    <div className="min-h-screen bg-gray-50 pb-24">
      <header className="bg-gradient-to-br from-purple-700 via-indigo-700 to-blue-700 text-white">
        <div className="max-w-3xl mx-auto px-4 py-10 text-center">
          <nav className="mb-6 text-left"><Link href="/" className="text-sm text-purple-200 hover:text-white">← OrizzonCart Marketplace</Link></nav>
          <span className="inline-block bg-white/15 text-xs font-bold px-4 py-1.5 rounded-full mb-4">🇳🇬 Nigeria&apos;s Trusted Online Marketplace</span>
          <h1 className="text-3xl sm:text-4xl font-extrabold leading-tight mb-4">Online Shopping in Nigeria —<br/>Safe, Fast &amp; Verified</h1>
          <p className="text-purple-100 text-base max-w-xl mx-auto mb-6">Browse thousands of products from verified Nigerian sellers. Secure payments via Paystack &amp; Flutterwave. Trackable delivery to your doorstep.</p>
          <div className="flex flex-wrap gap-3 justify-center">
            <Link href="/marketplace/categories" className="px-6 py-3 bg-white text-purple-700 font-bold rounded-full hover:bg-purple-50 transition shadow-lg">🛍️ Start Shopping</Link>
            <Link href="/marketplace/flash-deals" className="px-6 py-3 bg-yellow-400 text-gray-900 font-bold rounded-full hover:bg-yellow-300 transition shadow-lg">⚡ Flash Deals</Link>
          </div>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-8 space-y-10">
        <section>
          <h2 className="text-2xl font-extrabold text-gray-900 mb-5 text-center">Why Shop on OrizzonCart?</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {BENEFITS.map((b) => (<div key={b.title} className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm"><span className="text-2xl">{b.icon}</span><h3 className="font-bold text-gray-900 mt-2">{b.title}</h3><p className="text-sm text-gray-600 mt-1">{b.text}</p></div>))}
          </div>
        </section>
        <section>
          <h2 className="text-2xl font-extrabold text-gray-900 mb-5 text-center">Shop by Category</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {CATEGORIES.map((c) => (<Link key={c.name} href={`/marketplace/categories?cat=${encodeURIComponent(c.name)}`} className="bg-white border border-gray-200 rounded-2xl p-4 text-center shadow-sm hover:shadow-md hover:border-purple-300 transition"><span className="text-3xl block mb-2">{c.emoji}</span><p className="font-bold text-gray-900 text-sm">{c.name}</p><p className="text-xs text-gray-500 mt-1">{c.desc}</p></Link>))}
          </div>
          <div className="text-center mt-4"><Link href="/marketplace/categories" className="text-sm font-bold text-purple-700 hover:underline">View all 15 categories →</Link></div>
        </section>
        <section className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
          <h2 className="text-2xl font-extrabold text-gray-900 mb-5 text-center">How Online Shopping Works on OrizzonCart</h2>
          <div className="space-y-4">
            {[{ step: '1', title: 'Browse & Discover', text: 'Search products or explore categories. Filter by price, category and store.' },{ step: '2', title: 'Add to Cart & Checkout', text: 'Add items to your cart. Enter your delivery address and choose a payment method.' },{ step: '3', title: 'Pay Securely', text: 'Complete payment via Paystack or Flutterwave — card, transfer or USSD. Instant confirmation.' },{ step: '4', title: 'Track & Receive', text: 'Get a tracking number. Monitor your delivery in real time. Receive your package.' }].map((s) => (<div key={s.step} className="flex gap-4 items-start"><span className="shrink-0 w-8 h-8 rounded-full bg-purple-600 text-white font-extrabold flex items-center justify-center text-sm">{s.step}</span><div><h3 className="font-bold text-gray-900">{s.title}</h3><p className="text-sm text-gray-600">{s.text}</p></div></div>))}
          </div>
        </section>
        <section>
          <h2 className="text-2xl font-extrabold text-gray-900 mb-5 text-center">Frequently Asked Questions</h2>
          <div className="space-y-3">
            {FAQS.map(([q, a]) => (<details key={q} className="bg-white border border-gray-200 rounded-2xl shadow-sm group"><summary className="p-4 font-bold text-gray-900 cursor-pointer list-none flex items-center justify-between">{q}<span className="text-purple-600 group-open:rotate-180 transition-transform ml-2">▼</span></summary><p className="px-4 pb-4 text-sm text-gray-600 leading-relaxed">{a}</p></details>))}
          </div>
        </section>
        <section className="bg-gradient-to-r from-purple-700 to-blue-700 rounded-2xl p-8 text-center text-white">
          <h2 className="text-2xl font-extrabold mb-3">Are You a Seller?</h2>
          <p className="text-purple-100 mb-5">Open your free store and reach thousands of Nigerian shoppers on OrizzonCart Marketplace.</p>
          <Link href="/signup" className="inline-block px-8 py-3 bg-white text-purple-700 font-bold rounded-full hover:bg-purple-50 transition shadow-lg">Create Free Store →</Link>
        </section>
      </main>
      <MarketplaceBottomNav active="home" />
    </div>
  </>);
}
