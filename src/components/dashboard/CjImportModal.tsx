'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/format-currency';

export default function CjImportModal(props: { supplier: string; product: any; onClose: () => void; onImported: () => void }) {
  const [preview, setPreview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'uniform' | 'per-variant'>('uniform');
  const [uniformPrice, setUniformPrice] = useState('');
  const [variantPrices, setVariantPrices] = useState<Record<string, string>>({});
  const [publish, setPublish] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/dropshipping/import-preview', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId: props.product.supplier_product_id }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(data.error || 'Could not verify this CJ product.');
        setPreview(data);
      } catch (e: any) { if (!cancelled) setError(e.message); } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [props.product.supplier_product_id]);

  const fx = preview?.fx;
  const currency = preview?.store?.currency;
  const rate = fx?.rate ?? null;

  function marginFor(v: any) {
    const price = Number(mode === 'uniform' ? uniformPrice : variantPrices[v.vid]);
    if (!Number.isFinite(price) || price <= 0) return null;
    if (rate == null || !(v.priceUSD > 0)) return { status: 'unknown' as const };
    const cost = v.priceUSD * rate;
    const margin = price - cost;
    return { status: margin <= 0 ? ('loss' as const) : ('ok' as const), margin, cost };
  }

  async function submit() {
    setSaving(true);
    try {
      const pricing = mode === 'uniform'
        ? { mode, uniformPrice: Number(uniformPrice) }
        : { mode, variantPrices: Object.fromEntries(Object.entries(variantPrices).map(([k, v]) => [k, Number(v)])) };
      const res = await fetch('/api/dropshipping/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ supplier: props.supplier, productId: props.product.supplier_product_id, pricing, publish }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed.');
      toast.success(publish ? 'Product imported and published.' : 'Imported as DRAFT. Review the description, then publish from Products.');
      props.onImported();
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  }

  const anyLoss = (preview?.variants || []).some((v: any) => marginFor(v)?.status === 'loss');

  return (
    <div className="fixed inset-0 z-50 bg-black/50 overflow-y-auto" role="dialog" aria-modal="true">
      <div className="min-h-full flex items-start justify-center p-3 sm:p-6">
        <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl my-4">
          <div className="flex items-center justify-between p-4 border-b sticky top-0 bg-white rounded-t-2xl z-10">
            <h2 className="font-extrabold text-lg">Import CJ product</h2>
            <button onClick={props.onClose} className="px-3 py-1.5 rounded-lg bg-gray-100 font-bold text-sm" aria-label="Close">✕</button>
          </div>

          {loading ? <div className="p-8 text-center text-gray-500">Verifying product with CJ…</div>
          : error ? <div className="p-6"><p className="text-sm text-red-600 font-semibold">{error}</p></div>
          : preview && (
            <div className="p-4 space-y-4">
              {preview.alreadyImported && <p className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">This product is already imported into this store.</p>}
              <div className="rounded-xl bg-purple-50 border border-purple-100 p-3 text-sm">
                <p className="font-bold text-purple-900">🏪 {preview.store.name}</p>
                <p className="text-xs text-purple-700">Store country: {preview.store.country} · Selling currency: {preview.store.currency} ({preview.store.symbol})</p>
                <p className="text-xs text-purple-700 mt-1">
                  {fx ? <>FX: 1 USD = {fx.rate} {currency} · {fx.provider} · {fx.provider_timestamp ? new Date(fx.provider_timestamp).toLocaleString() : new Date(fx.fetched_at).toLocaleString()}</>
                      : '⚠️ Exchange rate unavailable — margin cannot yet be calculated.'}
                </p>
              </div>

              <div className="flex gap-3">
                {preview.product.images?.[0] && <img src={preview.product.images[0]} alt="" className="w-20 h-20 rounded-xl object-cover border" />}
                <div className="min-w-0">
                  <p className="font-bold text-sm line-clamp-2">{preview.product.title}</p>
                  <p className="text-xs text-gray-500">SKU {preview.product.sku} · {preview.product.category}</p>
                  <p className="text-xs text-gray-500">Warehouse origin: {preview.warehouseOrigins?.join(', ') || 'verified at quote time'}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">🚚 {preview.shipping.note}</p>
                </div>
              </div>

              <div className="flex gap-2">
                <button onClick={() => setMode('uniform')} className={`flex-1 py-2 rounded-lg text-xs font-bold ${mode === 'uniform' ? 'bg-purple-600 text-white' : 'bg-gray-100'}`}>Uniform price</button>
                <button onClick={() => setMode('per-variant')} className={`flex-1 py-2 rounded-lg text-xs font-bold ${mode === 'per-variant' ? 'bg-purple-600 text-white' : 'bg-gray-100'}`}>Per-variant prices</button>
              </div>

              {mode === 'uniform' && (
                <label className="block">
                  <span className="text-xs font-bold text-gray-700">Selling price for every variant ({currency})</span>
                  <input type="number" min="0" step="0.01" inputMode="decimal" value={uniformPrice} onChange={(e) => setUniformPrice(e.target.value)}
                    className="mt-1 w-full rounded-xl border-2 border-gray-200 px-4 py-3 focus:border-purple-500 outline-none" placeholder={`e.g. 20.00 ${currency}`} />
                </label>
              )}

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {preview.variants.map((v: any) => {
                  const m = marginFor(v);
                  return (
                    <div key={v.vid} className="rounded-xl border p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold truncate">{v.variantKey || v.name || v.sku}</p>
                        <p className="text-gray-400 shrink-0">Stock: {v.inventory}</p>
                      </div>
                      <p className="text-gray-600">
                        Supplier cost: <strong>${v.priceUSD > 0 ? v.priceUSD.toFixed(2) : '—'} USD</strong>
                        {v.costIsRange && <span className="text-amber-600"> (range ${v.costMinUSD}–${v.priceUSD}; upper bound used)</span>}
                        {rate != null && v.priceUSD > 0 && <> ≈ <strong>{formatCurrency(v.priceUSD * rate, currency)}</strong></>}
                      </p>
                      {mode === 'per-variant' && (
                        <input type="number" min="0" step="0.01" inputMode="decimal" value={variantPrices[v.vid] || ''}
                          onChange={(e) => setVariantPrices((p) => ({ ...p, [v.vid]: e.target.value }))}
                          className="w-full rounded-lg border-2 border-gray-200 px-3 py-2 focus:border-purple-500 outline-none" placeholder={`Selling price (${currency})`} />
                      )}
                      {m?.status === 'ok' && <p className="text-green-700 font-bold">Margin ≈ {formatCurrency(m.margin, currency)} (before shipping & fees)</p>}
                      {m?.status === 'loss' && <p className="text-red-600 font-bold">⚠️ LOSS: selling price is below supplier cost ({formatCurrency(m.margin, currency)})</p>}
                      {m?.status === 'unknown' && <p className="text-amber-600 font-bold">Margin cannot yet be calculated (exchange rate unavailable).</p>}
                    </div>
                  );
                })}
              </div>

              {anyLoss && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">One or more variants would sell at a loss. Adjust prices before importing.</p>}

              <label className="flex items-start gap-2 text-xs">
                <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} className="mt-0.5" />
                <span>Publish immediately. Leave unchecked to import as a <strong>draft</strong> so you can review the description and prices first (recommended).</span>
              </label>

              <button onClick={submit} disabled={saving || preview.alreadyImported}
                className="w-full py-3 bg-green-600 text-white font-bold rounded-xl hover:bg-green-700 disabled:opacity-50">
                {saving ? 'Importing…' : publish ? '⚡ Import & Publish' : '📥 Import as Draft'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
