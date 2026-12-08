import {chromium,webkit,firefox} from "playwright";
import {createServer} from "node:http";
import {readFile,stat,mkdir,writeFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import assert from "node:assert/strict";
const root=resolve(".local-lab-build");
const types={".html":"text/html",".mjs":"text/javascript",".js":"text/javascript",".css":"text/css",".json":"application/json",".wasm":"application/wasm"};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,"http://localhost");
  if(u.pathname==="/control/"){res.setHeader("Content-Type","text/html");res.end('<!doctype html><title>Reload control</title><p>control</p>');return;}
  if(u.pathname==="/control/sw.js"){res.setHeader("Content-Type","text/javascript");res.end("self.addEventListener('install',e=>e.waitUntil(caches.open('reload-control').then(c=>c.add('/control/')).then(()=>self.skipWaiting())));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(caches.match('/control/').then(r=>r||fetch(e.request)));});");return;}if(!u.pathname.startsWith("/local-lab/")){res.writeHead(404).end();return;}
  let p=resolve(root,"."+decodeURIComponent(u.pathname.slice("/local-lab".length)));
  if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,"index.html");
  res.setHeader("Content-Type",types[extname(p)]||"application/octet-stream");
  if(p.endsWith("worker.mjs"))res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,engine=process.env.CROSS_DEVICE_ENGINE;
assert(["chromium","webkit","firefox","edge"].includes(engine),"Explicit supported browser required");
const mobile=engine==="chromium"||engine==="webkit";
const browser=await ({chromium,webkit,firefox,edge:chromium}[engine]).launch(engine==="edge"?{channel:"msedge"}:{});
let page;const diagnostics=[];
async function reloadControls(){
 const results=[];
 for(const mode of ["online","offline-no-worker","offline-cache-worker"]){
  const ctx=await browser.newContext();
  try{
   const tab=await ctx.newPage();
   await tab.goto(origin+"/control/");
   if(mode==="offline-cache-worker"){
    await tab.evaluate(async()=>{await navigator.serviceWorker.register("/control/sw.js");await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("control worker activation timeout")),10000);navigator.serviceWorker.addEventListener("controllerchange",()=>{clearTimeout(timer);resolve();},{once:true});if(navigator.serviceWorker.controller){clearTimeout(timer);resolve();}});});
   }
   if(mode!=="online")await ctx.setOffline(true);
   await tab.reload({timeout:15000});
   results.push({mode,loaded:true,title:await tab.title()});
  }catch(e){results.push({mode,loaded:false,error:String(e)});}
  finally{await ctx.close();}
 }
 await mkdir("cross-device-evidence",{recursive:true});
 await writeFile("cross-device-evidence/"+engine+"-reload-controls.json",JSON.stringify({engine,sha:process.env.QA_HEAD_SHA??null,results},null,2));
 console.log("Reload controls: "+JSON.stringify(results));
}

try{
 await reloadControls();
 // Inject only storage hints. Never substitute model weights or actual inference.
 const quotaCases=[
  {id:"insufficient",value:{quota:1024,usage:1023},status:"Insufficient browser storage."},
  {id:"zero-quota",value:{quota:0,usage:0},status:"Insufficient browser storage."},
  {id:"unknown",value:null,status:"Browser storage availability could not be verified."},
  {id:"missing-usage",value:{quota:1000000000},status:"Browser storage availability could not be verified."},
  {id:"negative-usage",value:{quota:1000000000,usage:-1},status:"Browser storage availability could not be verified."},
  {id:"nonfinite-quota",nonfinite:true,status:"Browser storage availability could not be verified."},
  {id:"usage-exceeds-quota",value:{quota:1000,usage:1001},status:"Browser storage availability could not be verified."},
  {id:"estimate-rejected",reject:true,status:"Browser storage availability could not be verified."},
  {id:"below-reserve",belowReserve:true,status:"Insufficient browser storage."}
 ];
 const quotaResults=[];
 for(const fixture of quotaCases){
  const quotaContext=await browser.newContext();
  try{
   await quotaContext.addInitScript(f=>{Object.defineProperty(navigator.storage,"estimate",{configurable:true,value:async()=>{if(f.reject)throw Error("fixture estimate unavailable");if(f.nonfinite)return {quota:Infinity,usage:0};if(f.belowReserve){const res=await fetch("./manifest.json");const m=await res.json();return {quota:Math.ceil(m.files.reduce((n,x)=>n+x.size,0)*1.2)-1,usage:0};}return f.value;}});},fixture);
   const quotaPage=await quotaContext.newPage(),quotaDownloads=[];
   quotaContext.on("request",r=>{if(r.url().startsWith("https://huggingface.co/"))quotaDownloads.push(r.url());});
   await quotaPage.goto(origin+"/local-lab/");
   await quotaPage.getByText("Ready to download.",{exact:true}).waitFor({timeout:120000});
   // Count actual fetch attempts as well as observed network requests, including service-worker-controlled browsers.
   await quotaPage.evaluate(async()=>{window.__qaModelFetches=0;const original=window.fetch;window.fetch=function(input,...args){const u=new URL(typeof input==="string"||input instanceof URL?String(input):input.url,location.href);if(u.hostname==="huggingface.co")window.__qaModelFetches++;return Reflect.apply(original,window,[input,...args]);};const cache=await caches.open("eg-local-model-v1-smollm2");await cache.put(new URL("qa-preserve-before-admission",location.href).href,new Response("sentinel"));});
   await quotaPage.locator("#consent").check();await quotaPage.locator("#install").click();
   await quotaPage.getByText(fixture.status,{exact:true}).waitFor({timeout:15000});
   assert(await quotaPage.locator("#run").isDisabled());assert(await quotaPage.locator("#install").isEnabled());
   assert.deepEqual(quotaDownloads,[]);assert.equal(await quotaPage.evaluate(()=>window.__qaModelFetches),0);
   assert(await quotaPage.evaluate(async()=>Boolean(await (await caches.open("eg-local-model-v1-smollm2")).match(new URL("qa-preserve-before-admission",location.href).href))),"Admission rejection must not delete existing cache");
   quotaResults.push({id:fixture.id,status:fixture.status,modelFetches:0,preservedCache:true,passed:true});
  }finally{await quotaContext.close();}
 }
 const quotaStatus="nine deterministic storage admission cases rejected before download; cache preserved";
 console.log("Storage admission: "+JSON.stringify({engine,sha:process.env.QA_HEAD_SHA,quotaResults,physicalDevice:false}));
 const context=await browser.newContext(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1440,height:900}});
 page=await context.newPage();const outbound=[];
 page.on("console",m=>diagnostics.push({type:m.type(),message:m.text().slice(0,500)}));
 page.on("pageerror",e=>diagnostics.push({type:"pageerror",message:e.message}));
 context.on("requestfailed",r=>diagnostics.push({type:"requestfailed",url:r.url().split("?")[0],error:r.failure()?.errorText}));let privatePhase=false;
 context.on("request",req=>{if(privatePhase&&!req.url().startsWith(origin)&&!req.url().startsWith("blob:"))outbound.push(req.url());});
 await page.goto(origin+"/local-lab/");
 await page.getByText("Ready to download.",{exact:true}).waitFor({timeout:120000});
 const layouts=[];
 for(const [width,height] of (mobile?[[390,844],[844,390],[320,568],[768,1024],[1024,768]]:[[1440,900],[1280,720]])){
  await page.setViewportSize({width,height});
  const metrics=await page.evaluate(()=>({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,buttons:[...document.querySelectorAll("button,select,textarea")].map(e=>({id:e.id,width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right}))}));
  assert(metrics.scrollWidth<=metrics.width+1,"Horizontal document overflow at "+width+"x"+height);
  for(const b of metrics.buttons){assert(b.height>=44&&b.width>0&&b.left>=-1&&b.right<=metrics.width+1,"Unusable control "+b.id+" at "+width+"x"+height);}
  layouts.push({requested:{width,height},...metrics});
 }
 await page.setViewportSize(mobile?{width:390,height:844}:{width:1440,height:900});
 assert(await page.locator("#install").isDisabled());
 await page.locator("#consent").check();await page.locator("#install").click();
 await page.getByText("Download verified. Ready for local execution.",{exact:true}).waitFor({timeout:300000});
 privatePhase=true;await context.setOffline(true);
 if(mobile)await page.setViewportSize({width:844,height:390});
 // Inject one worker error, exercising recovery without claiming actual memory exhaustion.
 await page.evaluate(()=>{
  const original=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(...args){
   Worker.prototype.postMessage=original;
   this.dispatchEvent(new Event("error"));
  };
 });
 await page.locator("#prompt").fill("Public runtime fault fixture.");await page.locator("#run").click();
 await page.getByText("Local runtime unavailable or device memory exhausted.",{exact:true}).waitFor({timeout:30000});
 assert(await page.locator("#run").isEnabled());
 assert(await page.locator("#cancel").isDisabled());
 const answers=[];
 for(const prompt of ["Reply with the word hello.","Name one color."]){
  await page.locator("#prompt").fill(prompt);await page.locator("#run").click();
  await page.getByText("Local response received; quality not certified.",{exact:true}).waitFor({timeout:180000});
  const answer=(await page.locator("#answer").innerText()).trim();assert(answer);answers.push({prompt,answer});
 }
 assert.deepEqual(outbound,[]);
 await page.reload();
 try{
  await page.getByText("Model stored on this device.",{exact:true}).waitFor({timeout:30000});
 }catch(reloadError){
  const probe=await page.evaluate(async()=>{
   const manifestURL=new URL("manifest.json",location.href).href;
   const capture=async(fn)=>{try{return await fn();}catch(e){return {error:String(e)};}};
   return {
    controller:navigator.serviceWorker.controller?.scriptURL??null,
    online:navigator.onLine,
    registration:await capture(async()=>{const r=await navigator.serviceWorker.getRegistration(location.href);return {scope:r?.scope??null,active:r?.active?.state??null};}),
    manifestInShell:await capture(async()=>{const cache=await caches.open("eg-local-shell-v1");const r=await cache.match(manifestURL);return {present:!!r,status:r?.status??null};}),
    fetchModes:await Promise.all(["default","no-store"].map(cache=>capture(async()=>{const r=await fetch(manifestURL,{cache,signal:AbortSignal.timeout(5000)});return {cache,status:r.status};})))
   };
  }).catch(e=>({probeError:String(e)}));
  diagnostics.push({type:"offline-reload-probe",...probe});
  console.error("Offline reload diagnostics: "+JSON.stringify(probe));
  throw reloadError;
 }
 // A cached model must actually execute after a cold offline navigation.
 const reloadPrompt="Name one animal.";
 await page.locator("#prompt").fill(reloadPrompt);await page.locator("#run").click();
 await page.getByText("Local response received; quality not certified.",{exact:true}).waitFor({timeout:180000});
 const reloadAnswer=(await page.locator("#answer").innerText()).trim();assert(reloadAnswer);
 answers.push({prompt:reloadPrompt,answer:reloadAnswer,afterOfflineReload:true});
 assert.deepEqual(outbound,[]);
 await page.locator("#remove").click();await page.getByText("Model removed.",{exact:true}).waitFor();
 assert(await page.locator("#run").isDisabled());
 await mkdir("cross-device-evidence",{recursive:true});
 await writeFile("cross-device-evidence/"+engine+".json",JSON.stringify({engine,browserVersion:browser.version(),userAgent:await page.evaluate(()=>navigator.userAgent),viewport:mobile?"mobile viewport emulation":"desktop browser",layouts,quotaStatus,quotaResults,runtimeFault:"injected worker error followed by real inference recovery",actualModelOutputs:answers,offline:true,externalRequests:outbound,physicalDevice:false,sha:process.env.QA_HEAD_SHA??null},null,2));
 await page.screenshot({path:"cross-device-evidence/"+engine+".png"});
 console.log("Actual offline browser model output recorded; no physical-device certification.");
 }catch(error){
 await mkdir("cross-device-evidence",{recursive:true});
 const status=await page?.locator("#status").innerText({timeout:3000}).catch(()=>null);
 const evidence={engine,status,diagnostics:diagnostics.slice(-100),error:String(error),sha:process.env.QA_HEAD_SHA??null};
 console.error(JSON.stringify(evidence));
 await writeFile("cross-device-evidence/"+engine+"-failure.json",JSON.stringify(evidence,null,2));
 await page?.screenshot({path:"cross-device-evidence/"+engine+"-failure.png",timeout:5000}).catch(()=>{});
 throw error;
}finally{await browser.close();server.close();}
