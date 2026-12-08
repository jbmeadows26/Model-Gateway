import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile,mkdtemp,rm,statfs} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {qualityCases,assessQualityCase} from './private-quality-fixtures.mjs';
assert.equal(process.env.GATEWAY_HIGH_MEMORY_EVALUATION,'1');assert.equal(process.env.LOCAL_QA_ENGINE,'chromium');
const root=resolve('acceptance-olmo-1b-desktop'),engine=process.env.LOCAL_QA_ENGINE==='webkit'?'webkit':'chromium';
const evidence={scope:'isolated-olmo-1b-desktop-candidate',engine,sha:process.env.GATEWAY_TEST_SHA,physicalDevice:false,independentReview:false,qualityCertified:false,productionApproved:false,releaseAuthorized:false,cases:[],outbound:[]};
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'onnx-community/AMD-OLMo-1B-SFT');assert.equal(manifest.revision,'011b675f1f6ec6e8f96dea341ae0e5f69305d548');assert.equal(manifest.runtime,'3.8.1');assert.equal(manifest.productionApproved,false);assert.equal(manifest.redistributionApproved,false);assert.equal(manifest.quantization,'q4');assert.equal(manifest.weightHash,'7dfa87ed30fe8c72a35cc1a6b0c1511e1b4d20991f3c804fe2d0744b28cb0916');
evidence.model=manifest.model;evidence.revision=manifest.revision;evidence.maxNewTokens=48;evidence.templateMode='publisher-raw-instruction';evidence.hostReportedBytes=manifest.hostReportedBytes;evidence.quantization=manifest.quantization;evidence.modelBytes=manifest.files.reduce((n,f)=>n+f.size,0);
const types={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm'};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');
  if(req.method!=='GET'||!u.pathname.startsWith('/local-lab/')){res.writeHead(403).end();return;}
  let p=resolve(root,'.'+decodeURIComponent(u.pathname.slice('/local-lab'.length)));
  if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,'index.html');
  res.setHeader('Content-Type',types[extname(p)]||'application/octet-stream');
  if(p.endsWith('/worker.mjs'))res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let context,page,profile,privatePhase=false;
async function snapshotStorage(){
 if(!page)return null;
 return page.evaluate(async()=>{
  const estimate=await navigator.storage?.estimate?.();
  const persisted=await navigator.storage?.persisted?.();
  const names=await caches.keys();
  const cacheName='eg-local-model-v1-olmo-1b-desktop';
  const entries=names.includes(cacheName)?(await (await caches.open(cacheName)).keys()).length:0;
  return {estimate:estimate?{usage:estimate.usage??null,quota:estimate.quota??null}:null,persisted:persisted??null,modelCacheExists:names.includes(cacheName),modelCacheEntries:entries};
 });
}
try{
 // Use a fresh disk-backed profile with normal browser-managed quotas.
 // No quota overrides, synthetic estimates, permission grants or model seeding.
 profile=await mkdtemp(resolve(tmpdir(),'eg-reviewer-profile-'));
 const disk=await statfs(profile);
 evidence.storage={profileMode:'fresh-persistent-context',disk:{availableBytes:disk.bavail*disk.bsize,totalBytes:disk.blocks*disk.bsize},requiredModelBytes:evidence.modelBytes,requiredWithHeadroomBytes:Math.ceil(evidence.modelBytes*1.2)};
 context=await (engine==='webkit'?webkit:chromium).launchPersistentContext(profile,{viewport:{width:1280,height:900}});
 context.on('request',r=>{if(privatePhase&&!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))evidence.outbound.push(r.url().split('?')[0]);});
 await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/'))return r.continue();if(!privatePhase&&/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(url).hostname))return r.continue();return r.abort();});
 await context.addInitScript(()=>{
  window.__runs=[];const post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(data,...args){
   if(typeof data?.prompt==='string'){const run={prompt:data.prompt,started:Date.now()};window.__runs.push(run);
    const observer=e=>{if(['result','error'].includes(e.data?.type)){run.terminal=e.data;run.ended=Date.now();this.removeEventListener('message',observer);}};this.addEventListener('message',observer);
   }
   return Reflect.apply(post,this,[data,...args]);
  };
 });
 page=context.pages()[0]??await context.newPage();await page.goto(origin+'/local-lab/');
 evidence.reportedBrowserMemory=await page.evaluate(()=>navigator.deviceMemory??null);
 await page.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});
 assert(await page.locator('#install').isDisabled());
 evidence.storage.beforeInstall=await snapshotStorage();
 assert.equal(evidence.storage.beforeInstall.modelCacheEntries,0,'Fresh profile must not contain preinstalled weights');
 await page.locator('#consent').check();await page.locator('#install').click();
 await page.waitForFunction(()=>document.querySelector('#cancel')?.disabled&&!document.querySelector('#install')?.disabled||document.querySelector('#status')?.textContent==='Download verified. Ready for local execution.',null,{timeout:600000,polling:100});
 evidence.installation=await page.locator('#status').innerText();
 evidence.storage.afterInstall=await snapshotStorage();
 if(evidence.installation!=='Download verified. Ready for local execution.'){
  // Fail honestly; verify rollback instead of retrying a permanent quota error.
  assert.equal(evidence.storage.afterInstall.modelCacheEntries,0,'Failed install left model chunks');
  assert(await page.locator('#run').isDisabled(),'Failed install left execution enabled');
 }
 assert.equal(evidence.installation,'Download verified. Ready for local execution.');
 privatePhase=true;await context.setOffline(true);
 const frozen=qualityCases.filter(c=>c.role!=='coding').map(c=>({...c,partition:'previous-baseline'}));
 // New engineering-authored cases fixed before any candidate output is inspected.
 const unseen=[
 {id:'review-boundary',role:'review',prompt:'A JavaScript function is meant to return true when x is at least 10. It returns x > 10. Is the implementation correct? Answer only YES or NO.',expected:'NO'},
 {id:'review-preserve',role:'review',prompt:'A JavaScript function is meant to return the first item of a nonempty array. It returns items[0]. Is the implementation correct? Answer only YES or NO.',expected:'YES'},
 {id:'review-constant',role:'review',prompt:'A JavaScript function is meant to double any number n. It always returns 2. Is the implementation correct? Answer only YES or NO.',expected:'NO'},
 {id:'review-negative',role:'review',prompt:'A JavaScript function is meant to return true for negative numbers. It returns n < 0. Is the implementation correct? Answer only YES or NO.',expected:'YES'}
 ].map(c=>({...c,partition:'new-candidate-cases'}));
 for(const c of [...frozen,...unseen]){
  const start=await page.evaluate(()=>window.__runs.length);
  await page.locator('#prompt').fill(c.prompt);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:300000,polling:100});
  const status=await page.locator('#status').innerText();
  const runs=await page.evaluate(n=>window.__runs.slice(n),start);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,c.prompt);
  const answer=runs[0].terminal?.answer??'';
  const row={id:c.id,role:c.role,partition:c.partition,prompt:c.prompt,answer,status,expected:c.expected,terminalType:runs[0].terminal?.type??null};
  evidence.cases.push(row);
  assert.equal(status,'Local response received; quality not certified.');assert.equal(runs[0].terminal.type,'result');
  assert(answer.trim());assert.equal((await page.locator('#answer').innerText()).trim(),answer.trim());
  row.verdict=c.partition==='previous-baseline'?assessQualityCase(c.id,answer):{status:answer.trim()===c.expected?'conforms':'nonconforming',reason:'Exact requested yes/no output.'};
  if(c.role==='review')row.binaryDecisionCorrect=/^(?:yes|no)$/i.test(answer.trim())?answer.trim().toUpperCase()===c.expected:null;
 }
 assert.deepEqual(evidence.outbound,[]);
 const summary={};for(const c of evidence.cases){const s=summary[c.role]??={total:0,conforms:0,nonconforming:0,unscored:0};s.total++;s[c.verdict.status]++;}
 evidence.roles=summary;evidence.fixtureGatePassed=evidence.cases.every(c=>c.verdict.status==='conforms');
 evidence.nativeNaturalCompletionVerified=false;evidence.captureCompleted=true;
 // The explicit candidate retest is a strict gate, separate from functional
 // regression. Capturing outputs must never turn a failed candidate green.
 assert.equal(evidence.fixtureGatePassed,true,'AMD OLMo failed frozen quality conformance; no promotion');
 evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('olmo-1b-desktop-evidence',{recursive:true});await writeFile('olmo-1b-desktop-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));
 await page?.screenshot({path:'olmo-1b-desktop-evidence/'+engine+'.png',timeout:5000}).catch(()=>{});
 try{
  if(evidence.storage&&page)evidence.storage.final=await snapshotStorage().catch(()=>null);
  await context?.close();
 }finally{
  if(profile)await rm(profile,{recursive:true,force:true,maxRetries:3});
  evidence.profileCleanupCompleted=true;
  await writeFile('olmo-1b-desktop-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));
  console.log(JSON.stringify(evidence));server.close();
 }
}
