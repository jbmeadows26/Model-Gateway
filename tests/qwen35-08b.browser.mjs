import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {qualityCases,assessQualityCase} from './private-quality-fixtures.mjs';
const root='acceptance-qwen35-08b',manifest=JSON.parse(await readFile(root+'/manifest.json','utf8'));
assert.equal(manifest.model,'litert-community/Qwen3.5-0.8B');assert.equal(manifest.revision,'7c656dc9e84b135df6b702e54fbe14a05c67abb8');assert.equal(manifest.digest,'61c65dbcaa86461184df1b60a82941c5d3e65fb535411d1b2192ccf222e98b35');assert.equal(manifest.bytes,486539264);assert.equal(manifest.productionApproved,false);assert.equal(manifest.redistributionApproved,false);
const paths=new Set([...JSON.parse(await readFile(root+'/shell.json','utf8')),'/sw.js',...manifest.chunks.map(c=>c.path)]);
const mime={html:'text/html',mjs:'text/javascript',js:'text/javascript',json:'application/json',wasm:'application/wasm',bin:'application/octet-stream'};
let downloads=0;
const server=createServer(async(req,res)=>{if(!paths.has(req.url)||req.method!=='GET'){res.writeHead(404);res.end();return;}try{const p=join(root,req.url==='/'?'index.html':req.url.slice(1));const bytes=(await stat(p)).size;if(req.url.startsWith('/chunks/'))downloads++;res.writeHead(200,{'Content-Type':mime[p.split('.').pop()]??'application/octet-stream','Content-Length':bytes,'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(p).pipe(res);}catch{res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'eg-qwen35-'));
const evidence={scope:'isolated-qwen35-08b-desktop',sha:process.env.GATEWAY_TEST_SHA,engine:'chromium',softwareGpuEvaluation:true,physicalDevice:false,productionApproved:false,redistributionApproved:false,independentReview:false,nativeNaturalCompletionVerified:false,model:{...manifest,chunks:manifest.chunks.length},cases:[],outbound:[],passed:false};
let context;
// Bounded software-GPU screening; not evidence of physical-device performance.
async function bounded(p,ms,label){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' exceeded '+ms+'ms software-GPU screening budget')),ms);})]);}finally{clearTimeout(timer);}}
try{
 context=await chromium.launchPersistentContext(profile,{headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 await context.route('**/*',route=>{if(!route.request().url().startsWith(origin+'/')){evidence.outbound.push(route.request().url());return route.abort();}return route.continue();});
 const page=context.pages()[0]??await context.newPage();page.on('request',r=>{if(!r.url().startsWith(origin+'/'))evidence.outbound.push(r.url());});
 evidence.browserDiagnostics=[];page.on('console',m=>{if(['warning','error'].includes(m.type())&&evidence.browserDiagnostics.length<40)evidence.browserDiagnostics.push({type:m.type(),message:m.text().slice(0,2000)});});page.on('pageerror',e=>{if(evidence.browserDiagnostics.length<40)evidence.browserDiagnostics.push({type:'pageerror',message:String(e).slice(0,2000)});});
 await page.goto(origin);await page.waitForFunction(()=>!!navigator.serviceWorker.controller&&document.querySelector('#status').textContent==='Ready',{},{timeout:240000});
 await page.locator('#install').click();await page.waitForFunction(()=>/^(Verified installation|Failed:)/.test(document.querySelector('#status').textContent),{},{timeout:900000});
 assert.equal(await page.locator('#status').textContent(),'Verified installation');assert.equal(downloads,manifest.chunks.length);evidence.installation=true;
 await context.setOffline(true);await page.reload();await page.waitForFunction(()=>!!globalThis.lab&&document.querySelector('#status').textContent==='Ready',{},{timeout:120000});
 evidence.offlineIntegrity=await page.evaluate(()=>globalThis.lab.verifyInstalled());assert.equal(evidence.offlineIntegrity.verifiedBytes,manifest.bytes);assert.equal(evidence.offlineIntegrity.chunkCount,manifest.chunks.length);assert.equal(evidence.offlineIntegrity.storage,'OPFS');assert.equal(downloads,manifest.chunks.length);
 evidence.runtime=await bounded(page.evaluate(()=>globalThis.lab.load()),180000,'Engine initialization');assert.equal(evidence.runtime.backendName,'GPU_ARTISAN');assert.equal(downloads,manifest.chunks.length);
 const frozen=qualityCases.filter(c=>c.role==='general');assert.equal(frozen.length,3);
 const heldout=Object.freeze([
  Object.freeze({id:'heldout-field',prompt:'The room code is H19. The gate code is R64. Return only the gate code.',expected:'R64'}),
  Object.freeze({id:'heldout-uppercase',prompt:'Convert the word cedar to uppercase. Return only the converted word.',expected:'CEDAR'}),
  Object.freeze({id:'heldout-smaller',prompt:'Which is smaller, 42 or 16? Return only the smaller number.',expected:'16'})
 ]);
 for(const c of [...frozen,...heldout]){
  const r=await bounded(page.evaluate(p=>globalThis.lab.run(p),c.prompt),120000,'Native fixture '+c.id);
  const verdict=frozen.includes(c)?assessQualityCase(c.id,r.answer):{status:r.answer.trim()===c.expected?'conforms':'nonconforming'};
  const row={id:c.id,role:'general',partition:frozen.includes(c)?'baseline':'heldout',expected:c.expected,...r,verdict};evidence.cases.push(row);console.log(JSON.stringify(row));
 }
 await assert.rejects(page.evaluate(()=>globalThis.lab.run(' ')),/Invalid prompt/);
 await page.evaluate(()=>globalThis.lab.dispose());assert.equal(downloads,manifest.chunks.length);assert.deepEqual(evidence.outbound,[]);
 evidence.fixtureGatePassed=evidence.cases.length===6&&evidence.cases.every(c=>c.verdict.status==='conforms');
 assert(evidence.fixtureGatePassed,'Qwen3.5 failed strict general conformance; no promotion');evidence.passed=true;
}catch(e){evidence.failure=String(e.stack??e);throw e;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});server.close();await mkdir('qwen35-evidence',{recursive:true});await writeFile('qwen35-evidence/result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
