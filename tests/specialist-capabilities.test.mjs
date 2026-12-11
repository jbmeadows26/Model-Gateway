import test from "node:test";
import assert from "node:assert/strict";
import {rankModels,localAvailability,runLocalPrompt,analyzeAttachment} from "../site/fact-check/engine.mjs";
import {workflowDefaults,normalizeWorkflow} from "../site/fact-check/orchestrator.mjs";
import {executeDirectText,describeApprovedRoute} from "../backend/direct-execution.mjs";
import {createHash} from "node:crypto";
test("reviewed specialist evidence outranks name heuristics without mutating inventory",()=>{
 const rows=[{id:"native::openai::coder"},{id:"native::anthropic::general",capabilities:{basis:"operator-reviewed",roles:["develop"],scores:{develop:.9},sampleCount:10}}];
 assert.equal(rankModels(rows,{role:"develop",strategy:"quality"})[0].id,rows[1].id);
 assert.equal(rows[0].id,"native::openai::coder");
 assert.equal(rankModels(rows,{role:"develop",used:new Set([rows[1].id])})[0].id,rows[0].id);
});
test("document and data workflows include independent review and consolidation",()=>{
 for(const kind of ["documents","data"]){const w=normalizeWorkflow({kind,mode:"automatic",strategy:"balanced"});assert.deepEqual(w.steps.map(s=>s.role),[kind,"review","consolidate"]);assert.deepEqual(workflowDefaults(kind)[2].dependsOn,["s1","s2"]);}
});
test("local model requires supported runtime and explicit download permission",async()=>{
 assert.equal(await localAvailability(null),"unavailable");
 let calls=0,destroyed=0;
 const api={availability:async()=>"downloadable",create:async()=>{calls++;return {prompt:async p=>"Local: "+p,destroy:()=>destroyed++};}};
 await assert.rejects(runLocalPrompt("test",{api}),/download requires/);assert.equal(calls,0);
 const r=await runLocalPrompt("test",{api,allowDownload:true});assert.equal(r.answer,"Local: test");assert.equal(calls,1);assert.equal(destroyed,1);
});
test("attachment browser dispatch requires exact native route, MIME and consent",async()=>{
 const model={id:"native::gemini::test",maxOutputTokens:512,attachmentMimeTypes:["image/png"]},attachment={mimeType:"image/png",data:"iVBORw0KGgo="};
 await assert.rejects(analyzeAttachment(model,"test",attachment,false,()=>assert.fail("network")));
 const result=await analyzeAttachment(model,"test",attachment,true,async(url,opts)=>{assert.equal(url,"/api/gateway/native/infer");assert.equal(opts.credentials,"same-origin");assert.deepEqual(JSON.parse(opts.body).attachment,attachment);return Response.json({provider:"gemini",model:"test",status:"answered",answer:"fixture"});});
 assert.equal(result.answer,"fixture");
});
const now=1700000000000,credential="fixture-only-key-not-real",subject="github:123",provider="gemini",model="test";
const approval={subject,provider,model,modality:"text",additionalSpendLimit:0,providerEnforcedNonBillable:true,commercialUseApproved:true,billingEvidenceRef:"fixture/billing",termsEvidenceRef:"fixture/terms",expires:now+3600000,keySha256:createHash("sha256").update(credential).digest("hex"),maxOutputTokens:512,maxCallsPerHour:2,attachmentMimeTypes:["image/png"],multimodalEvidenceRef:"fixture/media"};
test("server separately authorizes and validates attachment before any dispatch",async()=>{
 const attachment={mimeType:"image/png",data:"iVBORw0KGgo="},base={provider,model,prompt:"test",subject,credential,approval,enabled:true,consent:true,clock:()=>now,reserve:async()=>true,attachment};
 await assert.rejects(executeDirectText({...base,approval:{...approval,multimodalEvidenceRef:null},fetcher:()=>assert.fail("network")}),/multimodal_approval_required/);
 await assert.rejects(executeDirectText({...base,attachment:{...attachment,data:"YWJjZA=="},fetcher:()=>assert.fail("network")}),/invalid_attachment/);
 const calls=[];
 const result=await executeDirectText({...base,fetcher:async(url,opts)=>{calls.push(url);if(opts.method==="GET")return Response.json({models:[{name:"models/test",supportedGenerationMethods:["generateContent"]}]});assert.deepEqual(JSON.parse(opts.body).contents[0].parts[1].inlineData,attachment);return Response.json({modelVersion:"test",candidates:[{finishReason:"STOP",content:{parts:[{text:"fixture"}]}}]});}});
 assert.equal(result.answer,"fixture");assert.equal(calls.length,2);
 assert.deepEqual(describeApprovedRoute({provider,model,subject,credential,approval,now}).attachmentMimeTypes,["image/png"]);
});

test("deterministic evaluation distinguishes complete scores from missing answers and rejects duplicate samples",async()=>{
 const {evaluate,CASES,SUITE_VERSION}=await import("../scripts/evaluate-models.mjs");
 const input={provider:"fixture",model:"fixture-model",suite:SUITE_VERSION,responses:CASES.map(c=>({id:c.id,answer:c.expected}))};
 const scored=evaluate(input);
 assert.equal(scored.liveVerified,false);
 assert.ok(Object.values(scored.roles).every(r=>r.complete&&r.score===1&&r.total>=5));
 const partial=evaluate({...input,responses:[input.responses[0]]});
 assert.equal(partial.roles.answer.score,.2);assert.equal(partial.roles.answer.complete,false);
 assert.throws(()=>evaluate({...input,responses:[input.responses[0],input.responses[0]]}));
});

test("only exact-route, complete, unexpired operator-reviewed probes enter native ranking evidence",()=>{
 const c={evidenceRef:"review/roles",roles:["data"],benchmarkEvidenceRef:"legacy",sampleCount:100,scores:{data:1}},base={provider,model,subject,credential,now};
 const read=capabilities=>describeApprovedRoute({...base,approval:{...approval,capabilities}}).capabilities;
 assert.deepEqual(read(c).scores,{});
 const benchmark={schema:"gateway.reviewed-benchmark.v1",suite:"gateway-exact-v1",provider,model,source:"independently-reviewed-live",reviewRef:"review/probes",reportSha256:"a".repeat(64),reviewedAt:now-1000,expires:now+1000,roles:{data:{total:5,answered:5,correct:4}}};
 assert.equal(read({...c,benchmark}).scores.data,.8);
 for(const b of [{...benchmark,model:"different"},{...benchmark,expires:now},{...benchmark,source:"fixture"},{...benchmark,roles:{data:{total:5,answered:4,correct:4}}}])assert.deepEqual(read({...c,benchmark:b}).scores,{});
});

test("browser download progress is bounded and aborted sessions cannot publish an answer",async()=>{
 const progress=[],controller=new AbortController();let destroyed=0,prompted=0;
 const api={availability:async()=>"downloadable",create:async options=>{assert.equal(options.signal,controller.signal);options.monitor({addEventListener:(name,fn)=>{assert.equal(name,"downloadprogress");for(const loaded of [-1,0,.5,1,2,NaN])fn({loaded});}});return {prompt:async()=>{prompted++;controller.abort();return "must not publish";},destroy:()=>destroyed++};}};
 await assert.rejects(runLocalPrompt("task",{api,allowDownload:true,signal:controller.signal,onProgress:x=>progress.push(x)}),{name:"AbortError"});assert.deepEqual(progress,[0,.5,1]);assert.equal(prompted,1);assert.equal(destroyed,1);
 await assert.rejects(runLocalPrompt("task",{api,allowDownload:true,signal:controller.signal}),{name:"AbortError"});assert.equal(prompted,1);
});
