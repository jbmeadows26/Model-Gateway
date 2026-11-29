import test from "node:test";
import assert from "node:assert/strict";
import {inspect,orchestrate,handoff} from "../site/fact-check/orchestrator.mjs";
const noNetwork=()=>{throw Error("network forbidden");};
test("local examination and delivery never call providers or claim validation",async()=>{
 const r=await orchestrate({mode:"examine",prompt:"TODO: check eval(x)",models:[]},noNetwork);
 assert.equal(r.status,"local-review-only");assert.equal(r.local.findings.length,2);
 const d=await orchestrate({mode:"deliver",prompt:"const x=1;",target:"GitLab",destination:"team/repo"},noNetwork);
 assert.equal(d.delivery,"not-sent");assert.equal(handoff(d).target,"GitLab");assert.equal(handoff(d).validation,"not-executed");
 const a=await orchestrate({mode:"automate",prompt:"Run review weekly"},noNetwork);assert.equal(a.plan.status,"not-installed");
});
const ids=["a/a:free","b/b:free"],available=ids.map(id=>({id,pricing:{prompt:"0",completion:"0",request:"0"}}));
const cfg={mode:"develop",prompt:"Write a function",models:ids,available,key:"session-secret",consent:true,shareCandidate:true};
const reply=(id,content,finish="stop")=>new Response(JSON.stringify({model:id,usage:{cost:0},choices:[{finish_reason:finish,message:{content}}]}),{headers:{"Content-Type":"application/json"}});
test("developer and reviewer execute sequentially without paid fallback",async()=>{
 const calls=[];const r=await orchestrate(cfg,async(url,opt)=>{const b=JSON.parse(opt.body);calls.push(b);assert.equal(b.provider.max_price.prompt,0);assert.equal(b.provider.allow_fallbacks,false);return reply(b.model,calls.length===1?"function x(){return 1}":"Add tests");});
 assert.equal(calls.length,2);assert.ok(calls[1].messages[0].content.includes("function x()"));assert.equal(r.validation,"not-executed");assert.ok(!JSON.stringify(handoff(r)).includes("session-secret"));
});
test("review needs explicit consent; incomplete candidate stops pipeline",async()=>{
 await assert.rejects(orchestrate({...cfg,shareCandidate:false},noNetwork));
 let n=0;const r=await orchestrate(cfg,async(url,opt)=>{n++;return reply(JSON.parse(opt.body).model,"partial","length");});
 assert.equal(n,1);assert.equal(r.status,"blocked-incomplete-candidate");
 assert.equal(inspect('password = "fake-secret-value"').findings[0].rule,"possible-secret");
 await assert.rejects(orchestrate({...cfg,mode:"examine",prompt:'password = "fake-secret-value"'},noNetwork));
});
