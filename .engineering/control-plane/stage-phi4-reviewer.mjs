// One bounded distinct-family qualification. No hosted inference, no customer distribution.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {resolve,dirname,sep} from 'node:path';
const root=resolve(process.argv[2]),manifestPath=process.argv[3];
const model='onnx-community/Phi-4-mini-instruct-ONNX',upstream='microsoft/Phi-4-mini-instruct';
// Use the published split Q4 conversion at an immutable commit, not the oversized MHA graph.
const get=async(p,ms=30000)=>{const r=await fetch('https://huggingface.co/'+p,{signal:AbortSignal.timeout(ms)});assert(r.ok,'Pinned public artifact HTTP '+r.status);return r;};
const metadata=async(id,prefix)=>{const x=await(await get('api/models/'+id+'/revision/'+prefix)).json();assert.equal(x.id,id);assert.match(x.sha,new RegExp('^'+prefix+'[a-f0-9]{'+(40-prefix.length)+'}$'));assert(!x.private&&!x.gated);return x;};
const m=await metadata(model,'e61f45fc5fabba2aee31ff85ba4cf99219b4bf28'),u=await metadata(upstream,'cfbefac'),revision=m.sha,upstreamRevision=u.sha;
assert.equal(u.cardData?.license,'mit');if(m.cardData?.license!==undefined)assert.equal(m.cardData.license,'mit');
const card=await(await get(model+'/resolve/'+revision+'/README.md')).text();
// This exact publisher card is YAML metadata, not narrative prose.
// Require an explicit single base_model identity in both the pinned card and model API.
assert(/^---\r?\nbase_model:\r?\n[ \t]*-[ \t]+microsoft\/Phi-4-mini-instruct\r?\n---\s*$/.test(card),'pinned base_model attribution missing');
const declaredBase=Array.isArray(m.cardData?.base_model)?m.cardData.base_model:[m.cardData?.base_model];
assert.deepEqual(declaredBase,[upstream],'API base_model attribution mismatch');
const cardDigest=createHash('sha1').update('blob '+Buffer.byteLength(card)+'\0').update(card).digest('hex');
const lic=await(await get(upstream+'/resolve/'+upstreamRevision+'/LICENSE')).text();
assert(/MIT License/i.test(lic)&&/Permission is hereby granted/i.test(lic)&&/Microsoft/i.test(lic),'upstream MIT permission missing');
const tree=await(await get('api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
assert(Array.isArray(tree)&&tree.length<500);
assert.equal(tree.find(f=>f.path==='README.md'&&f.type==='file')?.oid,cardDigest,'pinned attribution card blob mismatch');
const allowed=/^(config|generation_config|tokenizer|tokenizer_config|special_tokens_map|added_tokens|vocab)\.json$|^(merges\.txt|tokenizer\.model|chat_template\.jinja|README\.md|LICENSE(?:\.txt)?|NOTICE(?:\.txt)?)$|^onnx\/model_q4\.onnx(?:_data(?:_\d+)?)?$/;
const files=tree.filter(f=>f.type==='file'&&allowed.test(f.path)).map(f=>({path:f.path,size:f.size,sha256:f.lfs?.oid??null,gitBlob:f.oid}));
assert(files.some(f=>f.path==='config.json')&&files.some(f=>f.path==='tokenizer.json')&&files.some(f=>f.path==='onnx/model_q4.onnx'));
const weights={'onnx/model_q4.onnx':'6bf600a41ee8503ee1a7ed572ba72888067eeaee6bd2200ae42d484fd86eedcb','onnx/model_q4.onnx_data':'205a7f6a8a254ab8bf1bc1698fe740ec797e2ec64e5a792c650fe717b7554968','onnx/model_q4.onnx_data_1':'4e83ac7f6aa03d7d92c1785e92c3c62e9419ec5d740a7f411608d48ecdf00ecf'};
assert.equal(files.filter(f=>f.path.startsWith('onnx/')).length,3);
for(const [path,digest] of Object.entries(weights)){const f=files.find(x=>x.path===path);assert.equal(f?.sha256,digest);assert(f.size<2147483648,'individual external data must fit signed 32-bit limit');}
console.log('PHI4 STAGING INVENTORY:',JSON.stringify({model,revision,files}));
assert.equal(new Set(files.map(f=>f.path)).size,files.length);
const bytes=files.reduce((n,f)=>n+f.size,0);
assert(bytes>1_000_000_000&&bytes<4_000_000_000&&files.every(f=>Number.isSafeInteger(f.size)&&f.size>0&&/^[a-f0-9]{40}$/.test(f.gitBlob)&&(!f.sha256||/^[a-f0-9]{64}$/.test(f.sha256))&&(!f.path.startsWith('onnx/')||f.sha256)));
const manifest={model,revision,upstream,upstreamRevision,license:'MIT upstream; conversion attributed; isolated internal evaluation only, redistribution unapproved',licenseSHA256:createHash('sha256').update(lic).digest('hex'),conversionLicenseDeclared:m.cardData?.license??null,attribution:{baseModel:upstream,cardGitBlob:cardDigest},bytes,files,productionApproved:false,redistributionApproved:false};
console.log('PINNED PHI4 REVIEWER INPUTS:',JSON.stringify(manifest));
await writeFile(manifestPath,JSON.stringify(manifest,null,2));
await mkdir(root,{recursive:true});
await writeFile(resolve(root,'UPSTREAM-LICENSE'),lic,{flag:'wx'});
for(const f of files){const dst=resolve(root,f.path);assert(dst.startsWith(root+sep));await mkdir(dirname(dst),{recursive:true});const res=await get(model+'/resolve/'+revision+'/'+f.path,900000);const h=createHash(f.sha256?'sha256':'sha1');if(!f.sha256)h.update('blob '+f.size+'\0');let n=0;await pipeline(Readable.fromWeb(res.body),new Transform({transform(b,e,cb){n+=b.length;if(n>f.size)return cb(Error('oversized artifact'));h.update(b);cb(null,b);}}),createWriteStream(dst,{flags:'wx'}));assert.equal(n,f.size);assert.equal(h.digest('hex'),f.sha256??f.gitBlob);}
const cfg=JSON.parse(await readFile(resolve(root,'config.json'),'utf8'));assert.equal(cfg.model_type,'phi3');assert.equal(cfg.architectures?.[0],'Phi3ForCausalLM');assert(!cfg.auto_map,'remote custom code denied');assert.equal(cfg['transformers.js_config']?.use_external_data_format?.['model_q4.onnx'],2);
console.log('PHI4 MODEL VERIFIED:',JSON.stringify({model,revision,bytes,files:files.length}));
