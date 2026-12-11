import { describe, it, expect } from 'vitest';
import { buildFreightCalculateBody, normalizeFreightOptions, normalizeTipOptions, selectShippingOption, isQuoteFresh, quoteExpiresAt } from '@/lib/dropshipping/freight';

const CJ_RESPONSE = [
  { logisticAging: '2-5', logisticPrice: 4.71, logisticPriceCn: 30.54, logisticName: 'USPS+' },
  { logisticAging: '7-15', logisticPrice: 3.2, logisticName: 'CJPacket Ordinary', taxesFee: 0.5, clearanceOperationFee: 0.2 },
  { logisticAging: '3-8', logisticPrice: 9.9, logisticName: 'DHL', totalPostageFee: 10.4 },
];

describe('freight request shape (real CJ API 2.0)', () => {
  it('builds vid/quantity body with origin, destination and zip', () => {
    const body = buildFreightCalculateBody({ origin: 'US', destination: { countryCode: 'GB', zip: 'SW1A 1AA' }, items: [{ vid: 'V1', quantity: 2 }] });
    expect(body).toEqual({ startCountryCode: 'US', endCountryCode: 'GB', products: [{ vid: 'V1', quantity: 2 }], zip: 'SW1A 1AA' });
  });
  it('does NOT assume China - origin is explicit', () => {
    const body = buildFreightCalculateBody({ origin: 'DE', destination: { countryCode: 'MX' }, items: [{ vid: 'V1', quantity: 1 }] });
    expect(body.startCountryCode).toBe('DE');
  });
});

describe('quote normalization', () => {
  it('multiple methods normalized, totals include taxes/clearance, sorted cheapest first', () => {
    const options = normalizeFreightOptions(CJ_RESPONSE, 'CN');
    expect(options.length).toBe(3);
    expect(options[0].logisticName).toBe('CJPacket Ordinary');
    expect(options[0].totalUSD).toBe(3.9);
    expect(options[1].totalUSD).toBe(4.71);
    expect(options[2].totalUSD).toBe(10.4);
    expect(options.every((o) => o.currency === 'USD' && o.origin === 'CN')).toBe(true);
  });
  it('multiple origins keep their origin tag', () => {
    const cn = normalizeFreightOptions(CJ_RESPONSE, 'CN');
    const us = normalizeFreightOptions([{ logisticName: 'USPS+', logisticPrice: 2.1, logisticAging: '1-3' }], 'US');
    const all = [...cn, ...us].sort((a, b) => a.totalUSD - b.totalUSD);
    expect(all[0].origin).toBe('US');
  });
  it('invalid rows dropped; empty response -> no options (never free shipping)', () => {
    expect(normalizeFreightOptions([{ logisticName: 'Bad', logisticPrice: 'abc' }], 'CN')).toEqual([]);
    expect(normalizeFreightOptions([], 'CN')).toEqual([]);
    expect(selectShippingOption([], 'USPS+')).toBeNull();
  });
  it('Tip fallback shape normalized (postage/discountFee/totalPostageFee)', () => {
    const options = normalizeTipOptions([{ option: { enName: 'CJPacket Postal', arrivalTime: '12-50' }, discountFee: 4.09, postage: 3.55, taxesFee: 0.3, clearanceOperationFee: 0.1, error: '' }], 'CN');
    expect(options[0].logisticName).toBe('CJPacket Postal');
    expect(options[0].totalUSD).toBe(4.49);
    expect(options[0].source).toBe('freightCalculateTip');
  });
  it('errored Tip rows excluded', () => {
    expect(normalizeTipOptions([{ option: { enName: 'X' }, discountFee: 1, errorEn: 'weight out of range' }], 'CN')).toEqual([]);
  });
});

describe('method selection + expiry', () => {
  const options = normalizeFreightOptions(CJ_RESPONSE, 'CN');
  it('preferred method honoured when available', () => { expect(selectShippingOption(options, 'DHL')?.logisticName).toBe('DHL'); });
  it('unknown preferred method falls back to cheapest verified option', () => { expect(selectShippingOption(options, 'FedEx')?.logisticName).toBe('CJPacket Ordinary'); });
  it('quotes expire (checkout/fulfilment must re-quote)', () => {
    expect(isQuoteFresh(quoteExpiresAt(6))).toBe(true);
    expect(isQuoteFresh(new Date(Date.now() - 1000).toISOString())).toBe(false);
    expect(isQuoteFresh(null)).toBe(false);
  });
});
