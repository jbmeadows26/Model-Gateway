// QA-only candidate integration. Reuse the exact verified Smol runtime, not
// an older weaker worker or a new dependency. No model weights distributed.
import {cpSync,readFileSync,writeFileSync,existsSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
const model="onnx-community/Qwen2.5-Coder-0.5B-Instruct",revision="604bb1988ff789d5024d589c63cf9ae81c0c8ab5",weight="cb62cac8484892079798a70b791d9f1b178735e0456e904011cce52ecd3c8787";
export async function stageCoderPreview(base,target){
 assert(!existsSync(target),"Coding preview target collision");
 const source=JSON.parse(readFileSync(join(base,"manifest.json"),"utf8"));
 assert.equal(source.model,"HuggingFaceTB/SmolLM2-135M-Instruct");assert.equal(source.revision,"12fd25f77366fa6b3b4b768ec3050bf629380bac");assert.equal(source.runtime,"3.8.1");
 const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000),credentials:"omit"});assert(res.ok,"Pinned coding metadata unavailable");return res;};
 const tree=await (await get("https://huggingface.co/api/models/"+model+"/tree/"+revision+"?recursive=true&expand=false")).json();
 const files=source.files.map(({path})=>{
  const f=tree.find(x=>x.path===path&&x.type==="file");assert(f,"Missing exact coding artifact "+path);
  const kind=f.lfs?"sha256":"git-sha1",hash=f.lfs?.oid??f.oid;
  assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
  assert((kind==="sha256"?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
  if(path.endsWith(".onnx"))assert.equal(hash,weight);
  return {path,size:f.size,kind,hash};
 });
 const card=await (await get("https://huggingface.co/"+model+"/resolve/"+revision+"/README.md")).text();
 assert(card.includes("https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct"),"Coding model lineage changed");
 cpSync("local-lab",target,{recursive:true,force:false,errorOnExist:true});
 cpSync(join(base,"vendor"),join(target,"vendor"),{recursive:true,force:false,errorOnExist:true});
 // Runtime files and integrity hashes are identical to the verified base.
 const substitutions=[["HuggingFaceTB/SmolLM2-135M-Instruct",model],["12fd25f77366fa6b3b4b768ec3050bf629380bac",revision],["ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39",weight],
 ["eg-local-shell-v1","eg-local-shell-v1-qwen-coder"],["eg-local-model-v1-smollm2","eg-local-model-v1-qwen-coder"],
 ["SmolLM2 135M Instruct · lightweight","Qwen2.5 Coder 0.5B · desktop qualification only"],['value="smollm2"','value="qwen-coder"'],
 ["Apache-2.0 · ","Model licensing under review · "]];
 for(const name of ["index.html","lab.mjs","worker.mjs","sw.js","security-integrity.js","download-worker.js"]){
  const p=join(target,name);let s=readFileSync(p,"utf8");
  for(const [old,value] of substitutions)s=s.replaceAll(old,value);
  if(name==="download-worker.js")s=s.replace("const limit=200000000","const limit=700000000");
  if(name==="worker.mjs"){assert.equal(s.split("max_new_tokens:48").length,2);s=s.replace("max_new_tokens:48","max_new_tokens:128");}
  if(name==="index.html")s=s.replace("</main>",'<p>Exact checkpoint license declaration pending. Engineering-only direct publisher download; no commercial or physical approval. <a href="./MODEL-CARD.md">Pinned model card</a> · <a href="/local-lab/notices/index.html">Shared runtime notices (SmolLM2 model notices apply only to SmolLM2)</a></p></main>');
  writeFileSync(p,s);
 }
 writeFileSync(join(target,"MODEL-CARD.md"),card);
 writeFileSync(join(target,"manifest.json"),JSON.stringify({...source,model,revision,license:"unverified",files},null,2));
}
