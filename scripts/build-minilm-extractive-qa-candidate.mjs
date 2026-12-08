// QA only. Reuse the pinned browser installer; never publish this candidate.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='onnx-community/all-MiniLM-L12-v2-qa-all-ONNX',revision='222ce933417187f06dd936952104aabfe889925c';
const upstream='LLukas22/all-MiniLM-L12-v2-qa-all',upstreamRevision='7a708b55325dc7c975ec2f8711dc9b524d4110bd';
const weightHash='96dcabad9c2b36daa35cbca3677ae2dbfdbab1bc88eb921aeaafe12e1a322c9e';
const source='acceptance-smollm2',out='acceptance-minilm-extractive-qa';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async(id,rev)=>{const m=await(await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
const converted=await metadata(model,revision);const original=await metadata(upstream,upstreamRevision);for(const m of [converted,original]){assert.equal(m.cardData?.license,'apache-2.0');assert(!m.gated);}
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','vocab.txt','onnx/model_quantized.onnx'];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(hash,weightHash);assert(f.size>33000000&&f.size<35000000);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<40000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/^license:\s*apache-2\.0\s*$/m.test(card));assert(card.includes(upstream),'Conversion lineage not documented');
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'bert');assert.equal(config.hidden_size,384);assert(config.architectures?.includes('BertForQuestionAnswering'));
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-minilm-extractive-qa').replaceAll('eg-local-shell-v1','eg-local-shell-v1-minilm-extractive-qa').replaceAll('SmolLM2 135M Instruct','MiniLM extractive QA (evaluation)').replaceAll('value="smollm2"','value="minilm-extractive-qa"');
 if(name==='lab.mjs')content=content.replace('Apache-2.0 ·','Apache-2.0 upstream and conversion · notices pending ·');
 if(name==='worker.mjs'){
  const generation='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
  assert(content.includes(generation));assert(content.includes('pipeline("text-generation",'));
  content=content.replace('import {env,pipeline}', 'import {env,AutoTokenizer,AutoModelForQuestionAnswering}');
  const oldLoad='pipe=await pipeline("text-generation","'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});';
  assert(content.includes(oldLoad));
  content=content.replace(oldLoad,'const tokenizer=await AutoTokenizer.from_pretrained("'+model+'",{local_files_only:true});pipe=await AutoModelForQuestionAnswering.from_pretrained("'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});');
  const start=content.indexOf(generation),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(start>=0&&end>start);
  content=content.slice(0,start)+[
   "const pair=JSON.parse(data.prompt);",
   "if(!Array.isArray(pair)||pair.length!==2||pair.some(x=>typeof x!==\"string\"||!x.trim())||pair[0].length>200||pair[1].length>1000)throw Error(\"Invalid QA pair.\");",
   "const inputs=tokenizer(pair[0],{text_pair:pair[1],truncation:false,return_token_type_ids:true});",
   "if(!inputs.token_type_ids)throw Error(\"Missing context token types.\");",
   "const ids=Array.from(inputs.input_ids.data,Number),segments=Array.from(inputs.token_type_ids.data,Number);",
   "if(ids.length>512||ids.length!==segments.length||ids[0]!==101||ids.at(-1)!==102||!segments.includes(1))throw Error(\"Invalid QA token layout.\");",
   "const {start_logits,end_logits}=await pipe(inputs);",
   "const a=Array.from(start_logits.data),b=Array.from(end_logits.data);",
   "if(a.length!==ids.length||b.length!==ids.length||!a.every(Number.isFinite)||!b.every(Number.isFinite))throw Error(\"Invalid native span logits.\");",
   "const nullScore=a[0]+b[0];let best=-Infinity,from=-1,to=-1;",
   "for(let i=1;i<ids.length-1;i++){if(segments[i]!==1||ids[i]===102)continue;for(let j=i;j<Math.min(i+30,ids.length-1);j++){if(segments[j]!==1||ids[j]===102)break;const score=a[i]+b[j];if(score>best){best=score;from=i;to=j;}}}",
   "if(!Number.isFinite(best)||from<0)throw Error(\"No context span.\");",
   "const span=best>nullScore?tokenizer.decode(ids.slice(from,to+1),{skip_special_tokens:true}):\"\";",
   "if(typeof span!==\"string\")throw Error(\"Invalid span.\");",
   "const answer=JSON.stringify({answer:span,nullScore,bestSpanScore:best,from,to});",
  ].join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'minilm-extractive-qa',task:'question-answering',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 upstream and conversion declared; notice and runtime distribution review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
