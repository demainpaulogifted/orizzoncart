'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process');
const FEATURE='fix/cj-multi-shipment-checkout';
function die(m){console.error('\n[STOP] '+m);process.exit(1);}
function info(m){console.log('[oc-storage] '+m);}
function git(a,o){return cp.spawnSync('git',a,Object.assign({encoding:'utf8'},o||{}));}
function gitOk(a){const r=git(a);if(r.status!==0)die('git '+a.join(' ')+' failed:\n'+(r.stderr||r.stdout||''));return (r.stdout||'').trim();}
function gitTry(a){return git(a).status===0;}
function shell(c,a){return cp.spawnSync(c,a,{stdio:'inherit',shell:true}).status===0;}
function load(f){const raw=fs.readFileSync(f,'utf8');return {text:raw.replace(/\r\n/g,'\n'),crlf:raw.includes('\r\n')};}
function save(f,t,crlf){fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,crlf?t.replace(/\n/g,'\r\n'):t);}
const cur=gitOk(['rev-parse','--abbrev-ref','HEAD']);
if(cur!==FEATURE)die('On branch '+cur+', expected '+FEATURE);

const HELPER=[
"import { createHash } from 'crypto';",
"",
"const BUCKET = 'product-images';",
"const OWN_MARKER = '/storage/v1/object/public/' + BUCKET + '/';",
"",
"/** Copy a remote image into permanent public storage; fall back to the original URL on any failure. */",
"export async function persistImageUrl(admin: any, url: string): Promise<string> {",
"  try {",
"    if (!url || !new RegExp('^https?://', 'i').test(url)) return url;",
"    if (url.includes(OWN_MARKER)) return url;",
"    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });",
"    if (!res.ok) return url;",
"    const ct = res.headers.get('content-type') || 'image/jpeg';",
"    if (!ct.startsWith('image/')) return url;",
"    const buf = Buffer.from(await res.arrayBuffer());",
"    if (buf.length === 0 || buf.length > 5000000) return url;",
"    const hash = createHash('sha1').update(url).digest('hex').slice(0, 16);",
"    const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';",
"    const objectPath = 'cj/' + hash + '.' + ext;",
"    const { error } = await admin.storage.from(BUCKET).upload(objectPath, buf, { contentType: ct, upsert: true });",
"    if (error) return url;",
"    const { data } = admin.storage.from(BUCKET).getPublicUrl(objectPath);",
"    return (data && data.publicUrl) || url;",
"  } catch {",
"    return url;",
"  }",
"}",
"",
"/** Persist the primary product photos (first 12) in place; leave the rest as-is. */",
"export async function persistImagesInPlace(admin: any, images: Array<{ url: string }>): Promise<void> {",
"  await Promise.all(images.slice(0, 12).map(async (im) => { im.url = await persistImageUrl(admin, im.url); }));",
"}",
""
].join('\n');

const MIGRATION=[
"-- Public bucket for permanent product photography (CJ imports + merchant uploads).",
"insert into storage.buckets (id, name, public)",
"values ('product-images', 'product-images', true)",
"on conflict (id) do nothing;",
""
].join('\n');

const TEST=[
"import { describe, it, expect, vi, afterEach } from 'vitest';",
"import { persistImageUrl } from '@/lib/products/image-storage';",
"",
"const admin = { storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: (p: string) => ({ data: { publicUrl: 'https://x.supabase.co/storage/v1/object/public/product-images/' + p } }) }) } };",
"",
"afterEach(() => vi.unstubAllGlobals());",
"",
"describe('persistImageUrl', () => {",
"  it('returns non-http values unchanged', async () => {",
"    expect(await persistImageUrl(admin, '')).toBe('');",
"    expect(await persistImageUrl(admin, 'data:image/png;base64,xx')).toBe('data:image/png;base64,xx');",
"  });",
"  it('keeps already-persisted URLs', async () => {",
"    const u = 'https://x.supabase.co/storage/v1/object/public/product-images/cj/a.jpg';",
"    expect(await persistImageUrl(admin, u)).toBe(u);",
"  });",
"  it('falls back to original when fetch fails', async () => {",
"    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));",
"    expect(await persistImageUrl(admin, 'https://cj.test/a.jpg')).toBe('https://cj.test/a.jpg');",
"  });",
"  it('uploads and returns the public URL on success', async () => {",
"    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new ArrayBuffer(8) })));",
"    const out = await persistImageUrl(admin, 'https://cj.test/a.jpg');",
"    expect(out).toContain('/storage/v1/object/public/product-images/cj/');",
"  });",
"});",
""
].join('\n');

const P=[
 {f:'src/app/api/dropshipping/import/route.ts',
  a:"import { buildCjDescriptionHtml } from '@/lib/products/description';",
  b:"import { buildCjDescriptionHtml } from '@/lib/products/description';\nimport { persistImagesInPlace, persistImageUrl } from '@/lib/products/image-storage';",n:1},
 {f:'src/app/api/dropshipping/import/route.ts',
  a:"    ])].slice(0, 50).map((url) => ({ url }));",
  b:"    ])].slice(0, 50).map((url) => ({ url }));\n    await persistImagesInPlace(admin, images);",n:1},
 {f:'src/app/api/dropshipping/import/route.ts',
  a:"    const { data: product, error: insertError } = await admin.from('products').insert({",
  b:"    for (const v of variants) { if (v.image) v.image = await persistImageUrl(admin, v.image); }\n    const { data: product, error: insertError } = await admin.from('products').insert({",n:1},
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
save('src/lib/products/image-storage.ts',HELPER,false);info('wrote image-storage.ts');
save('supabase/migrations/20261214120000_product_images_bucket.sql',MIGRATION,false);info('wrote bucket migration');
save('tests/image-storage.test.ts',TEST,false);info('wrote image-storage tests');
info('Type-checking…');
if(!shell('npx',['tsc','--noEmit']))die('tsc errors above. Left uncommitted. Paste back.');
info('Running tests…');
if(!shell('npm',['test']))die('Tests failed. Left uncommitted. Paste back.');
gitOk(['add','-A']);
if(gitTry(['commit','-m','feat(images): persist CJ product photos to public Supabase Storage at import (best-effort fallback to source URL)']))info('Committed.');
else info('Nothing to commit.');
info('Pushing…');
if(git(['push','-u','origin',FEATURE],{stdio:'inherit'}).status===0)info('Pushed.');
else info('Push incomplete: git push -u origin '+FEATURE);
info('DONE. Remember to run the new bucket migration in Supabase SQL editor.');
try{fs.unlinkSync(path.resolve(process.argv[1]));}catch(e){}