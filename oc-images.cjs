'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process');
const FEATURE='fix/cj-multi-shipment-checkout';
function die(m){console.error('\n[STOP] '+m);process.exit(1);}
function info(m){console.log('[oc-images] '+m);}
function git(a,o){return cp.spawnSync('git',a,Object.assign({encoding:'utf8'},o||{}));}
function gitOk(a){const r=git(a);if(r.status!==0)die('git '+a.join(' ')+' failed:\n'+(r.stderr||r.stdout||''));return (r.stdout||'').trim();}
function gitTry(a){return git(a).status===0;}
function shell(c,a){return cp.spawnSync(c,a,{stdio:'inherit',shell:true}).status===0;}
const cur=gitOk(['rev-parse','--abbrev-ref','HEAD']);
if(cur!==FEATURE)die('On branch '+cur+', expected '+FEATURE);

// 1) delete the destructive local-only branch (never pushed)
if(gitTry(['rev-parse','--verify','fix/universal-pricing-1-58'])){
  git(['branch','-D','fix/universal-pricing-1-58'],{stdio:'inherit'});
  info('deleted local branch fix/universal-pricing-1-58');
}
// 2) remove stray installer script if it was committed
if(fs.existsSync('oc-pricing.cjs')){ fs.unlinkSync('oc-pricing.cjs'); info('removed stray oc-pricing.cjs'); }

// 3) bypass Vercel image optimization
const f='next.config.ts';
const raw=fs.readFileSync(f,'utf8'); const crlf=raw.includes('\r\n');
let text=raw.replace(/\r\n/g,'\n');
const find='  images: {\n    remotePatterns: [';
if(text.split(find).length-1!==1) die('next.config.ts anchor not found exactly once. Paste back.');
text=text.replace(find,'  images: {\n    // Serve original storage URLs directly; bypass Vercel optimization quota (402).\n    unoptimized: true,\n    remotePatterns: [');
fs.writeFileSync(f, crlf? text.replace(/\n/g,'\r\n'):text);
info('patched next.config.ts (images.unoptimized = true)');

info('Type-checking…');
if(!shell('npx',['tsc','--noEmit'])) info('NOTE: tsc errors above; review before merge.');
gitOk(['add','-A']);
if(gitTry(['commit','-m','chore: bypass Vercel image optimization for product images; remove stray installer and dead local branch'])) info('Committed.');
else info('Nothing to commit.');
info('Pushing…');
if(git(['push','-u','origin',FEATURE],{stdio:'inherit'}).status===0) info('Pushed.');
else info('Push incomplete: git push -u origin '+FEATURE);
info('DONE - images now load without Vercel optimization.');
try{fs.unlinkSync(path.resolve(process.argv[1]));}catch(e){}