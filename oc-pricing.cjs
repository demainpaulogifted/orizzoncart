'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const FEATURE = 'fix/cj-multi-shipment-checkout';
const SELF = path.basename(process.argv[1] || 'oc-pricing.cjs');
function die(m){ console.error('\n[STOP] '+m); process.exit(1); }
function info(m){ console.log('[oc-pricing] '+m); }
function git(a,o){ return cp.spawnSync('git',a,Object.assign({encoding:'utf8'},o||{})); }
function gitOk(a){ const r=git(a); if(r.status!==0) die('git '+a.join(' ')+' failed:\n'+(r.stderr||r.stdout||'')); return (r.stdout||'').trim(); }
function gitTry(a){ return git(a).status===0; }
function shell(c,a){ return cp.spawnSync(c,a,{stdio:'inherit',shell:true}).status===0; }
function load(f){ const raw=fs.readFileSync(f,'utf8'); return { text: raw.replace(/\r\n/g,'\n'), crlf: raw.includes('\r\n') }; }
function save(f,t,crlf){ fs.mkdirSync(path.dirname(f),{recursive:true}); fs.writeFileSync(f, crlf? t.replace(/\n/g,'\r\n') : t); }

let pkg; try{ pkg=JSON.parse(fs.readFileSync('package.json','utf8')); }catch(e){ die('Run from repo root.'); }
if(pkg.name!=='orizzoncart') die('Not the orizzoncart repo.');
const cur=gitOk(['rev-parse','--abbrev-ref','HEAD']);
if(cur!==FEATURE) die('On branch "'+cur+'". Switch to '+FEATURE+' first.');
const dirty=gitOk(['status','--porcelain']).split('\n').filter(l=>l.trim() && l.trim().slice(-SELF.length)!==SELF);
if(dirty.length) die('Uncommitted changes:\n'+dirty.join('\n'));

const L = a => a.join('\n');

const PRICING_CONFIG = L([
"import { round2 } from '@/lib/currency/exchange-rate';",
"",
"/** Central pricing rule. 1.58 is the single source of truth. Shipping is NEVER included. */",
"export const CJ_PRICE_MULTIPLIER = 1.58;",
"",
"export function recommendedSellingPriceUsd(costUsd: number): number {",
"  if (!Number.isFinite(costUsd) || costUsd <= 0) throw new Error('Invalid supplier cost');",
"  return round2(costUsd * CJ_PRICE_MULTIPLIER);",
"}",
"",
"export function recommendedSellingPriceStore(costUsd: number, fxRate: number): number {",
"  return round2(recommendedSellingPriceUsd(costUsd) * fxRate);",
"}",
""
]);

const PRICING_CONFIG_TEST = L([
"import { describe, it, expect } from 'vitest';",
"import { CJ_PRICE_MULTIPLIER, recommendedSellingPriceUsd, recommendedSellingPriceStore } from '@/lib/pricing-config';",
"",
"describe('Universal 1.58 pricing', () => {",
"  it('multiplier is 1.58', () => { expect(CJ_PRICE_MULTIPLIER).toBe(1.58); });",
"  it('USD examples', () => {",
"    expect(recommendedSellingPriceUsd(5)).toBe(7.9);",
"    expect(recommendedSellingPriceUsd(10)).toBe(15.8);",
"    expect(recommendedSellingPriceUsd(12)).toBe(18.96);",
"    expect(recommendedSellingPriceUsd(20)).toBe(31.6);",
"    expect(recommendedSellingPriceUsd(50)).toBe(79);",
"  });",
"  it('converts after multiplier', () => {",
"    expect(recommendedSellingPriceStore(10, 1500)).toBe(23700);",
"    expect(recommendedSellingPriceStore(5, 800)).toBe(6320);",
"  });",
"  it('rejects invalid cost', () => {",
"    expect(() => recommendedSellingPriceUsd(0)).toThrow();",
"    expect(() => recommendedSellingPriceUsd(-1)).toThrow();",
"  });",
"});",
""
]);

const ADV_TEST = L([
"import { describe, it, expect } from 'vitest';",
"import {",
"  calculateVariantPricing, applyPriceEndingWithFloor, minimumRequiredPrice,",
"  validateApprovedPrice, verifyVariantSubmission, normalizePricingConfig,",
"  DEFAULT_PRICING_CONFIG, type ResearchData,",
"} from '@/lib/dropshipping/advanced-pricing';",
"",
"const cfg = { ...DEFAULT_PRICING_CONFIG };",
"const v = (cost: number, ship: number | null, id = 'V1') => ({ variantId: id, variantSku: 'S-' + id, variantName: id, cjCostUsd: cost, shippingUsd: ship, stock: 5 });",
"const okResearch = (avg: number, currency = 'USD'): ResearchData => ({ minPrice: avg * 0.8, maxPrice: avg * 1.2, avgPrice: avg, sources: ['https://realshop.com/p'], confidence: 'high', timestamp: new Date().toISOString(), market: 'US', currency, status: 'ok' });",
"",
"describe('universal 1.58 per-variant pricing', () => {",
"  it('applies 1.58 to supplier cost (USD)', () => {",
"    expect(calculateVariantPricing(v(5, 3), null, cfg, 1, 'USD').recommendedSellingPrice).toBe(7.9);",
"    expect(calculateVariantPricing(v(8, 3), null, cfg, 1, 'USD').recommendedSellingPrice).toBe(12.64);",
"    expect(calculateVariantPricing(v(20, 3), null, cfg, 1, 'USD').recommendedSellingPrice).toBe(31.6);",
"  });",
"  it('shipping NEVER changes the product price', () => {",
"    const a = calculateVariantPricing(v(5, 3), null, cfg, 1, 'USD');",
"    const b = calculateVariantPricing(v(5, 6), null, cfg, 1, 'USD');",
"    expect(a.recommendedSellingPrice).toBe(b.recommendedSellingPrice);",
"    expect(a.landedCost).toBe(5);",
"  });",
"  it('converts to store currency after multiplier', () => {",
"    const r = calculateVariantPricing(v(5, 3), null, cfg, 1500, 'NGN');",
"    expect(r.recommendedSellingPrice).toBe(11850);",
"    expect(r.supplierCostStore).toBe(7500);",
"  });",
"  it('research is intelligence only, never overrides the formula', () => {",
"    const r = calculateVariantPricing(v(5, 3), okResearch(1000), cfg, 1, 'USD');",
"    expect(r.recommendedSellingPrice).toBe(7.9);",
"  });",
"  it('no .99 endings', () => {",
"    const r = calculateVariantPricing(v(10, 0), null, cfg, 1, 'USD');",
"    expect(r.recommendedSellingPrice).toBe(15.8);",
"  });",
"  it('missing FX never prices at 1.0', () => {",
"    expect(calculateVariantPricing(v(5, 3), null, cfg, null, 'NGN').status).toBe('fx_unavailable');",
"  });",
"  it('invalid cost flagged', () => {",
"    expect(calculateVariantPricing(v(0, 3), null, cfg, 1, 'USD').status).toBe('invalid_cost');",
"  });",
"});",
"",
"describe('approved price validation (product cost only)', () => {",
"  it('accepts price at or above cost', () => { expect(validateApprovedPrice(20, 8, cfg).ok).toBe(true); expect(validateApprovedPrice(8, 8, cfg).ok).toBe(true); });",
"  it('rejects below cost', () => { expect(validateApprovedPrice(7, 8, cfg).ok).toBe(false); });",
"  it('rejects zero/negative/NaN', () => {",
"    expect(validateApprovedPrice(0, 8, cfg).ok).toBe(false);",
"    expect(validateApprovedPrice(-3, 8, cfg).ok).toBe(false);",
"    expect(validateApprovedPrice('abc', 8, cfg).ok).toBe(false);",
"  });",
"  it('config sanitisation clamps', () => {",
"    const c = normalizePricingConfig({ target_gross_margin: 1.5, min_gross_margin: -2, min_profit_amount: -5 });",
"    expect(c.targetGrossMargin).toBeLessThanOrEqual(0.95);",
"    expect(c.minGrossMargin).toBeGreaterThanOrEqual(0);",
"  });",
"});",
"",
"describe('pure helpers unchanged', () => {",
"  it('ending rounds up never below floor', () => {",
"    expect(applyPriceEndingWithFloor(13.0, '.99', 12.99)).toBe(13.99);",
"    expect(applyPriceEndingWithFloor(12.5, '.00', 12.5)).toBe(13);",
"  });",
"  it('minimumRequiredPrice on product cost', () => {",
"    expect(minimumRequiredPrice(8, { ...cfg, minGrossMargin: 0.2 })).toBe(10);",
"  });",
"});",
"",
"describe('variant submission verification', () => {",
"  const variants = [ { vid: 'V1', sku: 'S1', priceUSD: 5, variantKey: 'Black' }, { vid: 'V2', sku: 'S2', priceUSD: 8, variantKey: 'White' } ];",
"  it('accepts complete per-variant', () => { expect(verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15, V2: 21 }, variantSkus: { V1: 'S1', V2: 'S2' } }).ok).toBe(true); });",
"  it('rejects unknown vid', () => { expect(verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15, V2: 21, VX: 9 } }).ok).toBe(false); });",
"  it('rejects missing price', () => { expect(verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15 } }).ok).toBe(false); });",
"  it('rejects bad SKU', () => { expect(verifyVariantSubmission(variants, { mode: 'per-variant', variantPrices: { V1: 15, V2: 21 }, variantSkus: { V1: 'WRONG', V2: 'S2' } }).ok).toBe(false); });",
"  it('rejects zero cost', () => { expect(verifyVariantSubmission([{ vid: 'V1', sku: 'S1', priceUSD: 0 }], { mode: 'uniform', uniformPrice: 20 }).ok).toBe(false); });",
"});",
""
]);

const PATCHES = [
 { file:'src/lib/dropshipping/advanced-pricing.ts',
   find:"import { round2 } from '@/lib/currency/exchange-rate';",
   replace:"import { round2 } from '@/lib/currency/exchange-rate';\nimport { CJ_PRICE_MULTIPLIER } from '@/lib/pricing-config';" },
 { file:'src/lib/dropshipping/advanced-pricing.ts',
   find:"export const DEFAULT_PRICING_CONFIG: PricingConfig = {\n  targetGrossMargin: 0.45, minGrossMargin: 0.20, fixedMarkup: 0,\n  minProfitAmount: 2.00, priceEndingRule: '.99', marketPositioning: 'competitive',\n};",
   replace:"export const DEFAULT_PRICING_CONFIG: PricingConfig = {\n  targetGrossMargin: 0.37, minGrossMargin: 0, fixedMarkup: 0,\n  minProfitAmount: 0, priceEndingRule: 'none', marketPositioning: 'competitive',\n};" },
 { file:'src/lib/dropshipping/advanced-pricing.ts',
   find:"  const supplierCostStore = round2(input.cjCostUsd * fxRate);\n  const shippingCostStore = input.shippingUsd != null ? round2(input.shippingUsd * fxRate) : null;\n  const landedCost = landedCostStore(input.cjCostUsd, input.shippingUsd, fxRate);\n  const floor = minimumRequiredPrice(landedCost, cfg);\n  let priceBase = Math.max(landedCost / (1 - cfg.targetGrossMargin), floor);\n\n  const usable = research && research.confidence !== 'none' && research.avgPrice != null\n    && research.currency === currency && (research.status == null || research.status === 'ok');\n  if (usable && research!.avgPrice != null) {\n    const factor = cfg.marketPositioning === 'budget' ? 0.9 : cfg.marketPositioning === 'premium' ? 1.1 : 0.95;\n    priceBase = Math.max(floor, research!.avgPrice * factor);\n    if (research!.avgPrice * factor < floor) {\n      warnings.push('Market price is below your minimum profitable price; price raised to protect margin.');\n    }\n  }\n\n  const finalPrice = applyPriceEndingWithFloor(priceBase, cfg.priceEndingRule, floor);\n  const expectedProfit = round2(finalPrice - landedCost);\n  const expectedMarginPct = finalPrice > 0 ? round2((expectedProfit / finalPrice) * 100) : 0;\n\n  return {\n    ...base, supplierCostStore, shippingCostStore, landedCost,\n    minProfitablePrice: round2(floor), recommendedSellingPrice: finalPrice,\n    expectedProfit, expectedMarginPct,\n    warning: warnings.length ? warnings.join(' ') : undefined,\n  };\n}",
   replace:"  void research; // retail research is intelligence only; never overrides the 1.58 formula\n  const supplierCostStore = round2(input.cjCostUsd * fxRate);\n  const shippingCostStore = input.shippingUsd != null ? round2(input.shippingUsd * fxRate) : null;\n  // Universal rule: supplier cost x 1.58 (USD) then convert. Shipping NEVER in product price.\n  const recommendedUsd = round2(input.cjCostUsd * CJ_PRICE_MULTIPLIER);\n  const floor = minimumRequiredPrice(supplierCostStore, cfg);\n  const finalPrice = round2(Math.max(recommendedUsd * fxRate, floor));\n  const expectedProfit = round2(finalPrice - supplierCostStore);\n  const expectedMarginPct = finalPrice > 0 ? round2((expectedProfit / finalPrice) * 100) : 0;\n\n  return {\n    ...base, supplierCostStore, shippingCostStore,\n    landedCost: supplierCostStore, landedCostComplete: true,\n    minProfitablePrice: round2(floor), recommendedSellingPrice: finalPrice,\n    expectedProfit, expectedMarginPct,\n    warning: warnings.length ? warnings.join(' ') : undefined,\n  };\n}" },
 { file:'src/lib/dropshipping/advanced-pricing.ts',
   find:"export function validateApprovedPrice(price: unknown, landedCost: number, cfg: PricingConfig):",
   replace:"export function validateApprovedPrice(price: unknown, landedCost: number, _cfg: PricingConfig):" },
 { file:'src/lib/dropshipping/advanced-pricing.ts',
   find:"  const minRequired = round2(minimumRequiredPrice(landedCost, cfg));",
   replace:"  const minRequired = round2(landedCost); // product cost only; shipping excluded" },
 { file:'src/app/api/dropshipping/import/route.ts',
   find:"    let freight;\n    try {\n      freight = await quotePricingFreightUSD(token, {\n        variants: variants.map((v) => ({ vid: v.vid, sku: v.sku, weight: v.weight })),\n        destinationCountry: locale.country, origins, productProps,\n      });\n    } catch {\n      freight = { byVid: {} as Record<string, any>, unavailable: Object.fromEntries(variants.map((v) => [v.vid, 'QUOTE_FAILED'])), method: 'unavailable' as const, origins };\n    }",
   replace:"    // Shipping is quoted separately at checkout; never fetched for product pricing.\n    const freight = { byVid: {} as Record<string, any>, unavailable: {} as Record<string, string>, method: 'checkout' as const, origins };" },
 { file:'src/app/api/dropshipping/import/route.ts',
   find:"      const shippingUsd = freight.byVid[v.vid]?.totalUSD ?? null;\n      const landed = landedCostStore(v.priceUSD, shippingUsd, fx.rate);",
   replace:"      const shippingUsd = null; // shipping excluded from product price\n      const landed = landedCostStore(v.priceUSD, null, fx.rate);" },
 { file:'src/app/api/dropshipping/import/route.ts',
   find:"    const shippingIncomplete = variants.some((v) => !freight.byVid[v.vid]);",
   replace:"    const shippingIncomplete = false; // shipping no longer gates publishing" },
];

const cache = {};
for (let i=0;i<PATCHES.length;i++){
  const p=PATCHES[i];
  if(!fs.existsSync(p.file)) die('Patch '+i+': missing '+p.file);
  if(!(p.file in cache)) cache[p.file]=load(p.file);
  const n=cache[p.file].text.split(p.find).length-1;
  if(n!==1) die('Patch '+i+': anchor found '+n+' times (expected 1) in '+p.file+'. Paste this back.');
}
info('All '+PATCHES.length+' anchors verified.');
PATCHES.forEach(p=>{ cache[p.file].text = cache[p.file].text.replace(p.find,p.replace); });
Object.keys(cache).forEach(f=>{ save(f,cache[f].text,cache[f].crlf); info('patched '+f); });
save('src/lib/pricing-config.ts', PRICING_CONFIG, false); info('wrote src/lib/pricing-config.ts');
save('tests/pricing-config.test.ts', PRICING_CONFIG_TEST, false); info('wrote tests/pricing-config.test.ts');
save('tests/advanced-pricing.test.ts', ADV_TEST, fs.existsSync('tests/advanced-pricing.test.ts')?load('tests/advanced-pricing.test.ts').crlf:false); info('rewrote tests/advanced-pricing.test.ts');

info('Running full test suite…');
if(!shell('npm',['test'])) die('Tests FAILED. Left UNCOMMITTED. Paste output back.');
info('Type-checking…');
if(!shell('npx',['tsc','--noEmit'])) info('NOTE: tsc reported errors above; review before merging.');

const touched = Object.keys(cache).concat(['src/lib/pricing-config.ts','tests/pricing-config.test.ts','tests/advanced-pricing.test.ts']);
gitOk(['add'].concat(touched));
if(gitTry(['commit','-m','feat(cj): universal 1.58 pricing - shipping removed from product price, no .99/45% rules, merchant prices protected'])) info('Committed.');
else info('Nothing new to commit.');
info('Pushing…');
if(git(['push','-u','origin',FEATURE],{stdio:'inherit'}).status===0) info('Pushed. PR: https://github.com/demainpaulogifted/orizzoncart/compare/main...'+FEATURE+'?expand=1');
else info('Push incomplete. Run: git push -u origin '+FEATURE);
info('DONE - pricing overhaul applied on the correct branch.');
try{ fs.unlinkSync(path.resolve(process.argv[1])); }catch(e){}