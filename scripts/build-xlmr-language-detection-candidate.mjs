// QA only. Reuse the pinned browser installer; never publish this candidate.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='onnx-community/xlm-roberta-base-language-detection-ONNX',revision='919c87aa2749131ae1ab709931a16bf1cc9774ea';
const upstream='papluca/xlm-roberta-base-language-detection',upstreamRevision='9eaab5141ce80fe9a2fe1a990fa6587deb6fab33';
const weightHash='e3a2f1b44ea6a76683e4655127531b05c6b568fe643bd39bddf7f7c62ab182c9';
const source='acceptance-smollm2',out='acceptance-xlmr-language-detection';
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async(id,rev)=>{const m=await(await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
const converted=await metadata(model,revision);const original=await metadata(upstream,upstreamRevision);for(const m of [converted,original]){assert.equal(m.cardData?.license,'mit');assert(!m.gated);}
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','onnx/model_quantized.onnx'];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(hash,weightHash);assert(f.size>278000000&&f.size<281000000);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<310000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/^license:\s*mit\s*$/m.test(card));assert(card.includes(upstream),'Conversion lineage not documented');
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'xlm-roberta');assert.equal(config.hidden_size,768);assert(config.architectures?.includes('XLMRobertaForSequenceClassification'));assert.equal(Object.keys(config.id2label).length,20);for(const label of ['en','es','fr','de','ja','ar'])assert(Object.values(config.id2label).includes(label));
if(process.argv.includes('--preflight')){console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),metadataGatePassed:true}));process.exit(0);}
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-xlmr-language-detection').replaceAll('eg-local-shell-v1','eg-local-shell-v1-xlmr-language-detection').replaceAll('SmolLM2 135M Instruct','XLM-R language detection (evaluation)').replaceAll('value="smollm2"','value="xlmr-language-detection"');
 if(name==='lab.mjs'){assert(content.includes('manifest.files.length!==6'));content=content.replace('manifest.files.length!==6','manifest.files.length!=='+files.length).replace('Apache-2.0 ·','MIT upstream and conversion · notices pending ·');}
 if(name==='worker.mjs'){
  const generation='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
  assert(content.includes(generation));assert(content.includes('pipeline("text-generation",'));
  content=content.replace('pipeline("text-generation",','pipeline("text-classification",');
  const start=content.indexOf(generation),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(end>start);
  content=content.slice(0,start)+["if(typeof data.prompt!==\"string\"||!data.prompt.trim()||data.prompt.length>400)throw Error(\"Invalid language input.\");","const out=await pipe(data.prompt,{top_k:null});","if(!Array.isArray(out)||out.length!==20||new Set(out.map(x=>x.label)).size!==20||out.some(x=>typeof x.label!==\"string\"||!Number.isFinite(x.score)||x.score<0||x.score>1))throw Error(\"Invalid native language scores.\");","const answer=JSON.stringify(out);"].join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'xlmr-language-detection',task:'text-classification',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'MIT upstream and conversion declared; notice and runtime distribution review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
