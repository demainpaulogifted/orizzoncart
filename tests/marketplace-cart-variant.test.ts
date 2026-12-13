import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/geo/marketplace-country', () => ({ getMarketplaceCountryCode: vi.fn(async () => 'US') }));

const merchant = { id: 'M1', store_slug: 'test', store_name: 'Test', country_code: 'US', currency_code: 'USD', is_active: true, is_verified: true, is_on_marketplace: true, payment_receiving_status: 'ACTIVE', cart_status: 'ENABLED', checkout_status: 'ENABLED', maintenance_expires_at: null };
const product = { id: 'P1', merchant_id: 'M1', name: 'Earbuds', price: 10, images: [], is_digital: false, is_active: true, supplier: 'cj', stock: 10, track_inventory: true, variants: [
  { id: 'V1', vid: 'V1', name: 'Black', sellingPrice: 10, inventory: 5, sku: 'S1' },
  { id: 'V2', vid: 'V2', name: 'White', sellingPrice: 25, inventory: 5, sku: 'S2' },
] };

const upserts: any[] = [];
let cartRows: any[] = [];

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
    if (table === 'merchants') return chain([merchant], merchant);
    if (table === 'products') return chain([product], product);
    if (table === 'marketplace_cart_items') {
      const c = chain(cartRows, null);
      c.upsert = (row: any, opts: any) => { upserts.push({ row, opts }); return { error: null }; };
      c.update = () => chain(null, null);
      c.delete = () => chain(null, null);
      return c;
    }
    return chain(null, null);
  } };
  return { createClient: () => admin, createAdminClient: () => admin };
});

import { GET, POST } from '@/app/api/marketplace-cart/route';

beforeEach(() => { upserts.length = 0; cartRows = []; vi.clearAllMocks(); });
const getReq = () => new NextRequest('http://localhost/api/marketplace-cart');
const postReq = (body: any) => new NextRequest('http://localhost/api/marketplace-cart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('cart preserves the selected variant price and separation', () => {
  it('resolves each variant sellingPrice (not product.price) and keeps variants as separate items', async () => {
    cartRows = [
      { id: 'R1', cart_id: 'c', merchant_id: 'M1', product_id: 'P1', variant_id: 'V1', variant_name: 'Black', quantity: 1 },
      { id: 'R2', cart_id: 'c', merchant_id: 'M1', product_id: 'P1', variant_id: 'V2', variant_name: 'White', quantity: 2 },
    ];
    const data = await (await GET(getReq())).json();
    expect(data.items.length).toBe(2);
    const v1 = data.items.find((i: any) => i.variant_id === 'V1');
    const v2 = data.items.find((i: any) => i.variant_id === 'V2');
    expect(v1.price).toBe(10); expect(v1.line_total).toBe(10);
    expect(v2.price).toBe(25); expect(v2.line_total).toBe(50);
    expect(v1.id).not.toBe(v2.id);
  });
  it('rejects adding a variant product without a variant selection', async () => {
    expect((await POST(postReq({ slug: 'test', product_id: 'P1', quantity: 1 }))).status).toBe(400);
  });
  it('rejects an invalid variant id', async () => {
    expect((await POST(postReq({ slug: 'test', product_id: 'P1', variant_id: 'VX', quantity: 1 }))).status).toBe(400);
  });
  it('stores the selected variant id and name on add', async () => {
    const res = await POST(postReq({ slug: 'test', product_id: 'P1', variant_id: 'V2', quantity: 1 }));
    expect(res.status).toBe(200);
    expect(upserts.length).toBe(1);
    expect(upserts[0].row.variant_id).toBe('V2');
    expect(upserts[0].row.variant_name).toBe('White');
    expect(upserts[0].opts.onConflict).toBe('cart_id,merchant_id,product_id,variant_id');
  });
});
