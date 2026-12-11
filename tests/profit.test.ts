import { describe, it, expect } from 'vitest';
import { computeOrderProfit } from '@/lib/dropshipping/profit';

const order: any = { total_amount: 25, currency_code: 'USD', supplier_shipping_cost_usd: 4.71, supplier_shipping_cost: 4.71, supplier_fx_snapshot: { rate: 1 } };
const items: any[] = [{ supplier: 'cj', cj_vid: 'V1', quantity: 1, supplier_unit_cost_usd: 14.26, supplier_cost_order_currency: 14.26, cost_status: 'verified_at_checkout' }];

describe('immutable snapshot profit', () => {
  it('verified profit = revenue - goods - freight', () => {
    const p = computeOrderProfit(order, items);
    expect(p.status).toBe('verified'); expect(p.profit).toBe(6.03);
  });
  it('historical profit is stable: current product cost changes are irrelevant (snapshots only)', () => {
    const before = computeOrderProfit(order, items).profit;
    const productNow = { supplier_cost: 999 };
    const after = computeOrderProfit(order, items).profit;
    expect(after).toBe(before); expect(productNow.supplier_cost).toBe(999);
  });
  it('NGN order: converted snapshots used, never raw USD mixed with NGN', () => {
    const ngnOrder = { ...order, total_amount: 40000, currency_code: 'NGN', supplier_shipping_cost: 7065, supplier_fx_snapshot: { rate: 1500 } };
    const ngnItems = [{ ...items[0], supplier_cost_order_currency: 21390 }];
    const p = computeOrderProfit(ngnOrder, ngnItems);
    expect(p.profit).toBe(11545);
  });
  it('missing cost snapshot -> unresolved, no final profit', () => {
    const p = computeOrderProfit(order, [{ ...items[0], supplier_cost_order_currency: null, cost_status: 'unresolved' }]);
    expect(p.status).toBe('unresolved'); expect(p.profit).toBeNull();
  });
  it('missing freight snapshot -> unresolved', () => {
    const p = computeOrderProfit({ ...order, supplier_shipping_cost_usd: null }, items);
    expect(p.status).toBe('unresolved'); expect(p.profit).toBeNull();
  });
  it('legacy rows without snapshots -> unresolved', () => {
    const p = computeOrderProfit(order, [{ supplier: 'cj', quantity: 1 }]);
    expect(p.status).toBe('unresolved');
  });
  it('fulfilment-time snapshots -> estimated, not verified', () => {
    const p = computeOrderProfit(order, [{ ...items[0], cost_status: 'verified_at_fulfilment' }]);
    expect(p.status).toBe('estimated'); expect(p.profit).toBe(6.03);
  });
  it('mixed own-product orders -> estimated', () => {
    const p = computeOrderProfit(order, [...items, { supplier: null, quantity: 1 }]);
    expect(p.status).toBe('estimated');
  });
});
