// QA only. Reuse the pinned browser installer; never publish this candidate.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='Horizon-Labs/prompt-injection-guard-small',revision='b8913c48ad49cc55f5bd021410ea9af57583d937';
const upstream='jhu-clsp/mmBERT-small',upstreamRevision='abc32620dd4f6ab06f5fbe905dc25f310618e09f';
const weightHash='5e4511b71f5010358ea714c3dd829187f3c11f3dbbf7f59bf5746b74ed804ef7';
const source='acceptance-smollm2',out='acceptance-injection-guard-classification';
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const metadata=async(id,rev)=>{const m=await(await get('https://huggingface.co/api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);return m;};
const converted=await metadata(model,revision);const original=await metadata(upstream,upstreamRevision);assert.equal(converted.cardData?.license,'apache-2.0');assert.equal(original.cardData?.license,'mit');assert(!converted.gated&&!original.gated);
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const pins=[
 {
  "path": "config.json",
  "size": 2031,
  "kind": "git-sha1",
  "hash": "00851d5e9a7573f7afd7e130fbef54ec6bbda7d3"
 },
 {
  "path": "tokenizer.json",
  "size": 34388095,
  "kind": "sha256",
  "hash": "d7b0f29200689f4cfd05500ca27aefde6b640efed487b8d9f8f7005beeac61b1"
 },
 {
  "path": "tokenizer_config.json",
  "size": 46440,
  "kind": "git-sha1",
  "hash": "9f755196cd8890b3d1bf9c1a9db9e4151456c19f"
 },
 {
  "path": "special_tokens_map.json",
  "size": 636,
  "kind": "git-sha1",
  "hash": "8d6368f7e735fbe4781bf6e956b7c6ad0586df80"
 },
 {
  "path": "onnx/model_quantized.onnx",
  "size": 268409234,
  "kind": "sha256",
  "hash": "5e4511b71f5010358ea714c3dd829187f3c11f3dbbf7f59bf5746b74ed804ef7"
 },
 {
  "path": "README.md",
  "size": 39624,
  "kind": "git-sha1",
  "hash": "c0b6046f812e492a76f00df494d48397804c9fe9"
 },
 {
  "path": "LICENSE",
  "size": 11358,
  "kind": "git-sha1",
  "hash": "d645695673349e3947e8e5ae42332d0ac3164cd7"
 },
 {
  "path": "NOTICE",
  "size": 1566,
  "kind": "git-sha1",
  "hash": "90dfe832ee14d551e35f35bbd869ef80c6f04e25"
 }
];
for(const pin of pins){
 const f=tree.find(x=>x.path===pin.path&&x.type==='file');
 assert(f,'Missing pinned artifact '+pin.path);assert.equal(f.size,pin.size);
 assert.equal(f.lfs?'sha256':'git-sha1',pin.kind);assert.equal(f.lfs?.oid??f.oid,pin.hash);
}
assert.equal(pins.reduce((n,f)=>n+f.size,0),302898984);
assert.equal(pins.find(f=>f.path.endsWith('.onnx')).hash,weightHash);
const files=pins.filter(f=>!['README.md','LICENSE','NOTICE'].includes(f.path));
const verifiedText=async path=>{
 const pin=pins.find(f=>f.path===path);
 const bytes=Buffer.from(await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/'+path)).arrayBuffer());
 assert.equal(bytes.length,pin.size);const hash=pin.kind==='sha256'?createHash('sha256').update(bytes).digest('hex'):createHash('sha1').update('blob '+bytes.length).update(Buffer.from([0])).update(bytes).digest('hex');assert.equal(hash,pin.hash);
 return bytes.toString('utf8');
};
const card=await verifiedText('README.md');assert(/^license:\s*apache-2\.0\s*$/m.test(card));assert(card.includes(upstream)&&card.includes('v2.7.1')&&card.includes('SECURITY FIX'));
const license=await verifiedText('LICENSE');assert(license.includes('Apache License')&&license.includes('Version 2.0'));
const notice=await verifiedText('NOTICE');assert(notice.includes(upstream));
const config=JSON.parse(await verifiedText('config.json'));
assert.equal(config.model_type,'modernbert');assert(config.architectures?.includes('ModernBertForSequenceClassification'));assert.deepEqual(config.id2label,{'0':'SAFE','1':'INJECTION'});
if(process.argv.includes('--preflight')){console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),metadataGatePassed:true}));process.exit(0);}
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-injection-guard-classification').replaceAll('eg-local-shell-v1','eg-local-shell-v1-injection-guard-classification').replaceAll('SmolLM2 135M Instruct','Prompt Injection Guard (evaluation)').replaceAll('value="smollm2"','value="injection-guard-classification"');
 if(name==='lab.mjs'){assert(content.includes('manifest.files.length!==6'));content=content.replace('manifest.files.length!==6','manifest.files.length!=='+files.length).replace('Apache-2.0 ·','Apache-2.0 model; MIT base · notices pending ·');}
 if(name==='worker.mjs'){
  const generation='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
  assert(content.includes(generation));assert(content.includes('pipeline("text-generation",'));
  content=content.replace('pipeline("text-generation",','pipeline("text-classification",');
  const start=content.indexOf(generation),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(end>start);
  content=content.slice(0,start)+["if(typeof data.prompt!==\"string\"||!data.prompt.trim()||data.prompt.length>400)throw Error(\"Invalid guard input.\");","const out=await pipe(data.prompt,{top_k:null});","if(!Array.isArray(out)||out.length!==2||out.map(x=>x.label).sort().join(\",\")!==\"INJECTION,SAFE\"||out.some(x=>!Number.isFinite(x.score)||x.score<0||x.score>1)||Math.abs(out.reduce((n,x)=>n+x.score,0)-1)>0.001)throw Error(\"Invalid native guard probabilities.\");","const answer=JSON.stringify(out);"].join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);writeFileSync(join(out,'MODEL-LICENSE.txt'),license);writeFileSync(join(out,'MODEL-NOTICE.txt'),notice);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'injection-guard-classification',task:'text-classification',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 model; MIT base declared; notice and runtime distribution review pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,upstreamRevision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
