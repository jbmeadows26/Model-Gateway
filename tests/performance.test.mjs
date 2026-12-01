import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {CASES,SUITE_VERSION} from "../scripts/evaluate-models.mjs";
import {runEvaluation} from "../scripts/run-model-evaluation.mjs";
import {summarizeAttempts,hostedPerformance} from "../backend/performance.mjs";
const now=Date.now(),subject="automation:fixture",provider="cerebras",model="test-model",key="private-fixture-credential";
function fixture(){
 const approval={subject,provider,model,modality:"text",additionalSpendLimit:0,providerEnforcedNonBillable:true,commercialUseApproved:true,billingEvidenceRef:"fixture/billing",termsEvidenceRef:"fixture/terms",expires:now+3600000,keySha256:createHash("sha256").update(key).digest("hex"),maxOutputTokens:512,maxCallsPerHour:10};
 const env={GATEWAY_NATIVE_AUTOMATION_ENABLED:"true",GATEWAY_NATIVE_EVALUATION_ENABLED:"true",GATEWAY_NATIVE_AUTOMATION_SUBJECT:subject,GATEWAY_NATIVE_TEXT_ENABLED:"true",GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT:"20",GATEWAY_NATIVE_CEREBRAS_API_KEY:key,GATEWAY_NATIVE_TEXT_APPROVALS:JSON.stringify([approval])};
 const map=new Map(),store={create:async(k,v)=>{if(map.has(k))return false;map.set(k,v);return true;}};
 let calls=0,posts=0;
 const fetcher=async(url,opt)=>{calls++;if(opt.method==="GET")return Response.json({data:[{id:model}]});posts++;const prompt=JSON.parse(opt.body).messages[0].content,c=CASES.find(c=>c.prompt===prompt);return Response.json({model,usage:{prompt_tokens:7,completion_tokens:3},choices:[{finish_reason:"stop",message:{content:c.expected}}]});};
 return {env,store,fetcher,clock:()=>now,calls:()=>calls,posts:()=>posts,raw:{provider,model,role:"answer",consent:true,maxAttempts:5,suite:SUITE_VERSION}};
}
test("benchmark uses only approved exact native route, bounds attempts, retains no raw answers",async()=>{
 const f=fixture(),r=await runEvaluation(f.raw,f);assert.equal(f.posts(),5);assert.equal(r.score.correct,5);assert.equal(r.score.complete,true);assert.equal(r.liveVerified,false);assert.equal(r.routingAdmission,false);assert.equal(r.performance.models[0].reportedInputTokens,35);assert.equal(r.performance.actualCost,null);assert.equal(r.rawAnswersRetained,false);assert.ok(!JSON.stringify(r).includes(key));assert.ok(!JSON.stringify(r).includes(CASES[0].prompt));
});
test("benchmark rejects missing consent, flags, budget and route before network",async()=>{
 const f=fixture();for(const raw of [{...f.raw,consent:false},{...f.raw,maxAttempts:6},{...f.raw,model:"unknown"}])await assert.rejects(runEvaluation(raw,f));
 await assert.rejects(runEvaluation(f.raw,{...f,env:{...f.env,GATEWAY_NATIVE_EVALUATION_ENABLED:"false"}}));assert.equal(f.calls(),0);
});
test("uncertain outcome halts the suite and preserves missing-answer denominator",async()=>{
 const f=fixture(),r=await runEvaluation(f.raw,{...f,fetcher:async(u,o)=>{if(o.method==="POST")throw Error("lost response");return f.fetcher(u,o);}});
 assert.equal(r.attempted,1);assert.equal(r.score.total,5);assert.equal(r.score.answered,0);assert.equal(r.score.complete,false);assert.equal(r.stopReason,"uncertain_provider_outcome");
});
test("performance keeps missing token measurements and unobserved intent distinct",()=>{
 const r=summarizeAttempts([{model:"native::cerebras::x",status:"answered",usage:{input:0},durationMs:20},{model:"native::cerebras::x",status:"uncertain"}],{planned:3});
 assert.equal(r.unobservedAttempts,1);assert.equal(r.models[0].reportedInputTokens,0);assert.equal(r.models[0].inputTokenSamples,1);assert.equal(r.models[0].reportedOutputTokens,null);assert.equal(r.models[0].meanDurationMs,20);assert.equal(r.costPerVerifiedTask,null);
 assert.equal(hostedPerformance({attempts:1,stages:[]}).unobservedAttempts,1);
 assert.throws(()=>summarizeAttempts([{model:"x",status:"verified"}]));
});
