// Stage only already-qualified portfolio checkpoints, at the exact original pins.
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
 {key:'general',model:'HuggingFaceTB/SmolLM2-135M-Instruct',revision:'12fd25f77366fa6b3b4b768ec3050bf629380bac',license:'apache-2.0',weight:'onnx/model_quantized.onnx',hash:'ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39',limit:200000000,files:[...standard,'generation_config.json']},
 {key:'retrieval',model:'Xenova/bge-small-en-v1.5',revision:'ea104dacec62c0de699686887e3f920caeb4f3e3',upstream:'BAAI/bge-small-en-v1.5',upstreamRevision:'5c38ec7c405ec4b44b94cc5a9bb96e735b38267a',upstreamLicense:'mit',weight:'onnx/model_quantized.onnx',hash:'6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4',limit:50000000,files:[...standard,'vocab.txt']},
 {key:'entailment',model:'cross-encoder/nli-deberta-v3-xsmall',revision:'a150876415327c80daeff35ca6f68f5ed8cf5c24',license:'apache-2.0',upstream:'microsoft/deberta-v3-xsmall',upstreamRevision:'4b419818330868dff6a60ad3e6b1c730f8b8c0c6',upstreamLicense:'mit',weight:'onnx/model_qint8_arm64.onnx',alias:'onnx/model_quantized.onnx',hash:'ef41fe8474f6070373f97fbe8362461d55108f387723280fcdb64f8015133db2',limit:105000000,files:[...standard,'added_tokens.json','spm.model']},
 {key:'guard',model:'Horizon-Labs/prompt-injection-guard-small',revision:'b8913c48ad49cc55f5bd021410ea9af57583d937',license:'apache-2.0',upstream:'jhu-clsp/mmBERT-small',upstreamRevision:'abc32620dd4f6ab06f5fbe905dc25f310618e09f',upstreamLicense:'mit',weight:'onnx/model_quantized.onnx',hash:'5e4511b71f5010358ea714c3dd829187f3c11f3dbbf7f59bf5746b74ed804ef7',limit:303000000,files:[...standard,'LICENSE','NOTICE']}
];
const get=async(path,ms=30000)=>{const r=await fetch('https://huggingface.co/'+path,{signal:AbortSignal.timeout(ms)});assert(r.ok,'Pinned public artifact HTTP '+r.status);return r;};
const meta=async(id,rev)=>{const m=await(await get('api/models/'+id+'/revision/'+rev)).json();assert.equal(m.id,id);assert.equal(m.sha,rev);assert(!m.private&&!m.gated);return m;};
const mode=process.argv[4];
assert(mode===undefined||mode==='guard-entailment','unrecognized staging scope');
const records=[];
for(const s of specs.filter(s=>mode===undefined||['guard','entailment'].includes(s.key))){
 const m=await meta(s.model,s.revision);if(s.license)assert.equal(m.cardData?.license,s.license);
 if(s.upstream){const u=await meta(s.upstream,s.upstreamRevision);assert.equal(u.cardData?.license,s.upstreamLicense);}
 const tree=await(await get('api/models/'+s.model+'/tree/'+s.revision+'?recursive=true&expand=false')).json();assert(Array.isArray(tree)&&tree.length<500);
 const files=[...s.files,'README.md',s.weight].map(path=>{
  const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
  const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
  assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<s.limit);
  assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
  if(path===s.weight){assert.equal(kind,'sha256');assert.equal(hash,s.hash);}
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
 const cfg=JSON.parse(await readFile(resolve(dir,'config.json'),'utf8'));assert(!cfg.auto_map,'remote code denied');
 const card=await readFile(resolve(dir,'README.md'),'utf8');if(s.upstream)assert(card.includes(s.upstream),'missing upstream attribution');
 if(s.key==='entailment')assert.deepEqual(cfg.id2label,{'0':'contradiction','1':'entailment','2':'neutral'});
 if(s.key==='guard')assert.deepEqual(cfg.id2label,{'0':'SAFE','1':'INJECTION'});
 records.push({...s,files,bytes:files.reduce((n,f)=>n+f.size,0)});
 console.log('COMPOSITE PIN VERIFIED:',JSON.stringify({key:s.key,model:s.model,revision:s.revision,weightSha256:s.hash,bytes:records.at(-1).bytes}));
}
await writeFile(manifestPath,JSON.stringify({schema:1,records,productionApproved:false,redistributionApproved:false},null,2));
