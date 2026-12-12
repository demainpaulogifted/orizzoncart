import { round2 } from '@/lib/currency/exchange-rate';

export interface PricingConfig {
  targetGrossMargin: number;
  minGrossMargin: number;
  fixedMarkup: number;
  minProfitAmount: number;
  priceEndingRule: '.99' | '.95' | '.00' | 'none';
  marketPositioning: 'budget' | 'competitive' | 'premium';
}

export interface ResearchData {
  minPrice: number | null;
  maxPrice: number | null;
  avgPrice: number | null;
  sources: string[];
  confidence: 'high' | 'medium' | 'low' | 'none';
  timestamp: string;
  market: string;
  currency: string;
}

export interface VariantPricingResult {
  variantId: string;
  variantSku: string;
  variantName: string;
  cjCostUsd: number;
  shippingAllocation: number;
  landedCost: number;
  minProfitablePrice: number;
  recommendedSellingPrice: number;
  expectedProfit: number;
  expectedMarginPct: number;
  stock: number;
  warning?: string;
  overrideMargin?: boolean;
}

function applyPriceEnding(price: number, rule: PricingConfig['priceEndingRule']): number {
  if (rule === 'none') return round2(price);
  const floor = Math.floor(price);
  if (rule === '.99') return round2(floor + 0.99);
  if (rule === '.95') return round2(floor + 0.95);
  if (rule === '.00') return round2(floor);
  return round2(price);
}

export function calculateVariantPricing(
  cjCostUsd: number,
  shippingAllocationUsd: number,
  research: ResearchData | null,
  config: PricingConfig,
  fxRateToStoreCurrency: number = 1.0
): VariantPricingResult {
  const landedCost = round2(cjCostUsd + shippingAllocationUsd);
  
  // Selling Price = Landed Cost / (1 - Target Gross Margin)
  const marginDivisor = 1 - config.targetGrossMargin;
  const targetSellingPriceBase = marginDivisor > 0 ? landedCost / marginDivisor : landedCost * 2;
  
  const minProfitPrice = landedCost + config.minProfitAmount;
  const minProfitablePrice = round2(Math.max(targetSellingPriceBase, minProfitPrice, landedCost * (1 + config.fixedMarkup)));
  
  let recommendedPrice = minProfitablePrice;
  let warning: string | undefined;

  // Market-based pricing adjustment
  if (research && research.confidence !== 'none' && research.avgPrice != null) {
    const marketAvgInStoreCurrency = research.avgPrice / fxRateToStoreCurrency;
    
    if (config.marketPositioning === 'budget') recommendedPrice = Math.max(minProfitablePrice, marketAvgInStoreCurrency * 0.9);
    else if (config.marketPositioning === 'competitive') recommendedPrice = Math.max(minProfitablePrice, marketAvgInStoreCurrency * 0.95);
    else if (config.marketPositioning === 'premium') recommendedPrice = Math.max(minProfitablePrice, marketAvgInStoreCurrency * 1.1);

    if (recommendedPrice < minProfitablePrice) {
      warning = 'Market price is below minimum profitable price. Price overridden to protect margin.';
      recommendedPrice = minProfitablePrice;
    }
  }

  const finalPrice = applyPriceEnding(recommendedPrice, config.priceEndingRule);
  const expectedProfit = round2(finalPrice - landedCost);
  const expectedMarginPct = finalPrice > 0 ? round2((expectedProfit / finalPrice) * 100) : 0;

  if (expectedMarginPct < (config.minGrossMargin * 100)) {
    warning = (warning ? warning + ' ' : '') + `Margin (${expectedMarginPct}%) is below minimum configured (${config.minGrossMargin * 100}%).`;
  }

  return {
    variantId: '', variantSku: '', variantName: '',
    cjCostUsd: round2(cjCostUsd),
    shippingAllocation: round2(shippingAllocationUsd),
    landedCost,
    minProfitablePrice,
    recommendedSellingPrice: finalPrice,
    expectedProfit,
    expectedMarginPct,
    stock: 0,
    warning,
  };
}