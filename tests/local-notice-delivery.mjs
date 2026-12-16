import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {resolve,join} from "node:path";
const root=resolve(process.argv[2]||".local-lab-build"),noticeRoot=join(root,"notices");
const inv=JSON.parse(await readFile(join(noticeRoot,"inventory.json"),"utf8"));
const expected=[{file:"SmolLM2-MODEL-CARD.md",sha256:inv.model.cardSha256},...inv.model.modelNotices,...inv.packages.flatMap(p=>p.notices)];
const served=new Map([["/index.html",await readFile(join(root,"index.html"))],["/notices/index.html",await readFile(join(noticeRoot,"index.html"))],["/notices/inventory.json",await readFile(join(noticeRoot,"inventory.json"))]]);
for(const n of expected)served.set("/notices/"+n.file,await readFile(join(noticeRoot,n.file)));
const server=createServer((req,res)=>{const b=served.get(req.url);if(!b){res.writeHead(404).end();return;}res.setHeader("Content-Type",req.url.endsWith(".html")?"text/html":"text/plain");res.end(b);});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
try{
 const base="http://127.0.0.1:"+server.address().port;
 const home=await(await fetch(base+"/index.html")).text();assert(home.includes('href="./notices/index.html"'));
 const page=await(await fetch(base+"/notices/index.html")).text();
 for(const n of expected){
  assert(page.includes('href="./'+n.file+'"'),"Missing user-facing notice link");
  const res=await fetch(base+"/notices/"+n.file);assert.equal(res.status,200);
  assert.equal(createHash("sha256").update(Buffer.from(await res.arrayBuffer())).digest("hex"),n.sha256);
 }
 assert(page.includes('href="./inventory.json"'));assert.equal(inv.releaseApproved,false);
 console.log("PASS: user-facing links and exact served notice bytes; isolated HTTP build only");
}finally{server.close();}
