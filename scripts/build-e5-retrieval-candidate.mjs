// QA only. Reuse the pinned browser installer; never publish this candidate.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='Xenova/e5-small-v2',revision='02af79985278377e65c724a76275707cb0333c70';
const upstream='intfloat/e5-small-v2',upstreamRevision='ffb93f3bd4047442299a41ebb6fa998a38507c52';
const weightHash='7d9092cb25f2bd1c023b7e8d2aa459044a02030ac880e5a59fdaf27af69f1ded';
const source='acceptance-smollm2',out='acceptance-e5-retrieval';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async(id,rev)=>{const m=await(await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
await metadata(model,revision);const original=await metadata(upstream,upstreamRevision);assert.equal(original.cardData?.license,'mit');
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','vocab.txt','onnx/model_quantized.onnx'];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(hash,weightHash);assert(f.size>30000000&&f.size<40000000);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<50000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(card.includes(upstream),'Conversion lineage not documented');
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'bert');assert.equal(config.hidden_size,384);
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-e5-retrieval').replaceAll('eg-local-shell-v1','eg-local-shell-v1-e5-retrieval').replaceAll('SmolLM2 135M Instruct','E5 Small v2 retrieval (evaluation)').replaceAll('value="smollm2"','value="e5-retrieval"');
 if(name==='lab.mjs')content=content.replace('Apache-2.0 ·','MIT upstream · conversion review pending ·');
 if(name==='worker.mjs'){
  const generation='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
  assert(content.includes(generation));assert(content.includes('pipeline("text-generation",'));
  content=content.replace('pipeline("text-generation",','pipeline("feature-extraction",');
  const start=content.indexOf(generation),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(end>start);
  content=content.slice(0,start)+[
   'const texts=JSON.parse(data.prompt);',
   'if(!Array.isArray(texts)||texts.length!==4||texts.some(x=>typeof x!=="string"||!x.trim()||x.length>400))throw Error("Invalid retrieval batch.");',
   'if(!texts[0].startsWith("query: ")||texts.slice(1).some(x=>!x.startsWith("passage: ")))throw Error("E5 retrieval requires query and passage prefixes.");',
   'const out=await pipe(texts,{pooling:"mean",normalize:true});',
   'if(out.dims.length!==2||out.dims[0]!==4||out.dims[1]!==384)throw Error("Unexpected embedding dimensions.");',
   'const answer=JSON.stringify(out.tolist());'
  ].join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'e5-retrieval',task:'feature-extraction',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'MIT upstream; conversion notice and runtime distribution review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
