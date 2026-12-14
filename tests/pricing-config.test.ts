import { describe, it, expect } from 'vitest';
import { CJ_PRICE_MULTIPLIER, recommendedSellingPriceUsd, recommendedSellingPriceStore } from '@/lib/pricing-config';

describe('Universal 1.58 pricing', () => {
  it('multiplier is 1.58', () => { expect(CJ_PRICE_MULTIPLIER).toBe(1.58); });
  it('USD examples', () => {
    expect(recommendedSellingPriceUsd(5)).toBe(7.9);
    expect(recommendedSellingPriceUsd(10)).toBe(15.8);
    expect(recommendedSellingPriceUsd(12)).toBe(18.96);
    expect(recommendedSellingPriceUsd(20)).toBe(31.6);
    expect(recommendedSellingPriceUsd(50)).toBe(79);
  });
  it('converts after multiplier', () => {
    expect(recommendedSellingPriceStore(10, 1500)).toBe(23700);
    expect(recommendedSellingPriceStore(5, 800)).toBe(6320);
  });
  it('rejects invalid cost', () => {
    expect(() => recommendedSellingPriceUsd(0)).toThrow();
    expect(() => recommendedSellingPriceUsd(-1)).toThrow();
  });
});
