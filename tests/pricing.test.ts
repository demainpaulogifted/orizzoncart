import { describe, it, expect } from 'vitest';
import { parseCjPrice, normalizeCjVariants, resolveVariantPricing, computeVariantMargin, validateStoreLocale, resolveCheckoutVariant, computeItemCostSnapshot } from '@/lib/dropshipping/pricing';

describe('CJ price parsing', () => {
  it('numeric prices', () => { expect(parseCjPrice(14.26)?.costUSD).toBe(14.26); expect(parseCjPrice('9.50')?.costUSD).toBe(9.5); });
  it('range prices use conservative upper bound and are flagged', () => {
    const p = parseCjPrice('12.50-14.20');
    expect(p?.costUSD).toBe(14.2); expect(p?.isRange).toBe(true); expect(p?.minUSD).toBe(12.5);
  });
  it('invalid/zero costs rejected - never $0.00 as verified', () => {
    expect(parseCjPrice(0)).toBeNull(); expect(parseCjPrice('abc')).toBeNull(); expect(parseCjPrice('')).toBeNull();
  });
});

describe('variant normalization', () => {
  it('handles stanProducts and canonical variants styles', () => {
    const a = normalizeCjVariants({ id: 'P1', stanProducts: [{ id: 'V1', pid: 'P1', sku: 'S1', nameen: 'Black', variantkey: 'Black', sellprice: 14.26, totalInventory: 7 }] });
    expect(a[0]).toMatchObject({ vid: 'V1', priceUSD: 14.26, inventory: 7 });
    const b = normalizeCjVariants({ pid: 'P1', variants: [{ vid: 'V2', variantSku: 'S2', variantKey: 'Red', variantSellPrice: '10.00-12.00', inventories: [{ countryCode: 'US', totalInventory: 3 }] }] });
    expect(b[0].priceUSD).toBe(12); expect(b[0].countryCode).toBe('US'); expect(b[0].inventory).toBe(3);
  });
  it('verified inventory map overrides detail inventory', () => {
    const v = normalizeCjVariants({ stanProducts: [{ id: 'V1', sellprice: 5, totalInventory: 999 }] }, null, new Map([['V1', 4]]));
    expect(v[0].inventory).toBe(4);
  });
});

describe('pricing modes', () => {
  const variants = normalizeCjVariants({ stanProducts: [{ id: 'V1', sellprice: 10 }, { id: 'V2', sellprice: 20 }] });
  it('uniform mode prices every variant', () => {
    const r = resolveVariantPricing(variants, { mode: 'uniform', uniformPrice: 30 });
    expect('variants' in r && r.variants.every((v) => v.sellingPrice === 30)).toBe(true);
  });
  it('per-variant mode requires every price', () => {
    const bad = resolveVariantPricing(variants, { mode: 'per-variant', variantPrices: { V1: 25 } });
    expect('error' in bad).toBe(true);
    const good = resolveVariantPricing(variants, { mode: 'per-variant', variantPrices: { V1: 25, V2: 45 } });
    expect('variants' in good && good.variants[1].sellingPrice).toBe(45);
  });
  it('invalid uniform price rejected', () => { expect('error' in resolveVariantPricing(variants, { mode: 'uniform', uniformPrice: 0 })).toBe(true); });
});

describe('margins (per variant, never cheapest-only)', () => {
  it('USD store: 14.26 cost, 20 price', () => { const m = computeVariantMargin(20, 14.26, 1); expect(m.status).toBe('ok'); expect(m.margin).toBe(5.74); });
  it('NGN store with rate', () => { const m = computeVariantMargin(30000, 14.26, 1500); expect(m.costStore).toBe(21390); expect(m.status).toBe('ok'); });
  it('zero and negative margins flagged as loss', () => {
    expect(computeVariantMargin(14.26, 14.26, 1).status).toBe('loss');
    expect(computeVariantMargin(10, 14.26, 1).status).toBe('loss');
  });
  it('missing FX -> unknown, never fabricated', () => { expect(computeVariantMargin(20, 14.26, null).status).toBe('unknown'); });
});

describe('store locale validation', () => {
  it.each(['USD', 'NGN', 'GBP', 'CAD', 'MXN'])('accepts %s', (c) => {
    expect(validateStoreLocale({ currency_code: c, country_code: 'US' })).toMatchObject({ currency: c });
  });
  it('rejects missing currency - no silent NGN default', () => { expect('error' in validateStoreLocale({ country_code: 'NG' })).toBe(true); });
  it('rejects invalid codes', () => { expect('error' in validateStoreLocale({ currency_code: 'ng', country_code: 'NG' })).toBe(true); });
});

describe('checkout variant + cost snapshots', () => {
  const cj = { supplier: 'cj', variants: [{ vid: 'V1', sellingPrice: 20, priceUSD: 14.26 }, { vid: 'V2', sellingPrice: 25, priceUSD: 18 }] };
  it('CJ item without a matching variant is blocked', () => { expect(resolveCheckoutVariant(cj, {}).error).toBeTruthy(); });
  it('single-variant product auto-resolves', () => { expect(resolveCheckoutVariant({ supplier: 'cj', variants: [{ vid: 'V1' }] }, {}).variant?.vid).toBe('V1'); });
  it('line cost snapshot converts unit x qty at recorded rate', () => {
    const s = computeItemCostSnapshot(14.26, 2, 1500);
    expect(s.lineCostUSD).toBe(28.52); expect(s.lineCostStore).toBe(42780);
  });
  it('missing FX leaves store cost null (unresolved), USD preserved', () => {
    const s = computeItemCostSnapshot(14.26, 1, null);
    expect(s.lineCostUSD).toBe(14.26); expect(s.lineCostStore).toBeNull();
  });
});
