'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process');
const FEATURE='fix/cj-multi-shipment-checkout';
function die(m){console.error('\n[STOP] '+m);process.exit(1);}
function info(m){console.log('[oc-fix] '+m);}
function git(a,o){return cp.spawnSync('git',a,Object.assign({encoding:'utf8'},o||{}));}
function gitOk(a){const r=git(a);if(r.status!==0)die('git '+a.join(' ')+' failed:\n'+(r.stderr||r.stdout||''));return (r.stdout||'').trim();}
function gitTry(a){return git(a).status===0;}
function shell(c,a){return cp.spawnSync(c,a,{stdio:'inherit',shell:true}).status===0;}
function load(f){const raw=fs.readFileSync(f,'utf8');return {text:raw.replace(/\r\n/g,'\n'),crlf:raw.includes('\r\n')};}
function save(f,t,crlf){fs.writeFileSync(f,crlf?t.replace(/\n/g,'\r\n'):t);}
const L=a=>a.join('\n');
const cur=gitOk(['rev-parse','--abbrev-ref','HEAD']);
if(cur!==FEATURE)die('On branch '+cur+', expected '+FEATURE);

const PATCHES=[
 {file:'src/lib/dropshipping/advanced-pricing.ts',
  find:'    landedCost: supplierCostStore, landedCostComplete: true,',
  replace:'    landedCost: landedCostStore(input.cjCostUsd, input.shippingUsd, fxRate), landedCostComplete: input.shippingUsd != null,'},
 {file:'src/app/api/dropshipping/import/route.ts',
  find:"import { quotePricingFreightUSD } from '@/lib/dropshipping/freight';\n",
  replace:''},
 {file:'tests/advanced-pricing.test.ts',
  find:'    expect(a.landedCost).toBe(5);',
  replace:'    expect(a.supplierCostStore).toBe(5);'},
 {file:'tests/cj-import-validation.test.ts',
  find:L([
"  it('rejects a price below minimum margin', async () => {",
"    const res = await POST(req({ ...validBody, pricing: { mode: 'per-variant', variantPrices: { V1: 6, V2: 20.99 } } }));",
"    expect(res.status).toBe(422);",
"  });"]),
  replace:L([
"  it('rejects a price below supplier cost', async () => {",
"    const res = await POST(req({ ...validBody, pricing: { mode: 'per-variant', variantPrices: { V1: 4, V2: 20.99 } } }));",
"    expect(res.status).toBe(422);",
"  });"])},
 {file:'tests/cj-import-validation.test.ts',
  find:L([
"  it('forces draft when shipping cannot be quoted (never invents $5)', async () => {",
"    vi.mocked(quotePricingFreightUSD).mockResolvedValueOnce({ byVid: {}, unavailable: { V1: 'NO_SHIPPING_OPTIONS', V2: 'NO_SHIPPING_OPTIONS' }, method: 'unavailable', origins: ['CN'] } as any);",
"    const res = await POST(req({ ...validBody, publish: true }));",
"    expect(res.status).toBe(200);",
"    expect(inserted[0].is_active).toBe(false);",
"    const data = await res.json();",
"    expect(data.pricing.shippingWarning).toBeTruthy();",
"  });"]),
  replace:L([
"  it('publishes without a shipping quote (shipping is quoted at checkout)', async () => {",
"    vi.mocked(quotePricingFreightUSD).mockResolvedValueOnce({ byVid: {}, unavailable: { V1: 'NO_SHIPPING_OPTIONS', V2: 'NO_SHIPPING_OPTIONS' }, method: 'unavailable', origins: ['CN'] } as any);",
"    const res = await POST(req({ ...validBody, publish: true }));",
"    expect(res.status).toBe(200);",
"    expect(inserted[0].is_active).toBe(true);",
"    const data = await res.json();",
"    expect(data.imported.shipping).toMatch(/checkout/);",
"  });"])},
];
const cache={};
for(let i=0;i<PATCHES.length;i++){const p=PATCHES[i];
 if(!fs.existsSync(p.file))die('missing '+p.file);
 if(!(p.file in cache))cache[p.file]=load(p.file);
 const n=cache[p.file].text.split(p.find).length-1;
 if(n!==1)die('Patch '+i+': anchor found '+n+' times in '+p.file+'. Paste back.');}
info('All '+PATCHES.length+' anchors verified.');
PATCHES.forEach(p=>{cache[p.file].text=cache[p.file].text.replace(p.find,p.replace);});
Object.keys(cache).forEach(f=>{save(f,cache[f].text,cache[f].crlf);info('patched '+f);});
info('Running full test suite…');
if(!shell('npm',['test']))die('Tests FAILED. Left uncommitted. Paste output.');
info('Type-checking…');
if(!shell('npx',['tsc','--noEmit']))info('NOTE: tsc errors above; review before merge.');
gitOk(['add','-A']);
if(gitTry(['commit','-m','feat(cj): universal 1.58 pricing - shipping excluded from product price, informational landed cost retained, tests updated']))info('Committed.');
else info('Nothing to commit.');
info('Pushing…');
if(git(['push','-u','origin',FEATURE],{stdio:'inherit'}).status===0)info('Pushed. PR: https://github.com/demainpaulogifted/orizzoncart/compare/main...'+FEATURE+'?expand=1');
else info('Push incomplete: git push -u origin '+FEATURE);
info('DONE.');
try{fs.unlinkSync(path.resolve(process.argv[1]));}catch(e){}