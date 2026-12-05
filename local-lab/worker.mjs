import './model-cache.js';
import {env,pipeline,TextStreamer} from "./vendor/transformers.min.js";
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
  return globalThis.egModelCache.match(await caches.open("eg-local-model-v1-smollm2"),url.href);
 },
 async put(){throw Error("Runtime cannot modify verified model cache.");}
};
// Preload the exact same-origin ONNX module before offline execution.
// WASM bytes are read directly from the installed shell cache.
const runtimeModule=new URL("./vendor/ort-wasm-simd-threaded.jsep.mjs",import.meta.url).href;
const runtimeReady=import(runtimeModule).then(()=>true,()=>false);
let runtimeAssets;
async function prepareRuntime(){
 if(runtimeAssets)return;
 if(!await runtimeReady)throw Error("ONNX module preload failed.");
 const cache=await caches.open("eg-local-shell-v1");
 const response=await cache.match(new URL("./vendor/ort-wasm-simd-threaded.jsep.wasm",import.meta.url).href);
 if(!response)throw Error("Cached ONNX WASM missing.");
 env.backends.onnx.wasm.wasmPaths={mjs:runtimeModule};
 env.backends.onnx.wasm.wasmBinary=await response.arrayBuffer();
 runtimeAssets=true;
}
env.backends.onnx.wasm.numThreads=1;
let running=false;
self.onmessage=async({data})=>{
 if(running)return;running=true;
 let pipe,phase="validation",reply;
 try{
  if(env.version!=="3.8.1"||typeof data?.prompt!=="string"||!data.prompt.trim()||data.prompt.length>2000)throw Error("Unsupported runtime or prompt.");
  self.postMessage({type:"progress",message:"Initializing private CPU/WASM model…"});
  const started=performance.now();
  phase="runtime-init";await prepareRuntime();
  phase="model-load";pipe=await pipeline("text-generation","HuggingFaceTB/SmolLM2-135M-Instruct",{device:"wasm",dtype:"q8",local_files_only:true});
  self.postMessage({type:"progress",message:"Generating locally…"});
  const generationStarted=performance.now();let first=null,last=null,tokens=0,lastTokenId=null;
  const streamer=new TextStreamer(pipe.tokenizer,{skip_prompt:true,callback_function:()=>{},token_callback_function:ids=>{
   const now=performance.now();if(first===null)first=now;last=now;tokens+=ids.length;if(ids.length)lastTokenId=Number(ids[ids.length-1]);
  }});
  const defaultBudget=48;
  const qualityMode=data.evaluationMode==="reasoning-correctness"&&["127.0.0.1","localhost","[::1]"].includes(self.location.hostname)&&pipe.model?.config?.model_type==="qwen2"&&defaultBudget===96;
  const tokenBudget=qualityMode?256:defaultBudget;
  // Vendor-recommended sampling is an explicitly separate quality experiment. Keep performance fixtures greedy.
  const decoding=qualityMode?{do_sample:true,temperature:0.6,top_p:0.95}:{do_sample:false};
  phase="generation";const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:tokenBudget,...decoding,return_full_text:false,streamer});
  const elapsed=performance.now()-started;
  const toIds=v=>(Array.isArray(v)?v:v==null?[]:[v]).map(Number).filter(Number.isSafeInteger);
  const generationEos=toIds(pipe.model?.generation_config?.eos_token_id),modelEos=toIds(pipe.model?.config?.eos_token_id),tokenizerEos=toIds(pipe.tokenizer?.eos_token_id);
  const effectiveEos=generationEos.length?generationEos:modelEos.length?modelEos:tokenizerEos;
  const observedEos=lastTokenId!==null&&effectiveEos.includes(lastTokenId);
  const termination=observedEos?"configured-eos-observed":tokens>=tokenBudget?"budget-exhausted":"unknown-early-stop";
  const metrics={loadMs:generationStarted-started,ttftMs:first===null?null:first-started,generationTtftMs:first===null?null:first-generationStarted,generatedTokens:tokens,decoding,tokenBudget,tokenLimitReached:tokens>=tokenBudget,completionStatus:tokens>=tokenBudget?"budget-exhausted":"stopped-before-budget",termination:{classification:termination,lastTokenId,generationEos,modelEos,tokenizerEos,observedEos},decodeTokensPerSecond:tokens>1&&last>first?(tokens-1)*1000/(last-first):null,totalMs:elapsed};
  const raw=out?.[0]?.generated_text;
  const answer=typeof raw==="string"?raw:Array.isArray(raw)&&raw.at(-1)?.role==="assistant"?raw.at(-1).content:null;
  if(typeof answer!=="string"||!answer.trim())throw Error("No local response.");
  reply={type:"result",answer,performance:metrics};
 }catch(e){const message=String(e?.message??e).slice(0,240);reply={type:"error",message,failure:{phase,kind:typeof e,name:e?.name??null,message}};}
 finally{try{await pipe?.dispose?.();}catch(e){const message=String(e?.message??e).slice(0,240);if(reply?.type!=="error")reply={type:"error",message,failure:{phase:"dispose",kind:typeof e,name:e?.name??null,message}};}running=false;self.postMessage(reply); }
};