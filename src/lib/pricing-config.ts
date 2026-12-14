import { round2 } from '@/lib/currency/exchange-rate';

/** Central pricing rule. 1.58 is the single source of truth. Shipping is NEVER included. */
export const CJ_PRICE_MULTIPLIER = 1.58;

export function recommendedSellingPriceUsd(costUsd: number): number {
  if (!Number.isFinite(costUsd) || costUsd <= 0) throw new Error('Invalid supplier cost');
  return round2(costUsd * CJ_PRICE_MULTIPLIER);
}

export function recommendedSellingPriceStore(costUsd: number, fxRate: number): number {
  return round2(recommendedSellingPriceUsd(costUsd) * fxRate);
}
