// QA only. Reuse the pinned browser installer; never publish this candidate.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='cross-encoder/nli-deberta-v3-xsmall',revision='a150876415327c80daeff35ca6f68f5ed8cf5c24';
const upstream='microsoft/deberta-v3-xsmall',upstreamRevision='4b419818330868dff6a60ad3e6b1c730f8b8c0c6';
const weightHash='ef41fe8474f6070373f97fbe8362461d55108f387723280fcdb64f8015133db2';
const source='acceptance-smollm2',out='acceptance-deberta-nli';
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async(id,rev)=>{const m=await(await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
const converted=await metadata(model,revision);const original=await metadata(upstream,upstreamRevision);assert.equal(converted.cardData?.license,'apache-2.0');assert.equal(original.cardData?.license,'mit');assert(!converted.gated&&!original.gated);
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','added_tokens.json','spm.model','onnx/model_qint8_arm64.onnx'];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(hash,weightHash);assert(f.size>87000000&&f.size<88000000);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<105000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/^license:\s*apache-2\.0\s*$/m.test(card));assert(card.includes(upstream),'Publisher base checkpoint not documented');
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'deberta-v2');assert.equal(config.hidden_size,384);assert(config.architectures?.includes('DebertaV2ForSequenceClassification'));assert.deepEqual(config.id2label,{'0':'contradiction','1':'entailment','2':'neutral'});assert.equal(config.type_vocab_size,0);
const tokenizerConfig=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/tokenizer.json')).json();assert(tokenizerConfig.added_tokens?.some(x=>x.id===2&&x.content==='[SEP]'),'Expected separator token absent');
if(process.argv.includes('--preflight')){console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),metadataGatePassed:true}));process.exit(0);}
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-deberta-nli').replaceAll('eg-local-shell-v1','eg-local-shell-v1-deberta-nli').replaceAll('SmolLM2 135M Instruct','DeBERTa NLI (evaluation)').replaceAll('value="smollm2"','value="deberta-nli"');
 if(name==='lab.mjs'){assert(content.includes('manifest.files.length!==6'));content=content.replace('manifest.files.length!==6','manifest.files.length!=='+files.length).replace('Apache-2.0 ·','Apache-2.0 model; MIT base · notices pending ·');}
 if(name==='worker.mjs'){
  const generation='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
  assert(content.includes(generation));assert(content.includes('pipeline("text-generation",'));
  content=content.replace('import {env,pipeline}', 'import {env,AutoTokenizer,AutoModelForSequenceClassification}');
  const oldCache='return globalThis.egModelCache.match(await caches.open("eg-local-model-v1-deberta-nli"),url.href);';
  assert(content.includes(oldCache));
  content=content.replace(oldCache,'if(url.href===new URL("cross-encoder/nli-deberta-v3-xsmall/onnx/model_quantized.onnx",base).href)url.pathname=url.pathname.replace(/model_quantized\\.onnx$/,"model_qint8_arm64.onnx");return globalThis.egModelCache.match(await caches.open("eg-local-model-v1-deberta-nli"),url.href);');
  const oldLoad='pipe=await pipeline("text-generation","'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});';
  assert(content.includes(oldLoad));
  content=content.replace(oldLoad,'const tokenizer=await AutoTokenizer.from_pretrained("'+model+'",{local_files_only:true});pipe=await AutoModelForSequenceClassification.from_pretrained("'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});');
  const start=content.indexOf(generation),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(start>=0&&end>start);
  content=content.slice(0,start)+["const texts=JSON.parse(data.prompt);","if(!Array.isArray(texts)||texts.length!==2||texts.some(x=>typeof x!==\"string\"||!x.trim()||x.length>400))throw Error(\"Invalid NLI pair.\");","const inputs=tokenizer(texts[0],{text_pair:texts[1],truncation:false});","const ids=Array.from(inputs.input_ids.data,Number);","if(ids.length>512||ids.length<5||ids.filter(x=>x===2).length<2)throw Error(\"Missing or invalid paired sequence.\");","const {logits}=await pipe(inputs);","const scores=Array.from(logits.data);if(logits.dims.length!==2||logits.dims[0]!==1||logits.dims[1]!==3||scores.length!==3||!scores.every(Number.isFinite)||scores.every(x=>x===scores[0]))throw Error(\"Invalid native NLI logits.\");","const answer=JSON.stringify(scores);"].join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'deberta-nli',task:'natural-language-inference',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 model; MIT base declared; notice and runtime distribution review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
