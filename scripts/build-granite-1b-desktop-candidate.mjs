import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='onnx-community/granite-4.0-1b-ONNX-web',revision='bfae914fa7af57f5937006bbb105cdb16c02219b';
const upstream='ibm-granite/granite-4.0-1b',upstreamRevision='f58fe88571d0c75602b35a9a75f6beebe095c52b';
const digests={'onnx/model_q4.onnx':'4e125c4855f430c70581f457d6d5d21803dca366b628cf8931b9708c480e0523','onnx/model_q4.onnx_data':'3d32a0c75d82304bacf353b2c531e2dbb958e51286cfb426123e6d4918a9a92c'};
const source='acceptance-smollm2',out='acceptance-granite-1b-desktop';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');
assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');
assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async (id,rev)=>{const m=await (await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);assert.equal(m.cardData?.license,'apache-2.0');return m;};
await metadata(model,revision);await metadata(upstream,upstreamRevision);
const tree=await (await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','generation_config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','chat_template.jinja','merges.txt','vocab.json',...Object.keys(digests)];
const files=names.map(path=>{
  const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
  const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
  assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<(path==='onnx/model_q4.onnx_data'?1800000000:700000000));
  assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
  if(digests[path]){assert.equal(kind,'sha256');assert.equal(hash,digests[path]);assert.equal(f.size,path.endsWith('_data')?1781145600:389658);}
  return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<1800000000);
const config=await (await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'granitemoehybrid');assert.equal(config['transformers.js_config']?.use_external_data_format?.['model_q4.onnx'],1);
const card=await (await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
const upstreamCard=await (await get('https://huggingface.co/'+upstream+'/resolve/'+upstreamRevision+'/README.md')).text();
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
// Change only this generated desktop candidate's cache reader; never modify the shared mobile implementation.
const cachePath=join(out,'model-cache.js');let cacheSource=readFileSync(cachePath,'utf8');
assert(cacheSource.includes('size>=700000000'),'Pinned cache bound drift');
cacheSource=cacheSource.replace('size>=700000000','size>=1800000000');writeFileSync(cachePath,cacheSource);
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
  const target=join(out,name);
  let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-granite-1b-desktop').replaceAll('eg-local-shell-v1','eg-local-shell-v1-granite-1b-desktop').replaceAll('SmolLM2 135M Instruct','Granite 4.0 1B (desktop evaluation)').replaceAll('value="smollm2"','value="granite-1b-desktop"');
  if(name==='lab.mjs'){assert(content.includes('manifest.files.length!==6'));content=content.replace('manifest.files.length!==6','manifest.files.length!==10');assert(content.includes('if(storage?.quota&&storage.quota-(storage.usage||0)<required*1.2)'));content=content.replace('if(storage?.quota&&storage.quota-(storage.usage||0)<required*1.2)','if(!Number.isFinite(storage?.quota)||!Number.isFinite(storage?.usage)||storage.quota-storage.usage<required*1.2)');}
  if(name==='worker.mjs'){assert(content.includes('dtype:"q8"'));content=content.replace('dtype:"q8"','dtype:"q4"');assert(content.includes('max_new_tokens:48'));}
  writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'UPSTREAM-MODEL-CARD.md'),upstreamCard);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'granite-1b-desktop',quantization:'q4',weightHash:'3d32a0c75d82304bacf353b2c531e2dbb958e51286cfb426123e6d4918a9a92c',hostReportedBytes:1781145600,resourceClass:'desktop-evaluation-only',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 declared upstream and conversion; notice and runtime review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
