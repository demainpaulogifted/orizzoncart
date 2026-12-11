'use client';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { addSharedCartItem } from '@/lib/marketplace-cart-client';
import { formatCurrency } from '@/lib/format-currency';
import { variantId, isVariantAvailable, resolveVariantPrice, resolveVariantImage } from '@/lib/products/variant';

export function MarketplacePurchasePanel({ product, storeSlug, currency }: { product: any; storeSlug: string; currency: string }) {
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  const track = product?.track_inventory !== false;
  const [selectedId, setSelectedId] = useState<string>(() => {
    const first = variants.find((v: any) => isVariantAvailable(v, track));
    return first ? variantId(first) : (variants[0] ? variantId(variants[0]) : '');
  });
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const selected = useMemo(() => variants.find((v: any) => variantId(v) === selectedId) || null, [variants, selectedId]);
  const price = resolveVariantPrice(selected, Number(product?.price || 0));
  const image = resolveVariantImage(selected, product?.images);
  const available = selected ? isVariantAvailable(selected, track) : (!variants.length && Number(product?.stock || 0) > 0);
  const maxQty = selected && track ? Math.max(1, Number(selected.inventory || 1)) : 99;

  async function add() {
    if (variants.length && !selected) { toast.error('Please select an option.'); return; }
    if (!available) { toast.error('This option is unavailable.'); return; }
    setBusy(true);
    try {
      await addSharedCartItem(storeSlug, product.id, qty, selected ? variantId(selected) : '', String(selected?.name || selected?.variantKey || ''));
      toast.success('Added to your cart.');
    } catch (e: any) { toast.error(e?.message || 'Could not add to cart.'); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-purple-100 bg-purple-50/40 p-3">
      {image ? (<img src={image} alt={product.name} className="w-full max-h-64 object-contain rounded-xl bg-white" />) : null}
      <p className="text-2xl font-extrabold text-purple-700">{formatCurrency(price, currency)}</p>
      {variants.length > 0 && (
        <div>
          <p className="text-xs font-bold text-gray-700 mb-1.5">Choose an option</p>
          <div className="flex flex-wrap gap-2">
            {variants.map((v: any) => {
              const id = variantId(v);
              const ok = isVariantAvailable(v, track);
              const active = id === selectedId;
              return (
                <button key={id} type="button" disabled={!ok} onClick={() => { setSelectedId(id); setQty(1); }}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold ${active ? 'border-purple-600 bg-purple-600 text-white' : ok ? 'border-gray-300 bg-white text-gray-800' : 'border-gray-200 bg-gray-100 text-gray-400 line-through cursor-not-allowed'}`}>
                  {String(v.name || v.variantKey || v.sku || id)}{!ok ? ' (unavailable)' : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="flex items-center gap-3">
        <div className="inline-flex items-center overflow-hidden rounded-xl border border-gray-300 bg-white">
          <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} className="px-3 py-2 font-bold text-gray-600" aria-label="Decrease quantity">−</button>
          <span className="min-w-10 text-center text-sm font-bold">{qty}</span>
          <button type="button" onClick={() => setQty((q) => Math.min(maxQty, q + 1))} className="px-3 py-2 font-bold text-gray-600" aria-label="Increase quantity">+</button>
        </div>
        <p className={`text-xs font-bold ${available ? 'text-green-700' : 'text-red-600'}`}>{available ? 'In stock' : 'Unavailable'}</p>
      </div>
      <button type="button" onClick={add} disabled={busy || !available || (variants.length > 0 && !selected)}
        className="w-full rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 text-white font-extrabold py-3.5 text-sm shadow-md active:scale-[0.99] disabled:opacity-60">
        {busy ? 'Adding…' : 'Add to cart'}
      </button>
    </div>
  );
}
export default MarketplacePurchasePanel;
