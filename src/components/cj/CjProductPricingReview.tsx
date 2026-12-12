'use client';

import { useState } from 'react';
import { Loader2, RefreshCw, CheckCircle, AlertTriangle } from 'lucide-react';

interface VariantPricing {
  variantId: string; variantSku: string; variantName: string;
  cjCostUsd: number; shippingAllocation: number; landedCost: number;
  minProfitablePrice: number; recommendedSellingPrice: number;
  expectedProfit: number; expectedMarginPct: number; stock: number;
  warning?: string; overrideMargin?: boolean;
}

interface CjProductPricingReviewProps {
  product: any;
  research: any;
  config: any;
  variants: VariantPricing[];
  onImport: (variants: VariantPricing[]) => Promise<void>;
  onRecalculate: () => Promise<void>;
}

export function CjProductPricingReview({ product, research, config, variants: initialVariants, onImport, onRecalculate }: CjProductPricingReviewProps) {
  const [variants, setVariants] = useState<VariantPricing[]>(initialVariants);
  const [isImporting, setIsImporting] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);

  const handlePriceChange = (variantId: string, newPrice: string) => {
    const price = parseFloat(newPrice);
    if (isNaN(price) || price <= 0) return;
    setVariants(prev => prev.map(v => {
      if (v.variantId !== variantId) return v;
      const expectedProfit = Math.round((price - v.landedCost + Number.EPSILON) * 100) / 100;
      const expectedMarginPct = price > 0 ? Math.round((expectedProfit / price) * 10000) / 100 : 0;
      return { ...v, recommendedSellingPrice: price, expectedProfit, expectedMarginPct, overrideMargin: expectedMarginPct < (config.minGrossMargin * 100) };
    }));
  };

  const formatCurrency = (amount: number, currency = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);

  return (
    <div className="space-y-6 p-6 bg-white rounded-xl shadow-sm border border-gray-100 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Product Information */}
      <div className="flex flex-col md:flex-row gap-6">
        <img src={product.image} alt={product.title} className="w-full md:w-48 h-48 object-cover rounded-lg border border-gray-200" />
        <div className="flex-1 space-y-3">
          <h2 className="text-2xl font-bold text-gray-900">{product.title}</h2>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
            CJ ID: {product.id}
          </span>
          <p className="text-sm text-gray-500">Category: {product.category}</p>
          <div className="flex flex-wrap gap-4 text-sm font-medium text-gray-700">
            <span>Variants: {variants.length}</span>
            <span>•</span>
            <span>Market: {research.market} ({research.currency})</span>
          </div>
        </div>
      </div>

      {/* Market Research & Config Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="border border-gray-100 rounded-lg p-4">
          <h3 className="text-base font-semibold flex items-center gap-2 mb-3">
            <RefreshCw className="w-4 h-4 text-blue-600" /> Market Research
          </h3>
          <div className="space-y-3 text-sm">
            {research.confidence === 'none' ? (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-800 flex gap-2">
                <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                <span>Reliable retail data not found. Using margin-based pricing only.</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between"><span className="text-gray-600">Comparable Range:</span><span className="font-semibold">{formatCurrency(research.minPrice, research.currency)} – {formatCurrency(research.maxPrice, research.currency)}</span></div>
                <div className="flex justify-between"><span className="text-gray-600">Market Average:</span><span className="font-semibold text-blue-700">{formatCurrency(research.avgPrice, research.currency)}</span></div>
                <div className="flex justify-between">
                  <span className="text-gray-600">Confidence:</span>
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${research.confidence === 'high' ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-800'} capitalize`}>
                    {research.confidence}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="border border-gray-100 rounded-lg p-4">
          <h3 className="text-base font-semibold mb-3">Pricing Configuration</h3>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between"><span className="text-gray-600">Target Gross Margin:</span><span className="font-semibold">{(config.targetGrossMargin * 100).toFixed(0)}%</span></div>
            <div className="flex justify-between"><span className="text-gray-600">Minimum Gross Margin:</span><span className="font-semibold text-red-600">{(config.minGrossMargin * 100).toFixed(0)}%</span></div>
            <div className="flex justify-between"><span className="text-gray-600">Price Ending Rule:</span><span className="font-semibold">{config.priceEndingRule}</span></div>
            <div className="flex justify-between"><span className="text-gray-600">Positioning:</span><span className="font-semibold capitalize">{config.marketPositioning}</span></div>
          </div>
        </div>
      </div>

      {/* Variant Pricing Table */}
      <div className="border border-gray-100 rounded-lg">
        <div className="p-4 border-b border-gray-100 flex flex-row items-center justify-between">
          <h3 className="text-base font-semibold">Variant Pricing</h3>
          <div className="flex gap-2">
            <button 
              onClick={() => setVariants(initialVariants)}
              className="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
            >
              Reset to Recommended
            </button>
            <button 
              onClick={async () => { setIsRecalculating(true); await onRecalculate(); setIsRecalculating(false); }} 
              disabled={isRecalculating}
              className="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 flex items-center"
            >
              {isRecalculating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Recalculate
            </button>
          </div>
        </div>
        <div className="p-4 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-gray-500 uppercase bg-gray-50 border-b">
              <tr>
                <th className="px-4 py-3">Variant</th>
                <th className="px-4 py-3">CJ Cost</th>
                <th className="px-4 py-3">Landed Cost</th>
                <th className="px-4 py-3">Min Profitable</th>
                <th className="px-4 py-3">Selling Price</th>
                <th className="px-4 py-3">Exp. Profit</th>
                <th className="px-4 py-3">Margin</th>
                <th className="px-4 py-3">Stock</th>
              </tr>
            </thead>
            <tbody>
              {variants.map((v: VariantPricing) => (
                <tr key={v.variantId} className="border-b hover:bg-gray-50/50 transition-colors">
                  <td className="px-4 py-3 font-medium text-gray-900">
                    {v.variantName}
                    <div className="text-xs text-gray-500">{v.variantSku}</div>
                  </td>
                  <td className="px-4 py-3">{formatCurrency(v.cjCostUsd)}</td>
                  <td className="px-4 py-3">{formatCurrency(v.landedCost)}</td>
                  <td className="px-4 py-3 text-gray-600">{formatCurrency(v.minProfitablePrice)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <input 
                        type="number" 
                        step="0.01" 
                        value={v.recommendedSellingPrice} 
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => handlePriceChange(v.variantId, e.target.value)} // FIXED: Explicit type
                        className={`w-24 h-8 px-2 text-sm border rounded-md focus:outline-none focus:ring-2 ${v.overrideMargin ? 'border-red-300 focus:ring-red-500' : 'border-green-300 focus:ring-green-500'}`} 
                      />
                      {v.overrideMargin && <AlertTriangle className="h-4 w-4 text-red-500" />}
                    </div>
                  </td>
                  <td className={`px-4 py-3 font-semibold ${v.expectedProfit > 0 ? 'text-green-600' : 'text-red-600'}`}>{formatCurrency(v.expectedProfit)}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${v.expectedMarginPct >= (config.minGrossMargin * 100) ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                      {v.expectedMarginPct.toFixed(1)}%
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{v.stock}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {variants.some((v: VariantPricing) => v.warning) && (
            <div className="mt-4 p-3 bg-yellow-50 border border-yellow-200 rounded-md text-yellow-800 flex gap-2">
              <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <span>Some variants have pricing warnings. Review the margin and adjust prices or enable override before importing.</span>
            </div>
          )}
        </div>
      </div>

      {/* Action Bar */}
      <div className="flex justify-end gap-4 pt-4 border-t border-gray-100">
        <button 
          onClick={() => window.history.back()} 
          className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
        >
          Cancel
        </button>
        <button 
          onClick={async () => { setIsImporting(true); await onImport(variants); setIsImporting(false); }} 
          disabled={isImporting || variants.some((v: VariantPricing) => v.recommendedSellingPrice <= 0)} 
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 border border-transparent rounded-md hover:bg-blue-700 disabled:opacity-50 flex items-center shadow-sm transition-all"
        >
          {isImporting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          <CheckCircle className="mr-2 h-4 w-4" /> Import Product
        </button>
      </div>
    </div>
  );
}