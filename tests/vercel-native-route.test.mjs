import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {readFile} from "node:fs/promises";
import {normalizeNativeRequest,NATIVE_ROUTES} from "../backend/vercel-native-route.mjs";
import {makeHandler} from "../backend/gateway.mjs";
const origin="https://gateway.example.com";
test("every native route has exactly one explicit Vercel rewrite and fixed destination",async()=>{
 const config=JSON.parse(await readFile(new URL("../vercel.json",import.meta.url),"utf8"));
 assert.equal(config.rewrites.filter(r=>r.source.startsWith("/api/gateway/native/")).length,NATIVE_ROUTES.length);
 assert.deepEqual(config.rewrites.filter(r=>!r.source.startsWith("/api/gateway/native/")),[{source:"/workspace",destination:"/workspace.html"}]);
 assert.deepEqual(config.redirects,[{source:"/marketing",destination:"/",permanent:false},{source:"/marketing/",destination:"/",permanent:false},{source:"/workspace/",destination:"/workspace",permanent:false}]);
 assert.ok(NATIVE_ROUTES.includes("workflow/retry"),"Saved-stage retry must be routable");
 for(const route of NATIVE_ROUTES){
  const matches=config.rewrites.filter(r=>r.source==="/api/gateway/native/"+route);
  assert.equal(matches.length,1);const u=new URL(matches[0].destination,origin);
  assert.equal(u.pathname,"/api/gateway/dispatch");assert.equal(u.searchParams.get("__gw_native"),route);
  assert.equal(normalizeNativeRequest(new Request(u)).url,origin+"/api/gateway/native/"+route);
 }
});
test("preserves original methods, origin, cookie and JSON body through rewritten URL",async()=>{
 const req=new Request(origin+"/api/gateway/dispatch?__gw_native=project%2Fput",{method:"POST",headers:{Origin:origin,Cookie:"fixture=session","Content-Type":"application/json"},body:JSON.stringify({id:"fixture"})});
 const r=normalizeNativeRequest(req);assert.equal(r.url,origin+"/api/gateway/native/project/put");assert.equal(r.method,"POST");assert.equal(r.headers.get("origin"),origin);assert.equal(r.headers.get("cookie"),"fixture=session");assert.deepEqual(await r.json(),{id:"fixture"});
});
test("original and rewritten URL forms work; malformed, duplicate, conflicting and non-native routes are rejected",()=>{
 assert.equal(normalizeNativeRequest(new Request(origin+"/api/gateway/native/models")).url,origin+"/api/gateway/native/models");
 assert.equal(normalizeNativeRequest(new Request(origin+"/api/gateway/native/models?__gw_native=models")).url,origin+"/api/gateway/native/models");
 for(const path of ["/api/gateway/dispatch","/api/gateway/dispatch?__gw_native=login","/api/gateway/dispatch?__gw_native=../login","/api/gateway/dispatch?__gw_native=models&__gw_native=infer","/api/gateway/native/models?__gw_native=infer","/api/gateway/native/unknown","/api/gateway/login?__gw_native=models"])assert.equal(normalizeNativeRequest(new Request(origin+path)),null,path);
});
test("rewritten protected routes still enforce session and origin before inference",async()=>{
 const env={GATEWAY_ORIGIN:origin,GITHUB_CLIENT_ID:"fixture",GITHUB_CLIENT_SECRET:"fixture",GATEWAY_VAULT_KEY:randomBytes(32).toString("base64")};
 let calls=0;const store={read:async()=>null};
 const handler=makeHandler({env,store,fetcher:async()=>{calls++;throw Error("network forbidden");}});
 for(const route of ["models","access","project/list","account","media","workflow/capabilities"]){
  const r=await handler(normalizeNativeRequest(new Request(origin+"/api/gateway/dispatch?__gw_native="+encodeURIComponent(route))));assert.equal(r.status,401);assert.equal(r.headers.get("cache-control"),"no-store");
 }
 for(const route of ["infer","project/read","workflow/status","workflow/retry","media/start"]){
  const r=await handler(normalizeNativeRequest(new Request(origin+"/api/gateway/dispatch?__gw_native="+encodeURIComponent(route),{method:"POST",headers:{Origin:"https://evil.example","Content-Type":"application/json"},body:"{}"})));assert.equal(r.status,403);assert.equal(r.headers.get("cache-control"),"no-store");
 }
 assert.equal(calls,0);
});
