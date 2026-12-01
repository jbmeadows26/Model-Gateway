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
