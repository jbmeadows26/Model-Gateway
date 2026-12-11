import {mkdtempSync,cpSync,readFileSync,writeFileSync,mkdirSync,readdirSync,rmSync,existsSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const model="HuggingFaceTB/SmolLM2-135M-Instruct",revision="12fd25f77366fa6b3b4b768ec3050bf629380bac",runtime="3.8.1";
const names=["config.json","generation_config.json","tokenizer.json","tokenizer_config.json","special_tokens_map.json","onnx/model_quantized.onnx"];
const out=resolve(".local-lab-build"),temp=mkdtempSync(join(tmpdir(),"eg-local-runtime-"));
try{
 const response=await fetch("https://huggingface.co/api/models/"+model+"/tree/"+revision+"?recursive=true&expand=false",{signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error("Pinned model metadata unavailable");
 const tree=await response.json();assert(Array.isArray(tree));
 const files=names.map(path=>{
  const f=tree.find(x=>x.path===path&&x.type==="file");assert(f,"Missing pinned artifact "+path);
  const kind=f.lfs?"sha256":"git-sha1",hash=f.lfs?.oid??f.oid;
  assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<200000000);
  assert((kind==="sha256"?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
  if(path.endsWith(".onnx"))assert.equal(hash,"ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39");
  return {path,size:f.size,kind,hash};
 });
 const pack=JSON.parse(execFileSync("npm",["pack","@huggingface/transformers@"+runtime,"--ignore-scripts","--json"],{cwd:temp,encoding:"utf8"}))[0];
 const tar=join(temp,pack.filename),integrity="sha512-"+createHash("sha512").update(readFileSync(tar)).digest("base64");
 assert.equal(integrity,pack.integrity);
 execFileSync("tar",["-xzf",tar],{cwd:temp});
 const pkg=JSON.parse(readFileSync(join(temp,"package/package.json"),"utf8"));assert.equal(pkg.version,runtime);
 rmSync(out,{recursive:true,force:true});cpSync("local-lab",out,{recursive:true});mkdirSync(join(out,"vendor"),{recursive:true});
 const dist=join(temp,"package/dist"),runtimeFiles=[],runtimeHashes={};
 for(const name of readdirSync(dist)){
  if(!/^(?:transformers\.min\.js|ort-wasm[^/]+\.(?:mjs|wasm))$/.test(name))continue;
  cpSync(join(dist,name),join(out,"vendor",name));runtimeFiles.push("vendor/"+name);runtimeHashes["vendor/"+name]=createHash("sha256").update(readFileSync(join(dist,name))).digest("hex");
 }
 assert(runtimeFiles.includes("vendor/transformers.min.js"));assert(runtimeFiles.some(x=>x.endsWith(".wasm")));
 for(const name of ["LICENSE","NOTICE","README.md"])if(existsSync(join(temp,"package",name)))cpSync(join(temp,"package",name),join(out,"vendor",name));
 const card=await fetch("https://huggingface.co/"+model+"/resolve/"+revision+"/README.md",{signal:AbortSignal.timeout(30000)});assert(card.ok);
 const cardText=await card.text();assert(/license:\s*apache-2\.0/i.test(cardText));writeFileSync(join(out,"MODEL-CARD.md"),cardText);
 writeFileSync(join(out,"manifest.json"),JSON.stringify({model,revision,runtime,license:"Apache-2.0",runtimeIntegrity:integrity,files,runtimeFiles,runtimeHashes},null,2));
 console.log("Isolated browser candidate built; artifact review and actual inference still required.");
}finally{rmSync(temp,{recursive:true,force:true});}
