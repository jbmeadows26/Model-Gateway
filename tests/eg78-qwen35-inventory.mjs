import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {assertBackendArtifact} from './eg78-qwen35-backend-policy.mjs';
const model='litert-community/Qwen3.5-0.8B',revision='7c656dc9e84b135df6b702e54fbe14a05c67abb8',original='Qwen3.5-0.8B_mixed48_h1024.litertlm';
const e={scope:'EG78 Qwen3.5 compatibility inventory',head:process.env.GITHUB_SHA,nativeInference:false,productionApproved:false,source:{model,revision},inventories:{},disposition:'TEST_BLOCKED'};
const get=async u=>{const r=await fetch(u,{signal:AbortSignal.timeout(45000)});assert(r.ok,'Metadata fetch failed '+r.status+' '+u);return r;};
try{
 for(const ref of [revision,'web']){
  try{
   const m=await (await get('https://huggingface.co/api/models/'+model+'/revision/'+ref)).json();
   assert.equal(m.id,model);assert(/^[a-f0-9]{40}$/.test(m.sha));if(ref===revision)assert.equal(m.sha,revision);
   assert.equal(m.cardData?.license,'apache-2.0');assert(!m.gated);
   const tree=await (await get('https://huggingface.co/api/models/'+model+'/tree/'+m.sha+'?recursive=true&expand=false')).json();
   const card=tree.find(x=>x.path==='README.md'&&x.type==='file');assert(card&&card.size<1000000);
   const bytes=Buffer.from(await(await get('https://huggingface.co/'+model+'/resolve/'+m.sha+'/README.md')).arrayBuffer());assert.equal(bytes.length,card.size);assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),card.oid);
   const files=tree.filter(x=>x.type==='file'&&x.path.endsWith('.litertlm')).map(x=>({path:x.path,size:x.size,digest:x.lfs?.oid,eligible:['GPU','GPU_ARTISAN'].filter(b=>{try{return assertBackendArtifact(x.path,b)}catch{return false}})}));
   e.inventories[ref]={sha:m.sha,cardDigest:card.oid,card:bytes.toString('utf8'),files};
   if(ref===revision){const f=files.find(x=>x.path===original);assert.equal(f?.size,486539264);assert.equal(f?.digest,'61c65dbcaa86461184df1b60a82941c5d3e65fb535411d1b2192ccf222e98b35');}
  }catch(err){if(ref===revision)throw err;e.inventories[ref]={error:String(err)};}
 }
 e.disposition='METADATA_READY_FOR_REVIEW';e.note='Suffix compatibility only; no browser support or native qualification implied. No weights downloaded.';
 console.log(JSON.stringify(e));
}catch(err){e.error=String(err.stack??err);throw err;}
finally{await writeFile('eg78-qwen35-compatibility.json',JSON.stringify(e,null,2));}
