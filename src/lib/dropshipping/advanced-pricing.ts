/**
 * Deterministic per-variant pricing engine (store currency).
 * No hardcoded FX. No fabricated shipping. Price endings never breach minimums.
 */
import { round2 } from '@/lib/currency/exchange-rate';

export interface PricingConfig {
  targetGrossMargin: number;
  minGrossMargin: number;
  fixedMarkup: number;
  minProfitAmount: number;
  priceEndingRule: '.99' | '.95' | '.00' | 'none';
  marketPositioning: 'budget' | 'competitive' | 'premium';
}

export const DEFAULT_PRICING_CONFIG: PricingConfig = {
  targetGrossMargin: 0.45, minGrossMargin: 0.20, fixedMarkup: 0,
  minProfitAmount: 2.00, priceEndingRule: '.99', marketPositioning: 'competitive',
};

export type ResearchStatus = 'ok' | 'research_unavailable' | 'no_results' | 'invalid_results' | 'error';

export interface ResearchData {
  minPrice: number | null; maxPrice: number | null; avgPrice: number | null;
  sources: string[]; confidence: 'high' | 'medium' | 'low' | 'none';
  timestamp: string; market: string; currency: string;
  status?: ResearchStatus; explanation?: string; comparableCount?: number; cacheHit?: boolean;
}

export interface VariantPricingInput {
  variantId: string; variantSku: string; variantName: string;
  cjCostUsd: number; shippingUsd: number | null; stock?: number;
}

export interface VariantPricingResult {
  variantId: string; variantSku: string; variantName: string;
  cjCostUsd: number; shippingUsd: number | null; shippingStatus: 'quoted' | 'unavailable';
  fxRate: number | null; currency: string;
  supplierCostStore: number | null; shippingCostStore: number | null;
  landedCost: number | null; landedCostComplete: boolean;
  minProfitablePrice: number | null; recommendedSellingPrice: number | null;
  expectedProfit: number | null; expectedMarginPct: number | null;
  stock: number; status: 'ok' | 'fx_unavailable' | 'invalid_cost'; warning?: string;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function normalizePricingConfig(row?: any): PricingConfig {
  const num = (v: any, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const rule = ['.99', '.95', '.00', 'none'].includes(row?.price_ending_rule) ? row.price_ending_rule : DEFAULT_PRICING_CONFIG.priceEndingRule;
  const pos = ['budget', 'competitive', 'premium'].includes(row?.market_positioning) ? row.market_positioning : DEFAULT_PRICING_CONFIG.marketPositioning;
  return {
    targetGrossMargin: clamp(num(row?.target_gross_margin, DEFAULT_PRICING_CONFIG.targetGrossMargin), 0, 0.95),
    minGrossMargin: clamp(num(row?.min_gross_margin, DEFAULT_PRICING_CONFIG.minGrossMargin), 0, 0.95),
    fixedMarkup: Math.max(0, num(row?.fixed_markup, 0)),
    minProfitAmount: Math.max(0, num(row?.min_profit_amount, DEFAULT_PRICING_CONFIG.minProfitAmount)),
    priceEndingRule: rule, marketPositioning: pos,
  };
}

/** Loads the merchant's own settings (ownership must already be verified by the caller). */
export async function loadMerchantPricingConfig(admin: any, merchantId: string, country: string, currency: string): Promise<PricingConfig> {
  try {
    const { data } = await admin.from('merchant_pricing_settings').select('*')
      .eq('merchant_id', merchantId).eq('country_code', country).eq('currency_code', currency).maybeSingle();
    return normalizePricingConfig(data);
  } catch { return { ...DEFAULT_PRICING_CONFIG }; }
}

/** Same conversion order everywhere: convert each USD component, round, then sum. */
export function landedCostStore(costUsd: number, shippingUsd: number | null, fxRate: number): number {
  return round2(round2(costUsd * fxRate) + (shippingUsd != null ? round2(shippingUsd * fxRate) : 0));
}

export function minimumRequiredPrice(landedCost: number, cfg: PricingConfig): number {
  const c = normalizePricingConfig({
    target_gross_margin: cfg.targetGrossMargin, min_gross_margin: cfg.minGrossMargin,
    fixed_markup: cfg.fixedMarkup, min_profit_amount: cfg.minProfitAmount,
    price_ending_rule: cfg.priceEndingRule, market_positioning: cfg.marketPositioning,
  });
  return Math.max(
    landedCost / (1 - c.minGrossMargin),
    landedCost + c.minProfitAmount,
    landedCost * (1 + c.fixedMarkup),
  );
}

const ENDINGS: Record<string, number> = { '.99': 0.99, '.95': 0.95, '.00': 0 };

/** Rounds UP to the configured ending; never below `floor`. */
export function applyPriceEndingWithFloor(price: number, rule: PricingConfig['priceEndingRule'], floor: number): number {
  const required = Math.max(price, floor);
  if (rule === 'none') return Math.ceil(required * 100 - 1e-9) / 100;
  const e = ENDINGS[rule] ?? 0;
  const base = Math.floor(required + 1e-9);
  let candidate = round2(base + e);
  if (candidate < required - 1e-9) candidate = round2(base + 1 + e);
  return candidate;
}

export function calculateVariantPricing(
  input: VariantPricingInput,
  research: ResearchData | null,
  config: PricingConfig,
  fxRate: number | null,
  currency: string,
): VariantPricingResult {
  const cfg = normalizePricingConfig({
    target_gross_margin: config.targetGrossMargin, min_gross_margin: config.minGrossMargin,
    fixed_markup: config.fixedMarkup, min_profit_amount: config.minProfitAmount,
    price_ending_rule: config.priceEndingRule, market_positioning: config.marketPositioning,
  });
  const base: VariantPricingResult = {
    variantId: input.variantId, variantSku: input.variantSku, variantName: input.variantName,
    cjCostUsd: round2(input.cjCostUsd), shippingUsd: input.shippingUsd != null ? round2(input.shippingUsd) : null,
    shippingStatus: input.shippingUsd != null ? 'quoted' : 'unavailable',
    fxRate, currency, supplierCostStore: null, shippingCostStore: null,
    landedCost: null, landedCostComplete: input.shippingUsd != null,
    minProfitablePrice: null, recommendedSellingPrice: null,
    expectedProfit: null, expectedMarginPct: null, stock: Math.max(0, Math.floor(input.stock ?? 0)),
    status: 'ok',
  };
  const warnings: string[] = [];
  if (!Number.isFinite(input.cjCostUsd) || input.cjCostUsd <= 0) {
    return { ...base, status: 'invalid_cost', warning: 'CJ did not return a valid supplier cost for this variant.' };
  }
  if (fxRate == null || !Number.isFinite(fxRate) || fxRate <= 0) {
    return { ...base, status: 'fx_unavailable', warning: 'Exchange rate unavailable — a store-currency price cannot be calculated.' };
  }
  if (input.shippingUsd == null) {
    warnings.push('Shipping unavailable for this variant. Landed cost covers product cost only; real freight is quoted at checkout. Verify before publishing.');
  }
  const supplierCostStore = round2(input.cjCostUsd * fxRate);
  const shippingCostStore = input.shippingUsd != null ? round2(input.shippingUsd * fxRate) : null;
  const landedCost = landedCostStore(input.cjCostUsd, input.shippingUsd, fxRate);
  const floor = minimumRequiredPrice(landedCost, cfg);
  let priceBase = Math.max(landedCost / (1 - cfg.targetGrossMargin), floor);

  const usable = research && research.confidence !== 'none' && research.avgPrice != null
    && research.currency === currency && (research.status == null || research.status === 'ok');
  if (usable && research!.avgPrice != null) {
    const factor = cfg.marketPositioning === 'budget' ? 0.9 : cfg.marketPositioning === 'premium' ? 1.1 : 0.95;
    priceBase = Math.max(floor, research!.avgPrice * factor);
    if (research!.avgPrice * factor < floor) {
      warnings.push('Market price is below your minimum profitable price; price raised to protect margin.');
    }
  }

  const finalPrice = applyPriceEndingWithFloor(priceBase, cfg.priceEndingRule, floor);
  const expectedProfit = round2(finalPrice - landedCost);
  const expectedMarginPct = finalPrice > 0 ? round2((expectedProfit / finalPrice) * 100) : 0;

  return {
    ...base, supplierCostStore, shippingCostStore, landedCost,
    minProfitablePrice: round2(floor), recommendedSellingPrice: finalPrice,
    expectedProfit, expectedMarginPct,
    warning: warnings.length ? warnings.join(' ') : undefined,
  };
}

/** Server-side validation of a merchant-approved price. No client override is honoured. */
export function validateApprovedPrice(price: unknown, landedCost: number, cfg: PricingConfig):
  { ok: boolean; reason?: string; marginPct?: number; profit?: number; minRequired: number } {
  const minRequired = round2(minimumRequiredPrice(landedCost, cfg));
  const p = Number(price);
  if (!Number.isFinite(p) || p <= 0) return { ok: false, reason: 'Price must be a positive number.', minRequired };
  if (p > 10_000_000) return { ok: false, reason: 'Price is unrealistically large.', minRequired };
  if (p < minRequired - 1e-9) {
    return { ok: false, reason: `Price ${p} is below the minimum required (${minRequired}) for margin/profit rules.`, minRequired };
  }
  const profit = round2(p - landedCost);
  const marginPct = round2((profit / p) * 100);
  return { ok: true, marginPct, profit, minRequired };
}

/** Verifies submitted variant IDs/SKUs against freshly fetched CJ variants. */
export function verifyVariantSubmission(
  variants: Array<{ vid: string; sku: string; priceUSD: number; variantKey?: string }>,
  pricing: any,
): { ok: true } | { ok: false; error: string } {
  for (const v of variants) {
    if (!(v.priceUSD > 0)) return { ok: false, error: `CJ did not return a valid supplier cost for ${v.variantKey || v.sku || v.vid}. Import blocked.` };
  }
  const mode = pricing?.mode === 'per-variant' ? 'per-variant' : 'uniform';
  if (mode === 'uniform') {
    const p = Number(pricing?.uniformPrice);
    if (!Number.isFinite(p) || p <= 0) return { ok: false, error: 'Enter a valid uniform selling price greater than zero.' };
    return { ok: true };
  }
  const map = pricing?.variantPrices || {};
  const vids = new Set(variants.map((v) => v.vid));
  const unknown = Object.keys(map).filter((k) => !vids.has(k));
  if (unknown.length) return { ok: false, error: `Unknown CJ variant ID(s): ${unknown.slice(0, 5).join(', ')}.` };
  const missing = variants.filter((v) => !Number.isFinite(Number(map[v.vid])) || Number(map[v.vid]) <= 0);
  if (missing.length) return { ok: false, error: `Set a valid selling price for: ${missing.slice(0, 8).map((v) => v.variantKey || v.sku || v.vid).join(', ')}.` };
  const skus = pricing?.variantSkus;
  if (skus && typeof skus === 'object') {
    for (const v of variants) {
      if (skus[v.vid] != null && String(skus[v.vid]) !== v.sku) {
        return { ok: false, error: `SKU mismatch for CJ variant ${v.vid}: expected "${v.sku}". Re-open the pricing review.` };
      }
    }
  }
  return { ok: true };
}
