/**
 * Verified USD->store-currency exchange snapshots. No hard-coded rates.
 * Providers: Open Exchange Rates (env key) -> open.er-api.com (keyless fallback).
 */
export interface FxSnapshot {
  base: 'USD'; target: string; rate: number; provider: string;
  fetched_at: string; provider_timestamp: string | null; reference: string | null;
}

export function isValidCurrencyCode(code: unknown): code is string {
  return typeof code === 'string' && /^[A-Z]{3}$/.test(code) && code !== 'XXX';
}

export function round2(n: number): number { return Math.round(n * 100) / 100; }

export function convertUsd(amountUsd: number, fx: FxSnapshot | null): number | null {
  if (!fx || !Number.isFinite(amountUsd)) return null;
  return round2(amountUsd * fx.rate);
}

export async function fetchUsdRateFromProviders(target: string): Promise<FxSnapshot | null> {
  if (!isValidCurrencyCode(target)) return null;
  if (target === 'USD') {
    return { base: 'USD', target, rate: 1, provider: 'identity', fetched_at: new Date().toISOString(), provider_timestamp: null, reference: null };
  }
  const appId = process.env.OPEN_EXCHANGE_RATES_APP_ID;
  try {
    if (appId) {
      const res = await fetch(`https://openexchangerates.org/api/latest.json?app_id=${encodeURIComponent(appId)}&base=USD`, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
      const data = await res.json().catch(() => ({}));
      const rate = Number(data?.rates?.[target]);
      if (res.ok && Number.isFinite(rate) && rate > 0) {
        const ts = data.timestamp ? new Date(data.timestamp * 1000).toISOString() : null;
        return { base: 'USD', target, rate, provider: 'openexchangerates.org', fetched_at: new Date().toISOString(), provider_timestamp: ts, reference: ts };
      }
    }
  } catch { /* fall through */ }
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    const data = await res.json().catch(() => ({}));
    const rate = Number(data?.rates?.[target]);
    if (res.ok && data?.result === 'success' && Number.isFinite(rate) && rate > 0) {
      const ts = data.time_last_update_unix ? new Date(data.time_last_update_unix * 1000).toISOString() : null;
      return { base: 'USD', target, rate, provider: 'open.er-api.com', fetched_at: new Date().toISOString(), provider_timestamp: ts, reference: ts };
    }
  } catch { /* unavailable */ }
  return null;
}

/** Fresh DB snapshot reuse (<=12h), else fetch + persist. Null when unavailable - margins must then show as unknown. */
export async function getExchangeRateSnapshot(admin: any, target: string, maxAgeHours = 12): Promise<FxSnapshot | null> {
  if (!isValidCurrencyCode(target)) return null;
  if (target === 'USD') return fetchUsdRateFromProviders('USD');
  try {
    const cutoff = new Date(Date.now() - maxAgeHours * 3600_000).toISOString();
    const { data } = await admin.from('exchange_rate_snapshots')
      .select('base, target, rate, provider, fetched_at, provider_timestamp, reference')
      .eq('base', 'USD').eq('target', target).gte('fetched_at', cutoff)
      .order('fetched_at', { ascending: false }).limit(1).maybeSingle();
    if (data && Number(data.rate) > 0) return { ...data, rate: Number(data.rate) } as FxSnapshot;
  } catch { /* table may not exist pre-migration */ }
  const fresh = await fetchUsdRateFromProviders(target);
  if (fresh) {
    try { await admin.from('exchange_rate_snapshots').insert({ base: fresh.base, target: fresh.target, rate: fresh.rate, provider: fresh.provider, fetched_at: fresh.fetched_at, provider_timestamp: fresh.provider_timestamp, reference: fresh.reference }); } catch { /* best effort */ }
  }
  return fresh;
}
