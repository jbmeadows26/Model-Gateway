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
 // Revalidate stored artifacts before advertising execution availability.
 installed=(await Promise.all(manifest.files.map(async f=>{
  const response=await cache.match(local(f.path));if(!response)return false;
  const bytes=await response.arrayBuffer();
  return bytes.byteLength===f.size&&await digest(bytes,f.kind)===f.hash;
 }))).every(Boolean);
 controls();
}
async function init(){
 if(!isSecureContext||!navigator.serviceWorker||!globalThis.WebAssembly||!globalThis.caches||!crypto.subtle)throw Error("This browser lacks required secure local runtime features.");
 const manifestURL=new URL("manifest.json",scope);
 // Firefox bypasses the controlled offline response for no-store requests.
 // Only use the installed shell's exact cached manifest when offline and controlled.
 let res;
 if(navigator.onLine===false){
  if(navigator.serviceWorker.controller?.scriptURL!==new URL("sw.js",scope).href)throw Error("Reviewed offline shell not active.");
  res=await (await caches.open("eg-local-shell-v1")).match(manifestURL.href);
 }else{
  res=await fetch(manifestURL,{cache:"no-store"});
 }
 if(!res?.ok)throw Error("Reviewed lab bundle not available.");
 manifest=await res.json();
 if(manifest.model!=="HuggingFaceTB/SmolLM2-135M-Instruct"||manifest.revision!=="12fd25f77366fa6b3b4b768ec3050bf629380bac"||manifest.runtime!=="3.8.1"||manifest.files.length!==6)throw Error("Unexpected model manifest.");
 const registration=await navigator.serviceWorker.register(new URL("sw.js",scope),{scope:scope.pathname});
 await navigator.serviceWorker.ready;
 if(!navigator.serviceWorker.controller){await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Reload to activate the private cache.")),8000);navigator.serviceWorker.addEventListener("controllerchange",()=>{clearTimeout(timer);resolve();},{once:true});if(navigator.serviceWorker.controller){clearTimeout(timer);resolve();}});}
 $("details").textContent="Apache-2.0 · "+Math.ceil(manifest.files.reduce((n,f)=>n+f.size,0)/1e6)+" MB model download · CPU/WASM · runtime memory may be larger.";
 prepareWorker();await check();status(installed?"Model stored on this device.":"Ready to download.");
}
$("consent").onchange=controls;
$("install").onclick=async()=>{
 if(busy||!manifest||!$("consent").checked)return;
 busy=true;controller=new AbortController();controls();
 let writeStarted=false;
 try{
  const files=manifest.files;
  if(!Array.isArray(files)||!files.length||files.some(f=>!Number.isSafeInteger(f.size)||f.size<=0))throw Error("Invalid model storage requirements.");
  const required=files.reduce((n,f)=>n+f.size,0),reserve=Math.ceil(required*1.2);
  if(!Number.isSafeInteger(required)||!Number.isSafeInteger(reserve))throw Error("Invalid model storage requirements.");
  let storage;
  try{storage=await navigator.storage?.estimate?.();}catch{throw Error("Browser storage availability could not be verified.");}
  controller.signal.throwIfAborted();
  if(!storage||!Number.isFinite(storage.quota)||!Number.isFinite(storage.usage)||storage.quota<0||storage.usage<0||storage.usage>storage.quota)throw Error("Browser storage availability could not be verified.");
  if(storage.quota-storage.usage<reserve)throw Error("Insufficient browser storage.");
  // Estimates are advisory, not reservations. Cache writes may still fail; clean only our own attempted install.
  writeStarted=true;
  await caches.delete(cacheName);const cache=await caches.open(cacheName);
  for(const [i,f] of manifest.files.entries()){
   controller.signal.throwIfAborted();status("Downloading "+(i+1)+"/"+manifest.files.length+": "+f.path);
   const url="https://huggingface.co/"+manifest.model+"/resolve/"+manifest.revision+"/"+f.path;
   const res=await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",signal:controller.signal});
   if(!res.ok)throw Error("Model download failed: "+f.path);
   const bytes=await res.arrayBuffer();
   if(bytes.byteLength!==f.size||await digest(bytes,f.kind)!==f.hash)throw Error("Model integrity check failed: "+f.path);
   controller.signal.throwIfAborted();
   await cache.put(local(f.path),new Response(bytes,{headers:{"Content-Type":f.path.endsWith(".json")?"application/json":"application/octet-stream"}}));
  }
  await check();status(installed?"Download verified. Ready for local execution.":"Installation incomplete.");
 }catch(e){if(writeStarted)await caches.delete(cacheName);installed=false;status(e.name==="AbortError"?"Download cancelled.":e.name==="QuotaExceededError"?"Insufficient browser storage.":e.message);}
 finally{controller=null;busy=false;controls();}
};
$("remove").onclick=async()=>{if(busy)return;busy=true;controls();try{worker?.terminate();worker=null;await caches.delete(cacheName);installed=false;$("answer").textContent="";status("Model removed.");}catch(e){status(e.message);}finally{busy=false;controls();}};
$("run").onclick=async()=>{
 const prompt=$("prompt").value.trim();if(busy||!installed||!prompt)return;
 busy=true;controls();$("answer").textContent="";status("Checking local model integrity…");
 let current;
 try{await check();if(!installed)throw Error("Stored model missing or corrupted. Reinstall before running.");current=prepareWorker();}catch(e){busy=false;status(e.message);controls();return;}
 status("Loading local model…");
 const finish=(failed=false)=>{if(failed){current.terminate();if(worker===current)worker=null;}busy=false;controls();};
 current.onmessage=e=>{if(worker!==current)return;if(e.data.type==="progress"){status(e.data.message);return;}if(e.data.type==="result"){$("answer").textContent=e.data.answer;status("Local response received; quality not certified.");}else status(e.data.message||"Local execution failed.");finish(e.data.type!=="result");};
 current.onerror=()=>{if(worker!==current)return;status("Local runtime unavailable or device memory exhausted.");finish(true);};
 current.postMessage({prompt});
};
$("cancel").onclick=()=>{if(controller){controller.abort();return;}if(worker){worker.terminate();worker=null;busy=false;status("Local execution cancelled.");controls();}};
init().catch(e=>{manifest=null;status(e.message);controls();});