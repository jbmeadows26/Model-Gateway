// Isolated localhost evaluation. No workspace activation or distribution.
import './model-cache.js';
import {runIsolated} from './watchdog.mjs';
if(location.hostname!=='127.0.0.1')throw Error('Local evaluation only');
const manifest=await (await fetch('./manifest.json')).json();
const modelCache='eg-deepseek-gguf-eval-v1',weightUrl=new URL('./weights.gguf',location.href).href;
const sha256=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
const reg=await navigator.serviceWorker.register('./sw.js');
await navigator.serviceWorker.ready;
if(!navigator.serviceWorker.controller)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('service worker not controlling shell')),15000);navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timer);resolve();},{once:true});if(navigator.serviceWorker.controller){clearTimeout(timer);resolve();}});
window.pilot={
 async install(){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),720000);
  try{
   const persistence=await navigator.storage.persist?.().catch(()=>false)??false;
   const estimate=await navigator.storage.estimate();
   const available=(estimate.quota??0)-(estimate.usage??0),required=manifest.size*1.2;
   window.storageEvidence={persistence,quota:estimate.quota,usage:estimate.usage,available,required};
   if(available<required)throw new DOMException('Insufficient normal browser storage for GGUF candidate','QuotaExceededError');
   await caches.delete(modelCache);
   const res=await fetch(manifest.sourceUrl,{credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});if(!res.ok)throw Error('Upstream artifact HTTP '+res.status);
   const bytes=await res.arrayBuffer();if(bytes.byteLength!==manifest.size||await sha256(bytes)!==manifest.sha256)throw Error('GGUF artifact integrity mismatch');
   await globalThis.egModelCache.put(await caches.open(modelCache),weightUrl,bytes,controller.signal);
   return {size:bytes.byteLength,sha256:manifest.sha256,storage:window.storageEvidence};
  }catch(e){await caches.delete(modelCache);throw e;}finally{clearTimeout(timer);}
 },
 async run(question,{budget=96,quality=false,fault=null}={}){
  const started=performance.now(),cached=await globalThis.egModelCache.match(await caches.open(modelCache),weightUrl);
  if(!cached)throw Error('Verified GGUF cache missing');
  const blob=await cached.blob();if(blob.size!==manifest.size||await sha256(await blob.arrayBuffer())!==manifest.sha256)throw Error('Cached GGUF integrity mismatch');
  if(!crossOriginIsolated||typeof SharedArrayBuffer==='undefined')throw Error('Two-thread WASM qualification requires cross-origin isolation');
  const control=new AbortController(),progress=[];let terminated=0;
  const result=await runIsolated({createWorker(){const w=new Worker(new URL('./runtime-worker.mjs',location.href),{type:'module'});return {addEventListener:w.addEventListener.bind(w),removeEventListener:w.removeEventListener.bind(w),postMessage:w.postMessage.bind(w),terminate(){terminated++;w.terminate();}}},request:{blob,question,budget,quality,fault},deadlineMs:quality?210000:155000,graceMs:1000,signal:control.signal,onProgress(value){progress.push(value);if(fault==='stall-after-token'&&value?.phase==='stall-after-token')control.abort();}});
  const receipt={state:result.state,detail:result.state==='returned'?null:result.detail,cleanupError:result.cleanupError,accepted:result.accepted,terminated,progress,elapsedMs:performance.now()-started};
  window.runtimeEvidence=receipt;
  if(fault)return receipt;
  if(result.state!=='returned'||result.cleanupError||terminated!==1)throw Error('Supervised runtime failed: '+JSON.stringify(receipt));
  return {...result.detail,supervision:receipt};
 },
 async remove(){await caches.delete(modelCache);return !(await caches.keys()).includes(modelCache);}
};
document.body.textContent='DeepSeek GGUF localhost evaluation ready';
