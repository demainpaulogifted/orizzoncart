'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process');
const FEATURE='fix/cj-multi-shipment-checkout';
function die(m){console.error('\n[STOP] '+m);process.exit(1);}
function info(m){console.log('[oc-final] '+m);}
function git(a,o){return cp.spawnSync('git',a,Object.assign({encoding:'utf8'},o||{}));}
function gitOk(a){const r=git(a);if(r.status!==0)die('git '+a.join(' ')+' failed:\n'+(r.stderr||r.stdout||''));return (r.stdout||'').trim();}
function gitTry(a){return git(a).status===0;}
function shell(c,a){return cp.spawnSync(c,a,{stdio:'inherit',shell:true}).status===0;}
function load(f){const raw=fs.readFileSync(f,'utf8');return {text:raw.replace(/\r\n/g,'\n'),crlf:raw.includes('\r\n')};}
function save(f,t,crlf){fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,crlf?t.replace(/\n/g,'\r\n'):t);}
const cur=gitOk(['rev-parse','--abbrev-ref','HEAD']);
if(cur!==FEATURE)die('On branch '+cur+', expected '+FEATURE);

const MIGRATION=[
"-- Protect existing merchant-set prices; new CJ imports are auto-priced.",
"alter table public.products add column if not exists manual_price boolean not null default true;",
"alter table public.products add column if not exists pricing_source text not null default 'merchant';",
"comment on column public.products.manual_price is 'True when a merchant manually set the price; auto-recalculation must never overwrite it.';",
"comment on column public.products.pricing_source is 'auto (1.58 formula) or merchant (manual).';",
""
].join('\n');

const RECALC=[
"import { NextResponse } from 'next/server';",
"import { createClient } from '@/lib/supabase/server';",
"import { createClient as createAdminClient } from '@/lib/supabase/admin';",
"import { getActiveMerchant } from '@/lib/active-merchant';",
"import { getExchangeRateSnapshot } from '@/lib/currency/exchange-rate';",
"import { recommendedSellingPriceStore } from '@/lib/pricing-config';",
"",
"/** Merchant-approved recalculation. Only touches auto-priced CJ products; NEVER manual prices. */",
"export async function POST() {",
"  const supabase = await createClient();",
"  const { data: { user } } = await supabase.auth.getUser();",
"  if (!user) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });",
"  const merchant = await getActiveMerchant(user.id);",
"  if (!merchant) return NextResponse.json({ error: 'Select your active store first.' }, { status: 404 });",
"  const admin = createAdminClient();",
"  const currency = String(merchant.currency_code || '').toUpperCase();",
"  const fx = await getExchangeRateSnapshot(admin, currency);",
"  if (!fx) return NextResponse.json({ error: 'Exchange rate unavailable; try again shortly.' }, { status: 422 });",
"  const { data: products } = await admin.from('products')",
"    .select('id, supplier_cost, manual_price, pricing_source')",
"    .eq('merchant_id', merchant.id).eq('supplier', 'cj')",
"    .eq('manual_price', false).eq('pricing_source', 'auto');",
"  let updated = 0;",
"  for (const p of products || []) {",
"    const cost = Number(p.supplier_cost);",
"    if (!Number.isFinite(cost) || cost <= 0) continue;",
"    const price = recommendedSellingPriceStore(cost, fx.rate);",
"    const { error } = await admin.from('products').update({ price }).eq('id', p.id).eq('manual_price', false);",
"    if (!error) updated++;",
"  }",
"  return NextResponse.json({ success: true, updated, skippedManual: true });",
"}",
""
].join('\n');

const P=[
 {f:'src/components/cj/CjProductPricingReview.tsx',
  a:"import { formatCurrency } from '@/lib/format-currency';",
  b:"import { formatCurrency } from '@/lib/format-currency';\nimport { SafeImage } from '@/components/ui/SafeImage';",n:1},
 {f:'src/components/cj/CjProductPricingReview.tsx',
  a:"{product.image && <img src={product.image} alt=\"\" className=\"w-16 h-16 rounded-xl object-cover border\" />}",
  b:"{product.image && <SafeImage src={product.image} alt=\"\" className=\"w-16 h-16 rounded-xl object-cover border\" />}",n:1},
 {f:'src/components/cj/CjProductPricingReview.tsx',
  a:"    const profit = valid && v.landedCost != null ? Math.round((p - v.landedCost) * 100) / 100 : null;",
  b:"    const profit = valid && v.supplierCostStore != null ? Math.round((p - v.supplierCostStore) * 100) / 100 : null;",n:1},
 {f:'src/components/cj/CjProductPricingReview.tsx',
  a:"      {Object.keys(shipping.unavailable || {}).length > 0 && (\n        <p className=\"text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2\">\n          Shipping unavailable for {Object.keys(shipping.unavailable).length} variant(s). Their landed cost excludes freight; real CJ freight is quoted at checkout. Import will be saved as a draft.\n        </p>\n      )}",
  b:"      <p className=\"text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg p-2\">\n        Shipping is calculated by CJ during customer checkout and is not included in this product price.\n      </p>",n:1},
 {f:'src/components/cj/CjProductPricingReview.tsx',
  a:"        <p className=\"text-xs text-gray-600\">Target margin {(config.targetGrossMargin * 100).toFixed(0)}% · min {(config.minGrossMargin * 100).toFixed(0)}% · min profit {formatCurrency(config.minProfitAmount, cur)} · ending {config.priceEndingRule}</p>",
  b:"        <p className=\"text-xs text-gray-600\">Universal rule: supplier cost × 1.58, converted to {cur}. Shipping is quoted separately at checkout.</p>",n:1},
 {f:'src/app/api/dropshipping/import/route.ts',
  a:"      auto_sync_price: false, auto_sync_stock: true,",
  b:"      auto_sync_price: false, auto_sync_stock: true,\n      manual_price: false, pricing_source: 'auto',",n:1},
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
save('supabase/migrations/20261214150000_protect_manual_prices.sql',MIGRATION,false);info('wrote manual-price migration');
save('src/app/api/dropshipping/recalculate-prices/route.ts',RECALC,false);info('wrote recalculate-prices endpoint');
info('Type-checking…');
if(!shell('npx',['tsc','--noEmit']))die('tsc errors above. Left uncommitted. Paste back.');
info('Running tests…');
if(!shell('npm',['test']))die('Tests failed. Left uncommitted. Paste back.');
gitOk(['add','-A']);
if(gitTry(['commit','-m','feat: import modal shows 1.58 rule + shipping-at-checkout note; protect manual prices; add approved recalculation endpoint']))info('Committed.');
else info('Nothing to commit.');
info('Pushing…');
if(git(['push','-u','origin',FEATURE],{stdio:'inherit'}).status===0)info('Pushed.');
else info('Push incomplete: git push -u origin '+FEATURE);
info('DONE. Run the new migration in Supabase, then merge.');
try{fs.unlinkSync(path.resolve(process.argv[1]));}catch(e){}