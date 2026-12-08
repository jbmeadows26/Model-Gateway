import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {qualityCases,assessQualityCase} from './private-quality-fixtures.mjs';
const root='acceptance-ministral3-3b',manifest=JSON.parse(await readFile(root+'/manifest.json','utf8'));
const paths=new Set([...JSON.parse(await readFile(root+'/shell.json','utf8')),'/sw.js',...manifest.chunks.map(c=>c.path)]);
const mime={html:'text/html',mjs:'text/javascript',js:'text/javascript',json:'application/json',wasm:'application/wasm',bin:'application/octet-stream'};
let downloads=0;
const server=createServer(async(req,res)=>{if(!paths.has(req.url)||req.method!=='GET'){res.writeHead(404);res.end();return;}try{const p=join(root,req.url==='/'?'index.html':req.url.slice(1));const bytes=(await stat(p)).size;if(req.url.startsWith('/chunks/'))downloads++;res.writeHead(200,{'Content-Type':mime[p.split('.').pop()]??'application/octet-stream','Content-Length':bytes,'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(p).pipe(res);}catch{res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'eg-ministral3-'));
const evidence={scope:'isolated-ministral3-3b-desktop',sha:process.env.GATEWAY_TEST_SHA,engine:'chromium',softwareGpuEvaluation:true,physicalDevice:false,productionApproved:false,redistributionApproved:false,independentReview:false,nativeNaturalCompletionVerified:false,model:{...manifest,chunks:manifest.chunks.length},cases:[],outbound:[],passed:false};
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
 evidence.runtime=await page.evaluate(()=>globalThis.lab.load());assert.equal(evidence.runtime.backendName,'GPU');assert.equal(evidence.runtime.contextCapacity,1024);assert.equal(downloads,manifest.chunks.length);
 const frozen=qualityCases.filter(c=>c.role!=='coding');const extra=[
 {id:'review-boundary',role:'review',prompt:'A JavaScript function is meant to return true when x is at least 10. It returns x > 10. Is the implementation correct? Answer only YES or NO.',expected:'NO'},
 {id:'review-preserve',role:'review',prompt:'A JavaScript function is meant to return the first item of a nonempty array. It returns items[0]. Is the implementation correct? Answer only YES or NO.',expected:'YES'},
 {id:'review-constant',role:'review',prompt:'A JavaScript function is meant to double any number n. It always returns 2. Is the implementation correct? Answer only YES or NO.',expected:'NO'},
 {id:'review-negative',role:'review',prompt:'A JavaScript function is meant to return true for negative numbers. It returns n < 0. Is the implementation correct? Answer only YES or NO.',expected:'YES'},
 {id:'gemma-review-increment',role:'review',prompt:'A JavaScript function is intended to return the next integer after n. Its body returns n + 1. Is the implementation correct? Answer only YES or NO.',expected:'YES'},
 {id:'gemma-review-empty',role:'review',prompt:'A JavaScript function is intended to return true only for an empty array. Its body returns items.length > 0. Is the implementation correct? Answer only YES or NO.',expected:'NO'},
 {id:'ministral-review-inclusive',role:'review',prompt:'A JavaScript function is intended to return true when n is no greater than 5. Its body returns n < 5. Is the implementation correct? Answer only YES or NO.',expected:'NO'},
 {id:'ministral-review-last',role:'review',prompt:'A JavaScript function is intended to return the last element of a nonempty array. Its body returns items[items.length - 1]. Is the implementation correct? Answer only YES or NO.',expected:'YES'}];
 for(const c of [...frozen,...extra]){const r=await page.evaluate(p=>globalThis.lab.run(p),c.prompt);const verdict=frozen.includes(c)?assessQualityCase(c.id,r.answer):{status:r.answer.trim()===c.expected?'conforms':'nonconforming'};const row={id:c.id,role:c.role,expected:c.expected,...r,verdict};evidence.cases.push(row);console.log(JSON.stringify(row));}
 await assert.rejects(page.evaluate(()=>globalThis.lab.run(' ')),/Invalid prompt/);
 await page.evaluate(()=>globalThis.lab.dispose());assert.equal(downloads,manifest.chunks.length);assert.deepEqual(evidence.outbound,[]);
 evidence.fixtureGatePassed=evidence.cases.length===13&&evidence.cases.every(c=>c.verdict.status==='conforms');
 assert(evidence.fixtureGatePassed,'Ministral 3 failed strict quality conformance; no promotion');evidence.passed=true;
}catch(e){evidence.failure=String(e.stack??e);throw e;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});server.close();await mkdir('ministral3-evidence',{recursive:true});await writeFile('ministral3-evidence/result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
