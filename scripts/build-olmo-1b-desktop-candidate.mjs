import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='onnx-community/AMD-OLMo-1B-SFT',revision='011b675f1f6ec6e8f96dea341ae0e5f69305d548';
const upstream='amd/AMD-OLMo-1B-SFT',upstreamRevision='228e18a8172beabcce6a0e686ac084cede5820fc';
const digests={'onnx/model_q4.onnx':'7dfa87ed30fe8c72a35cc1a6b0c1511e1b4d20991f3c804fe2d0744b28cb0916'};
const source='acceptance-smollm2',out='acceptance-olmo-1b-desktop';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');
assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');
assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async (id,rev)=>{const m=await (await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
await metadata(model,revision);const original=await metadata(upstream,upstreamRevision);assert.equal(original.cardData?.license,'apache-2.0');
const tree=await (await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','generation_config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json',...Object.keys(digests)];
const files=names.map(path=>{
  const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
  const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
  assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<(path==='onnx/model_q4.onnx'?1100000000:700000000));
  assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
  if(digests[path]){assert.equal(kind,'sha256');assert.equal(hash,digests[path]);assert.equal(f.size,1083524767);}
  return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<1100000000);
const config=await (await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'olmo');assert.equal(config.architectures?.[0],'OlmoForCausalLM');assert(!config['transformers.js_config']?.use_external_data_format?.['model_q4.onnx']);
const tokenizerConfig=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/tokenizer_config.json')).json();
assert.equal(tokenizerConfig.eos_token,'|||IP_ADDRESS|||');
const card=await (await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
const upstreamCard=await (await get('https://huggingface.co/'+upstream+'/resolve/'+upstreamRevision+'/README.md')).text();
assert(card.includes(upstream),'Conversion lineage missing');
assert(/^license:\s*apache-2\.0\s*$/m.test(upstreamCard),'Pinned upstream license declaration missing');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
// Change only this generated desktop candidate's cache reader; never modify the shared mobile implementation.
const cachePath=join(out,'model-cache.js');let cacheSource=readFileSync(cachePath,'utf8');
assert(cacheSource.includes('size>=700000000'),'Pinned cache bound drift');
cacheSource=cacheSource.replace('size>=700000000','size>=1100000000');writeFileSync(cachePath,cacheSource);
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
  const target=join(out,name);
  let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-olmo-1b-desktop').replaceAll('eg-local-shell-v1','eg-local-shell-v1-olmo-1b-desktop').replaceAll('SmolLM2 135M Instruct','AMD OLMo 1B SFT (desktop evaluation)').replaceAll('value="smollm2"','value="olmo-1b-desktop"');
  if(name==='lab.mjs'){assert(content.includes('manifest.files.length!==6'));content=content.replace('manifest.files.length!==6','manifest.files.length!==6');assert(content.includes('if(storage?.quota&&storage.quota-(storage.usage||0)<required*1.2)'));content=content.replace('if(storage?.quota&&storage.quota-(storage.usage||0)<required*1.2)','if(!Number.isFinite(storage?.quota)||!Number.isFinite(storage?.usage)||storage.quota-storage.usage<required*1.2)');}
  if(name==='worker.mjs'){assert(content.includes('dtype:"q8"'));content=content.replace('dtype:"q8"','dtype:"q4"');assert(content.includes('max_new_tokens:48'));
    // AMD publishes a raw instruction template using the tokenizer EOS as BOS.
    // Do not rely on an absent tokenizer chat_template or add special tokens twice.
    const old='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
    assert(content.includes(old),'Pinned generation anchor drift');
    const template='const rendered='+JSON.stringify(tokenizerConfig.eos_token+'<|user|>\n')+'+data.prompt+'+JSON.stringify('\n<|assistant|>\n')+'; const out=await pipe(rendered,{max_new_tokens:48,do_sample:false,return_full_text:false,add_special_tokens:false});';
    content=content.replace(old,template);
  }
  writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'UPSTREAM-MODEL-CARD.md'),upstreamCard);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'olmo-1b-desktop',quantization:'q4',weightHash:'7dfa87ed30fe8c72a35cc1a6b0c1511e1b4d20991f3c804fe2d0744b28cb0916',hostReportedBytes:1083524767,resourceClass:'desktop-evaluation-only',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 upstream; ONNX lineage documented, conversion notice and runtime review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
