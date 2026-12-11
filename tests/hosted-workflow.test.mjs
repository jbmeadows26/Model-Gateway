import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomBytes} from "node:crypto";
import {hostedWorkflow} from "../backend/hosted-workflow.mjs";
const id="a".repeat(32),key="fixture-key-not-for-production",sha=x=>createHash("sha256").update(x).digest("hex"),model="fixture-model",native="native::cerebras::"+model;
function fixture(){
 let now=Date.now(),calls=0;const map=new Map(),session={subject:"github:123",expires:now+3600000};
 const env={GATEWAY_HOSTED_WORKFLOW_ENABLED:"true",GATEWAY_VAULT_KEY:randomBytes(32).toString("base64"),GATEWAY_NATIVE_TEXT_ENABLED:"true",GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT:"20",GATEWAY_NATIVE_CEREBRAS_API_KEY:key,GATEWAY_NATIVE_TEXT_APPROVALS:JSON.stringify([{subject:session.subject,provider:"cerebras",model,modality:"text",keySha256:sha(key),expires:now+3600000,additionalSpendLimit:0,providerEnforcedNonBillable:true,commercialUseApproved:true,billingEvidenceRef:"fixture/billing",termsEvidenceRef:"fixture/terms",maxCallsPerHour:10,maxOutputTokens:512}])};
 const store={read:async k=>{const r=map.get(k);return r?.expires>now?r:null;},create:async(k,v)=>{if(map.has(k))return false;map.set(k,v);return true;},remove:async k=>map.delete(k),removeIfRevision:async(k,rev)=>{const row=map.get(k);if(!row||row.revision!==rev||row.expires<=now)return false;return map.delete(k);},compareAndSwap:async(k,rev,v)=>{const r=map.get(k);if(!r||r.revision!==rev||r.expires<=now)return false;map.set(k,v);return true;}};
 const fetcher=async(url,opts)=>{calls++;assert.equal(new URL(url).hostname,"api.cerebras.ai");return opts.method==="GET"?Response.json({data:[{id:model}]}):Response.json({model,usage:{prompt_tokens:7,completion_tokens:3},choices:[{finish_reason:"stop",message:{content:"Fixture answer"}}]});};
 const ctx={session,env,store,fetcher,clock:()=>now};
 const workflow={mode:"manual",kind:"engineering",strategy:"balanced",maxAttempts:2,steps:[{id:"s1",role:"develop",model:native,dependsOn:[]},{id:"s2",role:"review",model:native,dependsOn:["s1"]}]};
 const raw={id,task:"Private fixture task",workflow,consent:true,shareCandidate:true,persistConsent:true};
 return {ctx,raw,map,calls:()=>calls,advanceTime:n=>now+=n,run:(action,data)=>hostedWorkflow(ctx,action,data)};
}
const approve=(r,stage=r.nextStage)=>({id:r.id,revision:r.revision,stageId:stage,approve:true});
test("create is inference-free; exact approval advances one persisted stage; re-login can recover",async()=>{
 const f=fixture();const start=await f.run("start",f.raw);assert.equal(start.nextStage,"s1");assert.equal(f.calls(),0);
 assert.ok(!JSON.stringify([...f.map.values()]).includes(f.raw.task));
 const r=await f.run("advance",approve(start));assert.equal(r.nextStage,"s2");assert.equal(f.calls(),2);
 assert.ok(!JSON.stringify([...f.map.values()]).includes("Fixture answer"));
 const resumed=await hostedWorkflow({...f.ctx,session:{...f.ctx.session,expires:f.ctx.session.expires+1000}},"status",{id});assert.equal(resumed.revision,r.revision);
 const end=await f.run("advance",approve(resumed));assert.equal(end.status,"review-required");assert.equal(end.validation,"not-executed");assert.equal(end.dispatchAttempts,2);assert.equal(f.calls(),4);
});
test("CAS prevents concurrent duplicate inference and stale revision approval",async()=>{
 const f=fixture(),start=await f.run("start",f.raw);
 const results=await Promise.allSettled([f.run("advance",approve(start)),f.run("advance",approve(start))]);
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1);assert.equal(f.calls(),2);
 await assert.rejects(f.run("advance",approve(start)),/revision_conflict/);
});
test("cross-account, consent, invalid route and unapproved stage rejected",async()=>{
 const f=fixture();await assert.rejects(f.run("start",{...f.raw,persistConsent:false}),/invalid_workflow_request/);
 await assert.rejects(f.run("start",{...f.raw,shareCandidate:false}),/manual_native/);
 const start=await f.run("start",f.raw);
 await assert.rejects(hostedWorkflow({...f.ctx,session:{...f.ctx.session,subject:"github:456"}},"status",{id}),/workflow_not_found/);
 await assert.rejects(f.run("advance",approve(start,"s2")),/stage_approval_required/);assert.equal(f.calls(),0);
});
test("condition skip and independent reviewer policy never certify quality",async()=>{
 const f=fixture();f.raw.workflow.steps[1].when={stage:"s1",check:"local-findings"};
 const start=await f.run("start",f.raw),r=await f.run("advance",approve(start)),end=await f.run("advance",approve(r));
 assert.equal(end.stages[1].status,"skipped-condition");assert.equal(end.qualityVerified,false);assert.equal(f.calls(),2);
 const g=fixture();g.raw.workflow.independentReview=true;const a=await g.run("start",g.raw),b=await g.run("advance",approve(a)),c=await g.run("advance",approve(b));
 assert.equal(c.stages[1].status,"blocked-review-policy");assert.equal(g.calls(),2);
});
test("unknown provider outcome is terminal and cannot retry",async()=>{
 const f=fixture(),start=await f.run("start",f.raw),original=f.ctx.fetcher;
 f.ctx.fetcher=async(u,o)=>{if(o.method==="POST")throw Error("lost response");return original(u,o);};
 const end=await f.run("advance",approve(start));assert.equal(end.status,"uncertain");
 await assert.rejects(f.run("advance",approve(end,"s1")),/not_advanceable/);
});
test("cancel and delete prevent later work, including feature disabled",async()=>{
 const f=fixture(),start=await f.run("start",f.raw);f.ctx.env.GATEWAY_HOSTED_WORKFLOW_ENABLED="false";
 const cancelled=await f.run("cancel",{id,revision:start.revision});assert.equal(cancelled.status,"cancelled");assert.equal(f.calls(),0);
 assert.deepEqual(await f.run("delete",{id}),{deleted:true,id});await assert.rejects(f.run("status",{id}),/workflow_not_found/);
});
test("expired or tampered records fail closed",async()=>{
 const f=fixture();await f.run("start",f.raw);
 const k=[...f.map.keys()].find(k=>k.startsWith("workflow/")),row=f.map.get(k);f.map.set(k,{...row,revision:row.revision+1});
 await assert.rejects(f.run("status",{id}),/state_unavailable/);f.map.set(k,row);
 f.advanceTime(86400001);f.ctx.session.expires=f.ctx.clock()+1000;
 await assert.rejects(f.run("status",{id}),/workflow_not_found/);assert.equal(f.calls(),0);
});
test("live approval is rechecked before inference",async()=>{
 const f=fixture(),start=await f.run("start",f.raw);f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS="[]";
 const r=await f.run("advance",approve(start));assert.equal(r.stages[0].status,"blocked-route");assert.equal(f.calls(),0);
});

test("cancel during provider call prevents completion from resurrecting the workflow",async()=>{
 const f=fixture(),start=await f.run("start",f.raw),original=f.ctx.fetcher;
 let entered,release;const ready=new Promise(r=>entered=r),hold=new Promise(r=>release=r);
 f.ctx.fetcher=async(u,o)=>{if(o.method==="POST"){entered();await hold;}return original(u,o);};
 const pending=f.run("advance",approve(start));const settled=pending.then(value=>({value}),error=>({error}));
 await ready;const running=await f.run("status",{id});assert.equal(running.status,"running");
 await assert.rejects(f.run("delete",{id}),/in_progress/);
 const cancelled=await f.run("cancel",{id,revision:running.revision});assert.equal(cancelled.status,"cancelled");
 release();assert.match((await settled).error.message,/revision_conflict/);
 assert.equal((await f.run("status",{id})).status,"cancelled");
});
test("stale running intent is displayed as uncertain without a retry",async()=>{
 const f=fixture(),start=await f.run("start",f.raw),original=f.ctx.fetcher;
 let entered,release;const ready=new Promise(r=>entered=r),hold=new Promise(r=>release=r);
 f.ctx.fetcher=async(u,o)=>{if(o.method==="POST"){entered();await hold;}return original(u,o);};
 const pending=f.run("advance",approve(start));const settled=pending.then(value=>({value}),error=>({error}));
 await ready;f.advanceTime(90001);
 const uncertain=await f.run("status",{id});assert.equal(uncertain.status,"uncertain");assert.equal(uncertain.nextStage,null);
 await assert.rejects(f.run("advance",approve(uncertain,"s1")),/not_advanceable/);
 await f.run("delete",{id});release();assert.match((await settled).error.message,/revision_conflict/);
 await assert.rejects(f.run("status",{id}),/not_found/);
});

test("independent two-provider vertical slice persists separate receipts across resume without duplicate dispatch",async()=>{
 const f=fixture(),other="review-model",second="native::openai::"+other;
 const approvals=JSON.parse(f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS);
 const evidence=(provider,model,lineage)=>({schema:"gateway.reviewed-independence.v1",provider,model,lineage,failureDomain:provider,evidenceRef:"fixture/independence",reviewedAt:f.ctx.clock()-1000,expires:f.ctx.clock()+3600000});
 approvals[0].independence=evidence("cerebras",model,"fixture-a");
 approvals.push({...approvals[0],provider:"openai",model:other,independence:evidence("openai",other,"fixture-b")});f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS=JSON.stringify(approvals);f.ctx.env.GATEWAY_NATIVE_OPENAI_API_KEY=key;
 f.raw.workflow.steps[1].model=second;f.raw.workflow.independentReview=true;
 const original=f.ctx.fetcher;let reviews=0;
 f.ctx.fetcher=async(url,opts)=>{
  if(new URL(url).hostname!=="api.openai.com")return original(url,opts);
  if(opts.method==="GET")return Response.json({data:[{id:other}]});
  reviews++;const body=JSON.parse(opts.body);assert.equal(body.model,other);assert.match(body.input,/Fixture answer/);
  return Response.json({id:"resp_review_fixture",model:other,status:"completed",usage:{input_tokens:13,output_tokens:5},output:[{type:"message",role:"assistant",content:[{type:"output_text",text:"Independent fixture review"}]}]});
 };
 const start=await f.run("start",f.raw),first=await f.run("advance",approve(start));
 assert.equal(first.stages[0].receipt.provider,"cerebras");assert.equal(first.stages[0].receipt.outputSha256,sha("Fixture answer"));
 const resumed=await f.run("status",{id});assert.deepEqual(resumed.stages[0].receipt,first.stages[0].receipt);
 const end=await f.run("advance",approve(resumed));assert.equal(end.status,"review-required");assert.equal(reviews,1);
 assert.equal(end.stages[1].receipt.provider,"openai");assert.equal(end.stages[1].receipt.reportedModel,other);
 assert.deepEqual(end.stages[1].receipt.usage,{input:13,output:5});
 assert.notEqual(end.stages[0].receipt.executionId,end.stages[1].receipt.executionId);
 assert.equal(end.qualityVerified,false);assert.equal(end.billingVerified,false);assert.equal(end.validation,"not-executed");
 assert.ok(!JSON.stringify([...f.map.values()]).includes("Independent fixture review"));
 await assert.rejects(f.run("advance",approve(resumed)),/revision_conflict/);assert.equal(reviews,1);
});

test("retry resumes only the failed stage after explicit approval; history and budget persist",async()=>{
 const f=fixture();f.raw.workflow.maxAttempts=3;
 const start=await f.run("start",f.raw),first=await f.run("advance",approve(start));
 const original=f.ctx.fetcher;
 f.ctx.fetcher=async(u,o)=>{if(o.method==="GET")return Response.json({data:[]});return original(u,o);};
 const failed=await f.run("advance",approve(first));
 assert.equal(failed.status,"blocked");assert.equal(failed.retryStage,"s2");assert.equal(failed.stages[1].retryable,true);assert.equal(failed.dispatchAttempts,2);
 await assert.rejects(f.run("retry",{...approve(failed,"s2"),approve:false}),/stage_approval_required/);
 await assert.rejects(f.run("retry",approve(failed,"s1")),/stage_approval_required/);
 f.ctx.fetcher=original;
 const results=await Promise.allSettled([f.run("retry",approve(failed,"s2")),f.run("retry",approve(failed,"s2"))]);
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
 const end=await f.run("status",{id});assert.equal(end.status,"review-required");assert.equal(end.retryStage,null);
 assert.equal(end.dispatchAttempts,3);assert.equal(end.stages.length,2);assert.deepEqual(end.stages[0],first.stages[0]);
 assert.equal(end.retryHistory.length,1);assert.equal(end.retryHistory[0].id,"s2");assert.equal(end.performance.observedAttempts,3);
 assert.equal(end.performance.models[0].unavailable,1);assert.equal(f.calls(),4);
});
test("route recovery rechecks eligibility and never resets quota; only one retry per stage",async()=>{
 const f=fixture(),start=await f.run("start",f.raw),old=f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS;
 f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS="[]";
 const blocked=await f.run("advance",approve(start));assert.equal(blocked.retryStage,"s1");assert.equal(blocked.dispatchAttempts,0);
 const again=await f.run("retry",approve(blocked,"s1"));assert.equal(again.retryStage,null);assert.equal(f.calls(),0);
 f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS=old;
 await assert.rejects(f.run("retry",approve(again,"s1")),/workflow_retry_not_safe/);
});
test("unknown POST outcome and provider quota rejection cannot be replayed",async()=>{
 for(const quota of [false,true]){
  const f=fixture(),start=await f.run("start",f.raw),orig=f.ctx.fetcher;
  f.ctx.fetcher=async(u,o)=>{if(o.method==="POST"){if(quota)return new Response("",{status:429});throw Error("lost reply");}return orig(u,o);};
  const end=await f.run("advance",approve(start));assert.equal(end.retryStage,null);
  await assert.rejects(f.run("retry",approve(end,"s1")),/workflow_retry_not_safe/);
 }
});
test("retry requires remaining workflow attempt budget",async()=>{
 const f=fixture();const start=await f.run("start",f.raw),first=await f.run("advance",approve(start));
 f.ctx.fetcher=async()=>Response.json({data:[]});
 const end=await f.run("advance",approve(first));assert.equal(end.dispatchAttempts,2);assert.equal(end.retryStage,null);
 await assert.rejects(f.run("retry",approve(end,"s2")),/workflow_retry_not_safe/);
});

test("distinct providers without reviewed lineage fail before reviewer dispatch",async()=>{
 const f=fixture(),other="review-model",approvals=JSON.parse(f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS);
 approvals.push({...approvals[0],provider:"openai",model:other});f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS=JSON.stringify(approvals);f.ctx.env.GATEWAY_NATIVE_OPENAI_API_KEY=key;
 f.raw.workflow.steps[1].model="native::openai::"+other;f.raw.workflow.independentReview=true;
 const start=await f.run("start",f.raw),first=await f.run("advance",approve(start)),end=await f.run("advance",approve(first));
 assert.equal(end.stages[1].status,"blocked-review-policy");assert.equal(f.calls(),2);
});

test("review identity must remain valid and unchanged at actual provider dispatch",async()=>{
 for(const mode of ["expired-review","expired-ancestor","changed","revoked"]){
  const f=fixture(),other="review-model",approvals=JSON.parse(f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS);
  const proof=(provider,model,lineage,ttl)=>({schema:"gateway.reviewed-independence.v1",provider,model,lineage,failureDomain:provider,evidenceRef:"fixture/independence",reviewedAt:f.ctx.clock()-1000,expires:f.ctx.clock()+ttl});
  approvals[0].independence=proof("cerebras",model,"fixture-a",mode==="expired-ancestor"?100:3600000);
  approvals.push({...approvals[0],provider:"openai",model:other,independence:proof("openai",other,"fixture-b",mode==="expired-review"?100:3600000)});
  f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS=JSON.stringify(approvals);
  f.ctx.env.GATEWAY_NATIVE_OPENAI_API_KEY=key;
  f.raw.workflow.steps[1].model="native::openai::"+other;f.raw.workflow.independentReview=true;
  const original=f.ctx.fetcher;let reviewGets=0,reviewPosts=0;
  f.ctx.fetcher=async(url,options)=>{
   if(new URL(url).hostname!=="api.openai.com")return original(url,options);
   if(options.method==="GET"){
    reviewGets++;
    if(mode.startsWith("expired"))f.advanceTime(101);
    if(mode==="changed"){approvals[1].independence.evidenceRef="fixture/replaced";f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS=JSON.stringify(approvals);}
    if(mode==="revoked")f.ctx.env.GATEWAY_NATIVE_TEXT_APPROVALS=JSON.stringify(approvals.slice(0,1));
    return Response.json({data:[{id:other}]});
   }
   reviewPosts++;throw Error("Review must not dispatch");
  };
  const start=await f.run("start",f.raw),first=await f.run("advance",approve(start)),end=await f.run("advance",approve(first));
  assert.equal(reviewGets,1,mode);assert.equal(reviewPosts,0,mode);
  assert.equal(end.status,"blocked",mode);assert.equal(end.stages[1].status,"blocked-review-policy",mode);
  assert.equal(end.stages[1].failureCode,"review_independence_changed",mode);
  assert.equal(end.retryStage,null,mode);assert.equal(end.stages[1].receipt,undefined,mode);
 }
});
