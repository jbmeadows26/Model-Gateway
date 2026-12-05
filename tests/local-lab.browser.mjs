import {chromium,webkit} from "playwright";
import {createServer} from "node:http";
import {readFile,stat,mkdir,writeFile,mkdtemp,rm} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import assert from "node:assert/strict";
import {waitForExecution,waitForSetup,checkTermination,evaluatePerformance,checkpoint} from "./local-harness-contract.mjs";
import {tmpdir,cpus,totalmem,platform,arch} from "node:os";
const root=resolve(".local-lab-build");
const candidate=process.env.GATEWAY_LOCAL_CANDIDATE||"smollm2",reasoning=candidate==="deepseek-reasoning";
const installTimeout=reasoning?780000:510000,inferenceTimeout=reasoning?600000:180000;
// Predeclared minimum CI desktop evaluation bar; not a mobile or product quality certification.
const thresholds=Object.freeze({loadMsMax:60000,ttftMsMax:75000,decodeTokensPerSecondMin:2,totalMsMax:150000,minGeneratedTokens:2});
const types={".html":"text/html",".mjs":"text/javascript",".js":"text/javascript",".css":"text/css",".json":"application/json",".wasm":"application/wasm"};
const shellRequests=[];
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,"http://localhost");
  if(u.pathname==="/control/"){res.setHeader("Content-Type","text/html");res.end('<!doctype html><title>Reload control</title><p>control</p>');return;}
  if(u.pathname==="/control/sw.js"){res.setHeader("Content-Type","text/javascript");res.end("self.addEventListener('install',e=>e.waitUntil(caches.open('reload-control').then(c=>c.add('/control/')).then(()=>self.skipWaiting())));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(caches.match('/control/').then(r=>r||fetch(e.request)));});");return;}if(!u.pathname.startsWith("/local-lab/")){res.writeHead(404).end();return;}
  const started=Date.now(),entry={path:u.pathname,startedAt:started,status:null,elapsedMs:null,finished:false};shellRequests.push(entry);if(shellRequests.length>150)shellRequests.shift();
  res.once("finish",()=>{entry.status=res.statusCode;entry.elapsedMs=Date.now()-started;entry.finished=true;});
  res.once("close",()=>{if(!entry.finished){entry.status=res.statusCode;entry.elapsedMs=Date.now()-started;entry.closedEarly=true;}});
  let p=resolve(root,"."+decodeURIComponent(u.pathname.slice("/local-lab".length)));
  if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,"index.html");
  res.setHeader("Content-Type",types[extname(p)]||"application/octet-stream");
  if(p.endsWith("worker.mjs"))res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,engine=process.env.LOCAL_QA_ENGINE==="webkit"?"webkit":"chromium";
const browser=await (engine==="webkit"?webkit:chromium).launch();
let page,persistent,profile,storageEvidence,installFailure,activeFixture=null,phase="setup";
const checkoutSha=process.env.GATEWAY_CHECKOUT_SHA??null;const diagnostics=[];
const reference={cpu:cpus()[0]?.model,logicalCpus:cpus().length,memoryBytes:totalmem(),os:platform(),arch:arch(),browserVersion:browser.version(),profile:reasoning?"persistent":"ephemeral",physicalDevice:false};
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
 await writeFile("local-lab-evidence/"+engine+"-reload-controls.json",JSON.stringify({engine,sha:checkoutSha,workflowSha:process.env.GITHUB_SHA??null,results},null,2));
 console.log("Reload controls: "+JSON.stringify(results));
}

try{
 await reloadControls();
 const opts={viewport:{width:390,height:844},isMobile:true,hasTouch:true};
 if(reasoning){profile=await mkdtemp(resolve(tmpdir(),"eg-deepseek-profile-"));persistent=await (engine==="webkit"?webkit:chromium).launchPersistentContext(profile,opts);}
 const context=persistent??await browser.newContext(opts);
 page=await context.newPage();const outbound=[];
 page.on("console",m=>diagnostics.push({type:m.type(),message:m.text().slice(0,500)}));
 page.on("pageerror",e=>diagnostics.push({type:"pageerror",message:e.message}));
 context.on("requestfailed",r=>diagnostics.push({type:"requestfailed",url:r.url().split("?")[0],error:r.failure()?.errorText}));let privatePhase=false;
 context.on("request",req=>{if(privatePhase&&!req.url().startsWith(origin)&&!req.url().startsWith("blob:"))outbound.push(req.url());});
 async function waitForLabSetup(expectedStatus,timeoutMs){
  const outcome=await waitForSetup({expectedStatus,timeoutMs,read:async timeout=>page.locator("#status").evaluate(el=>({state:el.dataset.setupState??null,status:el.textContent,failure:el.dataset.setupFailure?JSON.parse(el.dataset.setupFailure):null}),null,{timeout})});
  assert.equal(outcome.state,"ready","Local setup terminal state: "+outcome.state+" "+JSON.stringify(outcome.failure??null));
 }
 await page.goto(origin+"/local-lab/");
 await waitForLabSetup("Ready to download.",120000);
 await checkpoint("local-lab-evidence/"+engine+"-setup.json",{candidate,engine,checkoutSha,setupEvidence:JSON.parse(await page.locator("#status").getAttribute("data-setup-evidence")??"null"),shellRequests});
 assert(await page.locator("#install").isDisabled());
 phase="installation";await page.locator("#consent").check();await page.locator("#install").click();
 await page.waitForFunction(()=>{const s=document.querySelector("#status").textContent;return s==="Download verified. Ready for local execution."||(document.querySelector("#cancel").disabled&&!s.startsWith("Downloading "));},{},{timeout:installTimeout});
 storageEvidence=JSON.parse(await page.locator("#status").getAttribute("data-storage-evidence")??"null");
 installFailure=JSON.parse(await page.locator("#status").getAttribute("data-install-failure")??"null");
 assert.equal(await page.locator("#status").innerText(),"Download verified. Ready for local execution.");
 const installEvidence=JSON.parse(await page.locator("#status").getAttribute("data-install-evidence"));
 if(reasoning){
  assert.equal(installEvidence.model,"onnx-community/DeepSeek-R1-Distill-Qwen-1.5B-ONNX");
  assert.equal(installEvidence.revision,"90c5edf28c2538b20f85a3c83e6413810b7579ee");
  assert.equal(installEvidence.files.length,6);
  const weight=installEvidence.files.find(f=>f.path==="onnx/model_quantized.onnx");
  assert.equal(weight.hash,"15dd5ad2182a32e1bdffa4e2855d535ca5fd0d60b6ece5e673d104d10f8038af");
  assert.equal(weight.size,1845367473);
  for(const f of installEvidence.files)assert.equal(f.sourceUrl,"https://huggingface.co/"+installEvidence.model+"/resolve/"+installEvidence.revision+"/"+f.path);
 }
 await checkpoint("local-lab-evidence/"+engine+"-installation.json",{candidate,engine,checkoutSha,storageEvidence,installEvidence});
 const chunkEvidence=await page.evaluate(async()=>{
  const manifest=await (await fetch("./manifest.json")).json(),weight=manifest.files.find(f=>f.path.endsWith(".onnx"));
  const cacheName=(await caches.keys()).find(x=>x.startsWith("eg-local-model-v1-"));
  const cache=await caches.open(cacheName),url=new URL("models/"+manifest.model+"/"+weight.path,location.href).href;
  const index=await cache.match(url);
  const count=Number(index?.headers.get("X-EG-Chunk-Count"));
  const keys=(await cache.keys()).filter(k=>k.url.startsWith(url+"?__eg_chunk="));
  return {weightBytes:weight.size,count,storedChunks:keys.length};
 });
 assert.equal(chunkEvidence.count,Math.ceil(chunkEvidence.weightBytes/(16*1024*1024)));
 assert.equal(chunkEvidence.storedChunks,chunkEvidence.count);
 phase="offline-inference";privatePhase=true;await context.setOffline(true);
 const answers=[];
 async function waitForResult(){const result=await waitForExecution({timeoutMs:inferenceTimeout,read:async timeout=>page.locator("#status").evaluate(el=>({state:el.dataset.executionState??null,status:el.textContent,failure:el.dataset.executionFailure?JSON.parse(el.dataset.executionFailure):null}),null,{timeout})});assert.equal(result.state,"succeeded","Local runtime terminal state: "+result.state+" "+JSON.stringify(result.failure??null));}
 async function metrics(){const m=JSON.parse(await page.locator("#answer").getAttribute("data-performance")??"null");if(reasoning){assert(m&&Number.isFinite(m.ttftMs)&&m.ttftMs>0&&m.generatedTokens>0&&Number.isFinite(m.totalMs));if(m.generatedTokens>1)assert(Number.isFinite(m.decodeTokensPerSecond)&&m.decodeTokensPerSecond>0);}return m;}
 for(const prompt of reasoning?["A box has 3 red balls and 2 blue balls. How many balls are in the box? Give the final number."]:["Reply with the word hello.","Name one color."]){
  await page.locator("#prompt").fill(prompt);await page.locator("#run").click();
  await waitForResult();
  const answer=(await page.locator("#answer").innerText()).trim();assert(answer);answers.push({prompt,answer,performance:await metrics()});
 }
 assert.deepEqual(outbound,[]);
 phase="offline-reload";await page.reload();await waitForLabSetup("Model stored on this device.",30000);
 // A cached model must actually execute after a cold offline navigation.
 const reloadPrompt=reasoning?"If each of 2 bags contains 4 apples, how many apples are there altogether? Give the final number.":"Name one animal.";
 await page.locator("#prompt").fill(reloadPrompt);await page.locator("#run").click();
 await waitForResult();
 const reloadAnswer=(await page.locator("#answer").innerText()).trim();assert(reloadAnswer);
 answers.push({prompt:reloadPrompt,answer:reloadAnswer,performance:await metrics(),afterOfflineReload:true});
 assert.deepEqual(outbound,[]);
 const performanceGate=reasoning?{...evaluatePerformance(answers.map(a=>a.performance),thresholds),referenceScope:"Linux x64 hosted CI desktop-class baseline; no physical-device claim"}:null;
 await checkpoint("local-lab-evidence/"+engine+"-performance.json",{candidate,engine,checkoutSha,reference,actualModelOutputs:answers,performanceGate,offline:true,externalRequests:outbound});
 if(performanceGate)console.log("DeepSeek performance checkpoint: "+JSON.stringify({reference,performanceGate}));
 const qualityResults=[];
 if(reasoning){
  phase="reasoning-correctness";
  // Same installed weights, same offline context; a separate query flag selects
  // the longer localhost-only evaluation budget. Do not modify the performance fixtures.
  await page.evaluate(()=>history.replaceState(null,"",location.pathname+"?evaluation=reasoning-correctness"));
  const fixtures=[
   {id:"original-add",question:"A box has 3 red balls and 2 blue balls. How many balls are in the box?",expected:5},
   {id:"original-multiply",question:"If each of 2 bags contains 4 apples, how many apples are there altogether?",expected:8},
   {id:"subtract",question:"There are 12 books on a shelf. Four are removed. How many remain?",expected:8},
   {id:"divide",question:"Share 18 pencils equally among 3 children. How many pencils does each child get?",expected:6},
   {id:"two-step",question:"A shop has 4 boxes with 6 pens in each. It sells 5 pens. How many pens remain?",expected:19},
   {id:"negative",question:"The temperature is 2 degrees and falls by 7 degrees. What is the new temperature in degrees?",expected:-5}
  ];
  for(const item of fixtures){
   const fixture={...item,prompt:item.question+"\nOutput format requirement: after any private reasoning, the visible answer must end with a separate plain-text line FINAL: <integer>. Replace <integer> with your calculated answer. Do not use Markdown, LaTeX, boxed numbers, or any text after that final line."};
   activeFixture=fixture.id;console.log("DeepSeek fixture started: "+fixture.id);
   await page.locator("#prompt").fill(fixture.prompt);await page.locator("#run").click();
   await waitForResult();
   const answer=(await page.locator("#answer").innerText()).trim(),m=await metrics();
   const final=answer.match(/(?:^|\n)FINAL:\s*(-?\d+)\s*$/i);
   const completed=m.tokenBudget===256&&m.decoding?.do_sample===true&&m.decoding?.temperature===0.6&&m.decoding?.top_p===0.95&&m.tokenLimitReached===false&&!(/<think>(?![\s\S]*<\/think>)/i.test(answer));
   const formatPassed=!!final,parsedFinal=final?Number(final[1]):null,mathStatus=!formatPassed?"unscored-format-failure":parsedFinal===fixture.expected?"correct":"incorrect";
   const {evidenceComplete:terminationEvidenceComplete,accepted:terminationAccepted}=checkTermination(m);
   const outcome={id:fixture.id,prompt:fixture.prompt,expected:fixture.expected,answer,performance:m,completed,formatPassed,mathStatus,parsedFinal,terminationEvidenceComplete,terminationAccepted,passed:completed&&formatPassed&&mathStatus==="correct"&&terminationAccepted};
   qualityResults.push(outcome);
   // Only fixed public synthetic prompts are logged; no real user content.
   console.log("DeepSeek synthetic fixture evidence: "+JSON.stringify(outcome));
   await mkdir("local-lab-evidence",{recursive:true});
   await checkpoint("local-lab-evidence/"+engine+"-quality-progress.json",{candidate,engine,checkoutSha,qualityResults});
  }
  assert.deepEqual(outbound,[]);
 }
 activeFixture=null;phase="removal";await page.locator("#remove").click();await page.getByText("Model removed.",{exact:true}).waitFor();
 assert(await page.locator("#run").isDisabled());
 assert.equal(await page.evaluate(async()=>(await caches.keys()).filter(x=>x.startsWith("eg-local-model-v1-")).length),0);
 await mkdir("local-lab-evidence",{recursive:true});
 await writeFile("local-lab-evidence/"+engine+".json",JSON.stringify({engine,viewport:"390x844 emulation",candidate,reference,storageEvidence,installEvidence,technicalExecutionPassed:true,performanceGate,actualModelOutputs:answers,reasoningFixtureEvidence:reasoning?{performanceFixtures:answers.map(a=>({tokenBudget:a.performance.tokenBudget,tokenLimitReached:a.performance.tokenLimitReached,completionStatus:a.performance.completionStatus})),qualityResults,qualityGatePassed:qualityResults.length===6&&qualityResults.every(r=>r.passed),generalQualityCertified:false}:null,chunkEvidence,offline:true,externalRequests:outbound,realPhone:false,sha:checkoutSha,workflowSha:process.env.GITHUB_SHA??null},null,2));
 await page.screenshot({path:"local-lab-evidence/"+engine+".png"});
 console.log("Actual offline browser model output recorded; not physical-device certification.");
 if(performanceGate){console.log("DeepSeek performance gate: "+JSON.stringify({reference,performanceGate}));phase="performance-acceptance";assert.equal(performanceGate.passed,true,"Technical inference passed; desktop evaluation performance threshold failed");phase="reasoning-correctness";console.log("DeepSeek correctness gate: "+JSON.stringify(qualityResults.map(({id,expected,completed,formatPassed,mathStatus,parsedFinal,terminationEvidenceComplete,terminationAccepted,passed,performance})=>({id,expected,completed,formatPassed,mathStatus,parsedFinal,terminationEvidenceComplete,terminationAccepted,passed,tokenBudget:performance.tokenBudget,tokenLimitReached:performance.tokenLimitReached,termination:performance.termination}))));assert(qualityResults.length===6&&qualityResults.every(r=>r.passed),"Technical inference passed; completed reasoning fixture correctness failed");}
 }catch(error){
 await mkdir("local-lab-evidence",{recursive:true});
 const status=await page?.locator("#status").innerText({timeout:3000}).catch(()=>null);
 const failure=await page?.locator("#status").getAttribute("data-install-failure",{timeout:3000}).catch(()=>null);
 const executionFailure=await page?.locator("#status").getAttribute("data-execution-failure",{timeout:3000}).catch(()=>null);
 const setupFailure=await page?.locator("#status").getAttribute("data-setup-failure",{timeout:3000}).catch(()=>null);
 const setupEvidence=await page?.locator("#status").getAttribute("data-setup-evidence",{timeout:3000}).catch(()=>null);
 const evidence={engine,candidate,reference,phase,activeFixture,setupFailure:setupFailure?JSON.parse(setupFailure):null,setupEvidence:setupEvidence?JSON.parse(setupEvidence):null,shellRequests,executionFailure:executionFailure?JSON.parse(executionFailure):null,installFailure:installFailure??(failure?JSON.parse(failure):null),storageEvidence,status,diagnostics:diagnostics.slice(-100),error:String(error),sha:checkoutSha,workflowSha:process.env.GITHUB_SHA??null};
 console.error(JSON.stringify(evidence));
 await writeFile("local-lab-evidence/"+engine+"-failure.json",JSON.stringify(evidence,null,2));
 await page?.screenshot({path:"local-lab-evidence/"+engine+"-failure.png",timeout:5000}).catch(()=>{});
 throw error;
}finally{await persistent?.close();await browser.close();if(profile)await rm(profile,{recursive:true,force:true});server.close();}
