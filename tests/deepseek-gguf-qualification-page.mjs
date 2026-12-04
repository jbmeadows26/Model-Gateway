// Isolated localhost evaluation. No workspace activation or distribution.
import './model-cache.js';
import {Wllama} from './runtime/index.js';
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
 async run(question,{budget=96,quality=false}={}){
  const cached=await globalThis.egModelCache.match(await caches.open(modelCache),weightUrl);
  if(!cached)throw Error('Verified GGUF cache missing');
  const blob=await cached.blob();if(blob.size!==manifest.size||await sha256(await blob.arrayBuffer())!==manifest.sha256)throw Error('Cached GGUF integrity mismatch');
  if(!crossOriginIsolated||typeof SharedArrayBuffer==='undefined')throw Error('Two-thread WASM qualification requires cross-origin isolation');
  const llama=new Wllama({'single-thread/wllama.wasm':new URL('./runtime/single-thread/wllama.wasm',location.href).href,'multi-thread/wllama.wasm':new URL('./runtime/multi-thread/wllama.wasm',location.href).href},{suppressNativeLog:true});
  try{
   const started=performance.now();await llama.loadModel([blob],{n_threads:2,n_ctx:1024,seed:42});
   if(!llama.isMultithread())throw Error('Two-thread runtime not active; no silent single-thread fallback');
   const context=llama.getLoadedContextInfo();
   const eosIds=[...new Set([llama.getEOS(),llama.getEOT(),...(context.list_tokens_eog??[])].filter(x=>Number.isSafeInteger(x)&&x>=0))];
   if(!eosIds.length)throw Error('No configured end-of-generation IDs');
   const sample=llama.samplingSample.bind(llama);let lastTokenId=null,sampledTokens=0;
   // Observe the actual sampled token before createCompletion filters EOG.
   llama.samplingSample=async()=>{const token=await sample();lastTokenId=token.token;sampledTokens++;return token;};
   const loaded=performance.now();let first=null,last=null,tokens=0;
   // Native model card template; no system prompt or injected answer.
   const prompt='<｜begin▁of▁sentence｜><｜User｜>'+question+'<｜Assistant｜><think>\n';
   const output=await llama.createCompletion(prompt,{nPredict:budget,sampling:{temp:0.6,top_p:0.95},onNewToken(){const now=performance.now();first??=now;last=now;tokens++;}});
   if(!output.trim()||!tokens)throw Error('No genuine generated tokens');
   const observedEos=Number.isSafeInteger(lastTokenId)&&eosIds.includes(lastTokenId)&&llama.isTokenEOG(lastTokenId);
   if(sampledTokens!==tokens+(observedEos?1:0))throw Error('Inconsistent sampled token accounting');
   const tokenLimitReached=sampledTokens>=budget;
   return {question,output,tokens,generatedTokens:tokens,tokenBudget:budget,quality,loadMs:loaded-started,ttftMs:first-started,decodeTokensPerSecond:tokens>1&&last>first?(tokens-1)*1000/(last-first):null,totalMs:performance.now()-started,threads:2,crossOriginIsolated,tokenLimitReached,termination:{classification:observedEos?'configured-eos-observed':tokenLimitReached?'budget-exhausted':'unknown-early-stop',lastTokenId,generationEos:eosIds,modelEos:[],tokenizerEos:[],observedEos},sampledTokens,qualityCertified:false};
  }finally{await llama.exit();}
 },
 async remove(){await caches.delete(modelCache);return !(await caches.keys()).includes(modelCache);}
};
document.body.textContent='DeepSeek GGUF localhost evaluation ready';
