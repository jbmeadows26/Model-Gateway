// QA only. Pinned two-graph encoder-decoder evaluation; never publish.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model="Xenova/flan-t5-small",revision="311454e83bc784267fd7eef5940ee854144abbec",upstream="google/flan-t5-small",upstreamRevision="0fc9ddf78a1e988dac52e2dac162b0ede4fd74ab";
const weights={"onnx/encoder_model_quantized.onnx":"968ce399b8dcdfd4c36833db51e9f78f327f7272ee9e2777fc2b3c8693208e90","onnx/decoder_model_merged_quantized.onnx":"73e2e942503221d7844715a8d824f68d8a2e878483f1c923849c177f0c441df1"};
const source='acceptance-smollm2',out='acceptance-flan-t5-small';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
for(const [id,rev] of [[model,revision],[upstream,upstreamRevision]]){const m=await(await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);assert.equal(m.cardData?.license,'apache-2.0');assert(!m.gated);}
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','generation_config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json',...Object.keys(weights)];
const files=names.map(path=>{const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));if(weights[path]){assert.equal(kind,'sha256');assert.equal(hash,weights[path]);}return {path,size:f.size,kind,hash};});
assert(files.reduce((n,f)=>n+f.size,0)<110000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
const upstreamCard=await(await get('https://huggingface.co/'+upstream+'/resolve/'+upstreamRevision+'/README.md')).text();
assert(/^license:\s*apache-2\.0\s*$/m.test(upstreamCard));
assert(/^license:\s*apache-2\.0\s*$/m.test(card),'Pinned conversion license declaration missing');
assert(card.includes(upstream));
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();assert.equal(config.model_type,'t5');assert.equal(config.is_encoder_decoder,true);
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
const replace=(s,a,b)=>{assert(s.includes(a),'Pinned shell drift: '+a);return s.replace(a,b);};
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-flan-t5-small').replaceAll('eg-local-shell-v1','eg-local-shell-v1-flan-t5-small').replaceAll('SmolLM2 135M Instruct','FLAN-T5 Small evaluation').replaceAll('value="smollm2"','value="flan-t5-small"');
 if(name==='lab.mjs'){content=replace(content,'manifest.files.length!==6','manifest.files.length!=='+files.length);}
 if(name==='worker.mjs'){
  content=replace(content,'pipeline("text-generation",','pipeline("text2text-generation",');
  content=replace(content,'const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});','const out=await pipe(data.prompt,{max_new_tokens:48,do_sample:false,num_beams:1});');
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'UPSTREAM-MODEL-CARD.md'),upstreamCard);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'flan-t5-small',task:'text2text-generation',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 upstream and conversion declared; exact notices and runtime review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
