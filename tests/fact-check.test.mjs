import test from "node:test";
import assert from "node:assert/strict";
import {eligible, validateSelection, run, validateReview, ask, API, WIKI} from "../site/fact-check/engine.mjs";
const model=id=>({id,name:id,pricing:{prompt:"0",completion:"0",request:"0"},architecture:{input_modalities:["text"],output_modalities:["text"]}});
const models=["a/model:free","b/model:free"], available=models.map(model);
const config={prompt:"A checkable question",models,mode:"fact-check",available,key:"test-session-key",consent:true,query:"question",reviewer:models[0]};
const json=data=>new Response(JSON.stringify(data),{headers:{"Content-Type":"application/json"}});
function reply(id,answer,finish="stop"){return json({model:id,id:"receipt",usage:{cost:0,total_tokens:100},choices:[{finish_reason:finish,message:{content:answer}}]});}
test("only explicitly free text models qualify",()=>{
 assert.equal(eligible(model(models[0])),true);
 for(const m of [{...model("a/model"),pricing:{prompt:"0",completion:"0"}},{...model(models[0]),pricing:{prompt:"0",completion:"1"}},{...model(models[0]),pricing:{prompt:"0",completion:"0",request:"unknown"}},{...model(models[0]),pricing:{prompt:"",completion:"0"}}])assert.equal(eligible(m),false);
 assert.throws(()=>validateSelection("x",[models[0],models[0]],available,"fact-check"));
 assert.throws(()=>validateSelection("x",["missing:free",models[0]],available,"fact-check"));
});
test("independent answers are blind, comparison occurs only afterward",async()=>{
 const calls=[];
 const fetcher=async(url,opt)=>{
  if(url.startsWith(WIKI)){calls.push({evidence:true});return json({query:{pages:[{pageid:42,title:"Source",extract:"A retrieved source passage supports one assertion.",revisions:[{revid:12,timestamp:"2026-11-29T00:00:00Z"}]}]}});}
  assert.equal(url,API+"/chat/completions");
  const b=JSON.parse(opt.body);calls.push(b);
  assert.equal(b.provider.max_price.prompt,0);assert.equal(b.provider.max_price.completion,0);assert.equal(b.provider.allow_fallbacks,false);
  if(b.messages.length===1)return reply(b.model,"Independent answer "+b.model);
  return reply(b.model,JSON.stringify({claims:[{claim:"Assertion",positions:[{model:models[0],position:"agrees"}],assessment:"supported",evidence:[{sourceId:"W42",quote:"A retrieved source passage"}],explanation:"Provisional"}],limitations:[]}));
 };
 const r=await run({...config,original:{model:"prior",answer:"PRIVATE-TO-FIRST-PASS"}},fetcher);
 assert.deepEqual(calls[0].messages,[{role:"user",content:config.prompt}]);
 assert.deepEqual(calls[1].messages,calls[0].messages);
 assert.equal(calls[2].evidence,true);
 assert.equal(calls[3].messages.length,2);
 assert.equal(r.comparison.claims[0].assessment,"supported");
 assert.equal(r.answers.length,2);
 assert.equal(r.sources[0].revision,12);
 assert.ok(!JSON.stringify(r).includes(config.key));
});
test("unsupported quotes cannot establish a provisional supported or contradicted label",()=>{
 const src=[{id:"W1",excerpt:"A real retrieved source passage."}];
 const ans=models.map(requestedModel=>({requestedModel}));
 const r=validateReview(JSON.stringify({claims:[{claim:"Something",positions:[{model:"invented",position:"agrees"}],assessment:"contradicted",evidence:[{sourceId:"W1",quote:"A fabricated quotation"}]}],limitations:[]}),src,ans);
 assert.equal(r.claims[0].assessment,"unverified");
 assert.deepEqual(r.claims[0].evidence,[]);
 assert.deepEqual(r.claims[0].positions,[]);
});
test("failure and identity mismatch are retained, not replaced",async()=>{
 let n=0;
 const r=await run(config,async(url,opt)=>{
  if(url.startsWith(WIKI))return json({query:{pages:[]}});
  n++;const b=JSON.parse(opt.body);
  return n===1?reply("different:free","Unexpected answer"):new Response("",{status:429});
 });
 assert.equal(n,2);
 assert.equal(r.answers[0].status,"unavailable");assert.equal(r.answers[0].model,"different:free");
 assert.equal(r.answers[1].reason,"HTTP 429");
 assert.equal(r.comparison.status,"insufficient-answers");
});
test("consent and limits enforced before inference",async()=>{
 let n=0;const f=async()=>{n++;throw Error("unexpected");};
 await assert.rejects(run({...config,consent:false},f));
 await assert.rejects(run({...config,models:[models[0]]},f));
 await assert.rejects(run({...config,query:""},f));
 assert.equal(n,0);
});
test("truncation remains visible and raw output is retained",async()=>{
 const r=await ask(models[0],[{role:"user",content:"x"}],"test",async()=>reply(models[0],"partial","length"));
 assert.equal(r.status,"truncated");assert.equal(r.answer,"partial");
});
test("answer mode never sends output to another model or search provider",async()=>{
 let count=0;
 const r=await run({...config,mode:"answer",models:[models[0]]},async(url,opt)=>{count++;assert.ok(url.startsWith(API));return reply(models[0],"answer");});
 assert.equal(count,1);assert.equal(r.sourceStatus,"not-requested");assert.equal(r.review,null);
});
test("paid reported usage is rejected",async()=>{
 const r=await ask(models[0],[{role:"user",content:"x"}],"test",async()=>json({model:models[0],usage:{cost:0.01},choices:[{message:{content:"x"}}]}));
 assert.equal(r.status,"unavailable");assert.equal(r.reason,"Unexpected reported cost");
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
 assert.equal(seen.length,3);
 const blocked=await discoverProviders({},async(url)=>{assert.ok(url.startsWith(API));return json({data:[]});});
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
