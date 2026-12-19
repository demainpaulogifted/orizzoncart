import { CJ_PRICE_MULTIPLIER, recommendedSellingPriceUsd, recommendedSellingPriceStore } from '@/lib/pricing-config';
import { round2 } from '@/lib/currency/exchange-rate';
import { getGeminiModelCandidates, generateWithGeminiFallback } from '@/lib/ai/model-router';

export interface PricingExplanationInput { costUsd: number; fxRate: number | null; currency: string; sellingPrice?: number | null; }
export interface PricingExplanation {
  multiplier: number; costUsd: number; recommendedUsd: number; recommendedStore: number | null;
  fxRate: number | null; currency: string; grossProfitStore: number | null; grossMarginPct: number | null;
  warnings: string[]; narrative: string; source: 'deterministic' | 'gemini';
}

/** The deterministic financial source of truth. Gemini never changes these numbers. */
export function buildDeterministicExplanation(input: PricingExplanationInput): PricingExplanation {
  const warnings: string[] = [];
  const costOk = Number.isFinite(input.costUsd) && input.costUsd > 0;
  const fxOk = input.fxRate != null && Number.isFinite(input.fxRate) && input.fxRate > 0;
  if (!costOk) warnings.push('Supplier cost is missing or invalid; a selling price cannot be recommended.');
  if (!fxOk) warnings.push('Exchange rate unavailable; a store-currency price cannot be computed.');
  else if ((input.fxRate as number) > 5000 || (input.fxRate as number) < 0.01) warnings.push('Exchange rate looks unusual; verify before publishing.');
  const recommendedUsd = costOk ? recommendedSellingPriceUsd(input.costUsd) : 0;
  const recommendedStore = costOk && fxOk ? recommendedSellingPriceStore(input.costUsd, input.fxRate as number) : null;
  const costStore = costOk && fxOk ? round2(input.costUsd * (input.fxRate as number)) : null;
  const selling = input.sellingPrice != null && Number.isFinite(input.sellingPrice) ? input.sellingPrice : recommendedStore;
  const grossProfitStore = selling != null && costStore != null ? round2(selling - costStore) : null;
  const grossMarginPct = selling != null && selling > 0 && grossProfitStore != null ? round2((grossProfitStore / selling) * 100) : null;
  if (grossProfitStore != null && grossProfitStore < 0) warnings.push('Selling price is below supplier cost (a loss).');
  const narrative = `Supplier cost $${recommendedUsd ? (input.costUsd).toFixed(2) : '0.00'} x ${CJ_PRICE_MULTIPLIER} = $${recommendedUsd.toFixed(2)} USD` +
    (fxOk ? `, converted at ${input.fxRate} = ${input.currency} ${recommendedStore != null ? recommendedStore.toLocaleString() : 'n/a'}` : '') +
    `. Gross profit ${grossProfitStore != null ? input.currency + ' ' + grossProfitStore.toLocaleString() : 'n/a'} (${grossMarginPct != null ? grossMarginPct + '%' : 'n/a'}). Delivery is quoted separately by CJ at checkout and is not part of this product price.`;
  return { multiplier: CJ_PRICE_MULTIPLIER, costUsd: input.costUsd, recommendedUsd, recommendedStore, fxRate: input.fxRate, currency: input.currency, grossProfitStore, grossMarginPct, warnings, narrative, source: 'deterministic' };
}

/** Optional Gemini narrative. Numbers always come from the deterministic function. */
export async function explainPricing(input: PricingExplanationInput): Promise<PricingExplanation> {
  const base = buildDeterministicExplanation(input);
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GEMINI_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) return base;
  try {
    const models = getGeminiModelCandidates({ task: 'business' });
    const prompt = 'You explain e-commerce pricing to a merchant. The selling price is FIXED by a server rule (supplier cost x ' + CJ_PRICE_MULTIPLIER + ', then FX). Do NOT invent or change any number. In 2-3 sentences explain the cost, the multiplier, the FX conversion and the gross profit, and note that shipping is quoted separately at checkout. Data: ' + JSON.stringify({ costUsd: base.costUsd, multiplier: base.multiplier, recommendedUsd: base.recommendedUsd, recommendedStore: base.recommendedStore, fxRate: base.fxRate, currency: base.currency, grossProfitStore: base.grossProfitStore, grossMarginPct: base.grossMarginPct, warnings: base.warnings });
    const { response } = await generateWithGeminiFallback(apiKey, models, { contents: [{ parts: [{ text: prompt }] }] }, 12000);
    if (!response.ok) return base;
    const data: any = await response.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p: any) => p?.text || '').join(' ').trim();
    if (!text) return base;
    return { ...base, narrative: text, source: 'gemini' };
  } catch {
    return base;
  }
}
