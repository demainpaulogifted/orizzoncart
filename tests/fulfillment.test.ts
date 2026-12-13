import { describe, it, expect, vi } from 'vitest';
import { mapCjOrderStatus, isCjPaidStatus, decidePaymentAuthorization, runFulfillment } from '@/lib/dropshipping/fulfillment';

describe('CJ status mapping (customer vs supplier status stay separate)', () => {
  it.each([['CREATED', 'submitted'], ['IN_CART', 'submitted'], ['UNPAID', 'awaiting_payment_approval'], ['UNSHIPPED', 'processing'], ['SHIPPED', 'shipped'], ['DELIVERED', 'delivered'], ['CANCELLED', 'refund_required']])('%s -> %s', (cj, expected) => {
    expect(mapCjOrderStatus(cj)).toBe(expected);
  });
  it('unknown status -> null (no guess)', () => { expect(mapCjOrderStatus('WEIRD')).toBeNull(); });
  it('paid only for CJ confirmed paid states', () => {
    expect(isCjPaidStatus('UNSHIPPED')).toBe(true);
    expect(isCjPaidStatus('UNPAID')).toBe(false);
    expect(isCjPaidStatus('CREATED')).toBe(false);
  });
});

describe('supplier payment authorization', () => {
  it('sandbox never touches balance', () => { expect(decidePaymentAuthorization({ sandbox: true, livePaymentsEnv: true, approveSupplierPayment: true }).authorized).toBe(false); });
  it('live payment blocked without env gate', () => { expect(decidePaymentAuthorization({ sandbox: false, livePaymentsEnv: false, approveSupplierPayment: true }).authorized).toBe(false); });
  it('explicit per-order approval authorizes', () => { expect(decidePaymentAuthorization({ sandbox: false, livePaymentsEnv: true, approveSupplierPayment: true }).authorized).toBe(true); });
  it('connection auto-pay opt-in authorizes', () => { expect(decidePaymentAuthorization({ sandbox: false, livePaymentsEnv: true, autoPayEnabled: true }).authorized).toBe(true); });
  it('no approval -> manual path', () => { expect(decidePaymentAuthorization({ sandbox: false, livePaymentsEnv: true }).authorized).toBe(false); });
});

/**
 * Fake admin matching the CURRENT fulfillment contract:
 * - orders.update().eq().eq() is awaitable (save)
 * - claimSubmission: update().eq().eq().is().or().select().maybeSingle()
 * - products.select().in()
 */
function makeAdmin(products: any[], opts: { claim?: any } = {}) {
  const updates: any[] = [];
  const claim = opts.claim === undefined ? { id: 'O1' } : opts.claim;
  const chain = (result: any): any => {
    const c: any = {};
    for (const m of ['select', 'eq', 'is', 'or', 'in', 'not', 'order', 'limit', 'gte', 'lt']) c[m] = () => c;
    c.maybeSingle = async () => ({ data: result, error: null });
    c.single = async () => ({ data: result, error: null });
    c.then = (resolve: any) => resolve({ data: result, error: null });
    return c;
  };
  const admin: any = {
    updates,
    from(table: string) {
      if (table === 'products') return { select: () => ({ in: async () => ({ data: products }) }) };
      const result = table === 'orders' ? claim : null;
      const c = chain(result);
      c.update = (fields: any) => { updates.push({ table, fields }); return chain(result); };
      return c;
    },
  };
  return admin;
}

const baseOrder: any = {
  id: 'O1', order_number: 'ORD-1', merchant_id: 'M1', payment_status: 'paid',
  currency_code: 'USD', shipping_country_code: 'US', customer_name: 'Jane', customer_phone: '123', customer_email: 'j@x.com',
  shipping_address: { address_line1: '1 Main St', city: 'Austin', state: 'TX', country: 'United States', shipping_method: 'DELIVERY' },
};
const baseItems: any[] = [{ id: 'I1', product_id: 'P1', supplier: 'cj', cj_vid: 'V1', quantity: 1, supplier_unit_cost_usd: 14.26, supplier_cost_order_currency: 14.26, cost_status: 'verified_at_checkout' }];
const products = [{ id: 'P1', supplier_product_id: 'CJP1', variants: [{ vid: 'V1', priceUSD: 14.26 }] }];
const merchant: any = { id: 'M1', country_code: 'US', currency_code: 'USD', user_id: 'U1' };
const connection: any = { id: 'C1', meta: {} };
const quote: any = { options: [{ logisticName: 'USPS+', origin: 'CN', totalUSD: 4.71, currency: 'USD', priceUSD: 4.71, taxesFeeUSD: 0, clearanceFeeUSD: 0, aging: '2-5', source: 'freightCalculate' }], fx: { rate: 1, provider: 'identity' }, quotedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3600e3).toISOString(), quoteId: 'Q1', destination: { countryCode: 'US' }, origins: ['CN'] };

function deps(overrides: any = {}) {
  return {
    fetchDetail: vi.fn(async () => ({ stanProducts: [{ id: 'V1', sellprice: 14.26, totalInventory: 10 }] })),
    createOrder: vi.fn(async () => ({ orderId: 'SD123', orderStatus: 'CREATED', interceptOrderReasons: [] })),
    addCart: vi.fn(async () => ({ successCount: 1 })),
    listOrders: vi.fn(async () => ({ orderId: 'SD123', orderStatus: 'UNPAID', trackNumber: null })),
    findByNumber: vi.fn(async () => null),
    payBalance: vi.fn(async () => ({ success: true })),
    quote: vi.fn(async () => quote),
    fx: vi.fn(async () => ({ rate: 1, provider: 'identity', fetched_at: new Date().toISOString() })),
    ...overrides,
  } as any;
}

describe('fulfilment workflow', () => {
  it('blocks when customer payment is not verified', async () => {
    const r = await runFulfillment(makeAdmin(products), { order: { ...baseOrder, payment_status: 'pending' }, items: baseItems, merchant, connection, token: 't' }, deps());
    expect(r.status).toBe(409); expect(r.body.code).toBe('CUSTOMER_PAYMENT_NOT_VERIFIED');
  });
  it('blocks missing CJ VID', async () => {
    const r = await runFulfillment(makeAdmin(products), { order: baseOrder, items: [{ ...baseItems[0], cj_vid: null }], merchant, connection, token: 't' }, deps());
    expect(r.status).toBe(422);
  });
  it('blocks when CJ variant no longer exists', async () => {
    const d = deps({ fetchDetail: vi.fn(async () => ({ stanProducts: [] })) });
    const r = await runFulfillment(makeAdmin(products), { order: { ...baseOrder }, items: [...baseItems], merchant, connection, token: 't' }, d);
    expect(r.status).toBe(422);
  });
  it('blocks when no shipping option exists - never invents shipping', async () => {
    const d = deps({ quote: vi.fn(async () => ({ ...quote, options: [] })) });
    const r = await runFulfillment(makeAdmin(products), { order: { ...baseOrder }, items: [...baseItems], merchant, connection, token: 't' }, d);
    expect(r.status).toBe(422);
  });
  it('manual path: creates payType=3 order, adds to cart, never marks paid without CJ confirmation', async () => {
    const d = deps();
    const r = await runFulfillment(makeAdmin(products), { order: { ...baseOrder }, items: [...baseItems], merchant, connection, token: 't' }, d);
    expect(r.status).toBe(200);
    expect(d.createOrder.mock.calls[0][0].payType).toBe(3);
    expect(d.addCart).toHaveBeenCalled();
    expect(r.body.supplierPaid).toBe(false);
    expect(r.body.supplierStatus).toBe('awaiting_payment_approval');
  });
  it('idempotent retry: existing supplier_order_id skips creation', async () => {
    const d = deps({ listOrders: vi.fn(async () => ({ orderId: 'SD999', orderStatus: 'UNSHIPPED', trackNumber: 'TRK1' })) });
    const r = await runFulfillment(makeAdmin(products), { order: { ...baseOrder, supplier_order_id: 'SD999' }, items: [...baseItems], merchant, connection, token: 't' }, d);
    expect(d.createOrder).not.toHaveBeenCalled();
    expect(r.body.supplierPaid).toBe(true);
    expect(r.body.trackingNumber).toBe('TRK1');
  });
  it('CJ rejection surfaces reasons and marks failed', async () => {
    const d = deps({ createOrder: vi.fn(async () => ({ orderId: null, interceptOrderReasons: [{ code: 1001, message: 'address intercepted' }] })) });
    const admin = makeAdmin(products);
    const r = await runFulfillment(admin, { order: { ...baseOrder }, items: [...baseItems], merchant, connection, token: 't' }, d);
    expect(r.status).toBe(422); expect(r.body.code).toBe('CJ_ORDER_REJECTED');
    expect(admin.updates.some((u: any) => u.fields.supplier_submission_claimed_at === null)).toBe(true);
  });
  it('pickup orders are not dropshippable', async () => {
    const order = { ...baseOrder, shipping_address: { ...baseOrder.shipping_address, shipping_method: 'PICKUP' } };
    const r = await runFulfillment(makeAdmin(products), { order, items: baseItems, merchant, connection, token: 't' }, deps());
    expect(r.status).toBe(409);
  });
  it('reconciles by store orderNumber before creating (never duplicates a CJ order)', async () => {
    const d = deps({ findByNumber: vi.fn(async () => ({ orderId: 'SD-EXISTING', shipmentOrderId: null })) });
    const r = await runFulfillment(makeAdmin(products), { order: { ...baseOrder }, items: [...baseItems], merchant, connection, token: 't' }, d);
    expect(r.status).toBe(200);
    expect(d.createOrder).not.toHaveBeenCalled();
    expect(r.body.supplierOrderId).toBe('SD-EXISTING');
  });
  it('concurrent submission claim returns 409 instead of double-creating', async () => {
    const d = deps();
    const r = await runFulfillment(makeAdmin(products, { claim: null }), { order: { ...baseOrder }, items: [...baseItems], merchant, connection, token: 't' }, d);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('SUPPLIER_SUBMISSION_IN_PROGRESS');
    expect(d.createOrder).not.toHaveBeenCalled();
  });
});
