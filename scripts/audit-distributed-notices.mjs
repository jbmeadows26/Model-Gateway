import assert from "node:assert/strict";
import {readFile,readdir,lstat,mkdir,writeFile} from "node:fs/promises";
import {join,relative,resolve} from "node:path";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {execFileSync} from "node:child_process";
const root=resolve("vercel-public"),dest=join(root,"third-party-notices");
const productionStatic=process.argv.includes("--production-static");
assert(process.argv.slice(2).every(x=>x==="--production-static"),"Unknown audit mode");
const digest=b=>createHash("sha256").update(b).digest("hex");
const inv=JSON.parse(await readFile(join(dest,"inventory.json")));
const sourceCommit=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();assert.equal(inv.sourceCommit,sourceCommit);
assert.equal(inv.redistributionApproved,false);
const files=[],served=new Map();
async function walk(dir){
 for(const e of await readdir(dir,{withFileTypes:true})){
  const path=join(dir,e.name);assert(!e.isSymbolicLink());
  if(e.isDirectory())await walk(path);
  else if(e.isFile()){
   const b=await readFile(path),name=relative(root,path),row={path:name,sha256:digest(b),size:b.length,kind:name.startsWith("local-lab/")?"local-runtime":name.startsWith("_next/")?"framework-generated":name.startsWith("third-party-notices/")?"notice":"public-asset"};
   if(/\.(?:js|mjs|css)$/.test(name)&&b.length<20*1024*1024){
    const content=b.toString("utf8");row.hasLicenseComment=/@license|SPDX-License-Identifier|\/\*!/i.test(content);row.sourceMapReference=/sourceMappingURL=/.test(content);
   }
   files.push(row);
   if(name==="workspace.html"||name.startsWith("third-party-notices/"))served.set("/"+name,b);
  }
 }
}
await walk(root);assert(files.some(x=>x.kind==="framework-generated"&&x.path.endsWith(".js")));if(productionStatic){assert(!files.some(x=>x.kind==="local-runtime"),"Local preview assets leaked into normal release");assert(!files.some(x=>x.path.endsWith(".map")||x.sourceMapReference),"Source map leaked into normal release");}else assert(files.some(x=>x.kind==="local-runtime"&&x.path.endsWith(".wasm")));
const html=served.get("/workspace.html").toString("utf8");assert(html.includes('href="/third-party-notices/index.html"'));
const page=served.get("/third-party-notices/index.html").toString("utf8");
if(productionStatic)assert(!page.includes("/local-lab/"),"Invalid local-preview notice link in normal release");
for(const n of inv.records){assert(page.includes('href="./'+n.file+'"'));assert.equal(digest(served.get("/third-party-notices/"+n.file)),n.sha256);}
const server=createServer((req,res)=>{const b=served.get(req.url);if(!b){res.writeHead(404).end();return;}res.setHeader("Content-Type",req.url.endsWith(".html")?"text/html":"text/plain");res.end(b);});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
try{
 const base="http://127.0.0.1:"+server.address().port;
 for(const [path,b] of served){const r=await fetch(base+path);assert.equal(r.status,200);assert.equal(digest(Buffer.from(await r.arrayBuffer())),digest(b));}
}finally{server.close();}
await mkdir("security-license-evidence",{recursive:true});
await writeFile("security-license-evidence/distribution-inventory.json",JSON.stringify({schema:"eg.distribution-inventory.v1",sourceCommit,mode:productionStatic?"normal-static-release":"isolated-local-preview",files,noticeReferences:inv.records.length,noticeDeliveryVerified:true,transformedBundleComponentMappingVerified:false,serverlessPackageMappingVerified:false,redistributionApproved:false,independentReview:false},null,2)+"\n");
console.log(JSON.stringify({assets:files.length,noticeReferences:inv.records.length,servedFiles:served.size,redistributionApproved:false}));
