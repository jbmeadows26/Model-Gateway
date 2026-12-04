import {env,pipeline} from "./vendor/transformers.min.js";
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
  return (await caches.open("eg-local-model-v1-smollm2")).match(url.href);
 },
 async put(){throw Error("Runtime cannot modify verified model cache.");}
};
// Materialize the cached runtime assets as worker-local blob URLs.
// This avoids WebKit's failed offline dynamic module and WASM requests.
let runtimeAssets;
async function prepareRuntime(){
 if(runtimeAssets)return;
 const cache=await caches.open("eg-local-shell-v1");
 const base=new URL("./vendor/",import.meta.url);
 const paths=["ort-wasm-simd-threaded.jsep.mjs","ort-wasm-simd-threaded.jsep.wasm"];
 const responses=await Promise.all(paths.map(p=>cache.match(new URL(p,base).href)));
 if(responses.some(r=>!r))throw Error("Cached ONNX runtime assets missing.");
 const urls=await Promise.all(responses.map(async(r,i)=>URL.createObjectURL(new Blob([await r.arrayBuffer()],{type:i===0?"text/javascript":"application/wasm"}))));
 runtimeAssets={mjs:urls[0],wasm:urls[1]};
 env.backends.onnx.wasm.wasmPaths=runtimeAssets;
}
env.backends.onnx.wasm.numThreads=1;
let running=false;
self.onmessage=async({data})=>{
 if(running)return;running=true;
 let pipe;
 try{
  if(env.version!=="3.8.1"||typeof data?.prompt!=="string"||!data.prompt.trim()||data.prompt.length>2000)throw Error("Unsupported runtime or prompt.");
  self.postMessage({type:"progress",message:"Initializing private CPU/WASM model…"});
  await prepareRuntime();
  pipe=await pipeline("text-generation","HuggingFaceTB/SmolLM2-135M-Instruct",{device:"wasm",dtype:"q8",local_files_only:true});
  self.postMessage({type:"progress",message:"Generating locally…"});
  const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});
  const raw=out?.[0]?.generated_text;
  const answer=typeof raw==="string"?raw:Array.isArray(raw)&&raw.at(-1)?.role==="assistant"?raw.at(-1).content:null;
  if(typeof answer!=="string"||!answer.trim())throw Error("No local response.");
  self.postMessage({type:"result",answer});
 }catch(e){self.postMessage({type:"error",message:String(e.message||e).slice(0,240)});}
 finally{await pipe?.dispose?.();running=false;}
};