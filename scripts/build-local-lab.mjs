import {mkdtempSync,cpSync,readFileSync,writeFileSync,mkdirSync,readdirSync,rmSync,existsSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const coding=process.env.GATEWAY_LOCAL_CANDIDATE==="qwen-coder";
const model=coding?"onnx-community/Qwen2.5-Coder-0.5B-Instruct":"HuggingFaceTB/SmolLM2-135M-Instruct";
const revision=coding?"604bb1988ff789d5024d589c63cf9ae81c0c8ab5":"12fd25f77366fa6b3b4b768ec3050bf629380bac",runtime="3.8.1";
const weightHash=coding?"cb62cac8484892079798a70b791d9f1b178735e0456e904011cce52ecd3c8787":"ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39";
const names=["config.json","generation_config.json","tokenizer.json","tokenizer_config.json","special_tokens_map.json","onnx/model_quantized.onnx"];
const out=resolve(".local-lab-build"),temp=mkdtempSync(join(tmpdir(),"eg-local-runtime-"));
try{
 const response=await fetch("https://huggingface.co/api/models/"+model+"/tree/"+revision+"?recursive=true&expand=false",{signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error("Pinned model metadata unavailable");
 const tree=await response.json();assert(Array.isArray(tree));
 const files=names.map(path=>{
  const f=tree.find(x=>x.path===path&&x.type==="file");assert(f,"Missing pinned artifact "+path);
  const kind=f.lfs?"sha256":"git-sha1",hash=f.lfs?.oid??f.oid;
  assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<(coding?700000000:200000000));
  assert((kind==="sha256"?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
  if(path.endsWith(".onnx"))assert.equal(hash,weightHash);
  return {path,size:f.size,kind,hash};
 });
 const pack=JSON.parse(execFileSync("npm",["pack","@huggingface/transformers@"+runtime,"--ignore-scripts","--json"],{cwd:temp,encoding:"utf8"}))[0];
 const tar=join(temp,pack.filename),integrity="sha512-"+createHash("sha512").update(readFileSync(tar)).digest("base64");
 assert.equal(integrity,pack.integrity);
 execFileSync("tar",["-xzf",tar],{cwd:temp});
 const pkg=JSON.parse(readFileSync(join(temp,"package/package.json"),"utf8"));assert.equal(pkg.version,runtime);
 rmSync(out,{recursive:true,force:true});cpSync("local-lab",out,{recursive:true});mkdirSync(join(out,"vendor"),{recursive:true});
 const dist=join(temp,"package/dist"),runtimeFiles=[];
 for(const name of readdirSync(dist)){
  if(!/^(?:transformers\.min\.js|ort-wasm[^/]+\.(?:mjs|wasm))$/.test(name))continue;
  cpSync(join(dist,name),join(out,"vendor",name));runtimeFiles.push("vendor/"+name);
 }
 assert(runtimeFiles.includes("vendor/transformers.min.js"));assert(runtimeFiles.some(x=>x.endsWith(".wasm")));
 for(const name of ["LICENSE","NOTICE","README.md"])if(existsSync(join(temp,"package",name)))cpSync(join(temp,"package",name),join(out,"vendor",name));
 const card=await fetch("https://huggingface.co/"+model+"/resolve/"+revision+"/README.md",{signal:AbortSignal.timeout(30000)});assert(card.ok);
 const cardText=await card.text();if(coding){assert(cardText.includes("https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct"));const license=await fetch("https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct/resolve/main/LICENSE",{signal:AbortSignal.timeout(30000)});assert(license.ok);const licenseText=await license.text();assert(/Apache License/i.test(licenseText));writeFileSync(join(out,"MODEL-LICENSE.txt"),licenseText);}else assert(/license:\s*apache-2\.0/i.test(cardText));writeFileSync(join(out,"MODEL-CARD.md"),cardText);
 if(coding){
  for(const name of ["lab.mjs","worker.mjs","sw.js","index.html"]){
   const target=join(out,name);
   const source=readFileSync(target,"utf8").replaceAll("HuggingFaceTB/SmolLM2-135M-Instruct",model).replaceAll("12fd25f77366fa6b3b4b768ec3050bf629380bac",revision).replaceAll("eg-local-model-v1-smollm2","eg-local-model-v1-qwen-coder").replaceAll("eg-local-shell-v1","eg-local-shell-v1-qwen-coder").replaceAll("SmolLM2 135M Instruct · lightweight","Qwen 2.5 Coder 0.5B · experimental").replaceAll('value="smollm2"','value="qwen-coder"');
   writeFileSync(target,source);
  }
 }
 writeFileSync(join(out,"manifest.json"),JSON.stringify({model,revision,runtime,license:"Apache-2.0",runtimeIntegrity:integrity,files,runtimeFiles},null,2));
 console.log("Isolated browser candidate built; artifact review and actual inference still required.");
}finally{rmSync(temp,{recursive:true,force:true});}
