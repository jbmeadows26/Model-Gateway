import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdir,readFile,writeFile,readdir,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
const model="HuggingFaceTB/SmolLM2-135M-Instruct",revision="12fd25f77366fa6b3b4b768ec3050bf629380bac";
const root="local-license-evidence";
const digest=b=>createHash("sha256").update(b).digest("hex");
import {fetchEvidence as get} from "./fetch-security-evidence.mjs";
import {onnxLicensePin,verifyOnnxVersion,verifyPinnedNotice} from "./onnx-license-pin.mjs";
const base="https://huggingface.co/"+model+"/resolve/"+revision+"/";
await mkdir(root,{recursive:true});
const card=Buffer.from(await (await get(base+"README.md")).arrayBuffer());
assert.match(card.toString(),/^license:\s*apache-2\.0\s*$/mi);
await writeFile(join(root,"SmolLM2-MODEL-CARD.md"),card);
const tree=await (await get("https://huggingface.co/api/models/"+model+"/tree/"+revision+"?recursive=true&expand=false")).json();
const modelNotices=[];
for(const f of tree.filter(f=>f.type==="file"&&/^(?:license|notice|copying)(?:\.[a-z]+)?$/i.test(f.path))){
 const bytes=Buffer.from(await (await get(base+f.path)).arrayBuffer());await writeFile(join(root,"model-"+f.path),bytes);modelNotices.push({path:f.path,file:"model-"+f.path,sha256:digest(bytes)});
}
const temp=await mkdtemp(join(tmpdir(),"eg-license-"));
const records=[];
try{
 async function collect(name,version,expectedLicense){
  assert.match(version,/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/,"Exact package version required");
  const reg=await(await get("https://registry.npmjs.org/"+encodeURIComponent(name)+"/"+version)).json();
  assert.equal(reg.name,name);assert.equal(reg.version,version);assert.equal(reg.license,expectedLicense);
  const url=new URL(reg.dist.tarball);assert.equal(url.origin,"https://registry.npmjs.org");
  const tar=Buffer.from(await(await get(url)).arrayBuffer());
  assert.equal("sha512-"+createHash("sha512").update(tar).digest("base64"),reg.dist.integrity);
  const slug=name.replace(/[^a-z0-9.-]/gi,"_"),dir=join(temp,slug);await mkdir(dir);
  await writeFile(join(dir,"package.tgz"),tar);execFileSync("tar",["-xzf",join(dir,"package.tgz"),"-C",dir]);
  const pkg=JSON.parse(await readFile(join(dir,"package/package.json"),"utf8"));assert.equal(pkg.version,version);assert.equal(pkg.license,expectedLicense);
  const notices=[];
  for(const entry of await readdir(join(dir,"package"),{withFileTypes:true})){
   if(!entry.isFile()||!/^(?:licen[sc]e|notice|third[-_ ]?party|copying)/i.test(entry.name))continue;
   const b=await readFile(join(dir,"package",entry.name));await writeFile(join(root,slug+"-"+entry.name),b);notices.push({path:entry.name,file:slug+"-"+entry.name,sha256:digest(b),source:"verified npm tarball"});
  }
  let sourceRevision=null;
  if(name==="onnxruntime-web"){
   const repo=typeof reg.repository==="string"?reg.repository:reg.repository?.url;
   assert.match(repo||"",/^(?:git\+)?https:\/\/github\.com\/microsoft\/onnxruntime(?:\.git)?$/i,"Unexpected upstream repository");
   verifyOnnxVersion(version,reg.gitHead);
   sourceRevision=onnxLicensePin.revision;
   for(const [path,expectedBlob] of Object.entries(onnxLicensePin.blobs)){
    let source="https://raw.githubusercontent.com/"+onnxLicensePin.publisher+"/"+sourceRevision+"/"+path;
    let response;
    try{response=await get(source);}
    catch(error){
     // A missing publisher repository may be recovered from the reviewed exact
     // Git object in Intel's archive, never from a moving branch or new tag.
     if(!/Publisher HTTP (404|410):/.test(String(error)))throw error;
     source="https://raw.githubusercontent.com/"+onnxLicensePin.archive+"/"+sourceRevision+"/"+path;
     response=await get(source);
    }
    const b=verifyPinnedNotice(Buffer.from(await response.arrayBuffer()),expectedBlob);
    if(path==="LICENSE"){assert.match(b.toString(),/MIT License/i);assert.match(b.toString(),/Microsoft Corporation/i);}
    else assert.match(b.toString(),/THIRD PARTY SOFTWARE NOTICES AND INFORMATION/i);
    await writeFile(join(root,slug+"-upstream-"+path),b);
    notices.push({path,file:slug+"-upstream-"+path,sha256:digest(b),gitBlobSha:expectedBlob,source,sourceRevision,sourceKind:source.includes("/"+onnxLicensePin.archive+"/")?"pinned historical fork":"publisher"});
   }
  }
  assert(notices.some(x=>/^licen[sc]e/i.test(x.path)),"Missing package license: "+name);
  records.push({name,version,license:expectedLicense,integrity:reg.dist.integrity,sourceRevision,notices,dependencies:pkg.dependencies||{}});
  return pkg;
 }
 const transformers=await collect("@huggingface/transformers","3.8.1","Apache-2.0");
 await collect("onnxruntime-web",transformers.dependencies?.["onnxruntime-web"],"MIT");
 const report={schema:1,model:{id:model,revision,declaredLicense:"Apache-2.0",cardSha256:digest(card),modelNotices,delivery:"direct publisher download; confirm release path"},packages:records,reviewRequired:["Review upstream model license text and notices","Map exact distributed executable bytes to dependency notices","Review additional bundled and transitive components","Verify notices delivered to users in final release"],redistributionApproved:false,releaseApproved:false};
 await writeFile(join(root,"inventory.json"),JSON.stringify(report,null,2)+"\n");
 console.log("License evidence collected; redistribution approval remains blocked pending review.");
}finally{await rm(temp,{recursive:true,force:true});}
