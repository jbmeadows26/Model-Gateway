import assert from "node:assert/strict";
import {readFile,readdir,writeFile,mkdir,unlink} from "node:fs/promises";
import {join,relative,resolve} from "node:path";
import {createHash} from "node:crypto";
const root=resolve("marketing/out"),evidence=resolve("security-license-evidence");
const digest=b=>createHash("sha256").update(b).digest("hex");
async function files(dir){const out=[];for(const e of await readdir(dir,{withFileTypes:true})){assert(!e.isSymbolicLink());const p=join(dir,e.name);if(e.isDirectory())out.push(...await files(p));else if(e.isFile())out.push(p);}return out;}
function sourceNames(map){assert.equal(map.version,3);if(Array.isArray(map.sections))return map.sections.flatMap(s=>{assert(s.map&&!s.url,"External indexed map prohibited");return sourceNames(s.map);});assert(Array.isArray(map.sources)&&map.sources.every(x=>typeof x==="string"));return map.sources;}
const original=await files(root),records=[],removedMaps=[];
for(const p of original.filter(p=>/\.(?:js|mjs|css)$/i.test(p))){
 const b=await readFile(p),text=b.toString("utf8");
 // Source-map directives must be terminal comments referring to a sibling map.
 // Remove the directive only; preserve every generated executable/style byte.
 const re=/(?:\r?\n)?(?:\/\/[#@]\s*sourceMappingURL=([^\s]+)|\/\*[#@]\s*sourceMappingURL=([^\s*]+)\s*\*\/)\s*$/;
 const m=text.match(re);const sources=[];let mapSha256=null,reason=null,body=b;
 if(m){
  const url=m[1]??m[2];assert(!url.includes("/")&&!url.includes("\\")&&!url.includes("..")&&url.endsWith(".map"),"Unexpected source-map URL");
  const mapPath=join(p,"..",url);assert(original.includes(mapPath),"Referenced map missing");
  const mb=await readFile(mapPath);mapSha256=digest(mb);
  sources.push(...sourceNames(JSON.parse(mb)));
  body=Buffer.from(text.slice(0,m.index));await writeFile(p,body);
 }else reason="No terminal source-map directive emitted";
 assert(!/sourceMappingURL\s*=\s*data:/i.test(body.toString("utf8")),"Inline map must never be served");
 records.push({path:relative(root,p),sha256:digest(body),originalSha256:digest(b),mapSha256,sources:[...new Set(sources)].sort(),reason});
}
for(const p of original.filter(p=>p.endsWith(".map"))){removedMaps.push({path:relative(root,p),sha256:digest(await readFile(p))});await unlink(p);}
assert(!(await files(root)).some(p=>p.endsWith(".map")));
const mapped=records.filter(r=>r.mapSha256&&r.sources.length),unmapped=records.filter(r=>!r.mapSha256||!r.sources.length);
const names=["client-only","@tailwindcss/oxide-wasm32-wasi","@napi-rs/wasm-runtime","@tybys/wasm-util"];
const mentions=names.map(name=>({name,observations:mapped.flatMap(r=>r.sources.filter(s=>s.includes(name)).map(s=>({chunk:r.path,source:s})))}));
await mkdir(evidence,{recursive:true});
await writeFile(join(evidence,"private-bundle-mapping.json"),JSON.stringify({schema:"eg.private-bundle-mapping.v1",records,removedMaps,mentions,mapped:mapped.length,unmapped:unmapped.length,completeSourceMapping:unmapped.length===0&&mapped.length>0,scope:"Exact map-enabled isolated marketing export, source identifiers only; generated or unmapped chunks may contain other components",redistributionApproved:false},null,2)+"\n");
console.log(JSON.stringify({mapped:mapped.length,unmapped:unmapped.length,removedMaps:removedMaps.length,mentions:mentions.map(x=>({name:x.name,count:x.observations.length})),redistributionApproved:false}));
