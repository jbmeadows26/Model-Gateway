import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {createHash} from "node:crypto";
import {MODEL,REVISION,RUNTIME,FILES,runOffline,inspectArtifacts} from "../scripts/local-open-weight.mjs";
const sha=x=>createHash("sha256").update(x).digest("hex");
test("local runner rejects corrupt artifacts before runtime initialization and never enables remote model loading",async()=>{
 const root=await mkdtemp(join(tmpdir(),"gateway-local-"));
 try{
  const manifest={model:MODEL,revision:REVISION,license:"Apache-2.0",reviewRef:"fixture-only",files:{}};
  for(const f of FILES){const p=join(root,MODEL,f);await mkdir(dirname(p),{recursive:true});await writeFile(p,f);manifest.files[f]=sha(f);}
  let loaded=0,disposed=0;
  const env={version:RUNTIME,allowRemoteModels:true};
  const loadRuntime=async()=>{loaded++;return {env,pipeline:async(task,model,opts)=>{assert.equal(task,"text-generation");assert.equal(model,MODEL);assert.equal(env.allowRemoteModels,false);assert.equal(opts.local_files_only,true);assert.equal(opts.device,"cpu");return Object.assign(async(messages)=>{assert.equal(messages[0].content,"hello");return [{generated_text:"fixture answer"}];},{dispose:async()=>{disposed++;}});}};};
  const args={root,manifest,prompt:"hello",consent:true,loadRuntime};
  await assert.rejects(runOffline({...args,consent:false}),/consent/);assert.equal(loaded,0);
  const result=await runOffline(args);assert.equal(result.answer,"fixture answer");assert.equal(result.hostedDispatch,false);assert.equal(result.qualityVerified,false);assert.equal(disposed,1);
  await writeFile(join(root,MODEL,FILES[0]),"tampered");
  await assert.rejects(runOffline(args),/digest mismatch/);assert.equal(loaded,1);
 }finally{await rm(root,{recursive:true,force:true});}
});
