import { describe, it, expect } from 'vitest';
import {
  calculateVariantPricing, applyPriceEndingWithFloor, minimumRequiredPrice,
  validateApprovedPrice, verifyVariantSubmission, normalizePricingConfig,
  DEFAULT_PRICING_CONFIG, type ResearchData,
} from '@/lib/dropshipping/advanced-pricing';

const cfg = { ...DEFAULT_PRICING_CONFIG };
const v = (cost: number, ship: number | null, id = 'V1') => ({ variantId: id, variantSku: `S-${id}`, variantName: id, cjCostUsd: cost, shippingUsd: ship, stock: 5 });
const okResearch = (avg: number, currency = 'USD'): ResearchData => ({ minPrice: avg * 0.8, maxPrice: avg * 1.2, avgPrice: avg, sources: ['https://realshop.com/p'], confidence: 'high', timestamp: new Date().toISOString(), market: 'US', currency, status: 'ok' });

describe('per-variant automatic pricing', () => {
  it('two variants with different costs get different prices', () => {
    const a = calculateVariantPricing(v(5, 3, 'V1'), null, cfg, 1, 'USD');
    const b = calculateVariantPricing(v(8, 3, 'V2'), null, cfg, 1, 'USD');
    expect(a.recommendedSellingPrice).toBe(14.99);
    expect(b.recommendedSellingPrice).toBe(20.99);
    expect(a.recommendedSellingPrice).not.toBe(b.recommendedSellingPrice);
  });
  it('different shipping changes landed cost and price', () => {
    const a = calculateVariantPricing(v(5, 3), null, cfg, 1, 'USD');
    const b = calculateVariantPricing(v(5, 6), null, cfg, 1, 'USD');
    expect(a.landedCost).toBe(8); expect(b.landedCost).toBe(11);
    expect(b.recommendedSellingPrice!).toBeGreaterThan(a.recommendedSellingPrice!);
  });
  it.each([['USD', 1], ['GBP', 0.79], ['CAD', 1.37], ['MXN', 17.1], ['NGN', 1500]])('%s store converts consistently', (cur, rate) => {
    const r = calculateVariantPricing(v(5, 3), null, cfg, rate as number, cur as string);
    expect(r.currency).toBe(cur);
    expect(r.supplierCostStore).toBeCloseTo(Math.round(5 * (rate as number) * 100) / 100, 2);
    expect(r.landedCost).toBeCloseTo(Math.round(8 * (rate as number) * 100) / 100, 1);
    expect(r.expectedMarginPct!).toBeGreaterThanOrEqual(cfg.minGrossMargin * 100);
    expect(r.recommendedSellingPrice!).toBeGreaterThan(r.landedCost!);
  });
  it('missing shipping is marked unavailable, never $5 or zero silently', () => {
    const r = calculateVariantPricing(v(5, null), null, cfg, 1, 'USD');
    expect(r.shippingStatus).toBe('unavailable');
    expect(r.shippingUsd).toBeNull();
    expect(r.landedCostComplete).toBe(false);
    expect(r.warning).toMatch(/Shipping unavailable/);
    expect(r.landedCost).toBe(5);
  });
  it('missing FX never prices at rate 1.0', () => {
    const r = calculateVariantPricing(v(5, 3), null, cfg, null, 'NGN');
    expect(r.status).toBe('fx_unavailable');
    expect(r.recommendedSellingPrice).toBeNull();
  });
  it('target gross margin formula', () => {
    const r = calculateVariantPricing(v(8, 2), null, { ...cfg, priceEndingRule: 'none' }, 1, 'USD');
    expect(r.recommendedSellingPrice).toBeCloseTo(10 / (1 - 0.45), 1);
  });
  it('minimum gross margin enforced even when market price is low', () => {
    const r = calculateVariantPricing(v(10, 0), okResearch(13), { ...cfg, marketPositioning: 'budget' }, 1, 'USD');
    expect(r.recommendedSellingPrice!).toBeGreaterThanOrEqual(12.5);
    expect(r.expectedMarginPct!).toBeGreaterThanOrEqual(20);
  });
  it('minimum profit enforced', () => {
    const r = calculateVariantPricing(v(10, 0), okResearch(13), { ...cfg, minProfitAmount: 5, marketPositioning: 'budget' }, 1, 'USD');
    expect(r.expectedProfit!).toBeGreaterThanOrEqual(5);
  });
  it.each(['.99', '.95', '.00', 'none'] as const)('price ending %s never breaches minimum', (rule) => {
    const vcfg = { ...cfg, priceEndingRule: rule, marketPositioning: 'budget' as const };
    const r = calculateVariantPricing(v(10, 0), okResearch(13), vcfg, 1, 'USD');
    expect(r.recommendedSellingPrice!).toBeGreaterThanOrEqual(minimumRequiredPrice(r.landedCost!, vcfg));
    expect(r.expectedMarginPct!).toBeGreaterThanOrEqual(20);
  });
  it('ending rounds up, never below the required floor', () => {
    expect(applyPriceEndingWithFloor(13.0, '.99', 12.99)).toBe(13.99);
    expect(applyPriceEndingWithFloor(12.5, '.00', 12.5)).toBe(13);
    expect(applyPriceEndingWithFloor(14.99, '.99', 10)).toBe(14.99);
  });
  it('market average is used in store currency directly (never divided by FX)', () => {
    const r = calculateVariantPricing(v(5, 3), okResearch(30, 'USD'), { ...cfg, marketPositioning: 'premium', priceEndingRule: 'none' }, 1, 'USD');
    expect(r.recommendedSellingPrice).toBeCloseTo(33, 1);
  });
  it('research with confidence none never influences price', () => {
    const none: ResearchData = { minPrice: null, maxPrice: null, avgPrice: null, sources: [], confidence: 'none', timestamp: '', market: 'US', currency: 'USD', status: 'research_unavailable' };
    const r = calculateVariantPricing(v(5, 3), none, cfg, 1, 'USD');
    expect(r.recommendedSellingPrice).toBe(14.99);
  });
});

describe('approved price validation (server-side rules)', () => {
  it('accepts a valid manual override', () => {
    expect(validateApprovedPrice(20, 8, cfg).ok).toBe(true);
  });
  it('rejects below-minimum overrides', () => {
    const r = validateApprovedPrice(9, 8, cfg);
    expect(r.ok).toBe(false); expect(r.minRequired).toBe(10);
  });
  it('rejects zero, negative, NaN', () => {
    expect(validateApprovedPrice(0, 8, cfg).ok).toBe(false);
    expect(validateApprovedPrice(-3, 8, cfg).ok).toBe(false);
    expect(validateApprovedPrice('abc', 8, cfg).ok).toBe(false);
  });
  it('config sanitisation clamps dangerous values', () => {
    const c = normalizePricingConfig({ target_gross_margin: 1.5, min_gross_margin: -2, min_profit_amount: -5 });
    expect(c.targetGrossMargin).toBeLessThanOrEqual(0.95);
    expect(c.minGrossMargin).toBeGreaterThanOrEqual(0);
    expect(c.minProfitAmount).toBeGreaterThanOrEqual(0);
  });
});

describe('variant submission verification', () => {
  const variants = [
    { vid: 'V1', sku: 'S1', priceUSD: 5, variantKey: 'Black' },
    { vid: 'V2', sku: 'S2', priceUSD: 8, variantKey: 'White' },
  ];
  it('accepts complete per-variant submission', () => {
    expect(verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 14.99, V2: 20.99 }, variantSkus: { V1: 'S1', V2: 'S2' } }).ok).toBe(true);
  });
  it('rejects unknown CJ variant ID', () => {
    const r = verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15, V2: 21, VX: 9 } });
    expect(r.ok).toBe(false);
  });
  it('rejects missing price', () => {
    expect(verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15 } }).ok).toBe(false);
  });
  it('rejects incorrect SKU', () => {
    const r = verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15, V2: 21 }, variantSkus: { V1: 'WRONG', V2: 'S2' } });
    expect(r.ok).toBe(false);
  });
  it('rejects variants without a verified CJ cost', () => {
    expect(verifyVariantSubmission([{ vid: 'V1', sku: 'S1', priceUSD: 0 }], { mode: 'uniform', uniformPrice: 20 }).ok).toBe(false);
  });
});
