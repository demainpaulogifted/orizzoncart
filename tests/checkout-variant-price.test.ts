import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/geo/marketplace-country', () => ({ getMarketplaceCountryCode: vi.fn(async () => 'US') }));
vi.mock('@/lib/utils', () => ({ generateOrderNumber: () => 'ORD-TEST' }));
vi.mock('@/lib/paystack-engine', () => ({ ensureOrizzonPay: vi.fn(async () => ({})) }));
vi.mock('@/lib/payments/merchant-credentials', () => ({ decryptMerchantSecret: () => 'sk_test' }));
vi.mock('@/lib/payments/provider-capabilities', () => ({
  resolveMerchantProvider: () => ({ provider: 'paystack', arrangement: 'own_keys' }),
  validateProviderSupport: () => ({ ok: true }),
}));

const merchant = { id: 'M1', store_name: 'Test', store_slug: 'test', country_code: 'US', currency_code: 'USD', is_active: true, is_verified: true, is_on_marketplace: true, payment_receiving_status: 'ACTIVE', cart_status: 'ENABLED', checkout_status: 'ENABLED', maintenance_expires_at: null, preferred_gateway: 'paystack', payout_method: null, shipping_flat_fee: 0, bank_name: null, account_number: null, paystack_subaccount_code: null, split_code_platform: null };
const credential = { provider: 'paystack', environment: 'live', client_id: null, secret_ciphertext: 'x', secret_iv: 'y', secret_auth_tag: 'z' };
const product = { id: 'P1', name: 'Digital Guide', price: 10, is_active: true, is_digital: true, supplier: null, supplier_product_id: null, stock: 10, track_inventory: true, allow_backorders: false, variants: [
  { id: 'V1', vid: 'V1', name: 'Basic', sellingPrice: 10, inventory: 5, sku: 'S1' },
  { id: 'V2', vid: 'V2', name: 'Pro', sellingPrice: 25, inventory: 5, sku: 'S2' },
] };

const orders: any[] = [];
const itemRows: any[] = [];

vi.mock('@/lib/supabase/admin', () => {
  const chain = (thenResult: any, singleResult: any) => {
    const c: any = {};
    for (const m of ['select', 'eq', 'in', 'not', 'is', 'or', 'order', 'limit']) c[m] = () => c;
    c.maybeSingle = async () => ({ data: singleResult, error: null });
    c.single = async () => ({ data: singleResult, error: null });
    c.then = (resolve: any) => resolve({ data: thenResult, error: null });
    return c;
  };
  const admin = { from(table: string) {
    if (table === 'merchants') return chain(merchant, merchant);
    if (table === 'merchant_payment_credentials') return chain([credential], credential);
    if (table === 'products') return chain([product], product);
    if (table === 'orders') {
      const c = chain(null, null);
      c.insert = (row: any) => { orders.push(row); return { select: () => ({ single: async () => ({ data: { id: 'O1', ...row }, error: null }) }) }; };
      c.update = () => chain(null, null);
      return c;
    }
    if (table === 'order_items') return { insert: async (rows: any) => { itemRows.push(...rows); return { error: null }; } };
    return chain(null, null);
  } };
  return { createClient: () => admin, createAdminClient: () => admin };
});

import { POST } from '@/app/api/checkout/initialize/route';

beforeEach(() => { orders.length = 0; itemRows.length = 0; vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: true, data: { authorization_url: 'https://pay.example/checkout' } }) })));
});
const req = (items: any[]) => new NextRequest('http://localhost/api/checkout/initialize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ store_slug: 'test', items, customer: { email: 'a@b.com', name: 'A', state: 'TX' }, shipping_mode: 'DELIVERY' }) });

describe('checkout charges the selected variant price', () => {
  it('uses variant sellingPrice, not product.price', async () => {
    const res = await POST(req([{ product_id: 'P1', variant_id: 'V2', quantity: 2 }]));
    expect(res.status).toBe(200);
    expect(itemRows[0].unit_price).toBe(25);
    expect(itemRows[0].total_price).toBe(50);
    expect(orders[0].subtotal).toBe(50);
    expect(orders[0].total_amount).toBe(50);
  });
  it('keeps different variants as separate line items with their own prices', async () => {
    const res = await POST(req([{ product_id: 'P1', variant_id: 'V1', quantity: 1 }, { product_id: 'P1', variant_id: 'V2', quantity: 1 }]));
    expect(res.status).toBe(200);
    expect(itemRows.length).toBe(2);
    expect(itemRows.map((i: any) => i.unit_price).sort((a: number, b: number) => a - b)).toEqual([10, 25]);
    expect(orders[0].subtotal).toBe(35);
  });
  it('requires a variant selection', async () => {
    expect((await POST(req([{ product_id: 'P1', quantity: 1 }]))).status).toBe(400);
  });
  it('rejects an invalid variant', async () => {
    expect((await POST(req([{ product_id: 'P1', variant_id: 'VX', quantity: 1 }]))).status).toBe(400);
  });
});
