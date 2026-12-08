import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {DIRECT_TEXT} from "../backend/direct-execution.mjs";
import {pathToFileURL} from "node:url";
export const MOBILE_DEVICES=Object.freeze({"physical-iphone-safari":{platform:"iOS",browser:"Safari",formFactor:"phone"},"physical-ipad-safari":{platform:"iPadOS",browser:"Safari",formFactor:"tablet"},"physical-android-phone-chrome":{platform:"Android",browser:"Chrome",formFactor:"phone"},"physical-android-tablet-chrome":{platform:"Android",browser:"Chrome",formFactor:"tablet"}});
export const MOBILE_CRITICAL_CAPABILITIES=Object.freeze(["advanced-reasoning","code-generation","independent-code-review","fact-checking-synthesis"]);
export const MOBILE_CHECKS=Object.freeze(["consent-before-download","verified-installation","actual-inference","offline-fresh-tab","portrait-landscape","cancel-recover-remove","resource-admission","sequential-execution","no-manual-install","no-paid-fallback"]);
const nonempty=value=>typeof value==="string"&&value.trim().length>0;
export function validatePhysicalMobileEvidence(e){
 const expected=MOBILE_DEVICES[e.type];assert.ok(expected,"Unknown physical-device evidence type");
 assert.equal(e.physicalDevice,true);assert.equal(e.emulated,false);assert.equal(e.softwareGpuOnly,false);assert.equal(e.fixture,false);
 for(const [k,v] of Object.entries(expected))assert.equal(e.device?.[k],v,"Wrong physical device platform/browser/form factor: "+k);
 for(const k of ["makeModel","osVersion","browserVersion"])assert.ok(nonempty(e.device?.[k]),"Missing device detail: "+k);
 assert.ok(/^https:\/\//.test(e.previewUrl||"")&&e.previewUrl!=="https://elephantgateway.com"&&new URL(e.previewUrl).hostname!=="elephantgateway.com","Isolated preview required");
 assert.equal(e.previewCommit,e.commit);assert.equal(e.paidFallback,false);
 assert.ok(Array.isArray(e.models)&&e.models.length>0,"Per-model physical evidence required");
 const ids=new Set();
 for(const m of e.models){
  assert.ok(nonempty(m.modelId)&&nonempty(m.artifactRevision)&&nonempty(m.family),"Exact model identity and reviewed lineage required");
  assert.ok(/^[a-f0-9]{64}$/.test(m.artifactManifestSha256||""),"Immutable model artifact manifest digest required");
  assert.ok(!ids.has(m.modelId),"Duplicate model evidence");ids.add(m.modelId);
  assert.ok(nonempty(m.lineageSource)&&/^https:\/\//.test(m.lineageSource),"Lineage evidence required");
  assert.ok(/^https:\/\//.test(m.evidenceUrl||"")&&m.result==="pass","Observed per-model evidence required");
  assert.ok(Array.isArray(m.capabilities)&&m.capabilities.length&&new Set(m.capabilities).size===m.capabilities.length,"Explicit tested capability list required");
  for(const check of MOBILE_CHECKS)assert.equal(m.checks?.[check],"pass",m.modelId+": "+check);
 }
 for(const capability of MOBILE_CRITICAL_CAPABILITIES){
  const eligible=e.models.filter(m=>m.capabilities.includes(capability));
  assert.ok(new Set(eligible.map(m=>m.family)).size>=2,"Two independent model families required for "+capability);
 }
 return true;
}
const others=["media-image-openai","media-audio-openai","media-video-xai","media-attachment-gemini","github-identity","browser-local","automation","reviewed-delivery","account-meter","production-security","device-compatibility","commercial-hosting","billing","privacy-terms","team-authorization","real-user-observability","hosted-workflow","scheduled-execution","hosted-scheduled-execution","collaborative-projects"];
const required=id=>id.startsWith("native-text-")?["commercial-permission","nonbillable-enforcement","live-inference","revocation"]:id.startsWith("media-")?["commercial-permission","nonbillable-enforcement","live-inference","artifact-validation","revocation"]:id==="github-identity"?["live-login","mobile-device","revocation"]:id==="commercial-hosting"?["commercial-permission","hosting-plan"]:id==="billing"?["commercial-hosting","payment-provider","user-approval","webhook-security","refunds-tax"]:id==="device-compatibility"?["independent-verification","production-release",...Object.keys(MOBILE_DEVICES)]:["independent-verification","production-release"];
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
   for(const e of g.evidence){assert.equal(e.fixture,false,g.id);assert.equal(e.result,"pass",g.id);assert.equal(e.commit,commit,g.id);assert.ok(/^https:\/\//.test(e.url)&&e.verifier?.trim()&&Number.isFinite(Date.parse(e.at)),g.id);if(g.id==="device-compatibility"&&Object.hasOwn(MOBILE_DEVICES,e.type))validatePhysicalMobileEvidence(e);}
   counts.verified++;
  }else if(g.status==="blocked")counts.blocked++;else counts.implementedUnverified++;
 }
 return {...counts,total:expected.length,commercialLaunchReady:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(validateLaunch(JSON.parse(await readFile("governance/launch-acceptance.json","utf8")),{commit:process.env.GITHUB_SHA||null}),null,2));
