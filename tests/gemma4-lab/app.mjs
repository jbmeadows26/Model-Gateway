import {Engine,Backend,SamplerType,loadLiteRtLm} from '@litert-lm/core';
const status=document.querySelector('#status'),manifest=await(await fetch('/manifest.json')).json();
const cacheName='eg-gemma4-e2b-v1-'+manifest.revision;
const digest=async buffer=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),v=>v.toString(16).padStart(2,'0')).join('');
async function verify(buffer,c){if(buffer.byteLength!==c.bytes||await digest(buffer)!==c.sha256)throw Error('Model chunk integrity mismatch: '+c.path);return buffer;}
async function install(){
 const estimate=await navigator.storage.estimate();if(!Number.isFinite(estimate.quota)||estimate.quota-estimate.usage<Math.ceil((manifest.bytes+manifest.runtimeBytes)*1.2))throw Error('Insufficient desktop storage headroom');
 await caches.delete(cacheName);const cache=await caches.open(cacheName);
 try{for(const c of manifest.chunks){const r=await fetch(c.path,{cache:'no-store'});if(!r.ok)throw Error('Chunk download failed');const bytes=await verify(await r.arrayBuffer(),c);await cache.put(c.path,new Response(bytes));}await cache.put('/complete',new Response(manifest.digest));status.textContent='Verified installation';}catch(e){await caches.delete(cacheName);throw e;}
}
document.querySelector('#install').onclick=()=>{status.textContent='Installing';install().catch(e=>status.textContent='Failed: '+e.message);};
let engine=null;
globalThis.lab={
 async load(){
  if(!navigator.gpu)throw Error('WebGPU unavailable');
  const cache=await caches.open(cacheName);if(await(await cache.match('/complete'))?.text()!==manifest.digest)throw Error('Incomplete verified model');
  let index=0,verifiedBytes=0;
  const stream=new ReadableStream({async pull(controller){try{if(index===manifest.chunks.length){if(verifiedBytes!==manifest.bytes)throw Error('Model size mismatch');controller.close();return;}const c=manifest.chunks[index++],r=await cache.match(c.path);if(!r)throw Error('Missing model chunk');const buffer=await verify(await r.arrayBuffer(),c);verifiedBytes+=buffer.byteLength;controller.enqueue(new Uint8Array(buffer));}catch(e){controller.error(e);}}});
  await loadLiteRtLm(new URL('/wasm/',location.origin).href);
  engine=await Engine.create({model:stream,backend:Backend.GPU,mainExecutorSettings:{maxNumTokens:512}});
  if(verifiedBytes!==manifest.bytes)throw Error('Incomplete model stream consumption');
  return {verifiedBytes,backend:engine.settings.backend,chunkCount:index,runtime:manifest.version};
 },
 async run(prompt){
  if(!engine||typeof prompt!=='string'||!prompt.trim()||prompt.length>1000)throw Error('Invalid prompt or model unavailable');
  const chat=await engine.createConversation({preface:{extra_context:{enable_thinking:false}},sessionConfig:{maxOutputTokens:48,samplerParams:{type:SamplerType.TOP_K,k:1,temperature:1,seed:42}}});
  try{const start=performance.now();const r=await chat.sendMessage(prompt);const answer=r.content.filter(x=>x.type==='text').map(x=>x.text).join('');if(!answer.trim())throw Error('Missing native output');return {answer,elapsedMs:performance.now()-start,benchmark:await chat.getBenchmarkInfo()};}finally{await chat.delete();}
 },
 async dispose(){await engine?.delete();engine=null;}
};
await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;status.textContent='Ready';
