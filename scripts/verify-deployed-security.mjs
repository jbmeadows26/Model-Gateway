import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {writeFile} from "node:fs/promises";
const allowed=new Set(["https://elephantgateway.com","https://elephant-gateway-testing.vercel.app"]);
export async function probeSecurity({origin,expectedSha,fetcher=fetch}){
 assert(allowed.has(origin),"Only approved Gateway aliases may be probed");
 assert.match(expectedSha,/^[a-f0-9]{40}$/,"Exact expected release SHA required");
 const checks=[];
 async function get(path){return fetcher(origin+path,{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000),headers:{Accept:"application/json"}});}
 const health=await get("/api/gateway/health");
 assert.equal(health.status,200,"Health endpoint unavailable");
 const info=await health.json();
 assert.equal(info.release,expectedSha,"Deployed release SHA mismatch");
 assert.equal(info.billingEnabled,false,"Billing must remain disabled");
 assert.equal(info.commercialLaunchApproved,false,"Unreviewed commercial launch");
 // No real hosted inference, even for a synthetic task. The release under
 // review must have all hosted dispatch features disabled pending independent
 // provider-side nonbillable evidence.
 for(const field of ["nativeTextEnabled","nativeMediaEnabled","legacyPilotEnabled","inferencePilotEnabled","hostedWorkflowEnabled","projectCollaborationEnabled","geminiDevelopmentConfigured"])assert.equal(info[field],false,"Unreviewed hosted feature enabled: "+field);
 checks.push("exact-release","billing-disabled","hosted-dispatch-disabled");
 const session=await get("/api/gateway/session");
 assert.equal(session.status,401,"Anonymous session access not denied");
 const body=await session.json();
 assert.notEqual(body.signedIn,true,"Anonymous request returned authenticated state");
 assert.match(session.headers.get("cache-control")||"",/\bno-store\b/i,"Session response must not be cached");
 checks.push("anonymous-session-denied","session-no-store");
 return {schema:1,origin,expectedSha,checks,anonymousBoundaryPassed:true,authenticatedIsolationVerified:false,providerBillingVerified:false,independentAuditPassed:false,productionApproved:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const report=await probeSecurity({origin:process.argv[2],expectedSha:process.argv[3]});
 await writeFile("deployed-security-evidence.json",JSON.stringify(report,null,2)+"\n");
 console.log("PASS: exact deployed anonymous boundary and disabled hosted features; authenticated and independent acceptance remain open");
}
