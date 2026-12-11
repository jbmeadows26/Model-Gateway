import test from "node:test";
import assert from "node:assert/strict";
import {inspect,orchestrate,handoff,exportWorkflowTemplate,importWorkflowTemplate} from "../site/fact-check/orchestrator.mjs";
const noNetwork=()=>{throw Error("network forbidden");};
test("local examination and delivery never call providers or claim validation",async()=>{
 const r=await orchestrate({mode:"examine",prompt:"TODO: check eval(x)",models:[]},noNetwork);
 assert.equal(r.status,"local-review-only");assert.equal(r.local.findings.length,2);
 const d=await orchestrate({mode:"deliver",prompt:"const x=1;",target:"GitLab",destination:"team/repo"},noNetwork);
 assert.equal(d.delivery,"not-sent");assert.equal(handoff(d).target,"GitLab");assert.equal(handoff(d).validation,"not-executed");
 const a=await orchestrate({mode:"automate",prompt:"Run review weekly"},noNetwork);assert.equal(a.plan.status,"not-installed");
});
const ids=["native::anthropic::a","native::openai::b"],available=ids.map(id=>{const [,provider,model]=id.split("::");return {id,provider,model,native:true,expires:Date.now()+600000,maxOutputTokens:512};});
const cfg={mode:"develop",prompt:"Write a function",models:ids,available,key:"",session:{native:true,nativeOnly:true},consent:true,shareCandidate:true};
const reply=(id,content,finish="stop")=>{const [,provider,model]=id.split("::");return Response.json({provider,model,answer:content,status:finish==="stop"?"answered":"incomplete"});};
function body(opt){assert.equal(opt.credentials,"same-origin");assert.equal(opt.headers.Authorization,undefined);const b=JSON.parse(opt.body);assert.equal(b.consent,true);return {...b,model:"native::"+b.provider+"::"+b.model,messages:[{role:"user",content:b.prompt}]};}
test("developer and reviewer execute sequentially without paid fallback",async()=>{
 const calls=[];const r=await orchestrate(cfg,async(url,opt)=>{const b=body(opt);calls.push(b);assert.equal(url,"/api/gateway/native/infer");assert.equal(b.consent,true);return reply(b.model,calls.length===1?"function x(){return 1}":"Add tests");});
 assert.equal(calls.length,2);assert.ok(calls[1].messages[0].content.includes("function x()"));assert.equal(r.validation,"not-executed");assert.ok(!JSON.stringify(handoff(r)).includes("session-secret"));
});
test("review needs explicit consent; incomplete candidate stops pipeline",async()=>{
 await assert.rejects(orchestrate({...cfg,shareCandidate:false},noNetwork));
 let n=0;const r=await orchestrate(cfg,async(url,opt)=>{n++;return reply(body(opt).model,"partial","length");});
 assert.equal(n,1);assert.equal(r.status,"blocked-incomplete-candidate");
 assert.equal(inspect('password = "fake-secret-value"').findings[0].rule,"possible-secret");
 await assert.rejects(orchestrate({...cfg,mode:"examine",prompt:'password = "fake-secret-value"'},noNetwork));
});

const automatic=(kind="answer")=>({mode:"automatic",kind,strategy:"balanced",failover:true});
test("automatic routing uses one eligible model for answer; no credentials in report",async()=>{
 let calls=0;const r=await orchestrate({...cfg,mode:"workflow",workflow:automatic()},async(url,opt)=>{calls++;return reply(body(opt).model,"done");});
 assert.equal(calls,1);assert.equal(r.status,"review-required");assert.equal(r.workflow.mode,"automatic");assert.ok(!JSON.stringify(handoff(r)).includes("session-secret"));
});
test("manual stages respect exact assignments and dependency input",async()=>{
 const calls=[];const workflow={mode:"manual",kind:"engineering",strategy:"balanced",steps:[{id:"s1",role:"develop",model:ids[1],dependsOn:[]},{id:"s2",role:"review",model:ids[0],dependsOn:["s1"]}]};
 const r=await orchestrate({...cfg,mode:"workflow",workflow},async(url,opt)=>{const b=body(opt);calls.push(b);return reply(b.model,calls.length===1?"candidate":"review");});
 assert.deepEqual(calls.map(c=>c.model),[ids[1],ids[0]]);assert.match(calls[1].messages[0].content,/candidate/);assert.equal(r.validation,"not-executed");
 await assert.rejects(orchestrate({...cfg,mode:"workflow",workflow,shareCandidate:false},noNetwork));
});
test("automatic engineering blocks dependent review when candidate fails",async()=>{
 let calls=0;const r=await orchestrate({...cfg,mode:"workflow",workflow:automatic("engineering")},async(url,opt)=>{calls++;return reply(body(opt).model,"partial","length");});
 assert.equal(calls,1);assert.equal(r.status,"incomplete-workflow");assert.equal(r.stages[1].status,"blocked-dependency-or-policy");
});
test("manual invalid or unavailable route never substitutes",async()=>{
 const workflow={mode:"manual",kind:"answer",strategy:"balanced",steps:[{id:"s1",role:"answer",model:"native::xai::missing",dependsOn:[]}]};
 const r=await orchestrate({...cfg,mode:"workflow",workflow},noNetwork);assert.equal(r.stages[0].status,"blocked-no-eligible-model");
 await assert.rejects(orchestrate({...cfg,mode:"workflow",workflow:{...workflow,steps:[{...workflow.steps[0],model:"auto"}]}},noNetwork));
});
test("hybrid failover uses only authorized alternate provider on quota failure",async()=>{
 const pool=available;
 const calls=[];const r=await orchestrate({...cfg,mode:"workflow",available:pool,workflow:automatic()},async(url,opt)=>{const b=body(opt);calls.push(b.model);if(calls.length===1)return Response.json({error:"quota_exhausted"},{status:429});return reply(b.model,"done");});
 assert.equal(calls.length,2);assert.notEqual(calls[0].split("::")[1],calls[1].split("::")[1]);assert.equal(r.status,"review-required");
});

test("shared quota and ambiguous native outcomes do not trigger alternate dispatch",async()=>{
 for(const failure of [{status:429,error:"gateway_quota_exhausted"},{status:429,error:"account_daily_limit"},{status:429,error:"unknown"},{status:502,error:"provider_unavailable"},{status:503,error:"account_meter_unavailable"},null]){
  let calls=0;const r=await orchestrate({...cfg,mode:"workflow",workflow:automatic()},async()=>{calls++;if(!failure)throw Error("lost response");return Response.json({error:failure.error},{status:failure.status});});
  assert.equal(calls,1);assert.equal(r.status,"incomplete-workflow");
 }
});

const conditional=(check="local-findings",maxAttempts=3)=>({mode:"manual",kind:"engineering",strategy:"balanced",maxAttempts,steps:[{id:"s1",role:"develop",model:ids[0],dependsOn:[]},{id:"s2",role:"review",model:ids[1],dependsOn:["s1"],when:{stage:"s1",check}}]});
test("conditional review uses deterministic local findings and never implies verification",async()=>{
 const calls=[];const r=await orchestrate({...cfg,mode:"workflow",workflow:conditional()},async(url,opt)=>{const b=body(opt);calls.push(b.model);return reply(b.model,calls.length===1?"TODO: complete function":"review result");});
 assert.equal(calls.length,2);assert.equal(r.stages[1].condition.matched,true);assert.equal(r.workflow.execution.dispatchAttempts,2);assert.equal(r.workflow.execution.qualityVerified,false);assert.equal(handoff(r).status,"review-required");
});
test("unmatched condition skips dispatch with explicit reason; no validation claim",async()=>{
 let calls=0;const r=await orchestrate({...cfg,mode:"workflow",workflow:conditional()},async(url,opt)=>{calls++;return reply(body(opt).model,"const x = 1;");});
 assert.equal(calls,1);assert.equal(r.stages[1].status,"skipped-condition");assert.equal(r.workflow.execution.skippedStages,1);assert.equal(r.validation,"not-executed");
});
test("dispatch budget is enforced across parallel stages",async()=>{
 let calls=0;const workflow={...automatic("research"),maxAttempts:1};
 const r=await orchestrate({...cfg,mode:"workflow",workflow},async(url,opt)=>{calls++;return reply(body(opt).model,"fixture");});
 assert.equal(calls,1);assert.equal(r.stages[1].status,"blocked-attempt-budget");assert.equal(r.stages[2].status,"blocked-dependency-or-policy");assert.equal(r.status,"incomplete-workflow");assert.equal(r.workflow.execution.dispatchAttempts,1);
});
test("conditions cannot reference missing dependencies or use model-supplied expressions",async()=>{
 for(const when of [{stage:"s9",check:"local-findings"},{stage:"s1",check:"eval"},{stage:"s1",check:"local-findings",code:"return true"}]){
  const workflow=conditional();workflow.steps[1].when=when;
  await assert.rejects(orchestrate({...cfg,mode:"workflow",workflow},noNetwork),/Invalid workflow condition/);
 }
 for(const maxAttempts of [0,13,1.5,"2"])await assert.rejects(orchestrate({...cfg,mode:"workflow",workflow:{...automatic(),maxAttempts}},noNetwork),/dispatch budget/);
});
test("condition cannot bypass a failed dependency or sharing consent",async()=>{
 let calls=0;const workflow=conditional("no-local-findings");
 const r=await orchestrate({...cfg,mode:"workflow",workflow},async(url,opt)=>{calls++;return reply(body(opt).model,"partial","length");});
 assert.equal(calls,1);assert.equal(r.stages[1].status,"blocked-dependency-or-policy");
 await assert.rejects(orchestrate({...cfg,mode:"workflow",workflow,shareCandidate:false},noNetwork),/Authorize sharing/);
});
test("skipped branch does not satisfy downstream required dependency",async()=>{
 const workflow=conditional();workflow.steps.push({id:"s3",role:"consolidate",model:ids[0],dependsOn:["s2"]});
 let calls=0;const r=await orchestrate({...cfg,mode:"workflow",workflow},async(url,opt)=>{calls++;return reply(body(opt).model,"const x=1;");});
 assert.equal(calls,1);assert.equal(r.stages[1].status,"skipped-condition");assert.equal(r.stages[2].status,"blocked-dependency-or-policy");assert.equal(r.status,"incomplete-workflow");
});

test("portable workflow template contains configuration only; import validates and preserves policies",()=>{
 const raw={...conditional("local-findings",2),independentReview:true,prompt:"PRIVATE TASK",key:"PRIVATE KEY"};
 const template=exportWorkflowTemplate(raw),encoded=JSON.stringify(template);
 assert.ok(!encoded.includes("PRIVATE"));assert.deepEqual(importWorkflowTemplate(encoded),template.workflow);
 assert.equal(template.workflow.independentReview,true);assert.equal(template.workflow.maxAttempts,2);
 assert.throws(()=>importWorkflowTemplate(JSON.stringify({...template,task:"private"})),/envelope/);
 assert.throws(()=>importWorkflowTemplate("x".repeat(24001)),/oversized/);
 assert.throws(()=>importWorkflowTemplate(JSON.stringify({...template,workflow:{...template.workflow,maxAttempts:99}})),/budget/);
});
test("explicit independent-review policy blocks a manual reviewer matching a dependency model",async()=>{
 const workflow=conditional("local-findings",3);workflow.independentReview=true;workflow.steps[1].model=ids[0];
 let calls=0;const r=await orchestrate({...cfg,mode:"workflow",workflow},async(url,opt)=>{calls++;return reply(body(opt).model,"TODO: fixture");});
 assert.equal(calls,1);assert.equal(r.stages[1].status,"blocked-no-eligible-model");assert.equal(r.stages[1].reviewPolicy.distinctFromDependencyModels,true);assert.equal(r.status,"incomplete-workflow");
});
test("distinct reviewer is permitted but not certified",async()=>{
 const workflow=conditional("local-findings",3);workflow.independentReview=true;
 let calls=0;const r=await orchestrate({...cfg,mode:"workflow",workflow},async(url,opt)=>{calls++;return reply(body(opt).model,calls===1?"TODO: fixture":"review");});
 assert.equal(calls,2);assert.equal(r.stages[1].reviewPolicy.verification,"not-executed");assert.equal(r.workflow.execution.qualityVerified,false);
});
test("independence policy excludes transitive ancestor models",async()=>{
 const workflow={mode:"manual",kind:"engineering",strategy:"balanced",independentReview:true,steps:[{id:"s1",role:"develop",model:ids[0],dependsOn:[]},{id:"s2",role:"consolidate",model:ids[1],dependsOn:["s1"]},{id:"s3",role:"review",model:ids[0],dependsOn:["s2"]}]};
 let calls=0;const r=await orchestrate({...cfg,mode:"workflow",workflow},async(url,opt)=>{calls++;return reply(body(opt).model,"fixture");});
 assert.equal(calls,2);assert.equal(r.stages[2].status,"blocked-no-eligible-model");assert.equal(r.stages[2].reviewPolicy.excludedCount,2);
});


// Deterministic transport fixtures: verify orchestration, not actual model quality or live access.
test("automatic engineering dispatches draft, distinct review, then correction with both outputs",async()=>{
 const calls=[],outputs=["Draft: return 1","Review: must return 2","Corrected: return 2"];
 const r=await orchestrate({...cfg,mode:"workflow",workflow:{...automatic("engineering"),independentReview:true,maxAttempts:3}},async(url,opt)=>{
  assert.equal(url,"/api/gateway/native/infer");const b=body(opt);calls.push(b);return reply(b.model,outputs[calls.length-1]);
 });
 assert.equal(calls.length,3);assert.notEqual(calls[0].model,calls[1].model);
 assert.match(calls[1].prompt,/Draft: return 1/);
 assert.match(calls[2].prompt,/Revise the draft/);assert.match(calls[2].prompt,/Draft: return 1/);assert.match(calls[2].prompt,/Review: must return 2/);
 assert.deepEqual(r.stages.slice(0,3).map(s=>s.name),["develop","review","correct"]);
 assert.deepEqual(r.answers.map(a=>a.answer),outputs);assert.equal(r.candidate,outputs[2]);assert.equal(handoff(r).candidate,outputs[2]);
 assert.equal(r.workflow.execution.dispatchAttempts,3);assert.equal(r.workflow.execution.qualityVerified,false);assert.equal(r.validation,"not-executed");assert.equal(r.status,"review-required");
});
test("failed review blocks correction and preserves the draft without verification",async()=>{
 let calls=0;const r=await orchestrate({...cfg,mode:"workflow",workflow:automatic("engineering")},async(url,opt)=>reply(body(opt).model,++calls===1?"Draft":"Partial review",calls===1?"stop":"length"));
 assert.equal(calls,2);assert.equal(r.stages[2].status,"blocked-dependency-or-policy");assert.equal(r.candidate,"Draft");assert.equal(r.status,"incomplete-workflow");assert.equal(r.validation,"not-executed");
});
test("correction cannot dispatch without budget or a distinct reviewer",async()=>{
 for(const [routes,maxAttempts,expected] of [[available,2,2],[available.slice(0,1),3,1]]){
  let calls=0;const r=await orchestrate({...cfg,available:routes,mode:"workflow",workflow:{...automatic("engineering"),independentReview:true,maxAttempts}},async(url,opt)=>{calls++;return reply(body(opt).model,"fixture");});
  assert.equal(calls,expected);assert.notEqual(r.stages[2].status,"responses-received");assert.equal(r.status,"incomplete-workflow");
 }
});
test("manual correction must depend on draft and review of that draft",async()=>{
 const workflow={mode:"manual",kind:"engineering",strategy:"balanced",steps:[{id:"s1",role:"develop",model:ids[0],dependsOn:[]},{id:"s2",role:"correct",model:ids[0],dependsOn:["s1"]}]};
 await assert.rejects(orchestrate({...cfg,mode:"workflow",workflow},noNetwork),/Correction requires a draft/);
});
test("independent automatic research stages actually overlap at the transport boundary",async()=>{
 const calls=[];let release;const bothStarted=new Promise(r=>{release=r;});
 const r=await orchestrate({...cfg,mode:"workflow",workflow:{...automatic("research"),maxAttempts:3}},async(url,opt)=>{
  const b=body(opt);calls.push(b);const i=calls.length;
  if(i<=2){if(i===2)release();await Promise.race([bothStarted,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error("Independent stages ran serially")),2000);timer.unref();})]);}
  return reply(b.model,i===1?"First response":i===2?"Second response":"Synthesis");
 });
 assert.equal(calls.length,3);assert.notEqual(calls[0].model,calls[1].model);assert.match(calls[2].prompt,/First response/);assert.match(calls[2].prompt,/Second response/);assert.equal(r.workflow.execution.respondedStages,3);assert.equal(r.workflow.execution.qualityVerified,false);
});
