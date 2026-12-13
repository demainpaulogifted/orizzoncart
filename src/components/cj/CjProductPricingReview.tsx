'use client';

import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, CheckCircle, AlertTriangle } from 'lucide-react';
import { formatCurrency } from '@/lib/format-currency';
import type { PricingConfig, ResearchData, VariantPricingResult } from '@/lib/dropshipping/advanced-pricing';

export interface ApprovedVariantPrice { variantId: string; variantSku: string; price: number; }

interface Props {
  product: { id: string; title: string; image?: string | null; category?: string; sku?: string };
  store: { name?: string; country: string; currency: string };
  fx: { rate: number; provider: string; fetched_at: string } | null;
  research: ResearchData;
  config: PricingConfig;
  variants: VariantPricingResult[];
  shipping: { method: string; origins: string[]; unavailable: Record<string, string> };
  alreadyImported: boolean;
  publish: boolean;
  onPublishChange: (v: boolean) => void;
  importing: boolean;
  recalculating: boolean;
  onApprove: (approved: ApprovedVariantPrice[]) => void;
  onRecalculate: () => void;
  onCancel: () => void;
}

export function CjProductPricingReview(props: Props) {
  const { product, store, fx, research, config, variants, shipping, alreadyImported } = props;
  const cur = store.currency;
  const [prices, setPrices] = useState<Record<string, string>>({});

  useEffect(() => {
    setPrices(Object.fromEntries(variants.map((v) => [v.variantId, v.recommendedSellingPrice != null ? String(v.recommendedSellingPrice) : ''])));
  }, [variants]);

  const rows = variants.map((v) => {
    const p = Number(prices[v.variantId]);
    const valid = Number.isFinite(p) && p > 0;
    const profit = valid && v.landedCost != null ? Math.round((p - v.landedCost) * 100) / 100 : null;
    const marginPct = valid && profit != null ? Math.round((profit / p) * 10000) / 100 : null;
    const belowMin = valid && v.minProfitablePrice != null && p < v.minProfitablePrice - 1e-9;
    return { v, p, valid, profit, marginPct, belowMin };
  });

  const blocked = alreadyImported || props.importing
    || rows.some((r) => !r.valid || r.belowMin || r.v.status !== 'ok');

  function approve() {
    props.onApprove(rows.map((r) => ({ variantId: r.v.variantId, variantSku: r.v.variantSku, price: Math.round(r.p * 100) / 100 })));
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-3">
        {product.image && <img src={product.image} alt="" className="w-16 h-16 rounded-xl object-cover border" />}
        <div className="min-w-0">
          <p className="font-bold text-sm line-clamp-2">{product.title}</p>
          <p className="text-xs text-gray-500">CJ ID: {product.id}{product.sku ? ` · SKU ${product.sku}` : ''} · {product.category}</p>
          <p className="text-xs text-gray-500">{variants.length} variants · Market: {store.country} ({cur})</p>
        </div>
      </div>

      <div className={`rounded-lg border p-3 text-xs ${research.status === 'ok' ? 'bg-blue-50 border-blue-200 text-blue-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
        {research.status === 'ok' ? (
          <>
            <p className="font-bold">Retail research ({research.confidence} confidence{research.cacheHit ? ', cached' : ''}) · {research.comparableCount ?? research.sources.length} comparable listings</p>
            <p>Range {formatCurrency(research.minPrice, cur)} – {formatCurrency(research.maxPrice, cur)} · avg {formatCurrency(research.avgPrice, cur)}</p>
            <p className="text-[11px] opacity-80">{new Date(research.timestamp).toLocaleString()} · {research.sources.slice(0, 3).join(' · ')}</p>
          </>
        ) : (
          <p className="flex gap-2"><AlertTriangle className="h-4 w-4 shrink-0" /><span>{research.explanation || 'Retail research unavailable — margin-based pricing is used. You can still import.'}</span></p>
        )}
      </div>

      {!fx && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">Exchange rate unavailable — store-currency prices cannot be calculated. Try Recalculate shortly.</p>}
      {Object.keys(shipping.unavailable || {}).length > 0 && (
        <p className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
          Shipping unavailable for {Object.keys(shipping.unavailable).length} variant(s). Their landed cost excludes freight; real CJ freight is quoted at checkout. Import will be saved as a draft.
        </p>
      )}

      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-600">Target margin {(config.targetGrossMargin * 100).toFixed(0)}% · min {(config.minGrossMargin * 100).toFixed(0)}% · min profit {formatCurrency(config.minProfitAmount, cur)} · ending {config.priceEndingRule}</p>
        <div className="flex gap-2">
          <button onClick={() => setPrices(Object.fromEntries(variants.map((v) => [v.variantId, v.recommendedSellingPrice != null ? String(v.recommendedSellingPrice) : ''])))}
            className="px-2 py-1 text-xs font-bold rounded-lg bg-gray-100">Reset</button>
          <button onClick={props.onRecalculate} disabled={props.recalculating}
            className="px-2 py-1 text-xs font-bold rounded-lg bg-gray-100 flex items-center disabled:opacity-50">
            {props.recalculating ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <RefreshCw className="mr-1 h-3 w-3" />}Recalculate
          </button>
        </div>
      </div>

      <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
        {rows.map(({ v, valid, profit, marginPct, belowMin }) => (
          <div key={v.variantId} className="rounded-xl border p-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold truncate">{v.variantName || v.variantSku}</p>
              <p className="text-gray-400 shrink-0">Stock: {v.stock}</p>
            </div>
            <p className="text-gray-500">VID {v.variantId} · SKU {v.variantSku || '—'}</p>
            <p className="text-gray-600">
              Cost: <strong>{formatCurrency(v.cjCostUsd, 'USD')}</strong>
              {v.supplierCostStore != null && <> ≈ {formatCurrency(v.supplierCostStore, cur)}</>}
              {' · '}Shipping: {v.shippingStatus === 'quoted' && v.shippingCostStore != null
                ? <strong>{formatCurrency(v.shippingCostStore, cur)} ({formatCurrency(v.shippingUsd, 'USD')})</strong>
                : <span className="text-amber-600 font-bold">Unavailable</span>}
            </p>
            <p className="text-gray-600">
              Landed: <strong>{v.landedCost != null ? formatCurrency(v.landedCost, cur) : '—'}</strong>
              {!v.landedCostComplete && <span className="text-amber-600"> (product only)</span>}
              {' · '}Min: {v.minProfitablePrice != null ? formatCurrency(v.minProfitablePrice, cur) : '—'}
            </p>
            <div className="flex items-center gap-2">
              <input type="number" min="0" step="0.01" inputMode="decimal" value={prices[v.variantId] ?? ''}
                onChange={(e) => setPrices((p) => ({ ...p, [v.variantId]: e.target.value }))}
                className={`w-32 rounded-lg border-2 px-3 py-2 outline-none ${belowMin || !valid ? 'border-red-300' : 'border-green-300'}`}
                placeholder={`Price (${cur})`} aria-label={`Selling price for ${v.variantName}`} />
              {valid && profit != null && marginPct != null && (
                <span className={`font-bold ${belowMin ? 'text-red-600' : 'text-green-700'}`}>
                  {formatCurrency(profit, cur)} · {marginPct.toFixed(1)}%
                </span>
              )}
              {belowMin && <AlertTriangle className="h-4 w-4 text-red-500" />}
            </div>
            {belowMin && <p className="text-red-600 font-bold">Below minimum required price. Raise it to at least {formatCurrency(v.minProfitablePrice, cur)}.</p>}
            {v.warning && <p className="text-amber-600">{v.warning}</p>}
          </div>
        ))}
      </div>

      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={props.publish} onChange={(e) => props.onPublishChange(e.target.checked)} className="mt-0.5" />
        <span>Publish immediately. Leave unchecked to import as a <strong>draft</strong> (recommended).</span>
      </label>

      <div className="flex gap-2">
        <button onClick={props.onCancel} className="flex-1 py-3 rounded-xl bg-gray-100 font-bold text-sm">Cancel</button>
        <button onClick={approve} disabled={blocked}
          className="flex-[2] py-3 bg-green-600 text-white font-bold rounded-xl hover:bg-green-700 disabled:opacity-50 flex items-center justify-center">
          {props.importing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle className="mr-2 h-4 w-4" />}
          {props.importing ? 'Importing…' : props.publish ? '⚡ Approve & Import' : '📥 Approve & Import as Draft'}
        </button>
      </div>
      {alreadyImported && <p className="text-xs font-bold text-amber-700">This product is already imported into this store.</p>}
    </div>
  );
}

export default CjProductPricingReview;
