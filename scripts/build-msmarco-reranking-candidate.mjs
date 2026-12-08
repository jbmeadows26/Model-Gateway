// QA only. Reuse the pinned browser installer; never publish this candidate.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='cross-encoder/ms-marco-MiniLM-L6-v2',revision='233902d25c440f23af6f7d6e94d2946bac0bee0a';
const upstream='cross-encoder/ms-marco-MiniLM-L6-v2',upstreamRevision='233902d25c440f23af6f7d6e94d2946bac0bee0a';
const weightHash='3573b6b9593cb2f75987a31815d409ca3dd8808629118fd20451bb1a5d90cec7';
const source='acceptance-smollm2',out='acceptance-msmarco-reranking';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async(id,rev)=>{const m=await(await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
const converted=await metadata(model,revision);const original=await metadata(upstream,upstreamRevision);for(const m of [converted,original]){assert.equal(m.cardData?.license,'apache-2.0');assert(!m.gated);}
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','vocab.txt','onnx/model_qint8_arm64.onnx'];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(hash,weightHash);assert(f.size>22000000&&f.size<24000000);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<30000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/^license:\s*apache-2\.0\s*$/m.test(card));assert(card.includes('ms-marco-MiniLM-L6-v2'),'Publisher checkpoint not documented');
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'bert');assert.equal(config.hidden_size,384);assert(config.architectures?.includes('BertForSequenceClassification'));assert.equal(Object.keys(config.id2label).length,1);
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-msmarco-reranking').replaceAll('eg-local-shell-v1','eg-local-shell-v1-msmarco-reranking').replaceAll('SmolLM2 135M Instruct','MS MARCO cross-encoder reranking (evaluation)').replaceAll('value="smollm2"','value="msmarco-reranking"');
 if(name==='lab.mjs')content=content.replace('Apache-2.0 ·','Apache-2.0 upstream and conversion · notices pending ·');
 if(name==='worker.mjs'){
  const generation='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
  assert(content.includes(generation));assert(content.includes('pipeline("text-generation",'));
  content=content.replace('import {env,pipeline}', 'import {env,AutoTokenizer,AutoModelForSequenceClassification}');
  const oldCache='return globalThis.egModelCache.match(await caches.open("eg-local-model-v1-msmarco-reranking"),url.href);';
  assert(content.includes(oldCache));
  content=content.replace(oldCache,'if(url.href===new URL("cross-encoder/ms-marco-MiniLM-L6-v2/onnx/model_quantized.onnx",base).href)url.pathname=url.pathname.replace(/model_quantized\\.onnx$/,"model_qint8_arm64.onnx");return globalThis.egModelCache.match(await caches.open("eg-local-model-v1-msmarco-reranking"),url.href);');
  const oldLoad='pipe=await pipeline("text-generation","'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});';
  assert(content.includes(oldLoad));
  content=content.replace(oldLoad,'const tokenizer=await AutoTokenizer.from_pretrained("'+model+'",{local_files_only:true});pipe=await AutoModelForSequenceClassification.from_pretrained("'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});');
  const start=content.indexOf(generation),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(start>=0&&end>start);
  content=content.slice(0,start)+[
   'const texts=JSON.parse(data.prompt);',
   'if(!Array.isArray(texts)||texts.length!==4||texts.some(x=>typeof x!=="string"||!x.trim()||x.length>400))throw Error("Invalid reranking batch.");',
   'const scores=[];',
   'for(const doc of texts.slice(1)){const inputs=tokenizer(texts[0],{text_pair:doc,truncation:true,max_length:512,return_token_type_ids:true});if(!inputs.token_type_ids||!Array.from(inputs.token_type_ids.data).some(x=>Number(x)===1))throw Error("Missing second sequence.");const {logits}=await pipe(inputs);if(logits.dims.length!==2||logits.dims[0]!==1||logits.dims[1]!==1||logits.data.length!==1||!Number.isFinite(logits.data[0]))throw Error("Invalid native ranking logit.");scores.push(logits.data[0]);}',
   'if(scores.every(x=>x===scores[0]))throw Error("Identical ranking scores.");',
   'const answer=JSON.stringify(scores);'
  ].join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'msmarco-reranking',task:'text-ranking',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 upstream and conversion declared; notice and runtime distribution review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
