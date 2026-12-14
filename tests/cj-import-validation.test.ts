import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'U1' } } }) } })) }));
vi.mock('@/lib/active-merchant', () => ({ getActiveMerchant: vi.fn(async () => ({ id: 'M1', user_id: 'U1', store_name: 'Store', country_code: 'US', currency_code: 'USD' })) }));
vi.mock('@/lib/products/description', () => ({ buildCjDescriptionHtml: () => ({ text: 'desc', html: '<p>desc</p>' }) }));
vi.mock('@/lib/dropshipping/retail-research', () => ({ readCachedResearch: vi.fn(async () => null) }));
vi.mock('@/lib/currency/exchange-rate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/currency/exchange-rate')>();
  return { ...actual, getExchangeRateSnapshot: vi.fn(async () => ({ base: 'USD', target: 'USD', rate: 1, provider: 'identity', fetched_at: new Date().toISOString(), provider_timestamp: null, reference: null })) };
});
vi.mock('@/lib/dropshipping/cj/server', () => ({
  getCJAccessToken: vi.fn(async () => 'token'),
  fetchCjProductDetail: vi.fn(async () => ({
    id: 'CJP1', nameen: 'Wireless Earbuds', category: 'Electronics', saleStatus: '3',
    newImgList: ['https://cj-cdn.test/a.jpg'],
    stanProducts: [
      { id: 'V1', pid: 'CJP1', sku: 'S1', nameen: 'Black', variantkey: 'Black', sellprice: 5, totalInventory: 5, weight: 100 },
      { id: 'V2', pid: 'CJP1', sku: 'S2', nameen: 'White', variantkey: 'White', sellprice: 8, totalInventory: 5, weight: 100 },
    ],
  })),
  fetchCjProductSpecs: vi.fn(async () => null),
  fetchCjInventory: vi.fn(async () => ({ byVid: new Map([['V1', 5], ['V2', 5]]), origins: ['CN'], rows: [] })),
}));
vi.mock('@/lib/dropshipping/freight', () => ({
  quotePricingFreightUSD: vi.fn(async () => ({
    byVid: {
      V1: { logisticName: 'CJPacket', origin: 'CN', currency: 'USD', priceUSD: 3, taxesFeeUSD: 0, clearanceFeeUSD: 0, totalUSD: 3, aging: '7-15', source: 'freightCalculate' },
      V2: { logisticName: 'CJPacket', origin: 'CN', currency: 'USD', priceUSD: 3, taxesFeeUSD: 0, clearanceFeeUSD: 0, totalUSD: 3, aging: '7-15', source: 'freightCalculate' },
    },
    unavailable: {}, method: 'per_variant', origins: ['CN'],
  })),
}));

const inserted: any[] = [];
const audit: any[] = [];
let existingProduct: any = null;

vi.mock('@/lib/supabase/admin', () => {
  const chain = (result: any) => {
    const c: any = {};
    for (const m of ['select', 'eq', 'in', 'gte', 'order', 'limit', 'update', 'upsert']) c[m] = () => c;
    c.maybeSingle = async () => ({ data: result, error: null });
    c.single = async () => ({ data: result, error: null });
    return c;
  };
  const admin = {
    from(table: string) {
      if (table === 'dropshipping_connections') return chain({ id: 'C1', merchant_id: 'M1', api_key: 'key', status: 'connected' });
      if (table === 'merchant_pricing_settings') return chain(null);
      if (table === 'products') {
        const c = chain(existingProduct);
        c.insert = (row: any) => {
          inserted.push(row);
          return { select: () => ({ single: async () => ({ data: { id: 'PNEW', name: row.name, slug: row.slug, price: row.price, currency_code: row.currency_code, supplier_product_id: row.supplier_product_id, supplier_cost: row.supplier_cost, is_active: row.is_active }, error: null }) }) };
        };
        return c;
      }
      if (table === 'product_pricing_audit') return { insert: async (rows: any) => { audit.push(...rows); return { error: null }; } };
      return chain(null);
    },
  };
  return { createClient: () => admin, createAdminClient: () => admin };
});

import { POST } from '@/app/api/dropshipping/import/route';
import { getActiveMerchant } from '@/lib/active-merchant';
import { createClient as serverClient } from '@/lib/supabase/server';
import { getExchangeRateSnapshot } from '@/lib/currency/exchange-rate';
import { quotePricingFreightUSD } from '@/lib/dropshipping/freight';

beforeEach(() => { inserted.length = 0; audit.length = 0; existingProduct = null; vi.clearAllMocks(); });

function req(body: any) {
  return new Request('http://localhost/api/dropshipping/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
const validBody = { supplier: 'cj', productId: 'CJP1', publish: false, pricing: { mode: 'per-variant', variantPrices: { V1: 14.99, V2: 20.99 }, variantSkus: { V1: 'S1', V2: 'S2' } } };

describe('server-side import validation', () => {
  it('rejects unauthenticated requests', async () => {
    vi.mocked(serverClient).mockResolvedValueOnce({ auth: { getUser: async () => ({ data: { user: null } }) } } as any);
    const res = await POST(req(validBody));
    expect(res.status).toBe(401);
  });
  it('never trusts a client merchantId (no active store -> 404)', async () => {
    vi.mocked(getActiveMerchant).mockResolvedValueOnce(null);
    const res = await POST(req({ ...validBody, merchantId: 'SOMEONE_ELSE' }));
    expect(res.status).toBe(404); expect(inserted.length).toBe(0);
  });
  it('blocks duplicate imports', async () => {
    existingProduct = { id: 'P1' };
    const res = await POST(req(validBody));
    expect(res.status).toBe(409);
  });
  it('rejects an incorrect CJ variant ID', async () => {
    const res = await POST(req({ ...validBody, pricing: { mode: 'per-variant', variantPrices: { V1: 14.99, V2: 20.99, VX: 10 } } }));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/Unknown CJ variant ID/);
  });
  it('rejects an incorrect SKU', async () => {
    const res = await POST(req({ ...validBody, pricing: { ...validBody.pricing, variantSkus: { V1: 'WRONG', V2: 'S2' } } }));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/SKU mismatch/);
  });
  it('rejects a price below supplier cost', async () => {
    const res = await POST(req({ ...validBody, pricing: { mode: 'per-variant', variantPrices: { V1: 4, V2: 20.99 } } }));
    expect(res.status).toBe(422);
  });
  it('ignores client-supplied costs/FX and keeps approved prices per variant', async () => {
    const res = await POST(req({ ...validBody, cjCostUsd: 0.01, fxRate: 999, shippingUsd: 0, expectedMarginPct: 99 }));
    expect(res.status).toBe(200);
    expect(inserted.length).toBe(1);
    const variants = inserted[0].variants;
    expect(variants.find((v: any) => v.vid === 'V1').sellingPrice).toBe(14.99);
    expect(variants.find((v: any) => v.vid === 'V2').sellingPrice).toBe(20.99);
    expect(variants.find((v: any) => v.vid === 'V1').priceUSD).toBe(5);
    expect(variants.find((v: any) => v.vid === 'V2').priceUSD).toBe(8);
    expect(variants.find((v: any) => v.vid === 'V1').sku).toBe('S1');
    expect(audit.length).toBe(2);
    expect(audit[0].merchant_approved_selling_price).toBe(14.99);
    expect(audit[0].merchant_id).toBe('M1');
  });
  it('publishes without a shipping quote (shipping is quoted at checkout)', async () => {
    vi.mocked(quotePricingFreightUSD).mockResolvedValueOnce({ byVid: {}, unavailable: { V1: 'NO_SHIPPING_OPTIONS', V2: 'NO_SHIPPING_OPTIONS' }, method: 'unavailable', origins: ['CN'] } as any);
    const res = await POST(req({ ...validBody, publish: true }));
    expect(res.status).toBe(200);
    expect(inserted[0].is_active).toBe(true);
    const data = await res.json();
    expect(data.imported.shipping).toMatch(/checkout/);
  });
  it('blocks import when FX is unavailable (prices cannot be validated)', async () => {
    vi.mocked(getExchangeRateSnapshot).mockResolvedValueOnce(null);
    const res = await POST(req(validBody));
    expect(res.status).toBe(422);
    expect(inserted.length).toBe(0);
  });
});
