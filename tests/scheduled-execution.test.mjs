import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomBytes} from "node:crypto";
import {executeHostedSchedule,readHostedScheduleReport} from "../scripts/hosted-schedule.mjs";
import {runScheduledTick,scheduledPlanDigest,sealScheduledReport,openScheduledReport} from "../scripts/scheduled-execution.mjs";
const hash=s=>createHash("sha256").update(s).digest("hex"),key="fixture-only-native-key",subject="automation:fixture",model="fixture-model",id="native::cerebras::"+model;
function fixture(){
 // Anchor the simulated noon window to today's UTC date: browser inventory also checks real-time approval expiry.
 const today=new Date();let now=Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate(),12,5),calls=0,posts=0;const map=new Map(),reports=[];
 const raw={schema:"gateway.scheduled-plan.v1",id:"daily-review",subject,validFrom:now-3600000,expires:now+86400000,utcMinute:720,windowMinutes:15,task:{mode:"workflow",prompt:"Private fixture task",allowHosted:true,workflow:{mode:"manual",kind:"answer",strategy:"balanced",failover:false,maxAttempts:1,steps:[{id:"s1",role:"answer",model:id,dependsOn:[]}]}}};
 const approval={subject,provider:"cerebras",model,modality:"text",keySha256:hash(key),expires:now+172800000,additionalSpendLimit:0,providerEnforcedNonBillable:true,commercialUseApproved:true,billingEvidenceRef:"fixture/billing",termsEvidenceRef:"fixture/terms",maxCallsPerHour:10,maxOutputTokens:512};
 const env={GATEWAY_SCHEDULED_EXECUTION_ENABLED:"true",GATEWAY_SCHEDULE_PLAN_SHA256:scheduledPlanDigest(raw),GATEWAY_NATIVE_AUTOMATION_ENABLED:"true",GATEWAY_NATIVE_AUTOMATION_SUBJECT:subject,GATEWAY_NATIVE_TEXT_ENABLED:"true",GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT:"20",GATEWAY_NATIVE_CEREBRAS_API_KEY:key,GATEWAY_NATIVE_TEXT_APPROVALS:JSON.stringify([approval])};
 const store={create:async(k,v)=>{if(map.has(k))return false;map.set(k,v);return true;},compareAndSwap:async(k,revision,v)=>{if(map.get(k)?.revision!==revision)return false;map.set(k,v);return true;}};
 const fetcher=async(url,opt)=>{calls++;if(opt.method==="GET")return Response.json({data:[{id:model}]});posts++;return Response.json({model,choices:[{finish_reason:"stop",message:{content:"Private fixture response"}}]});};
 const ctx={env,store,fetcher,clock:()=>now,persist:async r=>{reports.push(r);}};
 return {raw,ctx,map,reports,calls:()=>calls,posts:()=>posts,advance:ms=>now+=ms,approve:()=>{env.GATEWAY_SCHEDULE_PLAN_SHA256=scheduledPlanDigest(raw);}};
}
test("one approved daily slot, concurrent duplicate suppression, no private content in shared store",async()=>{
 const f=fixture(),r=await Promise.all([runScheduledTick(f.raw,f.ctx),runScheduledTick(f.raw,f.ctx)]);
 assert.deepEqual(r.map(x=>x.status).sort(),["already-reserved","responses-review-required"]);
 assert.equal(f.posts(),1);assert.equal(f.reports.length,1);assert.ok(!JSON.stringify([...f.map.values()]).includes("Private fixture"));assert.equal(f.reports[0].summary.validation,"not-executed");
 f.raw.task.prompt="New fixture";f.approve();assert.equal((await runScheduledTick(f.raw,f.ctx)).status,"already-reserved");assert.equal(f.posts(),1);
});
test("disabled, changed approval, wrong principal, automatic route and CI are refused before network",async()=>{
 const f=fixture();
 for(const env of [{...f.ctx.env,GATEWAY_SCHEDULED_EXECUTION_ENABLED:"false"},{...f.ctx.env,GATEWAY_NATIVE_AUTOMATION_SUBJECT:"automation:other"},{...f.ctx.env,CI:"true"},{...f.ctx.env,GATEWAY_PUBLIC_ARTIFACT:"1"}])await assert.rejects(runScheduledTick(f.raw,{...f.ctx,env}));
 f.raw.task.prompt="Changed";await assert.rejects(runScheduledTick(f.raw,f.ctx),/not_approved/);
 f.raw.task.workflow.mode="automatic";f.approve();await assert.rejects(runScheduledTick(f.raw,f.ctx),/exact_workflow/);assert.equal(f.calls(),0);
});
test("outside execution window is skipped and expired plan refused",async()=>{
 const f=fixture();f.advance(20*60000);assert.equal((await runScheduledTick(f.raw,f.ctx)).status,"outside-window");assert.equal(f.map.size,0);
 f.advance(86400000);await assert.rejects(runScheduledTick(f.raw,f.ctx),/window_invalid/);assert.equal(f.calls(),0);
});
test("removed model approval blocks before reservation and network",async()=>{
 const f=fixture();f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS="[]";await assert.rejects(runScheduledTick(f.raw,f.ctx),/route_not_approved/);assert.equal(f.map.size,0);assert.equal(f.calls(),0);
});
test("lost report persistence keeps slot terminal; no automatic replay",async()=>{
 const f=fixture();await assert.rejects(runScheduledTick(f.raw,{...f.ctx,persist:async()=>{throw Error("disk failed");}}),/outcome_uncertain/);
 assert.equal(f.posts(),1);assert.equal((await runScheduledTick(f.raw,f.ctx)).status,"already-reserved");assert.equal(f.posts(),1);
 assert.equal([...f.map.values()].find(x=>x.plan)?.status,"uncertain");
});
test("window expiry during catalog lookup blocks inference",async()=>{
 const f=fixture(),original=f.ctx.fetcher;
 f.ctx.fetcher=async(u,o)=>{const r=await original(u,o);if(o.method==="GET")f.advance(11*60000);return r;};
 const r=await runScheduledTick(f.raw,f.ctx);assert.equal(r.status,"incomplete-review-required");assert.equal(f.posts(),0);
});
test("encrypted reports authenticate contents and never expose plaintext",()=>{
 const key=randomBytes(32).toString("base64"),raw={summary:{status:"review-required"},report:{task:"Private fixture task"}},sealed=sealScheduledReport(raw,key);
 assert.ok(!sealed.includes(raw.report.task));assert.deepEqual(openScheduledReport(sealed,key),raw);
 assert.throws(()=>openScheduledReport(sealed,randomBytes(32).toString("base64")),/authentication_failed/);
 const r=JSON.parse(sealed);r.data=(r.data[0]==="A"?"B":"A")+r.data.slice(1);assert.throws(()=>openScheduledReport(JSON.stringify(r),key),/authentication_failed/);
});

test("lost upstream response is recorded as uncertain and never retried",async()=>{
 const f=fixture(),original=f.ctx.fetcher;let sends=0;
 f.ctx.fetcher=async(u,o)=>{if(o.method==="POST"){sends++;throw Error("lost response");}return original(u,o);};
 const result=await runScheduledTick(f.raw,f.ctx);
 assert.equal(result.status,"uncertain-review-required");assert.equal(result.dispatchesObserved,1);assert.equal(sends,1);assert.equal(f.reports.length,1);
 assert.equal((await runScheduledTick(f.raw,f.ctx)).status,"already-reserved");assert.equal(sends,1);
});

function hostedFixture(){
 const f=fixture(),sha="a".repeat(40);
 f.raw.windowMinutes=30;f.approve();
 const env={...f.ctx.env,GATEWAY_HOSTED_SCHEDULE_ENABLED:"true",GITHUB_ACTIONS:"true",CI:"true",GITHUB_REPOSITORY:"jbmeadows26/Model-Gateway",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:"jbmeadows26/Model-Gateway/.github/workflows/scheduled-gateway.yml@refs/heads/main",GITHUB_EVENT_NAME:"schedule",GITHUB_SHA:sha,GATEWAY_HOSTED_SCHEDULE_SHA:sha,GATEWAY_HOSTED_SCHEDULE_PLAN:JSON.stringify(f.raw),GATEWAY_SCHEDULE_REPORT_KEY:randomBytes(32).toString("base64")};
 const store={...f.ctx.store,read:async k=>f.map.get(k)||null};
 return {...f,ctx:{...f.ctx,env,store},updatePlan(){env.GATEWAY_HOSTED_SCHEDULE_PLAN=JSON.stringify(f.raw);env.GATEWAY_SCHEDULE_PLAN_SHA256=scheduledPlanDigest(f.raw);}};
}
test("hosted schedule requires exact main workflow and independently approved code SHA",async()=>{
 const f=hostedFixture();
 for(const change of [{GATEWAY_HOSTED_SCHEDULE_ENABLED:"false"},{GITHUB_REF:"refs/pull/1/merge"},{GITHUB_EVENT_NAME:"pull_request"},{GITHUB_WORKFLOW_REF:"other"},{GITHUB_SHA:"b".repeat(40)},{GATEWAY_PUBLIC_ARTIFACT:"1"},{GATEWAY_SCHEDULE_REPORT_KEY:"wrong"}])await assert.rejects(executeHostedSchedule({...f.ctx,env:{...f.ctx.env,...change}}));
 assert.equal(f.calls(),0);assert.equal(f.map.size,0);
});
test("hosted exact approval stores encrypted report only and shares duplicate reservation",async()=>{
 const f=hostedFixture(),r=await executeHostedSchedule(f.ctx);
 assert.equal(r.status,"responses-review-required");assert.equal(f.posts(),1);
 assert.ok(!JSON.stringify([...f.map.values()]).includes("Private fixture"));
 assert.equal((await executeHostedSchedule(f.ctx)).status,"already-reserved");
 const ref={store:f.ctx.store,subject,id:f.raw.id,utcDay:new Date(f.ctx.clock()).toISOString().slice(0,10),key:f.ctx.env.GATEWAY_SCHEDULE_REPORT_KEY,clock:f.ctx.clock};
 const record=await readHostedScheduleReport(ref);assert.equal(record.reservationStatus,"responses-review-required");
 assert.equal(record.report.report.modelResponses[0].answer,"Private fixture response");
 await assert.rejects(readHostedScheduleReport({...ref,subject:"automation:other"}),/unavailable/);
 await assert.rejects(readHostedScheduleReport({...ref,key:randomBytes(32).toString("base64")}),/authentication_failed/);
 const key=[...f.map.keys()].find(k=>k.endsWith("/report")),row=f.map.get(key);f.map.set(key,{...row,sealed:row.sealed+" "});
 await assert.rejects(readHostedScheduleReport(ref),/unavailable/);
});
test("hosted schedule refuses parallel stages and windows outside fixed cron before dispatch",async()=>{
 const f=hostedFixture();
 f.raw.task.workflow.maxAttempts=2;f.raw.task.workflow.steps.push({id:"s2",role:"review",model:id,dependsOn:[]});f.updatePlan();
 await assert.rejects(executeHostedSchedule(f.ctx),/serial_noon/);
 f.raw.task.workflow.steps.pop();f.raw.utcMinute=721;f.updatePlan();
 await assert.rejects(executeHostedSchedule(f.ctx),/serial_noon/);assert.equal(f.calls(),0);
});
test("hosted failed report persistence retains reservation, never retries",async()=>{
 const f=hostedFixture(),create=f.ctx.store.create;
 f.ctx.store.create=async(k,v)=>k.endsWith("/report")?false:create(k,v);
 await assert.rejects(executeHostedSchedule(f.ctx),/outcome_uncertain/);
 assert.equal(f.posts(),1);assert.equal((await executeHostedSchedule(f.ctx)).status,"already-reserved");assert.equal(f.posts(),1);
});
