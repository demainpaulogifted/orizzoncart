import { describe, it, expect } from 'vitest';
import { mergeVariantInventory, totalStock, shouldSyncDescription, variantAvailability, hasSufficientStock } from '@/lib/dropshipping/inventory';
import { resolveProductDescription } from '@/lib/products/description';

describe('variant inventory sync', () => {
  const variants = [
    { vid: 'V1', sellingPrice: 20, priceUSD: 10, inventory: 99 },
    { vid: 'V2', sellingPrice: 25, priceUSD: 12, inventory: 99 },
  ];
  it('counts factory+verified stock per variant and matches CJ VID', () => {
    const byVid = new Map([['V1', 7], ['V2', 0]]);
    const merged = mergeVariantInventory(variants, byVid);
    expect(merged[0].inventory).toBe(7);
    expect(merged[1].inventory).toBe(0);
  });
  it('preserves merchant selling price and supplier cost', () => {
    const merged = mergeVariantInventory(variants, new Map([['V1', 3], ['V2', 4]]));
    expect(merged[0].sellingPrice).toBe(20);
    expect(merged[1].priceUSD).toBe(12);
  });
  it('sets unavailable variants to zero and restores on replenish', () => {
    expect(mergeVariantInventory(variants, new Map([['V1', 0]]))[0].inventory).toBe(0);
    expect(mergeVariantInventory(variants, new Map([['V1', 12]]))[0].inventory).toBe(12);
  });
  it('parent is not out of stock when one variant is unavailable', () => {
    const merged = mergeVariantInventory(variants, new Map([['V1', 0], ['V2', 5]]));
    expect(totalStock(merged)).toBe(5);
    expect(totalStock(merged)).toBeGreaterThan(0);
  });
  it('missing variant in CJ response -> zero (never assume stock)', () => {
    expect(mergeVariantInventory(variants, new Map())[0].inventory).toBe(0);
  });
  it('stock sufficiency for checkout revalidation', () => {
    const byVid = new Map([['V1', 2]]);
    expect(hasSufficientStock(byVid, 'V1', 2)).toBe(true);
    expect(hasSufficientStock(byVid, 'V1', 3)).toBe(false);
    expect(hasSufficientStock(byVid, 'VX', 1)).toBe(false);
    expect(variantAvailability(byVid, 'V1')).toBe(2);
  });
});

describe('description sync policy + existing-product rendering', () => {
  it('preserves merchant-customized descriptions', () => {
    expect(shouldSyncDescription({ description_merchant_edited: true })).toBe(false);
    expect(shouldSyncDescription({})).toBe(true);
    expect(shouldSyncDescription(undefined)).toBe(true);
  });
  it('uses stored sanitized html when present', () => {
    const r = resolveProductDescription({ description_html: '<h2>Hi</h2><p>Body</p>', description: 'raw' });
    expect(r.html).toContain('<h2>Hi</h2>');
    expect(r.text).toContain('Body');
  });
  it('sanitizes legacy raw-HTML descriptions at render time (existing products)', () => {
    const r = resolveProductDescription({ description_html: null, description: '<p onclick="x()">Hello</p><script>bad()</script>', name: 'P' });
    expect(r.html).toContain('<p>Hello</p>');
    expect(r.html).not.toContain('onclick');
    expect(r.html).not.toContain('<script');
  });
  it('passes plain-text descriptions through without markup', () => {
    const r = resolveProductDescription({ description_html: null, description: 'Just text', name: 'P' });
    expect(r.html).toBeNull();
    expect(r.text).toBe('Just text');
  });
});
