import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,cp,readdir,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {build} from 'esbuild';
const root='acceptance-gemma4-vision',model='litert-community/gemma-4-E2B-it-litert-lm',revision='cccc664ea93091c52eeb7867ad4e5466357e14f3',file='gemma-4-E2B-it-gpu.litertlm',digest='d3cfec6ae2e027a994e51366d44dbf522ec7531a4a35fbbfcd3e9cc9b927afc1',bytes=2340870772;
const chunkSize=16*1024*1024,version='0.20.1';
const get=async(url,timeout=60000)=>{const r=await fetch(url,{signal:AbortSignal.timeout(timeout)});assert(r.ok,url+' '+r.status);return r;};
const metadata=await(await get('https://huggingface.co/api/models/'+model+'/revision/'+revision)).json();
assert.equal(metadata.id,model);assert.equal(metadata.sha,revision);assert.equal(metadata.cardData?.license,'apache-2.0');
assert(!metadata.gated,'Gated model must not be accessed with shared credentials');
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const artifact=tree.find(f=>f.path===file&&f.type==='file');assert.equal(artifact?.lfs?.oid,digest);assert.equal(artifact?.size,bytes);
const pkg=JSON.parse(await readFile('node_modules/@litert-lm/core/package.json','utf8'));assert.equal(pkg.version,version);assert.equal(pkg.license,'Apache-2.0');
await mkdir(root);await mkdir(root+'/chunks');
await cp('node_modules/@litert-lm/core/wasm',root+'/wasm',{recursive:true});
await build({entryPoints:['tests/gemma4-vision-lab/app.mjs'],bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:root+'/app.mjs'});
await cp('tests/gemma4-vision-lab/index.html',root+'/index.html');await cp('tests/gemma4-vision-lab/sw.js',root+'/sw.js');
await writeFile(root+'/model-card.json',JSON.stringify(metadata,null,2));
const license=await(await get('https://raw.githubusercontent.com/google-ai-edge/LiteRT-LM/v0.20.1/LICENSE')).text();assert(license.includes('Apache License')&&license.includes('Version 2.0'));await writeFile(root+'/runtime-LICENSE.txt',license);
const upstream=await(await get('https://huggingface.co/api/models/google/gemma-4-E2B-it')).json();assert.equal(upstream.cardData?.license,'apache-2.0');await writeFile(root+'/upstream-card.json',JSON.stringify(upstream,null,2));
const res=await get('https://huggingface.co/'+model+'/resolve/'+revision+'/'+file,900000);
const whole=createHash('sha256');let total=0,filled=0;let buffer=Buffer.alloc(chunkSize);const chunks=[];
async function flush(){const part=buffer.subarray(0,filled),path='/chunks/'+chunks.length+'.bin';chunks.push({path,bytes:filled,sha256:createHash('sha256').update(part).digest('hex')});await writeFile(root+path,part);filled=0;}
for await(const data of res.body){whole.update(data);total+=data.length;assert(total<=bytes);let offset=0;while(offset<data.length){const n=Math.min(chunkSize-filled,data.length-offset);buffer.set(data.subarray(offset,offset+n),filled);filled+=n;offset+=n;if(filled===chunkSize)await flush();}}
if(filled)await flush();assert.equal(total,bytes);assert.equal(whole.digest('hex'),digest);
async function walk(dir){const result=[];for(const e of await readdir(root+dir,{withFileTypes:true})){const p=dir+'/'+e.name;if(e.isDirectory())result.push(...await walk(p));else if(e.isFile())result.push(p);}return result;}
const shell=['/','/index.html','/app.mjs','/manifest.json','/shell.json',...await walk('/wasm')];
const runtimeBytes=(await Promise.all(shell.filter(p=>p.startsWith('/wasm/')||p==='/app.mjs').map(p=>stat(root+p)))).reduce((n,s)=>n+s.size,0);
await writeFile(root+'/manifest.json',JSON.stringify({model,revision,file,digest,bytes,chunkSize,chunks,version,runtimeBytes,upstreamRevision:upstream.sha,productionApproved:false,redistributionApproved:false,independentReview:false},null,2));
await writeFile(root+'/shell.json',JSON.stringify(shell));
console.log(JSON.stringify({model,revision,bytes,digest,version,chunks:chunks.length,runtimeBytes,productionApproved:false}));
