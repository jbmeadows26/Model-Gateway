import {Engine,Backend,SamplerType,loadLiteRtLm} from '@litert-lm/core';
const status=document.querySelector('#status'),manifest=await(await fetch('/manifest.json')).json();
const modelName='eg-gemma4-audio-'+manifest.revision+'.litertlm';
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
  if(Backend.GPU_ARTISAN===undefined)throw Error('GPU_ARTISAN backend unavailable');
  try{
   await loadLiteRtLm(new URL('/wasm/',location.origin).href);
   engine=await Engine.create({model:verifiedModel,backend:Backend.GPU_ARTISAN,benchmarkEnabled:true,audioBackend:Backend.CPU,mainExecutorSettings:{maxNumTokens:1024}});
   if(engine.settings.backend!==Backend.GPU_ARTISAN)throw Error('Unexpected resolved backend: '+engine.settings.backend);
   if(engine.settings.audioBackend!==Backend.CPU)throw Error('Native CPU audio encoder not enabled');
   return {backend:engine.settings.backend,backendName:'GPU_ARTISAN',audioBackend:engine.settings.audioBackend,audioBackendName:'CPU',runtime:manifest.version,storage:'OPFS random-access File'};
  }catch(e){await engine?.delete();engine=null;throw e;}finally{verifiedModel=null;}
 },
 async run(prompt,audio){
  if(!engine||typeof prompt!=='string'||!prompt.trim()||prompt.length>1000)throw Error('Invalid prompt or model unavailable');
  if(!audio||audio.mime!=='audio/wav'||!Array.isArray(audio.bytes)||audio.bytes.length<44||audio.bytes.length>96044||!audio.bytes.every(x=>Number.isInteger(x)&&x>=0&&x<=255))throw Error('Invalid WAV attachment');
  const bytes=Uint8Array.from(audio.bytes),view=new DataView(bytes.buffer),ascii=(i,n)=>String.fromCharCode(...bytes.slice(i,i+n));
  if(ascii(0,4)!=='RIFF'||ascii(8,4)!=='WAVE'||ascii(12,4)!=='fmt '||ascii(36,4)!=='data'||view.getUint32(4,true)!==bytes.length-8||view.getUint32(16,true)!==16||view.getUint16(20,true)!==1||view.getUint16(22,true)!==1||view.getUint32(24,true)!==16000||view.getUint32(28,true)!==32000||view.getUint16(32,true)!==2||view.getUint16(34,true)!==16||view.getUint32(40,true)!==bytes.length-44||(bytes.length-44)%2!==0||bytes.length<8044)throw Error('Invalid bounded PCM16 WAV');
  const chat=await engine.createConversation({preface:{extra_context:{enable_thinking:false}},sessionConfig:{audioModalityEnabled:true,maxOutputTokens:48,samplerParams:{type:SamplerType.TOP_K,k:1,temperature:1,seed:42}}});
  try{const start=performance.now();const r=await chat.sendMessage({role:'user',content:[{type:'text',text:prompt},{type:'audio',data:new Blob([bytes],{type:'audio/wav'})}]});const answer=typeof r.content==='string'?r.content:r.content?.filter(x=>x.type==='text').map(x=>x.text).join('');if(typeof answer!=='string'||!answer.trim())throw Error('Missing native output');return {answer,elapsedMs:performance.now()-start,benchmark:await chat.getBenchmarkInfo(),contentOrder:['text','audio']};}finally{await chat.delete();}
 },
 async dispose(){await engine?.delete();engine=null;verifiedModel=null;}
};
await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;status.textContent='Ready';
