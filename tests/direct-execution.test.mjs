import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {executeDirectText,DIRECT_TEXT,ALIBABA_FIXTURE,describeApprovedRoute} from "../backend/direct-execution.mjs";
import {runApprovedText} from "../backend/direct-service.mjs";
const now=1700000000000,key="fixture-not-a-real-secret",subject="github:123",model="fixture-model";
const hash=createHash("sha256").update(key).digest("hex");
const approval=provider=>({subject,provider,model,modality:"text",additionalSpendLimit:0,providerEnforcedNonBillable:true,commercialUseApproved:true,billingEvidenceRef:"fixture/billing",termsEvidenceRef:"fixture/terms",expires:now+3600000,keySha256:hash,maxOutputTokens:1024,maxCallsPerHour:2});
const base=provider=>({provider,model,prompt:"Fixture task",subject,credential:key,approval:approval(provider),enabled:true,consent:true,clock:()=>now,reserve:async()=>true});
function mock(provider,mutate=x=>x){
 const calls=[];
 return {calls,fetcher:async(url,options)=>{
  calls.push({url,options});assert.equal(options.redirect,"error");assert.ok(!url.includes(key));
  if(options.method==="GET")return Response.json(provider==="gemini"?{models:[{name:"models/"+model,supportedGenerationMethods:["generateContent"]}]}:provider==="fireworks"?{models:[{name:model}]}:provider==="together"?[{id:model,type:"chat"}]:{data:[{id:model}]});
  assert.equal(options.method,"POST");const body=JSON.parse(options.body);
  assert.ok(!body.tools?.length);assert.equal(body.stream===true,false);
  let result;
  if(provider==="openai"){assert.equal(body.store,false);assert.equal(body.max_output_tokens,512);result={model,status:"completed",output:[{type:"message",role:"assistant",content:[{type:"output_text",text:"ok"}]}]};}
  else if(provider==="anthropic"){assert.equal(options.headers["x-api-key"],key);assert.equal(body.max_tokens,512);result={model,stop_reason:"end_turn",content:[{type:"text",text:"ok"}]};}
  else if(provider==="gemini"){assert.equal(options.headers["x-goog-api-key"],key);assert.equal(body.generationConfig.maxOutputTokens,512);result={modelVersion:model,candidates:[{finishReason:"STOP",content:{parts:[{thought:true,text:"hidden"},{text:"ok"}]}}]};}
  else{assert.equal(body[provider==="groq"?"max_completion_tokens":"max_tokens"],512);result={model,choices:[{finish_reason:"stop",message:{content:"ok"}}]};}
  if(!["anthropic","gemini"].includes(provider))assert.equal(options.headers.Authorization,"Bearer "+key);
  return Response.json(mutate(result));
 }};
}
for(const provider of Object.keys(DIRECT_TEXT).filter(p=>p!=="alibaba"))test("direct "+provider+" protocol, exact model and bounded output",async()=>{
 const f=mock(provider),out=await executeDirectText({...base(provider),fetcher:f.fetcher});
 assert.equal(out.answer,"ok");assert.equal(out.status,"answered");assert.equal(out.accountCostVerified,false);assert.equal(f.calls.length,2);assert.ok(!JSON.stringify(out).includes(key));
});
test("policy failures do not reserve quota or touch provider",async()=>{
 const b=base("openai"),fetcher=()=>assert.fail("network"),reserve=()=>assert.fail("quota");
 for(const patch of [{enabled:false},{consent:false},{subject:"github:456"},{credential:"another-fixture-key"},{maxOutputTokens:4097},{approval:{...b.approval,expires:now}},{approval:{...b.approval,commercialUseApproved:false}},{approval:{...b.approval,additionalSpendLimit:1}},{approval:{...b.approval,providerEnforcedNonBillable:false}},{model:"other"}]){
  await assert.rejects(executeDirectText({...b,...patch,fetcher,reserve}));
 }
});
test("quota, missing model and unexpected identity/cost fail closed",async()=>{
 const b=base("openai");
 await assert.rejects(executeDirectText({...b,reserve:async()=>false,fetcher:()=>assert.fail("network")}),/gateway_quota_exhausted/);
 await assert.rejects(executeDirectText({...b,fetcher:async(u,o)=>{assert.equal(o.method,"GET");return Response.json({data:[]});}}),/model_not_listed/);
 for(const [mutate,error] of [[x=>({...x,model:"other"}),/model_identity_mismatch/],[x=>({...x,usage:{cost:0.01}}),/unexpected_reported_cost/]]){
  const f=mock("openai",mutate);await assert.rejects(executeDirectText({...b,fetcher:f.fetcher}),error);assert.equal(f.calls.length,2);
 }
});
test("truncation remains incomplete and rate limit never retries",async()=>{
 const b=base("openai"),f=mock("openai",x=>({...x,status:"incomplete"}));
 assert.equal((await executeDirectText({...b,fetcher:f.fetcher})).status,"incomplete");
 let calls=0;await assert.rejects(executeDirectText({...b,fetcher:async(u,o)=>{calls++;return o.method==="GET"?Response.json({data:[{id:model}]}):new Response(null,{status:429});}}),/quota_exhausted/);assert.equal(calls,2);
});
test("trusted service ignores no client approval, enforces identity and shared quota",async()=>{
 const f=mock("openai"),map=new Map(),store={create:async(k,v)=>{if(map.has(k))return false;map.set(k,v);return true;}};
 const env={GATEWAY_NATIVE_TEXT_ENABLED:"true",GATEWAY_NATIVE_TEXT_APPROVALS:JSON.stringify([approval("openai")]),GATEWAY_NATIVE_OPENAI_API_KEY:key,GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT:"1"};
 const options={session:{subject,expires:now+100000},request:{provider:"openai",model,prompt:"fixture",consent:true},env,store,fetcher:f.fetcher,clock:()=>now};
 await assert.rejects(runApprovedText({...options,session:null}),/identity_required/);
 await assert.rejects(runApprovedText({...options,request:{...options.request,approval:approval("openai")}}),/invalid_request/);
 assert.equal((await runApprovedText(options)).answer,"ok");
 await assert.rejects(runApprovedText(options),/gateway_quota_exhausted/);
 assert.equal(f.calls.length,2);assert.ok(!JSON.stringify([...map]).includes(key));
});

test("Alibaba exact workspace and fixture only, reviewed free quota, no generic browser route",async()=>{const workspace="fixture",b={...base("alibaba"),workspace,prompt:ALIBABA_FIXTURE,approval:{...approval("alibaba"),workspace,region:"ap-southeast-1",freeQuotaOnlyReviewed:true,dataScope:"public-fixture-only",quotaOnlyEvidenceRef:"fixture/quota-only",dataRegionEvidenceRef:"fixture/region",maxCallsPerHour:1}};let calls=0;const fetcher=async(url,o)=>{calls++;assert.equal(new URL(url).origin,"https://fixture.ap-southeast-1.maas.aliyuncs.com");assert.equal(o.headers.Authorization,"Bearer "+key);if(o.method==="GET")return Response.json({success:true,output:{total:1,page_no:1,page_size:20,models:[{model,inference_metadata:{request_modality:["Text"],response_modality:["Text"]}}]}});assert.equal(new URL(url).pathname,"/compatible-mode/v1/chat/completions");assert.deepEqual(JSON.parse(o.body),{model,messages:[{role:"user",content:ALIBABA_FIXTURE}],stream:false,max_tokens:512});return Response.json({model,choices:[{finish_reason:"stop",message:{content:"323"}}]});};assert.equal((await executeDirectText({...b,fetcher})).answer,"323");assert.equal(calls,2);assert.equal(describeApprovedRoute({...b,now}),null);for(const patch of [{workspace:"other"},{prompt:"customer data"},{approval:{...b.approval,freeQuotaOnlyReviewed:false}},{approval:{...b.approval,region:"other"}},{maxOutputTokens:513},{subject:"automation:fixture"},{attachment:{mimeType:"image/png",data:"fake"}}])await assert.rejects(executeDirectText({...b,...patch,fetcher:()=>assert.fail("network"),reserve:()=>assert.fail("quota")}));});
test("Alibaba service uses server-owned workspace, refuses caller workspace override and unapproved routes",async()=>{const workspace="fixture",a={...approval("alibaba"),workspace,region:"ap-southeast-1",freeQuotaOnlyReviewed:true,dataScope:"public-fixture-only",quotaOnlyEvidenceRef:"fixture/quota-only",dataRegionEvidenceRef:"fixture/region",maxCallsPerHour:1};const env={GATEWAY_NATIVE_TEXT_ENABLED:"true",GATEWAY_NATIVE_TEXT_APPROVALS:JSON.stringify([a]),GATEWAY_NATIVE_DASHSCOPE_API_KEY:key,GATEWAY_NATIVE_ALIBABA_WORKSPACE:workspace,GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT:"1"};const request={provider:"alibaba",model,prompt:ALIBABA_FIXTURE,consent:true};const x={session:{subject,expires:now+100000},request,env,store:{create:async()=>true},clock:()=>now,fetcher:()=>assert.fail("network")};await assert.rejects(runApprovedText({...x,request:{...request,workspace:"evil"}}),/invalid_request/);await assert.rejects(runApprovedText({...x,env:{...env,GATEWAY_NATIVE_ALIBABA_WORKSPACE:"other"}}),/reviewed_nonbillable_route_required/);await assert.rejects(runApprovedText({...x,env:{...env,GATEWAY_NATIVE_TEXT_APPROVALS:"[]"}}),/reviewed_nonbillable_route_required/);});

test("server execution receipt records exact model, content fingerprints, timing and reported usage without secrets",async()=>{
 const b=base("openai"),f=mock("openai",raw=>({...raw,id:"resp_fixture_1",usage:{input_tokens:7,output_tokens:3}}));
 let time=now;
 const result=await executeDirectText({...b,clock:()=>time,fetcher:async(url,options)=>{if(options.method==="POST")time+=21;return f.fetcher(url,options);}});
 const r=result.receipt;
 assert.equal(r.schema,"gateway.execution-receipt.v1");assert.match(r.executionId,/^[0-9a-f-]{36}$/);
 assert.equal(r.provider,"openai");assert.equal(r.requestedModel,model);assert.equal(r.reportedModel,model);
 assert.equal(r.providerResponseId,"resp_fixture_1");assert.equal(r.durationMs,21);assert.deepEqual(r.usage,{input:7,output:3});
 assert.equal(r.promptSha256,createHash("sha256").update(b.prompt).digest("hex"));
 assert.equal(r.outputSha256,createHash("sha256").update("ok").digest("hex"));
 assert.equal(r.billingVerified,false);assert.equal(r.qualityVerified,false);
 assert.ok(!JSON.stringify(r).includes(b.prompt));assert.ok(!JSON.stringify(r).includes(key));
 const noUsage=await executeDirectText({...b,fetcher:mock("openai").fetcher});
 assert.deepEqual(noUsage.receipt.usage,{input:null,output:null});assert.equal(noUsage.receipt.providerResponseId,null);
 assert.notEqual(noUsage.receipt.executionId,r.executionId);
});

test("receipt preserves unknown revision, settings and cost; source identity is server supplied",async()=>{
 const b=base("openai");
 const r=(await executeDirectText({...b,sourceCommit:"a".repeat(40),fetcher:mock("openai",raw=>({...raw,cost:0})).fetcher})).receipt;
 assert.equal(r.sourceCommit,"a".repeat(40));assert.equal(r.modelRevision,null);assert.equal(r.policyVersion,"direct-text-zero-additional-spend.v1");assert.equal(r.reportedCostStatus,"reported-zero");assert.equal(r.billingVerified,false);assert.equal(r.settings.temperature,null);assert.equal(r.settings.maxOutputTokens,b.maxOutputTokens??512);
 const u=(await executeDirectText({...b,sourceCommit:"untrusted",fetcher:mock("openai").fetcher})).receipt;assert.equal(u.sourceCommit,null);assert.equal(u.reportedCostStatus,"unknown");assert.equal(u.settings.seed,null);
});

test("receipt never interprets unrelated cost metadata as reported zero",async()=>{const b=base("openai"),f=mock("openai",raw=>({...raw,usageMetadata:{cost:1}}));assert.equal((await executeDirectText({...b,fetcher:f.fetcher})).receipt.reportedCostStatus,"unknown");});
