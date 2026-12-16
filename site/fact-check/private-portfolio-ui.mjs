import {portfolio,previewEligible,localPreviewSpec} from "./private-portfolio.mjs";
const root=document.getElementById("private-portfolio");
if(root){
 const installLink=[...document.querySelectorAll('a[href="/local-lab/"]')].find(x=>x.textContent==="Install or manage private on-device AI");
 const preview=!!installLink,coderPreview=preview&&root.dataset.coderPreview==="true";
 const summary=root.querySelector("summary"),list=root.querySelector("[data-portfolio-list]");
 summary.textContent=portfolio.length+" preliminary on-device models";
 for(const m of portfolio){
  const item=document.createElement("li"),name=document.createElement("strong"),detail=document.createElement("p");
  name.textContent=m.name;detail.textContent=m.role+" · "+(previewEligible(m,preview,coderPreview)?"Isolated preview installer available; commercial and physical acceptance pending":"Integration or licensing hold — not runnable");
  detail.className="note";item.append(name,detail);list.append(item);
 }
 if(preview){
  const panel=root.querySelector("[data-inline-install]");
  const status=panel.querySelector("[role=status]"),consent=panel.querySelector("input"),install=panel.querySelector("[data-install]"),remove=panel.querySelector("[data-remove]"),cancel=panel.querySelector("[data-cancel]");
  const names=["config.json","generation_config.json","tokenizer.json","tokenizer_config.json","special_tokens_map.json","onnx/model_quantized.onnx"];
  let spec=localPreviewSpec("general"),scope=new URL(spec.scope,location.origin),model=spec.model,cacheName=spec.cache,shellName=spec.shell;
  let manifest=null,busy=false,controller=null,installed=false;
  root.dataset.activePrivateModel="general";
  const selector=document.createElement("select");selector.id="private-preview-model";
  selector.setAttribute("aria-label","Private model for installation and inference");
  selector.add(new Option("SmolLM2 135M — lightweight","general"));
  if(coderPreview)selector.add(new Option("Qwen2.5 Coder 0.5B — desktop engineering preview; licensing pending","coding"));
  if(coderPreview)panel.prepend(selector);
  selector.onchange=()=>{if(busy)return;spec=localPreviewSpec(selector.value,coderPreview);scope=new URL(spec.scope,location.origin);model=spec.model;cacheName=spec.cache;shellName=spec.shell;root.dataset.activePrivateModel=spec.key;manifest=null;installed=false;consent.checked=false;void open();};
  function controls(){selector.disabled=busy;install.disabled=busy||!manifest||!consent.checked||installed;remove.disabled=busy||!manifest;cancel.disabled=!controller;}
  function validate(m){
   if(m.model!==model.id||m.revision!==model.revision||m.runtime!=="3.8.1"||m.license!==spec.license||!Array.isArray(m.files)||m.files.length!==names.length||new Set(m.files.map(f=>f.path)).size!==names.length||!names.every(n=>m.files.some(f=>f.path===n)))throw Error("Unexpected reviewed model manifest");
   for(const f of m.files){
    if(!Number.isSafeInteger(f.size)||f.size<1||f.size>=spec.limit||!["sha256","git-sha1"].includes(f.kind)||!(f.kind==="sha256"?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(f.hash))throw Error("Invalid artifact metadata");
    if(f.path.endsWith(".onnx")&&(f.kind!=="sha256"||f.hash!==spec.weight))throw Error("Unexpected model weight");
   }
   return m;
  }
  const url=f=>new URL("models/"+model.id+"/"+f.path,scope).href;
  async function matches(bytes,f){
   if(bytes.byteLength!==f.size)return false;
   const data=f.kind==="git-sha1"?await new Blob([new TextEncoder().encode("blob "+bytes.byteLength+"\0"),bytes]).arrayBuffer():bytes;
   return Array.from(new Uint8Array(await crypto.subtle.digest(f.kind==="git-sha1"?"SHA-1":"SHA-256",data)),x=>x.toString(16).padStart(2,"0")).join("")===f.hash;
  }
  async function check(){
   const cache=await caches.open(cacheName);
   const {storedArtifact}=await import(new URL("security-integrity.mjs",scope).href);
   for(const f of manifest.files){try{const response=await storedArtifact(cache,url(f),f.size);if(!response||!await matches(await response.arrayBuffer(),f))return false;}catch{return false;}}
   return true;
  }
  async function open(){
   const picker=document.getElementById("model-picker");
   if(!picker.open)picker.showModal();
   root.open=true;panel.hidden=false;panel.scrollIntoView({block:"nearest"});
   if(busy)return;
   busy=true;controls();status.textContent="Checking pinned manifest…";
   try{
    if(!isSecureContext||!navigator.serviceWorker||!globalThis.WebAssembly||!globalThis.caches||!crypto.subtle)throw Error("Secure local execution is unsupported on this browser");
    const res=navigator.onLine===false?await (await caches.open(shellName)).match(new URL("manifest.json",scope).href):await fetch(new URL("manifest.json",scope),{credentials:"omit",cache:"no-store",redirect:"error"});
    if(!res?.ok)throw Error("Reviewed isolated model manifest unavailable");
    manifest=validate(await res.json());installed=await check();
    status.textContent=(installed?"Verified model already stored. ":"Ready for explicit installation. ")+Math.ceil(manifest.files.reduce((n,f)=>n+f.size,0)/1e6)+" MB model bytes; runtime storage and memory additional.";
   }catch(e){manifest=null;status.textContent=e.message;}finally{busy=false;controls();}
  }
  installLink.addEventListener("click",e=>{e.preventDefault();void open();});
  root.querySelector("[data-open-install]").hidden=false;if(coderPreview)root.querySelector("[data-open-install]").textContent="Manage isolated private models here";root.querySelector("[data-open-install]").onclick=()=>void open();
  consent.onchange=controls;
  function waitActive(reg,signal){
   if(reg.active?.state==="activated")return Promise.resolve();
   return new Promise((resolve,reject)=>{
    const worker=reg.installing||reg.waiting||reg.active;
    if(!worker){reject(Error("Runtime worker unavailable"));return;}
    const finish=err=>{clearTimeout(timer);worker.removeEventListener("statechange",changed);signal.removeEventListener("abort",abort);err?reject(err):resolve();};
    const changed=()=>{if(worker.state==="activated")finish();else if(worker.state==="redundant")finish(Error("Runtime integrity preparation failed"));};
    const abort=()=>finish(new DOMException("Cancelled","AbortError"));
    const timer=setTimeout(()=>finish(Error("Runtime preparation timed out")),60000);
    worker.addEventListener("statechange",changed);signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort();else changed();
   });
  }
  // The workspace connect-src stays unchanged; only this separate worker can
  // fetch the six pinned publisher artifacts. Never send prompt or account data.
  function downloadArtifact(index,signal){
   return new Promise((resolve,reject)=>{
    const w=new Worker(scope.pathname+"download-worker.js");
    const finish=(error,bytes)=>{clearTimeout(timer);signal.removeEventListener("abort",abort);w.terminate();error?reject(error):resolve(bytes);};
    const abort=()=>finish(new DOMException("Cancelled","AbortError"));
    const timer=setTimeout(()=>finish(Error("Model download timed out")),240000);
    w.onmessage=({data})=>{if(data?.index!==index||!(data.bytes instanceof ArrayBuffer))finish(Error("Pinned model download failed"));else finish(null,data.bytes);};
    w.onerror=()=>finish(Error("Isolated download worker failed"));
    signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort();else w.postMessage({index});
   });
  }
  install.onclick=async()=>{
   if(busy||!manifest||!consent.checked||installed)return;
   busy=true;controller=new AbortController();controls();const signal=controller.signal;let changed=false;
   try{
    const bytes=manifest.files.reduce((n,f)=>n+f.size,0),storage=await navigator.storage?.estimate?.();
    if(spec.key==="coding"&&(matchMedia("(pointer: coarse)").matches||(navigator.deviceMemory&&navigator.deviceMemory<4)))throw Error("Coding preview requires a desktop-class browser; physical mobile qualification pending");
    if(storage?.quota&&storage.quota-(storage.usage||0)<bytes*1.2)throw Error("Insufficient browser storage");
    status.textContent="Preparing verified runtime…";
    const reg=await navigator.serviceWorker.register(new URL("sw.js",scope),{scope:scope.pathname});
    await waitActive(reg,signal);signal.throwIfAborted();
    await import("/local-lab/runtime-integrity.js");
    await globalThis.egRuntimeIntegrity.check(await caches.open(shellName),scope,manifest);
    const {storeArtifact}=await import(new URL("security-integrity.mjs",scope).href);
    signal.throwIfAborted();changed=true;await caches.delete(cacheName);const cache=await caches.open(cacheName);
    for(const [i,f] of manifest.files.entries()){
     signal.throwIfAborted();status.textContent="Downloading "+(i+1)+"/"+manifest.files.length+" — "+f.path;
     const data=await downloadArtifact(names.indexOf(f.path),signal);if(!await matches(data,f))throw Error("Artifact integrity failed");
     signal.throwIfAborted();status.textContent="Storing verified artifact "+(i+1)+"/"+manifest.files.length+" — "+f.path;
     try{await storeArtifact(cache,url(f),data,signal,spec.key==="coding");}catch(error){if(error.name==="AbortError")throw error;throw Error("Model storage failed: "+f.path+" ("+error.name+")");}
    }
    installed=await check();if(!installed)throw Error("Installation incomplete");
    status.textContent="Verified model stored. Use the existing private-run control with your current workspace prompt.";
   }catch(e){if(changed)await caches.delete(cacheName).catch(()=>{});installed=false;status.textContent=e.name==="AbortError"?"Installation cancelled":e.message;}
   finally{controller=null;busy=false;controls();}
  };
  cancel.onclick=()=>controller?.abort();
  remove.onclick=async()=>{if(busy)return;busy=true;controls();try{await caches.delete(cacheName);installed=false;status.textContent="Model removed from this browser.";}catch(e){status.textContent=e.message;}finally{busy=false;controls();}};
 }
}
