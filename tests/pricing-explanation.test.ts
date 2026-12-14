import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildDeterministicExplanation, explainPricing } from '@/lib/dropshipping/pricing-explanation';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('deterministic pricing explanation', () => {
  it('computes 1.58 and gross profit', () => {
    const e = buildDeterministicExplanation({ costUsd: 10, fxRate: 1, currency: 'USD' });
    expect(e.recommendedUsd).toBe(15.8);
    expect(e.recommendedStore).toBe(15.8);
    expect(e.grossProfitStore).toBe(5.8);
    expect(e.grossMarginPct).toBeCloseTo(36.7, 1);
    expect(e.source).toBe('deterministic');
  });
  it('flags invalid cost and missing FX', () => {
    const e = buildDeterministicExplanation({ costUsd: 0, fxRate: null, currency: 'NGN' });
    expect(e.warnings.length).toBeGreaterThanOrEqual(2);
    expect(e.recommendedStore).toBeNull();
  });
  it('works without Gemini key', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const e = await explainPricing({ costUsd: 10, fxRate: 1, currency: 'USD' });
    expect(e.source).toBe('deterministic');
    expect(e.recommendedStore).toBe(15.8);
  });
  it('Gemini cannot override the numbers', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'You should price this at $999 to maximise profit.' }] } }] }) })));
    const e = await explainPricing({ costUsd: 10, fxRate: 1, currency: 'USD' });
    expect(e.source).toBe('gemini');
    expect(e.recommendedUsd).toBe(15.8);
    expect(e.recommendedStore).toBe(15.8);
    expect(e.grossProfitStore).toBe(5.8);
  });
});
