// Isolated workspace overlay; reuses exact owner-closed PDF and resource track sources.
import {cpSync,existsSync,mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const out='private-dual-preview';
if(process.argv.includes('--pdf-only')){
 assert(!existsSync(out));cpSync('site/fact-check',out,{recursive:true});renameSync(join(out,'index.html'),join(out,'workspace.html'));
}
assert(existsSync(join(out,'workspace.html')));
mkdirSync(join(out,'pdf-runtime'),{recursive:true});
mkdirSync(join(out,'advanced-pdf'),{recursive:true});
mkdirSync(join(out,'advanced-pdf-structure'),{recursive:true});
for(const name of ['pdf.mjs','pdf.worker.mjs'])cpSync(join('node_modules/pdfjs-dist/legacy/build',name),join(out,'pdf-runtime',name));
assert.equal(createHash('sha256').update(readFileSync(join(out,'pdf-runtime/pdf.worker.mjs'))).digest('hex'),'8336aabf764cb08c818555a2fd2545e4fed10837146de927564875c93b3c4f83');
for(const name of ['owned-parser.mjs','ingest.mjs','chunks.mjs'])cpSync(join('verified-pdf-source/engineering/advanced-pdf',name),join(out,'advanced-pdf',name));
cpSync('verified-pdf-source/engineering/advanced-pdf-structure/structure.mjs',join(out,'advanced-pdf-structure/structure.mjs'));
cpSync('verified-resource-source/scripts/device-resource-lease.mjs',join(out,'device-resource-lease.mjs'));
for(const name of ['workspace-pdf.mjs','pdf-evidence.mjs'])cpSync(join('engineering/unified-workspace',name),join(out,name));
const app=join(out,'app.mjs');
writeFileSync(app,readFileSync(app,'utf8')+`
import {mountWorkspacePdf,renderWorkspacePdf} from './workspace-pdf.mjs';
mountWorkspacePdf({
 begin(){if(busy||durableBusy||authPending)return false;busy=true;report=null;original=null;$(\'results\').replaceChildren();$(\'results\').hidden=true;$(\'empty-state\').hidden=false;$(\'export\').disabled=true;authUI();return true;},
 complete(value){report=null;renderWorkspacePdf($(\'results\'),value);$(\'empty-state\').hidden=true;$(\'export\').disabled=true;$(\'progress\').textContent='Local PDF extraction · unverified candidates';busy=false;authUI();updateMobileExecution();},
 fail(message){report=null;original=null;$(\'export\').disabled=true;showTaskError(message);busy=false;authUI();updateMobileExecution();}
});
`);
const html=join(out,'workspace.html');writeFileSync(html,readFileSync(html,'utf8').replace("connect-src 'self' https://en.wikipedia.org https://model-gateway-two.vercel.app https://elephantgateway.com;","connect-src 'self'; worker-src 'self';"));
const sw=join(out,'private-dual-offline-sw.js');
if(existsSync(sw)){
 const lines=readFileSync(sw,'utf8').split('\n'),m=/^const assets=new Set\((.*)\),runtimeAssets=new Map\((.*)\);$/.exec(lines[1]);assert(m);
 const assets=[...new Set([...JSON.parse(m[1]),'/workspace-pdf.mjs','/pdf-evidence.mjs','/pdf-runtime/pdf.mjs','/pdf-runtime/pdf.worker.mjs','/advanced-pdf/owned-parser.mjs','/advanced-pdf/ingest.mjs','/advanced-pdf/chunks.mjs','/advanced-pdf-structure/structure.mjs','/device-resource-lease.mjs'])],runtime=JSON.parse(m[2]);
 const hash=createHash('sha256');for(const url of [...assets,...runtime.map(([u])=>u)]){hash.update(url);hash.update(readFileSync(join(out,url==='/workspace'?'workspace.html':url.slice(1).split('?')[0])));}
 lines[0]='const cacheName='+JSON.stringify('eg-private-dual-shell-'+hash.digest('hex').slice(0,24))+';';lines[1]='const assets=new Set('+JSON.stringify(assets)+'),runtimeAssets=new Map('+JSON.stringify(runtime)+');';writeFileSync(sw,lines.join('\n'));
}
