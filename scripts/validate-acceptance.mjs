import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
export const providers=["openrouter","gemini","copilot","chatgpt","claude","deepseek","grok","groq","aihubmix"];
const authorizationModes=Object.freeze({"openrouter":"retired","gemini":"official-oauth-pending","copilot":"official-oauth-pending","chatgpt":"desktop-only-pending-hosted","claude":"delegated-unverified","deepseek":"api-key-only","grok":"api-key-only","groq":"api-key-only","aihubmix":"delegated-unverified"});
const required=["official-permissions","nonbillable-eligibility","security-review","mobile-account","desktop-account","inference","revocation","production-release"];
export function validate(reg){
 assert.equal(reg.schema,1);
 assert.equal(reg.policy.paidFallback,false);
 assert.equal(reg.policy.consumerRedirectIsIntegration,false);
 assert.equal(reg.policy.verifiedRequiresRealAccount,true);
 assert.deepEqual(reg.providers.map(p=>p.id).sort(),[...providers].sort());
 for(const p of reg.providers){
  assert.ok(["blocked","partial","implemented-unverified","verified"].includes(p.status),p.id);
  assert.ok(/^https:\/\//.test(p.source),p.id);
  assert.ok(Array.isArray(p.evidence),p.id);
  assert.equal(p.authorizationMode,authorizationModes[p.id],p.id+" authorization mode");
  assert.equal(p.liveInferenceVerified,p.status==="verified",p.id+" live inference");
  assert.equal(p.additionalSpendVerified,p.status==="verified",p.id+" billing evidence");
  if(p.id==="openrouter"){assert.equal(p.status,"blocked","Restricted competitor must remain blocked");assert.equal(p.evidence.length,0,"No operational authorization for restricted competitor");}
  if(p.status!=="verified"){assert.ok(p.blocker?.trim(),p.id);continue;}
  assert.ok(!p.blocker,p.id);
  const types=new Set();
  for(const e of p.evidence){
   assert.ok(required.includes(e.type)&&!types.has(e.type),p.id);
   types.add(e.type);
   assert.equal(e.result,"pass",p.id);
   assert.equal(e.fixture,false,p.id);
   assert.match(e.commit,/^[a-f0-9]{40}$/,p.id);
   assert.ok(/^https:\/\//.test(e.url)&&e.verifier?.trim()&&Number.isFinite(Date.parse(e.at)),p.id);
  }
  assert.deepEqual([...types].sort(),[...required].sort(),p.id);
  assert.equal(new Set(p.evidence.map(e=>e.commit)).size,1,p.id);
 }
 const gates=["productionBrowser","assetIntegrity","observation","rollbackRehearsal","realMobileAccount","securityReview","realUserObservability","liveRollback","designComparison"];
 assert.deepEqual(Object.keys(reg.releaseGates).sort(),gates.sort());
 // These entries track implementation, not historical evidence. A separate reviewed
 // evidence schema is required before the registry can assert end-to-end completion.
 assert.ok(["not-implemented","partial"].includes(reg.gatewayIdentity.status));
 for(const state of Object.values(reg.releaseGates))assert.ok(["automated-on-merge","pending","unavailable"].includes(state));
 return {verified:reg.providers.filter(p=>p.status==="verified").length,total:providers.length,fullyVerified:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const result=validate(JSON.parse(await readFile("governance/auth-acceptance.json","utf8")));
 console.log(JSON.stringify(result));
}
