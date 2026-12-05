// Public metadata audit only: never downloads weights, executes a model,
 // sends a prompt, uses a credential or silently approves a license.
import {pathToFileURL} from "node:url";
export const CANDIDATES=Object.freeze([
 Object.freeze({upstream:"HuggingFaceTB/SmolLM2-135M-Instruct",artifact:"onnx-community/SmolLM2-135M-Instruct",runtime:"transformers.js",license:"apache-2.0"}),
 Object.freeze({upstream:"Qwen/Qwen2.5-Coder-0.5B-Instruct",artifact:"onnx-community/Qwen2.5-Coder-0.5B-Instruct",runtime:"transformers.js",license:"apache-2.0"}),
 Object.freeze({upstream:"Qwen/Qwen3-0.6B",artifact:"onnx-community/Qwen3-0.6B-ONNX",runtime:"transformers.js",license:"apache-2.0"}),
 Object.freeze({upstream:"Qwen/Qwen3-1.7B",artifact:"onnx-community/Qwen3-1.7B-ONNX",runtime:"transformers.js",license:"apache-2.0"})
]);
const sha=s=>typeof s==="string"&&/^[a-f0-9]{40}$/.test(s);
const size=n=>Number.isSafeInteger(n)&&n>0?n:null;
const id=s=>typeof s==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(s);
const safePath=s=>typeof s==="string"&&s.length<=180&&/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(s)&&!s.split("/").some(p=>p==="."||p==="..");
async function boundedJSON(response){
 if(!response.ok||!response.body)throw Error("metadata-unavailable");
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>2_000_000)throw Error("metadata-limit");chunks.push(Buffer.from(value));}return JSON.parse(Buffer.concat(chunks).toString("utf8"));}
 finally{await reader.cancel().catch(()=>{});}
}
async function fetchMetadata(repo,fetcher){
 if(!id(repo))throw Error("invalid-repository");
 const url="https://huggingface.co/api/models/"+repo+"?blobs=true";
 const raw=await boundedJSON(await fetcher(url,{method:"GET",headers:{Accept:"application/json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)}));
 if(raw?.id!==repo||!sha(raw.sha)||raw.private!==false||raw.gated!==false||raw.disabled===true)throw Error("unverified-public-repository");
 const card=raw.cardData||{},tags=Array.isArray(raw.tags)?raw.tags:[];
 const license=card.license==="apache-2.0"&&tags.includes("license:apache-2.0")&&!tags.some(t=>typeof t==="string"&&t.startsWith("license:")&&t!=="license:apache-2.0")?"apache-2.0":null;
 const baseModels=Array.isArray(card.base_model)?card.base_model:typeof card.base_model==="string"?[card.base_model]:[];
 const files=Array.isArray(raw.siblings)?raw.siblings:[];
 if(files.length>3000)throw Error("metadata-limit");
 const relevant=files.filter(f=>safePath(f?.rfilename)&&(/\.onnx(?:_data(?:_\d+)?)?$/.test(f.rfilename)||["LICENSE","LICENSE.txt","LICENSE.md","NOTICE","README.md","config.json","tokenizer.json","tokenizer_config.json","generation_config.json"].includes(f.rfilename)));
 const artifacts=relevant.filter(f=>/\.onnx(?:_data(?:_\d+)?)?$/.test(f.rfilename)).map(f=>({path:f.rfilename,bytes:size(f.size??f.lfs?.size),sha256:typeof f.lfs?.sha256==="string"&&/^[a-f0-9]{64}$/.test(f.lfs.sha256)?f.lfs.sha256:null}));
 return {repo,revision:raw.sha,license,source:"https://huggingface.co/"+repo+"/tree/"+raw.sha,baseModels:baseModels.filter(id),baseTag:tags.includes("base_model:"+repo),artifacts,licenseFile:relevant.some(f=>["LICENSE","LICENSE.txt","LICENSE.md"].includes(f.rfilename)),requiredMetadataFiles:["config.json","tokenizer.json","tokenizer_config.json"].every(p=>relevant.some(f=>f.rfilename===p))};
}
export async function auditLocalCandidates({fetcher=fetch}={}){
 const rows=await Promise.all(CANDIDATES.map(async c=>{
  const base={upstream:c.upstream,artifact:c.artifact,runtime:c.runtime,expectedLicense:c.license,downloadAuthorized:false,executionAuthorized:false,deviceVerified:false,licenseReviewed:false,liveInferenceVerified:false};
  try{
   const [upstream,artifact]=await Promise.all([fetchMetadata(c.upstream,fetcher),fetchMetadata(c.artifact,fetcher)]);
   const declaredBaseMatches=artifact.baseModels.includes(c.upstream);
   const licenseMetadataMatches=upstream.license===c.license&&artifact.license===c.license;
   const quantized=artifact.artifacts.filter(f=>/q4|quantized|int4/i.test(f.path));
   return {...base,status:licenseMetadataMatches&&declaredBaseMatches&&upstream.licenseFile&&artifact.requiredMetadataFiles&&quantized.length?"candidate-metadata-observed":"manual-review-required",declaredBaseMatches,licenseMetadataMatches,upstreamRevision:upstream.revision,artifactRevision:artifact.revision,upstreamSource:upstream.source,artifactSource:artifact.source,upstreamLicenseFileListed:upstream.licenseFile,artifactLicenseFileListed:artifact.licenseFile,quantizedFiles:quantized,allArtifactFilesSized:quantized.length>0&&quantized.every(f=>f.bytes!==null),requirements:["Review exact-revision license and notices","Verify conversion provenance and exact file digests","Calculate full selected artifact download size including external data and tokenizer/runtime","Benchmark device memory, WebGPU or WASM support and real inference","Obtain explicit user download consent; no hosted fallback"]};
  }catch{return {...base,status:"metadata-unavailable"};}
 }));
 return {schema:"gateway.local-model-candidates.v1",checkedAt:new Date().toISOString(),scope:"Public model metadata only; no weights downloaded or runtime installed.",candidates:rows,verifiedExecutableOptions:0};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const report=await auditLocalCandidates();
 console.log(JSON.stringify(report,null,2));
 if(report.candidates.some(c=>c.status==="metadata-unavailable"))process.exitCode=1;
}
