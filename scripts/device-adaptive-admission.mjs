// Resource policy only; does not execute inference or certify device fit.
function bytes(n){return Number.isSafeInteger(n)&&n>=0;}
function sum(values){let total=0;for(const n of values){if(!bytes(n)||!bytes(total+n))return null;total+=n;}return total;}
function budget(n){return bytes(n)?n:null;}
export function createAdmissionController({memoryBudgetBytes=null,storage=null,reportedMemoryGiB=null,parallelConsent=false,backends=[],reviewedSequentialEvaluation=null}={}){
 const jobs=new Map();
 const memory=budget(memoryBudgetBytes);
 const invalidBudget=memoryBudgetBytes!==null&&memory===null;
 const validStorage=e=>e&&bytes(e.quota)&&bytes(e.usage)&&e.usage<=e.quota?Object.freeze({quota:e.quota,usage:e.usage}):null;
 storage=validStorage(storage);
 let free=storage?storage.quota-storage.usage:null;
 const parallel=parallelConsent===true&&typeof reportedMemoryGiB==='number'&&Number.isFinite(reportedMemoryGiB)&&reportedMemoryGiB>=8&&memory!==null;
 const allowed=new Set(Array.isArray(backends)?backends:[]);
 function deny(code,reason,disposition='reject'){return {admitted:false,code,reason,disposition};}
 function reserve(request){
  if(invalidBudget)return deny('INVALID_MEMORY_BUDGET','Supply a valid allocatable byte budget or explicitly mark it unknown.');
  if(!request||typeof request.id!=='string'||!request.id.trim()||jobs.has(request.id))return deny('INVALID_JOB','Use a unique job identifier.');
  if(!allowed.has(request.backend)||!['wasm','webgpu'].includes(request.backend))return deny('BACKEND_UNAVAILABLE','Select a verified available execution backend.');
  if(request.artifactState!=='verified'&&request.artifactState!=='needs-install')return deny('ARTIFACT_UNVERIFIED','Verify or reinstall pinned model artifacts before execution.');
  if(typeof request.modelRevision!=='string'||!request.modelRevision.trim()||typeof request.quantization!=='string'||!request.quantization.trim())return deny('MODEL_IDENTITY_UNKNOWN','Provide exact reviewed model revision and quantization.');
  // Exact QA-only prior native sequential route; unknown RAM/peak/token count is
  // explicitly unknown, never a fabricated estimate or a general capability grant.
  if(request.unknownMemoryEvaluation===true){
   const p=reviewedSequentialEvaluation;
   if(memory!==null||!p||p.evaluationOnly!==true||p.priorNativeRun!==48008875923||p.modelRevision!=='12fd25f77366fa6b3b4b768ec3050bf629380bac'||p.runtime!=='3.8.1'||p.quantization!=='q8'||p.backend!=='wasm'||request.artifactState!=='verified'||!/^([a-f0-9]{64})$/.test(p.manifestDigest)||request.manifestDigest!==p.manifestDigest||request.modelRevision!==p.modelRevision||request.runtime!==p.runtime||request.quantization!==p.quantization||request.backend!==p.backend||!bytes(p.artifactBytes)||p.artifactBytes===0||request.artifactBytes!==p.artifactBytes||!bytes(request.inputBytes)||request.inputBytes<1||request.inputBytes>2000||request.outputTokens!==48)return deny('RESOURCE_PROFILE_UNKNOWN','No exact reviewed sequential evaluation route.');
   if(jobs.size)return deny('QUEUE_REQUIRED','Wait for active runtime disposal.','queue');
   const token=Object.freeze({id:request.id});jobs.set(request.id,{token,modelRevision:request.modelRevision,memoryBytes:null,storageBytes:0});
   return {admitted:true,token,memoryBytes:null,storageBytes:0,mode:'sequential',memoryBasis:'unknown-prior-native-evaluation-only'};
  }
  if(!bytes(request.artifactBytes)||request.artifactBytes===0||!bytes(request.contextTokens)||!bytes(request.inputTokens)||!bytes(request.maxContextTokens)||!bytes(request.outputTokens)||request.outputTokens===0||request.contextTokens<request.inputTokens||sum([request.contextTokens,request.outputTokens])===null||request.contextTokens+request.outputTokens>request.maxContextTokens)return deny('INVALID_CONTEXT_OR_ARTIFACT','Reduce context/input/output or supply reviewed artifact sizes and limits.');
  const estimated=sum([request.runtimeBytes,request.gpuBytes,request.contextBytes,request.inputBytes,request.initializationBytes,request.temporaryBytes]);
  if(estimated===null||estimated===0||request.profileReviewed!==true)return deny('RESOURCE_PROFILE_UNKNOWN','Use a reviewed model-specific resource estimate.');
  if(memory!==null&&estimated>memory)return deny('MEMORY_INSUFFICIENT','Select a smaller model or reduce context.');
  if(memory===null&&request.sequentialEligible!==true)return deny('MEMORY_UNKNOWN','No reviewed sequential suitability evidence for this model.');
  const storageRequired=request.artifactState==='needs-install'?sum([request.artifactBytes,Math.ceil(request.artifactBytes/5),request.downloadTemporaryBytes]):0;
  if(storageRequired===null)return deny('STORAGE_PROFILE_UNKNOWN','Provide reviewed temporary download requirements.');
  if(storageRequired>0&&free===null)return deny('STORAGE_UNKNOWN','A usable browser storage estimate is required before downloading.');
  if(storageRequired>0&&storageRequired>free)return deny('STORAGE_INSUFFICIENT','Free model-cache space or choose a smaller model.');
  if(jobs.size>=(parallel?2:1))return deny('QUEUE_REQUIRED','Wait for the active job to dispose its runtime.','queue');
  const usedMemory=sum([...jobs.values()].map(x=>x.memoryBytes));
  const usedStorage=sum([...jobs.values()].map(x=>x.storageBytes));
  const totalMemory=sum([usedMemory,estimated]),totalStorage=sum([usedStorage,storageRequired]);
  if(totalMemory===null||totalStorage===null)return deny('BUDGET_OVERFLOW','Resource reservation exceeds safe accounting limits.');
  if(memory!==null&&totalMemory>memory)return deny('MEMORY_RESERVED','Wait for active runtime disposal.','queue');
  if(storageRequired>0&&totalStorage>free)return deny('STORAGE_RESERVED','Wait for pending model storage reservation.','queue');
  if(storageRequired>0&&[...jobs.values()].some(x=>x.modelRevision===request.modelRevision&&x.storageBytes>0))return deny('INSTALL_IN_PROGRESS','Wait for verification of the existing model download.','queue');
  const token=Object.freeze({id:request.id});
  jobs.set(request.id,{token,modelRevision:request.modelRevision,memoryBytes:estimated,storageBytes:storageRequired});
  return {admitted:true,token,memoryBytes:estimated,storageBytes:storageRequired,mode:parallel?'bounded-parallel':'sequential',memoryBasis:memory===null?'unknown-reviewed-sequential':'caller-supplied-budget'};
 }
 function releaseAfterDisposal(token,{runtimeDisposed=false,storageSettled=false}={}){
  const job=jobs.get(token?.id);
  if(!job||job.token!==token||runtimeDisposed!==true||storageSettled!==true)return false;
  jobs.delete(token.id);
  // Recreate the controller with a fresh storage estimate after writes before admitting another download.
  if(job.storageBytes>0){storage=null;free=null;}
  return true;
 }
 // Refresh only after every outstanding storage writer has settled. Never discard
 // active runtime reservations to refresh an estimate, or accept a caller-mutated snapshot.
 function refreshStorage(estimate){
  if([...jobs.values()].some(job=>job.storageBytes>0))return false;
  storage=validStorage(estimate);free=storage?storage.quota-storage.usage:null;
  return storage!==null;
 }
 // The original estimate may no longer be valid after a write, even if installation failed.
 const originalReserve=reserve;
 function admit(request){if(request?.artifactState==='needs-install'&&storage===null)return deny('STORAGE_UNKNOWN','Refresh storage estimate after any download before admitting another.');return originalReserve(request);}
 return Object.freeze({reserve:admit,releaseAfterDisposal,refreshStorage,snapshot:()=>({activeJobs:jobs.size,maxConcurrent:parallel?2:1,memoryBudgetBytes:memory,storageEstimateFreeBytes:storage===null?null:free})});
}
export async function detectResourceHints(env=globalThis){
 const nav=env.navigator??{};
 let storage=null,persisted=null;
 try{const e=await nav.storage?.estimate?.();if(e&&bytes(e.quota)&&bytes(e.usage)&&e.usage<=e.quota)storage={quota:e.quota,usage:e.usage};}catch{}
 try{const p=await nav.storage?.persisted?.();if(typeof p==='boolean')persisted=p;}catch{}
 return {webgpuApi:typeof nav.gpu?.requestAdapter==='function',wasmApi:typeof env.WebAssembly?.instantiate==='function',opfsApi:typeof nav.storage?.getDirectory==='function',indexedDbApi:!!env.indexedDB,cacheStorageApi:!!env.caches,serviceWorkerApi:!!nav.serviceWorker,reportedMemoryGiB:typeof nav.deviceMemory==='number'&&Number.isFinite(nav.deviceMemory)&&nav.deviceMemory>0?nav.deviceMemory:null,cpuConcurrency:Number.isSafeInteger(nav.hardwareConcurrency)&&nav.hardwareConcurrency>0?nav.hardwareConcurrency:null,storageEstimate:storage,persisted,availableMemoryBytes:null,verifiedBackends:[],physicalDeviceVerified:false};
}
