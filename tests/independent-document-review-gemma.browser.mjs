import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {documents,fixtureBytes,hash} from './independent-document-review-fixtures.mjs';
import {parseObserved} from './multimodal-document-review-contract.mjs';
const prompt='Read the ITEM, TAX and TOTAL amounts printed in the image. Answer exactly ITEM number TAX number TOTAL number.';
const fixtures=documents.map(c=>({...c,prompt,bytes:fixtureBytes(c)}));
const primary=JSON.parse(await readFile('florence-ocr-evidence/chromium.json','utf8'));assert.equal(primary.sha,process.env.GATEWAY_TEST_SHA);assert.equal(primary.model,'onnx-community/Florence-2-base-ft');assert.equal(primary.documentGatePassed,true);
const root='acceptance-gemma4-vision',manifest=JSON.parse(await readFile(root+'/manifest.json','utf8'));
const paths=new Set([...JSON.parse(await readFile(root+'/shell.json','utf8')),'/sw.js',...manifest.chunks.map(c=>c.path)]);
const mime={html:'text/html',mjs:'text/javascript',js:'text/javascript',json:'application/json',wasm:'application/wasm',bin:'application/octet-stream'};
let downloads=0;
const server=createServer(async(req,res)=>{if(!paths.has(req.url)||req.method!=='GET'){res.writeHead(404);res.end();return;}try{const p=join(root,req.url==='/'?'index.html':req.url.slice(1));const bytes=(await stat(p)).size;if(req.url.startsWith('/chunks/'))downloads++;res.writeHead(200,{'Content-Type':mime[p.split('.').pop()]??'application/octet-stream','Content-Length':bytes,'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(p).pipe(res);}catch{res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'eg-gemma4-'));
const evidence={scope:'isolated-gemma4-document-extraction-desktop',sha:process.env.GATEWAY_TEST_SHA,engine:'chromium',softwareGpuEvaluation:true,physicalDevice:false,productionApproved:false,redistributionApproved:false,independentReview:false,nativeNaturalCompletionVerified:false,model:{...manifest,chunks:manifest.chunks.length},cases:[],outbound:[],passed:false};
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
 assert.equal(evidence.runtime.visionBackendName,'GPU');assert(evidence.runtime.maxNumImages>=1);assert.equal(evidence.runtime.maxVisionTokensPerImage,70);
 await assert.rejects(page.evaluate(()=>globalThis.lab.run('Describe this image',{mime:'application/octet-stream',bytes:[1,2,3]})),/Invalid PNG attachment/);
 await assert.rejects(page.evaluate(()=>globalThis.lab.run('Describe this image',{mime:'image/png',bytes:[1,2,3,4,5,6,7,8]})),/Invalid PNG signature/);
 const hashes=new Set();
 for(const c of fixtures){
  const imageSha256=hash(c.bytes);const original=primary.documents.find(x=>x.id===c.id);assert.equal(imageSha256,c.encodedSha256);assert.equal(imageSha256,original.imageSha256);assert.equal(original.pixelSha256,c.pixelSha256);assert(!hashes.has(imageSha256));hashes.add(imageSha256);
  evidence.activeFixture={id:c.id,imageSha256,imageBytes:c.bytes.length,startedAt:new Date().toISOString()};console.log(JSON.stringify({phase:'native-image-start',...evidence.activeFixture}));
  const result=await page.evaluate(({prompt,bytes})=>globalThis.lab.run(prompt,{mime:'image/png',bytes}),{prompt:c.prompt,bytes:Array.from(c.bytes)});
  let extracted=null;try{extracted=parseObserved(result.answer);}catch{}
  const matches=['item','tax','total'].filter(k=>extracted?.[k]===c[k]&&original.extracted[k]===c[k]).length;
  const verdict={status:matches===3?'conforms':'nonconforming'};
  const row={id:c.id,prompt:c.prompt,expected:{item:c.item,tax:c.tax,total:c.total},imageSha256,imageBytes:c.bytes.length,primaryAnswer:original.answer,primaryPixelSha256:original.pixelSha256,...result,extracted,matches,verdict};evidence.cases.push(row);delete evidence.activeFixture;console.log(JSON.stringify(row));
 }
 assert.equal(evidence.cases.length,2);
 evidence.pairedControlsPassed=evidence.cases[0].extracted?.total===25&&evidence.cases[1].extracted?.total===35;
 await page.evaluate(()=>globalThis.lab.dispose());assert.equal(downloads,manifest.chunks.length);assert.deepEqual(evidence.outbound,[]);
 evidence.fixtureGatePassed=evidence.cases.length===2&&evidence.pairedControlsPassed&&evidence.cases.every(c=>c.verdict.status==='conforms');
 assert(evidence.fixtureGatePassed,'Gemma 4 failed strict native document extraction; no promotion');evidence.passed=true;
}catch(e){evidence.failure=String(e.stack??e);throw e;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});server.close();await mkdir('gemma4-document-extraction-evidence',{recursive:true});await writeFile('gemma4-document-extraction-evidence/result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
