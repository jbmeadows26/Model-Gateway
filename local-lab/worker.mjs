import {env,pipeline} from "./vendor/transformers.min.js";
env.allowRemoteModels=false;
env.allowLocalModels=true;
env.localModelPath=new URL("./models/",import.meta.url).href;
env.useBrowserCache=false;
env.useCustomCache=false;
env.backends.onnx.wasm.wasmPaths=new URL("./vendor/",import.meta.url).href;
env.backends.onnx.wasm.numThreads=1;
let running=false;
self.onmessage=async({data})=>{
 if(running)return;running=true;
 let pipe;
 try{
  if(env.version!=="3.8.1"||typeof data?.prompt!=="string"||!data.prompt.trim()||data.prompt.length>2000)throw Error("Unsupported runtime or prompt.");
  self.postMessage({type:"progress",message:"Initializing private CPU/WASM model…"});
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