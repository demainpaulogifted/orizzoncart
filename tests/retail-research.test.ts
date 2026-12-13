import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { researchRetailPrice, researchRetailPriceCached, readCachedResearch } from '@/lib/dropshipping/retail-research';

afterEach(() => { vi.unstubAllGlobals(); delete process.env.RETAIL_SEARCH_API_KEY; });

const input = { productTitle: 'Wireless Bluetooth Earbuds Pro', keywords: ['Electronics'], destinationCountry: 'US', currency: 'USD' };
const cachedInput = { ...input, cjProductId: 'CJP1' };

function serpResponse(results: any[], gl = 'us') {
  return { ok: true, json: async () => ({ search_parameters: { gl }, shopping_results: results }) };
}
const goodResult = (i: number) => ({ title: `Wireless Bluetooth Earbuds Pro ${i}`, price: `$${20 + i}.99`, extracted_price: 20 + i + 0.99, link: `https://realshop${i}.com/p` });

function fakeCacheAdmin(row: any) {
  const writes: any[] = [];
  const chain: any = {};
  for (const m of ['select', 'eq']) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: row });
  const admin: any = { from: (t: string) => t === 'retail_research_cache' ? { ...chain, upsert: async (r: any) => { writes.push(r); return { error: null }; } } : chain };
  return { admin, writes };
}

describe('retail research honesty', () => {
  it('missing API key -> research_unavailable, confidence none, no prices, no example.com', async () => {
    const r = await researchRetailPrice(input);
    expect(r.status).toBe('research_unavailable');
    expect(r.confidence).toBe('none');
    expect(r.minPrice).toBeNull(); expect(r.maxPrice).toBeNull(); expect(r.avgPrice).toBeNull();
    expect(r.sources).toEqual([]);
    expect(r.explanation).toMatch(/RETAIL_SEARCH_API_KEY/);
  });
  it('empty API key behaves the same', async () => {
    process.env.RETAIL_SEARCH_API_KEY = '   ';
    expect((await researchRetailPrice(input)).status).toBe('research_unavailable');
  });
  it('real comparable results -> ok with real sources', async () => {
    process.env.RETAIL_SEARCH_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn(async () => serpResponse([1, 2, 3, 4, 5].map(goodResult))));
    const r = await researchRetailPrice(input);
    expect(r.status).toBe('ok'); expect(r.confidence).toBe('high');
    expect(r.avgPrice!).toBeGreaterThan(0);
    expect(r.sources.every((s) => !s.includes('example.com'))).toBe(true);
  });
  it('wrong destination market in provider echo -> invalid_results, no prices', async () => {
    process.env.RETAIL_SEARCH_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn(async () => serpResponse([1, 2, 3].map(goodResult), 'ng')));
    const r = await researchRetailPrice(input);
    expect(r.status).toBe('invalid_results'); expect(r.confidence).toBe('none'); expect(r.avgPrice).toBeNull();
  });
  it('accessory-only and unrelated results are rejected', async () => {
    process.env.RETAIL_SEARCH_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn(async () => serpResponse([
      { title: 'Case for Wireless Bluetooth Earbuds', price: '$3.99', extracted_price: 3.99, link: 'https://shop.com/case' },
      { title: 'Garden Hose Connector', price: '$9.99', extracted_price: 9.99, link: 'https://shop.com/hose' },
      { title: 'Fake', price: '$5', extracted_price: 5, link: 'https://example.com/fake' },
    ])));
    const r = await researchRetailPrice(input);
    expect(r.confidence).toBe('none'); expect(r.avgPrice).toBeNull();
  });
  it('market/currency mismatch refused (NG prices never used for US)', async () => {
    process.env.RETAIL_SEARCH_API_KEY = 'test-key';
    const r = await researchRetailPrice({ ...input, destinationCountry: 'NG', currency: 'USD' });
    expect(r.status).toBe('invalid_results');
  });
  it('provider failure -> error, never medium confidence', async () => {
    process.env.RETAIL_SEARCH_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    const r = await researchRetailPrice(input);
    expect(r.status).toBe('error'); expect(r.confidence).toBe('none');
  });
});

describe('retail_research_cache (existing table)', () => {
  const freshRow = {
    product_title: input.productTitle, cj_product_id: 'CJP1', destination_country: 'US', currency_code: 'USD',
    min_price: 20, max_price: 30, avg_price: 25, sources: ['https://realshop.com/p'], confidence: 'high',
    status: 'ok', comparable_count: 5, researched_at: new Date().toISOString(),
  };
  it('fresh matching cache hit is reused without network', async () => {
    const { admin } = fakeCacheAdmin(freshRow);
    const spy = vi.fn(); vi.stubGlobal('fetch', spy);
    const r = await researchRetailPriceCached(admin, cachedInput);
    expect(r.cacheHit).toBe(true); expect(r.avgPrice).toBe(25); expect(spy).not.toHaveBeenCalled();
  });
  it('stale cache is ignored and refreshed', async () => {
    process.env.RETAIL_SEARCH_API_KEY = 'test-key';
    const stale = { ...freshRow, researched_at: new Date(Date.now() - 100 * 3600e3).toISOString() };
    const { admin, writes } = fakeCacheAdmin(stale);
    vi.stubGlobal('fetch', vi.fn(async () => serpResponse([1, 2, 3, 4, 5].map(goodResult))));
    const r = await researchRetailPriceCached(admin, cachedInput);
    expect(r.cacheHit).toBeUndefined(); expect(r.status).toBe('ok');
    expect(writes.length).toBe(1); expect(writes[0].cj_product_id).toBe('CJP1');
  });
  it('cache row for a different CJ product is rejected', async () => {
    const { admin } = fakeCacheAdmin({ ...freshRow, cj_product_id: 'OTHER' });
    expect(await readCachedResearch(admin, cachedInput)).toBeNull();
  });
  it('unavailable research is never cached', async () => {
    const { admin, writes } = fakeCacheAdmin(null);
    const r = await researchRetailPriceCached(admin, cachedInput);
    expect(r.status).toBe('research_unavailable'); expect(writes.length).toBe(0);
  });
});
