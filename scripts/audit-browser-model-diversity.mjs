import assert from "node:assert/strict";
const candidates=[
 {id:"onnx-community/Qwen2.5-Coder-0.5B-Instruct",role:"coding",upstream:"Qwen/Qwen2.5-Coder-0.5B-Instruct",expectedLicense:"apache-2.0"},
 {id:"onnx-community/DeepSeek-R1-Distill-Qwen-1.5B-ONNX",role:"reasoning",upstream:"deepseek-ai/DeepSeek-R1-Distill-Qwen-1.5B",expectedLicense:"mit"}
];
const results=await Promise.all(candidates.map(async candidate=>{
 try{
  const response=await fetch("https://huggingface.co/api/models/"+candidate.id,{signal:AbortSignal.timeout(30000)});
  assert(response.ok,"Repository unavailable: "+response.status);
  const model=await response.json();
  assert.equal(model.id,candidate.id);assert.match(model.sha,/^[a-f0-9]{40}$/);
  const treeResponse=await fetch("https://huggingface.co/api/models/"+candidate.id+"/tree/"+model.sha+"?recursive=true&expand=false",{signal:AbortSignal.timeout(30000)});
  assert(treeResponse.ok);
  const tree=await treeResponse.json();
  const weights=tree.filter(f=>f.type==="file"&&f.path.endsWith(".onnx")).map(f=>({path:f.path,size:f.size,sha256:f.lfs?.oid??null}));
  const upstreamResponse=await fetch("https://huggingface.co/api/models/"+candidate.upstream,{signal:AbortSignal.timeout(30000)});
  assert(upstreamResponse.ok,"Upstream metadata unavailable");
  const upstream=await upstreamResponse.json();
  assert.equal(upstream.id,candidate.upstream);assert.match(upstream.sha,/^[a-f0-9]{40}$/);
  assert.equal(upstream.cardData?.license,candidate.expectedLicense,"Upstream license mismatch");
  const base="https://huggingface.co/"+candidate.upstream+"/resolve/"+upstream.sha+"/";
  const licenseResponse=await fetch(base+"LICENSE",{signal:AbortSignal.timeout(30000)});
  assert(licenseResponse.ok,"Upstream license text unavailable");
  const licenseText=await licenseResponse.text();
  assert(candidate.expectedLicense==="mit"?/MIT License/i.test(licenseText):/Apache License/i.test(licenseText),"Unexpected license text");
  const cardResponse=await fetch("https://huggingface.co/"+candidate.id+"/resolve/"+model.sha+"/README.md",{signal:AbortSignal.timeout(30000)});
  assert(cardResponse.ok,"Conversion card unavailable");
  assert((await cardResponse.text()).includes("https://huggingface.co/"+candidate.upstream),"Conversion lineage not documented");
  const licenseEvidence={upstreamStatus:"verified",upstreamRevision:upstream.sha,licenseUrl:base+"LICENSE",conversionLineage:"documented",artifactNoticeReview:"pending",activationApproved:false};
  return {...candidate,licenseEvidence,revision:model.sha,declaredLicense:model.cardData?.license??null,weights,status:"candidate-only",executionVerified:false};
 }catch(error){return {...candidate,status:"unverified",error:String(error.message),executionVerified:false};}
}));
console.log(JSON.stringify(results,null,2));
if(results.some(r=>r.status==="unverified"||!r.weights?.length))process.exitCode=1;
