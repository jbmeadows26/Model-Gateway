// Official Apache-licensed independent 3B family, pinned CPU q4 graph and data.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {resolve,dirname,sep} from 'node:path';
const root=resolve(process.argv[2]),manifestPath=process.argv[3];
const model='HuggingFaceTB/SmolLM3-3B-ONNX',revision='af50613703fb6f10ffcb21b27ad48edcb8334232',upstream='HuggingFaceTB/SmolLM3-3B';
const weights={'onnx/model_q4.onnx':{size:300023,hash:'bbb931d4f86cd3159af7de66a591b2263acccf80eb938c05dd89fff22baf051d'},'onnx/model_q4.onnx_data':{size:2842501120,hash:'0f0210cbef6a3eea54d19adff2d25e1626bce4ae5f22c34b9bd3067b1417a488'}};
const get=async (p,timeout=30000)=>{const r=await fetch('https://huggingface.co/'+p,{signal:AbortSignal.timeout(timeout)});assert(r.ok,'public model HTTP '+r.status+' for '+p);return r};
const metadata=await(await get('api/models/'+model+'/revision/'+revision)).json();
assert.equal(metadata.id,model);assert.equal(metadata.sha,revision);if(metadata.cardData?.license!==undefined)assert.equal(metadata.cardData.license,'apache-2.0');
const card=await(await get(model+'/resolve/'+revision+'/README.md')).text();
assert(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.test(card),'pinned card front matter absent');
const front=card.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)[1];
assert(/^license:\s*apache-2\.0\s*$/m.test(front),'explicit license absent from pinned card');assert(!metadata.gated&&!metadata.private);
const upstreamRevision='a07cc9a04f16550a088caea529712d1d335b0ac1';
const base=await(await get('api/models/'+upstream+'/revision/'+upstreamRevision)).json();
assert.equal(base.id,upstream);assert.equal(base.sha,upstreamRevision);
if(base.cardData?.license!==undefined)assert.equal(base.cardData.license,'apache-2.0');
const upstreamCard=await(await get(upstream+'/resolve/'+upstreamRevision+'/README.md')).text();
// Both pinned, publisher-authored cards must explicitly declare AND link Apache 2.0.
// A missing standalone LICENSE file cannot be mistaken for a license grant.
function explicitLicense(text){
 const header=text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
 assert(header&&/^license:\s*apache-2\.0\s*$/m.test(header[1]),'explicit Apache license missing');
 const section=text.match(/^## License[ \t]*\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
 assert(section&&/\[Apache 2\.0\]\(https?:\/\/www\.apache\.org\/licenses\/LICENSE-2\.0(?:\.html|\.txt)?\)/i.test(section[1]),'publisher license link missing');
}
explicitLicense(card);explicitLicense(upstreamCard);
const licenseURL='https://www.apache.org/licenses/LICENSE-2.0.txt';
const licenseResponse=await fetch(licenseURL,{redirect:'error',signal:AbortSignal.timeout(30000)});
assert(licenseResponse.ok,'canonical license unavailable');
const lic=await licenseResponse.text();
assert(lic.length>10000&&lic.length<15000&&/Apache License/.test(lic)&&/Version 2\.0, January 2004/.test(lic)&&/END OF TERMS AND CONDITIONS/.test(lic));
const licenseEvidence={source:licenseURL,sha256:createHash('sha256').update(lic).digest('hex'),publisherCards:[model+'@'+revision,upstream+'@'+upstreamRevision]};
const tree=await(await get('api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const files=tree.filter(f=>f.type==='file'&&(/^(config|generation_config|tokenizer|tokenizer_config|special_tokens_map|added_tokens|vocab)\.json$/.test(f.path)||['merges.txt','tokenizer.model','README.md','LICENSE','LICENSE.txt','NOTICE','NOTICE.txt'].includes(f.path)||Object.hasOwn(weights,f.path))).map(f=>({path:f.path,size:f.size,sha256:f.lfs?.oid??null,gitBlob:f.oid}));
assert(files.some(f=>f.path==='config.json')&&files.some(f=>f.path==='tokenizer.json'));
for(const [p,x] of Object.entries(weights)){const f=files.find(f=>f.path===p);assert.equal(f?.sha256,x.hash);assert.equal(f?.size,x.size)}
const bytes=files.reduce((n,f)=>n+f.size,0);assert(bytes<4_000_000_000&&files.every(f=>Number.isSafeInteger(f.size)&&f.size>0&&/^[a-f0-9]{40}$/.test(f.gitBlob)&&(!f.sha256||/^[a-f0-9]{64}$/.test(f.sha256))));
await mkdir(root,{recursive:true});
await writeFile(resolve(root,'UPSTREAM-LICENSE'),lic,{flag:'wx'});
await writeFile(resolve(root,'UPSTREAM-MODEL-CARD.md'),upstreamCard,{flag:'wx'});
for(const f of files){
 assert(!f.path.split('/').includes('..'));const dst=resolve(root,f.path);assert(dst.startsWith(root+sep));await mkdir(dirname(dst),{recursive:true});
 const r=await get(model+'/resolve/'+revision+'/'+f.path,900000);
 const h=createHash(f.sha256?'sha256':'sha1');if(!f.sha256)h.update('blob '+f.size+'\0');
 let n=0;await pipeline(Readable.fromWeb(r.body),new Transform({transform(buf,enc,cb){n+=buf.length;if(n>f.size)return cb(Error('oversized artifact'));h.update(buf);cb(null,buf);}}),createWriteStream(dst,{flags:'wx'}));
 assert.equal(n,f.size);assert.equal(h.digest('hex'),f.sha256??f.gitBlob);
}
const manifest={model,revision,upstream,upstreamRevision:base.sha,license:'Apache-2.0',licenseEvidence,bytes,files,productionApproved:false,redistributionApproved:false};
await writeFile(manifestPath,JSON.stringify(manifest,null,2));console.log('PINNED CPU REVIEWER STAGED:',JSON.stringify(manifest));
