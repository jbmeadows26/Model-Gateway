import './model-cache.js';
const $=id=>document.getElementById(id);
const scope=new URL("./",location.href), cacheName="eg-local-model-v1-smollm2";
let manifest,controller,worker,busy=false,installed=false;
// Start the same-origin module worker while the shell is online; keep it idle until explicit execution.
function prepareWorker(){if(!worker)worker=new Worker(new URL("worker.mjs",scope),{type:"module"});return worker;}
const status=t=>$("status").textContent=t;
const local=f=>new URL("models/"+manifest.model+"/"+f,scope).href;
async function digest(bytes,kind){
 const data=kind==="git-sha1"?new Blob([new TextEncoder().encode("blob "+bytes.byteLength+"\0"),bytes]):null;
 const hash=await crypto.subtle.digest(kind==="git-sha1"?"SHA-1":"SHA-256",data?await data.arrayBuffer():bytes);
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
}
function controls(){
 $("install").disabled=busy||!manifest||installed||!$("consent").checked;
 $("remove").disabled=busy||!manifest;
 $("run").disabled=busy||!installed;
 $("cancel").disabled=!busy;
}
async function check(){
 if(!manifest)return;
 const cache=await caches.open(cacheName);
 installed=(await Promise.all(manifest.files.map(f=>globalThis.egModelCache.match(cache,local(f.path))))).every(Boolean);
 controls();
}
const setupStarted=performance.now(),setupDeadlineMs=100000;
let setupPhase='features';
const setupHistory=[];
function setupEvent(phase,details={}){
 setupPhase=phase;
 setupHistory.push({phase,elapsedMs:performance.now()-setupStarted,...details});
 $("status").dataset.setupEvidence=JSON.stringify({phase:setupPhase,deadlineMs:setupDeadlineMs,history:setupHistory.slice(-32)});
}
async function setupStep(phase,operation,maxMs=setupDeadlineMs){
 setupEvent(phase);
 const remaining=Math.min(maxMs,setupDeadlineMs-(performance.now()-setupStarted));
 if(remaining<=0)throw Error('Setup deadline exceeded: '+phase);
 let timer;
 try{return await Promise.race([operation(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new DOMException('Setup deadline exceeded: '+phase,'TimeoutError')),remaining)})]);}
 finally{clearTimeout(timer);}
}
async function init(){
 $("status").dataset.setupState="running";setupEvent("features");
 if(!isSecureContext||!navigator.serviceWorker||!globalThis.WebAssembly||!globalThis.caches||!crypto.subtle)throw Error("This browser lacks required secure local runtime features.");
 manifest=await setupStep("manifest",async()=>{const res=await fetch(new URL("manifest.json",scope),{cache:"no-store"});if(!res.ok)throw Error("Reviewed lab bundle not available.");return res.json();});
 if(manifest.model!=="HuggingFaceTB/SmolLM2-135M-Instruct"||manifest.revision!=="12fd25f77366fa6b3b4b768ec3050bf629380bac"||manifest.runtime!=="3.8.1"||manifest.files.length!==6)throw Error("Unexpected model manifest.");
 const registration=await setupStep("service-worker-register",()=>navigator.serviceWorker.register(new URL("sw.js",scope),{scope:scope.pathname}));
 const workerStates=()=>({installing:registration.installing?.state??null,waiting:registration.waiting?.state??null,active:registration.active?.state??null,controlled:!!navigator.serviceWorker.controller});
 setupEvent("service-worker-registered",workerStates());
 await setupStep("service-worker-ready",()=>navigator.serviceWorker.ready);
 setupEvent("service-worker-active",workerStates());
 if(!navigator.serviceWorker.controller){
  let onController;
  try{await setupStep("service-worker-controller",()=>new Promise(resolve=>{onController=()=>{if(navigator.serviceWorker.controller)resolve()};navigator.serviceWorker.addEventListener("controllerchange",onController);onController();}),8000);}
  finally{if(onController)navigator.serviceWorker.removeEventListener("controllerchange",onController);}
 }
 setupEvent("service-worker-controlled",workerStates());
 $("details").textContent="Apache-2.0 · "+Math.ceil(manifest.files.reduce((n,f)=>n+f.size,0)/1e6)+" MB model download · CPU/WASM · runtime memory may be larger.";
 setupEvent("runtime-worker-start");prepareWorker();
 await setupStep("model-cache-check",()=>check());
 setupEvent("ready");status(installed?"Model stored on this device.":"Ready to download.");$("status").dataset.setupState="ready";
}
$("consent").onchange=controls;
$("install").onclick=async()=>{
 if(busy||!manifest||!$("consent").checked)return;
 busy=true;controller=new AbortController();controls();
 const started=performance.now(),limit=manifest.candidate==="deepseek-reasoning"?720000:480000;
 const deadline=setTimeout(()=>controller?.abort(new DOMException("Model installation deadline exceeded.","TimeoutError")),limit);
 let phase="storage-preflight",activePath=null;
 const receipts=[];delete $("status").dataset.installEvidence;delete $("status").dataset.installFailure;delete $("status").dataset.storageEvidence;
 try{
  const required=manifest.files.reduce((n,f)=>n+f.size,0);
  const persistence=await navigator.storage?.persist?.().catch(()=>false)??false;
  const storage=await navigator.storage?.estimate?.();
  $("status").dataset.storageEvidence=JSON.stringify({persistence,quota:storage?.quota??null,usage:storage?.usage??null,required});
  if(storage?.quota&&storage.quota-(storage.usage||0)<required*1.2)throw new DOMException("Insufficient browser storage.","QuotaExceededError");
  await caches.delete(cacheName);const cache=await caches.open(cacheName);
  for(const [i,f] of manifest.files.entries()){
   controller.signal.throwIfAborted();phase="download";activePath=f.path;const downloadStarted=performance.now();status("Downloading "+(i+1)+"/"+manifest.files.length+": "+f.path);
   const url="https://huggingface.co/"+manifest.model+"/resolve/"+manifest.revision+"/"+f.path;
   const res=await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",signal:controller.signal});
   if(!res.ok)throw Error("Model download failed: "+f.path);
   const bytes=await res.arrayBuffer(),downloadMs=performance.now()-downloadStarted;
   phase="integrity";const actualHash=await digest(bytes,f.kind);
   if(bytes.byteLength!==f.size||actualHash!==f.hash)throw Error("Model integrity check failed: "+f.path);
   receipts.push({path:f.path,sourceUrl:url,size:bytes.byteLength,kind:f.kind,hash:actualHash,downloadMs,bytesPerSecond:downloadMs>0?bytes.byteLength*1000/downloadMs:null});
   controller.signal.throwIfAborted();
   phase="storage-write";await globalThis.egModelCache.put(cache,local(f.path),bytes,controller.signal);
  }
  phase="storage-check";controller.signal.throwIfAborted();await check();controller.signal.throwIfAborted();if(!installed)throw Error("Installation incomplete.");$("status").dataset.installEvidence=JSON.stringify({model:manifest.model,revision:manifest.revision,files:receipts,elapsedMs:performance.now()-started,deadlineMs:limit});status("Download verified. Ready for local execution.");
 }catch(e){const reason=controller.signal.reason,code=reason?.name==="TimeoutError"?"install_timeout":controller.signal.aborted?"cancelled":e.name==="QuotaExceededError"||/quota|insufficient browser storage/i.test(e.message)?"storage_quota":phase==="download"?"download_failed":phase==="integrity"?"integrity_failed":"storage_failed";$("status").dataset.installFailure=JSON.stringify({code,phase,path:activePath,elapsedMs:performance.now()-started,deadlineMs:limit,completedFiles:receipts,errorName:e.name,message:e.message});await caches.delete(cacheName);installed=false;status(code==="install_timeout"?"Model installation timed out.":code==="cancelled"?"Download cancelled.":e.message);}
 finally{clearTimeout(deadline);controller=null;busy=false;controls();}
};
$("remove").onclick=async()=>{if(busy)return;busy=true;controls();try{await caches.delete(cacheName);installed=false;$("answer").textContent="";status("Model removed.");}catch(e){status(e.message);}finally{busy=false;controls();}};
$("run").onclick=()=>{
 const prompt=$("prompt").value.trim();if(busy||!installed||!prompt)return;
 busy=true;controls();$("answer").textContent="";delete $("answer").dataset.performance;delete $("status").dataset.executionFailure;$("status").dataset.executionState="running";status("Loading local model…");
 let current;
 try{current=prepareWorker();}catch(e){$("status").dataset.executionFailure=JSON.stringify({phase:"worker-start",message:String(e?.message??e)});$("status").dataset.executionState="failed";status("Local runtime unavailable.");busy=false;controls();return;}
 const finish=(failed=false)=>{if(failed||manifest.candidate==="deepseek-reasoning"){current.terminate();if(worker===current)worker=null;}$("status").dataset.executionState=failed?"failed":"succeeded";busy=false;controls();};
 current.onmessage=e=>{if(worker!==current)return;if(e.data.type==="progress"){status(e.data.message);return;}if(e.data.type==="result"){$("answer").textContent=e.data.answer;$("answer").dataset.performance=JSON.stringify(e.data.performance??null);status("Local response received; quality not certified.");}else{$("status").dataset.executionFailure=JSON.stringify(e.data.failure??{phase:"worker",message:e.data.message||"Local execution failed."});status(e.data.message||"Local execution failed.");}finish(e.data.type!=="result");};
 current.onerror=e=>{if(worker!==current)return;$("status").dataset.executionFailure=JSON.stringify({phase:"worker-error",message:e.message||"Local runtime unavailable or device memory exhausted."});status("Local runtime unavailable or device memory exhausted.");finish(true);};
 const evaluationMode=manifest.candidate==="deepseek-reasoning"&&["127.0.0.1","localhost","[::1]"].includes(location.hostname)&&new URL(location.href).searchParams.get("evaluation")==="reasoning-correctness"?"reasoning-correctness":null;
 try{current.postMessage({prompt,evaluationMode});}catch(e){$("status").dataset.executionFailure=JSON.stringify({phase:"worker-message",message:String(e?.message??e)});status("Local execution failed.");finish(true);}
};
$("cancel").onclick=()=>{if(controller){controller.abort();return;}if(worker){worker.terminate();worker=null;busy=false;$("status").dataset.executionState="cancelled";status("Local execution cancelled.");controls();}};
init().catch(e=>{const failure={phase:setupPhase,errorName:e?.name??"Error",message:String(e?.message??e),elapsedMs:performance.now()-setupStarted};$("status").dataset.setupFailure=JSON.stringify(failure);$("status").dataset.setupState="failed";manifest=null;installed=false;if(worker){worker.terminate();worker=null;}status(failure.message);controls();});