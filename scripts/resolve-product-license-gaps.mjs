import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {join,resolve} from "node:path";
import {fetchEvidence} from "./fetch-security-evidence.mjs";
const project=process.argv[2];assert(["backend","marketing"].includes(project));
const root=resolve("security-license-evidence",project),inv=JSON.parse(await readFile(join(root,"inventory.json")));
const lock=JSON.parse(await readFile(project==="backend"?"package-lock.json":"marketing/package-lock.json"));
const sha=b=>createHash("sha256").update(b).digest("hex");
const repos={
 "@netlify/dev-utils":"netlify/primitives","@netlify/runtime-utils":"netlify/primitives",
 "@whatwg-node/disposablestack":"ardatan/whatwg-node","@whatwg-node/fetch":"ardatan/whatwg-node",
 "@whatwg-node/node-fetch":"ardatan/whatwg-node","@whatwg-node/promise-helpers":"ardatan/whatwg-node",
 "@whatwg-node/server":"ardatan/whatwg-node","decache":"dwyl/decache","pg-types":"brianc/node-pg-types",
 "@img/sharp-libvips-linux-x64":"lovell/sharp-libvips","@tailwindcss/oxide-wasm32-wasi":"tailwindlabs/tailwindcss",
 "@napi-rs/wasm-runtime":"napi-rs/napi-rs","@tybys/wasm-util":"toyobayashi/wasm-util"
};
const repoId=x=>{const v=typeof x==="string"?x:x?.url;if(typeof v!=="string")return null;return v.replace(/^(?:git\+)?(?:https?:\/\/|git:\/\/)github\.com\//i,"").replace(/\.git$/,"");};
const results=[];
for(const item of inv.archiveEvidence){
 const docs=[];
 for(const n of item.docs){
  const b=await readFile(join(root,"notices",n.sha256));assert.equal(sha(b),n.sha256);
  const text=b.toString("utf8"),fullMit=/permission is hereby granted, free of charge/i.test(text)&&/copyright/i.test(text)&&/the software is provided ["']?as is/i.test(text);
  if(/(?:^|\/)(?:licen[sc]e|notice|copying|copyright|third[-_ ]?party)(?:[._ -].*)?$/i.test(n.archiveMember)||fullMit)docs.push({...n,kind:fullMit?"full-MIT-text-in-archive":"archive-notice"});
 }
 const row={name:item.name,version:item.version,path:item.path,declaredLicense:item.declaredLicense,docs,reviewStatus:"unresolved",source:null};
 const e=lock.packages[item.path];
 if(docs.length){row.reviewStatus="archive-text-present-review-required";}
 else if(e.inBundle){row.reason="Bundled child: no independently locked archive digest; parent archive alone does not prove source revision.";}
 else if(!repos[item.name]){row.reason="No reviewed source repository mapping; archive declaration alone is not a complete notice.";}
 else {
  const metaURL="https://registry.npmjs.org/"+encodeURIComponent(item.name)+"/"+encodeURIComponent(item.version);
  try{
   const m=await (await fetchEvidence(metaURL,{attempts:2})).json();
   assert.equal(m.name,item.name);assert.equal(m.version,item.version);assert.equal(m.dist.integrity,e.integrity);
   assert.equal(repoId(m.repository),repos[item.name]);assert.equal(repoId(item.repository),repos[item.name]);
   if(!/^[a-f0-9]{40}$/.test(m.gitHead||"")){row.reason="Exact registry record has no full source revision.";}
   else{
    const dir=typeof m.repository==="object"?m.repository.directory:null;
    const candidates=dir&&/^[A-Za-z0-9_./-]+$/.test(dir)&&dir.split("/").every(x=>x&&x!=="."&&x!=="..")?[dir+"/LICENSE",dir+"/LICENSE.md","LICENSE","LICENSE.md","LICENSE.txt"]:["LICENSE","LICENSE.md","LICENSE.txt"];
    row.source={repo:repos[item.name],revision:m.gitHead,registryIntegrity:e.integrity,noticeCandidates:[]};
    for(const path of [...new Set(candidates)]){
     const url="https://raw.githubusercontent.com/"+repos[item.name]+"/"+m.gitHead+"/"+path;
     let r;try{r=await fetchEvidence(url,{attempts:2});}catch(error){if(/Publisher HTTP (404|410):/.test(String(error)))continue;throw error;}
     const b=Buffer.from(await r.arrayBuffer());assert(b.length>0&&b.length<=2*1024*1024);
     const digest=sha(b);await writeFile(join(root,"notices",digest),b);
     row.source.noticeCandidates.push({path,url,sha256:digest,size:b.length});
    }
    if(row.source.noticeCandidates.length)row.reviewStatus="source-text-present-review-required";
    else row.reason="No notice found at exact registry-reported revision; no moving-branch fallback.";
   }
  }catch(error){row.reason="Source retrieval or identity verification unavailable; no approval.";}
 }
 results.push(row);
}
assert.equal(results.length,inv.findings.length);
const report={schema:"eg.license-gap-disposition.v1",sourceCommit:inv.sourceCommit,project,results,sourceTextRecovered:results.filter(x=>x.reviewStatus==="source-text-present-review-required").length,archiveTextPresent:results.filter(x=>x.reviewStatus==="archive-text-present-review-required").length,unresolved:results.filter(x=>x.reviewStatus==="unresolved").length,redistributionApproved:false,independentReview:false};
await writeFile(join(root,"gap-disposition.json"),JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify({project,archiveTextPresent:report.archiveTextPresent,sourceTextRecovered:report.sourceTextRecovered,unresolved:report.unresolved,redistributionApproved:false}));
