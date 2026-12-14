'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process');
const FEATURE='fix/cj-multi-shipment-checkout';
function die(m){console.error('\n[STOP] '+m);process.exit(1);}
function info(m){console.log('[oc-safeimage] '+m);}
function git(a,o){return cp.spawnSync('git',a,Object.assign({encoding:'utf8'},o||{}));}
function gitOk(a){const r=git(a);if(r.status!==0)die('git '+a.join(' ')+' failed:\n'+(r.stderr||r.stdout||''));return (r.stdout||'').trim();}
function gitTry(a){return git(a).status===0;}
function shell(c,a){return cp.spawnSync(c,a,{stdio:'inherit',shell:true}).status===0;}
function load(f){const raw=fs.readFileSync(f,'utf8');return {text:raw.replace(/\r\n/g,'\n'),crlf:raw.includes('\r\n')};}
function save(f,t,crlf){fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,crlf?t.replace(/\n/g,'\r\n'):t);}
const cur=gitOk(['rev-parse','--abbrev-ref','HEAD']);
if(cur!==FEATURE)die('On branch '+cur+', expected '+FEATURE);

const SAFE_IMAGE = [
"'use client';",
"import { useState } from 'react';",
"",
"/** Product image with lazy loading + graceful placeholder when the source fails. */",
"export function SafeImage({",
"  src, alt, className = '', fill = false, onClick,",
"}: {",
"  src: string | null | undefined; alt: string; className?: string; fill?: boolean;",
"  onClick?: () => void;",
"}) {",
"  const [failed, setFailed] = useState(false);",
"  if (!src || failed) {",
"    return (",
"      <div",
"        aria-label={alt}",
"        className={(fill ? 'absolute inset-0 ' : '') + 'flex h-full w-full items-center justify-center bg-gray-100 text-3xl text-gray-300 ' + className}",
"      >",
"        📦",
"      </div>",
"    );",
"  }",
"  return (",
"    <img",
"      src={src}",
"      alt={alt}",
"      loading='lazy'",
"      decoding='async'",
"      onClick={onClick}",
"      onError={() => setFailed(true)}",
"      className={(fill ? 'absolute inset-0 h-full w-full object-cover ' : '') + className}",
"    />",
"  );",
"}",
""
].join('\n');

const P=[
 {f:'src/app/marketplace/page.tsx',
  a:"import { ProductCardAddButton } from '@/components/marketplace/ProductCardAddButton';",
  b:"import { ProductCardAddButton } from '@/components/marketplace/ProductCardAddButton';\nimport { SafeImage } from '@/components/ui/SafeImage';",n:1},
 {f:'src/app/marketplace/page.tsx',
  a:"<img src={img} alt={p.name} className=\"w-full h-full object-cover\" />",
  b:"<SafeImage src={img} alt={p.name} className=\"w-full h-full object-cover\" />",n:2},
 {f:'src/components/marketplace/ProductImageGallery.tsx',
  a:"import { useMemo, useState } from 'react';",
  b:"import { useMemo, useState } from 'react';\nimport { SafeImage } from '@/components/ui/SafeImage';",n:1},
 {f:'src/components/marketplace/ProductImageGallery.tsx',
  a:"<img\n        src={current}\n        alt={alt}\n        className=\"w-full h-full object-cover\"\n        onClick={next}\n      />",
  b:"<SafeImage src={current} alt={alt} className=\"w-full h-full object-cover\" onClick={next} />",n:1},
 {f:'src/app/marketplace/cart/page.tsx',
  a:"import Image from \"next/image\";\n",b:"",n:1},
 {f:'src/app/marketplace/cart/page.tsx',
  a:"import Link from \"next/link\";",
  b:"import Link from \"next/link\";\nimport { SafeImage } from \"@/components/ui/SafeImage\";",n:1},
 {f:'src/app/marketplace/cart/page.tsx',
  a:"<Image\n                                src={imageUrl}\n                                alt={item.name}\n                                fill\n                                sizes=\"96px\"\n                                className=\"object-cover\"\n                              />",
  b:"<SafeImage src={imageUrl} alt={item.name} fill className=\"object-cover\" />",n:1},
 {f:'src/app/checkout/[store_slug]/page.tsx',
  a:"import Image from \"next/image\";\n",b:"",n:1},
 {f:'src/app/checkout/[store_slug]/page.tsx',
  a:"import { toast } from \"sonner\";",
  b:"import { toast } from \"sonner\";\nimport { SafeImage } from \"@/components/ui/SafeImage\";",n:1},
 {f:'src/app/checkout/[store_slug]/page.tsx',
  a:"{imageUrl && <Image src={imageUrl} alt={item.name} fill sizes=\"56px\" className=\"object-cover\" />}",
  b:"{imageUrl && <SafeImage src={imageUrl} alt={item.name} fill className=\"object-cover\" />}",n:1},
];
const cache={};
for(let i=0;i<P.length;i++){const p=P[i];
 if(!fs.existsSync(p.f))die('missing '+p.f);
 if(!(p.f in cache))cache[p.f]=load(p.f);
 const n=cache[p.f].text.split(p.a).length-1;
 if(n!==p.n)die('Patch '+i+': anchor found '+n+' times (expected '+p.n+') in '+p.f+'. Paste back.');}
info('All '+P.length+' anchors verified.');
P.forEach(p=>{cache[p.f].text=cache[p.f].text.split(p.a).join(p.b);});
Object.keys(cache).forEach(f=>{save(f,cache[f].text,cache[f].crlf);info('patched '+f);});
save('src/components/ui/SafeImage.tsx',SAFE_IMAGE,false);info('wrote src/components/ui/SafeImage.tsx');
info('Type-checking…');
if(!shell('npx',['tsc','--noEmit']))die('tsc errors above. Left uncommitted. Paste back.');
info('Running tests…');
if(!shell('npm',['test']))die('Tests failed. Left uncommitted. Paste back.');
gitOk(['add','-A']);
if(gitTry(['commit','-m','feat(images): SafeImage fallback + lazy loading across marketplace, gallery, cart, checkout']))info('Committed.');
else info('Nothing to commit.');
info('Pushing…');
if(git(['push','-u','origin',FEATURE],{stdio:'inherit'}).status===0)info('Pushed.');
else info('Push incomplete: git push -u origin '+FEATURE);
info('DONE - broken images now show a clean placeholder.');
try{fs.unlinkSync(path.resolve(process.argv[1]));}catch(e){}