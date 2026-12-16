import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomBytes} from "node:crypto";
import {runApprovedText,listApprovedText} from "../backend/direct-service.mjs";
import {hostedWorkflow} from "../backend/hosted-workflow.mjs";
const digest=x=>createHash("sha256").update(x).digest("hex");
const subject="github:123",other="github:456",model="fixture-model",key="fixture-not-a-real-provider-secret";
function fixture(){
 let now=Date.UTC(2026,0,1,12),calls=[],rows=new Map();
 const session={subject,expires:now+3600000};
 const approval={subject,provider:"cerebras",model,modality:"text",additionalSpendLimit:0,providerEnforcedNonBillable:true,commercialUseApproved:true,billingEvidenceRef:"fixture/billing",termsEvidenceRef:"fixture/terms",expires:now+3600000,keySha256:digest(key),maxOutputTokens:1024,maxCallsPerHour:10};
 const env={GATEWAY_NATIVE_TEXT_ENABLED:"true",GATEWAY_NATIVE_TEXT_APPROVALS:JSON.stringify([approval]),GATEWAY_NATIVE_CEREBRAS_API_KEY:key,GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT:"1",GATEWAY_HOSTED_WORKFLOW_ENABLED:"true",GATEWAY_VAULT_KEY:randomBytes(32).toString("base64")};
 const store={create:async(k,v)=>{if(rows.has(k))return false;rows.set(k,v);return true;},read:async k=>{const row=rows.get(k);return row?.expires>now?row:null;},compareAndSwap:async(k,rev,v)=>{if(rows.get(k)?.revision!==rev)return false;rows.set(k,v);return true;},removeIfRevision:async(k,rev)=>rows.get(k)?.revision===rev&&rows.delete(k)};
 const request={provider:"cerebras",model,prompt:"Security fixture task",consent:true};
 const fetcher=async(url,o)=>{assert.equal(new URL(url).hostname,"api.cerebras.ai");calls.push(o.method);if(o.method==="GET")return Response.json({data:[{id:model}]});assert.equal(o.method,"POST");return Response.json({model,choices:[{finish_reason:"stop",message:{content:"Fixture result"}}]});};
 const ctx={session,env,store,fetcher,clock:()=>now};
 return {ctx,approval,request,calls,rows,advance:n=>now+=n,run:patch=>runApprovedText({...ctx,request,...patch})};
}
test("unknown account cannot enumerate or execute another account's route",async()=>{
 const f=fixture(),session={...f.ctx.session,subject:other};
 assert.deepEqual(listApprovedText({...f.ctx,session}).models,[]);
 await assert.rejects(f.run({session}),/reviewed_nonbillable_route_required/);
 for(const extra of [{subject},{credential:key},{additionalSpendLimit:0},{approval:f.approval}]){
  await assert.rejects(f.run({session,request:{...f.request,...extra}}),/invalid_request/);
 }
 assert.deepEqual(f.calls,[]);assert.equal(f.rows.size,0);
});
test("missing spend protection, unknown terms and credential mismatch block before any provider traffic",async()=>{
 for(const patch of [{additionalSpendLimit:1},{providerEnforcedNonBillable:false},{billingEvidenceRef:""},{commercialUseApproved:false},{termsEvidenceRef:""},{keySha256:"0".repeat(64)}]){
  const f=fixture();f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS=JSON.stringify([{...f.approval,...patch}]);
  await assert.rejects(f.run(),/reviewed_nonbillable_route_required/);assert.deepEqual(f.calls,[]);assert.equal(f.rows.size,0);
 }
});
test("zero account allowance denies execution without provider traffic",async()=>{
 const f=fixture();Object.assign(f.ctx.env,{GATEWAY_ACCOUNT_LIMITS_ENABLED:"true",GATEWAY_FREE_TEXT_DAILY_LIMIT:"0",GATEWAY_FREE_MEDIA_DAILY_LIMIT:"0"});
 await assert.rejects(f.run(),/account_daily_limit/);assert.deepEqual(f.calls,[]);
});
test("concurrent callers cannot exceed a shared single-slot allowance",async()=>{
 const f=fixture();const settled=await Promise.allSettled(Array.from({length:12},()=>f.run()));
 assert.equal(settled.filter(x=>x.status==="fulfilled").length,1);
 for(const x of settled.filter(x=>x.status==="rejected"))assert.match(x.reason.message,/gateway_quota_exhausted/);
 assert.deepEqual(f.calls,["GET","POST"]);
 assert.equal(settled.find(x=>x.status==="fulfilled").value.accountCostVerified,false);
});
test("session expiry during catalog discovery prevents inference dispatch",async()=>{
 const f=fixture();await assert.rejects(f.run({fetcher:async(u,o)=>{const res=await f.ctx.fetcher(u,o);if(o.method==="GET")f.advance(3600000);return res;}}));
 assert.deepEqual(f.calls,["GET"]);
});
test("positive reported cost is rejected without automatic retry or fallback",async()=>{
 const f=fixture();await assert.rejects(f.run({fetcher:async(u,o)=>{const response=await f.ctx.fetcher(u,o);if(o.method==="GET")return response;return Response.json({...await response.json(),usage:{cost:0.01}});}}),/unexpected_reported_cost/);
 assert.deepEqual(f.calls,["GET","POST"]);
});
test("workflow state is account-bound even if the encrypted row is copied to another account",async()=>{
 const f=fixture(),id="b".repeat(32),raw={id,task:"Security fixture task",workflow:{mode:"manual",kind:"engineering",strategy:"balanced",maxAttempts:2,steps:[{id:"s1",role:"develop",model:"native::cerebras::"+model,dependsOn:[]},{id:"s2",role:"review",model:"native::cerebras::"+model,dependsOn:["s1"]}]},consent:true,shareCandidate:true,persistConsent:true};
 const start=await hostedWorkflow(f.ctx,"start",raw),foreign={...f.ctx,session:{...f.ctx.session,subject:other}};
 assert.equal(start.nextStage,"s1");
 for(const [action,request] of [["status",{id}],["advance",{id,revision:start.revision,stageId:"s1",approve:true}],["cancel",{id,revision:start.revision}],["delete",{id}]]){
  await assert.rejects(hostedWorkflow(foreign,action,request),/workflow_not_found/);
 }
 const ownRef="workflow/"+digest(subject)+"/"+id,otherRef="workflow/"+digest(other)+"/"+id;
 const row=f.rows.get(ownRef);assert.ok(row?.sealed);assert.ok(!JSON.stringify(row).includes(raw.task));
 f.rows.set(otherRef,{...row});
 await assert.rejects(hostedWorkflow(foreign,"status",{id}),/workflow_state_unavailable/);
 await assert.rejects(hostedWorkflow({...f.ctx,session:{...f.ctx.session,expires:f.ctx.clock()}},"status",{id}),/identity_required/);
 assert.deepEqual(f.calls,[]);
});
