import test from "node:test";
import assert from "node:assert/strict";
import {probeSecurity} from "../scripts/verify-deployed-security.mjs";
const origin="https://elephant-gateway-testing.vercel.app",expectedSha="a".repeat(40);
const health={release:expectedSha,billingEnabled:false,commercialLaunchApproved:false,nativeTextEnabled:false,nativeMediaEnabled:false,legacyPilotEnabled:false,inferencePilotEnabled:false,hostedWorkflowEnabled:false,projectCollaborationEnabled:false,geminiDevelopmentConfigured:false};
function fixture(patch={},status=401,headers={"cache-control":"no-store"}){
 const paths=[];
 const fetcher=async(url,options)=>{assert.equal(options.method,"GET");assert.equal(options.redirect,"error");assert.equal(options.headers.Authorization,undefined);paths.push(new URL(url).pathname);return url.endsWith("/health")?Response.json({...health,...patch}):Response.json({error:"sign_in_required"},{status,headers});};
 return {paths,run:()=>probeSecurity({origin,expectedSha,fetcher})};
}
test("exact release and anonymous session denial, no provider dispatch",async()=>{const f=fixture();const r=await f.run();assert.equal(r.anonymousBoundaryPassed,true);assert.equal(r.productionApproved,false);assert.deepEqual(f.paths,["/api/gateway/health","/api/gateway/session"]);});
test("stale release cannot pass",async()=>{const f=fixture({release:"b".repeat(40)});await assert.rejects(f.run(),/SHA mismatch/);assert.deepEqual(f.paths,["/api/gateway/health"]);});
test("unknown or enabled billing and dispatch cannot pass",async()=>{for(const k of ["billingEnabled","commercialLaunchApproved","nativeTextEnabled","nativeMediaEnabled","legacyPilotEnabled","inferencePilotEnabled","hostedWorkflowEnabled","projectCollaborationEnabled","geminiDevelopmentConfigured"])for(const value of [true,undefined])await assert.rejects(fixture({[k]:value}).run());});
test("session access or cacheable responses fail",async()=>{await assert.rejects(fixture({},200).run(),/not denied/);await assert.rejects(fixture({},401,{}).run(),/must not be cached/);});
test("unapproved target or invalid sha fail before request",async()=>{await assert.rejects(probeSecurity({origin:"https://example.invalid",expectedSha,fetcher:()=>assert.fail("network")}));await assert.rejects(probeSecurity({origin,expectedSha:"main",fetcher:()=>assert.fail("network")}));});

test("actual handler default configuration satisfies exact-release anonymous probe; all privileged switches fail closed",async()=>{
 const {makeHandler}=await import("../backend/gateway.mjs");
 const {randomBytes}=await import("node:crypto");
 const env={GATEWAY_ORIGIN:origin,GITHUB_CLIENT_ID:"fixture",GITHUB_CLIENT_SECRET:"fixture",GATEWAY_VAULT_KEY:randomBytes(32).toString("base64"),VERCEL_GIT_COMMIT_SHA:expectedSha};
 const store={read:async()=>null};
 const run=async patch=>{
  const handler=makeHandler({env:{...env,...patch},store,fetcher:()=>assert.fail("provider network forbidden")});
  return probeSecurity({origin,expectedSha,fetcher:(url,options)=>handler(new Request(url,options))});
 };
 assert.equal((await run({})).anonymousBoundaryPassed,true);
 for(const patch of [{GATEWAY_NATIVE_TEXT_ENABLED:"true"},{GATEWAY_NATIVE_MEDIA_ENABLED:"true"},{GATEWAY_DIRECT_PILOT:"true"},{GATEWAY_HOSTED_WORKFLOW_ENABLED:"true"},{GATEWAY_PROJECT_COLLABORATION_ENABLED:"true"},{GATEWAY_GEMINI_DEVELOPMENT_GRANT:"{}"}])await assert.rejects(run(patch),/Unreviewed hosted feature enabled/);
});
