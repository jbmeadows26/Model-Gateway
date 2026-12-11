import {chromium,webkit} from "playwright";
import {createServer} from "node:http";
import {readFile,stat,mkdir,writeFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import assert from "node:assert/strict";
const root=resolve(".local-lab-build"),workspaceRoot=resolve("vercel-public");
const types={".html":"text/html",".mjs":"text/javascript",".js":"text/javascript",".css":"text/css",".json":"application/json",".wasm":"application/wasm"};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,"http://localhost");
  if(u.pathname==="/control/"){res.setHeader("Content-Type","text/html");res.end('<!doctype html><title>Reload control</title><p>control</p>');return;}
  if(u.pathname==="/control/sw.js"){res.setHeader("Content-Type","text/javascript");res.end("self.addEventListener('install',e=>e.waitUntil(caches.open('reload-control').then(c=>c.add('/control/')).then(()=>self.skipWaiting())));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(caches.match('/control/').then(r=>r||fetch(e.request)));});");return;}const base=u.pathname.startsWith("/local-lab/")?root:workspaceRoot;
  const relative=base===root?u.pathname.slice("/local-lab".length):u.pathname==="/workspace"?"/workspace.html":u.pathname;
  let p=resolve(base,"."+decodeURIComponent(relative));
  if(p!==base&&!p.startsWith(base+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,"index.html");
  res.setHeader("Content-Type",types[extname(p)]||"application/octet-stream");
  if(p.endsWith("worker.mjs"))res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,engine=process.env.LOCAL_QA_ENGINE==="webkit"?"webkit":"chromium";
const browser=await (engine==="webkit"?webkit:chromium).launch();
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
 await mkdir("local-lab-evidence",{recursive:true});
 await writeFile("local-lab-evidence/"+engine+"-reload-controls.json",JSON.stringify({engine,sha:process.env.GITHUB_SHA??null,results},null,2));
 console.log("Reload controls: "+JSON.stringify(results));
}

try{
 await reloadControls();
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 page=await context.newPage();const outbound=[];
 page.on("console",m=>diagnostics.push({type:m.type(),message:m.text().slice(0,500)}));
 page.on("pageerror",e=>diagnostics.push({type:"pageerror",message:e.message}));
 context.on("requestfailed",r=>diagnostics.push({type:"requestfailed",url:r.url().split("?")[0],error:r.failure()?.errorText}));let privatePhase=false;
 context.on("request",req=>{if(privatePhase&&!req.url().startsWith(origin)&&!req.url().startsWith("blob:"))outbound.push(req.url());});
 await page.goto(origin+"/local-lab/");
 await page.getByText("Ready to download.",{exact:true}).waitFor({timeout:120000});
 assert(await page.locator("#install").isDisabled());
 await page.locator("#consent").check();await page.locator("#install").click();
 await page.getByText("Download verified. Ready for local execution.",{exact:true}).waitFor({timeout:300000});
 privatePhase=true;await context.setOffline(true);
 const answers=[];
 for(const prompt of ["Reply with the word hello.","Name one color."]){
  await page.locator("#prompt").fill(prompt);await page.locator("#run").click();
  await page.getByText("Local response received; quality not certified.",{exact:true}).waitFor({timeout:180000});
  const answer=(await page.locator("#answer").innerText()).trim();assert(answer);answers.push({prompt,answer});
 }
 assert.deepEqual(outbound,[]);
 await page.reload();await page.getByText("Model stored on this device.",{exact:true}).waitFor({timeout:30000});
 // A cached model must actually execute after a cold offline navigation.
 const reloadPrompt="Name one animal.";
 await page.locator("#prompt").fill(reloadPrompt);await page.locator("#run").click();
 await page.getByText("Local response received; quality not certified.",{exact:true}).waitFor({timeout:180000});
 const reloadAnswer=(await page.locator("#answer").innerText()).trim();assert(reloadAnswer);
 answers.push({prompt:reloadPrompt,answer:reloadAnswer,afterOfflineReload:true});
 assert.deepEqual(outbound,[]);
 // A corrupt executable must not be served or execute before worker validation.
 const executable=await page.evaluate(async()=>{
  const c=await caches.open("eg-local-shell-v1"),key=new URL("./vendor/transformers.min.js",location.href).href;
  const original=await c.match(key);if(!original)throw Error("Runtime executable missing");
  const poison=new Response('self.postMessage({type:"tampered-module-executed"}); export const env={};export const pipeline=()=>{};', {headers:{"Content-Type":"text/javascript"}});
  await c.put(key,poison);
  try{
   const denied=await fetch(key);
   const messages=await new Promise((resolve,reject)=>{
    const probe=new Worker(new URL("worker.mjs",location.href),{type:"module"}),rows=[];
    const timer=setTimeout(()=>{probe.terminate();reject(Error("Corrupt executable worker probe timed out"));},30000);
    const finish=()=>{clearTimeout(timer);probe.terminate();resolve(rows);};
    probe.onmessage=e=>{rows.push(e.data);if(e.data.type==="error"||e.data.type==="tampered-module-executed"||e.data.type==="result")finish();};
    probe.onerror=()=>{rows.push({type:"worker-error"});finish();};
    probe.postMessage({prompt:"Name one animal."});
   });
   return {status:denied.status,messages};
  }finally{await c.put(key,original);}
 });
 assert.equal(executable.status,422);
 assert(!executable.messages.some(m=>m.type==="tampered-module-executed"||m.type==="result"));
 assert(executable.messages.some(m=>m.type==="error"&&m.message.includes("Runtime integrity failed: vendor/transformers.min.js")||m.type==="worker-error"));
 assert.deepEqual(outbound,[]);
 // Exercise the actual built workspace on the same origin with the installed model.
 // This test allows same-origin static assets, but no third-party network.
 privatePhase=false;await context.setOffline(false);
 const workspace=await context.newPage(),blocked=[],leaks=[];
 const marker="EG_PRIVATE_WORKSPACE_QA";
 await context.route("**/*",route=>{
  const request=route.request();
  if(request.url().includes(marker)||request.postData()?.includes(marker))leaks.push(request.url().split("?")[0]);
  if(request.url().startsWith(origin+"/")&&request.method()==="GET")return route.continue();
  blocked.push({method:request.method(),url:request.url().split("?")[0]});return route.abort();
 });
 await workspace.goto(origin+"/workspace");
 const run=workspace.locator("#private-model-run"),cancel=workspace.locator("#private-model-cancel"),result=workspace.locator("#private-model-result");
 await run.waitFor();
 await workspace.locator("#prompt").fill("Name a color. "+marker);
 await run.click();
 await cancel.click();
 assert.equal(await result.getAttribute("data-state"),"cancelled");
 await run.click();
 await workspace.waitForFunction(()=>["complete","error"].includes(document.querySelector("#private-model-result")?.dataset.state),{},{timeout:180000});
 assert.equal(await result.getAttribute("data-state"),"complete",await result.innerText());
 const workspaceAnswer=(await result.innerText()).trim();assert(workspaceAnswer);
 assert.deepEqual(leaks,[]);
 assert(await cancel.isDisabled());
 // The root-scoped workspace worker must also reject corrupted vendor bytes.
 await workspace.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith("/workspace-offline-sw.js"),{},{timeout:30000});
 const rootCorruption=await workspace.evaluate(async()=>{
  const c=await caches.open("eg-local-shell-v1"),key=new URL("/local-lab/vendor/transformers.min.js",location.origin).href;
  const original=await c.match(key);if(!original)throw Error("Runtime executable missing");
  await c.put(key,new Response('self.postMessage({type:"tampered-module-executed"});export const env={};export const pipeline=()=>{};', {headers:{"Content-Type":"text/javascript"}}));
  try{return {status:(await fetch(key)).status,unknown:(await fetch(new URL("/local-lab/vendor/unapproved.mjs",location.origin))).status};}
  finally{await c.put(key,original);}
 });
 assert.deepEqual(rootCorruption,{status:422,unknown:422});assert.deepEqual(leaks,[]);
 await mkdir("local-lab-evidence",{recursive:true});
 await workspace.screenshot({path:"local-lab-evidence/"+engine+"-workspace.png"});
 await page.locator("#remove").click();await page.getByText("Model removed.",{exact:true}).waitFor();
 assert(await page.locator("#run").isDisabled());
 await run.click();
 await workspace.waitForFunction(()=>document.querySelector("#private-model-result")?.dataset.state==="error",{},{timeout:30000});
 assert.match(await result.innerText(),/Install the private model first/);
 await workspace.close();
 await mkdir("local-lab-evidence",{recursive:true});
 await writeFile("local-lab-evidence/"+engine+".json",JSON.stringify({engine,viewport:"390x844 emulation",actualModelOutputs:answers,corruptedExecutableRejected:true,executableProbe:executable,workspace:{corruptedExecutableRejected:true,rootCorruption,actualModelOutput:workspaceAnswer,cancellation:true,recovery:true,removedModelRejected:true,blockedNetworkRequests:blocked,promptLeaks:leaks,offline:false},offline:true,externalRequests:outbound,realPhone:false,sha:process.env.GITHUB_SHA??null},null,2));
 await page.screenshot({path:"local-lab-evidence/"+engine+".png"});
 console.log("Actual offline browser model output recorded; not physical-device certification.");
 }catch(error){
 await mkdir("local-lab-evidence",{recursive:true});
 const status=await page?.locator("#status").innerText({timeout:3000}).catch(()=>null);
 const evidence={engine,status,diagnostics:diagnostics.slice(-100),error:String(error),sha:process.env.GITHUB_SHA??null};
 console.error(JSON.stringify(evidence));
 await writeFile("local-lab-evidence/"+engine+"-failure.json",JSON.stringify(evidence,null,2));
 await page?.screenshot({path:"local-lab-evidence/"+engine+"-failure.png",timeout:5000}).catch(()=>{});
 throw error;
}finally{await browser.close();server.close();}
