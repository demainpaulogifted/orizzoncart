import { describe, it, expect } from 'vitest';
import { normalizeFreightOptions } from '@/lib/dropshipping/freight';
import {
  toCustomerOptions,
  validateSelectedQuote,
  formatAging,
  combinedShippingCost,
  itemsSignature,
} from '@/lib/dropshipping/checkout-quote';
import type { FxSnapshot } from '@/lib/currency/exchange-rate';

const fx: FxSnapshot = {
  base: 'USD', target: 'NGN', rate: 1500, provider: 'open.er-api.com',
  fetched_at: new Date().toISOString(), provider_timestamp: null, reference: null,
};

// CJPacket Ordinary totalUSD = 3.9 ; USPS+ totalUSD = 4.71 (both origin CN)
const options = normalizeFreightOptions([
  { logisticName: 'CJPacket Ordinary', logisticPrice: 3.2, logisticAging: '7-15', taxesFee: 0.5, clearanceOperationFee: 0.2 },
  { logisticName: 'USPS+', logisticPrice: 4.71, logisticAging: '2-5' },
], 'CN');

const items = [{ vid: 'V1', quantity: 2 }];
const future = new Date(Date.now() + 3600_000).toISOString();
const past = new Date(Date.now() - 1000).toISOString();

// Quotes created by the quotation flow persist options but leave selected NULL.
const storedBase = { expiresAt: future, selected: null, options, destination: { countryCode: 'NG' }, items };
const base = {
  freshOptions: options, freshItems: items, method: 'USPS+', origin: 'CN',
  destinationCountry: 'NG', permitted: null as string[] | null,
};

describe('validateSelectedQuote — saved option recovered from stored.options (selected is NULL)', () => {
  it('valid saved option at unchanged price succeeds even when selected is NULL', () => {
    const r = validateSelectedQuote({ ...base, stored: storedBase });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.selected.logisticName).toBe('USPS+');
      expect(r.selected.totalUSD).toBe(4.71);
    }
  });

  it('still honours an explicit selected row when options are absent (backward compatible)', () => {
    const r = validateSelectedQuote({ ...base, stored: { ...storedBase, options: [], selected: options[1] } });
    expect(r.ok).toBe(true);
  });

  it('different saved price returns SHIPPING_QUOTE_CHANGED', () => {
    const changed = options.map((o) => o.logisticName === 'USPS+' ? { ...o, totalUSD: 4.0 } : o);
    const r = validateSelectedQuote({ ...base, stored: { ...storedBase, options: changed } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });

  it('expired quote returns SHIPPING_QUOTE_CHANGED', () => {
    const r = validateSelectedQuote({ ...base, stored: { ...storedBase, expiresAt: past } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });

  it('missing selected carrier (no longer quoted) returns SHIPPING_METHOD_UNAVAILABLE', () => {
    const r = validateSelectedQuote({ ...base, method: 'FedEx', stored: storedBase });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('SHIPPING_METHOD_UNAVAILABLE');
  });

  it('different quantity returns SHIPPING_QUOTE_CHANGED', () => {
    const r = validateSelectedQuote({ ...base, freshItems: [{ vid: 'V1', quantity: 3 }], stored: storedBase });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });

  it('different variant ID returns SHIPPING_QUOTE_CHANGED', () => {
    const r = validateSelectedQuote({ ...base, freshItems: [{ vid: 'V2', quantity: 2 }], stored: storedBase });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });

  it('different destination country returns SHIPPING_QUOTE_CHANGED', () => {
    const r = validateSelectedQuote({ ...base, destinationCountry: 'US', stored: storedBase });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });

  it('carrier removed from merchant-permitted methods cannot be selected', () => {
    const r = validateSelectedQuote({ ...base, permitted: ['CJPacket Ordinary'], stored: storedBase });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('SHIPPING_METHOD_UNAVAILABLE');
  });

  it('carrier present in fresh quote but absent from the saved quote requires reconfirmation', () => {
    const r = validateSelectedQuote({ ...base, stored: { ...storedBase, options: [options[0]] } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });

  it('missing stored quote requires reconfirmation', () => {
    const r = validateSelectedQuote({ ...base, stored: null });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });

  it('no permitted CJ services for the destination blocks payment', () => {
    const r = validateSelectedQuote({ ...base, freshOptions: [], stored: storedBase });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('NO_SHIPPING_OPTIONS');
  });

  it('wrong warehouse origin cannot select a carrier quoted from another origin', () => {
    const r = validateSelectedQuote({ ...base, origin: 'US', stored: storedBase });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('SHIPPING_METHOD_UNAVAILABLE');
  });
});

describe('customer shipping options', () => {
  it('returns multiple options with CJ service name, aging and correct converted price', () => {
    const out = toCustomerOptions(options, fx)!;
    expect(out).toHaveLength(2);
    expect(out[0].logistic_name).toBe('CJPacket Ordinary');
    expect(out[0].total_usd).toBe(3.9);
    expect(out[0].total_store).toBe(5850);
    expect(out[1].total_store).toBe(7065);
  });

  it('every option uses the same recorded FX snapshot', () => {
    const out = toCustomerOptions(options, fx)!;
    for (const o of out) expect(o.total_store).toBe(Math.round(o.total_usd * fx.rate * 100) / 100);
  });

  it('no FX -> no priced options (never invents a store-currency price)', () => {
    expect(toCustomerOptions(options, null)).toBeNull();
  });

  it('aging shown in days only when the returned value supports it', () => {
    expect(formatAging('2-5')).toBe('2-5 days');
    expect(formatAging('7')).toBe('7 days');
    expect(formatAging('12-50')).toBe('12-50 days');
    expect(formatAging('fast')).toBe('fast');
    expect(formatAging('')).toBe('Delivery estimate unavailable');
  });
});

describe('mixed-cart shipping math', () => {
  it('freight counted exactly once on top of merchant fee', () => {
    expect(combinedShippingCost(1500, 5850)).toBe(7350);
    expect(combinedShippingCost(0, 5850)).toBe(5850);
    expect(combinedShippingCost(1500, 0)).toBe(1500);
  });

  it('items signature is order-independent', () => {
    expect(itemsSignature([{ vid: 'A', quantity: 1 }, { vid: 'B', quantity: 2 }]))
      .toBe(itemsSignature([{ vid: 'B', quantity: 2 }, { vid: 'A', quantity: 1 }]));
  });
});