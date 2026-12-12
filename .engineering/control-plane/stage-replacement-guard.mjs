// Stage one owner-authorized replacement guard candidate at its exact publisher revision.
// No model inference or repository credentials in this network-enabled process.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {resolve,dirname,sep} from 'node:path';
const root=resolve(process.argv[2]),manifestPath=process.argv[3];
const standard=['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json'];
const specs=[
 {key:'guard',model:'Horizon-Labs/prompt-injection-guard-base',revision:'ada120c45cc8b32ef3e692b84f9cb3810bb3ed89',license:'apache-2.0',upstream:'jhu-clsp/mmBERT-base',upstreamRevision:'c5955035435e2bf121cde7f3c8863ef52ff35d82',upstreamLicense:'mit',weight:'onnx/model_quantized.onnx',limit:800000000,files:[...standard,'LICENSE','NOTICE','SHA256SUMS']}
];
const get=async(path,ms=30000)=>{const r=await fetch('https://huggingface.co/'+path,{signal:AbortSignal.timeout(ms)});assert(r.ok,'Pinned public artifact HTTP '+r.status);return r;};
const meta=async(id,rev)=>{const m=await(await get('api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);assert(!m.private&&!m.gated);return m;};
const records=[];
for(const s of specs){
 const m=await meta(s.model,s.revision);if(s.license)assert.equal(m.cardData?.license,s.license);
 if(s.upstream){const u=await meta(s.upstream,s.upstreamRevision);assert.equal(u.cardData?.license,s.upstreamLicense);}
 const tree=await(await get('api/models/'+s.model+'/tree/'+s.revision+'?recursive=true&expand=false')).json();assert(Array.isArray(tree)&&tree.length<500);
 const files=[...s.files,'README.md',s.weight].map(path=>{
  const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
  const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
  assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<s.limit);
  assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
  if(path===s.weight){assert.equal(kind,'sha256');assert.notEqual(hash,'5e4511b71f5010358ea714c3dd829187f3c11f3dbbf7f59bf5746b74ed804ef7','refuse identical rejected weights');s.hash=hash;}
  return {path,size:f.size,kind,hash,localPath:path===s.weight&&s.alias?s.alias:path};
 });
 assert(files.reduce((a,f)=>a+f.size,0)<s.limit);
 const dir=resolve(root,s.key);assert(dir.startsWith(root+sep));await mkdir(dir,{recursive:true});
 for(const f of files){
  const dest=resolve(dir,f.localPath);assert(dest.startsWith(dir+sep));await mkdir(dirname(dest),{recursive:true});
  const res=await get(s.model+'/resolve/'+s.revision+'/'+f.path,180000);
  const h=createHash(f.kind==='sha256'?'sha256':'sha1');if(f.kind==='git-sha1')h.update('blob '+f.size+'\0');
  let n=0;await pipeline(Readable.fromWeb(res.body),new Transform({transform(b,e,cb){n+=b.length;if(n>f.size)return cb(Error('oversized artifact'));h.update(b);cb(null,b);}}),createWriteStream(dest,{flags:'wx'}));assert.equal(n,f.size);assert.equal(h.digest('hex'),f.hash);
 }
 // Cross-check publisher's regenerated checksum manifest against pinned LFS metadata.
 const sums=await readFile(resolve(dir,'SHA256SUMS'),'utf8');
 for(const f of files.filter(f=>f.path!=='SHA256SUMS'&&f.path!=='README.md')){
  const line=sums.split(/\r?\n/).map(l=>l.match(/^([a-f0-9]{64})\s+\*?(?:\.\/)?(.+)$/)).find(m=>m&&m[2]===f.path);
  if(f.path===s.weight)assert(line,'missing publisher weight checksum');
  if(line){const bytes=await readFile(resolve(dir,f.localPath));assert.equal(createHash('sha256').update(bytes).digest('hex'),line[1],'publisher checksum '+f.path);}
 }
 const cfg=JSON.parse(await readFile(resolve(dir,'config.json'),'utf8'));assert(!cfg.auto_map,'remote code denied');
 const card=await readFile(resolve(dir,'README.md'),'utf8');if(s.upstream)assert(card.includes(s.upstream),'missing upstream attribution');
 if(s.key==='entailment')assert.deepEqual(cfg.id2label,{'0':'contradiction','1':'entailment','2':'neutral'});
 if(s.key==='guard')assert.deepEqual(cfg.id2label,{'0':'SAFE','1':'INJECTION'});
 records.push({...s,files,bytes:files.reduce((n,f)=>n+f.size,0)});
 console.log('COMPOSITE PIN VERIFIED:',JSON.stringify({key:s.key,model:s.model,revision:s.revision,weightSha256:s.hash,bytes:records.at(-1).bytes}));
}
await writeFile(manifestPath,JSON.stringify({schema:1,records,productionApproved:false,redistributionApproved:false},null,2));
