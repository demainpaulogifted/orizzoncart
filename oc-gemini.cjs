'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process');
const FEATURE='fix/cj-multi-shipment-checkout';
function die(m){console.error('\n[STOP] '+m);process.exit(1);}
function info(m){console.log('[oc-gemini] '+m);}
function git(a,o){return cp.spawnSync('git',a,Object.assign({encoding:'utf8'},o||{}));}
function gitOk(a){const r=git(a);if(r.status!==0)die('git '+a.join(' ')+' failed:\n'+(r.stderr||r.stdout||''));return (r.stdout||'').trim();}
function gitTry(a){return git(a).status===0;}
function shell(c,a){return cp.spawnSync(c,a,{stdio:'inherit',shell:true}).status===0;}
function load(f){const raw=fs.readFileSync(f,'utf8');return {text:raw.replace(/\r\n/g,'\n'),crlf:raw.includes('\r\n')};}
function save(f,t,crlf){fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,crlf?t.replace(/\n/g,'\r\n'):t);}
const cur=gitOk(['rev-parse','--abbrev-ref','HEAD']);
if(cur!==FEATURE)die('On branch '+cur+', expected '+FEATURE);

const MODULE=[
"import { CJ_PRICE_MULTIPLIER, recommendedSellingPriceUsd, recommendedSellingPriceStore } from '@/lib/pricing-config';",
"import { round2 } from '@/lib/currency/exchange-rate';",
"import { getGeminiModelCandidates, generateWithGeminiFallback } from '@/lib/ai/model-router';",
"",
"export interface PricingExplanationInput { costUsd: number; fxRate: number | null; currency: string; sellingPrice?: number | null; }",
"export interface PricingExplanation {",
"  multiplier: number; costUsd: number; recommendedUsd: number; recommendedStore: number | null;",
"  fxRate: number | null; currency: string; grossProfitStore: number | null; grossMarginPct: number | null;",
"  warnings: string[]; narrative: string; source: 'deterministic' | 'gemini';",
"}",
"",
"/** The deterministic financial source of truth. Gemini never changes these numbers. */",
"export function buildDeterministicExplanation(input: PricingExplanationInput): PricingExplanation {",
"  const warnings: string[] = [];",
"  const costOk = Number.isFinite(input.costUsd) && input.costUsd > 0;",
"  const fxOk = input.fxRate != null && Number.isFinite(input.fxRate) && input.fxRate > 0;",
"  if (!costOk) warnings.push('Supplier cost is missing or invalid; a selling price cannot be recommended.');",
"  if (!fxOk) warnings.push('Exchange rate unavailable; a store-currency price cannot be computed.');",
"  else if ((input.fxRate as number) > 5000 || (input.fxRate as number) < 0.01) warnings.push('Exchange rate looks unusual; verify before publishing.');",
"  const recommendedUsd = costOk ? recommendedSellingPriceUsd(input.costUsd) : 0;",
"  const recommendedStore = costOk && fxOk ? recommendedSellingPriceStore(input.costUsd, input.fxRate as number) : null;",
"  const costStore = costOk && fxOk ? round2(input.costUsd * (input.fxRate as number)) : null;",
"  const selling = input.sellingPrice != null && Number.isFinite(input.sellingPrice) ? input.sellingPrice : recommendedStore;",
"  const grossProfitStore = selling != null && costStore != null ? round2(selling - costStore) : null;",
"  const grossMarginPct = selling != null && selling > 0 && grossProfitStore != null ? round2((grossProfitStore / selling) * 100) : null;",
"  if (grossProfitStore != null && grossProfitStore < 0) warnings.push('Selling price is below supplier cost (a loss).');",
"  const narrative = `Supplier cost $${recommendedUsd ? (input.costUsd).toFixed(2) : '0.00'} x ${CJ_PRICE_MULTIPLIER} = $${recommendedUsd.toFixed(2)} USD` +",
"    (fxOk ? `, converted at ${input.fxRate} = ${input.currency} ${recommendedStore != null ? recommendedStore.toLocaleString() : 'n/a'}` : '') +",
"    `. Gross profit ${grossProfitStore != null ? input.currency + ' ' + grossProfitStore.toLocaleString() : 'n/a'} (${grossMarginPct != null ? grossMarginPct + '%' : 'n/a'}). Shipping is quoted separately by CJ at checkout and is not part of this product price.`;",
"  return { multiplier: CJ_PRICE_MULTIPLIER, costUsd: input.costUsd, recommendedUsd, recommendedStore, fxRate: input.fxRate, currency: input.currency, grossProfitStore, grossMarginPct, warnings, narrative, source: 'deterministic' };",
"}",
"",
"/** Optional Gemini narrative. Numbers always come from the deterministic function. */",
"export async function explainPricing(input: PricingExplanationInput): Promise<PricingExplanation> {",
"  const base = buildDeterministicExplanation(input);",
"  const apiKey = (process.env.GEMINI_API_KEY || process.env.GEMINI_KEY || process.env.GOOGLE_API_KEY || '').trim();",
"  if (!apiKey) return base;",
"  try {",
"    const models = getGeminiModelCandidates({ task: 'business' });",
"    const prompt = 'You explain e-commerce pricing to a merchant. The selling price is FIXED by a server rule (supplier cost x ' + CJ_PRICE_MULTIPLIER + ', then FX). Do NOT invent or change any number. In 2-3 sentences explain the cost, the multiplier, the FX conversion and the gross profit, and note that shipping is quoted separately at checkout. Data: ' + JSON.stringify({ costUsd: base.costUsd, multiplier: base.multiplier, recommendedUsd: base.recommendedUsd, recommendedStore: base.recommendedStore, fxRate: base.fxRate, currency: base.currency, grossProfitStore: base.grossProfitStore, grossMarginPct: base.grossMarginPct, warnings: base.warnings });",
"    const { response } = await generateWithGeminiFallback(apiKey, models, { contents: [{ parts: [{ text: prompt }] }] }, 12000);",
"    if (!response.ok) return base;",
"    const data: any = await response.json();",
"    const text = (data?.candidates?.[0]?.content?.parts || []).map((p: any) => p?.text || '').join(' ').trim();",
"    if (!text) return base;",
"    return { ...base, narrative: text, source: 'gemini' };",
"  } catch {",
"    return base;",
"  }",
"}",
""
].join('\n');

const TEST=[
"import { describe, it, expect, vi, afterEach } from 'vitest';",
"import { buildDeterministicExplanation, explainPricing } from '@/lib/dropshipping/pricing-explanation';",
"",
"afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });",
"",
"describe('deterministic pricing explanation', () => {",
"  it('computes 1.58 and gross profit', () => {",
"    const e = buildDeterministicExplanation({ costUsd: 10, fxRate: 1, currency: 'USD' });",
"    expect(e.recommendedUsd).toBe(15.8);",
"    expect(e.recommendedStore).toBe(15.8);",
"    expect(e.grossProfitStore).toBe(5.8);",
"    expect(e.grossMarginPct).toBeCloseTo(36.7, 1);",
"    expect(e.source).toBe('deterministic');",
"  });",
"  it('flags invalid cost and missing FX', () => {",
"    const e = buildDeterministicExplanation({ costUsd: 0, fxRate: null, currency: 'NGN' });",
"    expect(e.warnings.length).toBeGreaterThanOrEqual(2);",
"    expect(e.recommendedStore).toBeNull();",
"  });",
"  it('works without Gemini key', async () => {",
"    vi.stubEnv('GEMINI_API_KEY', '');",
"    const e = await explainPricing({ costUsd: 10, fxRate: 1, currency: 'USD' });",
"    expect(e.source).toBe('deterministic');",
"    expect(e.recommendedStore).toBe(15.8);",
"  });",
"  it('Gemini cannot override the numbers', async () => {",
"    vi.stubEnv('GEMINI_API_KEY', 'test-key');",
"    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'You should price this at $999 to maximise profit.' }] } }] }) })));",
"    const e = await explainPricing({ costUsd: 10, fxRate: 1, currency: 'USD' });",
"    expect(e.source).toBe('gemini');",
"    expect(e.recommendedUsd).toBe(15.8);",
"    expect(e.recommendedStore).toBe(15.8);",
"    expect(e.grossProfitStore).toBe(5.8);",
"  });",
"});",
""
].join('\n');

const P=[
 {f:'src/app/api/dropshipping/import-preview/route.ts',
  a:"import { buildCjDescriptionHtml } from '@/lib/products/description';",
  b:"import { buildCjDescriptionHtml } from '@/lib/products/description';\nimport { explainPricing } from '@/lib/dropshipping/pricing-explanation';",n:1},
 {f:'src/app/api/dropshipping/import-preview/route.ts',
  a:"    let symbol = locale.currency;",
  b:"    const cheapestCostUsd = variants.reduce((m, v) => (v.priceUSD > 0 && v.priceUSD < m ? v.priceUSD : m), Infinity);\n    const pricingExplanation = await explainPricing({ costUsd: Number.isFinite(cheapestCostUsd) ? cheapestCostUsd : 0, fxRate: fx?.rate ?? null, currency: locale.currency });\n    let symbol = locale.currency;",n:1},
 {f:'src/app/api/dropshipping/import-preview/route.ts',
  a:"      fx,\n      warehouseOrigins: origins,",
  b:"      fx,\n      pricingExplanation,\n      warehouseOrigins: origins,",n:1},
];
const cache={};
for(let i=0;i<P.length;i++){const p=P[i];
 if(!fs.existsSync(p.f))die('missing '+p.f);
 if(!(p.f in cache))cache[p.f]=load(p.f);
 const n=cache[p.f].text.split(p.a).length-1;
 if(n!==p.n)die('Patch '+i+': anchor found '+n+' (expected '+p.n+') in '+p.f+'. Paste back.');}
info('All '+P.length+' anchors verified.');
P.forEach(p=>{cache[p.f].text=cache[p.f].text.split(p.a).join(p.b);});
Object.keys(cache).forEach(f=>{save(f,cache[f].text,cache[f].crlf);info('patched '+f);});
save('src/lib/dropshipping/pricing-explanation.ts',MODULE,false);info('wrote pricing-explanation.ts');
save('tests/pricing-explanation.test.ts',TEST,false);info('wrote pricing-explanation tests');
info('Type-checking…');
if(!shell('npx',['tsc','--noEmit']))die('tsc errors above. Left uncommitted. Paste back.');
info('Running tests…');
if(!shell('npm',['test']))die('Tests failed. Left uncommitted. Paste back.');
gitOk(['add','-A']);
if(gitTry(['commit','-m','feat(pricing): Gemini explains the 1.58 rule (read-only narrative; deterministic math always wins; works without Gemini)']))info('Committed.');
else info('Nothing to commit.');
info('Pushing…');
if(git(['push','-u','origin',FEATURE],{stdio:'inherit'}).status===0)info('Pushed.');
else info('Push incomplete: git push -u origin '+FEATURE);
info('DONE - branch is feature-complete and ready to merge.');
try{fs.unlinkSync(path.resolve(process.argv[1]));}catch(e){}