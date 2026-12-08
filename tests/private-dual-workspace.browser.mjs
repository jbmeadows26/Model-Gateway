import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile,mkdtemp,rm,statfs} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {assessFixture} from '../scripts/private-routing-policy.mjs';
import {qualityCases,assessQualityCase,summarizeQuality} from './private-quality-fixtures.mjs';
const root=resolve('private-dual-preview'),engine=process.env.LOCAL_QA_ENGINE==='webkit'?'webkit':'chromium';
const evidence={engine,sha:process.env.GATEWAY_TEST_SHA,scope:'isolated-unified-workspace-preview',physicalDevice:false,qualityVerified:false,checks:[],reports:[],requests:[]};
let controlledHTTPRequests=0,denyNetwork=false;
const deniedNetworkRequests=[];
const maintenancePaths=new Set(['/local-lab/sw.js','/local-coder/sw.js','/private-dual-offline-sw.js']);
// Service-Worker is a browser-controlled request header, not an application
// capability or URL-based exception. Every offline request is still denied.
function isDeniedMaintenance(r){
 return r.method==='GET'&&maintenancePaths.has(r.path)&&r.queryPresent===false&&r.serviceWorker==='script'&&r.status===503;
}
assert(isDeniedMaintenance({method:'GET',path:'/local-lab/sw.js',queryPresent:false,serviceWorker:'script',status:503}));
for(const override of [{method:'POST'},{path:'/api/infer'},{queryPresent:true},{serviceWorker:null},{status:200}]){
 assert(!isDeniedMaintenance({method:'GET',path:'/local-lab/sw.js',queryPresent:false,serviceWorker:'script',status:503,...override}));
}
const permanentHTTPRequests={forbidden:0,integrity:0};
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');
  if(denyNetwork){
   deniedNetworkRequests.push({method:req.method,path:u.pathname,queryPresent:u.search!=='',serviceWorker:req.headers['service-worker']??null,status:503});
   // Never return a script, model, shell asset or API response while offline.
   res.writeHead(503,{'Cache-Control':'no-store','Content-Length':0}).end();return;
  }
  if(req.method==='GET'&&u.pathname==='/__qa/controlled-install-fault'){
   controlledHTTPRequests++;
   res.writeHead(503,{'Content-Type':'text/plain','Cache-Control':'no-store'}).end('Controlled transient download failure');
   return;
  }
  if(req.method==='GET'&&u.pathname==='/__qa/controlled-install-permanent'){
   const kind=u.searchParams.get('kind');
   if(kind==='forbidden'){
    permanentHTTPRequests.forbidden++;
    res.writeHead(403,{'Content-Type':'text/plain','Cache-Control':'no-store'}).end('Controlled permanent authorization failure');return;
   }
   if(kind==='integrity'){
    // Use the pinned manifest's exact byte length, never its real bytes.
    // This exercises hash verification, not merely a truncated download.
    const manifest=JSON.parse(await readFile(resolve(root,'local-lab/manifest.json'),'utf8'));
    const size=manifest.files[1].size;
    if(!Number.isSafeInteger(size)||size<1||size>1048576)throw Error('Invalid small artifact fault fixture');
    permanentHTTPRequests.integrity++;
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':size,'Cache-Control':'no-store'}).end(Buffer.alloc(size));return;
   }
   res.writeHead(400).end();return;
  }
  if(req.method!=='GET'||u.pathname.startsWith('/api/')){evidence.requests.push({method:req.method,path:u.pathname});res.writeHead(503).end();return;}
  let p=resolve(root,'.'+decodeURIComponent(u.pathname==='/workspace'?'/workspace.html':u.pathname));
  if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,'index.html');
  res.setHeader('Content-Type',types[extname(p)]||'application/octet-stream');
  if(p.endsWith('/worker.mjs'))res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser,context,page,profile,privatePhase=false;const outbound=[],workerURLs=[];
function retryEligible(entry){
    const integrityOrStorage=/integrity|storage|quota|artifact|unexpected|unsupported|manifest|permission|denied/i.test(entry.status||'');
    const permanentHTTP=entry.network.some(n=>[400,401,403,404,410,451].includes(n.status));
    const transientHTTP=entry.network.some(n=>n.status===408||n.status===429||n.status>=500);
    const transientFetch=/failed to fetch|load failed|networkerror|network request failed|connection reset|connection timed out/i.test(entry.status||'');
    const cancelledDownload=entry.error?.includes('Timeout')&&/^Downloading \d+\/\d+:/.test(entry.status||'')&&entry.cleanupStatus==='Download cancelled.';
    return !integrityOrStorage&&!permanentHTTP&&(transientHTTP||transientFetch||cancelledDownload);
}
try{
 const options={viewport:{width:390,height:844},isMobile:true,hasTouch:true};
 if(engine==='chromium'){
  // Fresh disk-backed profile with normal browser quotas and no preseeded data.
  profile=await mkdtemp(resolve(tmpdir(),'eg-dual-workspace-'));
  const disk=await statfs(profile);
  evidence.storage={profileMode:'fresh-persistent-context',availableDiskBytes:disk.bavail*disk.bsize,totalDiskBytes:disk.blocks*disk.bsize};
  context=await chromium.launchPersistentContext(profile,options);
 }else{
  browser=await webkit.launch();context=await browser.newContext(options);
  evidence.storage={profileMode:'fresh-temporary-context'};
 }
 context.on('request',r=>{if(privatePhase&&!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))outbound.push(r.url().split('?')[0]);});
 await context.route('**/*',r=>{const u=r.request().url();if(u.startsWith(origin+'/'))return r.continue();if(!privatePhase&&/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(u).hostname))return r.continue();return r.abort();});
 await context.addInitScript(()=>{
  window.__qaReportedMemoryGiB=undefined;Object.defineProperty(navigator,'deviceMemory',{configurable:true,get:()=>window.__qaReportedMemoryGiB}); // Explicit policy inputs, not physical hardware evidence.
  window.__runs=[];window.__workerEvents=[];const post=Worker.prototype.postMessage,terminate=Worker.prototype.terminate,records=new WeakMap();
  Worker.prototype.terminate=function(...args){const result=Reflect.apply(terminate,this,args);const record=records.get(this);if(record){record.terminated=Date.now();record.terminationOrder=window.__workerEvents.push({type:'terminate',id:record.id});}return result;};
  Worker.prototype.postMessage=function(data,...args){
   if(typeof data?.prompt==='string'){const record={id:window.__runs.length,prompt:data.prompt,started:Date.now()};record.startOrder=window.__workerEvents.push({type:'dispatch',id:record.id});window.__runs.push(record);records.set(this,record);const worker=this;const listener=e=>{if(['result','error'].includes(e.data?.type)){record.ended=Date.now();record.terminal=e.data;worker.removeEventListener('message',listener);}};worker.addEventListener('message',listener);}
   return Reflect.apply(post,this,[data,...args]);
  };
 });
 const tabs=[];evidence.installations=[];
 // Record installer status and sanitized network failures instead of losing the cause
 // behind a generic locator timeout. Never seed, copy or skip model verification.
 for(const path of ['/local-lab/','/local-coder/']){
  const lab=await context.newPage();tabs.push(lab);
  const installation={path,attempts:[],errors:[]};evidence.installations.push(installation);
  let activeAttempt=null;
  const safeURL=value=>{try{const u=new URL(value);return u.origin+u.pathname;}catch{return 'invalid-url';}};
  lab.on('requestfailed',r=>{if(activeAttempt&&activeAttempt.network.length<100)activeAttempt.network.push({url:safeURL(r.url()),failure:r.failure()?.errorText??'request failed'});});
  lab.on('response',r=>{if(activeAttempt&&r.status()>=400&&activeAttempt.network.length<100)activeAttempt.network.push({url:safeURL(r.url()),status:r.status()});});
  lab.on('pageerror',e=>installation.errors.push(String(e.message).slice(0,300)));
  try{
   await lab.goto(origin+path);
   await lab.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});
   if(path==='/local-lab/'){
    evidence.storage.beforeInstall=await lab.evaluate(async()=>({estimate:await navigator.storage.estimate(),cacheNames:await caches.keys()}));
    // Initialization can open an empty model cache. Require zero actual cached entries.
    const entries=await lab.evaluate(async()=>{let n=0;for(const name of await caches.keys())if(name.startsWith('eg-local-model-v1-'))n+=(await (await caches.open(name)).keys()).length;return n;});
    assert.equal(entries,0,'Fresh context must not contain preinstalled model artifacts');
   }
   await lab.locator('#consent').check();
   const success='Download verified. Ready for local execution.';
   const cacheName=path==='/local-lab/'?'eg-local-model-v1-smollm2':'eg-local-model-v1-qwen-coder';
   // Exercise the actual staged installer for both distinct package sizes before any model download.
   installation.storageAdmission=[];
   const estimateCases=[
    {id:'unknown',estimate:null,status:'Browser storage availability could not be verified.'},
    {id:'missing-usage',estimate:{quota:1000000000},status:'Browser storage availability could not be verified.'},
    {id:'below-reserve',belowReserve:true,status:'Insufficient browser storage.'}
   ];
   for(const fixture of estimateCases){
    const marker=new URL(path+'qa-preserve-before-admission',origin).href;
    await lab.evaluate(async({fixture,cacheName,marker})=>{
     const manifest=await(await fetch('./manifest.json')).json();
     const reserve=Math.ceil(manifest.files.reduce((n,f)=>n+f.size,0)*1.2);
     const estimate=fixture.belowReserve?{quota:reserve-1,usage:0}:fixture.estimate;
     const originalFetch=window.fetch,ownEstimate=Object.getOwnPropertyDescriptor(navigator.storage,'estimate');
     window.__qaAdmission={fetches:0,reserve,originalFetch,ownEstimate};
     Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>estimate});
     window.fetch=function(input,...args){const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,location.href);if(url.hostname==='huggingface.co')window.__qaAdmission.fetches++;return Reflect.apply(originalFetch,window,[input,...args]);};
     await (await caches.open(cacheName)).put(marker,new Response('sentinel'));
    },{fixture,cacheName,marker});
    try{
     await lab.locator('#install').click();await lab.getByText(fixture.status,{exact:true}).waitFor({timeout:15000});
     assert(await lab.locator('#run').isDisabled());assert(await lab.locator('#install').isEnabled());
     const observed=await lab.evaluate(async({cacheName,marker})=>({fetches:window.__qaAdmission.fetches,reserve:window.__qaAdmission.reserve,preserved:!!await(await caches.open(cacheName)).match(marker)}),{cacheName,marker});
     assert.equal(observed.fetches,0);assert.equal(observed.preserved,true);assert(observed.reserve>0);
     installation.storageAdmission.push({id:fixture.id,...observed,passed:true});
    }finally{
     await lab.evaluate(async({cacheName,marker})=>{
      const state=window.__qaAdmission;window.fetch=state.originalFetch;
      if(state.ownEstimate)Object.defineProperty(navigator.storage,'estimate',state.ownEstimate);else delete navigator.storage.estimate;
      delete window.__qaAdmission;await(await caches.open(cacheName)).delete(marker);
     },{cacheName,marker});
    }
   }
   assert.equal(installation.storageAdmission.length,3);
   // Controlled transport fault on the SECOND real artifact, after a genuine cache write.
   // No model bytes, hashes, installer logic or inference responses are substituted.
   if(path==='/local-lab/'){
    const manifest=await lab.evaluate(async()=>{const r=await fetch('./manifest.json');if(!r.ok)throw Error('Missing fixture manifest');return r.json();});
    assert(manifest.files.length>=2);
    const first=new URL(path+'models/'+manifest.model+'/'+manifest.files[0].path,origin).href;
    const failureURL='https://huggingface.co/'+manifest.model+'/resolve/'+manifest.revision+'/'+manifest.files[1].path;
    // Exercise actual installer rejection and the same retry policy used below.
    // These are separately labeled, expected failures, not failed acceptance.
    installation.permanentFaults=[];
    for(const kind of ['forbidden','integrity']){
     const expectedStatus=kind==='forbidden'?403:200;
     const endpoint=new URL('/__qa/controlled-install-permanent',origin);endpoint.searchParams.set('kind',kind);
     const entry={kind,attempt:1,network:[],startedAt:new Date().toISOString()};
     installation.permanentFaults.push(entry);activeAttempt=entry;
     try{
      await lab.evaluate(({cacheName,first,failureURL,endpoint})=>{
       const original=window.fetch;
       window.__permanentInstallFault={injected:0,partialCacheObserved:false,status:null};
       window.fetch=async function(input,options){
        const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,location.href);
        if(url.href!==failureURL)return Reflect.apply(original,window,[input,options]);
        window.fetch=original;
        const fault=window.__permanentInstallFault;fault.injected++;
        fault.partialCacheObserved=await caches.has(cacheName)&&Boolean(await (await caches.open(cacheName)).match(first));
        const response=await Reflect.apply(original,window,[endpoint,{cache:'no-store',credentials:'omit',signal:options?.signal}]);
        fault.status=response.status;
        if(response.ok)fault.responseBytes=(await response.clone().arrayBuffer()).byteLength;
        return response;
       };
      },{cacheName,first,failureURL,endpoint:endpoint.href});
      await lab.locator('#install').click();
      await lab.waitForFunction(expected=>{
       const status=document.querySelector('#status')?.textContent;
       return status===expected||(!document.querySelector('#install')?.disabled&&document.querySelector('#cancel')?.disabled);
      },success,{timeout:300000,polling:100});
      entry.status=await lab.locator('#status').innerText();
      entry.observed=await lab.evaluate(()=>window.__permanentInstallFault);
      entry.serverRequests=permanentHTTPRequests[kind];
      assert.equal(entry.observed.injected,1);assert.equal(entry.observed.partialCacheObserved,true);
      assert.equal(entry.serverRequests,1);assert.equal(entry.observed.status,expectedStatus);
      if(!entry.network.some(n=>n.status===expectedStatus))entry.network.push({url:origin+'/__qa/controlled-install-permanent',status:expectedStatus,source:'native-fetch-response'});
      assert.equal(entry.status,kind==='forbidden'?'Model download failed: '+manifest.files[1].path:'Model integrity check failed: '+manifest.files[1].path);
      if(kind==='integrity')assert.equal(entry.observed.responseBytes,manifest.files[1].size,'Integrity fixture must have the expected byte length');
      entry.retryEligible=retryEligible(entry);
      assert.equal(entry.retryEligible,false,'Permanent failures must never qualify for retry');
      entry.cleanupVerified=await lab.evaluate(async name=>!await caches.has(name),cacheName);
      assert.equal(entry.cleanupVerified,true,'Incomplete cache must be deleted on permanent failure');
      assert(await lab.locator('#run').isDisabled(),'Failed installation must not be executable');
      assert(await lab.locator('#install').isEnabled(),'Explicit fresh installation remains available');
      entry.passed=true;
     }finally{entry.finishedAt=new Date().toISOString();activeAttempt=null;}
    }
    installation.controlledFault={status:503,artifact:manifest.files[1].path,injected:0,partialCacheObserved:false};
    // WebKit's service-worker-controlled page can bypass Playwright request routing.
    // Redirect precisely one installer fetch to a real loopback HTTP 503, then
    // immediately restore native fetch. All other requests retain their original URL.
    await lab.evaluate(({cacheName,first,failureURL})=>{
     const original=window.fetch;
     window.__controlledInstallFault={injected:0,partialCacheObserved:false,status:null};
     window.fetch=async function(input,options){
      const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,location.href);
      if(url.href!==failureURL)return Reflect.apply(original,window,[input,options]);
      window.fetch=original;
      const fault=window.__controlledInstallFault;
      fault.injected++;
      fault.partialCacheObserved=await caches.has(cacheName)&&Boolean(await (await caches.open(cacheName)).match(first));
      const response=await Reflect.apply(original,window,[new URL('/__qa/controlled-install-fault',location.origin),{cache:'no-store',credentials:'omit',signal:options?.signal}]);
      fault.status=response.status;
      return response;
     };
    },{cacheName,first,failureURL});
   }
   for(let attempt=1;attempt<=2;attempt++){
    const entry={attempt,startedAt:new Date().toISOString(),network:[]};
    installation.attempts.push(entry);activeAttempt=entry;
    try{
     await lab.locator('#install').click();
     // A failed installer restores its controls. Report that terminal state immediately.
     await lab.waitForFunction(expected=>{
      const status=document.querySelector('#status')?.textContent;
      return status===expected||(!document.querySelector('#install')?.disabled&&document.querySelector('#cancel')?.disabled);
     },success,{timeout:300000,polling:100});
     entry.status=await lab.locator('#status').innerText();
     if(entry.status===success){entry.passed=true;installation.passed=true;break;}
     entry.passed=false;
    }catch(e){
     entry.passed=false;entry.error=String(e).slice(0,400);
     entry.status=await lab.locator('#status').innerText({timeout:3000}).catch(()=>null);
     // A hung installation must stop and finish its cache cleanup before a retry.
     if(await lab.locator('#cancel').isEnabled().catch(()=>false)){
      await lab.locator('#cancel').click();
      await lab.waitForFunction(()=>document.querySelector('#cancel')?.disabled&&!document.querySelector('#install')?.disabled,null,{timeout:30000});
      entry.cleanupStatus=await lab.locator('#status').innerText();
     }
    }finally{entry.finishedAt=new Date().toISOString();activeAttempt=null;}
    if(installation.controlledFault){
     const observed=await lab.evaluate(()=>window.__controlledInstallFault);
     Object.assign(installation.controlledFault,observed,{serverRequests:controlledHTTPRequests});
     // Some engines do not report service-worker-controlled fetches to Playwright.
     // Record the actual native Response status separately from the page event stream.
     if(observed?.injected===1&&Number.isInteger(observed.status)&&!entry.network.some(n=>n.status===observed.status)){
      entry.network.push({url:origin+'/__qa/controlled-install-fault',status:observed.status,source:'native-fetch-response'});
     }
    }
    entry.retryEligible=retryEligible(entry);
    if(attempt===2||!entry.retryEligible)throw Error('Private model installation failed for '+path+': '+(entry.status||entry.error||'unknown error'));
    entry.cleanupVerified=await lab.evaluate(async name=>!await caches.has(name),cacheName);
    assert.equal(entry.cleanupVerified,true,'Installer must delete the incomplete cache before retry');
    assert(await lab.locator('#run').isDisabled(),'Partially installed model must not be executable');
    console.warn('Retrying one transient or cancelled model download: '+path+'; first attempt status: '+entry.status);
   }
   assert.equal(installation.passed,true);
   assert.equal(await lab.locator('#status').innerText(),success);
   if(installation.controlledFault){
    Object.assign(installation.controlledFault,await lab.evaluate(()=>window.__controlledInstallFault),{serverRequests:controlledHTTPRequests});
    assert.equal(installation.controlledFault.serverRequests,1,'Exactly one real loopback HTTP 503 must be served');
    assert.equal(installation.controlledFault.status,503,'Native fetch must receive the HTTP 503');
    assert.equal(installation.controlledFault.injected,1,'Controlled HTTP failure must be exercised exactly once');
    assert.equal(installation.controlledFault.partialCacheObserved,true,'Fault must occur after a real partial cache write');
    assert.equal(installation.attempts.length,2,'Exactly one additional installation attempt required');
    assert.equal(installation.attempts[0].passed,false);assert.equal(installation.attempts[0].retryEligible,true);
    assert(installation.attempts[0].network.some(n=>n.status===503),'Missing observed HTTP 503');
    assert.equal(installation.attempts[0].cleanupVerified,true);
    assert.equal(installation.attempts[1].passed,true);
   }
  }catch(e){
   installation.passed=false;installation.failure=String(e);
   installation.terminal=await lab.locator('#status').innerText({timeout:3000}).catch(()=>null);
   await mkdir('private-dual-evidence',{recursive:true});
   await lab.screenshot({path:'private-dual-evidence/'+engine+'-install-'+(path.includes('coder')?'coding':'general')+'.png',timeout:5000}).catch(()=>{});
   throw e;
  }
 }
 page=await context.newPage();page.on('worker',w=>workerURLs.push(w.url()));await page.goto(origin+'/workspace');await page.locator('#private-dual-run').waitFor();privatePhase=true;
 const baseline=evidence.requests.length;
 const modelA='HuggingFaceTB/SmolLM2-135M-Instruct',modelB='onnx-community/Qwen2.5-Coder-0.5B-Instruct';
 const record=name=>evidence.checks.push({name,passed:true});
 assert(evidence.installations[0].permanentFaults.every(f=>f.passed&&f.retryEligible===false&&f.cleanupVerified));
 assert(evidence.installations.length===2&&evidence.installations.every(i=>i.storageAdmission?.length===3&&i.storageAdmission.every(c=>c.passed&&c.fetches===0&&c.preserved)));
 record('both-model-packages-storage-admission-before-download');
 record('permanent-http-403-rejected-without-retry');
 record('same-size-artifact-hash-mismatch-rejected-without-retry');
 record('controlled-transient-download-retry-and-partial-cache-cleanup');
 async function execute(kind,prompt,models,{parallel=false,expectedKind=kind,expectedConcurrent=1}={}){
  const start=await page.evaluate(()=>window.__runs.length),urlStart=workerURLs.length;
  await page.locator('#private-dual-kind').selectOption(kind);await page.locator('#private-dual-parallel').setChecked(parallel);await page.locator('#prompt').fill(prompt);await page.locator('#private-dual-run').click();
  await page.waitForFunction(()=>['complete','error','cancelled'].includes(document.querySelector('#private-dual-status')?.dataset.state),null,{timeout:650000});
  assert.equal(await page.locator('#private-dual-status').getAttribute('data-state'),'complete',await page.locator('#private-dual-status').innerText());
  const runs=await page.evaluate(n=>window.__runs.slice(n),start);assert.equal(runs.length,models.length);
  assert(runs.every(r=>r.terminal?.type==='result'&&r.terminal.answer.trim()));
  const urls=workerURLs.slice(urlStart);assert.equal(urls.length,models.length);
  assert.equal(urls.filter(u=>u.includes('/local-coder/worker.mjs')).length,models.filter(m=>m===modelB).length);
  assert.equal(urls.filter(u=>u.includes('/local-lab/worker.mjs')).length,models.filter(m=>m===modelA).length);
  assert(await page.locator('#results').isVisible());
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:15000}),page.locator('#export').click()]);
  const report=JSON.parse(await readFile(await download.path(),'utf8'));
  assert.equal(report.task,prompt);assert.deepEqual(report.stages.map(s=>s.requested),models);
  for(const s of report.stages){assert.equal(s.status,'responses-received');assert(runs.some(r=>r.terminal.answer===s.answer));assert(report.modelResponses.some(a=>a.stageId===s.id&&a.answer===s.answer&&a.requestedModel===s.requested));}
  assert.equal(report.validation,'not-executed');assert.equal(report.workflow.execution.qualityVerified,false);
  assert.equal(report.workflow.kind,expectedKind);assert.equal(report.workflow.routing.source,kind==='auto'?'automatic':'manual');assert.equal(report.workflow.routing.resources.maxConcurrent,expectedConcurrent);assert.equal(report.workflow.routing.resources.parallelConsent,parallel);
  assert.equal(report.workflow.routing.generationLimits[modelA],48);assert.equal(report.workflow.routing.generationLimits[modelB],128);
  evidence.reports.push({kind,report,runs});return {report,runs};
 }
 const general=await execute('auto','Name one color.',[modelA],{expectedKind:'general'});record('prompt-intent-general-route');assert(assessFixture('one-color',general.runs[0].terminal.answer).passed);record('actual-inference-after-controlled-installation-retry');
 const coding=await execute('auto','Write a short JavaScript add function.',[modelB],{expectedKind:'coding'});record('prompt-intent-coding-route');
 const serial=await execute('auto','Compare both models: write a short JavaScript add function.',[modelA,modelB],{expectedKind:'compare'});
 assert(serial.runs.every(r=>Number.isInteger(r.terminationOrder)));assert(serial.runs[0].terminationOrder<serial.runs[1].startOrder,'Second worker dispatched before first worker terminated');record('unknown-memory-default-serial');

 const unknownConsent=await execute('compare','Write a short JavaScript add function.',[modelA,modelB],{parallel:true});
 assert.equal(unknownConsent.report.workflow.routing.resources.reportedMemoryGiB,null);assert(unknownConsent.runs.every(r=>Number.isInteger(r.terminationOrder)));assert(unknownConsent.runs[0].terminationOrder<unknownConsent.runs[1].startOrder,'Unknown memory must force serial dispatch despite consent');record('unknown-memory-consent-forced-serial');
 await page.evaluate(()=>{window.__qaReportedMemoryGiB=4;});
 const constrainedConsent=await execute('compare','Write a short JavaScript add function.',[modelA,modelB],{parallel:true});
 assert.equal(constrainedConsent.report.workflow.routing.resources.reportedMemoryGiB,4);assert(constrainedConsent.runs.every(r=>Number.isInteger(r.terminationOrder)));assert(constrainedConsent.runs[0].terminationOrder<constrainedConsent.runs[1].startOrder,'Constrained memory must force serial dispatch despite consent');record('constrained-memory-consent-forced-serial');
 await page.evaluate(()=>{window.__qaReportedMemoryGiB=8;});
 const pair=await execute('compare','Write a short JavaScript add function.',[modelA,modelB],{parallel:true,expectedConcurrent:2});
 assert.equal(pair.report.workflow.routing.resources.reportedMemoryGiB,8);assert(pair.runs.every(r=>Number.isInteger(r.terminationOrder)));assert(Math.max(...pair.runs.map(r=>r.startOrder))<Math.min(...pair.runs.map(r=>r.terminationOrder)),'Both workers must be dispatched before either terminates');record('workspace-two-native-workers-overlap');
 await page.evaluate(()=>{window.__qaReportedMemoryGiB=undefined;});
 const chain=await execute('auto','Write a JavaScript function to add two numbers, then review and correct it.',[modelB,modelA,modelB],{expectedKind:'engineering'});
 assert(chain.runs[1].prompt.includes(JSON.stringify(chain.runs[0].terminal.answer)));
 assert(chain.runs[2].prompt.includes(JSON.stringify(chain.runs[0].terminal.answer))&&chain.runs[2].prompt.includes(JSON.stringify(chain.runs[1].terminal.answer)));
 assert.equal(chain.report.candidate,chain.runs[2].terminal.answer);record('workspace-automatic-engineering-chain-and-real-export');
 const qualification=chain.report.workflow.reviewQualification;
 assert.equal(qualification.model,modelA);assert.equal(qualification.status,'failed-conformance');assert.equal(qualification.qualified,false);
 assert.equal(qualification.verifiedReview,false);assert.equal(qualification.humanReviewRequired,true);assert.equal(qualification.fixtureEvidence.conforms,0);assert.equal(qualification.fixtureEvidence.total,2);
 assert.equal(chain.report.requiresHumanApproval,true);assert.equal(chain.report.validation,'not-executed');
 assert.equal(await page.locator('#export').innerText(),'Download unverified draft');
 assert.match(await page.locator('#private-review-qualification').innerText(),/no qualified reviewer/);
 assert.equal(await page.locator('[data-role="review"] h3').innerText(),'Experimental reviewer response (unqualified)');
 record('failed-reviewer-disposition-visible-and-preserved-in-export');
 evidence.fixtureQuality={scope:'narrow-static-fixtures-only',general:assessFixture('one-color',general.runs[0].terminal.answer),coding:assessFixture('add-function',coding.runs[0].terminal.answer),comparison:pair.runs.map(r=>assessFixture('add-function',r.terminal.answer)),draft:assessFixture('add-function',chain.runs[0].terminal.answer),correction:assessFixture('add-function',chain.runs[2].terminal.answer)};
 assert(evidence.fixtureQuality.general.passed&&evidence.fixtureQuality.coding.passed,'Baseline task quality fixture failed');record('baseline-static-quality-fixtures');
 assert(evidence.fixtureQuality.draft.passed&&evidence.fixtureQuality.correction.passed,'Engineering draft/correction quality fixture failed');record('engineering-draft-and-correction-static-quality-fixtures');
 // Cancel native workers, without injecting synthetic answers or intercepting model output.
 async function cancelActive(kind,prompt,parallel,expectedWorkers){
  const before=await page.evaluate(()=>window.__runs.length);
  await page.locator('#private-dual-kind').selectOption(kind);await page.locator('#private-dual-parallel').setChecked(parallel);await page.locator('#prompt').fill(prompt);await page.locator('#private-dual-run').click();
  await page.waitForFunction(({before,expectedWorkers})=>window.__runs.slice(before).length===expectedWorkers&&window.__runs.slice(before).every(r=>!r.terminationOrder),{before,expectedWorkers},{timeout:90000,polling:20});
  await page.locator('#private-dual-cancel').click();
  await page.waitForFunction(()=>document.querySelector('#private-dual-status')?.dataset.state==='cancelled'&&!document.querySelector('#private-dual-run')?.disabled,null,{timeout:30000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),before);
  assert.equal(runs.length,expectedWorkers,'Cancellation must prevent downstream dispatch');
  assert(runs.every(r=>Number.isInteger(r.terminationOrder)&&r.terminationOrder>r.startOrder),'Each dispatched worker must terminate');
  assert(await page.locator('#private-dual-cancel').isDisabled());assert(await page.locator('#export').isDisabled(),'A cancelled workflow must not export a prior or partial candidate');
  assert.equal(await page.locator('#private-dual-status').innerText(),'Private execution cancelled.');
  evidence.cancellations??=[];evidence.cancellations.push({kind,expectedWorkers,runs});
 }
 await cancelActive('engineering','Write a JavaScript function to add two numbers, then review and correct it.',false,1);record('engineering-cancellation-blocks-dependent-stages');
 await cancelActive('compare','Write a long list of JavaScript examples.',true,1);record('unknown-memory-cancellation-blocks-second-worker');
 await page.evaluate(()=>{window.__qaReportedMemoryGiB=8;});
 await cancelActive('compare','Write a long list of JavaScript examples.',true,2);record('parallel-cancellation-terminates-both-workers');
 await page.evaluate(()=>{window.__qaReportedMemoryGiB=undefined;});
 await execute('auto','Name one color.',[modelA],{expectedKind:'general'});record('actual-private-recovery-after-cancellation');
 // Corrupt a real cached artifact temporarily; verify preflight blocks the entire workflow.
 await page.evaluate(async()=>{
  const {default:config}=await import('/private-dual-config.mjs');const c=config.find(x=>x.key==='coding');const f=c.manifest.files.find(x=>x.path.endsWith('.json'));
  if(!f)throw Error('Missing reversible JSON artifact');
  const cache=await caches.open(c.cache),url=new URL(c.scope+'models/'+c.model+'/'+f.path,location.origin).href;
  const response=await cache.match(url);if(!response)throw Error('Missing installed artifact');
  window.__dualSavedArtifact={cache:c.cache,url,response};await cache.put(url,new Response('corrupted functional acceptance fixture'));
 });
 const corruptBefore=await page.evaluate(()=>window.__runs.length);
 await page.locator('#private-dual-kind').selectOption('engineering');await page.locator('#prompt').fill('Write a JavaScript function to add two numbers.');await page.locator('#private-dual-run').click();
 await page.waitForFunction(()=>document.querySelector('#private-dual-status')?.dataset.state==='error',null,{timeout:90000});
 assert.match(await page.locator('#private-dual-status').innerText(),/Private artifact read failed|Private model integrity failed/);
 assert.equal(await page.evaluate(()=>window.__runs.length),corruptBefore);assert(await page.locator('#export').isDisabled());record('corrupt-required-artifact-blocks-entire-workflow');
 await page.evaluate(async()=>{const {cache,url,response}=window.__dualSavedArtifact;await (await caches.open(cache)).put(url,response);delete window.__dualSavedArtifact;});
 await execute('auto','Write a short JavaScript add function.',[modelB],{expectedKind:'coding'});record('actual-private-recovery-after-artifact-repair');
 // Induce a real native reviewer failure: remove its exact cached WASM, not its output.
 // The model artifacts remain intact, so the draft should run and only the reviewer fail.
 const faultTask='Write a JavaScript function to add two numbers, then review and correct it.';
 const faultBefore=await page.evaluate(()=>window.__runs.length);
 await page.evaluate(async()=>{
  const {default:config}=await import('/private-dual-config.mjs');const c=config.find(x=>x.key==='general');
  const path=c.manifest.runtimeFiles.find(x=>x.endsWith('ort-wasm-simd-threaded.jsep.wasm'));if(!path)throw Error('Missing runtime manifest WASM entry');
  const cache=await caches.open(c.shell),url=new URL(c.scope+path,location.origin).href;
  const response=await cache.match(url);if(!response)throw Error('Missing cached WASM before fault injection');
  // Do not hold a cache-backed Response across deletion and restoration.
   const bytes=await response.arrayBuffer(),headers=[...response.headers.entries()];
   const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
   const before=await navigator.storage.estimate();
   window.__reviewerFault={cache:c.shell,url,bytes,headers,sha256,before};
   if(!await cache.delete(url))throw Error('Could not remove WASM');
   if(await cache.match(url))throw Error('Runtime fault was not installed');
 });
 try{
  await page.locator('#private-dual-kind').selectOption('engineering');await page.locator('#private-dual-parallel').setChecked(false);await page.locator('#prompt').fill(faultTask);await page.locator('#private-dual-run').click();
  await page.waitForFunction(()=>['complete','error','cancelled'].includes(document.querySelector('#private-dual-status')?.dataset.state)&&!document.querySelector('#private-dual-run')?.disabled,null,{timeout:650000});
  assert.equal(await page.locator('#private-dual-status').getAttribute('data-state'),'error');
  assert.match(await page.locator('#private-dual-status').innerText(),/Incomplete workflow.*diagnostic only/);
  const runs=await page.evaluate(n=>window.__runs.slice(n),faultBefore);
  assert.equal(runs.length,2,'Correction must not dispatch after reviewer failure');
  assert.equal(runs[0].terminal?.type,'result');assert(runs[0].terminal.answer.trim());
  assert.equal(runs[1].terminal?.type,'error');assert.match(runs[1].terminal.message,/Cached ONNX WASM missing/);
  assert(runs.every(r=>Number.isInteger(r.terminationOrder)&&r.terminationOrder>r.startOrder));
  assert.equal(await page.locator('#export').innerText(),'Download diagnostic');
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:15000}),page.locator('#export').click()]);
  const diagnostic=JSON.parse(await readFile(await download.path(),'utf8'));
  assert.equal(diagnostic.task,faultTask);assert.equal(diagnostic.status,'incomplete-workflow');assert.equal(diagnostic.candidate,null);
  assert.equal(diagnostic.validation,'not-executed');assert.equal(diagnostic.delivery,'not-sent');assert.equal(diagnostic.requiresHumanApproval,true);
  assert.deepEqual(diagnostic.stages.map(s=>s.status),['responses-received','incomplete','blocked-dependency-or-policy']);
  assert.deepEqual(diagnostic.stages.map(s=>s.attempts.length),[1,1,0]);
  assert.equal(diagnostic.workflow.execution.dispatchAttempts,2);assert.equal(diagnostic.workflow.execution.respondedStages,1);
  assert.equal(diagnostic.modelResponses.length,1);assert.equal(diagnostic.modelResponses[0].answer,runs[0].terminal.answer);
  assert.match(diagnostic.stages[1].attempts[0].reason,/Cached ONNX WASM missing/);
  evidence.runtimeFault={runs,diagnostic};record('native-reviewer-failure-blocks-correction-and-withholds-candidate');
 }finally{
  evidence.runtimeFaultStorage=await page.evaluate(async()=>{
    const {cache,url,bytes,headers,sha256,before}=window.__reviewerFault;
    const c=await caches.open(cache),beforeRestore=await navigator.storage.estimate();
    try{
     await c.put(url,new Response(bytes,{headers}));
     const restored=await c.match(url);if(!restored)throw Error('Runtime restoration missing');
     const actual=await restored.arrayBuffer();
     const restoredDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',actual)),b=>b.toString(16).padStart(2,'0')).join('');
     if(actual.byteLength!==bytes.byteLength||restoredDigest!==sha256)throw Error('Restored WASM integrity mismatch');
     return {before,beforeRestore,afterRestore:await navigator.storage.estimate(),bytes:bytes.byteLength,sha256,restoredDigest,restored:true};
    }catch(error){
     return {before,beforeRestore,afterRestore:await navigator.storage.estimate(),bytes:bytes.byteLength,sha256,restored:false,error:String(error)};
    }finally{delete window.__reviewerFault;}
   });
   assert.equal(evidence.runtimeFaultStorage.restored,true,JSON.stringify(evidence.runtimeFaultStorage));
   assert.equal(evidence.runtimeFaultStorage.sha256,evidence.runtimeFaultStorage.restoredDigest);
 }
 const recovered=await execute('auto',faultTask,[modelB,modelA,modelB],{expectedKind:'engineering'});
 assert.equal(recovered.report.candidate,recovered.runs[2].terminal.answer);
 assert(assessFixture('add-function',recovered.report.candidate).passed);
 record('full-engineering-recovery-after-native-reviewer-runtime-fault');
 // Unsupported operations must not dispatch under either automatic or explicit routing.
 // Keep one known good previous result so stale export suppression is also checked.
 const blockedBefore=await page.evaluate(()=>window.__runs.length);
 const blockedWorkerURLs=workerURLs.length;
 evidence.routingRejections=[];
 for(const [profile,prompt] of [
  ['auto','Generate an image of a mountain.'],
  ['general','Browse the web for news.'],
  ['coding','Deploy my website.'],
  ['compare','Compare both models: generate a video.'],
  ['engineering','Send an email.'],
  ['auto','Analyze this screenshot.'],
  ['general','Generate\u200b an\nimage.']
 ]){
  await page.locator('#private-dual-kind').selectOption(profile);await page.locator('#prompt').fill(prompt);
  assert.match(await page.locator('#private-dual-route').innerText(),/outside the qualified private text models/);
  await page.locator('#private-dual-run').click();
  await page.waitForFunction(()=>document.querySelector('#private-dual-status')?.dataset.state==='error'&&!document.querySelector('#private-dual-run')?.disabled,null,{timeout:30000});
  assert.match(await page.locator('#private-dual-status').innerText(),/outside the qualified private text models/);
  assert.equal(await page.evaluate(()=>window.__runs.length),blockedBefore);
  assert.equal(workerURLs.length,blockedWorkerURLs);
  assert(await page.locator('#export').isDisabled());
  evidence.routingRejections.push({profile,prompt,workerDispatches:0,exportDisabled:true});
 }
 record('unsupported-auto-intent-blocked-before-dispatch');
 record('unsupported-intent-blocked-across-manual-routing-profiles');
 const manual=await execute('general','Name one color.',[modelA],{expectedKind:'general'});
 assert(assessFixture('one-color',manual.runs[0].terminal.answer).passed);
 record('valid-manual-route-recovers-after-policy-rejection');
 // Capture each frozen case through the real workspace and downloaded handoff.
 // Score all native responses, including refusals, without retrying for correctness.
 // A quality failure is recorded separately; functional CI never certifies accuracy.
 evidence.qualityAudit={cases:[],summary:null};
 for(const c of qualityCases){
  const model=c.profile==='coding'?modelB:modelA;
  const result=await execute(c.profile,c.prompt,[model],{expectedKind:c.profile});
  const answer=result.runs[0].terminal.answer,response=result.report.modelResponses[0];
  assert.equal(result.runs[0].prompt,c.prompt,'No reference or altered prompt may reach the native worker');
  assert.equal(response.answer,answer);assert.equal(response.requestedModel,model);
  const verdict=assessQualityCase(c.id,answer);
  evidence.qualityAudit.cases.push({id:c.id,role:c.role,model,revision:response.revision,maxNewTokens:response.maxNewTokens,prompt:c.prompt,answer,verdict});
 }
 evidence.qualityAudit.summary=summarizeQuality(evidence.qualityAudit.cases);
 assert.equal(evidence.qualityAudit.summary.qualityCertified,false);
 assert.equal(evidence.qualityAudit.summary.releaseAuthorized,false);
 assert.equal(Object.values(evidence.qualityAudit.summary.counts).reduce((a,b)=>a+b,0),qualityCases.length);
 record('frozen-output-quality-audit-captured-without-claiming-certification');
 // Offline means a fresh workspace reload, not only a previously opened tab.
 await page.waitForFunction(()=>navigator.serviceWorker?.controller?.scriptURL.endsWith('/private-dual-offline-sw.js'),null,{timeout:120000});
 const shell=await page.evaluate(async()=>{
  const names=(await caches.keys()).filter(n=>n.startsWith('eg-private-dual-shell-'));
  if(names.length!==1)throw Error('Expected one current dual workspace shell cache');
  const cache=await caches.open(names[0]);return {name:names[0],keys:(await cache.keys()).map(r=>new URL(r.url).pathname+new URL(r.url).search).sort()};
 });
 assert.deepEqual(shell.keys,['/workspace','/style.css?v=elephant-14','/app.mjs?v=elephant-marketing-entry-1','/engine.mjs','/orchestrator.mjs','/private-dual-workspace.mjs','/private-routing-policy.mjs','/private-dual-config.mjs'].sort());
 const offlineRequestsStart=deniedNetworkRequests.length;
 evidence.offlineWorkspace={shell,networkDisabled:true};
 try{
  denyNetwork=true;await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await page.locator('#private-dual-run').waitFor({timeout:60000});
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  assert(await page.locator('#export').isDisabled(),'Reload must not restore stale private output');
  const offline=await execute('compare','Name one color.',[modelA,modelB],{expectedKind:'compare'});
  assert.equal(offline.report.modelResponses.length,2);
  evidence.offlineWorkspace.responses=offline.report.modelResponses.map(r=>({model:r.model,revision:r.revision,answer:r.answer}));
  // Keep the original comparison intact, including any refusal. Independently
  // verify each model on an in-scope task to distinguish execution from utility.
  const offlineGeneral=await execute('general','Name one color.',[modelA],{expectedKind:'general'});
  const offlineCoding=await execute('coding','Write a short JavaScript add function.',[modelB],{expectedKind:'coding'});
  evidence.offlineWorkspace.roleFixtures={general:assessFixture('one-color',offlineGeneral.runs[0].terminal.answer),coding:assessFixture('add-function',offlineCoding.runs[0].terminal.answer)};
  assert(evidence.offlineWorkspace.roleFixtures.general.passed&&evidence.offlineWorkspace.roleFixtures.coding.passed,'Offline role-specific baseline fixture failed');
  assert.deepEqual(outbound,[]);
  evidence.offlineWorkspace.deniedRequests=deniedNetworkRequests.slice(offlineRequestsStart);
  evidence.offlineWorkspace.deniedMaintenanceRequests=evidence.offlineWorkspace.deniedRequests.filter(isDeniedMaintenance);
  evidence.offlineWorkspace.unexpectedRequests=evidence.offlineWorkspace.deniedRequests.filter(r=>!isDeniedMaintenance(r));
  assert.deepEqual(evidence.offlineWorkspace.unexpectedRequests,[],'Offline application attempted a network request beyond denied browser service-worker script checks');
  record('fresh-offline-workspace-reload-and-two-native-models');
  record('offline-role-specific-baseline-quality-fixtures');
 }finally{
  evidence.offlineWorkspace.deniedRequests=deniedNetworkRequests.slice(offlineRequestsStart);
  evidence.offlineWorkspace.deniedMaintenanceRequests=evidence.offlineWorkspace.deniedRequests.filter(isDeniedMaintenance);
  evidence.offlineWorkspace.unexpectedRequests=evidence.offlineWorkspace.deniedRequests.filter(r=>!isDeniedMaintenance(r));
  await context.setOffline(false);denyNetwork=false;
 }
 await tabs[1].locator('#remove').click();await tabs[1].getByText('Model removed.',{exact:true}).waitFor();
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#private-dual-kind').selectOption('engineering');await page.locator('#prompt').fill('Write a JavaScript function to add two numbers.');await page.locator('#private-dual-run').click();
 await page.waitForFunction(()=>document.querySelector('#private-dual-status')?.dataset.state==='error',null,{timeout:60000});
 assert.match(await page.locator('#private-dual-status').innerText(),/Install the required private model/);
 assert.equal(await page.evaluate(()=>window.__runs.length),before);assert(await page.locator('#export').isDisabled());record('missing-required-model-blocks-all-dispatch');
 await execute('auto','Name one color.',[modelA],{expectedKind:'general'});record('remaining-installed-model-runs-after-coder-removal');
 assert.deepEqual(outbound,[]);assert(!evidence.requests.slice(baseline).some(r=>r.method!=='GET'||r.path.includes('/infer')));record('no-hosted-inference-or-external-request');
 evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#private-dual-status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('private-dual-evidence',{recursive:true});
 await page?.screenshot({path:'private-dual-evidence/'+engine+'.png',timeout:5000}).catch(()=>{});
 try{
  if(page&&evidence.storage)evidence.storage.final=await page.evaluate(()=>navigator.storage.estimate()).catch(()=>null);
  await context?.close();await browser?.close();
 }finally{
  try{
   if(profile){await rm(profile,{recursive:true,force:true,maxRetries:3});evidence.storage.profileCleanupCompleted=true;}
  }finally{
   await writeFile('private-dual-evidence/'+engine+'.json',JSON.stringify({...evidence,outbound,workerURLs},null,2));
   console.log(JSON.stringify({...evidence,outbound,workerURLs}));server.close();
  }
 }
}
