import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cases,render} from './vision-fixtures.mjs';
import {visionCorrect} from './metrics.mjs';
import {createHash} from 'node:crypto';
// Use the identical frozen procedural fixture prompts, renderer and scoring as SmolVLM.
const fixtures=cases;
const root='acceptance-gemma4-vision',manifest=JSON.parse(await readFile(root+'/manifest.json','utf8'));
const paths=new Set([...JSON.parse(await readFile(root+'/shell.json','utf8')),'/sw.js',...manifest.chunks.map(c=>c.path)]);
const mime={html:'text/html',mjs:'text/javascript',js:'text/javascript',json:'application/json',wasm:'application/wasm',bin:'application/octet-stream'};
let downloads=0;
const server=createServer(async(req,res)=>{if(!paths.has(req.url)||req.method!=='GET'){res.writeHead(404);res.end();return;}try{const p=join(root,req.url==='/'?'index.html':req.url.slice(1));const bytes=(await stat(p)).size;if(req.url.startsWith('/chunks/'))downloads++;res.writeHead(200,{'Content-Type':mime[p.split('.').pop()]??'application/octet-stream','Content-Length':bytes,'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(p).pipe(res);}catch{res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'eg-gemma4-'));
const evidence={scope:'extended-gemma4-vision-desktop',sha:process.env.GATEWAY_TEST_SHA,engine:'chromium',softwareGpuEvaluation:true,physicalDevice:false,productionApproved:false,redistributionApproved:false,independentReview:false,nativeNaturalCompletionVerified:false,model:manifest,fixtureProvenance:'same project-authored procedural controls as extended SmolVLM; not a real-world holdout',browserCoverage:{chromium:'under-test',webkit:'not-tested: native harness only supports Chromium WebGPU',firefox:'not-tested: native harness only supports Chromium WebGPU'},peakMemoryBytes:null,cases:[],outbound:[],passed:false};
let context;
try{
 context=await chromium.launchPersistentContext(profile,{headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 await context.route('**/*',route=>{if(!route.request().url().startsWith(origin+'/')){evidence.outbound.push(route.request().url());return route.abort();}return route.continue();});
 evidence.browserVersion=context.browser()?.version()??null;
 const page=context.pages()[0]??await context.newPage();page.on('request',r=>{if(!r.url().startsWith(origin+'/'))evidence.outbound.push(r.url());});
 evidence.browserDiagnostics=[];page.on('console',m=>{if(['warning','error'].includes(m.type())&&evidence.browserDiagnostics.length<40)evidence.browserDiagnostics.push({type:m.type(),message:m.text().slice(0,2000)});});page.on('pageerror',e=>{if(evidence.browserDiagnostics.length<40)evidence.browserDiagnostics.push({type:'pageerror',message:String(e).slice(0,2000)});});
 await page.goto(origin);await page.waitForFunction(()=>!!navigator.serviceWorker.controller&&document.querySelector('#status').textContent==='Ready',{},{timeout:240000});
 await page.locator('#install').click();await page.waitForFunction(()=>/^(Verified installation|Failed:)/.test(document.querySelector('#status').textContent),{},{timeout:900000});
 assert.equal(await page.locator('#status').textContent(),'Verified installation');assert.equal(downloads,manifest.chunks.length);evidence.installation=true;
 await context.setOffline(true);evidence.offline=true;await page.reload();await page.waitForFunction(()=>!!globalThis.lab&&document.querySelector('#status').textContent==='Ready',{},{timeout:120000});
 evidence.offlineIntegrity=await page.evaluate(()=>globalThis.lab.verifyInstalled());assert.equal(evidence.offlineIntegrity.verifiedBytes,manifest.bytes);assert.equal(evidence.offlineIntegrity.chunkCount,manifest.chunks.length);assert.equal(evidence.offlineIntegrity.storage,'OPFS');assert.equal(downloads,manifest.chunks.length);
 evidence.runtime=await page.evaluate(()=>globalThis.lab.load());assert.equal(evidence.runtime.backendName,'GPU_ARTISAN');assert.equal(downloads,manifest.chunks.length);
 assert.equal(evidence.runtime.visionBackendName,'GPU');assert(evidence.runtime.maxNumImages>=1);assert.equal(evidence.runtime.maxVisionTokensPerImage,70);
 await assert.rejects(page.evaluate(()=>globalThis.lab.run('Describe this image',{mime:'application/octet-stream',bytes:[1,2,3]})),/Invalid PNG attachment/);
 await assert.rejects(page.evaluate(()=>globalThis.lab.run('Describe this image',{mime:'image/png',bytes:[1,2,3,4,5,6,7,8]})),/Invalid PNG signature/);
 for(const c of fixtures){
  const bytes=Buffer.from(await page.evaluate(render,{scene:c.scene,variant:c.variant}),'base64');
  const imageSha256=createHash('sha256').update(bytes).digest('hex');
  evidence.activeFixture={id:c.id,imageSha256,imageBytes:bytes.length,startedAt:new Date().toISOString()};console.log(JSON.stringify({phase:'native-image-start',...evidence.activeFixture}));
  const result=await page.evaluate(({prompt,bytes})=>globalThis.lab.run(prompt,{mime:'image/png',bytes}),{prompt:c.prompt,bytes:Array.from(bytes)});
  const correct=visionCorrect(c.expected,result.answer);
  const verdict={status:correct?'conforms':'nonconforming'};
  const row={id:c.id,prompt:c.prompt,expected:c.expected,critical:!!c.critical,imageSha256,imageBytes:bytes.length,...result,correct,verdict};evidence.cases.push(row);delete evidence.activeFixture;console.log(JSON.stringify(row));
 }
 assert.equal(evidence.cases.length,fixtures.length);
 evidence.summary={correct:evidence.cases.filter(c=>c.correct).length,total:fixtures.length,criticalPassed:evidence.cases.filter(c=>c.critical).every(c=>c.correct)};
 evidence.pairedControlsPassed=[[0,1],[2,3],[4,5]].every(([i,j])=>evidence.cases[i].prompt===evidence.cases[j].prompt&&evidence.cases[i].correct&&evidence.cases[j].correct);
 await page.evaluate(()=>globalThis.lab.dispose());assert.equal(downloads,manifest.chunks.length);assert.deepEqual(evidence.outbound,[]);
 evidence.fixtureGatePassed=evidence.cases.length===fixtures.length&&evidence.pairedControlsPassed&&evidence.summary.criticalPassed&&evidence.cases.every(c=>c.correct);
 assert(evidence.fixtureGatePassed,'Gemma 4 failed strict native vision conformance; no promotion');evidence.passed=true;
}catch(e){evidence.failure=String(e.stack??e);evidence.failureClassification=evidence.cases.length===fixtures.length&&evidence.cases.some(c=>!c.correct)?'model-accuracy':'requires-diagnosis';throw e;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});server.close();await mkdir('extended-gemma4-vision-evidence',{recursive:true});await writeFile('extended-gemma4-vision-evidence/result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
