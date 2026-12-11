// QA only. Reuse the exact independently built runtime, never production assets.
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {totalmem} from 'node:os';
assert.equal(process.env.GATEWAY_HIGH_MEMORY_EVALUATION,'1','Explicit high-memory QA opt-in required');
const cgroup='/sys/fs/cgroup/memory.max';
const limit=existsSync(cgroup)?Number(readFileSync(cgroup,'utf8').trim()):Infinity;
const memory=Math.min(totalmem(),Number.isFinite(limit)&&limit>0?limit:Infinity);
assert(memory>=6*1024**3,'High-memory candidate needs a QA host with at least 6 GiB reported capacity; not a physical-device recommendation');
const model='Xenova/TinyLlama-1.1B-Chat-v1.0',revision='051fa7637a9043acf3ac9fdb8a5270cf22b071f5';
const hash='0109955fadcc839cb6c4ffd7ab3818cbc078d13a5c20ed6373a24cba333b20ca';
const source=resolve('acceptance-smollm2'),out=resolve('acceptance-reviewer-tinyllama');
assert(!existsSync(out),'Reviewer candidate already staged');
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned candidate metadata unavailable: '+res.status);return res;};
const identity=await (await get('https://huggingface.co/api/models/'+model+'/revision/'+revision)).json();
assert.equal(identity.id,model);assert.equal(identity.sha,revision);
const tree=await (await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const files=base.files.map(({path:basePath})=>{
 const path=basePath==='onnx/model_quantized.onnx'?'onnx/model_q4.onnx':basePath;
 const file=tree.find(f=>f.path===path&&f.type==='file');assert(file,'Missing pinned artifact '+path);
 const kind=file.lfs?'sha256':'git-sha1',digest=file.lfs?.oid??file.oid;
 assert(Number.isSafeInteger(file.size)&&file.size>0&&file.size<1000000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(digest));
 if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(digest,hash);assert(file.size>900000000&&file.size<930000000);}
 return {path,size:file.size,kind,hash:digest};
});
const card=await (await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
const upstream='TinyLlama/TinyLlama-1.1B-Chat-v1.0',upstreamRevision='fe8a4ea1ffedaf415f4da2f062534de366a451e6';
assert(card.includes('https://huggingface.co/'+upstream),'Missing conversion lineage');
const upstreamCard=await (await get('https://huggingface.co/'+upstream+'/resolve/'+upstreamRevision+'/README.md')).text();
assert(/license:\s*apache-2\.0/i.test(upstreamCard),'Pinned upstream license declaration missing');
assert(files.reduce((n,f)=>n+f.size,0)<1000000000,'Total high-memory model package exceeds bound');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-reviewer-tinyllama').replaceAll('eg-local-shell-v1','eg-local-shell-v1-reviewer-tinyllama').replaceAll('SmolLM2 135M Instruct','TinyLlama 1.1B · high-memory evaluation only').replaceAll('value="smollm2"','value="reviewer-tinyllama"');
 if(name==='lab.mjs'){
  assert(content.includes('async function init(){'));
  content=content.replace('async function init(){','async function init(){\n if(!["127.0.0.1","localhost","[::1]"].includes(location.hostname)||((navigator.deviceMemory??Infinity)<=4))throw Error("High-memory candidate is restricted to opted-in local QA; insufficient or unauthorized device.");');
  content=content.replace('Apache-2.0 · ','Upstream Apache-2.0; conversion clearance pending · high-memory evaluation only · ');
 }
 if(name==='worker.mjs'){
  assert(content.includes('max_new_tokens:48')&&content.includes('dtype:"q8"'),'Pinned runtime settings drifted');
  content=content.replace('dtype:"q8"','dtype:"q4"').replace('if(running)return;running=true;','if(running)return;running=true;');
  content=content.replace('let pipe;','let pipe;\n if(!["127.0.0.1","localhost","[::1]"].includes(self.location.hostname)){self.postMessage({type:"error",message:"Local evaluation only."});running=false;return;}');
 }
 writeFileSync(target,content);
}
// Scope the larger cache ceiling to this generated QA-only copy, never shared source.
const cacheFile=join(out,'model-cache.js'),cacheSource=readFileSync(cacheFile,'utf8');
assert.equal(cacheSource.split('size>=700000000').length,2,'Low-memory cache guard drifted');
const weightSize=files.find(f=>f.path==='onnx/model_q4.onnx').size;
writeFileSync(cacheFile,cacheSource.replace('size>=700000000','size>='+String(weightSize+1)));
writeFileSync(join(out,'MODEL-UPSTREAM-CARD.md'),upstreamCard);
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,candidate:'reviewer-tinyllama',productionApproved:false,redistributionApproved:false,distributionMode:'localhost-high-memory-evaluation-only',license:'Apache-2.0 (upstream declaration; conversion clearance pending)',upstream,upstreamRevision,weightHash:hash,quantization:'q4',hostReportedBytes:memory},null,2));
console.log(JSON.stringify({model,revision,weightHash:hash,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,license:'Apache-2.0 (upstream declaration; conversion clearance pending)',hostReportedBytes:memory,productionApproved:false}));
