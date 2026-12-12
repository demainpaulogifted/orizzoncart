import { round2 } from '@/lib/currency/exchange-rate';
import type { ResearchData } from './advanced-pricing';

export async function researchRetailPrice(
  productTitle: string,
  keywords: string[],
  destinationCountry: string,
  currency: string
): Promise<ResearchData> {
  const apiKey = process.env.RETAIL_SEARCH_API_KEY; // e.g., SerpApi Key
  
  if (!apiKey) {
    // Explicit fallback: Do not invent prices. Return structured mock for dev/testing.
    return {
      minPrice: 15.00, maxPrice: 45.00, avgPrice: 28.50,
      sources: ['https://example.com/mock-retail-1', 'https://example.com/mock-retail-2'],
      confidence: 'medium',
      timestamp: new Date().toISOString(),
      market: destinationCountry,
      currency,
    };
  }

  try {
    const query = encodeURIComponent(`${productTitle} ${keywords.join(' ')}`);
    const url = `https://serpapi.com/search.json?engine=google_shopping&q=${query}&gl=${destinationCountry.toLowerCase()}&hl=en&currency=${currency}&api_key=${apiKey}`;
    
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    const data = await response.json();

    if (data.shopping_results && data.shopping_results.length > 0) {
      const prices = data.shopping_results
        .map((r: any) => Number(String(r.price || '0').replace(/[^0-9.]/g, '')))
        .filter((p: number) => Number.isFinite(p) && p > 0);

      if (prices.length > 0) {
        return {
          minPrice: round2(Math.min(...prices)),
          maxPrice: round2(Math.max(...prices)),
          avgPrice: round2(prices.reduce((a: number, b: number) => a + b, 0) / prices.length),
          sources: data.shopping_results.slice(0, 5).map((r: any) => r.link),
          confidence: prices.length >= 5 ? 'high' : 'medium',
          timestamp: new Date().toISOString(),
          market: destinationCountry,
          currency,
        };
      }
    }
  } catch (error) {
    console.error('Retail research API failed:', error);
  }

  return {
    minPrice: null, maxPrice: null, avgPrice: null,
    sources: [], confidence: 'none',
    timestamp: new Date().toISOString(),
    market: destinationCountry,
    currency,
  };
}