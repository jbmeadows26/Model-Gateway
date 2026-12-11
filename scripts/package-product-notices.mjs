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
for(const [name,b] of files)await writeFile(join(dest,name),b,{flag:"wx"});
const inv={schema:"eg.preview-product-notices.v1",sourceCommit:execFileSync("git",["-c","safe.directory="+process.cwd(),"rev-parse","HEAD"],{encoding:"utf8"}).trim(),records,scope:"candidate client-framework and compiled-component notices; complete distribution mapping pending",redistributionApproved:false,independentReview:false};
await writeFile(join(dest,"inventory.json"),JSON.stringify(inv,null,2)+"\n");
const links=records.map(r=>'<li><a href="./'+r.file+'">'+esc(r.owner+" — "+r.source)+'</a></li>').join("");
await writeFile(join(dest,"index.html"),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Third-party notices</title><main><h1>Third-party notices</h1><p>Candidate framework and compiled-component notices. Full redistribution review is pending.</p><ul>'+links+'</ul><p><a href="./inventory.json">Notice inventory</a></p><p><a href="/local-lab/notices/index.html">Local model and runtime notices</a></p><p><a href="/workspace">Return to workspace</a></p></main></html>');
console.log("Packaged "+records.length+" candidate framework notice references ("+files.size+" unique files); approval remains false.");
