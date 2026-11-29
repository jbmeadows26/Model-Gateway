import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign,createHash} from "node:crypto";
import {createAccount,parseResponseStream,CALLBACK,createLocalServer,ORIGIN} from "../scripts/local-chatgpt.mjs";
import {discoverProviders,run,LOCAL_ACCOUNT_API} from "../site/fact-check/engine.mjs";
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const key={...publicKey.export({format:"jwk"}),kid:"fixture",alg:"RS256",use:"sig"};
const clientId="oaiapp_fixture1234",now=Date.now();
const jwt=claim=>{const a=Buffer.from(JSON.stringify({alg:"RS256",kid:"fixture"})).toString("base64url"),b=Buffer.from(JSON.stringify(claim)).toString("base64url");return a+"."+b+"."+sign("RSA-SHA256",Buffer.from(a+"."+b),privateKey).toString("base64url");};
const json=x=>new Response(JSON.stringify(x));
const stream=(model="gpt-fixture",status="completed")=>["data: "+JSON.stringify({type:"response.output_text.delta",delta:"answer"}),"data: "+JSON.stringify({type:"response."+status,response:{model,status,usage:{input_tokens:1}}})].join("\n\n")+"\n\n";
test("official dynamic account registration verifies nonce, PKCE, catalog and completion",async()=>{
 let url,registration,called=0;
 const a=createAccount({hostId:"urn:uuid:fixture",now:()=>now,saveRegistration:async r=>{registration=r;},fetcher:async(u,o)=>{
  if(u.endsWith("/oauth/token")){const f=new URLSearchParams(o.body);assert.equal(f.get("client_id"),clientId);assert.equal(f.get("redirect_uri"),CALLBACK);assert.equal(createHash("sha256").update(f.get("code_verifier")).digest("base64url"),url.searchParams.get("code_challenge"));return json({access_token:"fixture-secret",token_type:"Bearer",expires_in:3600,scope:"openid resource.invoke chatgpt.tokens.use.direct",id_token:jwt({iss:"https://auth.openai.com",sub:"fixture-sub",aud:[clientId],nonce:url.searchParams.get("nonce"),iat:now/1000,exp:now/1000+3600})});}
  if(u.endsWith("jwks.json"))return json({keys:[key]});
  assert.equal(o.headers.Authorization,"Bearer fixture-secret");
  if(u.endsWith("/models"))return json({models:[{slug:"gpt-fixture",display_name:"Fixture",visibility:"list"},{slug:"hidden",visibility:"hidden"}]});
  called++;assert.deepEqual(JSON.parse(o.body),{model:"gpt-fixture",input:[{role:"user",content:"question"}],store:false,stream:true});return new Response(stream());
 }});
 assert.throws(()=>a.begin(false));url=new URL(a.begin(true).url);assert.equal(url.searchParams.get("client_id"),"dynamic_agent_client");
 await a.complete(new URLSearchParams({code:"fixture-code",state:url.searchParams.get("state"),client_id:clientId}));
 assert.equal(a.status().connected,true);assert.deepEqual(registration,{clientId,subject:"fixture-sub"});assert.ok(!JSON.stringify(a.status()).includes("fixture-secret"));
 assert.deepEqual(await a.models(),{models:[{id:"gpt-fixture",name:"Fixture"}]});
 await assert.rejects(a.infer({model:"hidden",messages:[{role:"user",content:"question"}],allowPlan:true}));assert.equal(called,0);
 const r=await a.infer({model:"gpt-fixture",messages:[{role:"user",content:"question"}],allowPlan:true});assert.equal(r.answer,"answer");
 a.disconnect();assert.equal(a.status().connected,false);await assert.rejects(a.models());
 const returning=new URL(a.begin(true).url);assert.equal(returning.searchParams.get("client_id"),clientId);
});
test("bad state never exchanges; mismatched and partial streams rejected",async()=>{
 let calls=0;const a=createAccount({hostId:"fixture",fetcher:async()=>{calls++;throw Error("unexpected");}});
 a.begin(true);await assert.rejects(a.complete(new URLSearchParams({state:"bad",code:"code",client_id:clientId})));assert.equal(calls,0);
 assert.throws(()=>parseResponseStream(stream("other"),"gpt-fixture"));assert.throws(()=>parseResponseStream(stream("gpt-fixture","failed"),"gpt-fixture"));assert.throws(()=>parseResponseStream('data: {"type":"response.output_text.delta","delta":"partial"}\n\n',"gpt-fixture"));
});
test("identity-only grants and invalid nonce cannot enable inference",async()=>{
 for(const badNonce of [false,true]){
  let url;const a=createAccount({hostId:"fixture",now:()=>now,fetcher:async(u)=>{
   if(u.endsWith("jwks.json"))return json({keys:[key]});
   return json({access_token:"fixture-secret",token_type:"Bearer",expires_in:3600,scope:badNonce?"openid resource.invoke chatgpt.tokens.use.direct":"openid profile email",id_token:jwt({iss:"https://auth.openai.com",sub:"fixture-sub",aud:[clientId],nonce:badNonce?"wrong":url.searchParams.get("nonce"),iat:now/1000,exp:now/1000+3600})});
  }});
  url=new URL(a.begin(true).url);
  await assert.rejects(a.complete(new URLSearchParams({state:url.searchParams.get("state"),code:"code",client_id:clientId})));
  assert.equal(a.status().connected,false);await assert.rejects(a.models());
 }
});
test("Gateway routes authorized subscription models through the local adapter only",async()=>{
 const session={chatgpt:{connected:true,confirmed:true}},seen=[];
 const f=async(u,o)=>{seen.push(u);if(u===LOCAL_ACCOUNT_API+"/models")return json({models:[{id:"gpt-fixture",name:"Fixture"}]});if(u.endsWith("/models"))return json({data:[]});assert.equal(u,LOCAL_ACCOUNT_API+"/infer");assert.equal(o.credentials,"same-origin");assert.equal(JSON.parse(o.body).allowPlan,true);return json({model:"gpt-fixture",status:"completed",answer:"account answer"});};
 const c=await discoverProviders(session,f);assert.equal(c.models.length,1);
 const r=await run({prompt:"question",models:["chatgpt::gpt-fixture"],mode:"answer",available:c.models,key:"",consent:true,session},f);assert.equal(r.answers[0].answer,"account answer");
 await assert.rejects(run({prompt:"question",models:["chatgpt::gpt-fixture"],mode:"answer",available:c.models,key:"",consent:true,session:{}},f));assert.equal(seen.filter(u=>u.endsWith("/infer")).length,1);
});
test("local HTTP runtime rejects cross-origin mutations and requires a browser session",async()=>{
 const server=createLocalServer({hostId:"fixture",fetcher:async()=>{throw Error("No provider requests expected");}});
 await new Promise(r=>server.listen(43117,"127.0.0.1",r));
 try{
  assert.equal((await fetch(ORIGIN+"/local/status")).status,403);
  const root=await fetch(ORIGIN),cookie=root.headers.get("set-cookie").split(";")[0];assert.equal(root.status,200);assert.match(root.headers.get("set-cookie"),/HttpOnly/);
  const headers={"Cookie":cookie,"Content-Type":"application/json"};
  assert.equal((await fetch(ORIGIN+"/local/start",{method:"POST",headers:{...headers,Origin:"https://other.invalid"},body:'{"confirmed":true}'})).status,403);
  const good=await fetch(ORIGIN+"/local/start",{method:"POST",headers:{...headers,Origin:ORIGIN},body:'{"confirmed":true}'});assert.equal(good.status,200);assert.equal(new URL((await good.json()).url).origin,"https://auth.openai.com");
  assert.equal((await fetch(ORIGIN+"/local/status",{headers:{Cookie:cookie}})).status,200);
 }finally{await new Promise(r=>server.close(r));}
});
