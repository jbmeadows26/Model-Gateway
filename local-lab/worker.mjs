import './runtime-integrity.js';
import {verifiedArtifact,modelArtifactFor} from './security-integrity.mjs';
let modelIntegrityFailure=null;
let env,pipeline;
async function configureRuntime(){
({env,pipeline}=await import("./vendor/transformers.min.js"));
env.allowRemoteModels=false;
env.allowLocalModels=true;
env.localModelPath=new URL("./models/",import.meta.url).href;
env.useBrowserCache=false;
// Read verified model assets directly from CacheStorage rather than relying
// on offline service-worker interception of dedicated-worker fetches.
env.useCustomCache=true;
env.customCache={
 async match(request){
  const url=new URL(typeof request==="string"?request:request.url,self.location.href);
  const base=new URL(env.localModelPath);
  if(url.origin!==base.origin||!url.pathname.startsWith(base.pathname))return undefined;
  try{
   const verified=await runtimeReady;if(verified.error)throw verified.error;
   const relative=url.pathname.slice(new URL("./",import.meta.url).pathname.length);
   const expected=modelArtifactFor(verified.manifest,relative);
   if(!expected)return undefined; // unknown optional files are not allowed by service worker
   return await verifiedArtifact(await (await caches.open("eg-local-model-v1-smollm2")).match(url.href),expected);
  }catch(error){
   modelIntegrityFailure="Model artifact integrity failed; remove and reinstall the model.";
   throw Error(modelIntegrityFailure);
  }
 },
 async put(){throw Error("Runtime cannot modify verified model cache.");}
};
 env.backends.onnx.wasm.numThreads=1;
}
// Preload the exact same-origin ONNX module before offline execution.
// WASM bytes are read directly from the installed shell cache.
const runtimeModule=new URL("./vendor/ort-wasm-simd-threaded.jsep.mjs",import.meta.url).href;
const runtimeReady=(async()=>{
 const cache=await caches.open("eg-local-shell-v1");
 const response=await cache.match(new URL("./manifest.json",import.meta.url).href);
 if(!response)throw Error("Runtime integrity manifest missing.");
 const manifest=await response.json();
 await globalThis.egRuntimeIntegrity.check(cache,new URL("./",import.meta.url),manifest);
 await configureRuntime();
 await import(runtimeModule);
 return manifest;
})().then(manifest=>({manifest}),error=>({error}));
let runtimeAssets;
async function prepareRuntime(){
 if(runtimeAssets)return;
 const verified=await runtimeReady;if(verified.error)throw verified.error;
 const cache=await caches.open("eg-local-shell-v1");
 const response=await cache.match(new URL("./vendor/ort-wasm-simd-threaded.jsep.wasm",import.meta.url).href);
 if(!response)throw Error("Cached ONNX WASM missing.");
 env.backends.onnx.wasm.wasmPaths={mjs:runtimeModule};
 env.backends.onnx.wasm.wasmBinary=await globalThis.egRuntimeIntegrity.bytes(response,verified.manifest.runtimeHashes["vendor/ort-wasm-simd-threaded.jsep.wasm"],"vendor/ort-wasm-simd-threaded.jsep.wasm");
 runtimeAssets=true;
}
let running=false;
self.onmessage=async({data})=>{
 if(running)return;running=true;modelIntegrityFailure=null;
 let pipe;
 try{
  if(typeof data?.prompt!=="string"||!data.prompt.trim()||data.prompt.length>2000)throw Error("Unsupported runtime or prompt.");
  self.postMessage({type:"progress",message:"Initializing private CPU/WASM model…"});
  await prepareRuntime();
  if(env.version!=="3.8.1")throw Error("Unsupported runtime.");
  pipe=await pipeline("text-generation","HuggingFaceTB/SmolLM2-135M-Instruct",{device:"wasm",dtype:"q8",local_files_only:true});
  if(modelIntegrityFailure)throw Error(modelIntegrityFailure);
  self.postMessage({type:"progress",message:"Generating locally…"});
  const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});
  const raw=out?.[0]?.generated_text;
  const answer=typeof raw==="string"?raw:Array.isArray(raw)&&raw.at(-1)?.role==="assistant"?raw.at(-1).content:null;
  if(typeof answer!=="string"||!answer.trim())throw Error("No local response.");
  if(modelIntegrityFailure)throw Error(modelIntegrityFailure);
  self.postMessage({type:"result",answer});
 }catch(e){self.postMessage({type:"error",code:modelIntegrityFailure?"model_integrity":null,message:modelIntegrityFailure||String(e.message||e).slice(0,240)});}
 finally{await pipe?.dispose?.();running=false;}
};