import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {qualityCases,assessQualityCase} from './private-quality-fixtures.mjs';
const root='acceptance-bonsai2',manifest=JSON.parse(await readFile(root+'/manifest.json','utf8'));
const allowed={'/':'index.html','/index.html':'index.html','/app.mjs':'app.mjs','/engine.mjs':'engine.mjs','/manifest.json':'manifest.json','/sw.js':'sw.js','/model.gguf':'model.gguf'};
const mime={html:'text/html',mjs:'text/javascript',js:'text/javascript',json:'application/json',gguf:'application/octet-stream'};
let modelRequests=0;
const server=createServer(async(req,res)=>{const f=allowed[req.url];if(!f||req.method!=='GET'){res.writeHead(404);res.end();return;}try{const path=join(root,f);const size=(await stat(path)).size;if(f==='model.gguf')modelRequests++;res.writeHead(200,{'Content-Type':mime[f.split('.').pop()],'Content-Length':size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(path).pipe(res);}catch{res.writeHead(500);res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'eg-bonsai2-'));
const evidence={scope:'isolated-bonsai2-webgpu',sha:process.env.GATEWAY_TEST_SHA,engine:'chromium',repairAttempt:2,generation:{thinking:true,reasoningEffort:'low',thinkingBudget:96,maxNewTokens:128,temperature:0},softwareGpuEvaluation:true,physicalDevice:false,productionApproved:false,independentReview:false,redistributionApproved:false,model:manifest,cases:[],outbound:[],passed:false};
let context;
try{
 context=await chromium.launchPersistentContext(profile,{headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 await context.route('**/*',route=>{if(!route.request().url().startsWith(origin+'/')){evidence.outbound.push(route.request().url());return route.abort();}return route.continue();});
 const page=context.pages()[0]??await context.newPage();
 page.on('request',req=>{if(!req.url().startsWith(origin+'/'))evidence.outbound.push(req.url());});
 await page.goto(origin);await page.waitForFunction(()=>!!navigator.serviceWorker.controller&&document.querySelector('#status').textContent==='Ready',{},{timeout:120000});
 await page.locator('#install').click();await page.waitForFunction(()=>/^(Verified installation|Failed:)/.test(document.querySelector('#status').textContent),{},{timeout:600000});
 assert.equal(await page.locator('#status').textContent(),'Verified installation');assert.equal(modelRequests,1);
 evidence.installation=true;
 await context.setOffline(true);
 await page.reload();await page.waitForFunction(()=>!!globalThis.lab&&document.querySelector('#status').textContent==='Ready',{},{timeout:120000});
 evidence.runtime=await page.evaluate(()=>globalThis.lab.load());
 assert.equal(evidence.runtime.arch,'qwen35');assert.equal(evidence.runtime.vision,false);
 const cases=qualityCases.filter(c=>c.role==='general');
 const newCases=[{id:'heldout-extract',prompt:'The key is J12 and the lock is R53. Return only the lock code.',expected:'R53'},{id:'heldout-case',prompt:'Convert the word CEDAR to lowercase. Return only the converted word.',expected:'cedar'},{id:'heldout-arithmetic',prompt:'What is 8 plus 5? Return only the number.',expected:'13'}];
 for(const c of [...cases,...newCases]){
 const result=await page.evaluate(prompt=>globalThis.lab.run(prompt),c.prompt);
 assert(Array.isArray(result.stream)&&result.stream.length>0&&result.stream.length<=129);
 assert.equal(result.stream.filter(t=>t.phase==='answer').map(t=>t.text).join(''),result.answer);
 assert.equal(result.stream.filter(t=>t.phase==='think').map(t=>t.text).join(''),result.thinking);
 assert.equal(result.stream.filter(t=>t.phase==='answer').length,result.tokens);
 assert(Number.isSafeInteger(result.done.stats.newTokens)&&result.done.stats.newTokens<=128);
 assert(Number.isSafeInteger(result.done.stats.thinkTokens)&&result.done.stats.thinkTokens<=96);
 const verdict=cases.includes(c)?assessQualityCase(c.id,result.answer):{status:result.answer.trim()===c.expected?'conforms':'nonconforming'};
 evidence.cases.push({id:c.id,expected:c.expected,...result,verdict});console.log(JSON.stringify(evidence.cases.at(-1)));
 }
 await assert.rejects(page.evaluate(()=>globalThis.lab.run(' ')),/Invalid prompt/);
 await page.evaluate(()=>globalThis.lab.dispose());
 assert.equal(modelRequests,1,'Offline reload must not redownload weights');
 assert.deepEqual(evidence.outbound,[]);
 evidence.fixtureGatePassed=evidence.cases.length===6&&evidence.cases.every(c=>c.verdict.status==='conforms');
 evidence.nativeNaturalCompletionVerified=evidence.cases.every(c=>c.done.reason==='eos');
 assert(evidence.fixtureGatePassed,'Bonsai failed strict general conformance; no promotion');
 assert(evidence.nativeNaturalCompletionVerified,'Bonsai did not naturally complete every fixture; no promotion');
 evidence.reasoningNaturallyCompleted=evidence.cases.every(c=>c.done.stats.thinkingTruncated===false&&!c.stream.some(t=>t.forced));
 assert(evidence.reasoningNaturallyCompleted,'Forced reasoning termination; no promotion');
 evidence.passed=true;
}catch(e){evidence.failure=String(e.stack??e);throw e;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});server.close();await mkdir('bonsai2-evidence',{recursive:true});await writeFile('bonsai2-evidence/result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
