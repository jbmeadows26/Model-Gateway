import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='onnx-community/Phi-3-mini-4k-instruct-ONNX',revision='bad8b0b465dd9ba636cb5a3acc45a8e95a840b5e';
const upstream='microsoft/Phi-3-mini-4k-instruct',upstreamRevision='f39ac1d28e925b323eae81227eaba4464caced4e';
const digests={'onnx/model_q4.onnx':'520af51312c8b10684ea14bb515f927ddd4638e11c95ac17dbbee1384e661bc7','onnx/model_q4.onnx_data':'85af92691737f079d245f8ddbde4a7af1efa8013149cc1e26b442435611c6675','onnx/model_q4.onnx_data_1':'904c0b00c56f739081b0c0b8df98603e48a2fd0a2931b59ce818ad5fde35d36f'};
const sizes={'onnx/model_q4.onnx':296165,'onnx/model_q4.onnx_data':2095067136,'onnx/model_q4.onnx_data_1':627793920};
const source='acceptance-smollm2',out='acceptance-phi3-desktop';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');
assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');
assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async (id,rev)=>{const m=await (await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
const conversion=await metadata(model,revision);
const original=await metadata(upstream,upstreamRevision);assert.equal(original.cardData?.license,'mit');
if(conversion.cardData?.license)assert.equal(conversion.cardData.license,'mit');
const license=await(await get('https://huggingface.co/'+upstream+'/resolve/'+upstreamRevision+'/LICENSE')).text();
assert(license.includes('MIT License')&&license.includes('Permission is hereby granted'));
const tree=await (await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','generation_config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','chat_template.jinja','added_tokens.json','tokenizer.model',...Object.keys(digests)];
const files=names.map(path=>{
  const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
  const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
  assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<(path==='onnx/model_q4.onnx_data'?2100000000:700000000));
  assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
  if(digests[path]){assert.equal(kind,'sha256');assert.equal(hash,digests[path]);assert.equal(f.size,sizes[path]);}
  return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<2750000000);
const config=await (await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'phi3');assert.equal(config.architectures?.[0],'Phi3ForCausalLM');assert.equal(config['transformers.js_config']?.use_external_data_format?.['model_q4.onnx'],2);
const template=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/chat_template.jinja')).text();
for(const marker of ['<|user|>','<|assistant|>','<|end|>'])assert(template.includes(marker));
const card=JSON.stringify(conversion,null,2);
const upstreamCard=await (await get('https://huggingface.co/'+upstream+'/resolve/'+upstreamRevision+'/README.md')).text();
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
// Change only this generated desktop candidate's cache reader; never modify the shared mobile implementation.
const cachePath=join(out,'model-cache.js');let cacheSource=readFileSync(cachePath,'utf8');
assert(cacheSource.includes('size>=700000000'),'Pinned cache bound drift');
cacheSource=cacheSource.replace('size>=700000000','size>=2100000000');writeFileSync(cachePath,cacheSource);
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
  const target=join(out,name);
  let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-phi3-desktop').replaceAll('eg-local-shell-v1','eg-local-shell-v1-phi3-desktop').replaceAll('SmolLM2 135M Instruct','Phi-3 Mini 3.8B (desktop evaluation)').replaceAll('value="smollm2"','value="phi3-desktop"');
  if(name==='lab.mjs'){assert(content.includes('manifest.files.length!==6'));content=content.replace('manifest.files.length!==6','manifest.files.length!==11');assert(content.includes('if(storage?.quota&&storage.quota-(storage.usage||0)<required*1.2)'));content=content.replace('if(storage?.quota&&storage.quota-(storage.usage||0)<required*1.2)','if(!Number.isFinite(storage?.quota)||!Number.isFinite(storage?.usage)||storage.quota-storage.usage<required*1.2)');}
  if(name==='worker.mjs'){assert(content.includes('dtype:"q8"'));content=content.replace('dtype:"q8"','dtype:"q4"');assert(content.includes('max_new_tokens:48'));
    const old='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
    assert(content.includes(old),'Pinned generation anchor drift');
    const rendered='const rendered="<|user|>\\n"+data.prompt+"<|end|>\\n<|assistant|>\\n"; const out=await pipe(rendered,{max_new_tokens:48,do_sample:false,return_full_text:false,add_special_tokens:false});';
    content=content.replace(old,rendered);
  }
  writeFileSync(target,content);
}
writeFileSync(join(out,'CONVERSION-METADATA.json'),card);
writeFileSync(join(out,'UPSTREAM-LICENSE'),license);
writeFileSync(join(out,'UPSTREAM-MODEL-CARD.md'),upstreamCard);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'phi3-desktop',quantization:'q4',weightHash:'85af92691737f079d245f8ddbde4a7af1efa8013149cc1e26b442435611c6675',hostReportedBytes:2723157221,resourceClass:'desktop-evaluation-only',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'MIT upstream; exact conversion redistribution and notices pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
