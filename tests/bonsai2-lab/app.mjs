import {Bonsai} from './engine.mjs';
const status=document.querySelector('#status');
const manifest=await (await fetch('/manifest.json')).json();
const cacheName='eg-bonsai2-isolated-v1-'+manifest.revision;
const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),v=>v.toString(16).padStart(2,'0')).join('');
async function verified(blob){if(blob.size!==manifest.bytes||await digest(blob)!==manifest.digest)throw Error('Model integrity mismatch');return blob;}
let engine=null;
async function install(){
 const estimate=await navigator.storage.estimate();
 if(!Number.isFinite(estimate.quota)||estimate.quota-estimate.usage<Math.ceil(manifest.bytes*1.2))throw Error('Insufficient browser storage headroom');
 const cache=await caches.open(cacheName);
 try{
 const r=await fetch('/model.gguf',{cache:'no-store'});if(!r.ok)throw Error('Weight download failed');
 const blob=await verified(await r.blob());await cache.put('/model.gguf',new Response(blob));
 status.textContent='Verified installation';
 }catch(e){await caches.delete(cacheName);throw e;}
}
document.querySelector('#install').onclick=()=>{status.textContent='Installing';install().catch(e=>status.textContent='Failed: '+e.message);};
globalThis.lab={
 async load(){
 if(!navigator.gpu)throw Error('WebGPU unavailable');
 const response=await (await caches.open(cacheName)).match('/model.gguf');if(!response)throw Error('No installed model');
 const blob=await verified(await response.blob());
 engine=await Bonsai.load({model:blob,contextLength:512,cache:false,onProgress:p=>status.textContent=p.stage});
 return {engineVersion:engine.info.engineVersion,modelName:engine.info.modelName,arch:engine.info.arch,gpu:engine.info.gpu,contextLength:engine.info.contextLength,vision:engine.info.vision};
 },
 async run(prompt){
 if(!engine)throw Error('Model unavailable');
 if(typeof prompt!=='string'||!prompt.trim()||prompt.length>1000)throw Error('Invalid prompt');
 let answer='',thinking='',done=null,tokens=0;const stream=[];
 for await(const event of engine.chat([{role:'user',content:prompt}],{thinking:true,reasoningEffort:'low',thinkingBudget:96,maxNewTokens:128,sampling:{temperature:0}})){
 if(event.type==='token'){
  if(!['think','answer'].includes(event.phase)||typeof event.text!=='string')throw Error('Unrecognized native token event');
  stream.push({phase:event.phase,text:event.text,token:event.token,forced:event.forced===true});
  if(event.phase==='answer'){answer+=event.text;tokens++;}else thinking+=event.text;
 }
 if(event.type==='done')done={reason:event.reason,stats:event.stats};
 }
 if(!done||!tokens||!answer.trim())throw Error('Missing native completion');
 return {answer,tokens,thinking,stream,done};
 },
 dispose(){engine?.dispose();engine=null;}
};
await navigator.serviceWorker.register('/sw.js');
await navigator.serviceWorker.ready;
status.textContent='Ready';
