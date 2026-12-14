import { describe, it, expect } from 'vitest';
import {
  calculateVariantPricing, applyPriceEndingWithFloor, minimumRequiredPrice,
  validateApprovedPrice, verifyVariantSubmission, normalizePricingConfig,
  DEFAULT_PRICING_CONFIG, type ResearchData,
} from '@/lib/dropshipping/advanced-pricing';

const cfg = { ...DEFAULT_PRICING_CONFIG };
const v = (cost: number, ship: number | null, id = 'V1') => ({ variantId: id, variantSku: 'S-' + id, variantName: id, cjCostUsd: cost, shippingUsd: ship, stock: 5 });
const okResearch = (avg: number, currency = 'USD'): ResearchData => ({ minPrice: avg * 0.8, maxPrice: avg * 1.2, avgPrice: avg, sources: ['https://realshop.com/p'], confidence: 'high', timestamp: new Date().toISOString(), market: 'US', currency, status: 'ok' });

describe('universal 1.58 per-variant pricing', () => {
  it('applies 1.58 to supplier cost (USD)', () => {
    expect(calculateVariantPricing(v(5, 3), null, cfg, 1, 'USD').recommendedSellingPrice).toBe(7.9);
    expect(calculateVariantPricing(v(8, 3), null, cfg, 1, 'USD').recommendedSellingPrice).toBe(12.64);
    expect(calculateVariantPricing(v(20, 3), null, cfg, 1, 'USD').recommendedSellingPrice).toBe(31.6);
  });
  it('shipping NEVER changes the product price', () => {
    const a = calculateVariantPricing(v(5, 3), null, cfg, 1, 'USD');
    const b = calculateVariantPricing(v(5, 6), null, cfg, 1, 'USD');
    expect(a.recommendedSellingPrice).toBe(b.recommendedSellingPrice);
    expect(a.supplierCostStore).toBe(5);
  });
  it('converts to store currency after multiplier', () => {
    const r = calculateVariantPricing(v(5, 3), null, cfg, 1500, 'NGN');
    expect(r.recommendedSellingPrice).toBe(11850);
    expect(r.supplierCostStore).toBe(7500);
  });
  it('research is intelligence only, never overrides the formula', () => {
    const r = calculateVariantPricing(v(5, 3), okResearch(1000), cfg, 1, 'USD');
    expect(r.recommendedSellingPrice).toBe(7.9);
  });
  it('no .99 endings', () => {
    const r = calculateVariantPricing(v(10, 0), null, cfg, 1, 'USD');
    expect(r.recommendedSellingPrice).toBe(15.8);
  });
  it('missing FX never prices at 1.0', () => {
    expect(calculateVariantPricing(v(5, 3), null, cfg, null, 'NGN').status).toBe('fx_unavailable');
  });
  it('invalid cost flagged', () => {
    expect(calculateVariantPricing(v(0, 3), null, cfg, 1, 'USD').status).toBe('invalid_cost');
  });
});

describe('approved price validation (product cost only)', () => {
  it('accepts price at or above the 1.2x floor', () => { expect(validateApprovedPrice(20, 8, cfg).ok).toBe(true); expect(validateApprovedPrice(9.6, 8, cfg).ok).toBe(true); });
  it('rejects below cost', () => { expect(validateApprovedPrice(7, 8, cfg).ok).toBe(false); });
  it('rejects zero/negative/NaN', () => {
    expect(validateApprovedPrice(0, 8, cfg).ok).toBe(false);
    expect(validateApprovedPrice(-3, 8, cfg).ok).toBe(false);
    expect(validateApprovedPrice('abc', 8, cfg).ok).toBe(false);
  });
  it('config sanitisation clamps', () => {
    const c = normalizePricingConfig({ target_gross_margin: 1.5, min_gross_margin: -2, min_profit_amount: -5 });
    expect(c.targetGrossMargin).toBeLessThanOrEqual(0.95);
    expect(c.minGrossMargin).toBeGreaterThanOrEqual(0);
  });
});

describe('pure helpers unchanged', () => {
  it('ending rounds up never below floor', () => {
    expect(applyPriceEndingWithFloor(13.0, '.99', 12.99)).toBe(13.99);
    expect(applyPriceEndingWithFloor(12.5, '.00', 12.5)).toBe(13);
  });
  it('minimumRequiredPrice on product cost', () => {
    expect(minimumRequiredPrice(8, { ...cfg, minGrossMargin: 0.2 })).toBe(10);
  });
});

describe('variant submission verification', () => {
  const variants = [ { vid: 'V1', sku: 'S1', priceUSD: 5, variantKey: 'Black' }, { vid: 'V2', sku: 'S2', priceUSD: 8, variantKey: 'White' } ];
  it('accepts complete per-variant', () => { expect(verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15, V2: 21 }, variantSkus: { V1: 'S1', V2: 'S2' } }).ok).toBe(true); });
  it('rejects unknown vid', () => { expect(verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15, V2: 21, VX: 9 } }).ok).toBe(false); });
  it('rejects missing price', () => { expect(verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15 } }).ok).toBe(false); });
  it('rejects bad SKU', () => { expect(verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15, V2: 21 }, variantSkus: { V1: 'WRONG', V2: 'S2' } }).ok).toBe(false); });
  it('rejects zero cost', () => { expect(verifyVariantSubmission([{ vid: 'V1', sku: 'S1', priceUSD: 0 }], { mode: 'uniform', uniformPrice: 20 }).ok).toBe(false); });
});
