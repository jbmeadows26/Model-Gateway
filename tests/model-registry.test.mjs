import test from "node:test";
import assert from "node:assert/strict";
import {discoverProvider,discoverRegistry,TASKS,PROVIDERS} from "../backend/model-registry.mjs";
const reply=(data,headers={})=>Response.json(data,{headers});
test("missing credentials never contact paid provider endpoints",async()=>{
 const report=await discoverRegistry({providers:["openai","anthropic","gemini","deepseek","groq","mistral","xai"],fetcher:()=>assert.fail("unexpected network")});
 assert.equal(report.sources.length,7);assert.ok(report.sources.every(s=>s.status==="authorization-required"));
 assert.ok(report.coverage.every(c=>c.verifiedExecutableOptions===0));
});
test("catalog listing does not authorize inference, including zero-price routes",async()=>{
 const report=await discoverRegistry({providers:["hf-router","hf-hub"],fetcher:async(url,opts)=>{
  assert.equal(opts.method,"GET");assert.equal(opts.redirect,"error");assert.equal(opts.headers.Authorization,undefined);
  return url.includes("router.")?reply({data:[{id:"author/model",architecture:{input_modalities:["text","image"],output_modalities:["text"]},providers:[{provider:"groq",status:"live",pricing:{input:0,output:0}}]}]}):reply([{id:"author/visual",pipeline_tag:"text-to-image"},{id:"author/video",pipeline_tag:"text-to-video"},{id:"author/speech",pipeline_tag:"automatic-speech-recognition"}]);
 }});
 assert.equal(report.sources[0].models[0].routes[0].executionAuthorized,false);
 assert.equal(report.sources[0].models[0].billingStatus,"unknown");
 assert.equal(report.coverage.find(c=>c.task==="image").candidateRouteCount,1);
 assert.equal(report.coverage.find(c=>c.task==="video").candidateRouteCount,1);
 assert.equal(report.coverage.find(c=>c.task==="speech").candidateRouteCount,1);
 assert.equal(report.coverage.find(c=>c.task==="vision").candidateRouteCount,1);
 assert.ok(report.coverage.every(c=>c.status==="verification-required"));
 assert.equal(report.policy.additionalSpendLimit,0);
});
test("direct providers paginate and strip credentials and arbitrary response fields",async()=>{
 let count=0;
 const res=await discoverProvider("gemini",{credentials:{gemini:"fixture-secret"},fetcher:async(url,opts)=>{
  assert.equal(opts.headers["x-goog-api-key"],"fixture-secret");
  assert.ok(!url.includes("fixture-secret"));
  count++;
  if(count===1)return reply({models:[{name:"models/example",description:"fixture-secret",supportedGenerationMethods:["generateContent"]}],nextPageToken:"page2"});
  assert.equal(new URL(url).searchParams.get("pageToken"),"page2");
  return reply({models:[{name:"models/embed",supportedGenerationMethods:["embedContent"]}]});
 }});
 assert.equal(res.pages,2);assert.equal(res.models.length,2);assert.ok(!JSON.stringify(res).includes("fixture-secret"));
 assert.deepEqual(res.models[1].tags,["feature-extraction"]);
});
test("Anthropic pagination uses the official after_id parameter",async()=>{
 let calls=0;
 const res=await discoverProvider("anthropic",{credentials:{anthropic:"fixture"},fetcher:async(url,opts)=>{
  assert.equal(opts.headers["anthropic-version"],"2023-06-01");assert.equal(opts.headers["x-api-key"],"fixture");
  calls++;if(calls===1)return reply({data:[{id:"claude-a"}],has_more:true,last_id:"claude-a"});
  assert.equal(new URL(url).searchParams.get("after_id"),"claude-a");
  return reply({data:[{id:"claude-b"}],has_more:false});
 }});
 assert.equal(res.models.length,2);
});
test("cross-origin pagination is rejected before contacting the target",async()=>{
 let calls=0;const result=await discoverProvider("hf-hub",{fetcher:async()=>{calls++;return reply([{id:"author/model"}],{link:'<https://evil.example/api/models>; rel="next"'});}});
 assert.equal(calls,1);assert.equal(result.status,"partial-source-error");
});
test("page limit and unavailable source are explicit",async()=>{
 const partial=await discoverProvider("hf-hub",{maxPages:1,fetcher:async()=>reply([{id:"author/model"}],{link:'<https://huggingface.co/api/models?cursor=next>; rel="next"'} )});
 assert.equal(partial.status,"partial-page-limit");
 const unavailable=await discoverProvider("hf-router",{fetcher:async()=>{throw Error("secret-value");}});
 assert.equal(unavailable.status,"unavailable");assert.ok(!JSON.stringify(unavailable).includes("secret-value"));
});
test("all defined task families have measurable acceptance and no automatic authorization",()=>{
 assert.equal(Object.keys(TASKS).length,15);
 assert.ok(Object.values(TASKS).every(t=>t.evaluation));
 assert.equal(Object.keys(PROVIDERS).length,13);
});

test("restricted competitor is excluded from independent discovery, even if explicitly requested",async()=>{
 assert.equal(Object.hasOwn(PROVIDERS,"openrouter"),false);
 let calls=0;const fetcher=async()=>{calls++;throw Error("unexpected network");};
 await assert.rejects(discoverProvider("openrouter",{credentials:{openrouter:"fixture"},fetcher}),/Unknown provider/);
 await assert.rejects(discoverRegistry({providers:["openrouter"],fetcher}),/Unknown provider/);
 assert.equal(calls,0);
});

test("Alibaba workspace discovery is authenticated, bounded and region-specific",async()=>{let calls=0;const credentials={alibaba:"fixture-secret"},workspaces={alibaba:"llm-fixture"};const r=await discoverProvider("alibaba",{credentials,workspaces,fetcher:async(url,o)=>{calls++;const u=new URL(url);assert.equal(u.origin,"https://llm-fixture.ap-southeast-1.maas.aliyuncs.com");assert.equal(u.pathname,"/api/v1/models");assert.equal(o.headers.Authorization,"Bearer fixture-secret");const page=Number(u.searchParams.get("page_no"));return reply({success:true,output:{total:21,page_no:page,page_size:20,models:Array.from({length:page===1?20:1},(_,i)=>({model:"qwen-"+page+"-"+i,inference_metadata:{request_modality:["Text"],response_modality:["Text"]},model_info:{context_window:4096}}))}});}});assert.equal(calls,2);assert.equal(r.models.length,21);assert.equal(r.models[0].contextLength,4096);assert.ok(r.models[0].tags.includes("text-generation"));assert.ok(!r.models[0].executionAuthorized);for(const workspace of ["https://evil.example","a.b","a/b","-bad"]){assert.equal((await discoverProvider("alibaba",{credentials,workspaces:{alibaba:workspace},fetcher:()=>assert.fail("network")})).status,"authorization-required");}});
