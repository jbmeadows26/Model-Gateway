import {createAdmissionController} from './device-adaptive-admission.mjs';
import {runReservedWorker} from './device-resource-worker.mjs';
import {pinnedArtifactProfile} from './device-resource-profiles.mjs';
import {withDeviceResourceLease} from './device-resource-lease.mjs';
import {runReservedInstall} from './device-resource-install.mjs';
import {EXPECTED_MANIFEST_DIGEST} from './resource-preview-pin.mjs';
const modelCache='eg-local-model-v1-smollm2',shellCache='eg-local-shell-v1';
const base=new URL('/local-lab/',location.origin);
const hash=async(bytes,kind='sha256')=>{
 const data=kind==='git-sha1'?await new Blob([new TextEncoder().encode('blob '+bytes.byteLength+'\0'),bytes]).arrayBuffer():bytes;
 return Array.from(new Uint8Array(await crypto.subtle.digest(kind==='git-sha1'?'SHA-1':'SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
};
const modelURL=(m,f)=>new URL('models/'+m.model+'/'+f.path,base).href;
export async function verifiedManifest(){
 const response=await (await caches.open(shellCache)).match(new URL('manifest.json',base).href);
 if(!response?.ok)throw Error('Install the private model first.');
 const bytes=await response.arrayBuffer();
 if(await hash(bytes)!==EXPECTED_MANIFEST_DIGEST)throw Error('Private manifest integrity failed.');
 const manifest=JSON.parse(new TextDecoder().decode(bytes)),profile=pinnedArtifactProfile('general',manifest);
 if(manifest.files.length!==6||!manifest.files.some(f=>f.path==='onnx/model_quantized.onnx'&&f.hash==='ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39'))throw Error('Unexpected pinned model artifact.');
 return {manifest,profile};
}
async function verify(m,signal){
 const cache=await caches.open(modelCache);
 for(const f of m.files){signal?.throwIfAborted();const response=await cache.match(modelURL(m,f));if(!response)return false;const bytes=await response.arrayBuffer();if(bytes.byteLength!==f.size||await hash(bytes,f.kind)!==f.hash)return false;signal?.throwIfAborted();}
 return true;
}
export async function installPrivateModel({consent,signal,onProgress=()=>{}}={}){
 const {manifest:m,profile}=await verifiedManifest();
 return runReservedInstall({consent,signal,artifactBytes:profile.artifactBytes,temporaryBytes:0,estimate:()=>navigator.storage.estimate(),alreadyVerified:s=>verify(m,s),install:async s=>{
  await caches.delete(modelCache);const cache=await caches.open(modelCache);
  for(const [i,f] of m.files.entries()){
   s.throwIfAborted();onProgress('Downloading '+(i+1)+'/'+m.files.length+': '+f.path);
   const res=await fetch('https://huggingface.co/'+m.model+'/resolve/'+m.revision+'/'+f.path,{credentials:'omit',referrerPolicy:'no-referrer',signal:s});
   if(!res.ok)throw Error('Model download failed: '+f.path);
   const bytes=await res.arrayBuffer();s.throwIfAborted();
   if(bytes.byteLength!==f.size||await hash(bytes,f.kind)!==f.hash)throw Error('Model integrity check failed: '+f.path);
   s.throwIfAborted();await cache.put(modelURL(m,f),new Response(bytes,{headers:{'Content-Type':f.path.endsWith('.json')?'application/json':'application/octet-stream'}}));
  }
  return verify(m,s);
 },rollback:async()=>{await caches.delete(modelCache);return !await caches.has(modelCache);}});
}
export async function removePrivateModel({signal}={}){
 return withDeviceResourceLease({signal,work:async()=>{await caches.delete(modelCache);if(await caches.has(modelCache))throw Error('Model removal unsettled.');return true;},dispose:async()=>!await caches.has(modelCache)});
}
export async function executePrivateModel({task,signal,onProgress=()=>{},onReceipt=()=>{}}={}){
 if(typeof task!=='string'||!task.trim()||new TextEncoder().encode(task).byteLength>2000)throw Error('Enter a task of 1–2000 UTF-8 bytes.');
 const {manifest,profile}=await verifiedManifest();
 const pin={evaluationOnly:true,priorNativeRun:48008875923,modelRevision:manifest.revision,runtime:manifest.runtime,quantization:'q8',backend:'wasm',manifestDigest:EXPECTED_MANIFEST_DIGEST,artifactBytes:profile.artifactBytes};
 const controller=createAdmissionController({backends:['wasm'],memoryBudgetBytes:null,reviewedSequentialEvaluation:pin});
 const request={id:'smollm2-qa',...pin,artifactState:'verified',unknownMemoryEvaluation:true,inputBytes:new TextEncoder().encode(task).byteLength,outputTokens:48};
 let admitted=false,dispatched=false;
 try{
  const result=await runReservedWorker({controller,request,signal,timeoutMs:180000,prepare:async(s,reservation)=>{admitted=true;onReceipt({stage:'reserved',mode:reservation.mode,memoryBytes:reservation.memoryBytes,memoryBasis:reservation.memoryBasis,manifestDigest:EXPECTED_MANIFEST_DIGEST,model:manifest.model,revision:manifest.revision});if(!await verify(manifest,s))throw Error('Install the private model first or repair corrupted artifacts.');},createWorker:()=>{const w=new Worker(new URL('worker.mjs',base),{type:'module'});dispatched=true;onReceipt({stage:'worker-created'});return w;},payload:{prompt:task},validateResult:d=>typeof d.answer==='string'&&!!d.answer.trim(),onProgress:d=>onProgress(d.message),settleStorage:()=>true});
  return {answer:result.answer,manifest};
 }finally{onReceipt({stage:'settled',admitted,dispatched,activeJobs:controller.snapshot().activeJobs});}
}
export async function installedPrivateModel(){return withDeviceResourceLease({work:async()=>{const {manifest}=await verifiedManifest();return verify(manifest);},dispose:()=>true});}
