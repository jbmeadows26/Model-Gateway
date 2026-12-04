import assert from "node:assert/strict";
const candidates=[
 {id:"onnx-community/Qwen2.5-Coder-0.5B-Instruct",role:"coding"},
 {id:"onnx-community/DeepSeek-R1-Distill-Qwen-1.5B-ONNX",role:"reasoning"}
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
  return {...candidate,revision:model.sha,declaredLicense:model.cardData?.license??null,weights,status:"candidate-only",executionVerified:false};
 }catch(error){return {...candidate,status:"unverified",error:String(error.message),executionVerified:false};}
}));
console.log(JSON.stringify(results,null,2));
if(results.some(r=>r.status==="unverified"||!r.weights?.length))process.exitCode=1;
