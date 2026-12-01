import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtempSync,writeFileSync,mkdirSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {listMedia,startMedia,mediaStatus} from "../backend/media-service.mjs";
import {mediaInventory,generateMedia,pollMedia,route} from "../site/fact-check/engine.mjs";
import {executeNativeTask} from "../scripts/native-automation.mjs";
import {deliverReviewedPatch,normalizeDestination} from "../scripts/apply-reviewed-patch.mjs";
import {discoverProvider} from "../backend/model-registry.mjs";
const key="fixture-key-not-for-production",sha=s=>createHash("sha256").update(s).digest("hex"),png="iVBORw0KGgo=";
function fixture(){
 let now=Date.now();const map=new Map(),store={read:async k=>{const v=map.get(k);return v?.expires>now?v:null;},write:async(k,v)=>map.set(k,v),create:async(k,v)=>{if(map.has(k))return false;map.set(k,v);return true;}};
 const session={subject:"github:123",expires:now+3600000};
 const approval=(kind,provider,model)=>({subject:session.subject,kind,provider,model,keySha256:sha(key),expires:now+3600000,additionalSpendLimit:0,providerEnforcedNonBillable:true,commercialUseApproved:true,billingEvidenceRef:"fixture/billing",termsEvidenceRef:"fixture/terms",capabilityEvidenceRef:"fixture/capability",maxCallsPerHour:2});
 const env={GATEWAY_NATIVE_MEDIA_ENABLED:"true",GATEWAY_NATIVE_MEDIA_GLOBAL_HOURLY_LIMIT:"6",GATEWAY_NATIVE_OPENAI_API_KEY:key,GATEWAY_NATIVE_XAI_API_KEY:key,GATEWAY_NATIVE_MEDIA_APPROVALS:JSON.stringify([approval("image","openai","image-fixture"),approval("audio","openai","audio-fixture"),approval("video","xai","video-fixture")])};
 const calls=[];const fetcher=async(url,opts)=>{calls.push({url,opts});assert.equal(opts.redirect,"error");assert.equal(opts.headers.Authorization,"Bearer "+key);
  if(url==="https://api.openai.com/v1/models")return Response.json({data:[{id:"image-fixture"},{id:"audio-fixture"}]});
  if(url.endsWith("/images/generations")){assert.equal(JSON.parse(opts.body).n,1);return Response.json({data:[{b64_json:png}]});}
  if(url.endsWith("/audio/speech"))return new Response(Buffer.from("ID3fixture"),{headers:{"Content-Type":"audio/mpeg"}});
  if(url.endsWith("/videos/generations"))return Response.json({request_id:"video-123"});
  if(url.endsWith("/videos/video-123"))return Response.json({status:"done",video:{url:"https://vidgen.x.ai/fixture.mp4"}});
  throw Error("unexpected URL");
 };
 return {env,store,session,fetcher,calls,map,clock:()=>now,advance:n=>now+=n};
}
test("media requires separate exact reviewed approvals, explicit consent and bounded quotas",async()=>{
 const f=fixture(),request={kind:"image",provider:"openai",model:"image-fixture",prompt:"fixture",consent:true};
 assert.equal(listMedia(f).routes.length,3);
 assert.equal(listMedia({...f,env:{}}).routes.length,0);
 assert.equal(listMedia({...f,session:{...f.session,subject:"github:999"}}).routes.length,0);
 await assert.rejects(startMedia({...f,request:{...request,consent:false}}),/invalid_request/);
 await assert.rejects(startMedia({...f,request:{...request,model:"unapproved"}}),/reviewed_nonbillable_route_required/);
 assert.equal(f.calls.length,0);
 const image=await startMedia({...f,request});assert.equal(image.status,"completed");assert.equal(image.artifact.data,png);assert.equal(image.providerIdentityReported,false);
 await startMedia({...f,request});
 await assert.rejects(startMedia({...f,request}),/gateway_quota_exhausted/);
 assert.equal(f.calls.length,4);
 const audio=await startMedia({...f,request:{...request,kind:"audio",model:"audio-fixture"}});assert.equal(audio.artifact.mimeType,"audio/mpeg");
 assert.ok(!JSON.stringify(audio).includes(key));
});
test("video job ownership and polling limits reject cross-account access and untrusted URLs",async()=>{
 const f=fixture(),request={kind:"video",provider:"xai",model:"video-fixture",prompt:"fixture",consent:true};
 const submitted=await startMedia({...f,request});assert.equal(submitted.status,"submitted");assert.match(submitted.jobId,/^[a-f0-9]{48}$/);
 await assert.rejects(mediaStatus({...f,session:{...f.session,subject:"github:999"},jobId:submitted.jobId}),/job_not_found/);
 const bad=async()=>Response.json({status:"done",video:{url:"https://vidgen.x.ai.evil.example/fixture.mp4"}});
 await assert.rejects(mediaStatus({...f,jobId:submitted.jobId,fetcher:bad}),/invalid_response/);
 await assert.rejects(mediaStatus({...f,jobId:submitted.jobId}),/gateway_quota_exhausted/);
 f.advance(10000);const finished=await mediaStatus({...f,jobId:submitted.jobId});assert.equal(finished.artifact.url,"https://vidgen.x.ai/fixture.mp4");
 const n=f.calls.length;assert.deepEqual(await mediaStatus({...f,jobId:submitted.jobId}),finished);assert.equal(f.calls.length,n);
});
test("browser generation sends consent to same-origin API and never trusts arbitrary video URLs",async()=>{
 const approved={kind:"video",provider:"xai",model:"video-fixture",expires:Date.now()+600000,status:"approved-not-live-tested"},id="a".repeat(48);
 const fetcher=async(url,opts)=>{assert.equal(opts.credentials,"same-origin");if(url.endsWith("/media"))return Response.json({enabled:true,routes:[approved,{...approved,provider:"unknown"}]});if(url.endsWith("/start")){assert.deepEqual(JSON.parse(opts.body),{kind:"video",provider:"xai",model:"video-fixture",prompt:"fixture",consent:true});return Response.json({kind:approved.kind,provider:approved.provider,requestedModel:approved.model,status:"submitted",jobId:id});}return Response.json({kind:approved.kind,provider:approved.provider,requestedModel:approved.model,status:"completed",artifact:{mimeType:"video/mp4",url:"https://evil.example/"}});};
 assert.equal((await mediaInventory(fetcher)).length,1);
 await assert.rejects(generateMedia(approved,"fixture",false,fetcher),/authorize/);
 assert.equal((await generateMedia(approved,"fixture",true,fetcher)).jobId,id);
 await assert.rejects(pollMedia(approved,id,fetcher),/Invalid video URL/);
});
test("expanded native model IDs and provider catalog contracts",async()=>{
 assert.equal(route("native::cerebras::fixture").provider,"cerebras");assert.equal(route("native::together::Qwen/fixture").provider,"together");assert.equal(route("native::fireworks::accounts/fireworks/models/fixture").provider,"fireworks");
 const result=await discoverProvider("fireworks",{credentials:{fireworks:key},fetcher:async(url,opts)=>{assert.equal(new URL(url).hostname,"api.fireworks.ai");assert.equal(opts.method,"GET");return Response.json({models:[{name:"accounts/fireworks/models/fixture"}]});}});
 assert.equal(result.models[0].id,"accounts/fireworks/models/fixture");assert.equal(result.models[0].executionAuthorized,false);
});
test("automation uses a distinct approved principal and shared quota, not OpenRouter",async()=>{
 const f=fixture(),now=Date.now(),subject="automation:fixture",model="fixture-model";
 const env={GATEWAY_NATIVE_AUTOMATION_ENABLED:"true",GATEWAY_NATIVE_AUTOMATION_SUBJECT:subject,GATEWAY_NATIVE_TEXT_ENABLED:"true",GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT:"1",GATEWAY_NATIVE_CEREBRAS_API_KEY:key,GATEWAY_NATIVE_TEXT_APPROVALS:JSON.stringify([{subject,provider:"cerebras",model,modality:"text",keySha256:sha(key),expires:now+3600000,additionalSpendLimit:0,providerEnforcedNonBillable:true,commercialUseApproved:true,billingEvidenceRef:"fixture/billing",termsEvidenceRef:"fixture/terms",maxCallsPerHour:1,maxOutputTokens:512}])};
 const raw={mode:"answer",prompt:"fixture",models:["native::cerebras::"+model],allowHosted:true};let calls=0;
 const fetcher=async(url,opts)=>{calls++;assert.equal(new URL(url).hostname,"api.cerebras.ai");return opts.method==="GET"?Response.json({data:[{id:model}]}):Response.json({model,choices:[{finish_reason:"stop",message:{content:"native automation fixture"}}]});};
 await assert.rejects(executeNativeTask(raw,{...env,GATEWAY_NATIVE_AUTOMATION_SUBJECT:"github:123"},f.store,fetcher),/Scoped/);
 const report=await executeNativeTask(raw,env,f.store,fetcher);assert.equal(report.answers[0].answer,"native automation fixture");assert.equal(calls,2);assert.ok(!JSON.stringify(report).includes(key));
 const second=await executeNativeTask(raw,env,f.store,fetcher);assert.equal(second.answers[0].status,"unavailable");assert.equal(calls,2);
});
test("approved patch delivery creates a local review branch and blocks unapproved destination or paths",()=>{
 const root=mkdtempSync(join(tmpdir(),"gateway-review-")),repo=join(root,"repo");mkdirSync(repo);
 const git=(...args)=>execFileSync("git",["-C",repo,...args],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
 try{
  git("init","-b","main");git("config","user.name","Fixture");git("config","user.email","fixture@example.com");git("remote","add","origin","https://github.com/owner/repo.git");
  mkdirSync(join(repo,"src"));writeFileSync(join(repo,"src","fixture.txt"),"before\n");git("add",".");git("commit","-m","base");
  const baseSha=git("rev-parse","HEAD"),patchPath=join(root,"fixture.patch");writeFileSync(join(repo,"src","fixture.txt"),"after\n");writeFileSync(patchPath,execFileSync("git",["-C",repo,"diff"],{encoding:"utf8"}));git("restore","src/fixture.txt");
  const patchSha=sha(readFileSync(patchPath)),cfg={repository:repo,patchPath,baseSha,patchSha,branch:"gateway/review-fixture",approved:true};
  assert.equal(normalizeDestination("https://github.com/owner/repo.git"),"github.com/owner/repo");assert.equal(normalizeDestination("git@gitlab.com:group/sub/repo.git"),"gitlab.com/group/sub/repo");
  assert.equal(normalizeDestination("https://github.com@evil.example/owner/repo"),null);
  assert.throws(()=>deliverReviewedPatch({...cfg,push:true,destination:"github.com/other/repo"}),/destination/);
  assert.throws(()=>deliverReviewedPatch({...cfg,patchSha:"0".repeat(64)}),/digest/);
  const delivered=deliverReviewedPatch(cfg);assert.equal(delivered.delivery,"local-branch-created");assert.equal(git("branch","--show-current"),cfg.branch);assert.equal(readFileSync(join(repo,"src","fixture.txt"),"utf8"),"after\n");assert.equal(delivered.buildTests,"not-executed");
 }finally{rmSync(root,{recursive:true,force:true});}
});
