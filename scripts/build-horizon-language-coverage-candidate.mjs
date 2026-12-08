// QA only. Reuse the pinned browser installer; never publish this candidate.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='Horizon-Labs/language-detection-small',revision='f4bc3631fbc766b2ce1be9cfccb9707bad74ab09';
const upstream='jhu-clsp/mmBERT-small',upstreamRevision='abc32620dd4f6ab06f5fbe905dc25f310618e09f';
const weightHash='83d2e29c6352ca051771fce27a6384f91d0ba6a35fa8a000d1ee81f8f568a467';
const source='acceptance-smollm2',out='acceptance-horizon-language-coverage';
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async(id,rev)=>{const m=await(await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
const converted=await metadata(model,revision);const original=await metadata(upstream,upstreamRevision);assert.equal(converted.cardData?.license,'apache-2.0');assert.equal(original.cardData?.license,'mit');assert(!converted.gated&&!original.gated);
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','onnx/model_quantized.onnx'];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(hash,weightHash);assert(f.size>268000000&&f.size<270000000);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<320000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/^license:\s*apache-2\.0\s*$/m.test(card));assert(card.includes(upstream),'Conversion lineage not documented');
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'modernbert');assert.equal(config.hidden_size,384);assert(config.architectures?.includes('ModernBertForSequenceClassification'));assert.equal(Object.keys(config.id2label).length,183);for(const label of ["eng_Latn","zho_Hani","hin_Deva","spa_Latn","arb_Arab","fra_Latn","ben_Beng","por_Latn","ind_Latn","urd_Arab","zsm_Latn","asm_Beng"])assert(Object.values(config.id2label).includes(label));
const license=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/LICENSE')).text();const notice=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/NOTICE')).text();assert(license.includes('Apache License')&&license.includes('Version 2.0'));assert(notice.includes(upstream),'Base model notice missing');
if(process.argv.includes('--preflight')){console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),metadataGatePassed:true}));process.exit(0);}
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-horizon-language-coverage').replaceAll('eg-local-shell-v1','eg-local-shell-v1-horizon-language-coverage').replaceAll('SmolLM2 135M Instruct','Horizon language detection (evaluation)').replaceAll('value="smollm2"','value="horizon-language-coverage"');
 if(name==='lab.mjs'){assert(content.includes('manifest.files.length!==6'));content=content.replace('manifest.files.length!==6','manifest.files.length!=='+files.length).replace('Apache-2.0 ·','Apache-2.0 model; MIT base · notices pending ·');}
 if(name==='worker.mjs'){
  const generation='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
  assert(content.includes(generation));assert(content.includes('pipeline("text-generation",'));
  content=content.replace('pipeline("text-generation",','pipeline("text-classification",');
  const start=content.indexOf(generation),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(end>start);
  content=content.slice(0,start)+["if(typeof data.prompt!==\"string\"||!data.prompt.trim()||data.prompt.length>400)throw Error(\"Invalid language input.\");","const out=await pipe(data.prompt,{top_k:null});","if(!Array.isArray(out)||out.length!==183||new Set(out.map(x=>x.label)).size!==183||out.some(x=>typeof x.label!==\"string\"||!Number.isFinite(x.score)||x.score<0||x.score>1))throw Error(\"Invalid native language scores.\");","const answer=JSON.stringify(out);"].join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);writeFileSync(join(out,'MODEL-LICENSE.txt'),license);writeFileSync(join(out,'MODEL-NOTICE.txt'),notice);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'horizon-language-coverage',task:'text-classification',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 model; MIT base declared; notice and runtime distribution review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
