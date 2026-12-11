import {allowedGatewayOrigin} from "../backend/gateway-origin.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomBytes} from "node:crypto";
import {makeHandler,seal,unseal} from "../backend/gateway.mjs";
const origin="https://gateway.example.com",key="test-only-fake-api-key-12345";
const sha=s=>createHash("sha256").update(s).digest("hex");
const cookies=r=>r.headers.getSetCookie().map(s=>s.split(";")[0]).join("; ");
function fixture(){
 let time=Date.now(),calls=[],map=new Map();
 const store={read:async k=>map.get(k),write:async(k,v)=>{map.set(k,v);},create:async(k,v)=>{if(map.has(k))return false;map.set(k,v);return true;},remove:async k=>{map.delete(k);},removeIfRevision:async(k,rev)=>{const row=map.get(k);if(!row||row.revision!==rev||row.expires<=time)return false;return map.delete(k);},compareAndSwap:async(k,rev,v)=>{const old=map.get(k);if(!old||old.expires<=time||old.revision!==rev)return false;map.set(k,v);return true;}};
 const env={GATEWAY_ORIGIN:origin,GITHUB_CLIENT_ID:"fixture-id",GITHUB_CLIENT_SECRET:"fixture-secret",GATEWAY_VAULT_KEY:randomBytes(32).toString("base64"),GATEWAY_DIRECT_PILOT:"true",GATEWAY_FREE_APPROVALS:JSON.stringify({"github:123":{groq:{keySha256:sha(key),expires:time+7200000},gemini:{keySha256:sha(key),expires:time+7200000}}})};
 let expectedChallenge,identityId=123,catalogHook;
 const fetcher=async(url,opts)=>{
  calls.push({url,opts});
  if(url.endsWith("/access_token")){assert.equal(createHash("sha256").update(opts.body.get("code_verifier")).digest("base64url"),expectedChallenge);return Response.json({access_token:"mock-github-token"});}
  if(url==="https://api.github.com/user")return Response.json({id:identityId,email:"ignored@example.com"});
  if(url.includes("huggingface.co/api/models"))return Response.json([{id:"example/speech",pipeline_tag:"automatic-speech-recognition"}]);
  if(url.includes("router.huggingface.co"))return Response.json({data:[{id:"example/text",architecture:{input_modalities:["text"],output_modalities:["text"]}}]});
  if(url==="https://api.openai.com/v1/responses")return Response.json({model:"openai/gpt-oss-20b",status:"completed",output:[{type:"message",role:"assistant",content:[{type:"output_text",text:"Native fixture"}]}]});
  if(url.endsWith("/models")){await catalogHook?.();return Response.json({data:[{id:"openai/gpt-oss-20b"},{id:"paid-model"}]});}
  if(url.includes("/models?pageSize"))return Response.json({models:[{name:"models/gemini-3.5-flash-lite",supportedGenerationMethods:["generateContent"]}]});
  if(url.endsWith("/chat/completions"))return Response.json({model:"openai/gpt-oss-20b",choices:[{message:{content:"Groq fixture"},finish_reason:"stop"}]});
  if(url.endsWith(":generateContent"))return Response.json({modelVersion:"gemini-3.5-flash-lite",candidates:[{content:{parts:[{text:"Gemini fixture"}]},finishReason:"STOP"}]});
  throw Error("Unexpected URL");
 };
 const handle=makeHandler({store,env,fetcher,now:()=>time});
 const req=(path,{method="GET",cookie="",data,source=origin}={})=>handle(new Request(origin+"/api/gateway/"+path,{method,headers:{cookie,origin:source,...(data?{"content-type":"application/json"}:{})},...(data?{body:JSON.stringify(data)}:{})}));
 async function login(id=123){identityId=id;const start=await req("login"),u=new URL(start.headers.get("location"));expectedChallenge=u.searchParams.get("code_challenge");const state=u.searchParams.get("state"),callback="callback?code=fixture&state="+state,cookie=cookies(start);const end=await req(callback,{cookie});assert.equal(end.status,303);assert.equal(end.headers.get("location"),origin+"/workspace");return {cookie:cookies(end),callback,oauthCookie:cookie};}
 return {req,login,map,calls,env,advance:ms=>time+=ms,onCatalog:fn=>catalogHook=fn};
}
test("OAuth callback uses PKCE, one-time state and stable provider subject",async()=>{const f=fixture(),s=await f.login();assert.equal((await f.req(s.callback,{cookie:s.oauthCookie})).status,400);const r=await f.req("session",{cookie:s.cookie});assert.equal((await r.json()).signedIn,true);assert.ok(!JSON.stringify([...f.map.values()]).includes("mock-github-token"));assert.ok(!JSON.stringify([...f.map.values()]).includes("ignored@example.com"));});
test("reject unauthenticated calls, cross-origin mutations and unsupported paid providers",async()=>{const f=fixture();assert.equal((await f.req("session")).status,401);const s=await f.login();assert.equal((await f.req("connect",{method:"POST",cookie:s.cookie,data:{provider:"groq",key,confirmNonBillable:true},source:"https://evil.example"})).status,403);assert.equal((await f.req("connect",{method:"POST",cookie:s.cookie,data:{provider:"deepseek",key,confirmNonBillable:true}})).status,400);});
test("both server-side inference paths require approved keys and exact models",async()=>{const f=fixture(),s=await f.login();const post=(path,data)=>f.req(path,{method:"POST",cookie:s.cookie,data});assert.equal((await post("connect",{provider:"groq",key:"unapproved-key-123456",confirmNonBillable:true})).status,403);for(const [provider,model,answer] of [["groq","openai/gpt-oss-20b","Groq fixture"],["gemini","gemini-3.5-flash-lite","Gemini fixture"]]){const r=await post("connect",{provider,key,confirmNonBillable:true});assert.equal(r.status,200);const connected=await r.json();assert.equal(connected.integrated,false);assert.ok(connected.models.includes(model));assert.ok(!JSON.stringify([...f.map.values()]).includes(key));assert.equal((await post("infer",{provider,model:"paid-model",prompt:"hello",consent:true})).status,400);const a=await post("infer",{provider,model,prompt:"hello",consent:true});assert.equal(a.status,200);assert.equal((await a.json()).answer,answer);assert.equal((await post("disconnect",{provider})).status,200);assert.equal((await post("infer",{provider,model,prompt:"hello",consent:true})).status,401);}});
test("pilot defaults off and session expiry prevents use",async()=>{const f=fixture(),s=await f.login();f.env.GATEWAY_DIRECT_PILOT="false";assert.equal((await f.req("connect",{method:"POST",cookie:s.cookie,data:{provider:"groq",key,confirmNonBillable:true}})).status,503);f.advance(3600001);assert.equal((await f.req("session",{cookie:s.cookie})).status,401);});
test("vault is bound to session and provider context",()=>{const k=randomBytes(32),v=seal(k,key,"a");assert.equal(unseal(k,v,"a"),key);assert.throws(()=>unseal(k,v,"b"));});
test("logout invalidates server session",async()=>{const f=fixture(),s=await f.login();assert.equal((await f.req("logout",{method:"POST",cookie:s.cookie})).status,200);assert.equal((await f.req("session",{cookie:s.cookie})).status,401);});

test("private bug intake works without OAuth; limits and CORS enforced",async()=>{
 const f=fixture();delete f.env.GITHUB_CLIENT_ID;delete f.env.GITHUB_CLIENT_SECRET;
 const source="https://jbmeadows26.github.io",data={area:"Task execution",description:"Run did not return a result",diagnostics:{width:390,height:844,browser:"Safari/WebKit"}};
 const pre=await f.req("bug-report",{method:"OPTIONS",source});assert.equal(pre.status,204);assert.equal(pre.headers.get("access-control-allow-origin"),source);
 const submit=(body=data,from=source)=>f.req("bug-report",{method:"POST",source:from,data:body});
 assert.equal((await submit(data,"https://evil.example")).status,403);
 assert.equal((await submit({...data,prompt:"private"})).status,400);
 assert.equal((await submit({...data,description:'api_key = "abcdefghijk"'})).status,400);
 const r=await submit();assert.equal(r.status,201);assert.equal(r.headers.get("access-control-allow-origin"),source);const receipt=(await r.json()).receipt;assert.match(receipt,/^bug_[A-Za-z0-9_-]{43}$/);assert.equal(f.map.get("bug-report/"+receipt).description,data.description);assert.equal(f.calls.length,0);
 for(let i=1;i<20;i++)assert.equal((await submit()).status,201);
 assert.equal((await submit()).status,429);
});

test("public independent catalog is bounded, credential-free, cached and never enables execution",async()=>{
 const f=fixture();
 const a=await f.req("catalog",{source:"https://jbmeadows26.github.io"});
 assert.equal(a.status,200);
 assert.equal(a.headers.get("access-control-allow-origin"),"https://jbmeadows26.github.io");
 const report=await a.json();
 assert.equal(report.policy.inference,false);
 assert.ok(report.sources.find(s=>s.provider==="hf-hub").models.some(m=>m.id==="example/speech"));
 assert.ok(report.sources.filter(s=>!s.provider.startsWith("hf-")).every(s=>s.status==="authorization-required"));
 assert.ok(report.sources.flatMap(s=>s.models).every(m=>m.executionAuthorized===false));
 assert.equal(f.calls.length,2);assert.ok(f.calls.every(c=>c.opts.method==="GET"&&!c.opts.headers.Authorization));
 assert.equal((await f.req("catalog")).status,200);assert.equal(f.calls.length,2);
 assert.equal((await f.req("catalog",{source:"https://evil.example"})).status,403);
 assert.equal((await f.req("catalog",{method:"POST",data:{}})).status,405);
});

test("native endpoints use only authenticated account approvals and do not expose keys",async()=>{
 const f=fixture();
 assert.equal((await f.req("native/models")).status,401);
 const s=await f.login(),cookie=s.cookie,post=data=>f.req("native/infer",{method:"POST",cookie,data});
 assert.equal((await (await f.req("native/models",{cookie})).json()).enabled,false);
 const now=Date.now();
 f.env.GATEWAY_NATIVE_TEXT_ENABLED="true";
 f.env.GATEWAY_NATIVE_OPENAI_API_KEY=key;
 f.env.GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT="2";
 const a={subject:"github:123",provider:"openai",model:"openai/gpt-oss-20b",modality:"text",additionalSpendLimit:0,providerEnforcedNonBillable:true,commercialUseApproved:true,billingEvidenceRef:"fixture/billing",termsEvidenceRef:"fixture/terms",expires:now+3600000,keySha256:sha(key),maxOutputTokens:1024,maxCallsPerHour:2};
 f.env.GATEWAY_NATIVE_TEXT_APPROVALS=JSON.stringify([a,{...a,subject:"github:999",model:"paid-model"}]);
 const before=f.calls.length,list=await f.req("native/models",{cookie});
 assert.equal(list.status,200);const inventory=await list.json();assert.equal(inventory.models.length,1);assert.equal(inventory.models[0].model,a.model);assert.ok(!JSON.stringify(inventory).includes(key));assert.equal(f.calls.length,before);
 assert.equal((await f.req("native/models",{cookie,source:"https://evil.example"})).status,403);
 assert.equal((await post({provider:"openai",model:a.model,prompt:"hello",consent:true,approval:a})).status,400);
 assert.equal((await post({provider:"openai",model:"paid-model",prompt:"hello",consent:true})).status,403);
 assert.equal(f.calls.length,before);
 const answer=await post({provider:"openai",model:a.model,prompt:"hello",consent:true});assert.equal(answer.status,200);assert.equal((await answer.json()).answer,"Native fixture");
 await f.req("logout",{method:"POST",cookie});assert.equal((await post({provider:"openai",model:a.model,prompt:"hello",consent:true})).status,401);
});

test("account summary is authenticated, server-owned, and billing remains disabled",async()=>{
 const f=fixture();
 assert.equal((await f.req("native/account")).status,401);
 const {cookie}=await f.login();
 const r=await f.req("native/account",{cookie});
 assert.equal(r.status,200);const a=await r.json();
 assert.equal(a.tier,"free");assert.equal(a.billingEnabled,false);assert.equal(a.limitsEnabled,false);
 assert.equal((await f.req("native/account",{cookie,source:"https://evil.example"})).status,403);
 assert.equal((await f.req("native/account",{cookie,method:"POST",data:{tier:"enterprise"}})).status,405);
 f.env.GATEWAY_ACCOUNT_LIMITS_ENABLED="true";
 assert.equal((await f.req("native/account",{cookie})).status,503);
 const before=f.calls.length;
 assert.equal((await f.req("connect",{method:"POST",cookie,data:{provider:"groq",key,confirmNonBillable:true}})).status,503);
 assert.equal(f.calls.length,before);
 await f.req("logout",{method:"POST",cookie});assert.equal((await f.req("native/account",{cookie})).status,401);
});

test("hosted workflow endpoints enforce session, origin and feature flag",async()=>{
 const f=fixture(),s=await f.login();
 const post=(action,data,source=origin)=>f.req("native/workflow/"+action,{method:"POST",cookie:s.cookie,data,source});
 assert.equal((await f.req("native/workflow/capabilities")).status,401);
 assert.equal((await (await f.req("native/workflow/capabilities",{cookie:s.cookie})).json()).enabled,false);
 assert.equal((await post("start",{})).status,503);
 assert.equal((await post("start",{},"https://evil.example")).status,403);
 f.env.GATEWAY_HOSTED_WORKFLOW_ENABLED="true";
 assert.equal((await post("start",{})).status,400);
 assert.equal((await post("status",{id:"a".repeat(32)})).status,404);
 await f.req("logout",{method:"POST",cookie:s.cookie});assert.equal((await post("status",{id:"a".repeat(32)})).status,401);
});

test("collaborative project routes enforce first-party session and origin",async()=>{
 const f=fixture(),s=await f.login(),id="a".repeat(32);
 assert.equal((await f.req("native/project/list")).status,401);
 assert.equal((await (await f.req("native/project/list",{cookie:s.cookie})).json()).enabled,false);
 f.env.GATEWAY_PROJECT_COLLABORATION_ENABLED="true";f.env.GATEWAY_PROJECT_COLLABORATION_KEY=randomBytes(32).toString("base64");
 const expires=Date.now()+86400000;
 f.env.GATEWAY_PROJECT_GRANTS=JSON.stringify([{id,expires,members:[{subject:"github:123",role:"owner",expires}]}]);
 const post=(action,data,source=origin)=>f.req("native/project/"+action,{method:"POST",cookie:s.cookie,data,source});
 assert.equal((await post("read",{id},"https://evil.example")).status,403);
 assert.equal((await post("read",{id})).status,200);
 const r=await post("put",{id,revision:0,shareConsent:true,entry:{id:"note",kind:"decision",sourceRef:"fixture",text:"Private fixture"}});
 assert.equal(r.status,200);assert.equal((await r.json()).revision,1);
 await f.req("logout",{method:"POST",cookie:s.cookie});assert.equal((await post("read",{id})).status,401);
});

test("Gemini internal development endpoint requires same-origin authenticated owner and exact grant",async()=>{const f=fixture();assert.equal((await f.req("native/development/gemini")).status,401);assert.equal((await f.req("native/development/gemini",{method:"POST",source:"https://evil.example",data:{}})).status,403);const s=await f.login();assert.deepEqual(await (await f.req("native/development/gemini",{cookie:s.cookie})).json(),{enabled:false});assert.equal((await f.req("native/development/gemini",{cookie:s.cookie,method:"POST",data:{adultUSDeveloper:true,confirmFreeProject:true,consent:true}})).status,403);});

test("custom production domain and legacy alias are explicitly allowed, not arbitrary hosts",()=>{
 const old="https://model-gateway-two.vercel.app",next="https://elephantgateway.com";
 for(const configured of [old,next]){assert.equal(allowedGatewayOrigin(configured,old),true);assert.equal(allowedGatewayOrigin(configured,next),true);assert.equal(allowedGatewayOrigin(configured,"https://evil.example"),false);}
 assert.equal(allowedGatewayOrigin("https://gateway.example.com",next),false);
 assert.equal(allowedGatewayOrigin(undefined,next),false);
});


test("unified access uses one Gateway session, no provider network, and no invented connections",async()=>{
 const f=fixture();
 assert.equal((await f.req("native/access")).status,401);
 const {cookie}=await f.login();
 const before=f.calls.length;
 assert.equal((await f.req("native/access",{cookie,source:"https://evil.example"})).status,403);
 assert.equal((await f.req("native/access",{method:"POST",cookie,data:{}})).status,405);
 const response=await f.req("native/access",{cookie});assert.equal(response.status,200);
 const empty=await response.json();
 assert.equal(empty.schema,"gateway.unified-access.v1");
 assert.equal(empty.identity.signedIn,true);
 assert.equal(empty.policy.additionalAccountTarget,2);
 assert.equal(empty.policy.paidFallback,false);
 assert.equal(empty.hosted.approvedCount,0);
 assert.equal(empty.hosted.liveVerifiedCount,0);
 assert.equal(empty.local.additionalSignInRequired,false);
 assert.deepEqual(empty.connections.active,[]);
 assert.equal(f.calls.length,before);
 const now=Date.now();
 f.env.GATEWAY_NATIVE_TEXT_ENABLED="true";
 f.env.GATEWAY_NATIVE_OPENAI_API_KEY=key;
 f.env.GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT="2";
 const approval={subject:"github:123",provider:"openai",model:"openai/gpt-oss-20b",modality:"text",additionalSpendLimit:0,providerEnforcedNonBillable:true,commercialUseApproved:true,billingEvidenceRef:"fixture/billing",termsEvidenceRef:"fixture/terms",expires:now+3600000,keySha256:sha(key),maxOutputTokens:1024,maxCallsPerHour:2};
 f.env.GATEWAY_NATIVE_TEXT_APPROVALS=JSON.stringify([approval,{...approval,subject:"github:999",model:"private-other-user"}]);
 const approved=await (await f.req("native/access",{cookie})).json();
 assert.equal(approved.hosted.approvedCount,1);
 assert.equal(approved.hosted.eligibleToAttemptCount,1);
 assert.equal(approved.hosted.routes[0].additionalSignInRequired,false);
 assert.equal(approved.hosted.routes[0].liveInferenceVerified,false);
 assert.ok(!JSON.stringify(approved).includes(key));
 assert.ok(!JSON.stringify(approved).includes("private-other-user"));
 assert.equal(f.calls.length,before);
 f.env.GATEWAY_NATIVE_TEXT_APPROVALS="invalid-json";
 assert.equal((await f.req("native/access",{cookie})).status,503);
 f.advance(3600001);
 assert.equal((await f.req("native/access",{cookie})).status,401);
});

test("workflow retry endpoint rejects unauthenticated requests and cross-origin mutations",async()=>{
 const f=fixture(),s=await f.login(),data={id:"a".repeat(32),revision:1,stageId:"s1",approve:true};
 assert.equal((await f.req("native/workflow/retry",{method:"POST",data})).status,401);
 assert.equal((await f.req("native/workflow/retry",{method:"POST",cookie:s.cookie,data,source:"https://evil.example"})).status,403);
 assert.equal((await f.req("native/workflow/retry",{method:"GET",cookie:s.cookie})).status,405);
});

test("two OAuth fixture subjects stay isolated despite same email; logout clears only its session and credentials",async()=>{
 const f=fixture(),a=await f.login(123),b=await f.login(456);
 assert.notEqual(a.cookie,b.cookie);
 const post=(session,path,data,source=origin)=>f.req(path,{method:"POST",cookie:session.cookie,data,source});
 const request={provider:"groq",key,confirmNonBillable:true};
 assert.equal((await post(a,"connect",request)).status,200);
 const before=f.calls.length;
 assert.equal((await post(b,"connect",request)).status,403);
 assert.equal((await post(b,"infer",{provider:"groq",model:"openai/gpt-oss-20b",prompt:"fixture",consent:true})).status,401);
 assert.equal((await post(a,"logout",{}, "https://evil.example")).status,403);
 assert.equal(f.calls.length,before);
 assert.equal((await post(a,"logout",{})).status,200);
 assert.equal((await f.req("session",{cookie:a.cookie})).status,401);
 assert.equal((await f.req("session",{cookie:b.cookie})).status,200);
 assert.equal([...f.map.keys()].filter(k=>k.startsWith("credential/")).length,0);
});
test("legacy logout during catalog discovery prevents inference POST or late credential storage",async()=>{
 for(const action of ["connect","infer"]){
  const f=fixture(),a=await f.login(),post=(path,data)=>f.req(path,{method:"POST",cookie:a.cookie,data});
  const connect={provider:"groq",key,confirmNonBillable:true};
  if(action==="infer")assert.equal((await post("connect",connect)).status,200);
  const before=f.calls.length;
  f.onCatalog(async()=>{assert.equal((await post("logout",{})).status,200);});
  const response=await post(action,action==="connect"?connect:{provider:"groq",model:"openai/gpt-oss-20b",prompt:"fixture",consent:true});
  assert.equal(response.status,401);
  assert.equal(f.calls.length,before+1);
  assert(f.calls.at(-1).url.endsWith("/models"));
  assert.equal([...f.map.keys()].filter(k=>k.startsWith("credential/")).length,0);
 }
});
test("OAuth session cookies enforce host-only secure attributes and reject duplicate session cookies",async()=>{
 const f=fixture(),s=await f.req("login");
 for(const c of s.headers.getSetCookie()){assert.match(c,/^__Host-gw_oauth=/);assert.match(c,/; Path=\//);assert.match(c,/; HttpOnly/);assert.match(c,/; Secure/);assert.match(c,/; SameSite=Lax/);assert.doesNotMatch(c,/; Domain=/i);}
 const a=await f.login();
 const sessionCookie=a.cookie.split("; ").find(x=>x.startsWith("__Host-gw_session="));
 assert.equal((await f.req("session",{cookie:sessionCookie+"; "+sessionCookie})).status,401);
 const r=await f.req("logout",{method:"POST",cookie:a.cookie});
 const c=r.headers.getSetCookie()[0];assert.match(c,/^__Host-gw_session=;/);assert.match(c,/; Max-Age=0/);assert.match(c,/; HttpOnly/);assert.match(c,/; Secure/);
});
