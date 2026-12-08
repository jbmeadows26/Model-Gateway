// QA only. Reuse the pinned browser installer; never publish this candidate.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='nomic-ai/nomic-embed-text-v1.5',revision='d2b69e1ef22de7e4c571959be752fc77c2383fec';
const upstream=model,upstreamRevision=revision;
const weightHash='b4342336debaea79de872370664b0aaeb67dea4605513d00ee236ea871a81f27';
const source='acceptance-smollm2',out='acceptance-nomic-retrieval';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async(id,rev)=>{const m=await(await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
const original=await metadata(model,revision);assert.equal(original.cardData?.license,'apache-2.0');
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','vocab.txt','onnx/model_quantized.onnx'];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(hash,weightHash);assert(f.size>130000000&&f.size<145000000);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<150000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/^license:\s*apache-2\.0\s*$/m.test(card),'Pinned publisher license missing');
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'nomic_bert');assert.equal(config.n_embd,768);
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-nomic-retrieval').replaceAll('eg-local-shell-v1','eg-local-shell-v1-nomic-retrieval').replaceAll('SmolLM2 135M Instruct','Nomic Embed Text v1.5 retrieval (evaluation)').replaceAll('value="smollm2"','value="nomic-retrieval"');
 if(name==='lab.mjs')content=content.replace('Apache-2.0 ·','Apache-2.0 publisher · notices pending ·');
 if(name==='worker.mjs'){
  const generation='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
  assert(content.includes(generation));assert(content.includes('pipeline("text-generation",'));
  content=content.replace('pipeline("text-generation",','pipeline("feature-extraction",');
  const start=content.indexOf(generation),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(end>start);
  content=content.slice(0,start)+[
   'const texts=JSON.parse(data.prompt);',
   'if(!Array.isArray(texts)||texts.length!==4||texts.some(x=>typeof x!=="string"||!x.trim()||x.length>400))throw Error("Invalid retrieval batch.");',
   'if(!texts[0].startsWith("search_query: ")||texts.slice(1).some(x=>!x.startsWith("search_document: ")))throw Error("Nomic retrieval requires search_query and search_document prefixes.");',
   'const out=await pipe(texts,{pooling:"mean",normalize:true});',
   'if(out.dims.length!==2||out.dims[0]!==4||out.dims[1]!==768)throw Error("Unexpected embedding dimensions.");',
   'const answer=JSON.stringify(out.tolist());'
  ].join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'nomic-retrieval',task:'feature-extraction',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 publisher; conversion notice and runtime distribution review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
