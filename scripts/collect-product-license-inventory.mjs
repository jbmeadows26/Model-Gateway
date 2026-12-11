import assert from "node:assert/strict";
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
const result={schema:"eg.product-license-inventory.v1",sourceCommit:process.env.GITHUB_SHA??null,project,platform:process.platform,arch:process.arch,lockSha256:sha(lockBytes),locked:records.length,installed:records.filter(r=>r.installed).length,findings,records,compiled,redistributionApproved:false,outputMappingVerified:false,independentReview:false};
await writeFile(join(out,"inventory.json"),JSON.stringify(result,null,2)+"\n");
console.log(JSON.stringify({project,locked:result.locked,installed:result.installed,reviewFindings:findings.length,compiledEvidence:compiled.length,redistributionApproved:false}));
