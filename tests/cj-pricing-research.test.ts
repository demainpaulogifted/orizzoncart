import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'U1' } } }) } })) }));
vi.mock('@/lib/active-merchant', () => ({ getActiveMerchant: vi.fn(async () => ({ id: 'M1', user_id: 'U1', store_name: 'Store', country_code: 'US', currency_code: 'USD' })) }));
vi.mock('@/lib/dropshipping/retail-research', () => ({
  researchRetailPriceCached: vi.fn(async () => ({ minPrice: null, maxPrice: null, avgPrice: null, sources: [], confidence: 'none', timestamp: new Date().toISOString(), market: 'US', currency: 'USD', status: 'research_unavailable', explanation: 'RETAIL_SEARCH_API_KEY is not configured.' })),
}));
vi.mock('@/lib/currency/exchange-rate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/currency/exchange-rate')>();
  return { ...actual, getExchangeRateSnapshot: vi.fn(async () => ({ base: 'USD', target: 'USD', rate: 1, provider: 'identity', fetched_at: new Date().toISOString(), provider_timestamp: null, reference: null })) };
});
vi.mock('@/lib/dropshipping/cj/server', () => ({
  getCJAccessToken: vi.fn(async () => 'token'),
  fetchCjProductDetail: vi.fn(async () => ({ id: 'CJP1', nameen: 'Wireless Earbuds', category: 'Electronics', stanProducts: [
    { id: 'V1', pid: 'CJP1', sku: 'S1', nameen: 'Black', variantkey: 'Black', sellprice: 5, totalInventory: 5, weight: 100 },
    { id: 'V2', pid: 'CJP1', sku: 'S2', nameen: 'White', variantkey: 'White', sellprice: 8, totalInventory: 5, weight: 100 },
  ] })),
  fetchCjProductSpecs: vi.fn(async () => null),
  fetchCjInventory: vi.fn(async () => ({ byVid: new Map([['V1', 5], ['V2', 5]]), origins: ['CN'], rows: [] })),
}));
vi.mock('@/lib/dropshipping/freight', () => ({
  quotePricingFreightUSD: vi.fn(async () => ({
    byVid: {
      V1: { logisticName: 'CJPacket', origin: 'CN', currency: 'USD', priceUSD: 3, taxesFeeUSD: 0, clearanceFeeUSD: 0, totalUSD: 3, aging: '7-15', source: 'freightCalculate' },
      V2: { logisticName: 'CJPacket', origin: 'CN', currency: 'USD', priceUSD: 6, taxesFeeUSD: 0, clearanceFeeUSD: 0, totalUSD: 6, aging: '7-15', source: 'freightCalculate' },
    },
    unavailable: {}, method: 'per_variant', origins: ['CN'],
  })),
}));
vi.mock('@/lib/supabase/admin', () => {
  const chain = (result: any) => {
    const c: any = {};
    for (const m of ['select', 'eq', 'in', 'is', 'or', 'limit']) c[m] = () => c;
    c.maybeSingle = async () => ({ data: result, error: null });
    c.single = async () => ({ data: result, error: null });
    return c;
  };
  const admin = { from(table: string) {
    if (table === 'dropshipping_connections') return chain({ id: 'C1', merchant_id: 'M1', api_key: 'key', status: 'connected' });
    return chain(null);
  } };
  return { createClient: () => admin, createAdminClient: () => admin };
});

import { POST } from '@/app/api/cj/pricing/research/route';
import { getActiveMerchant } from '@/lib/active-merchant';
import { createClient as serverClient } from '@/lib/supabase/server';
import { quotePricingFreightUSD } from '@/lib/dropshipping/freight';

beforeEach(() => vi.clearAllMocks());
const req = (body: any) => new NextRequest('http://localhost/api/cj/pricing/research', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('research API contract + auth', () => {
  it('rejects unauthenticated users', async () => {
    vi.mocked(serverClient).mockResolvedValueOnce({ auth: { getUser: async () => ({ data: { user: null } }) } } as any);
    expect((await POST(req({ productId: 'CJP1' }))).status).toBe(401);
  });
  it('rejects when no active store, ignoring any client merchantId', async () => {
    vi.mocked(getActiveMerchant).mockResolvedValueOnce(null);
    expect((await POST(req({ productId: 'CJP1', merchantId: 'OTHER' }))).status).toBe(404);
  });
  it('requires a productId', async () => {
    expect((await POST(req({}))).status).toBe(400);
  });
  it('returns the complete review-component contract with per-variant prices and freight', async () => {
    const res = await POST(req({ productId: 'CJP1', merchantId: 'OTHER' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    for (const key of ['product', 'store', 'fx', 'research', 'config', 'variants', 'shipping', 'alreadyImported']) {
      expect(data).toHaveProperty(key);
    }
    expect(data.store).toBeTruthy(); expect(data.store.country).toBe('US'); expect(data.store.currency).toBe('USD');
    expect(data.shipping).toBeTruthy(); expect(typeof data.shipping.method).toBe('string');
    expect(data.research.status).toBe('research_unavailable'); expect(data.research.confidence).toBe('none');
    expect(data.variants.length).toBe(2);
    const [v1, v2] = data.variants;
    expect(v1.recommendedSellingPrice).not.toBe(v2.recommendedSellingPrice);
    expect(v1.shippingUsd).toBe(3); expect(v1.landedCost).toBe(8); expect(v1.landedCostComplete).toBe(true);
    expect(v2.shippingUsd).toBe(6); expect(v2.landedCost).toBe(14);
  });
  it('marks landed cost incomplete when freight cannot be quoted', async () => {
    vi.mocked(quotePricingFreightUSD).mockResolvedValueOnce({ byVid: {}, unavailable: { V1: 'NO_SHIPPING_OPTIONS', V2: 'NO_SHIPPING_OPTIONS' }, method: 'unavailable', origins: ['CN'] } as any);
    const data = await (await POST(req({ productId: 'CJP1' }))).json();
    expect(data.variants[0].shippingStatus).toBe('unavailable');
    expect(data.variants[0].landedCostComplete).toBe(false);
  });
});
