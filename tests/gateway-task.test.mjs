import test from "node:test";
import assert from "node:assert/strict";
import {configuration,execute} from "../scripts/gateway-task.mjs";
test("runner performs local examination without networking",async()=>{
 const r=await execute({mode:"examine",prompt:"TODO: check this",models:[]},{},()=>{throw Error("network forbidden");});
 assert.equal(r.validation,"not-executed");assert.equal(r.findings.findings[0].rule,"unfinished-work");
});
test("runner refuses unapproved hosted/public publication and credential patterns",()=>{
 assert.throws(()=>configuration({mode:"answer",prompt:"x",models:["x:free"]}));
 assert.throws(()=>configuration({mode:"deliver",prompt:"x"},{GATEWAY_PUBLIC_ARTIFACT:"1"}));
 assert.throws(()=>configuration({mode:"develop",prompt:'password = "fake-secret-value"',models:["x:free"],allowHosted:true}));
 const c=configuration({mode:"answer",prompt:"x",models:["native::groq::fixture"],allowHosted:true},{GATEWAY_OPENROUTER_KEY:"fixture-key",GATEWAY_GROQ_KEY:"key"});
 assert.equal(c.config.key,"");assert.equal(c.config.session.nativeOnly,true);assert.equal(c.config.session.allowTraining,false);assert.ok(!JSON.stringify(c).includes("fixture-key"));
 assert.throws(()=>configuration({mode:"answer",prompt:"x",models:["x/model:free"],allowHosted:true}),/native model IDs/);
});

test("legacy CLI hosted tasks cannot contact providers even with old credentials",async()=>{
 let calls=0;const fetcher=async()=>{calls++;throw Error("network forbidden");};
 await assert.rejects(execute({mode:"answer",prompt:"x",allowHosted:true,models:["native::groq::fixture"]},{GATEWAY_OPENROUTER_KEY:"old-key"},fetcher),/native-automation/);
 await assert.rejects(execute({mode:"answer",prompt:"x",allowHosted:true,models:["legacy/model:free"]},{GATEWAY_OPENROUTER_KEY:"old-key"},fetcher),/native model IDs/);
 assert.equal(calls,0);
});
