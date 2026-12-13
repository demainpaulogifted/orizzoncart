import { describe, it, expect } from 'vitest';
import { buildResearchRequest, buildImportPayload } from '@/lib/dropshipping/pricing-contract';

describe('modal request contract', () => {
  it('research request sends only productId (no merchantId)', () => {
    const body = buildResearchRequest('  CJP1  ');
    expect(body).toEqual({ productId: 'CJP1' });
    expect(body).not.toHaveProperty('merchantId');
  });
  it('import payload carries per-variant prices and SKUs', () => {
    const payload = buildImportPayload({
      supplier: 'cj', productId: 'CJP1', publish: false,
      approved: [
        { variantId: 'V1', variantSku: 'S1', price: 14.99 },
        { variantId: 'V2', variantSku: 'S2', price: 20.99 },
      ],
    });
    expect(payload.supplier).toBe('cj');
    expect(payload.productId).toBe('CJP1');
    expect(payload.publish).toBe(false);
    expect(payload.pricing.mode).toBe('per-variant');
    expect(payload.pricing.variantPrices).toEqual({ V1: 14.99, V2: 20.99 });
    expect(payload.pricing.variantSkus).toEqual({ V1: 'S1', V2: 'S2' });
    expect(payload).not.toHaveProperty('merchantId');
  });
});
