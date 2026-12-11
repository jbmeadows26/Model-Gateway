import assert from "node:assert/strict";
import {readFile,readdir,lstat,mkdir,writeFile,realpath,mkdtemp,rm} from "node:fs/promises";
import {createHash} from "node:crypto";
import {join,resolve,relative,sep} from "node:path";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
const root=resolve("marketing"),output=resolve("vercel-public"),dest=join(output,"third-party-notices");
const hash=b=>createHash("sha256").update(b).digest("hex");
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const lock=JSON.parse(await readFile(join(root,"package-lock.json")));
const records=[],files=new Map();
await mkdir(dest);
async function add(path,owner){
 const s=await lstat(path);assert(s.isFile()&&!s.isSymbolicLink()&&s.size<=16*1024*1024);
 const b=await readFile(path),sha=hash(b),name=sha+".txt";
 files.set(name,b);records.push({owner,source:relative(root,path),sha256:sha,file:name,size:b.length});
}
const pattern=/^(?:licen[sc]e|notice|copying|copyright|third[-_ ]?party)(?:[._ -].*)?$/i;
for(const name of ["next","react","react-dom","scheduler"]){
 const dir=join(root,"node_modules",name),pkg=JSON.parse(await readFile(join(dir,"package.json")));
 assert.equal(pkg.version,lock.packages["node_modules/"+name].version);
 const before=records.length;
 for(const e of await readdir(dir,{withFileTypes:true}))if(e.isFile()&&pattern.test(e.name))await add(join(dir,e.name),name+"@"+pkg.version);
 assert(records.length>before,"Direct client framework notice absent: "+name);
}
const next=lock.packages["node_modules/next"].version;
async function walk(dir){
 for(const e of await readdir(dir,{withFileTypes:true})){
  if(e.isSymbolicLink())continue;
  const p=join(dir,e.name);
  if(e.isDirectory())await walk(p);
  else if(e.isFile()&&pattern.test(e.name))await add(p,"next@"+next+" compiled component");
 }
}
await walk(join(root,"node_modules/next/dist/compiled"));
// The exact Next 16.5.1 nomodule polyfill imports these three packages.
// Source: Next revision 22ab07987c4de8e903097dd651c3a8ee99816a2a,
// packages/next-polyfill-nomodule/{package.json,src/index.js}.
// Its generated chunk matches dist/build/polyfills/polyfill-nomodule.js byte for byte.
// Obtain the original release notices without installing any dependency.
assert.equal(next,"16.5.1","Review polyfill source and dependency versions when Next changes");
const polyfillComponents=[
 {name:"core-js",version:"3.38.1",expectedLicenseBlob:"761cc945d028ea066ac01e71c4422b0a152127ee"},
 {name:"object-assign",version:"4.1.1",expectedLicenseBlob:"654d0bfe943437d43242325b1fbcff5f400d84ee"},
 {name:"whatwg-fetch",version:"3.0.0"}
];
const scratch=await mkdtemp(join(tmpdir(),"eg-polyfill-notices-"));
try{
 for(const p of polyfillComponents){
  const spec=p.name+"@"+p.version;
  const meta=JSON.parse(execFileSync("npm",["view",spec,"--json","--registry=https://registry.npmjs.org"],{encoding:"utf8",maxBuffer:4*1024*1024,timeout:90000}));
  assert.equal(meta.name,p.name);assert.equal(meta.version,p.version);
  assert.match(meta.dist.integrity,/^sha512-[A-Za-z0-9+/=]+$/);
  assert.equal(new URL(meta.dist.tarball).origin,"https://registry.npmjs.org");
  const [pack]=JSON.parse(execFileSync("npm",["pack",spec,"--ignore-scripts","--json","--registry=https://registry.npmjs.org","--pack-destination",scratch],{encoding:"utf8",maxBuffer:8*1024*1024,timeout:120000}));
  assert.equal(pack.name,p.name);assert.equal(pack.version,p.version);
  assert.equal(pack.integrity,meta.dist.integrity);
  assert.match(pack.filename,/^[A-Za-z0-9._-]+\.tgz$/);
  const archive=join(scratch,pack.filename),bytes=await readFile(archive);
  assert.equal("sha512-"+createHash("sha512").update(bytes).digest("base64"),meta.dist.integrity);
  const entries=execFileSync("tar",["-tzf",archive],{encoding:"utf8",maxBuffer:8*1024*1024}).trim().split("\n");
  const candidates=entries.filter(e=>/^package\/(?:licen[sc]e|copying|notice)(?:\.(?:md|txt))?$/i.test(e));
  assert(candidates.length>0,"Missing publisher notice: "+spec);
  for(const entry of candidates){
   assert.equal(entries.filter(e=>e===entry).length,1);
   const b=execFileSync("tar",["-xOzf",archive,entry],{maxBuffer:2*1024*1024});
   assert(b.length>100);
   const t=b.toString("utf8");
   assert(/copyright/i.test(t)&&/permission is hereby granted/i.test(t),"Review non-MIT notice: "+spec);
   const blob=createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex");
   if(p.expectedLicenseBlob)assert.equal(blob,p.expectedLicenseBlob,"Publisher/source notice mismatch: "+spec);
   const sha=hash(b),name=sha+".txt";
   files.set(name,b);records.push({owner:spec+" (Next nomodule polyfill)",source:meta.dist.tarball+"#"+entry,sha256:sha,file:name,size:b.length,publisherArchiveIntegrity:meta.dist.integrity,sourceNoticeBlob:p.expectedLicenseBlob??null,polyfillSourceRevision:"22ab07987c4de8e903097dd651c3a8ee99816a2a"});
  }
 }
}finally{await rm(scratch,{recursive:true,force:true});}
for(const [name,b] of files)await writeFile(join(dest,name),b,{flag:"wx"});
const inv={schema:"eg.preview-product-notices.v1",sourceCommit:execFileSync("git",["-c","safe.directory="+process.cwd(),"rev-parse","HEAD"],{encoding:"utf8"}).trim(),records,scope:"candidate client-framework and compiled-component notices; complete distribution mapping pending",redistributionApproved:false,independentReview:false};
await writeFile(join(dest,"inventory.json"),JSON.stringify(inv,null,2)+"\n");
const links=records.map(r=>'<li><a href="./'+r.file+'">'+esc(r.owner+" — "+r.source)+'</a></li>').join("");
await writeFile(join(dest,"index.html"),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Third-party notices</title><main><h1>Third-party notices</h1><p>Candidate framework and compiled-component notices. Full redistribution review is pending.</p><ul>'+links+'</ul><p><a href="./inventory.json">Notice inventory</a></p><p><a href="/local-lab/notices/index.html">Local model and runtime notices</a></p><p><a href="/workspace">Return to workspace</a></p></main></html>');
console.log("Packaged "+records.length+" candidate framework notice references ("+files.size+" unique files); approval remains false.");
