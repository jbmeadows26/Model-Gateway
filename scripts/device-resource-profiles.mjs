// Trusted adapter boundary: storage sizing only. No inferred RAM or mobile suitability.
// Exact manifest identity is checked against the frozen integrated dual-workspace routes.
// Caller must independently verify the manifest and every artifact digest before execution.
const pins=Object.freeze({
 general:Object.freeze({model:'HuggingFaceTB/SmolLM2-135M-Instruct',revision:'12fd25f77366fa6b3b4b768ec3050bf629380bac',runtime:'3.8.1'}),
 coding:Object.freeze({model:'onnx-community/Qwen2.5-Coder-0.5B-Instruct',revision:'604bb1988ff789d5024d589c63cf9ae81c0c8ab5',runtime:'3.8.1'}),
 vision:Object.freeze({model:'HuggingFaceTB/SmolVLM-256M-Instruct',revision:'c2bf2d847b92fbb2abe5a5b6e8825c99efcfade2',runtime:'3.8.1',license:'Apache-2.0 declared; exact notices and runtime review pending',evaluationOnly:true}),
 transcription:Object.freeze({model:'Xenova/whisper-tiny.en',revision:'2652e278597dfbdcae0e1fb71608abc7b39a991b',runtime:'3.8.1',license:'Apache-2.0 HF upstream and matching conversion artifacts; OpenAI original project MIT; notices pending',evaluationOnly:true}),
 ocr:Object.freeze({model:'onnx-community/Florence-2-base-ft',revision:'e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f',runtime:'3.8.1',license:'MIT upstream and conversion declared; exact notices and runtime review pending',evaluationOnly:true})
});
const positive=n=>Number.isSafeInteger(n)&&n>0;
export function pinnedArtifactProfile(route,manifest){
 if(!Object.hasOwn(pins,route))throw Error('No reviewed resource identity for this route.');
 const pin=pins[route];
 if(!manifest||manifest.model!==pin.model||manifest.revision!==pin.revision||manifest.runtime!==pin.runtime||manifest.license!==(pin.license??'Apache-2.0'))throw Error('Pinned model identity mismatch.');
 if(pin.evaluationOnly&&(manifest.productionApproved!==false||manifest.redistributionApproved!==false||manifest.distributionMode!=='isolated-evaluation'))throw Error('Specialist resource profile is isolated evaluation only.');
 if(!Array.isArray(manifest.files)||!manifest.files.length)throw Error('Artifact manifest missing.');
 const paths=new Set();let artifactBytes=0;
 for(const f of manifest.files){
  if(!f||typeof f.path!=='string'||!f.path||f.path.split('/').some(p=>!p||p==='.'||p==='..')||/[\\?#]/.test(f.path)||paths.has(f.path)||!positive(f.size))throw Error('Invalid or duplicate artifact entry.');
  if(!['sha256','git-sha1'].includes(f.kind)||typeof f.hash!=='string'||!(f.kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(f.hash))throw Error('Invalid artifact digest metadata.');
  paths.add(f.path);artifactBytes+=f.size;
  if(!positive(artifactBytes))throw Error('Artifact byte count overflow.');
 }
 const storageReserveBytes=artifactBytes+Math.ceil(artifactBytes/5);
 if(!positive(storageReserveBytes))throw Error('Artifact reserve overflow.');
 return Object.freeze({...pin,artifactBytes,storageReserveBytes,artifactCount:paths.size,manifestIntegrityVerified:false,memoryBudgetBytes:null,runtimePeakBytes:null,gpuPeakBytes:null,physicalDeviceVerified:false,profileReviewed:false});
}
