'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { SafeImage } from '@/components/ui/SafeImage';
import { ProductCardAddButton } from '@/components/marketplace/ProductCardAddButton';
import AdSenseFeedCard from '@/components/ads/AdSenseFeedCard';
import { insertShuffledFeedAds } from '@/lib/adsense-feed';
import { formatCurrency } from '@/lib/format-currency';

export type FeedProduct = {
  id: string;
  slug: string;
  name: string;
  price: number;
  currency: string;
  img: string | null;
  store: string;
  storeSlug: string;
  color: string;
  tier: number;
};

const PAGE_SIZE = 64;
const VIEWED_KEY = 'orz_viewed_products';
const VIEWED_CAP = 800;

function readViewed(): Set<string> {
  try {
    const raw = localStorage.getItem(VIEWED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function recordViewed(id: string) {
  try {
    const raw = localStorage.getItem(VIEWED_KEY);
    const arr: string[] = raw ? JSON.parse(raw) : [];
    const next = arr.filter((x) => x !== id);
    next.push(id);
    localStorage.setItem(VIEWED_KEY, JSON.stringify(next.slice(-VIEWED_CAP)));
  } catch {}
}

function shuffled<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

export function MarketplaceInfiniteFeed({
  products,
  seedKey,
}: {
  products: FeedProduct[];
  seedKey: string;
}) {
  const [ordered, setOrdered] = useState<FeedProduct[]>(products);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const idBySlug = useMemo(() => {
    const m = new Map<string, string>();
    products.forEach((p) => m.set(p.slug, p.id));
    return m;
  }, [products]);

  // Water and oil: tier 0 (activated stores) always above tier 1 (still setting up).
  // Within each tier: unviewed products first, fresh random order on every load.
  useEffect(() => {
    const viewed = readViewed();
    const order = (arr: FeedProduct[]) => {
      const unviewed = arr.filter((p) => !viewed.has(p.id));
      const seen = arr.filter((p) => viewed.has(p.id));
      return shuffled(unviewed).concat(shuffled(seen));
    };
    const top = products.filter((p) => p.tier === 0);
    const bottom = products.filter((p) => p.tier !== 0);
    setOrdered(order(top).concat(order(bottom)));
    setVisible(PAGE_SIZE);
  }, [products]);

  // Record every product open on this page (feed + Fresh For You) as viewed.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      const a = target && target.closest
        ? (target.closest('a[href^="/marketplace/p/"]') as HTMLAnchorElement | null)
        : null;
      if (!a) return;
      const href = a.getAttribute('href') || '';
      let slug = '';
      try {
        slug = decodeURIComponent(href.split('/marketplace/p/')[1] || '');
      } catch {
        return;
      }
      const id = idBySlug.get(slug);
      if (id) recordViewed(id);
    }
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [idBySlug]);

  const entries = useMemo(() => {
    const top = ordered.filter((p) => p.tier === 0);
    const bottom = ordered.filter((p) => p.tier !== 0);
    const topEntries: any[] = insertShuffledFeedAds(top, 'home-feed:' + seedKey);
    if (!bottom.length) return topEntries;
    const bottomEntries: any[] = insertShuffledFeedAds(bottom, 'home-feed-pending:' + seedKey).map(
      (e: any) => ({ ...e, key: 'b-' + e.key })
    );
    const divider = top.length ? [{ type: 'divider', key: 'tier-divider' }] : [];
    return topEntries.concat(divider, bottomEntries);
  }, [ordered, seedKey]);

  // Auto-load the next batch when the visitor nears the end of the grid.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (obs) => {
        if (obs.some((o) => o.isIntersecting)) {
          setVisible((v) => Math.min(v + PAGE_SIZE, entries.length));
        }
      },
      { rootMargin: '1600px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [entries.length, visible]);

  const shown = entries.slice(0, visible);
  const done = visible >= entries.length;

  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {shown.map((entry: any) => {
          if (entry.type === 'divider') {
            return (
              <div
                key={entry.key}
                className="col-span-full mt-2 rounded-xl border border-dashed border-gray-300 bg-gray-100 px-3 py-2 text-center text-[11px] font-bold text-gray-500"
              >
                More from stores still setting up - order via WhatsApp
              </div>
            );
          }
          if (entry.type === 'ad') {
            return <AdSenseFeedCard key={entry.key} className="min-h-[220px]" />;
          }
          const p: FeedProduct = entry.product;
          return (
            <a
              key={'f-' + p.id}
              href={'/marketplace/p/' + encodeURIComponent(p.slug)}
              className="bg-white rounded-2xl overflow-hidden border border-gray-200 shadow-sm hover:shadow-md"
            >
              <div className="relative aspect-square bg-gray-100">
                {p.img ? (
                  <SafeImage src={p.img} alt={p.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-300 text-3xl">
                    📦
                  </div>
                )}
              </div>
              <div className="p-2 space-y-1">
                <p className="text-xs font-medium line-clamp-2">{p.name}</p>
                <p className="text-sm font-extrabold" style={{ color: p.color }}>
                  {formatCurrency(p.price, p.currency)}
                </p>
                <ProductCardAddButton productId={p.id} storeSlug={p.storeSlug} productSlug={p.slug} />
                <p className="text-[10px] text-gray-400 truncate">
                  🏪 {p.store}
                </p>
              </div>
            </a>
          );
        })}
      </div>

      {!done && (
        <div
          ref={sentinelRef}
          className="h-14 flex items-center justify-center text-xs font-semibold text-gray-400"
        >
          Loading more products...
        </div>
      )}

      {done && entries.length > PAGE_SIZE && (
        <p className="py-6 text-center text-xs text-gray-400">
          You have seen everything for now. New products are added daily - check back soon.
        </p>
      )}
    </div>
  );
}
