import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {accountPolicy,accountSummary,reserveAccountUsage,configurationStatus} from "../backend/account-policy.mjs";
import {makeNeonStore} from "../backend/neon-store.mjs";
import {validateLaunch,validatePhysicalMobileEvidence,MOBILE_DEVICES,MOBILE_CHECKS,MOBILE_CRITICAL_CAPABILITIES} from "../scripts/validate-launch.mjs";
import {inspectHosted} from "../scripts/verify-hosted-release.mjs";
const now=Date.now(),session={subject:"github:123",expires:now+3600000},clock=()=>now;
const env={GATEWAY_ACCOUNT_LIMITS_ENABLED:"true",GATEWAY_FREE_TEXT_DAILY_LIMIT:"2",GATEWAY_FREE_MEDIA_DAILY_LIMIT:"0"};
test("account entitlements are server-owned, expiring, nonbilling and fail closed",()=>{
 assert.equal(accountPolicy({session,env:{},clock}).limitsEnabled,false);
 assert.equal(accountPolicy({session,env,clock}).limits.text,2);
 const grant={subject:session.subject,tier:"pro",expires:now+10000,text:5,media:1};
 const enabled={...env,GATEWAY_ACCOUNT_GRANTS:JSON.stringify([grant])};
 const p=accountPolicy({session,env:enabled,clock});assert.equal(p.grant,"operator-pilot");assert.equal(p.billingEnabled,false);
 assert.equal(accountPolicy({session:{...session,subject:"github:456"},env:enabled,clock}).tier,"free");
 assert.throws(()=>accountPolicy({session,env:{...enabled,GATEWAY_ACCOUNT_GRANTS:JSON.stringify([grant,grant])},clock}),/account_policy_invalid/);
 assert.equal(accountPolicy({session,env:{...enabled,GATEWAY_ACCOUNT_GRANTS:JSON.stringify([{...grant,expires:now-1}])},clock}).tier,"free");
});
test("atomic usage counts attempts, isolates accounts, blocks zero limit and unavailable store",async()=>{
 const rows=new Map(),store={read:async k=>rows.get(k),consume:async(k,limit,expires)=>{const count=rows.get(k)?.count||0;if(count>=limit)return false;rows.set(k,{count:count+1,expires});return true;}};
 const ctx={session,env,clock,store,kind:"text"};
 await reserveAccountUsage(ctx);await reserveAccountUsage(ctx);
 await assert.rejects(reserveAccountUsage(ctx),/account_daily_limit/);
 await assert.rejects(reserveAccountUsage({...ctx,kind:"media"}),/account_daily_limit/);
 await assert.rejects(reserveAccountUsage({...ctx,store:{}}),/account_meter_unavailable/);
 const summary=await accountSummary(ctx);assert.equal(summary.usage.text.reserved,2);assert.equal(summary.usage.text.remaining,0);assert.equal(summary.paidFallback,false);
 assert.equal((await accountSummary({...ctx,session:{...session,subject:"github:456"}})).usage.text.reserved,0);
 assert.ok(!JSON.stringify([...rows]).includes(session.subject));
});
test("Neon counter is parameterized and atomic",async()=>{
 const calls=[],store=makeNeonStore(async(strings,...values)=>{calls.push({sql:strings.join("?"),values});return [{key:values[0]}];});
 assert.equal(await store.consume("fixture",2,now+100000),true);assert.match(calls[0].sql,/ON CONFLICT/);assert.match(calls[0].sql,/RETURNING key/);assert.ok(!calls[0].sql.includes("fixture"));assert.equal(calls[0].values.at(-1),2);
});
test("launch registry covers native and specialist routes, rejects forged live evidence",async()=>{
 const reg=JSON.parse(await readFile(new URL("../governance/launch-acceptance.json",import.meta.url),"utf8")),result=validateLaunch(reg);
 assert.equal(result.total,31);assert.equal(result.verified,0);assert.equal(result.commercialLaunchReady,false);
 reg.gates[0].status="verified";assert.throws(()=>validateLaunch(reg,{commit:"a".repeat(40)}));
});
test("hosted evidence distinguishes exact release and provider configuration from certification",async()=>{
 const commit="a".repeat(40),bytes="fixture",manifest={assets:Object.fromEntries(["index.html","style.css","engine.mjs","app.mjs","orchestrator.mjs"].map(x=>[x,createHash("sha256").update(bytes).digest("hex")]))};
 const origin="https://elephantgateway.com",marketing='<h1>See the whole picture.</h1><a href="/workspace">Get Started</a>';
 const fetcher=async (url,options={})=>{
  const parsed=new URL(url);assert.equal(parsed.origin,origin);
  if(parsed.pathname==="/") {assert.equal(options.redirect,"manual");return new Response(marketing);}
  if(parsed.pathname==="/api/gateway/health")return Response.json({status:"available",storage:"available",release:commit,nativeTextEnabled:true,billingEnabled:false});
  assert.ok(["/workspace","/style.css","/engine.mjs","/app.mjs","/orchestrator.mjs"].includes(parsed.pathname));return new Response(bytes);
 };
 const report=await inspectHosted({manifest,commit,fetcher});assert.equal(report.releaseVerified,true);assert.equal(report.liveInferenceVerified,false);assert.deepEqual(report.entry,{rootDirect:true,marketing:true});
 for(const [path,response,expected] of [
  ["/",()=>new Response(bytes),{rootDirect:true,marketing:false}],
  ["/",()=>new Response("",{status:307,headers:{location:"/marketing/"}}),{rootDirect:false,marketing:false}],
  ["/",()=>new Response("",{status:308,headers:{location:"/marketing/"}}),{rootDirect:false,marketing:false}],
  ["/",()=>new Response(marketing,{status:200,headers:{location:"/marketing/"}}),{rootDirect:false,marketing:true}],
  ["/",()=>new Response("",{status:307,headers:{location:"/workspace"}}),{rootDirect:false,marketing:false}],
  ["/",()=>new Response('<h1>See the whole picture.</h1>'),{rootDirect:true,marketing:false}],
  ["/",()=>new Response(marketing,{status:503}),{rootDirect:false,marketing:false}]
 ]){
  const bad=await inspectHosted({manifest,commit,fetcher:(url,options)=>new URL(url).pathname===path?response():fetcher(url,options)});
  assert.deepEqual(bad.entry,expected);assert.equal(bad.releaseVerified,false);
 }
 assert.equal((await inspectHosted({manifest,commit:"b".repeat(40),fetcher})).releaseVerified,false);
 assert.equal(configurationStatus({GITHUB_CLIENT_ID:"fixture",GITHUB_CLIENT_SECRET:"fixture",GATEWAY_VAULT_KEY:"invalid"}).identityConfigured,false);
});

test("physical mobile gate cannot be certified by generic desktop or viewport evidence",async()=>{
 const reg=JSON.parse(await readFile(new URL("../governance/launch-acceptance.json",import.meta.url),"utf8"));
 const gate=reg.gates.find(g=>g.id==="device-compatibility"),commit="a".repeat(40);
 assert.equal(gate.status,"blocked");assert.equal(gate.evidence.length,0);
 assert.deepEqual(gate.required.filter(t=>t.startsWith("physical-")).sort(),Object.keys(MOBILE_DEVICES).sort());
 gate.status="verified";const basic=type=>({type,fixture:false,result:"pass",commit,url:"https://example.invalid/evidence",verifier:"synthetic test only",at:"2026-12-06T12:00:00Z"});
 gate.evidence=gate.required.map(basic);assert.throws(()=>validateLaunch(reg,{commit}));
 const physical={...basic("physical-iphone-safari"),physicalDevice:true,emulated:false,softwareGpuOnly:false,device:{...MOBILE_DEVICES["physical-iphone-safari"],makeModel:"Synthetic fixture",osVersion:"test",browserVersion:"test"},previewUrl:"https://example.invalid/preview",previewCommit:commit,paidFallback:false};
 const model=(id,family)=>({modelId:id,artifactRevision:"synthetic",artifactManifestSha256:"b".repeat(64),family,lineageSource:"https://example.invalid/lineage",evidenceUrl:"https://example.invalid/evidence",result:"pass",capabilities:[...MOBILE_CRITICAL_CAPABILITIES],checks:Object.fromEntries(MOBILE_CHECKS.map(c=>[c,"pass"]))});
 // These are unit-test inputs only, never persisted or treated as observed evidence.
 const valid={...physical,models:[model("a","family-a"),model("b","family-b")]};
 assert.equal(validatePhysicalMobileEvidence(valid),true);
 assert.throws(()=>validatePhysicalMobileEvidence({...valid,emulated:true}));
 assert.throws(()=>validatePhysicalMobileEvidence({...valid,physicalDevice:false}));
 assert.throws(()=>validatePhysicalMobileEvidence({...valid,previewCommit:"c".repeat(40)}));
 assert.throws(()=>validatePhysicalMobileEvidence({...valid,models:[model("a","same-family"),model("b","same-family")]}),/Two independent/);
 assert.throws(()=>validatePhysicalMobileEvidence({...valid,models:[{...valid.models[0],checks:{...valid.models[0].checks,"offline-fresh-tab":"not-run"}},valid.models[1]]}));
});
