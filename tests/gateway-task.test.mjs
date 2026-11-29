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
 const c=configuration({mode:"answer",prompt:"x",models:["x:free"],allowHosted:true},{GATEWAY_GROQ_KEY:"key"});
 assert.equal(c.config.session.groq.confirmed,false);assert.equal(c.config.session.allowTraining,false);
});
