'use client';
import { ProductGridSkeleton } from '@/components/ui/Skeletons';
import { formatCurrency } from "@/lib/format-currency";
import { useState, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { FlyerCover, flyerColorKey } from '@/components/storefront/FlyerCover';

function makeSlug(title: string) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const suffix = Math.random().toString(36).substring(2, 6);
  return `${base}-${suffix}`;
}

export default function SourceDigitalPage() {
  const [catalog, setCatalog] = useState<any[]>([]);
  const [sourced, setSourced] = useState<string[]>([]);
  const [stores, setStores] = useState<any[]>([]);
  const [storeId, setStoreId] = useState('');
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');

  useEffect(() => {
    const load = async () => {
      const supabase = createClient();
      
      // Fetch catalog and SHUFFLE it randomly for this user
      const { data: catalogData } = await supabase.from('digital_catalog').select('*').eq('is_active', true);
      const shuffled = (catalogData || []).sort(() => Math.random() - 0.5);
      setCatalog(shuffled);

      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: m } = await supabase.from('merchants').select('id, store_name').eq('user_id', user.id).order('created_at');
        const list = m || [];
        setStores(list);
        
        // Pick active store from cookie or default to first
        const cookieId = document.cookie.split(';').map((c) => c.trim()).find((c) => c.startsWith('active_merchant_id='))?.split('=')[1];
        const chosen = list.find((s: any) => s.id === cookieId) || list[0];
        if (chosen) setStoreId(chosen.id);
      }
      setLoading(false);
    };
    load();
  }, []);

  // Refresh sourced list whenever selected store changes
  useEffect(() => {
    const loadSourced = async () => {
      if (!storeId) return;
      const supabase = createClient();
      const { data: items } = await supabase.from('products').select('catalog_id').eq('merchant_id', storeId).not('catalog_id', 'is', null);
      setSourced((items || []).map((i: any) => i.catalog_id).filter(Boolean));
    };
    loadSourced();
  }, [storeId]);

  const source = async (p: any) => {
    if (!storeId) {
      toast.error('Create a store first');
      return;
    }
    const supabase = createClient();
    const { error } = await supabase.from('products').insert({
      merchant_id: storeId,
      name: p.title,
      slug: makeSlug(p.title),
      price: p.suggested_price,
      description: p.description,
      is_digital: true,
      is_active: true,
      catalog_id: p.id,
      images: [],
    });
    
    if (error) {
      // Handle duplicate gracefully instead of showing red error
      if (error.code === '23505') {
        toast.info('Already in your store ✅');
        setSourced((prev) => [...prev, p.id]);
        return;
      }
      toast.error('Source failed: ' + error.message);
      return;
    }
    
    toast.success('⚡ Added to your store!');
    setSourced((prev) => [...prev, p.id]);
  };

  const categories = ['All', ...Array.from(new Set(catalog.map((p) => p.category)))];
  
  // COMBINED FILTER: Search + Category
  let list = filter === 'All' ? catalog : catalog.filter((p) => p.category === filter);
  if (search) {
    const lowerSearch = search.toLowerCase();
    list = list.filter((p) => 
      p.title.toLowerCase().includes(lowerSearch) || 
      p.description?.toLowerCase().includes(lowerSearch)
    );
  }

  if (loading) return <ProductGridSkeleton />;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold"> Source Digital Products</h1>
          <p className="text-gray-600 text-sm">{catalog.length} proven products • You keep 60% of every sale</p>
        </div>
        {stores.length > 0 && (
          <label className="flex items-center gap-2 bg-white border rounded-xl px-3 py-2 text-sm font-bold text-gray-700">
            <span className="text-xs text-gray-500">Sourcing into:</span>
            <select value={storeId} onChange={(e) => setStoreId(e.target.value)} className="bg-transparent font-bold outline-none max-w-[160px]">
              {stores.map((s: any) => (
                <option key={s.id} value={s.id}>{s.store_name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* ENHANCED SEARCH BAR */}
      <div className="relative">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search products (e.g., 'POS', 'Import', 'Laundry')..."
          className="w-full px-4 py-3 pl-10 border rounded-xl outline-none focus:ring-2 focus:ring-purple-500 text-sm bg-white"
        />
        <svg className="absolute left-3 top-3.5 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
      </div>

      <div className="flex gap-2 flex-wrap">
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${filter === cat ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* NO RESULTS STATE */}
      {list.length === 0 && (
        <div className="text-center py-12 bg-white rounded-2xl border border-dashed">
          <p className="text-gray-500 font-medium">No products found matching "{search}"</p>
          <button onClick={() => {setSearch(''); setFilter('All');}} className="mt-2 text-sm text-purple-600 font-bold hover:underline">Clear filters</button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {list.map((p) => {
          const isSourced = sourced.includes(p.id);
          return (
            <div key={p.id} className="bg-white border rounded-xl overflow-hidden hover:shadow-lg transition-shadow flex flex-col">
              <FlyerCover title={p.title} category={p.category} colorKey={p.cover_color} profit={p.profit_score} className="h-28" />
              
              <div className="p-2.5 flex flex-col gap-1.5 flex-1">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-extrabold text-gray-900">{formatCurrency(Number(p.suggested_price), p.currency_code || "NGN")}</p>
                  <p className="text-[9px] text-green-600 font-bold">earn {formatCurrency(Math.round(Number(p.suggested_price) * 0.6), p.currency_code || "NGN")}</p>
                </div>
                <button
                  onClick={() => source(p)}
                  disabled={isSourced}
                  className={`w-full py-1.5 rounded-lg font-bold text-[11px] transition-colors ${isSourced ? 'bg-green-100 text-green-700 cursor-default' : 'bg-purple-600 text-white hover:bg-purple-700'}`}
                >
                  {isSourced ? '✅ In Store' : '⚡ Source to My Store'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}