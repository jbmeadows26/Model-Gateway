import test from "node:test";
import assert from "node:assert/strict";
import {validateSelection,run,validateReview,ask,route,catalog,catalogInventory,WIKI} from "../site/fact-check/engine.mjs";
const models=["native::openai::a","native::anthropic::b"],model=id=>({id,...route(id),native:true,expires:Date.now()+600000,maxOutputTokens:512}),available=models.map(model);
const config={prompt:"A checkable question",models,mode:"fact-check",available,key:"",session:{native:true,nativeOnly:true},consent:true,query:"question",reviewer:models[0]};
const json=data=>new Response(JSON.stringify(data),{headers:{"Content-Type":"application/json"}});
function reply(id,answer,finish="stop"){return json({model:id,id:"receipt",usage:{cost:0,total_tokens:100},choices:[{finish_reason:finish,message:{content:answer}}]});}
function requestBody(url,opt){
 assert.equal(url,"/api/gateway/native/infer");assert.equal(opt.credentials,"same-origin");assert.equal(opt.headers.Authorization,undefined);
 const b=JSON.parse(opt.body);assert.equal(b.consent,true);assert.ok(b.maxOutputTokens<=512);
 return {...b,id:"native::"+b.provider+"::"+b.model};
}
const nativeReply=(b,answer,status="answered")=>json({provider:b.provider,model:b.model,answer,status});
test("retired routes and fabricated approvals cannot authorize execution or discovery",async()=>{
 let calls=0;const f=async()=>{calls++;throw Error("network forbidden");};
 assert.equal(route("legacy/model:free"),null);
 assert.throws(()=>validateSelection("x",["legacy/model:free"],[{id:"legacy/model:free",pricing:{prompt:0,completion:0}}],"answer",{}));
 assert.throws(()=>validateSelection("x",[models[0],models[0]],available,"fact-check",config.session));
 assert.throws(()=>validateSelection("x",models,available,"fact-check",{}));
 await assert.rejects(catalog(f),/retired/);await assert.rejects(catalogInventory(f),/retired/);
 const {discoverProviders}=await import("../site/fact-check/engine.mjs");
 assert.deepEqual((await discoverProviders({},f)).models,[]);
 const r=await ask("legacy/model:free",[{role:"user",content:"x"}],"old-key",f,1200,{allowTraining:true});
 assert.equal(r.status,"unavailable");assert.equal(calls,0);
});
test("independent native answers are blind; comparison follows retrieved evidence",async()=>{
 const calls=[];
 const fetcher=async(url,opt)=>{
  if(url.startsWith(WIKI)){calls.push({evidence:true});return json({query:{pages:[{pageid:42,title:"Source",extract:"A retrieved source passage supports one assertion.",revisions:[{revid:12,timestamp:"2026-11-29T00:00:00Z"}]}]}});}
  const b=requestBody(url,opt);calls.push(b);
  if(b.prompt===config.prompt)return nativeReply(b,"Independent answer "+b.model);
  const m=JSON.parse(b.prompt);assert.equal(m.length,2);
  return nativeReply(b,JSON.stringify({claims:[{claim:"Assertion",positions:[{model:models[0],position:"agrees"}],assessment:"supported",evidence:[{sourceId:"W42",quote:"A retrieved source passage"}],explanation:"Provisional"}],limitations:[]}));
 };
 const r=await run({...config,original:{model:"prior",answer:"PRIVATE-TO-FIRST-PASS"}},fetcher);
 assert.equal(calls[0].prompt,config.prompt);assert.equal(calls[1].prompt,config.prompt);assert.equal(calls[2].evidence,true);
 assert.equal(r.comparison.claims[0].assessment,"supported");assert.equal(r.answers.length,2);assert.equal(r.sources[0].revision,12);
});
test("unsupported quotes cannot establish a provisional supported or contradicted label",()=>{
 const src=[{id:"W1",excerpt:"A real retrieved source passage."}],ans=models.map(requestedModel=>({requestedModel}));
 const r=validateReview(JSON.stringify({claims:[{claim:"Something",positions:[{model:"invented",position:"agrees"}],assessment:"contradicted",evidence:[{sourceId:"W1",quote:"A fabricated quotation"}]}],limitations:[]}),src,ans);
 assert.equal(r.claims[0].assessment,"unverified");assert.deepEqual(r.claims[0].evidence,[]);assert.deepEqual(r.claims[0].positions,[]);
});
test("native identity mismatch quarantines output and stops subsequent batches and comparison",async()=>{
 const calls=[],ids=[...models,"native::gemini::c"];
 const r=await run({...config,models:ids,available:ids.map(model)},async(url,opt)=>{
  calls.push(url);const b=requestBody(url,opt);
  return b.id===models[0]?json({provider:b.provider,model:"different",answer:"Unexpected answer",status:"answered"}):Response.json({error:"quota_exhausted"},{status:429});
 });
 assert.equal(calls.length,2);assert.equal(r.status,"blocked-provider-policy");assert.equal(r.answers[0].status,"unavailable");assert.equal(r.answers[0].reason,"Returned model identity differs from requested model");assert.equal(r.answers[0].answer,null);
 assert.equal(r.answers[1].reason,"Native request blocked (HTTP 429)");assert.equal(r.comparison,null);assert.equal(r.review,null);assert.equal(r.sourceStatus,"not-requested");
});
test("ordinary native failures retain insufficient-answers classification",async()=>{
 const calls=[];const r=await run(config,async(url,opt)=>{calls.push(url);if(url.startsWith(WIKI))return json({query:{pages:[]}});requestBody(url,opt);return Response.json({error:"quota_exhausted"},{status:429});});
 assert.equal(calls.length,3);assert.equal(r.comparison.status,"insufficient-answers");assert.equal(r.review,null);
});
test("cancellation retains completed responses and prevents subsequent batches",async()=>{
 const controller=new AbortController(),ids=[...models,"native::gemini::c"],calls=[];
 const r=await run({...config,models:ids,available:ids.map(model),signal:controller.signal},async(url,opt)=>{calls.push(url);return nativeReply(requestBody(url,opt),"Completed response");},()=>controller.abort());
 assert.equal(calls.length,2);assert.equal(r.status,"cancelled");assert.equal(r.answers.length,2);assert.equal(r.comparison,null);assert.equal(r.review,null);
});
test("consent, identity and limits enforced before inference",async()=>{
 let n=0;const f=async()=>{n++;throw Error("unexpected");};
 await assert.rejects(run({...config,consent:false},f));await assert.rejects(run({...config,models:[models[0]]},f));await assert.rejects(run({...config,query:""},f));await assert.rejects(run({...config,session:{}},f));assert.equal(n,0);
});
test("incomplete native output remains visible and raw output is retained",async()=>{
 const r=await ask(models[0],[{role:"user",content:"x"}],"",async(url,opt)=>nativeReply(requestBody(url,opt),"partial","incomplete"),1200,config.session);
 assert.equal(r.status,"incomplete");assert.equal(r.answer,"partial");
});
test("answer mode never sends output to another model or search provider",async()=>{
 let count=0;const r=await run({...config,mode:"answer",models:[models[0]]},async(url,opt)=>{count++;return nativeReply(requestBody(url,opt),"answer");});
 assert.equal(count,1);assert.equal(r.sourceStatus,"not-requested");assert.equal(r.review,null);
});
test("native provider cost-policy errors quarantine output",async()=>{
 const r=await ask(models[0],[{role:"user",content:"x"}],"",async(url,opt)=>{requestBody(url,opt);return Response.json({error:"unexpected_reported_cost"},{status:502});},1200,config.session);
 assert.equal(r.status,"unavailable");assert.equal(r.reason,"Unexpected reported cost");assert.equal(r.answer,null);
});
import {discoverProviders,GROQ,GEMINI} from "../site/fact-check/engine.mjs";
const session={groq:{key:"groq-private-test",confirmed:true},gemini:{key:"gemini-private-test",confirmed:true}};
const g="groq::openai/gpt-oss-20b",v="gemini::gemini-3.8-flash";
const direct=[{id:g,provider:"groq"},{id:v,provider:"gemini"}];
test("only reviewed live direct models on explicitly confirmed accounts are listed",async()=>{
 const seen=[];
 const out=await discoverProviders(session,async(url,opt)=>{
  seen.push(url);
  if(url.startsWith(GROQ)){assert.equal(opt.headers.Authorization,"Bearer groq-private-test");return json({data:[{id:"openai/gpt-oss-20b"},{id:"unreviewed-paid"}]});}
  if(url.startsWith(GEMINI)){assert.equal(opt.headers["x-goog-api-key"],"gemini-private-test");return json({models:[{name:"models/gemini-3.8-flash",supportedGenerationMethods:["generateContent"]},{name:"models/paid",supportedGenerationMethods:["generateContent"]}]});}
  return json({data:[]});
 });
 assert.equal(out.models.length,2);assert.deepEqual(new Set(out.models.map(x=>x.id)),new Set([g,v]));
 assert.equal(seen.length,2);
 const blocked=await discoverProviders({},async()=>assert.fail("unexpected unauthenticated catalog request"));
 assert.equal(blocked.states.groq,"not-configured");assert.equal(blocked.states.gemini,"not-configured");
});
test("direct providers receive the same blind prompt with isolated credentials",async()=>{
 const seen=[];
 const r=await run({...config,session,models:[g,v],available:direct,mode:"answer",key:""},async(url,opt)=>{
  const body=JSON.parse(opt.body);seen.push(url);
  if(url.startsWith(GROQ)){assert.equal(opt.headers.Authorization,"Bearer groq-private-test");assert.deepEqual(body.messages,[{role:"user",content:config.prompt}]);assert.ok(!body.tools);return reply("openai/gpt-oss-20b","Groq response");}
  assert.ok(url.startsWith(GEMINI));assert.equal(opt.headers["x-goog-api-key"],"gemini-private-test");assert.ok(!opt.headers.Authorization);assert.deepEqual(body.contents,[{role:"user",parts:[{text:config.prompt}]}]);assert.ok(!body.tools);return json({modelVersion:"gemini-3.8-flash",candidates:[{finishReason:"STOP",content:{parts:[{text:"Gemini response"}]}}]});
 });
 assert.equal(seen.length,2);assert.equal(r.answers.filter(x=>x.status==="answered").length,2);
 assert.ok(!JSON.stringify(r).includes("private-test"));
});
test("direct model selection cannot bypass confirmation or allowlist",async()=>{
 let called=0;const f=async()=>{called++;throw Error("unexpected");};
 await assert.rejects(run({...config,models:[g],available:direct,mode:"answer",session:{},key:""},f));
 await assert.rejects(run({...config,models:["gemini::paid"],available:[{id:"gemini::paid",provider:"gemini"}],mode:"answer",session},f));
 assert.equal(called,0);
});
test("provider identity mismatch is retained as unavailable",async()=>{
 const r=await ask(v,[{role:"user",content:"x"}],"",async()=>json({modelVersion:"gemini-other",candidates:[{finishReason:"STOP",content:{parts:[{text:"answer"}]}}]}),1200,session);
 assert.equal(r.status,"unavailable");assert.equal(r.model,"gemini-other");
});

import {AIHUBMIX,eligibleAIHubMix,aihubmixCatalog} from "../site/fact-check/engine.mjs";
const hubRow=(id,overrides={})=>({model_id:id,model_name:id,retire_stage:"active",types:"llm",input_modalities:"text,image",output_modalities:"text",pricing:{input:0,output:0},...overrides});
test("AIHubMix dynamic eligibility refuses paid, retired, non-text, and hidden charges",()=>{
 for(const id of ["ernie-5.5-flash-preview-free","coding-glm-5.4-free","coding-kimi-k3-free","minimax-m2-free","qwen3.8-max-free"])assert.ok(eligibleAIHubMix(hubRow(id)));
 for(const row of [hubRow("paid-model"),hubRow("x-free",{retire_stage:"retired"}),hubRow("x-free",{types:"image"}),hubRow("x-free",{output_modalities:"audio"}),hubRow("x-free",{pricing:{input:0,output:0,web:1}}),hubRow("x-free",{pricing_lines:[{cost_usd:0.1}]}),hubRow("x-free",{pricing:{input:"",output:0}})])assert.ok(!eligibleAIHubMix(row));
});
test("AIHubMix only receives exact live-listed free text model, session credentials stay isolated",async()=>{
 const session={aihubmix:{key:"hub-private-test",confirmed:true}},id="aihubmix::coding-glm-5.4-free",calls=[];
 const fetcher=async(url,opt)=>{
  calls.push(url);
  if(url===AIHUBMIX+"/api/v1/models"){assert.ok(!opt.headers);return json({data:[hubRow("coding-glm-5.4-free"),hubRow("paid-model")]});}
  if(url===AIHUBMIX+"/v1/chat/completions"){assert.equal(opt.headers.Authorization,"Bearer hub-private-test");const b=JSON.parse(opt.body);assert.equal(b.model,"coding-glm-5.4-free");assert.equal(b.max_tokens,1200);assert.deepEqual(b.messages,[{role:"user",content:config.prompt}]);return reply("coding-glm-5.4-free","answer");}
  return json({data:[]});
 };
 const found=await discoverProviders(session,fetcher);assert.equal(found.models.length,1);
 const r=await run({...config,models:[id],available:found.models,mode:"answer",session,key:""},fetcher);
 assert.equal(r.answers[0].status,"answered");assert.ok(!JSON.stringify(r).includes("hub-private-test"));
 assert.equal(calls.filter(x=>x.endsWith("/chat/completions")).length,1);
 await assert.rejects(run({...config,models:[id],available:found.models,mode:"answer",session:{},key:""},fetcher));
});
test("AIHubMix quota notice is not treated as a factual answer",async()=>{
 const r=await ask("aihubmix::coding-glm-5.4-free",[{role:"user",content:"x"}],"",async()=>reply("coding-glm-5.4-free","Your trial calls are used up. Please top up to continue."),1200,{aihubmix:{key:"test",confirmed:true}});
 assert.equal(r.status,"unavailable");assert.equal(r.reason,"Possible provider quota notice");
});

test("native retry eligibility requires explicit provider quota code and matching HTTP status",async()=>{
 for(const [status,code,eligible] of [[429,"quota_exhausted",true],[429,"gateway_quota_exhausted",false],[429,"account_daily_limit",false],[429,"other",false],[502,"quota_exhausted",false]]){
  const r=await ask(models[0],[{role:"user",content:"x"}],"",async()=>Response.json({error:code},{status}),1200,config.session);
  assert.equal(r.retryEligible===true,eligible);assert.equal(r.status,"unavailable");
 }
});
