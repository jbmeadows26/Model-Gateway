import {chromium,webkit,firefox} from "playwright";
import {createServer} from "node:http";
import {readFile,stat,mkdir,writeFile,mkdtemp,rm} from "node:fs/promises";
import {resolve,extname,sep,join} from "node:path";
import assert from "node:assert/strict";
import {tmpdir} from "node:os";
const root=resolve("vercel-public"), engine=process.env.QA_ENGINE;
assert(["chromium","webkit","firefox","edge"].includes(engine));
const types={".html":"text/html",".mjs":"text/javascript",".js":"text/javascript",".css":"text/css",".json":"application/json",".wasm":"application/wasm",".svg":"image/svg+xml",".png":"image/png",".woff2":"font/woff2"};
const apiRequests=[];
let offlineGate=false;const serverTraffic=[];
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,"http://localhost");
  if(offlineGate){serverTraffic.push({method:req.method,path:u.pathname});res.writeHead(503).end("Network disabled by offline acceptance gate");return;}
  if(u.pathname.startsWith("/api/")){apiRequests.push({method:req.method,path:u.pathname});res.writeHead(503,{"Content-Type":"application/json"}).end('{"error":"Hosted API disabled in QA"}');return;}
  if(u.pathname==="/qa-storage/"||u.pathname==="/qa-storage/other/"){res.writeHead(200,{"Content-Type":"text/html"}).end("<!doctype html><title>Storage control</title>");return;}
  const path=u.pathname==="/workspace"?"/workspace.html":u.pathname;
  let p=resolve(root,"."+decodeURIComponent(path));
  if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,"index.html");
  res.setHeader("Content-Type",types[extname(p)]||"application/octet-stream");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const mobile=["chromium","webkit"].includes(engine);
let browser,page,context,profile;const diagnostics=[],layouts=[],blocked=[],workerEvidence=[];
const evidence={engine,head:process.env.QA_HEAD_SHA,physicalDevice:false,scope:"built workspace preview, hosted APIs disabled"};
const browserType=({chromium,webkit,firefox,edge:chromium}[engine]);
const options={...(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1440,height:900}}),...(engine==="edge"?{channel:"msedge"}:{})};
async function storageControl(ctx){
 const tab=await ctx.newPage();const observations=[];
 try{
  await tab.goto(origin+"/qa-storage/");
  await tab.evaluate(async()=>{const c=await caches.open("eg-qa-control");await c.put("/qa-storage/probe",new Response("control"));});
  for(const path of ["/qa-storage/other/","/workspace","/local-lab/","/qa-storage/"]){
   await tab.goto(origin+path);
   const value=await tab.evaluate(async()=>{const c=await caches.open("eg-qa-control");return (await c.match("/qa-storage/probe"))?.text()??null;});
   observations.push({path,value});
  }
  return observations;
 }finally{await tab.close();}
}
try{
 // Audit the original ephemeral profile independently. Do not seed or copy any model caches.
 browser=await browserType.launch(engine==="edge"?{channel:"msedge"}:{});
 const transient=await browser.newContext(options);
 try{evidence.ephemeralStorageControl=await storageControl(transient);}catch(e){evidence.ephemeralStorageControlError=String(e);}
 finally{await transient.close();await browser.close();browser=null;}
 // Use an empty persistent profile, matching normal user browsing rather than private mode.
 profile=await mkdtemp(join(tmpdir(),"eg-workspace-qa-"));
 context=await browserType.launchPersistentContext(profile,options);
 evidence.profileType="fresh persistent browser profile";
 evidence.persistentStorageControl=await storageControl(context);
 assert(evidence.persistentStorageControl.every(x=>x.value==="control"),"Same-origin persistent CacheStorage control failed");
 // Use a different clean profile for the actual model test; control must not pre-initialize the lab.
 await context.close();context=null;await rm(profile,{recursive:true,force:true});
 profile=await mkdtemp(join(tmpdir(),"eg-workspace-model-"));
 context=await browserType.launchPersistentContext(profile,options);
 let allowDownloads=false;
 const networkGuard=route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin)return route.continue();
  if(allowDownloads&&url.protocol==="https:"&&(url.hostname==="huggingface.co"||url.hostname.endsWith(".huggingface.co")||url.hostname.endsWith(".hf.co")||url.hostname.endsWith(".xethub.hf.co")))return route.continue();
  blocked.push({origin:url.origin,method:route.request().method()});return route.abort();
 };
 await context.route("**/*",networkGuard);
 await context.addInitScript(()=>{
  const NativeWorker=window.Worker;
  window.__qaWorkerResults=[];
  window.__qaCancelOnProgress=false;
  window.__qaCancelledWorkerCount=0;
  window.Worker=class extends NativeWorker{
   constructor(url,opts){super(url,opts);if(new URL(url,location.href).pathname==="/local-lab/worker.mjs")this.addEventListener("message",e=>{if(e.data?.type==="result")window.__qaWorkerResults.push(e.data.answer);
    if(e.data?.type==="progress"&&window.__qaCancelOnProgress){window.__qaCancelOnProgress=false;window.__qaCancelledWorkerCount++;document.querySelector("#private-model-cancel").click();}});}
  };
 });
 page=await context.newPage();
 page.on("pageerror",e=>diagnostics.push(String(e)));
 await page.goto(origin+"/workspace");
 const prompt=page.locator("#prompt");
 const run=page.getByRole("button",{name:"Run installed private model",exact:true});
 const result=page.locator("#prompt + button + button + pre");
 await run.waitFor({timeout:30000});
 await prompt.fill("Reply with hello.");await run.click();
 await result.getByText("Install the private model first.",{exact:true}).waitFor({timeout:30000});
 const lab=page;allowDownloads=true;
 await page.getByRole("link",{name:"Install or manage private on-device AI",exact:true}).click();
 await lab.getByText("Ready to download.",{exact:true}).waitFor({timeout:120000});
 await lab.locator("#consent").check();await lab.locator("#install").click();
 await lab.getByText("Download verified. Ready for local execution.",{exact:true}).waitFor({timeout:300000});
 allowDownloads=false;
 await lab.getByRole("link",{name:"Elephant Gateway",exact:true}).click();
 await run.waitFor({timeout:30000});
 // Verify the actual workspace-to-lab-to-workspace navigation, not a synthetic parallel-tab handoff.
 const cacheProbe=await page.evaluate(async()=>{const c=await caches.open("eg-local-model-v1-smollm2");return (await c.keys()).length;});
 evidence.workspaceCachedArtifactCount=cacheProbe;assert.equal(cacheProbe,6,"Installed artifacts not visible in returned workspace");
 await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL===new URL("/workspace-offline-sw.js",location.origin).href,null,{timeout:30000});
 evidence.workspaceOfflineController=await page.evaluate(()=>navigator.serviceWorker.controller.scriptURL);
 for(const [width,height] of (mobile?[[390,844],[844,390],[768,1024],[1024,768]]:[[1440,900],[1280,720]])){
  await page.setViewportSize({width,height});
  const metrics=await page.evaluate(()=>{const p=document.querySelector("#prompt"),b=p.nextElementSibling,c=b.nextElementSibling;return {width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,controls:[p,b,c].map(e=>{const r=e.getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,right:r.right};})};});
  assert(metrics.scrollWidth<=metrics.width+1,"Workspace horizontal overflow "+width+"x"+height);
  for(const c of metrics.controls)assert(c.width>0&&c.height>0&&c.left>=-1&&c.right<=metrics.width+1,"Private control clipped "+width+"x"+height);
  layouts.push({width,height,metrics});
 }
 const start=apiRequests.length,externalStart=blocked.length;
 for(const [width,height] of (mobile?[[390,844],[844,390]]:[[1440,900]])){
  await page.setViewportSize({width,height});
  const previous=await page.evaluate(()=>window.__qaWorkerResults.length);
  await prompt.fill("Name one color.");await run.click();
  await page.waitForFunction(n=>{const b=document.querySelector("#prompt + button");return window.__qaWorkerResults.length>n||(b&&!b.disabled);},previous,{timeout:180000});
 assert(await page.evaluate(n=>window.__qaWorkerResults.length>n,previous),"Private inference returned without worker result: "+await result.innerText());
  const answer=await page.evaluate(()=>window.__qaWorkerResults.at(-1));
  assert(typeof answer==="string"&&answer.trim());
  assert.equal((await result.innerText()).trim(),answer.trim());
  assert(await run.isEnabled());
  workerEvidence.push({width,height,answer});
 }
 assert(!apiRequests.slice(start).some(x=>x.method!=="GET"||/infer|dispatch|workflow\/start/.test(x.path)),"Hosted execution attempted");
 assert(!blocked.slice(externalStart).some(x=>x.method!=="GET"),"External write attempted");
 // Offline acceptance is a separate gate from online workspace inference.
 evidence.offline={warm:null,cold:null,networkMode:"browser context offline plus origin rejects every request"};
 async function verifyOffline(label){
  const previous=await page.evaluate(()=>window.__qaWorkerResults.length);
  await prompt.fill(label==="warm"?"Name one animal.":"Name one fruit.");
  await run.click();
  await page.waitForFunction(n=>{const b=document.querySelector("#prompt + button");return window.__qaWorkerResults.length>n||(b&&!b.disabled);},previous,{timeout:180000});
  assert(await page.evaluate(n=>window.__qaWorkerResults.length>n,previous),"No actual offline worker result: "+await result.innerText());
  const answer=await page.evaluate(()=>window.__qaWorkerResults.at(-1));
  assert(typeof answer==="string"&&answer.trim());
  assert.equal((await result.innerText()).trim(),answer.trim());
  return {passed:true,answer};
 }
 // Playwright routing disables normal browser caching; Firefox can fail offline
 // navigation with interception enabled. Match the accepted lab's native offline path.
 const offlineRequests=[];
 const observeOffline=req=>{const url=new URL(req.url());offlineRequests.push({origin:url.origin,path:url.pathname,method:req.method(),resourceType:req.resourceType()});};
 context.on("request",observeOffline);
 offlineGate=true;
 try{
  await context.unroute("**/*",networkGuard);
  await context.setOffline(true);
  assert.equal(await page.evaluate(()=>navigator.onLine),false,"Browser did not enter offline mode");
  evidence.offline.cacheControl=await page.evaluate(async()=>{const names=await caches.keys();const shell=names.find(n=>n.startsWith("eg-workspace-shell-"));return {controller:navigator.serviceWorker.controller?.scriptURL,workspaceCached:!!(shell&&await (await caches.open(shell)).match(new URL("/workspace",location.origin).href)),workerCached:!!await (await caches.open("eg-local-shell-v1")).match(new URL("/local-lab/worker.mjs",location.origin).href)};});
  assert(evidence.offline.cacheControl.workspaceCached&&evidence.offline.cacheControl.workerCached,"Required offline shell or worker missing");
  try{evidence.offline.warm=await verifyOffline("warm");}
  catch(e){evidence.offline.warm={passed:false,error:String(e),visibleResult:await result.innerText({timeout:2000}).catch(()=>null)};}
  try{
   // A fresh page must navigate to the workspace without a live server or prior document.
   const cold=await context.newPage();
   try{
    await cold.goto(origin+"/workspace",{timeout:30000});
    await cold.getByRole("button",{name:"Run installed private model",exact:true}).waitFor({timeout:15000});
    // The catalog status lives inside a closed dialog. Open it as a user would.
    await cold.waitForFunction(()=>document.querySelector("#catalog-status")?.textContent==="Offline — installed private models remain available.",null,{timeout:15000});
    await cold.locator("#pick-models").click();
    await cold.locator("#model-picker").waitFor({state:"visible",timeout:10000});
    await cold.locator("#catalog-status").getByText("Offline — installed private models remain available.",{exact:true}).waitFor({timeout:10000});
    evidence.offline.catalogNoticeVisible=true;
    await cold.locator("#done-models").click();
    await cold.locator("#model-picker").waitFor({state:"hidden",timeout:10000});
    assert.equal(await cold.evaluate(()=>navigator.serviceWorker.controller?.scriptURL),origin+"/workspace-offline-sw.js");
    const old=page;page=cold;
    // Locators above belong to the original page; use explicit cold-page locators here.
    try{
     const p=cold.locator("#prompt"),b=cold.getByRole("button",{name:"Run installed private model",exact:true}),out=cold.locator("#prompt + button + button + pre");
     await p.fill("Name one fruit.");await b.click();
     await cold.waitForFunction(()=>{const btn=document.querySelector("#prompt + button");return window.__qaWorkerResults.length>0||(btn&&!btn.disabled);},null,{timeout:180000});
     const answer=await cold.evaluate(()=>window.__qaWorkerResults.at(-1));
     assert(typeof answer==="string"&&answer.trim(),"No actual cold offline worker result: "+await out.innerText());
     assert.equal((await out.innerText()).trim(),answer.trim());
     evidence.offline.cold={passed:true,answer};
    }finally{page=old;}
   }finally{await cold.close();}
  }catch(e){evidence.offline.cold={passed:false,error:String(e)};}
 }finally{
  // Restore the external request guard before returning online.
  await context.route("**/*",networkGuard);
  await context.setOffline(false);offlineGate=false;
  context.off("request",observeOffline);
 }
 evidence.offline.observedRequests=offlineRequests;
 evidence.offline.originRequests=serverTraffic;
 assert(!serverTraffic.some(r=>r.method!=="GET"||r.path.startsWith("/api/")),"Offline origin received an API request or write");
 assert(!offlineRequests.some(r=>r.method!=="GET"||r.origin!==origin&&r.origin!=="null"||r.path.startsWith("/api/")),"Unexpected offline external request or write");
 console.log("OFFLINE_ACCEPTANCE "+JSON.stringify(evidence.offline));
 // Exercise cancellation after a real worker has begun, rather than guessing timing.
 const countBefore=await page.evaluate(()=>window.__qaWorkerResults.length);
 await page.evaluate(()=>{window.__qaCancelOnProgress=true;});
 await prompt.fill("List several colors.");await run.click();
 await result.getByText("Private execution cancelled.",{exact:true}).waitFor({timeout:30000});
 assert.equal(await page.evaluate(()=>window.__qaCancelledWorkerCount),1,"No real worker progress before cancellation");
 assert(await run.isEnabled());
 assert(await page.locator("#private-model-cancel").isDisabled());
 assert.equal(await page.evaluate(()=>window.__qaWorkerResults.length),countBefore);
 evidence.lifecycle={cancelledAfterRealWorkerProgress:true};
 async function recovery(){
  const previous=await page.evaluate(()=>window.__qaWorkerResults.length);
  await prompt.fill("Name one color.");await run.click();
  await page.waitForFunction(n=>{const b=document.querySelector("#private-model-run");return window.__qaWorkerResults.length>n||(b&&!b.disabled);},previous,{timeout:180000});
  assert(await page.evaluate(n=>window.__qaWorkerResults.length>n,previous),"Recovery failed: "+await result.innerText());
  const answer=await page.evaluate(()=>window.__qaWorkerResults.at(-1));
  assert(typeof answer==="string"&&answer.trim());
  assert.equal((await result.innerText()).trim(),answer.trim());
  return answer;
 }
 evidence.lifecycle.afterCancellation=await recovery();
 // Corrupt one small artifact in this disposable test profile only; never touch real user storage.
 const changed=await page.evaluate(async()=>{
  const cache=await caches.open("eg-local-model-v1-smollm2");
  const key=(await cache.keys()).find(r=>new URL(r.url).pathname.endsWith("/config.json"));
  if(!key)throw Error("Model config artifact missing");
  const original=await cache.match(key);
  const bytes=await original.arrayBuffer();
  const corrupted=new Uint8Array(bytes.slice(0));corrupted[0]^=1;
  window.__qaOriginalArtifact={url:key.url,bytes,headers:[...original.headers]};
  await cache.put(key,new Response(corrupted,{headers:original.headers}));
  return {path:new URL(key.url).pathname,bytes:corrupted.length};
 });
 evidence.lifecycle.corruptionFixture=changed;
 try{
  const previous=await page.evaluate(()=>window.__qaWorkerResults.length);
  await prompt.fill("Name one animal.");await run.click();
  await result.getByText("Stored model integrity failed. Reinstall it.",{exact:true}).waitFor({timeout:30000});
  assert.equal(await page.evaluate(()=>window.__qaWorkerResults.length),previous);
  assert(await run.isEnabled());assert(await page.locator("#private-model-cancel").isDisabled());
  evidence.lifecycle.corruptionRejected=true;
 }finally{
  await page.evaluate(async()=>{const item=window.__qaOriginalArtifact;if(!item)throw Error("Original artifact missing");const cache=await caches.open("eg-local-model-v1-smollm2");await cache.put(item.url,new Response(item.bytes,{headers:item.headers}));delete window.__qaOriginalArtifact;});
 }
 evidence.lifecycle.afterArtifactRestore=await recovery();
 console.log("LIFECYCLE_ACCEPTANCE "+JSON.stringify(evidence.lifecycle));
 const removal=page;await page.getByRole("link",{name:"Install or manage private on-device AI",exact:true}).click();
 await removal.getByText("Model stored on this device.",{exact:true}).waitFor({timeout:30000});
 await removal.locator("#remove").click();await removal.getByText("Model removed.",{exact:true}).waitFor();
 await removal.getByRole("link",{name:"Elephant Gateway",exact:true}).click();await run.waitFor({timeout:30000});
 await prompt.fill("Name one animal.");await run.click();await result.getByText("Install the private model first.",{exact:true}).waitFor({timeout:30000});
 assert(evidence.offline.warm?.passed&&evidence.offline.cold?.passed,"Offline workspace acceptance failed: "+JSON.stringify(evidence.offline));
 evidence.passed=true;evidence.browserVersion=await page.evaluate(()=>navigator.userAgent);
}catch(e){evidence.passed=false;evidence.error=String(e);evidence.visibleResult=await page?.locator("#prompt + button + button + pre").innerText({timeout:2000}).catch(()=>null);console.error(JSON.stringify({...evidence,diagnostics,workerEvidence}));throw e;}
finally{
 await mkdir("workspace-cross-device-evidence",{recursive:true});
 await writeFile("workspace-cross-device-evidence/"+engine+".json",JSON.stringify({...evidence,layouts,workerEvidence,apiRequests,blocked,diagnostics},null,2));
 await page?.screenshot({path:"workspace-cross-device-evidence/"+engine+".png",timeout:5000}).catch(()=>{});
 await context?.close();await browser?.close();if(profile)await rm(profile,{recursive:true,force:true});server.close();
}
