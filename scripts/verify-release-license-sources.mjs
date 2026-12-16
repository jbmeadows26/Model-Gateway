import assert from "node:assert/strict";
import {readFile,readdir,writeFile,mkdir,lstat} from "node:fs/promises";
import {join,resolve,relative} from "node:path";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {fetchEvidence} from "./fetch-security-evidence.mjs";
const out=resolve("security-license-evidence/release-source"),project=process.argv[2];
assert(["backend","marketing"].includes(project));await mkdir(out,{recursive:true});
const sha=b=>createHash("sha256").update(b).digest("hex"),gitHash=b=>createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex");
async function get(repo,revision,path,blob){const b=Buffer.from(await(await fetchEvidence("https://raw.githubusercontent.com/"+repo+"/"+revision+"/"+path,{attempts:2})).arrayBuffer());assert(b.length<=4*1024*1024);assert.equal(gitHash(b),blob);return b;}
const results=[];
if(project==="backend"){
 const root=resolve("node_modules/callsite"),revision="8d3927995821596148e77f4af049ab38b03d1b99";
 const pins={"index.js":"d3ee6f8cf382e17e1f19c833bdb26c34fc382012","Readme.md":"0dbd16ade58538b308f208e1fa5abce2aa85af30"};
 for(const [path,blob] of Object.entries(pins)){const b=await get("tj/callsite",revision,path,blob);assert.deepEqual(b,await readFile(join(root,path)));await writeFile(join(out,"callsite-"+path),b);}
 assert.equal(JSON.parse(await readFile(join(root,"package.json"))).version,"1.0.0");
 results.push({name:"callsite",version:"1.0.0",revision,pins,archiveSourceBytesMatch:true,fullNoticePresent:false,status:"exact source confirmed; full copyright and permission notice remains unresolved"});
}else{
 const lock=JSON.parse(await readFile("marketing/package-lock.json"));
 const entries=[
 {name:"@tailwindcss/oxide-wasm32-wasi",version:"4.3.5",repo:"tailwindlabs/tailwindcss",revision:"9b2c925c19aae46ff4f9cf54a2fa6d2dbac7fa19",packagePath:"crates/node/npm/wasm32-wasi/package.json",packageBlob:"1385ed72ccbe2feff3ea1140648f432eea1cd397",licenseBlob:"d6a82290738a9f78946cbcb4594535d6984086dd",installed:"node_modules/@tailwindcss/oxide-wasm32-wasi"},
 {name:"@napi-rs/wasm-runtime",version:"1.2.2",repo:"napi-rs/napi-rs",revision:"5b344c367eeed81d1917f7c4d8e65b1adc16de12",packagePath:"wasm-runtime/package.json",packageBlob:"1d9b41c7fe912167574bfc76220c968a8fc2043d",licenseBlob:"7fe7e35eff46457f65a4e30a717fada632de9e03",installed:"node_modules/@tailwindcss/oxide-wasm32-wasi/node_modules/@napi-rs/wasm-runtime"}
 ];
 for(const e of entries){
  const p=await get(e.repo,e.revision,e.packagePath,e.packageBlob),l=await get(e.repo,e.revision,"LICENSE",e.licenseBlob),meta=JSON.parse(p);
  assert.equal(meta.name,e.name);assert.equal(meta.version,e.version);assert.equal(lock.packages[e.installed].version,e.version);
  const local=JSON.parse(await readFile(join("marketing",e.installed,"package.json")));assert.equal(local.name,e.name);assert.equal(local.version,e.version);
  await writeFile(join(out,e.name.replace(/[^a-z0-9]/gi,"_")+"-LICENSE"),l);
  results.push({...e,declaredLicense:local.license,licenseSha256:sha(l),status:"release-matched source notice recovered; source-to-binary and bundled notice coverage need review"});
 }
 // A byte-for-byte comparison to the reviewed Next release's vendored marker
 // establishes what this installed package does; it does not assign copyright.
 const marker=resolve("marketing/node_modules/client-only"),vendored=resolve("marketing/node_modules/next/dist/compiled/client-only");
 const pins={"error.js":"2e0083d083ce452069106117a5643254bad84eaa","index.js":"e69de29bb2d1d6434b8b29ae775ad8c2e48c5391"};
 const observations=[];
 for(const [path,blob] of Object.entries(pins)){
  const b=await get("vercel/next.js","22ab07987c4de8e903097dd651c3a8ee99816a2a","packages/next/src/compiled/client-only/"+path,blob);
  const own=await readFile(join(marker,path)),vendor=await readFile(join(vendored,path));observations.push({path,sourceHash:blob,installedMatches:own.equals(b),vendoredMatches:vendor.equals(b),bytes:own.length});
 }
 results.push({name:"client-only",version:"0.0.1",observations,status:"marker source comparison only; authentic standalone copyright notice remains unresolved"});
}
await writeFile(join(out,project+".json"),JSON.stringify({project,sourceCommit:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),results,redistributionApproved:false},null,2)+"\n");console.log(JSON.stringify({project,results:results.map(x=>({name:x.name,status:x.status})),redistributionApproved:false}));
