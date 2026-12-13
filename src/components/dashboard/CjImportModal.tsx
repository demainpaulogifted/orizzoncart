'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/format-currency';
import CjProductPricingReview, { type ApprovedVariantPrice } from '@/components/cj/CjProductPricingReview';
import { buildResearchRequest, buildImportPayload } from '@/lib/dropshipping/pricing-contract';

export default function CjImportModal(props: { supplier: string; product: any; onClose: () => void; onImported: () => void }) {
  const [preview, setPreview] = useState<any>(null);
  const [pricing, setPricing] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [pricingError, setPricingError] = useState('');
  const [error, setError] = useState('');
  const [publish, setPublish] = useState(false);
  const [saving, setSaving] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [manualPrices, setManualPrices] = useState<Record<string, string>>({});

  const productId = props.product.supplier_product_id;

  const loadPricing = useCallback(async () => {
    setPricingError('');
    try {
      const res = await fetch('/api/cj/pricing/research', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildResearchRequest(productId)),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Automatic pricing failed.');
      setPricing(data);
    } catch (e: any) { setPricingError(e.message); }
  }, [productId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/dropshipping/import-preview', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(data.error || 'Could not verify this CJ product.');
        setPreview(data);
      } catch (e: any) { if (!cancelled) setError(e.message); } finally { if (!cancelled) setLoading(false); }
    })();
    loadPricing();
    return () => { cancelled = true; };
  }, [productId, loadPricing]);

  const currency = preview?.store?.currency;
  const fx = preview?.fx;

  async function submit(approved: ApprovedVariantPrice[] | null) {
    setSaving(true);
    try {
      const payload = approved
        ? buildImportPayload({ supplier: props.supplier, productId, approved, publish })
        : {
            supplier: props.supplier, productId, publish,
            pricing: {
              mode: 'per-variant' as const,
              variantPrices: Object.fromEntries(Object.entries(manualPrices).map(([vid, val]) => [vid, Number(val)])),
              variantSkus: {},
            },
          };
      const res = await fetch('/api/dropshipping/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed.');
      if (data.pricing?.shippingWarning) toast.warning(data.pricing.shippingWarning);
      toast.success(data.imported?.published ? 'Product imported and published.' : 'Imported as DRAFT. Review prices and description, then publish from Products.');
      props.onImported();
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  }

  const alreadyImported = Boolean(preview?.alreadyImported || pricing?.alreadyImported);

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
              {alreadyImported && <p className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">This product is already imported into this store.</p>}
              <div className="rounded-xl bg-purple-50 border border-purple-100 p-3 text-sm">
                <p className="font-bold text-purple-900">🏪 {preview.store.name}</p>
                <p className="text-xs text-purple-700">Store country: {preview.store.country} · Selling currency: {preview.store.currency} ({preview.store.symbol})</p>
                <p className="text-xs text-purple-700 mt-1">
                  {fx ? <>FX: 1 USD = {fx.rate} {currency} · {fx.provider} · {new Date(fx.provider_timestamp || fx.fetched_at).toLocaleString()}</>
                      : '⚠️ Exchange rate unavailable — prices cannot be calculated yet.'}
                </p>
              </div>

              {pricing ? (
                <CjProductPricingReview
                  product={pricing.product} store={pricing.store} fx={pricing.fx}
                  research={pricing.research} config={pricing.config} variants={pricing.variants}
                  shipping={pricing.shipping} alreadyImported={alreadyImported}
                  publish={publish} onPublishChange={setPublish}
                  importing={saving} recalculating={recalculating}
                  onApprove={(approved) => submit(approved)}
                  onRecalculate={async () => { setRecalculating(true); await loadPricing(); setRecalculating(false); }}
                  onCancel={props.onClose}
                />
              ) : (
                <div className="space-y-3">
                  <p className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
                    Automatic pricing failed{pricingError ? `: ${pricingError}` : ''}. You can retry, or enter prices manually — the server will still validate margins, costs and shipping.
                  </p>
                  <button onClick={async () => { setRecalculating(true); await loadPricing(); setRecalculating(false); }} disabled={recalculating}
                    className="px-3 py-1.5 text-xs font-bold rounded-lg bg-gray-100">{recalculating ? 'Retrying…' : 'Retry automatic pricing'}</button>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {(preview.variants || []).map((v: any) => (
                      <div key={v.vid} className="rounded-xl border p-3 text-xs space-y-1.5">
                        <p className="font-bold">{v.variantKey || v.name || v.sku} <span className="text-gray-400 font-normal">· Stock {v.inventory}</span></p>
                        <p className="text-gray-600">Supplier cost: <strong>{formatCurrency(v.priceUSD, 'USD')}</strong>{fx?.rate ? <> ≈ {formatCurrency(v.priceUSD * fx.rate, currency)}</> : null}</p>
                        <input type="number" min="0" step="0.01" inputMode="decimal" value={manualPrices[v.vid] || ''}
                          onChange={(e) => setManualPrices((p) => ({ ...p, [v.vid]: e.target.value }))}
                          className="w-full rounded-lg border-2 border-gray-200 px-3 py-2 outline-none" placeholder={`Selling price (${currency})`} />
                      </div>
                    ))}
                  </div>
                  <label className="flex items-start gap-2 text-xs">
                    <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} className="mt-0.5" />
                    <span>Publish immediately (draft recommended).</span>
                  </label>
                  <button onClick={() => submit(null)} disabled={saving || alreadyImported || (preview.variants || []).some((v: any) => !(Number(manualPrices[v.vid]) > 0))}
                    className="w-full py-3 bg-green-600 text-white font-bold rounded-xl disabled:opacity-50">
                    {saving ? 'Importing…' : '📥 Import with manual prices'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
