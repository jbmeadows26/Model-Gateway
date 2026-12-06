import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='onnx-community/Qwen3-0.6B-ONNX',revision='558750086ed49d78cb701ed6fa85af33fd16453f';
const upstream='Qwen/Qwen3-0.6B',upstreamRevision='c1899de289a04d12100db370d81485cdf75e47ca';
const hash='ccf8734e59fdf7475b2dc0c117005e267a3a08342c1d951e0a79f0bce57bf62a';
const source='acceptance-smollm2',out='acceptance-qwen3-coding';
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
  if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(digest,hash);assert.equal(file.size,617687575);}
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
  let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-qwen3-coding').replaceAll('eg-local-shell-v1','eg-local-shell-v1-qwen3-coding').replaceAll('SmolLM2 135M Instruct','Qwen3 0.6B coding evaluation').replaceAll('value="smollm2"','value="qwen3-coding"');
  if(name==='worker.mjs'){
    assert(content.includes('max_new_tokens:48'));
    // Qwen3 official hard switch: render the pinned tokenizer template before generation.
    // Keep raw completion and frozen quality fixtures; never strip reasoning to force a pass.
    const original='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
    assert(content.includes(original),'Worker generation contract drift');
    const changed='const rendered=pipe.tokenizer.apply_chat_template([{role:"user",content:data.prompt}],{tokenize:false,add_generation_prompt:true,enable_thinking:false}); if(typeof rendered!=="string"||!rendered.endsWith("<think>\\n\\n</think>\\n\\n"))throw Error("Pinned tokenizer did not honor hard non-thinking mode."); const out=await pipe(rendered,{max_new_tokens:96,do_sample:false,return_full_text:false,add_special_tokens:false});';
    content=content.replace(original,changed);
  }
  writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'UPSTREAM-LICENSE'),license);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'qwen3-coding',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 upstream; conversion and runtime review pending'},null,2));
console.log(JSON.stringify({model,revision,hash,bytes:files.reduce((n,f)=>n+f.size,0),productionApproved:false}));
