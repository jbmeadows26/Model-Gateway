import assert from "node:assert/strict";
import {readFile,readdir,lstat,mkdir,writeFile,realpath} from "node:fs/promises";
import {createHash} from "node:crypto";
import {join,resolve,relative,sep} from "node:path";
import {execFileSync} from "node:child_process";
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
for(const name of ["next","react","react-dom","scheduler","@swc/helpers"]){
 const dir=join(root,"node_modules",name),pkg=JSON.parse(await readFile(join(dir,"package.json")));
 assert.equal(pkg.version,lock.packages["node_modules/"+name].version);
 const before=records.length;
 for(const e of await readdir(dir,{withFileTypes:true}))if(e.isFile()&&pattern.test(e.name))await add(join(dir,e.name),name+"@"+pkg.version);
 assert(records.length>before,"Direct client framework notice absent: "+name);
}
assert.equal(lock.packages["node_modules/@swc/helpers"].version,"0.5.24");
assert(records.some(r=>r.owner==="@swc/helpers@0.5.24"&&r.sha256==="d96eba1f1881334d50ffc144276dfa98e147a415e7c591ecdfcb81680361dc91"),"Mapped SWC helper notice missing or changed");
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
// Reuse exact publisher notice bytes verified in artifact 16489144707; no network or installs during notice packaging.
assert.equal(next,"16.5.1","Review polyfill source and dependency versions when Next changes");
const polyfillComponents=[
  {
    "name": "core-js",
    "version": "3.38.1",
    "member": "LICENSE",
    "sha256": "51aff0fa92ac49e01ce6ba0fed992b0a34f8afe15203dd5f38c43f9e88b0167b",
    "archiveIntegrity": "sha512-OP35aUorbU3Zvlx7pjsFdu1rGNnD4pgw/CWoYzRY3t2EzoVT7shKHY1dlAy3f41cGIO7ZDPQimhGFTlEYkG/Hw==",
    "sourceBlob": "761cc945d028ea066ac01e71c4422b0a152127ee"
  },
  {
    "name": "object-assign",
    "version": "4.1.1",
    "member": "license",
    "sha256": "6fb9754611c20f6649f68805e8c990e83261f29316e29de9e6cedae607b8634c",
    "archiveIntegrity": "sha512-rJgTQnkUnH1sFw8yT6VSU3zD3sWmu6sZhIseY8VX+GRu3P6F7Fu+JNDoXfklElbLJSnc3FUQHVe4cU5hj+BcUg==",
    "sourceBlob": "654d0bfe943437d43242325b1fbcff5f400d84ee"
  },
  {
    "name": "whatwg-fetch",
    "version": "3.0.0",
    "member": "LICENSE",
    "sha256": "05a4adff1d99954f18ed2ef89d47b4567cdba599635ddbe9393a95b9d48b2643",
    "archiveIntegrity": "sha512-9GSJUgz1D4MfyKU7KRqwOjXCXTqWdFNvEr7eUBYchQiVc744mqK/MzXPNR2WsPkmkOa4ywfg8C2n8h+13Bey1Q==",
    "sourceBlob": null
  }
];
for(const p of polyfillComponents){
 const source=resolve("licenses/next-polyfill",p.name+"-"+p.version+".txt");
 const b=await readFile(source);assert.equal(hash(b),p.sha256,"Pinned notice mismatch: "+p.name);
 if(p.sourceBlob)assert.equal(createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex"),p.sourceBlob);
 const file=p.sha256+".txt";files.set(file,b);
 records.push({owner:p.name+"@"+p.version+" (Next nomodule polyfill)",source:"https://registry.npmjs.org/"+p.name+"/-/"+p.name+"-"+p.version+".tgz#package/"+p.member,sha256:p.sha256,file,size:b.length,publisherArchiveIntegrity:p.archiveIntegrity,sourceNoticeBlob:p.sourceBlob,polyfillSourceRevision:"22ab07987c4de8e903097dd651c3a8ee99816a2a",verifiedArtifact:16489144707});
}
// Include the full exact Neon publisher notice in the release's public notices as well as both functions.
const neonNotice=await readFile(resolve("licenses/neon/serverless-1.0.2.txt"));
const neonSha=hash(neonNotice);
assert.equal(neonSha,"52d77cad9a5d509fed860399f75f0798b24d27c49be5616f8ff15a42bd98c249");
const neonLock=JSON.parse(await readFile(resolve("package-lock.json")));
assert.equal(neonLock.packages["node_modules/@neondatabase/serverless"].version,"1.0.2");
const neonFile=neonSha+".txt";files.set(neonFile,neonNotice);
records.push({owner:"@neondatabase/serverless@1.0.2",source:"licenses/neon/serverless-1.0.2.txt",sha256:neonSha,file:neonFile,size:neonNotice.length,publisherArchiveIntegrity:neonLock.packages["node_modules/@neondatabase/serverless"].integrity});
// Preserve original source notices cited by the Next 16.5.1 ES-module polyfill.
// These are source-attribution notices; remaining copied snippets require review.
const modulePolyfillNotices=[
  {
    "name": "fromentries",
    "repo": "feross/fromentries",
    "revision": "29b52a850bb3a47c390937631c2638edf3443942",
    "blob": "c7e6852752b72edbf0eb6b2adef53f0863ae5876"
  },
  {
    "name": "tc39-object-from-entries",
    "repo": "tc39/proposal-object-from-entries",
    "revision": "e4837799c1586a07c101570b27997497e5290c22",
    "blob": "6e78ec9749e6eba9f8ca521bfa8f19c5ba707537"
  }
];
for(const n of modulePolyfillNotices){
 const b=await readFile(resolve("licenses/next-polyfill",n.name+".txt"));
 assert.equal(createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex"),n.blob,"Original source notice changed: "+n.name);
 const sha=hash(b),file=sha+".txt";files.set(file,b);
 records.push({owner:n.name+" (Next ES-module polyfill source)",source:"https://github.com/"+n.repo+"/blob/"+n.revision+"/LICENSE",sha256:sha,file,size:b.length,sourceNoticeBlob:n.blob,polyfillSourceRevision:"22ab07987c4de8e903097dd651c3a8ee99816a2a"});
}
const bundledNeon=JSON.parse(await readFile(resolve("licenses/neon/bundled/inventory.json")));
assert.equal(bundledNeon.publisherRevision,"2c51902827a043df0646caf6a5ed8d812e7fb9b6");
const carrier=await readFile(resolve("backend/neon-store.mjs"));
for(const p of bundledNeon.components){
 if(!p.notice)continue;
 const n=p.notice,b=await readFile(resolve("licenses/neon/bundled",n.file));
 assert.equal(hash(b),n.sha256,"Bundled Neon notice changed: "+p.name);
 const opening=Buffer.from("/* BEGIN NEON BUNDLED NOTICE "+n.sha256+"\n"),closing=Buffer.from("END NEON BUNDLED NOTICE "+n.sha256+" */\n");
 const at=carrier.indexOf(opening);assert(at>=0);
 const end=carrier.indexOf(closing,at+opening.length);assert(end>at);
 assert.deepEqual(carrier.subarray(at+opening.length,end),b,"Function notice carrier mismatch: "+p.name);
 files.set(n.file,b);
 records.push({owner:p.name+"@"+p.version+" (Neon bundled candidate)",source:p.url+"#"+n.member,sha256:n.sha256,file:n.file,size:b.length,publisherArchiveIntegrity:p.integrity,publisherRevision:bundledNeon.publisherRevision,verifiedArtifact:n.verifiedArtifact??16491421458,sourceMemberSha256:n.sourceMemberSha256??null,sourceByteOffset:n.sourceByteOffset??null,sourceByteLength:n.sourceByteLength??null,review:p.review});
}
for(const [name,b] of files)await writeFile(join(dest,name),b,{flag:"wx"});
const git=(()=>{try{return execFileSync("git",["-c","safe.directory="+process.cwd(),"rev-parse","HEAD"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim();}catch{return null;}})();
const sourceCommit=git??process.env.VERCEL_GIT_COMMIT_SHA;assert.match(sourceCommit??"",/^[a-f0-9]{40}$/);if(git&&process.env.VERCEL_GIT_COMMIT_SHA)assert.equal(git,process.env.VERCEL_GIT_COMMIT_SHA);
const inv={schema:"eg.preview-product-notices.v1",sourceCommit,records,scope:"candidate client-framework and compiled-component notices; complete distribution mapping pending",redistributionApproved:false,independentReview:false};
await writeFile(join(dest,"inventory.json"),JSON.stringify(inv,null,2)+"\n");
const links=records.map(r=>'<li><a href="./'+r.file+'">'+esc(r.owner+" — "+r.source)+'</a></li>').join("");
await writeFile(join(dest,"index.html"),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Third-party notices</title><main><h1>Third-party notices</h1><p>Candidate framework and compiled-component notices. Full redistribution review is pending.</p><ul>'+links+'</ul><p><a href="./inventory.json">Notice inventory</a></p>'+(process.env.GATEWAY_LOCAL_LAB_PREVIEW==="1"?'<p><a href="/local-lab/notices/index.html">Local model and runtime notices</a></p>':"")+'<p><a href="/workspace">Return to workspace</a></p></main></html>');
console.log("Packaged "+records.length+" candidate framework notice references ("+files.size+" unique files); approval remains false.");
