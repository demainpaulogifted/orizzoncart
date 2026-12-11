'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { addSharedCartItem } from '@/lib/marketplace-cart-client';
import { formatCurrency } from '@/lib/format-currency';

export function MarketplacePurchasePanel({
  product,
  storeSlug,
  currency,
}: {
  product: any;
  storeSlug: string;
  currency: string;
}) {
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  const [selectedVariantId, setSelectedVariantId] = useState<string>(
    variants[0]?.id || variants[0]?.vid || ''
  );
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);

  const selected = variants.find((v: any) => (v.id || v.vid) === selectedVariantId) || null;
  const price = Number(selected?.sellingPrice ?? product?.price ?? 0);
  const stock = selected ? Number(selected.inventory ?? 0) : Number(product?.stock ?? 0);
  const trackInventory = product?.track_inventory !== false;
  const available = trackInventory ? stock > 0 : true;

  async function addToCart() {
    if (variants.length && !selectedVariantId) {
      toast.error('Please select a variant');
      return;
    }
    setBusy(true);
    try {
      await addSharedCartItem(
        storeSlug,
        product.id,
        qty,
        selectedVariantId,
        selected?.name || selected?.nameen || selected?.variantKey || ''
      );
      toast.success('Added to cart');
    } catch (e: any) {
      toast.error(e?.message || 'Could not add to cart');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 pt-2 border-t border-gray-100 mt-4">
      {variants.length > 0 && (
        <div>
          <label className="text-xs font-bold text-gray-700 block mb-1.5">Options</label>
          <div className="flex flex-wrap gap-2">
            {variants.map((v: any) => {
              const id = v.id || v.vid;
              const vStock = Number(v.inventory ?? 0);
              const out = trackInventory && vStock <= 0;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={out}
                  onClick={() => {
                    setSelectedVariantId(id);
                    setQty(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                    selectedVariantId === id
                      ? 'bg-purple-600 text-white border-purple-600'
                      : out
                      ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-purple-400'
                  }`}
                >
                  {v.name || v.nameen || v.variantKey || v.sku || id}
                  {out ? ' (out)' : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center gap-3">
        <p className="text-2xl font-extrabold text-purple-700">
          {formatCurrency(price, currency)}
        </p>
        <p className={`text-xs font-bold ${available ? 'text-green-600' : 'text-red-600'}`}>
          {available ? `In stock (${stock})` : 'Out of stock'}
        </p>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setQty((q) => Math.max(1, q - 1))}
          className="w-9 h-9 rounded-lg border border-gray-300 font-bold text-lg flex items-center justify-center hover:bg-gray-50"
        >
          −
        </button>
        <span className="w-8 text-center font-bold text-sm">{qty}</span>
        <button
          type="button"
          onClick={() => setQty((q) => Math.min(trackInventory ? stock : 99, q + 1))}
          className="w-9 h-9 rounded-lg border border-gray-300 font-bold text-lg flex items-center justify-center hover:bg-gray-50"
        >
          +
        </button>
      </div>

      <button
        type="button"
        onClick={addToCart}
        disabled={busy || !available || !storeSlug}
        className="w-full rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 text-white font-extrabold py-3.5 text-sm shadow-md active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {busy ? 'Adding…' : 'Add to cart'}
      </button>
    </div>
  );
}
