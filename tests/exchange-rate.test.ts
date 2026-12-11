import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchUsdRateFromProviders, convertUsd, isValidCurrencyCode, getExchangeRateSnapshot } from '@/lib/currency/exchange-rate';

afterEach(() => { vi.unstubAllGlobals(); delete process.env.OPEN_EXCHANGE_RATES_APP_ID; });

function mockFetch(payload: any, ok = true) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => payload })));
}

describe('exchange rates', () => {
  it('USD identity needs no network', async () => {
    const fx = await fetchUsdRateFromProviders('USD');
    expect(fx?.rate).toBe(1); expect(fx?.provider).toBe('identity');
  });
  it.each(['NGN', 'GBP', 'CAD', 'MXN'])('fetches USD->%s with provider + timestamps', async (target) => {
    mockFetch({ result: 'success', rates: { [target]: 1234.5 }, time_last_update_unix: 1765400000 });
    const fx = await fetchUsdRateFromProviders(target);
    expect(fx?.rate).toBe(1234.5);
    expect(fx?.provider).toBe('open.er-api.com');
    expect(fx?.provider_timestamp).toBeTruthy();
    expect(fx?.fetched_at).toBeTruthy();
  });
  it('uses Open Exchange Rates when key is set', async () => {
    process.env.OPEN_EXCHANGE_RATES_APP_ID = 'test-key';
    mockFetch({ rates: { NGN: 1500 }, timestamp: 1765400000 });
    const fx = await fetchUsdRateFromProviders('NGN');
    expect(fx?.provider).toBe('openexchangerates.org'); expect(fx?.rate).toBe(1500);
  });
  it('provider failure -> null (margin must be shown as unknown)', async () => {
    mockFetch({ result: 'error' }, false);
    expect(await fetchUsdRateFromProviders('NGN')).toBeNull();
  });
  it('invalid currency rejected', async () => {
    expect(isValidCurrencyCode('NG')).toBe(false);
    expect(await fetchUsdRateFromProviders('ngn')).toBeNull();
  });
  it('conversion rounds to 2dp; null FX -> null', () => {
    const fx: any = { rate: 1500 };
    expect(convertUsd(14.26, fx)).toBe(21390);
    expect(convertUsd(14.26, null)).toBeNull();
  });
  it('reuses a fresh DB snapshot without hitting providers', async () => {
    const admin = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ gte: () => ({ order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: { base: 'USD', target: 'NGN', rate: 1499, provider: 'open.er-api.com', fetched_at: new Date().toISOString(), provider_timestamp: null, reference: null } }) }) }) }) }) }) }) }) };
    const spy = vi.fn(); vi.stubGlobal('fetch', spy);
    const fx = await getExchangeRateSnapshot(admin, 'NGN');
    expect(fx?.rate).toBe(1499); expect(spy).not.toHaveBeenCalled();
  });
});
