import assert from "node:assert/strict";
import {readFile,readdir,writeFile,mkdir} from "node:fs/promises";
import {resolve,relative,dirname,join,posix} from "node:path";
import {builtinModules} from "node:module";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
const root=process.cwd(),sha=b=>createHash("sha256").update(b).digest("hex");
const sourceCommit=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
assert.match(sourceCommit,/^[a-f0-9]{40}$/);
if(process.env.EG_EXPECTED_HEAD)assert.equal(sourceCommit,process.env.EG_EXPECTED_HEAD);
const lock=JSON.parse(await readFile("package-lock.json")),marketing=JSON.parse(await readFile("marketing/package-lock.json"));
const builtins=new Set(builtinModules.flatMap(n=>[n,"node:"+n]));
function lockedResolve(lock,parent,name){
 let d=parent;
 for(;;){
  const p=(d?d+"/":"")+"node_modules/"+name;
  if(lock.packages[p])return p;
  if(!d)break;
  const i=d.lastIndexOf("/node_modules/");
  d=i<0?"":d.slice(0,i);
 }
 throw Error("Unresolved lock edge: "+parent+" -> "+name);
}
function closure(lock,roots){
 const found=new Set(),todo=roots.map(n=>lockedResolve(lock,"",n));
 while(todo.length){
  const p=todo.pop();if(found.has(p))continue;found.add(p);
  const e=lock.packages[p];
  for(const [n] of Object.entries({...e.dependencies,...e.optionalDependencies,...e.peerDependencies})){
   try{todo.push(lockedResolve(lock,p,n));}
   catch(error){if(!e.peerDependenciesMeta?.[n]?.optional&&!Object.hasOwn(e.optionalDependencies??{},n))throw error;}
  }
 }
 return [...found].sort();
}
async function trace(entries){
 const seen=new Map(),external=new Set(),todo=[...entries],unparsed=[];
 while(todo.length){
  const p=todo.pop();if(seen.has(p))continue;
  // The backend deliberately shares the workspace's pure orchestration modules.
  // Admit only the reviewed shared paths, not arbitrary repository traversal.
  assert(/^(?:api|backend|netlify)\/[^\0]+\.mjs$/.test(p)||["site/fact-check/orchestrator.mjs","site/fact-check/engine.mjs"].includes(p),"Unexpected traced source path: "+p);
  const b=await readFile(p),s=b.toString("utf8");
  seen.set(p,sha(b));
  // All current entry modules use literal ESM imports. Flag dynamic imports or
  // require usage for manual examination rather than assuming absence.
  if(/\b(?:import\s*\(|require\s*\(|createRequire\b)/.test(s))unparsed.push(p);
  const imports=[...s.matchAll(/^\s*(?:import|export)\s+[^\n;]*?\bfrom\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm)].map(m=>m[1]??m[2]);
  for(const n of imports){
   if(n.startsWith(".")){const q=posix.normalize(posix.join(posix.dirname(p),n));todo.push(q);}
   else if(!builtins.has(n))external.add(n.startsWith("@")?n.split("/").slice(0,2).join("/"):n.split("/")[0]);
  }
 }
 return {entries,sourceFiles:[...seen].map(([path,sha256])=>({path,sha256})),external:[...external].sort(),unparsed,lockedClosure:closure(lock,[...external]),scope:"static literal import and lock dependency graph, not final serverless packaging proof"};
}
const vercel=await trace(["api/gateway/[...path].mjs","api/gateway/dispatch.mjs"]),netlify=await trace(["netlify/functions/gateway.mjs"]);
assert(vercel.external.includes("@neondatabase/serverless"));
assert(netlify.external.includes("@netlify/blobs"));
const backendGaps=["@netlify/dev-utils","@netlify/runtime-utils","callsite","decache"].map(name=>{
 const p=lockedResolve(lock,"",name);
 return {name,version:lock.packages[p].version,path:p,inVercelClosure:vercel.lockedClosure.includes(p),inNetlifyClosure:netlify.lockedClosure.includes(p),licenseResolved:false};
});
const dist=JSON.parse(await readFile("security-license-evidence/distribution-inventory.json"));
assert.equal(dist.sourceCommit,sourceCommit);
const marketingGaps=Object.entries(marketing.packages).filter(([p])=>/node_modules\/(?:@tailwindcss\/oxide-wasm32-wasi|@napi-rs\/wasm-runtime|@tybys\/wasm-util|client-only)$/.test(p)).map(([path,e])=>({path,version:e.version,dev:e.dev===true,optional:e.optional===true,bundled:e.inBundle===true,licenseResolved:false}));
const publicNative=dist.files.filter(r=>r.kind!=="local-runtime"&&/\.(?:node|wasm|dll|so|dylib)$/i.test(r.path));
const nextFiles=dist.files.filter(r=>r.kind==="framework-generated");
const sourceMaps=nextFiles.filter(r=>r.path.endsWith(".map")).map(r=>r.path);
const mapMentions=[];
for(const p of sourceMaps){
 const m=JSON.parse(await readFile(join("vercel-public",p)));
 for(const s of m.sources??[])if(marketingGaps.some(x=>s.includes(x.path.split("node_modules/").at(-1))))mapMentions.push({map:p,source:s});
}
const report={schema:"eg.license-scope.v1",sourceCommit,vercel,netlify,backendGaps,marketingGaps,publicNative,sourceMaps,mapMentions,limits:["Lock reachability does not certify final serverless bundle inclusion or exclusion.","Build dependency flags and absent standalone WASM files do not establish absence from transformed JavaScript.","Unresolved licenses remain open."],distributionMappingVerified:false,redistributionApproved:false};
await mkdir("security-license-evidence",{recursive:true});await writeFile("security-license-evidence/license-scope.json",JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify({vercelRoots:vercel.external,netlifyRoots:netlify.external,vercelSourceFiles:vercel.sourceFiles.length,vercelUnparsed:vercel.unparsed,netlifyUnparsed:netlify.unparsed,backendGaps,marketingGaps,publicNativeAssets:publicNative.length,sourceMaps:sourceMaps.length,redistributionApproved:false}));
