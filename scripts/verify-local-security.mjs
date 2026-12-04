import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile,readdir,mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {execFileSync} from "node:child_process";

const model="HuggingFaceTB/SmolLM2-135M-Instruct";
const revision="12fd25f77366fa6b3b4b768ec3050bf629380bac";
const version="3.8.1";
const modelPaths=["config.json","generation_config.json","tokenizer.json","tokenizer_config.json","special_tokens_map.json","onnx/model_quantized.onnx"];
const expectedWeight="ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39";
const sha256=b=>createHash("sha256").update(b).digest("hex");
const sri=b=>"sha512-"+createHash("sha512").update(b).digest("base64");
const runtimeName=n=>/^(transformers\.min\.js|ort-wasm[^/]+\.(mjs|wasm))$/.test(n);
const get=async(url)=>{const r=await fetch(url,{signal:AbortSignal.timeout(120000),credentials:"omit"});assert(r.ok,"Source unavailable: "+url);return r;};

export function verifyRuntime(manifest,assets,upstream){
 const names=[...upstream.keys()].sort();
 assert(names.includes("vendor/transformers.min.js"),"Missing Transformers module");
 assert(names.includes("vendor/ort-wasm-simd-threaded.jsep.mjs"),"Missing ONNX module");
 assert(names.includes("vendor/ort-wasm-simd-threaded.jsep.wasm"),"Missing ONNX WASM");
 assert.deepEqual([...manifest.runtimeFiles].sort(),names,"Runtime manifest file set mismatch");
 assert.deepEqual(Object.keys(manifest.runtimeHashes).sort(),names,"Runtime hash set mismatch");
 assert.deepEqual([...assets.keys()].sort(),names,"Unexpected or missing executable");
 for(const name of names){
  assert.match(manifest.runtimeHashes[name],/^[a-f0-9]{64}$/);
  assert.equal(sha256(assets.get(name)),manifest.runtimeHashes[name],"Manifest digest mismatch: "+name);
  assert.equal(sha256(assets.get(name)),sha256(upstream.get(name)),"Publisher bytes mismatch: "+name);
 }
}

function selfTest(){
 const src=new Map(["vendor/transformers.min.js","vendor/ort-wasm-simd-threaded.jsep.mjs","vendor/ort-wasm-simd-threaded.jsep.wasm"].map(n=>[n,Buffer.from(n)]));
 const m={runtimeFiles:[...src.keys()],runtimeHashes:Object.fromEntries([...src].map(([n,b])=>[n,sha256(b)]))};
 verifyRuntime(m,src,src);
 const bad=new Map(src);bad.set("vendor/transformers.min.js",Buffer.from("tampered"));
 assert.throws(()=>verifyRuntime(m,bad,src),/digest mismatch/);
 const forged=structuredClone(m);forged.runtimeHashes["vendor/transformers.min.js"]=sha256(bad.get("vendor/transformers.min.js"));
 assert.throws(()=>verifyRuntime(forged,bad,src),/Publisher bytes mismatch/);
 const missing=new Map(src);missing.delete("vendor/ort-wasm-simd-threaded.jsep.wasm");
 assert.throws(()=>verifyRuntime(m,missing,src),/Unexpected or missing/);
 const extra=new Map(src);extra.set("vendor/unreviewed.js",Buffer.from("unknown"));
 assert.throws(()=>verifyRuntime(m,extra,src),/Unexpected or missing/);
 console.log("PASS: genuine fixture; modified bytes; forged manifest; missing and unexpected executables");
}
selfTest();
if(!process.argv.includes("--self-test")){
 const root=resolve(process.argv[2]||".local-lab-build"),m=JSON.parse(await readFile(join(root,"manifest.json"),"utf8"));
 assert.equal(m.model,model);assert.equal(m.revision,revision);assert.equal(m.runtime,version);assert.equal(m.license,"Apache-2.0");
 assert.deepEqual(m.files.map(f=>f.path).sort(),[...modelPaths].sort());
 const base="https://huggingface.co/"+model+"/resolve/"+revision+"/";
 const card=await (await get(base+"README.md")).text();
 assert.match(card,/^license:\s*apache-2\.0\s*$/mi);
 assert.equal(await readFile(join(root,"MODEL-CARD.md"),"utf8"),card,"Model card differs from pinned source");
 const tree=await (await get("https://huggingface.co/api/models/"+model+"/tree/"+revision+"?recursive=true&expand=false")).json();
 for(const f of m.files){
  const source=tree.find(x=>x.path===f.path&&x.type==="file");assert(source,"Missing source artifact: "+f.path);
  assert.equal(f.size,source.size);
  assert.equal(f.kind,source.lfs?"sha256":"git-sha1");
  assert.equal(f.hash,source.lfs?.oid??source.oid);
  if(f.path.endsWith(".onnx"))assert.equal(f.hash,expectedWeight);
 }
 const registry=await (await get("https://registry.npmjs.org/@huggingface%2ftransformers/"+version)).json();
 assert.equal(registry.name,"@huggingface/transformers");assert.equal(registry.version,version);assert.equal(registry.license,"Apache-2.0");
 assert.match(registry.dist.integrity,/^sha512-[A-Za-z0-9+/]+={0,2}$/);
 assert.equal(m.runtimeIntegrity,registry.dist.integrity);
 const tarURL=new URL(registry.dist.tarball);assert.equal(tarURL.origin,"https://registry.npmjs.org");
 const tar=Buffer.from(await (await get(tarURL)).arrayBuffer());assert.equal(sri(tar),registry.dist.integrity);
 const tmp=await mkdtemp(join(tmpdir(),"eg-security-"));
 try{
  await writeFile(join(tmp,"runtime.tgz"),tar);
  execFileSync("tar",["-xzf",join(tmp,"runtime.tgz"),"-C",tmp]);
  const dist=join(tmp,"package/dist"),upstream=new Map(),assets=new Map();
  for(const n of await readdir(dist))if(runtimeName(n))upstream.set("vendor/"+n,await readFile(join(dist,n)));
  for(const n of await readdir(join(root,"vendor")))if(/\.(?:m?js|wasm)$/i.test(n))assets.set("vendor/"+n,await readFile(join(root,"vendor",n)));
  verifyRuntime(m,assets,upstream);
  const pkg=JSON.parse(await readFile(join(tmp,"package/package.json"),"utf8"));assert.equal(pkg.version,version);
  const license=await readFile(join(tmp,"package/LICENSE"),"utf8");
  assert.match(license,/Apache License/);assert.equal(await readFile(join(root,"vendor/LICENSE"),"utf8"),license);
  const report={schema:1,model,revision,modelLicense:"Apache-2.0",modelCard:base+"README.md",runtime:registry.name+"@"+version,runtimeIntegrity:registry.dist.integrity,runtimeHashes:m.runtimeHashes,buildVerification:"passed",trustBoundary:"Publisher registry and pinned model repository; not independent signed digest approval",redistributionApproval:false,runtimeCacheVerification:false,releaseApproved:false};
  await writeFile("local-security-evidence.json",JSON.stringify(report,null,2)+"\n");
  console.log("PASS: pinned model metadata, publisher runtime bytes, copied license; redistribution and runtime acceptance remain open.");
 }finally{await rm(tmp,{recursive:true,force:true});}
}
