import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdir,readFile,writeFile,readdir} from "node:fs/promises";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {onnxLicensePin,verifyPinnedNotice} from "./onnx-license-pin.mjs";
const hash=b=>createHash("sha256").update(b).digest("hex");
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
export async function packageNotices(build,evidence){
 const m=JSON.parse(await readFile(join(build,"manifest.json"),"utf8"));
 const inv=JSON.parse(await readFile(join(evidence,"inventory.json"),"utf8"));
 assert.equal(inv.schema,1);assert.equal(inv.model.id,m.model);assert.equal(inv.model.revision,m.revision);
 assert.equal(inv.model.declaredLicense,m.license);assert.equal(inv.redistributionApproved,false);
 const t=inv.packages.find(p=>p.name==="@huggingface/transformers");
 const o=inv.packages.find(p=>p.name==="onnxruntime-web");
 assert.equal(t?.version,m.runtime);assert.equal(t?.integrity,m.runtimeIntegrity);assert.equal(t?.license,"Apache-2.0");
 assert.equal(o?.version,onnxLicensePin.version);assert.equal(o?.sourceRevision,onnxLicensePin.revision);assert.equal(o?.license,"MIT");
 const files=new Map();
 async function add(file,expected){
  assert.match(file,/^[A-Za-z0-9_.-]+$/);assert(!file.startsWith(".")&&!files.has(file),"Invalid or duplicate notice filename");
  assert.match(expected,/^[a-f0-9]{64}$/);
  const bytes=await readFile(join(evidence,file));assert.equal(hash(bytes),expected,"Notice digest mismatch: "+file);
  files.set(file,bytes);return bytes;
 }
 const card=await add("SmolLM2-MODEL-CARD.md",inv.model.cardSha256);
 assert.deepEqual(card,await readFile(join(build,"MODEL-CARD.md")),"Model card differs from build");
 for(const n of inv.model.modelNotices)await add(n.file,n.sha256);
 assert(t.notices.some(n=>n.path==="LICENSE"),"Transformers license missing");
 for(const p of inv.packages)for(const n of p.notices){
  const bytes=await add(n.file,n.sha256);
  if(p===t&&n.path==="LICENSE")assert.deepEqual(bytes,await readFile(join(build,"vendor/LICENSE")));
  if(p===o&&Object.hasOwn(onnxLicensePin.blobs,n.path)&&n.sourceRevision===onnxLicensePin.revision)verifyPinnedNotice(bytes,onnxLicensePin.blobs[n.path]);
 }
 for(const path of Object.keys(onnxLicensePin.blobs)){
  assert(o.notices.some(n=>n.path===path&&n.sourceRevision===onnxLicensePin.revision&&n.gitBlobSha===onnxLicensePin.blobs[path]),"Missing pinned ONNX notice: "+path);
 }
 const dest=join(build,"notices");await mkdir(dest);
 for(const [file,bytes] of files)await writeFile(join(dest,file),bytes,{flag:"wx"});
 await writeFile(join(dest,"inventory.json"),JSON.stringify(inv,null,2)+"\n",{flag:"wx"});
 const links=[...files.keys(),"inventory.json"].map(f=>'<li><a href="./'+esc(f)+'">'+esc(f)+'</a></li>').join("");
 const page='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Third-party notices</title><body><main><h1>Third-party notices</h1><p>Publisher license evidence for this isolated model and runtime build. Full redistribution review is pending.</p><ul>'+links+'</ul><p><a href="../index.html">Return to model lab</a></p></main></body></html>';
 await writeFile(join(dest,"index.html"),page,{flag:"wx"});
 const home=join(build,"index.html"),html=await readFile(home,"utf8");
 assert.equal(html.split("</main>").length,2);assert(!html.includes("./notices/index.html"));
 await writeFile(home,html.replace("</main>",'<p><a href="./notices/index.html">Model and third-party license notices</a></p></main>'));
 assert.deepEqual((await readdir(dest)).sort(),[...files.keys(),"inventory.json","index.html"].sort());
 return [...files.keys()];
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const files=await packageNotices(resolve(process.argv[2]||".local-lab-build"),resolve(process.argv[3]||"local-license-evidence"));
 console.log("Packaged and verified "+files.length+" source notices; release approval remains false.");
}
