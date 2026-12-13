/**
 * Real retail research via the configured provider (SerpApi Google Shopping).
 * NEVER fabricates prices. Missing key => research_unavailable, confidence none.
 * Uses the existing retail_research_cache table (no new cache table).
 */
import { round2 } from '@/lib/currency/exchange-rate';
import { COUNTRIES, getCurrencySymbol } from '@/lib/geo/country-currency';
import type { ResearchData } from './advanced-pricing';

const STOPWORDS = new Set(['for', 'the', 'and', 'with', 'new', 'hot', 'sale', 'free', 'shipping', 'pcs', 'pack', 'set', 'lot', 'high', 'quality', 'original', 'genuine', 'best', 'top', 'mini', 'portable', 'universal']);
const ACCESSORY = /\b(case|cover|strap|band|charger|cable|adapter|replacement|part|parts|accessory|accessories|sticker|skin|holder|stand|mount)\b/i;

function tokens(s: string): string[] {
  return s.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

export interface RetailResearchInput {
  productTitle: string; keywords: string[]; destinationCountry: string; currency: string;
}
export interface CachedResearchInput extends RetailResearchInput { cjProductId: string; }

function empty(market: string, currency: string): ResearchData {
  return { minPrice: null, maxPrice: null, avgPrice: null, sources: [], confidence: 'none', timestamp: new Date().toISOString(), market, currency };
}

export async function researchRetailPrice(input: RetailResearchInput): Promise<ResearchData> {
  const market = String(input.destinationCountry || '').toUpperCase();
  const cur = String(input.currency || '').toUpperCase();
  const apiKey = (process.env.RETAIL_SEARCH_API_KEY || '').trim();

  if (!apiKey) {
    return {
      ...empty(market, cur), status: 'research_unavailable',
      explanation: 'Retail price research is unavailable: RETAIL_SEARCH_API_KEY is not configured. Selling prices are calculated from supplier cost, shipping and your margin settings only.',
    };
  }
  const expectedCurrency = COUNTRIES.find((c) => c.code === market)?.currency;
  if (expectedCurrency && expectedCurrency !== cur) {
    return { ...empty(market, cur), status: 'invalid_results', explanation: `Destination market ${market} trades in ${expectedCurrency}, not ${cur}. Research refused to avoid mixing markets.` };
  }

  try {
    const query = encodeURIComponent([input.productTitle, ...(input.keywords || [])].join(' ').trim());
    const url = `https://serpapi.com/search.json?engine=google_shopping&q=${query}&gl=${market.toLowerCase()}&hl=en&api_key=${apiKey}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      return { ...empty(market, cur), status: 'error', explanation: `Retail search provider error: ${data.error || `HTTP ${res.status}`}.` };
    }
    const gl = String(data.search_parameters?.gl || '').toUpperCase();
    if (gl && gl !== market) {
      return { ...empty(market, cur), status: 'invalid_results', explanation: 'Provider returned results for a different destination market.' };
    }
    const results: any[] = Array.isArray(data.shopping_results) ? data.shopping_results : [];
    const qTokens = tokens(input.productTitle);
    const symbol = getCurrencySymbol(cur);
    const comparable: Array<{ price: number; link: string }> = [];

    for (const r of results) {
      const link = String(r.link || '');
      if (!/^https?:\/\//i.test(link) || /example\.com/i.test(link)) continue;
      const price = Number(r.extracted_price ?? Number(String(r.price || '').replace(/[^0-9.]/g, '')));
      if (!Number.isFinite(price) || price <= 0) continue;
      const priceStr = String(r.price || '');
      if (priceStr && /[^\d.,\s]/.test(priceStr) && !priceStr.includes(symbol) && !priceStr.toUpperCase().includes(cur)) continue;
      const title = String(r.title || '');
      const rTokens = new Set(tokens(title));
      const overlap = qTokens.filter((t) => rTokens.has(t)).length;
      const needed = Math.min(Math.max(2, Math.ceil(qTokens.length * 0.4)), Math.max(1, qTokens.length));
      if (qTokens.length && overlap < needed) continue;
      const acc = title.match(ACCESSORY);
      if (acc && !new RegExp(`\\b${acc[1]}\\b`, 'i').test(input.productTitle)) continue;
      comparable.push({ price, link });
    }

    if (!comparable.length) {
      return { ...empty(market, cur), status: 'no_results', explanation: 'No comparable retail listings were found for this product in the selected market.' };
    }
    const sorted = comparable.map((c) => c.price).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const kept = comparable.filter((c) => c.price >= median * 0.25 && c.price <= median * 4);
    if (!kept.length) {
      return { ...empty(market, cur), status: 'no_results', explanation: 'Retail results were too inconsistent to be comparable.' };
    }
    const ps = kept.map((c) => c.price);
    const confidence: ResearchData['confidence'] = kept.length >= 5 ? 'high' : kept.length >= 3 ? 'medium' : 'low';
    return {
      minPrice: round2(Math.min(...ps)), maxPrice: round2(Math.max(...ps)),
      avgPrice: round2(ps.reduce((a, b) => a + b, 0) / ps.length),
      sources: kept.slice(0, 5).map((c) => c.link), confidence,
      timestamp: new Date().toISOString(), market, currency: cur,
      status: 'ok', comparableCount: kept.length,
    };
  } catch (e: any) {
    return { ...empty(market, cur), status: 'error', explanation: `Retail research failed: ${e?.message || 'network error'}.` };
  }
}

function rowUsable(row: any, cjProductId: string, maxAgeHours: number): boolean {
  if (!row) return false;
  if (row.cj_product_id && String(row.cj_product_id) !== cjProductId) return false;
  if (row.status && row.status !== 'ok') return false;
  if (!['high', 'medium', 'low'].includes(row.confidence)) return false;
  const t = Date.parse(row.researched_at);
  if (!Number.isFinite(t) || Date.now() - t > maxAgeHours * 3600_000) return false;
  const min = Number(row.min_price), max = Number(row.max_price), avg = Number(row.avg_price);
  if (!(min > 0 && max > 0 && avg > 0 && min <= avg && avg <= max)) return false;
  const sources = Array.isArray(row.sources) ? row.sources : [];
  if (!sources.length || sources.some((s: any) => !/^https?:\/\//i.test(String(s)) || /example\.com/i.test(String(s)))) return false;
  return true;
}

function fromRow(row: any, market: string, currency: string): ResearchData {
  return {
    minPrice: Number(row.min_price), maxPrice: Number(row.max_price), avgPrice: Number(row.avg_price),
    sources: row.sources || [], confidence: row.confidence, timestamp: row.researched_at,
    market, currency, status: 'ok', comparableCount: row.comparable_count ?? undefined,
  };
}

/** Read-only cache lookup (used at import so no client research payload is trusted). */
export async function readCachedResearch(admin: any, input: CachedResearchInput, maxAgeHours = 72): Promise<ResearchData | null> {
  try {
    const { data } = await admin.from('retail_research_cache').select('*')
      .eq('product_title', input.productTitle)
      .eq('destination_country', input.destinationCountry.toUpperCase())
      .eq('currency_code', input.currency.toUpperCase())
      .maybeSingle();
    return rowUsable(data, input.cjProductId, maxAgeHours) ? fromRow(data, input.destinationCountry.toUpperCase(), input.currency.toUpperCase()) : null;
  } catch { return null; }
}

export async function researchRetailPriceCached(admin: any, input: CachedResearchInput, maxAgeHours = 72): Promise<ResearchData> {
  const cached = await readCachedResearch(admin, input, maxAgeHours);
  if (cached) return { ...cached, cacheHit: true };
  const fresh = await researchRetailPrice(input);
  if (fresh.status === 'ok' && fresh.confidence !== 'none') {
    try {
      await admin.from('retail_research_cache').upsert({
        product_title: input.productTitle, keywords: (input.keywords || []).join(' '),
        cj_product_id: input.cjProductId,
        destination_country: input.destinationCountry.toUpperCase(), currency_code: input.currency.toUpperCase(),
        min_price: fresh.minPrice, max_price: fresh.maxPrice, avg_price: fresh.avgPrice,
        sources: fresh.sources, confidence: fresh.confidence, status: 'ok',
        comparable_count: fresh.comparableCount ?? null, researched_at: fresh.timestamp,
      }, { onConflict: 'product_title,destination_country,currency_code' });
    } catch (e) { console.error('[retail-research] cache write failed:', e); }
  }
  return fresh;
}
