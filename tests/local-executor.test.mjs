import test from "node:test";
import assert from "node:assert/strict";
import {createLocalExecutor} from "../site/fact-check/local-executor.mjs";
const model={id:"fixture",license:"Apache-2.0",revision:"a".repeat(40),verified:true};
test("unapproved models never reach loader",async()=>{
 const runtime=createLocalExecutor({models:[{...model,verified:false}],load:()=>assert.fail("loader called")});
 await assert.rejects(runtime.run("fixture","hello"),/not approved/);
});
test("download defaults to denied and generation is bounded",async()=>{
 let disposed=false;
 const runtime=createLocalExecutor({models:[model],load:async(m,o)=>{
 assert.equal(o.localOnly,true);
 return {generate:async(p,o)=>{assert.equal(o.maxNewTokens,512);return "fixture response";},dispose:()=>{disposed=true;}};
 }});
 assert.equal((await runtime.run("fixture","hello")).answer,"fixture response");
 assert.equal(disposed,true);
});
test("aborted generation cannot produce an answer and releases lock",async()=>{
 const controller=new AbortController();let disposed=0;
 const runtime=createLocalExecutor({models:[model],load:async()=>({generate:async()=>{controller.abort();return "discard";},dispose:()=>{disposed++;}})});
 await assert.rejects(runtime.run("fixture","hello",{signal:controller.signal}),{name:"AbortError"});
 assert.equal(disposed,1);
 assert.equal((await runtime.run("fixture","hello")).answer,"discard");
});
test("explicit download consent is passed to loader",async()=>{
 const runtime=createLocalExecutor({models:[model],load:async(m,o)=>{assert.equal(o.localOnly,false);return {generate:async()=>"fixture"};}});
 await runtime.run("fixture","hello",{allowDownload:true});
});
