'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Loader2, RefreshCw, CheckCircle, AlertTriangle } from 'lucide-react';

// Assume types are imported from '@/lib/dropshipping/advanced-pricing'
interface VariantPricing {
  variantId: string; variantSku: string; variantName: string;
  cjCostUsd: number; shippingAllocation: number; landedCost: number;
  minProfitablePrice: number; recommendedSellingPrice: number;
  expectedProfit: number; expectedMarginPct: number; stock: number;
  warning?: string; overrideMargin?: boolean;
}

export function CjProductPricingReview({ product, research, config, variants: initialVariants, onImport, onRecalculate }: any) {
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
          <Badge variant="secondary" className="bg-blue-50 text-blue-700 border-blue-200 font-medium">CJ ID: {product.id}</Badge>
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
        <Card className="border-gray-100">
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><RefreshCw className="w-4 h-4 text-blue-600" /> Market Research</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {research.confidence === 'none' ? (
              <Alert variant="destructive" className="bg-red-50 border-red-200 text-red-800">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>Reliable retail data not found. Using margin-based pricing only.</AlertDescription>
              </Alert>
            ) : (
              <>
                <div className="flex justify-between"><span className="text-gray-600">Comparable Range:</span><span className="font-semibold">{formatCurrency(research.minPrice, research.currency)} – {formatCurrency(research.maxPrice, research.currency)}</span></div>
                <div className="flex justify-between"><span className="text-gray-600">Market Average:</span><span className="font-semibold text-blue-700">{formatCurrency(research.avgPrice, research.currency)}</span></div>
                <div className="flex justify-between"><span className="text-gray-600">Confidence:</span><Badge variant={research.confidence === 'high' ? 'default' : 'secondary'} className="capitalize">{research.confidence}</Badge></div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="border-gray-100">
          <CardHeader><CardTitle className="text-base">Pricing Configuration</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between"><span className="text-gray-600">Target Gross Margin:</span><span className="font-semibold">{(config.targetGrossMargin * 100).toFixed(0)}%</span></div>
            <div className="flex justify-between"><span className="text-gray-600">Minimum Gross Margin:</span><span className="font-semibold text-red-600">{(config.minGrossMargin * 100).toFixed(0)}%</span></div>
            <div className="flex justify-between"><span className="text-gray-600">Price Ending Rule:</span><span className="font-semibold">{config.priceEndingRule}</span></div>
            <div className="flex justify-between"><span className="text-gray-600">Positioning:</span><span className="font-semibold capitalize">{config.marketPositioning}</span></div>
          </CardContent>
        </Card>
      </div>

      {/* Variant Pricing Table */}
      <Card className="border-gray-100">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Variant Pricing</CardTitle>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setVariants(initialVariants)}>Reset to Recommended</Button>
            <Button variant="outline" size="sm" onClick={async () => { setIsRecalculating(true); await onRecalculate(); setIsRecalculating(false); }} disabled={isRecalculating}>
              {isRecalculating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Recalculate
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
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
                    <td className="px-4 py-3 font-medium text-gray-900">{v.variantName}<div className="text-xs text-gray-500">{v.variantSku}</div></td>
                    <td className="px-4 py-3">{formatCurrency(v.cjCostUsd)}</td>
                    <td className="px-4 py-3">{formatCurrency(v.landedCost)}</td>
                    <td className="px-4 py-3 text-gray-600">{formatCurrency(v.minProfitablePrice)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Input type="number" step="0.01" value={v.recommendedSellingPrice} onChange={(e) => handlePriceChange(v.variantId, e.target.value)} className={`w-24 h-8 ${v.overrideMargin ? 'border-red-300 focus-visible:ring-red-500' : 'border-green-300 focus-visible:ring-green-500'}`} />
                        {v.overrideMargin && <AlertTriangle className="h-4 w-4 text-red-500" />}
                      </div>
                    </td>
                    <td className={`px-4 py-3 font-semibold ${v.expectedProfit > 0 ? 'text-green-600' : 'text-red-600'}`}>{formatCurrency(v.expectedProfit)}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${v.expectedMarginPct >= (config.minGrossMargin * 100) ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>{v.expectedMarginPct.toFixed(1)}%</span>
                    </td>
                    <td className="px-4 py-3 text-gray-600">{v.stock}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {variants.some((v: VariantPricing) => v.warning) && (
            <Alert className="mt-4 bg-yellow-50 border-yellow-200 text-yellow-800">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>Some variants have pricing warnings. Review the margin and adjust prices or enable override before importing.</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Action Bar */}
      <div className="flex justify-end gap-4 pt-4 border-t">
        <Button variant="outline" onClick={() => window.history.back()}>Cancel</Button>
        <Button onClick={async () => { setIsImporting(true); await onImport(variants); setIsImporting(false); }} disabled={isImporting || variants.some((v: VariantPricing) => v.recommendedSellingPrice <= 0)} className="bg-blue-600 hover:bg-blue-700 text-white px-6 shadow-sm transition-all">
          {isImporting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          <CheckCircle className="mr-2 h-4 w-4" /> Import Product
        </Button>
      </div>
    </div>
  );
}