import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {fetchEvidence} from "./fetch-security-evidence.mjs";
import {createHash} from "node:crypto";
import {readFile,readdir,lstat,mkdir,writeFile,realpath} from "node:fs/promises";
import {resolve,join,relative,sep} from "node:path";
const sha=b=>createHash("sha256").update(b).digest("hex");
const project=process.argv[2];
assert(["backend","marketing"].includes(project),"Explicit product project required");
const root=resolve(project==="backend"?".":"marketing"),out=resolve("security-license-evidence",project);
await mkdir(join(out,"notices"),{recursive:true});
const lockBytes=await readFile(join(root,"package-lock.json")),lock=JSON.parse(lockBytes);
assert.equal(sha(lockBytes),project==="backend"?"d6600b70dcee038f0472c578e15052192afb765f4abb677883f3e6c1a9335d20":"01314d672589d47c291ea79fb58ffff463ae8f9f4447884912363ff1f630c36c");
const records=[],findings=[],noticePattern=/^(?:licen[sc]e|notice|copying|copyright|third[-_ ]?party|authors|attribution)(?:[._ -].*)?$/i;
const within=(base,p)=>p.startsWith(base+sep);
async function saveNotice(path,owner){
 const st=await lstat(path);if(!st.isFile()||st.isSymbolicLink()||st.size>16*1024*1024)return null;
 const b=await readFile(path),hash=sha(b);await writeFile(join(out,"notices",hash),b);
 return {owner,path:relative(root,path),sha256:hash,size:b.length};
}
async function collect(dir,owner,depth=0){
 const result=[];
 for(const e of await readdir(dir,{withFileTypes:true})){
  if(e.isSymbolicLink())continue;
  const p=join(dir,e.name);
  if(e.isFile()&&noticePattern.test(e.name)){const n=await saveNotice(p,owner);if(n)result.push(n);}
  else if(e.isDirectory()&&depth<2&&/^(?:licenses?|notices?|legal|docs?)$/i.test(e.name))result.push(...await collect(p,owner,depth+1));
 }
 return result;
}
for(const [p,entry] of Object.entries(lock.packages)){
 if(!p)continue;
 assert(p.startsWith("node_modules/")&&p.split("/").every(x=>x!==".."&&x!=="."&&!x.includes("\\"))&&!entry.link);
 const dir=resolve(root,p);assert(within(root,dir));
 let pkg;
 try{assert(within(root,await realpath(dir)));pkg=JSON.parse(await readFile(join(dir,"package.json")));}
 catch(e){if(e.code!=="ENOENT")throw e;assert(entry.optional||entry.devOptional,"Missing mandatory package "+p);records.push({path:p,version:entry.version,lockLicense:entry.license??null,installed:false,optional:true,reason:"not installed on this build platform",os:entry.os??null,cpu:entry.cpu??null,libc:entry.libc??null});continue;}
 assert.equal(pkg.version,entry.version,"Installed version drift: "+p);
 const declared=typeof pkg.license==="string"?pkg.license:null;
 const notices=await collect(dir,p);
 const row={path:p,name:pkg.name,version:pkg.version,lockLicense:entry.license??null,declaredLicense:declared,installed:true,dev:entry.dev===true,optional:entry.optional===true,bundled:entry.inBundle===true,notices,distribution:"requires actual output mapping"};
 records.push(row);
 if(!declared||!entry.license||declared!==entry.license||!notices.length||!/^(?:MIT|Apache-2.0|ISC|0BSD|BSD-[23]-Clause)$/.test(declared))findings.push({path:p,name:pkg.name,license:declared,lockLicense:entry.license??null,noticeCount:notices.length,reason:!declared||!entry.license?"missing license declaration":declared!==entry.license?"license metadata mismatch":!notices.length?"no matching notice file found":"license terms need review"});
}
assert.equal(records.length,project==="backend"?71:118);
// Next.js ships precompiled dependencies that are not separate npm lock entries.
// Enumerate actual nested package metadata and notice files; do not infer they
// are all included in the exported client or that the list exhausts its bundles.
const compiled=[];
if(project==="marketing"){
 const base=join(root,"node_modules/next/dist/compiled");
 async function walk(dir){
  for(const e of await readdir(dir,{withFileTypes:true})){
   if(e.isSymbolicLink())continue;const p=join(dir,e.name);
   if(e.isDirectory())await walk(p);
   else if(e.isFile()&&(noticePattern.test(e.name)||e.name==="package.json")){
    if(e.name==="package.json"){const v=JSON.parse(await readFile(p));compiled.push({path:relative(root,p),name:v.name??null,version:v.version??null,license:typeof v.license==="string"?v.license:null});}
    else {const n=await saveNotice(p,"next/dist/compiled");if(n)compiled.push(n);}
   }
  }
 }
 await walk(base);
}
// Resolve the checked-out commit, never GitHub's synthetic merge SHA.
const sourceCommit=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
assert.match(sourceCommit,/^[a-f0-9]{40}$/);
if(process.env.EG_EXPECTED_HEAD)assert.equal(sourceCommit,process.env.EG_EXPECTED_HEAD,"Checkout identity mismatch");
const temp=await mkdtemp(join(tmpdir(),"eg-license-archives-")),archiveEvidence=[],archives=new Map();
try{
 for(const finding of findings){
  const row=records.find(r=>r.path===finding.path);
  let archivePath=row.path,entry=lock.packages[archivePath],prefix="package/";
  // Bundled packages must be evidenced from their exact containing archive,
  // not a separately published version with no independent lock digest.
  while(entry.inBundle){
   const at=archivePath.lastIndexOf("/node_modules/");
   assert(at>0,"Bundled package has no locked parent");
   prefix="package/"+row.path.slice(at+1)+"/";
   archivePath=archivePath.slice(0,at);
   entry=lock.packages[archivePath];assert(entry,"Missing bundled parent");
  }
  assert.match(entry.integrity,/^sha512-[A-Za-z0-9+/]+={0,2}$/);
  const url=new URL(entry.resolved);assert.equal(url.origin,"https://registry.npmjs.org");assert.equal(url.username+url.password+url.search+url.hash,"");
  let archive=archives.get(archivePath);
  if(!archive){
   const response=await fetchEvidence(url,{attempts:2});
   const reader=response.body.getReader(),chunks=[];let total=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;assert(total<=128*1024*1024,"Archive size cap");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
   const bytes=Buffer.concat(chunks);assert.equal("sha512-"+createHash("sha512").update(bytes).digest("base64"),entry.integrity,"Locked tarball digest mismatch");
   const file=join(temp,String(archives.size)+".tgz");await writeFile(file,bytes);
   const names=execFileSync("tar",["-tzf",file],{encoding:"utf8",maxBuffer:8*1024*1024,timeout:30000}).split("\n").filter(Boolean);
   archive={file,names,sha256:sha(bytes)};archives.set(archivePath,archive);
  }
  const read=path=>{assert(archive.names.filter(n=>n===path).length===1,"Ambiguous archive member");return execFileSync("tar",["-xOzf",archive.file,"--",path],{maxBuffer:16*1024*1024,timeout:30000});};
  const pkg=JSON.parse(read(prefix+"package.json"));assert.equal(pkg.name,row.name);assert.equal(pkg.version,row.version);
  const docs=[];
  for(const path of archive.names.filter(n=>n.startsWith(prefix)&&!n.endsWith("/"))){
   const name=path.slice(prefix.length);
   if(name.includes("/node_modules/")||name.startsWith("node_modules/")||name.split("/").some(x=>x===".."||x==="."))continue;
   const parts=name.split("/");
   if(parts.length>4||!(/^(?:readme|licen[sc]e|notice|copying|copyright|third[-_ ]?party|authors|attribution)(?:[._ -].*)?$/i.test(parts.at(-1))))continue;
   if(parts.length>1&&!parts.slice(0,-1).some(x=>/^(?:licenses?|notices?|legal|docs?)$/i.test(x)))continue;
   const b=read(path),digest=sha(b);await writeFile(join(out,"notices",digest),b);
   docs.push({archiveMember:path,sha256:digest,size:b.length});
  }
  archiveEvidence.push({path:row.path,name:row.name,version:row.version,archivePath,archiveSha256:archive.sha256,lockIntegrity:entry.integrity,declaredLicense:pkg.license??null,repository:pkg.repository??null,docs,requiresHumanReview:true});
 }
 assert.equal(archiveEvidence.length,findings.length);
}finally{await rm(temp,{recursive:true,force:true});}
const result={schema:"eg.product-license-inventory.v1",sourceCommit,workflowEventSha:process.env.GITHUB_SHA??null,archiveEvidence,project,platform:process.platform,arch:process.arch,lockSha256:sha(lockBytes),locked:records.length,installed:records.filter(r=>r.installed).length,findings,records,compiled,redistributionApproved:false,outputMappingVerified:false,independentReview:false};
await writeFile(join(out,"inventory.json"),JSON.stringify(result,null,2)+"\n");
console.log(JSON.stringify({project,locked:result.locked,installed:result.installed,reviewFindings:findings.length,compiledEvidence:compiled.length,verifiedFlaggedArchives:archiveEvidence.length,sourceCommit,redistributionApproved:false}));
