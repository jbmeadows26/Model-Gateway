import test from "node:test";
import assert from "node:assert/strict";
import {nativeInventory,route,validateSelection,run,discoverProviders} from "../site/fact-check/engine.mjs";
const id="native::openai::fixture-model",expires=Date.now()+600000;
test("native-only account discovers and runs a direct route with no OpenRouter key",async()=>{
 const calls=[],fetcher=async(url,opts)=>{
  calls.push(url);
  assert.equal(opts.credentials,"same-origin");
  if(url==="/api/gateway/native/models")return Response.json({enabled:true,models:[{provider:"openai",model:"fixture-model",maxOutputTokens:512,expires,status:"approved-not-live-tested"}]});
  assert.equal(url,"/api/gateway/native/infer");
  const body=JSON.parse(opts.body);assert.deepEqual(body,{provider:"openai",model:"fixture-model",prompt:"hello",consent:true,maxOutputTokens:512});
  assert.equal(opts.headers.Authorization,undefined);
  return Response.json({provider:"openai",model:"fixture-model",answer:"native fixture",status:"answered"});
 };
 const session={native:true,nativeOnly:true,nativeLimits:{[id]:512}};
 const inventory=await discoverProviders(session,fetcher);assert.equal(inventory.models.length,1);
 assert.throws(()=>validateSelection("hello",[id],inventory.models,"answer",{}));
 const report=await run({prompt:"hello",models:[id],mode:"answer",available:inventory.models,session,consent:true},fetcher);
 assert.equal(report.answers[0].answer,"native fixture");assert.equal(report.answers[0].accountCostVerified,false);
 assert.deepEqual(calls,["/api/gateway/native/models","/api/gateway/native/infer"]);
});
test("expired and unapproved native entries never become selectable",async()=>{
 const inventory=await nativeInventory(async()=>Response.json({enabled:true,models:[{provider:"openai",model:"expired",maxOutputTokens:512,expires:0,status:"approved-not-live-tested"},{provider:"openai",model:"unapproved",maxOutputTokens:512,expires,status:"listed"}]}));
 assert.deepEqual(inventory.models,[]);
 assert.equal(route("native::fake::model"),null);
});

test("unexpected provider charge stops subsequent independent batches",async()=>{
 const models=["native::openai::one","native::anthropic::two","native::gemini::three"];
 const available=models.map(id=>({...route(id),id,native:true,expires,maxOutputTokens:512}));
 let calls=0;
 const report=await run({prompt:"hello",models,mode:"answer",available,session:{native:true},consent:true},async()=>{
  calls++;return Response.json({error:"unexpected_reported_cost"},{status:502});
 });
 assert.equal(report.status,"blocked-provider-policy");assert.equal(calls,2);
 assert.equal(report.answers[0].reason,"Unexpected reported cost");
});

test("native response retains bounded server receipt without trusting unrelated fields",async()=>{
 const available=[{...route(id),id,native:true,expires,maxOutputTokens:512}];
 const receipt={schema:"gateway.execution-receipt.v1",provider:"openai",requestedModel:"fixture-model",reportedModel:"fixture-model",status:"answered",executionId:"aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",promptSha256:"a".repeat(64),outputSha256:"b".repeat(64),durationMs:31,usage:{input:0,output:null},billingVerified:true,qualityVerified:true,credential:"DO-NOT-EXPORT"};
 const runWith=async(receipt)=>run({prompt:"hello",models:[id],mode:"answer",available,session:{native:true},consent:true},async()=>Response.json({provider:"openai",model:"fixture-model",answer:"fixture",status:"answered",receipt}));
 const report=await runWith(receipt),e=report.answers[0].receipt;
 assert.equal(e.executionId,receipt.executionId);assert.equal(e.durationMs,31);assert.deepEqual(e.usage,{input:0,output:null});
 assert.equal(e.billingVerified,false);assert.equal(e.qualityVerified,false);assert.ok(!JSON.stringify(report).includes("DO-NOT-EXPORT"));
 assert.equal((await runWith({...receipt,reportedModel:"wrong"})).answers[0].receipt,undefined);
 assert.equal((await runWith({...receipt,outputSha256:"invalid"})).answers[0].receipt,undefined);
});
