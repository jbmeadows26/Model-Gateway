import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {DIRECT_TEXT} from "../backend/direct-execution.mjs";
import {pathToFileURL} from "node:url";
const others=["media-image-openai","media-audio-openai","media-video-xai","media-attachment-gemini","github-identity","browser-local","automation","reviewed-delivery","account-meter","production-security","device-compatibility","commercial-hosting","billing","privacy-terms","team-authorization","real-user-observability","hosted-workflow","scheduled-execution","hosted-scheduled-execution","collaborative-projects"];
const required=id=>id.startsWith("native-text-")?["commercial-permission","nonbillable-enforcement","live-inference","revocation"]:id.startsWith("media-")?["commercial-permission","nonbillable-enforcement","live-inference","artifact-validation","revocation"]:id==="github-identity"?["live-login","mobile-device","revocation"]:id==="commercial-hosting"?["commercial-permission","hosting-plan"]:id==="billing"?["commercial-hosting","payment-provider","user-approval","webhook-security","refunds-tax"]:["independent-verification","production-release"];
export function validateLaunch(reg,{commit=null}={}){
 assert.equal(reg.schema,"gateway.launch-acceptance.v1");
 assert.deepEqual(reg.policy,{paidFallback:false,paymentCollection:false,fixtureIsLiveEvidence:false,freeFirst:true});
 const expected=[...Object.keys(DIRECT_TEXT).map(x=>"native-text-"+x),...others].sort();
 assert.deepEqual(reg.gates.map(g=>g.id).sort(),expected);
 const counts={verified:0,blocked:0,implementedUnverified:0};
 for(const g of reg.gates){
  assert.ok(["implemented-unverified","blocked","verified"].includes(g.status),g.id);
  assert.deepEqual([...g.required].sort(),required(g.id).sort(),g.id);
  assert.ok(Array.isArray(g.evidence),g.id);
  if(g.status==="verified"){
   assert.ok(commit&&/^[a-f0-9]{40}$/.test(commit),"Exact target commit required");
   assert.deepEqual(g.evidence.map(e=>e.type).sort(),required(g.id).sort(),g.id);
   for(const e of g.evidence){assert.equal(e.fixture,false,g.id);assert.equal(e.result,"pass",g.id);assert.equal(e.commit,commit,g.id);assert.ok(/^https:\/\//.test(e.url)&&e.verifier?.trim()&&Number.isFinite(Date.parse(e.at)),g.id);}
   counts.verified++;
  }else if(g.status==="blocked")counts.blocked++;else counts.implementedUnverified++;
 }
 return {...counts,total:expected.length,commercialLaunchReady:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(validateLaunch(JSON.parse(await readFile("governance/launch-acceptance.json","utf8")),{commit:process.env.GITHUB_SHA||null}),null,2));
