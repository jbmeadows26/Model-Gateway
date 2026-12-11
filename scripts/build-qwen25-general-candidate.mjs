import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='onnx-community/Qwen2.5-0.5B-Instruct',revision='516c8d04add8a80c5228f32102b57953b8d421a9';
const upstream='Qwen/Qwen2.5-0.5B-Instruct',upstreamRevision='f0ef055f4ec271c837b6d52bc7a4a94de0789a57';
const hash='41834041ab1b29eff9fc592f1a29a1844133aea35832ea9fa91682be13016100';
const source='acceptance-smollm2',out='acceptance-qwen25-general';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const identity=await (await get('https://huggingface.co/api/models/'+model+'/revision/'+revision)).json();
assert.equal(identity.id,model);assert.equal(identity.sha,revision);
const tree=await (await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const files=base.files.map(({path})=>{
  const file=tree.find(f=>f.path===path&&f.type==='file');assert(file,'Missing '+path);
  const kind=file.lfs?'sha256':'git-sha1',digest=file.lfs?.oid??file.oid;
  assert(Number.isSafeInteger(file.size)&&file.size>0&&file.size<700000000);
  assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(digest));
  if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(digest,hash);assert(file.size>500000000&&file.size<530000000);}
  return {path,size:file.size,kind,hash:digest};
});
assert(files.reduce((n,f)=>n+f.size,0)<700000000);
const card=await (await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(card.includes('https://huggingface.co/'+upstream),'Conversion lineage not documented');
const license=await (await get('https://huggingface.co/'+upstream+'/resolve/'+upstreamRevision+'/LICENSE')).text();
assert(/Apache License/i.test(license)&&/Version 2.0/i.test(license),'Upstream license missing');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
  const target=join(out,name);
  let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-qwen25-general').replaceAll('eg-local-shell-v1','eg-local-shell-v1-qwen25-general').replaceAll('SmolLM2 135M Instruct','Qwen2.5 0.5B general evaluation').replaceAll('value="smollm2"','value="qwen25-general"');
  if(name==='worker.mjs'){
    const old='max_new_tokens:48,do_sample:false,return_full_text:false';
    assert.equal(content.split(old).length,2,'Pinned generation contract drift');
    content=content.replace(old,'max_new_tokens:48,do_sample:true,temperature:0.7,top_k:20,top_p:0.8,repetition_penalty:1.1,eos_token_id:[151645,151643],pad_token_id:151643,return_full_text:false');
  }
  writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'UPSTREAM-LICENSE'),license);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'qwen25-general',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 upstream; conversion and runtime review pending'},null,2));
console.log(JSON.stringify({model,revision,hash,bytes:files.reduce((n,f)=>n+f.size,0),productionApproved:false}));
