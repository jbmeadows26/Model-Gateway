// Operator-only offline local language-model runner. Never fetches model weights.
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat,realpath,readFile} from "node:fs/promises";
import {resolve,isAbsolute,join,sep} from "node:path";
import {pathToFileURL} from "node:url";
export const MODEL="HuggingFaceTB/SmolLM2-135M-Instruct";
export const REVISION="12fd25f77366fa6b3b4b768ec3050bf629380bac";
export const RUNTIME="3.8.1";
export const UPSTREAM_WEIGHT_SHA256="ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39";
export const FILES=Object.freeze(["config.json","generation_config.json","tokenizer.json","tokenizer_config.json","special_tokens_map.json","onnx/model_quantized.onnx"]);
const digest=async path=>{const h=createHash("sha256");for await(const bytes of createReadStream(path))h.update(bytes);return h.digest("hex");};
export async function inspectArtifacts(root,manifest){
 if(!isAbsolute(root)||manifest?.model!==MODEL||manifest.revision!==REVISION||manifest.license!=="Apache-2.0"||typeof manifest.reviewRef!=="string"||!manifest.reviewRef.trim()||!manifest.files||Object.keys(manifest.files).sort().join("|")!==[...FILES].sort().join("|"))throw Error("Reviewed exact artifact manifest required");
 const base=await realpath(root),dir=join(base,MODEL);
 if(await realpath(dir)!==dir)throw Error("Model directory must not be a symlink");
 let bytes=0;
 for(const name of FILES){
  const expected=manifest.files[name],file=join(dir,name);
  if(typeof expected!=="string"||!/^[a-f0-9]{64}$/.test(expected))throw Error("Invalid artifact digest");
  const stat=await lstat(file);
  if(!stat.isFile()||await realpath(file)!==file||stat.size<1||stat.size>(name.endsWith(".onnx")?200000000:8000000))throw Error("Invalid artifact file");
  bytes+=stat.size;
  if(await digest(file)!==expected)throw Error("Artifact digest mismatch: "+name);
 }
 return {base,bytes};
}
export async function runOffline({root,manifest,prompt,consent,maxNewTokens=64,loadRuntime=()=>import("@huggingface/transformers")}){
 if(consent!==true||typeof prompt!=="string"||!prompt.trim()||Buffer.byteLength(prompt)>2000||!Number.isInteger(maxNewTokens)||maxNewTokens<1||maxNewTokens>128)throw Error("Explicit local consent and bounded prompt required");
 const {base,bytes}=await inspectArtifacts(root,manifest);
 const {env,pipeline}=await loadRuntime();
 if(!env||env.version!==RUNTIME||typeof pipeline!=="function")throw Error("Install the reviewed exact Transformers.js version");
 env.allowRemoteModels=false;env.allowLocalModels=true;env.localModelPath=base+sep;env.useFSCache=false;env.useBrowserCache=false;
 const start=performance.now(),before=process.memoryUsage().rss;
 const pipe=await pipeline("text-generation",MODEL,{dtype:"q8",device:"cpu",local_files_only:true});
 try{
  const response=await pipe([{role:"user",content:prompt}],{max_new_tokens:maxNewTokens,do_sample:false,return_full_text:false});
  const raw=response?.[0]?.generated_text;
  const answer=typeof raw==="string"?raw:Array.isArray(raw)&&raw.at(-1)?.role==="assistant"?raw.at(-1).content:null;
  if(typeof answer!=="string"||!answer.trim()||Buffer.byteLength(answer)>32000)throw Error("No bounded local response");
  return {model:MODEL,revision:REVISION,runtime:RUNTIME,status:"answered",answer,artifactBytes:bytes,elapsedMs:Math.round(performance.now()-start),rssBefore:before,rssAfter:process.memoryUsage().rss,hostedDispatch:false,qualityVerified:false};
 }finally{await pipe.dispose();}
}
async function main(){
 const [root,manifestPath]=process.argv.slice(2);
 if(process.argv.length!==4||!root||!manifestPath)throw Error("Usage: node scripts/local-open-weight.mjs ABSOLUTE_MODEL_ROOT REVIEWED_MANIFEST.json (fixed public fixture only)");
 // The CLI intentionally uses only a fixed public fixture until independent offline QA.
 const manifest=JSON.parse(await readFile(manifestPath,"utf8"));
 if(manifest?.files?.["onnx/model_quantized.onnx"]!==UPSTREAM_WEIGHT_SHA256)throw Error("Weight digest differs from pinned upstream artifact");
 const r=await runOffline({root,manifest,prompt:"Reply with the word hello.",consent:true});
 console.log(JSON.stringify({...r,fixture:true},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
