// QA only. Reuse the exact independently built runtime, never production assets.
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
const model='HuggingFaceTB/SmolLM2-360M-Instruct',revision='c38281e01d0c0b0c36eac2f5bcb5b51fa2e803fc';
const hash='57987a3a24dc34ad2cb5e7e566840ccaece095e35a24ae4fc5b3086c7ddd6918';
const source=resolve('acceptance-smollm2'),out=resolve('acceptance-reviewer-360m');
assert(!existsSync(out),'Reviewer candidate already staged');
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned candidate metadata unavailable: '+res.status);return res;};
const identity=await (await get('https://huggingface.co/api/models/'+model+'/revision/'+revision)).json();
assert.equal(identity.id,model);assert.equal(identity.sha,revision);
const tree=await (await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const files=base.files.map(({path})=>{
 const file=tree.find(f=>f.path===path&&f.type==='file');assert(file,'Missing pinned artifact '+path);
 const kind=file.lfs?'sha256':'git-sha1',digest=file.lfs?.oid??file.oid;
 assert(Number.isSafeInteger(file.size)&&file.size>0&&file.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(digest));
 if(path.endsWith('.onnx')){assert.equal(kind,'sha256');assert.equal(digest,hash);assert(file.size>350000000&&file.size<380000000);}
 return {path,size:file.size,kind,hash:digest};
});
const card=await (await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/license:\s*apache-2\.0/i.test(card),'Pinned card license missing');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 const content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-reviewer-360m').replaceAll('eg-local-shell-v1','eg-local-shell-v1-reviewer-360m').replaceAll('SmolLM2 135M Instruct','SmolLM2 360M Instruct').replaceAll('value="smollm2"','value="reviewer-360m"');
 if(name==='worker.mjs')assert(content.includes('max_new_tokens:48'),'Comparison generation limit changed');
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,candidate:'reviewer-360m',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation'},null,2));
console.log(JSON.stringify({model,revision,weightHash:hash,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,license:'Apache-2.0',productionApproved:false}));
