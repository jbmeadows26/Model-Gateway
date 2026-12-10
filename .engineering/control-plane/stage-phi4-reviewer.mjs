// One bounded distinct-family qualification. No hosted inference, no customer distribution.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {resolve,dirname,sep} from 'node:path';
const root=resolve(process.argv[2]),manifestPath=process.argv[3];
const model='onnx-community/Phi-4-mini-instruct-ONNX-MHA',upstream='microsoft/Phi-4-mini-instruct';
// Resolve only these historical signed commit prefixes; never a mutable main ref.
const get=async(p,ms=30000)=>{const r=await fetch('https://huggingface.co/'+p,{signal:AbortSignal.timeout(ms)});assert(r.ok,'Pinned public artifact HTTP '+r.status);return r;};
const metadata=async(id,prefix)=>{const x=await(await get('api/models/'+id+'/revision/'+prefix)).json();assert.equal(x.id,id);assert.match(x.sha,new RegExp('^'+prefix+'[a-f0-9]{'+(40-prefix.length)+'}$'));assert(!x.private&&!x.gated);return x;};
const m=await metadata(model,'128b67a'),u=await metadata(upstream,'cfbefac'),revision=m.sha,upstreamRevision=u.sha;
assert.equal(u.cardData?.license,'mit');if(m.cardData?.license!==undefined)assert.equal(m.cardData.license,'mit');
const card=await(await get(model+'/resolve/'+revision+'/README.md')).text();
assert(card.includes('https://huggingface.co/'+upstream)&&/ONNX weights/i.test(card),'conversion attribution missing');
const lic=await(await get(upstream+'/resolve/'+upstreamRevision+'/LICENSE')).text();
assert(/MIT License/i.test(lic)&&/Permission is hereby granted/i.test(lic)&&/Microsoft/i.test(lic),'upstream MIT permission missing');
const tree=await(await get('api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
assert(Array.isArray(tree)&&tree.length<500);
const allowed=/^(config|generation_config|tokenizer|tokenizer_config|special_tokens_map|added_tokens|vocab)\.json$|^(merges\.txt|tokenizer\.model|chat_template\.jinja|README\.md|LICENSE(?:\.txt)?|NOTICE(?:\.txt)?)$|^onnx\/model_q4\.onnx(?:_data(?:_\d+)?)?$/;
const files=tree.filter(f=>f.type==='file'&&allowed.test(f.path)).map(f=>({path:f.path,size:f.size,sha256:f.lfs?.oid??null,gitBlob:f.oid}));
assert(files.some(f=>f.path==='config.json')&&files.some(f=>f.path==='tokenizer.json')&&files.some(f=>f.path==='onnx/model_q4.onnx'));
assert(files.filter(f=>f.path.startsWith('onnx/')).length>=2);
assert.equal(new Set(files.map(f=>f.path)).size,files.length);
const bytes=files.reduce((n,f)=>n+f.size,0);
assert(bytes>1_000_000_000&&bytes<4_000_000_000&&files.every(f=>Number.isSafeInteger(f.size)&&f.size>0&&/^[a-f0-9]{40}$/.test(f.gitBlob)&&(!f.sha256||/^[a-f0-9]{64}$/.test(f.sha256))&&(!f.path.startsWith('onnx/')||f.sha256)));
const manifest={model,revision,upstream,upstreamRevision,license:'MIT upstream; conversion attributed; isolated internal evaluation only, redistribution unapproved',licenseSHA256:createHash('sha256').update(lic).digest('hex'),bytes,files,productionApproved:false,redistributionApproved:false};
console.log('PINNED PHI4 REVIEWER INPUTS:',JSON.stringify(manifest));
await writeFile(manifestPath,JSON.stringify(manifest,null,2));
await mkdir(root,{recursive:true});
await writeFile(resolve(root,'UPSTREAM-LICENSE'),lic,{flag:'wx'});
for(const f of files){const dst=resolve(root,f.path);assert(dst.startsWith(root+sep));await mkdir(dirname(dst),{recursive:true});const res=await get(model+'/resolve/'+revision+'/'+f.path,900000);const h=createHash(f.sha256?'sha256':'sha1');if(!f.sha256)h.update('blob '+f.size+'\0');let n=0;await pipeline(Readable.fromWeb(res.body),new Transform({transform(b,e,cb){n+=b.length;if(n>f.size)return cb(Error('oversized artifact'));h.update(b);cb(null,b);}}),createWriteStream(dst,{flags:'wx'}));assert.equal(n,f.size);assert.equal(h.digest('hex'),f.sha256??f.gitBlob);}
const cfg=JSON.parse(await readFile(resolve(root,'config.json'),'utf8'));assert.equal(cfg.model_type,'phi3');assert.equal(cfg.architectures?.[0],'Phi3ForCausalLM');assert(!cfg.auto_map,'remote custom code denied');
console.log('PHI4 MODEL VERIFIED:',JSON.stringify({model,revision,bytes,files:files.length}));
