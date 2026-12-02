import test from "node:test";
import assert from "node:assert/strict";
import {geminiDevelopment,MODEL} from "../backend/gemini-development.mjs";
const now=Date.UTC(2026,11,2,12),subject="github:123",key="fixture-secret-not-a-real-key",consent={adultUSDeveloper:true,confirmFreeProject:true,consent:true};
function fixture(){
 const rows=new Map(),calls=[];
 const env={GATEWAY_NATIVE_GEMINI_API_KEY:key,GATEWAY_GEMINI_DEVELOPMENT_GRANT:JSON.stringify({subject,id:"a".repeat(32),expires:now+3600000})};
 const store={read:async k=>rows.get(k),create:async(k,v)=>{if(rows.has(k))return false;rows.set(k,v);return true;},compareAndSwap:async(k,rev,v)=>{if(rows.get(k)?.revision!==rev)return false;rows.set(k,v);return true;}};
 const fetcher=async(url,opts)=>{calls.push({url,opts});assert.equal(url,"https://generativelanguage.googleapis.com/v1beta/models/"+MODEL+":generateContent");assert.equal(opts.headers["x-goog-api-key"],key);assert.deepEqual(JSON.parse(opts.body),{contents:[{role:"user",parts:[{text:"Return only the integer result of 17 multiplied by 19."}]}],generationConfig:{maxOutputTokens:512}});return Response.json({modelVersion:MODEL,candidates:[{finishReason:"STOP",content:{parts:[{text:"323"}]}}],usageMetadata:{promptTokenCount:12,candidatesTokenCount:1,totalTokenCount:13}});};
 return {ctx:{session:{subject,expires:now+600000},env,store,clock:()=>now,fetcher},calls,rows};
}
test("only one owner-authorized fixed development test; no arbitrary data or secret output",async()=>{
 const {ctx,calls,rows}=fixture();
 assert.equal((await geminiDevelopment(ctx,"GET")).available,true);
 await assert.rejects(geminiDevelopment(ctx,"POST",{...consent,prompt:"private"}),/consent_required/);
 await assert.rejects(geminiDevelopment(ctx,"POST",{...consent,confirmFreeProject:false}),/consent_required/);assert.equal(calls.length,0);
 const r=await Promise.allSettled([geminiDevelopment(ctx,"POST",consent),geminiDevelopment(ctx,"POST",consent)]);
 assert.equal(r.filter(x=>x.status==="fulfilled").length,1);assert.equal(calls.length,1);const passed=r.find(x=>x.status==="fulfilled").value;assert.equal(passed.status,"fixture-passed");assert.equal(passed.accountCostVerified,false);assert.equal(passed.available,false);
 assert.equal((await geminiDevelopment(ctx,"GET")).status,"fixture-passed");assert.ok(!JSON.stringify([...rows.values()]).includes(key));assert.ok(!JSON.stringify(passed).includes(key));assert.ok(!JSON.stringify([...rows.values()]).includes("multiplied"));
});
test("missing/expired grant, other account, invalid session and missing storage block all dispatch",async()=>{
 const {ctx,calls}=fixture();
 for(const x of [{...ctx,env:{}},{...ctx,session:{subject:"github:999",expires:now+60000}},{...ctx,clock:()=>now+7200000},{...ctx,store:{}}])await assert.rejects(geminiDevelopment(x,"POST",consent));
 assert.equal(calls.length,0);
});
test("unknown result, reported charge, wrong model and quota errors consume the single attempt",async()=>{
 for(const outcome of ["throw","wrong","cost","quota"]){
  const {ctx}=fixture();let n=0;ctx.fetcher=async()=>{n++;if(outcome==="throw")throw Error("unknown");if(outcome==="quota")return Response.json({}, {status:429});return Response.json({modelVersion:outcome==="wrong"?"other":MODEL,cost:outcome==="cost"?0.01:0,candidates:[{finishReason:"STOP",content:{parts:[{text:"323"}]}}]});};
  const result=await geminiDevelopment(ctx,"POST",consent);assert.equal(result.status,{throw:"uncertain",wrong:"identity-mismatch",cost:"cost-policy-rejected",quota:"quota-rejected"}[outcome]);await assert.rejects(geminiDevelopment(ctx,"POST",consent),/already_reserved/);assert.equal(n,1);
 }
});
