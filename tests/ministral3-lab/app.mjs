import {Engine,Backend,SamplerType,loadLiteRtLm} from '@litert-lm/core';
const status=document.querySelector('#status'),manifest=await(await fetch('/manifest.json')).json();
const modelName='eg-ministral3-3b-'+manifest.revision+'.litertlm';
const digest=async buffer=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),v=>v.toString(16).padStart(2,'0')).join('');
async function verify(buffer,c){if(buffer.byteLength!==c.bytes||await digest(buffer)!==c.sha256)throw Error('Model chunk integrity mismatch: '+c.path);return buffer;}
async function modelDirectory(){return navigator.storage.getDirectory();}
async function verifyFile(file){
 if(file.size!==manifest.bytes)throw Error('Model file size mismatch');
 let verifiedBytes=0,index=0;
 for(const c of manifest.chunks){await verify(await file.slice(verifiedBytes,verifiedBytes+c.bytes).arrayBuffer(),c);verifiedBytes+=c.bytes;index++;}
 if(verifiedBytes!==manifest.bytes||index!==manifest.chunks.length)throw Error('Incomplete model verification');
 return {verifiedBytes,chunkCount:index};
}
async function install(){
 const estimate=await navigator.storage.estimate();if(!Number.isFinite(estimate.quota)||estimate.quota-estimate.usage<Math.ceil((manifest.bytes+manifest.runtimeBytes)*1.2))throw Error('Insufficient desktop storage headroom');
 const dir=await modelDirectory();await dir.removeEntry(modelName).catch(e=>{if(e.name!=='NotFoundError')throw e;});
 let writer;
 try{
  const handle=await dir.getFileHandle(modelName,{create:true});writer=await handle.createWritable({keepExistingData:false});
  let offset=0;
  for(const c of manifest.chunks){const r=await fetch(c.path,{cache:'no-store'});if(!r.ok)throw Error('Chunk download failed');const bytes=await verify(await r.arrayBuffer(),c);await writer.write({type:'write',position:offset,data:bytes});offset+=bytes.byteLength;}
  if(offset!==manifest.bytes)throw Error('Incomplete model write');
  await writer.close();writer=null;
  await verifyFile(await handle.getFile());
  status.textContent='Verified installation';
 }catch(e){if(writer)await writer.abort().catch(()=>{});await dir.removeEntry(modelName).catch(()=>{});throw e;}
}
document.querySelector('#install').onclick=()=>{status.textContent='Installing';install().catch(e=>status.textContent='Failed: '+e.message);};
let engine=null,verifiedModel=null;
globalThis.lab={
 async verifyInstalled(){
  if(engine)throw Error('Engine already initialized');
  verifiedModel=null;
  const file=await(await(await modelDirectory()).getFileHandle(modelName)).getFile();
  const verification=await verifyFile(file);
  verifiedModel=file;
  return {...verification,storage:'OPFS',size:file.size};
 },
 async load(){
  if(!navigator.gpu)throw Error('WebGPU unavailable');
  if(!verifiedModel)throw Error('No fully verified local model');
  if(Backend.GPU===undefined)throw Error('GPU backend unavailable');
  try{
   await loadLiteRtLm(new URL('/wasm/',location.origin).href);
   engine=await Engine.create({model:verifiedModel,backend:Backend.GPU,benchmarkEnabled:true,mainExecutorSettings:{maxNumTokens:1024}});
   if(engine.settings.backend!==Backend.GPU)throw Error('Unexpected resolved backend: '+engine.settings.backend);
   if(engine.settings.mainExecutorSettings.maxNumTokens!==1024)throw Error('Unexpected resolved context capacity: '+engine.settings.mainExecutorSettings.maxNumTokens);
   return {backend:engine.settings.backend,backendName:'GPU',contextCapacity:engine.settings.mainExecutorSettings.maxNumTokens,runtime:manifest.version,storage:'OPFS random-access File'};
  }catch(e){await engine?.delete();engine=null;throw e;}finally{verifiedModel=null;}
 },
 async run(prompt){
  if(!engine||typeof prompt!=='string'||!prompt.trim()||prompt.length>1000)throw Error('Invalid prompt or model unavailable');
  const chat=await engine.createConversation({sessionConfig:{maxOutputTokens:48,samplerParams:{type:SamplerType.TOP_K,k:1,temperature:1,seed:42}}});
  try{const start=performance.now();const r=await chat.sendMessage(prompt);const answer=typeof r.content==='string'?r.content:r.content?.filter(x=>x.type==='text').map(x=>x.text).join('');if(typeof answer!=='string'||!answer.trim())throw Error('Missing native output');return {answer,elapsedMs:performance.now()-start,benchmark:await chat.getBenchmarkInfo()};}finally{await chat.delete();}
 },
 async dispose(){await engine?.delete();engine=null;verifiedModel=null;}
};
await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;status.textContent='Ready';
