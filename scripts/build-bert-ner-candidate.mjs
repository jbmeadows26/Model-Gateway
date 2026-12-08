// QA only. Reuse the pinned browser installer; never publish this candidate.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='Xenova/bert-base-NER',revision='8e892123e8b7c2c0c2bd1dcb598b7d244c4e53aa';
const upstream='dslim/bert-base-NER',upstreamRevision='d1a3e8f13f8c3566299d95fcfc9a8d2382a9affc';
const weightHash='caaee70a5518ec7f9e46e5308fcc9263a8c227703a9ce46cf61c69a552349648';
const source='acceptance-smollm2',out='acceptance-bert-ner';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async(id,rev)=>{const m=await(await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
const converted=await metadata(model,revision);const original=await metadata(upstream,upstreamRevision);for(const m of [converted,original]){assert.equal(m.cardData?.license,'mit');assert(!m.gated);}
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','vocab.txt','onnx/model_quantized.onnx'];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(hash,weightHash);assert(f.size>108000000&&f.size<111000000);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<120000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/^license:\s*mit\s*$/m.test(card));assert(card.includes(upstream),'Conversion lineage not documented');
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'bert');assert.equal(config.hidden_size,768);assert(config.architectures?.includes('BertForTokenClassification'));
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-bert-ner').replaceAll('eg-local-shell-v1','eg-local-shell-v1-bert-ner').replaceAll('SmolLM2 135M Instruct','BERT named entity recognition (evaluation)').replaceAll('value="smollm2"','value="bert-ner"');
 if(name==='lab.mjs')content=content.replace('Apache-2.0 ·','MIT upstream and conversion · notices pending ·');
 if(name==='worker.mjs'){
  const generation='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
  assert(content.includes(generation));assert(content.includes('pipeline("text-generation",'));
  content=content.replace('pipeline("text-generation",','pipeline("token-classification",');
  const start=content.indexOf(generation),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(end>start);
  content=content.slice(0,start)+[
   'if(typeof data.prompt!=="string"||!data.prompt.trim()||data.prompt.length>400)throw Error("Invalid NER input.");',
   'const out=await pipe(data.prompt);',
   'if(!Array.isArray(out)||out.some(x=>typeof x.word!=="string"||typeof x.entity!=="string"||!Number.isFinite(x.score)||x.score<0||x.score>1))throw Error("Invalid native NER output.");',
   'const answer=JSON.stringify(out);'
  ].join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'bert-ner',task:'token-classification',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'MIT upstream and conversion declared; notice and runtime distribution review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
