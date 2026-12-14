'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process');
function die(m){console.error('\n[STOP] '+m);process.exit(1);}
function info(m){console.log('[oc-main-modal] '+m);}
function git(a,o){return cp.spawnSync('git',a,Object.assign({encoding:'utf8'},o||{}));}
function gitOk(a){const r=git(a);if(r.status!==0)die('git '+a.join(' ')+' failed:\n'+(r.stderr||r.stdout||''));return (r.stdout||'').trim();}
function gitTry(a){return git(a).status===0;}
function shell(c,a){return cp.spawnSync(c,a,{stdio:'inherit',shell:true}).status===0;}
function load(f){const raw=fs.readFileSync(f,'utf8');return {text:raw.replace(/\r\n/g,'\n'),crlf:raw.includes('\r\n')};}
function save(f,t,crlf){fs.writeFileSync(f,crlf?t.replace(/\n/g,'\r\n'):t);}
const L=a=>a.join('\n');

gitOk(['checkout','main']);
gitOk(['pull','--ff-only','origin','main']);
info('On main at '+gitOk(['rev-parse','--short','HEAD']));

const P=[
 {f:'src/lib/dropshipping/advanced-pricing.ts',
  a:"  targetGrossMargin: 0.37, minGrossMargin: 0, fixedMarkup: 0,",
  b:"  targetGrossMargin: 0.37, minGrossMargin: 0, fixedMarkup: 0.2,",n:1},
 {f:'src/lib/dropshipping/advanced-pricing.ts',
  a:"export function validateApprovedPrice(price: unknown, landedCost: number, _cfg: PricingConfig):",
  b:"export function validateApprovedPrice(price: unknown, landedCost: number, cfg: PricingConfig):",n:1},
 {f:'src/lib/dropshipping/advanced-pricing.ts',
  a:"  const minRequired = round2(landedCost); // product cost only; shipping excluded",
  b:"  const minRequired = round2(minimumRequiredPrice(landedCost, cfg)); // floor = product cost x1.2; shipping excluded",n:1},
 {f:'tests/advanced-pricing.test.ts',
  a:"  it('accepts price at or above cost', () => { expect(validateApprovedPrice(20, 8, cfg).ok).toBe(true); expect(validateApprovedPrice(8, 8, cfg).ok).toBe(true); });",
  b:"  it('accepts price at or above the 1.2x floor', () => { expect(validateApprovedPrice(20, 8, cfg).ok).toBe(true); expect(validateApprovedPrice(9.6, 8, cfg).ok).toBe(true); });",n:1},
 {f:'src/components/cj/CjProductPricingReview.tsx',
  a:L([
"            <p className=\"text-gray-600\">",
"              Cost: <strong>{formatCurrency(v.cjCostUsd, 'USD')}</strong>",
"              {v.supplierCostStore != null && <> ≈ {formatCurrency(v.supplierCostStore, cur)}</>}",
"              {' · '}Shipping: {v.shippingStatus === 'quoted' && v.shippingCostStore != null",
"                ? <strong>{formatCurrency(v.shippingCostStore, cur)} ({formatCurrency(v.shippingUsd, 'USD')})</strong>",
"                : <span className=\"text-amber-600 font-bold\">Unavailable</span>}",
"            </p>",
"            <p className=\"text-gray-600\">",
"              Landed: <strong>{v.landedCost != null ? formatCurrency(v.landedCost, cur) : '—'}</strong>",
"              {!v.landedCostComplete && <span className=\"text-amber-600\"> (product only)</span>}",
"              {' · '}Min: {v.minProfitablePrice != null ? formatCurrency(v.minProfitablePrice, cur) : '—'}",
"            </p>"]),
  b:L([
"            <p className=\"text-gray-600\">",
"              Cost: <strong>{formatCurrency(v.cjCostUsd, 'USD')}</strong>",
"              {v.supplierCostStore != null && <> ≈ {formatCurrency(v.supplierCostStore, cur)}</>}",
"            </p>",
"            <p className=\"text-gray-600\">",
"              Min: {v.minProfitablePrice != null ? formatCurrency(v.minProfitablePrice, cur) : '—'}",
"            </p>"]),n:1},
 {f:'src/components/cj/CjProductPricingReview.tsx',
  a:"<span>{research.explanation || 'Retail research unavailable — margin-based pricing is used. You can still import.'}</span>",
  b:"<span>Retail comparison is unavailable for this market — pricing uses the universal 1.58 rule. You can still import.</span>",n:1},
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
info('Type-checking…');
if(!shell('npx',['tsc','--noEmit']))die('tsc errors. Left uncommitted.');
info('Running tests…');
if(!shell('npm',['test']))die('Tests failed. Left uncommitted.');
gitOk(['add','-A']);
if(gitTry(['commit','-m','fix(import): hide shipping + landed from import modal; Min floor = cost x1.2; neutral retail-unavailable note']))info('Committed.');
else info('Nothing to commit.');
info('Pushing to main…');
if(git(['push','origin','main'],{stdio:'inherit'}).status===0)info('Pushed to main. Vercel will redeploy.');
else die('Push failed.');
info('DONE.');
try{fs.unlinkSync(path.resolve(process.argv[1]));}catch(e){}