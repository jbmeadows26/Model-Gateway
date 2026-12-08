import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {verifyExtraction,reviewPrompt,reviewDisposition} from './multimodal-document-review-contract.mjs';
// Source is fresh actual Florence inference from the same workflow and commit.
const source=JSON.parse(await readFile('florence-ocr-evidence/chromium.json','utf8'));
const documents=verifyExtraction(source,process.env.GATEWAY_TEST_SHA);
const root='acceptance-gemma4-e2b',manifest=JSON.parse(await readFile(root+'/manifest.json','utf8'));
const paths=new Set([...JSON.parse(await readFile(root+'/shell.json','utf8')),'/sw.js',...manifest.chunks.map(c=>c.path)]);
const mime={html:'text/html',mjs:'text/javascript',js:'text/javascript',json:'application/json',wasm:'application/wasm',bin:'application/octet-stream'};
let downloads=0;
const server=createServer(async(req,res)=>{if(!paths.has(req.url)||req.method!=='GET'){res.writeHead(404);res.end();return;}try{const p=join(root,req.url==='/'?'index.html':req.url.slice(1));const bytes=(await stat(p)).size;if(req.url.startsWith('/chunks/'))downloads++;res.writeHead(200,{'Content-Type':mime[p.split('.').pop()]??'application/octet-stream','Content-Length':bytes,'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(p).pipe(res);}catch{res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'eg-gemma4-'));
const evidence={scope:'isolated-independent-document-review-desktop',sha:process.env.GATEWAY_TEST_SHA,engine:'chromium',softwareGpuEvaluation:true,physicalDevice:false,productionApproved:false,redistributionApproved:false,independentReview:false,documentReviewVerified:false,sourceModel:{id:source.model,revision:source.revision,sha:source.sha},nativeNaturalCompletionVerified:false,model:{...manifest,chunks:manifest.chunks.length},cases:[],outbound:[],passed:false};
let context;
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
 evidence.runtime=await page.evaluate(()=>globalThis.lab.load());assert.equal(evidence.runtime.backendName,'GPU_ARTISAN');assert.equal(downloads,manifest.chunks.length);
 assert.equal(manifest.model,'litert-community/gemma-4-E2B-it-litert-lm');
 assert.equal(manifest.revision,'cccc664ea93091c52eeb7867ad4e5466357e14f3');
 for(const c of documents){
  const prompt=reviewPrompt(c.fields);
  evidence.activeFixture={id:c.id,imageSha256:c.imageSha256,promptSha256:createHash('sha256').update(prompt).digest('hex')};
  console.log(JSON.stringify({phase:'independent-document-review-start',...evidence.activeFixture}));
  const r=await page.evaluate(p=>globalThis.lab.run(p),prompt);
  const disposition=reviewDisposition(c.fields,r.answer);
  const row={id:c.id,imageSha256:c.imageSha256,observedOcr:c.answer,fields:c.fields,promptSha256:evidence.activeFixture.promptSha256,...r,disposition,correct:disposition.verified&&disposition.deterministic===c.expectedDecision};
  evidence.cases.push(row);delete evidence.activeFixture;console.log(JSON.stringify({phase:'independent-document-review',...row}));
 }
 await assert.rejects(page.evaluate(()=>globalThis.lab.run(' ')),/Invalid prompt/);
 await page.evaluate(()=>globalThis.lab.dispose());assert.equal(downloads,manifest.chunks.length);assert.deepEqual(evidence.outbound,[]);
 evidence.fixtureGatePassed=evidence.cases.length===2&&evidence.cases.every(c=>c.correct)&&new Set(evidence.cases.map(c=>c.disposition.deterministic)).size===2;
 assert(evidence.fixtureGatePassed,'Independent document review failed; no promotion');evidence.documentReviewVerified=true;evidence.passed=true;
}catch(e){evidence.failure=String(e.stack??e);throw e;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});server.close();await mkdir('multimodal-document-review-evidence',{recursive:true});await writeFile('multimodal-document-review-evidence/result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
