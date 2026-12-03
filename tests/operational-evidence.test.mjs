import test from "node:test";
import assert from "node:assert/strict";
import {classifyOutcome,recordOutcome,summarizeOperationalHour} from "../backend/operational-metrics.mjs";
import {inspectSecurity} from "../scripts/inspect-hosted-security.mjs";
const now=Date.UTC(2026,11,1,12,5),clock=()=>now,env={GATEWAY_OPERATIONAL_METRICS_ENABLED:"true"};
test("metrics disabled by default and only fixed endpoint groups accepted",async()=>{
 let calls=0;const store={consume:async()=>{calls++;return true;}};
 assert.equal(await recordOutcome({env:{},store,path:"native/infer",status:200,clock}),false);
 assert.equal(await recordOutcome({env,store,path:"native/project/private-user-value",status:200,clock}),false);
 assert.equal(await recordOutcome({env,store,path:"health",status:200,clock}),false);assert.equal(calls,0);
 assert.deepEqual(classifyOutcome("native/infer",429),{group:"text",outcome:"rate-limited"});
});
test("bounded count retains group and outcome only; storage error cannot mask endpoint result",async()=>{
 const calls=[],store={consume:async(...args)=>{calls.push(args);return true;}};
 assert.equal(await recordOutcome({env,store,path:"native/project/read",status:403,clock}),true);
 assert.deepEqual(calls[0],["operations/v1/"+Math.floor(now/3600000)+"/project/client-error",200,(Math.floor(now/3600000)+25)*3600000]);
 assert.equal(await recordOutcome({env,store:{consume:async()=>{throw Error("private");}},path:"native/infer",status:500,clock}),false);
});
test("capped and missing counts are not certified coverage",async()=>{
 const hour=Math.floor(now/3600000)-1,store={read:async k=>{if(k.endsWith("/text/success"))return {count:200};if(k.endsWith("/text/server-error"))throw Error();return null;}};
 const r=await summarizeOperationalHour({store,hour,clock}),text=r.rows.find(x=>x.group==="text");
 assert.equal(text.capped,true);assert.equal(text.available,false);assert.equal(text.counts["server-error"],null);assert.equal(r.errorRate,null);assert.equal(r.coverageVerified,false);
 await assert.rejects(summarizeOperationalHour({store,hour:hour+1,clock}),/Complete/);
});
const headers={"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'"};
test("production probes omit credentials and send only empty cross-origin mutation requests",async()=>{
 const calls=[],r=await inspectSecurity({identityConfigured:true,fetcher:async(u,o)=>{calls.push({u,o});return Response.json({error:"fixture"},{status:o.method==="POST"?403:401,headers});}});
 assert.equal(r.passed,true);assert.equal(r.safe,true);assert.equal(calls.length,13);assert.ok(calls.some(x=>x.u.endsWith('/native/workflow/retry')&&x.o.method==='POST'));assert.ok(calls.every(x=>x.o.credentials==="omit"&&!x.o.headers?.Authorization));assert.ok(calls.filter(x=>x.o.method==="POST").every(x=>x.o.headers.Origin==="https://gateway-probe.invalid"&&x.o.body==="{}"));
});
test("unconfigured identity stays blocked; unexpected success or missing headers fails",async()=>{
 const blocked=await inspectSecurity({identityConfigured:false,fetcher:async()=>Response.json({error:"identity_not_configured"},{status:503,headers})});
 assert.equal(blocked.blocked,true);assert.equal(blocked.passed,false);assert.equal(blocked.safe,true);
 for(const status of [200,401]){const r=await inspectSecurity({identityConfigured:true,fetcher:async()=>Response.json({},{status})});assert.equal(r.safe,false);}
});

test("missing native routes are not counted as successful rejection",async()=>{
 const r=await inspectSecurity({identityConfigured:true,fetcher:async url=>Response.json({error:"not_found"},{status:url.endsWith("/session")?401:404,headers})});assert.equal(r.safe,false);assert.equal(r.passed,false);assert.ok(r.checks.some(x=>x.status===404&&!x.passed));
});
