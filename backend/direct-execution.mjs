// Server-side direct text execution. Not a public proxy; caller must resolve
// authenticated subject and trusted operator policy independently of request data.
import {createHash,timingSafeEqual,randomUUID} from "node:crypto";
import {discoverProvider,alibabaWorkspaceOrigin} from "./model-registry.mjs";
import {reviewedIdentity} from "./model-independence.mjs";

export const DIRECT_TEXT=Object.freeze({
 openai:{url:"https://api.openai.com/v1/responses",format:"responses"},
 anthropic:{url:"https://api.anthropic.com/v1/messages",format:"messages"},
 gemini:{url:"https://generativelanguage.googleapis.com/v1beta/models/",format:"gemini"},
 deepseek:{url:"https://api.deepseek.com/chat/completions",format:"chat"},
 groq:{url:"https://api.groq.com/openai/v1/chat/completions",format:"chat"},
 mistral:{url:"https://api.mistral.ai/v1/chat/completions",format:"chat"},
 xai:{url:"https://api.x.ai/v1/chat/completions",format:"chat"},
 cerebras:{url:"https://api.cerebras.ai/v1/chat/completions",format:"chat"},
 together:{url:"https://api.together.xyz/v1/chat/completions",format:"chat"},
 fireworks:{url:"https://api.fireworks.ai/inference/v1/chat/completions",format:"chat"},
 alibaba:{format:"chat"}
});
const digest=x=>createHash("sha256").update(x).digest("hex");
const fail=code=>{throw Object.assign(Error(code),{code});};
const exactId=x=>typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,255}$/.test(x)&&!x.split("/").some(s=>s==="."||s==="..");
const matchHash=(a,b)=>typeof a==="string"&&/^[a-f0-9]{64}$/.test(a)&&timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
const cleanEvidence=x=>typeof x==="string"&&/^[A-Za-z0-9._:/-]{1,200}$/.test(x);
export const ALIBABA_FIXTURE="Return only the integer result of 17 multiplied by 19.";
function authorize({provider,model,prompt,subject,credential,approval,enabled,consent,maxOutputTokens,now,workspace}){
 if(provider==="alibaba"&&(!alibabaWorkspaceOrigin(workspace)||approval?.workspace!==workspace||approval?.region!=="ap-southeast-1"||approval?.freeQuotaOnlyReviewed!==true||approval?.dataScope!=="public-fixture-only"||!cleanEvidence(approval?.quotaOnlyEvidenceRef)||!cleanEvidence(approval?.dataRegionEvidenceRef)||!/^github:[1-9][0-9]{0,19}$/.test(subject||"")||prompt!==ALIBABA_FIXTURE||maxOutputTokens>512||approval?.maxCallsPerHour!==1))fail("reviewed_nonbillable_route_required");
 if(enabled!==true)fail("direct_execution_disabled");
 if(!Object.hasOwn(DIRECT_TEXT,provider)||!exactId(model))fail("unsupported_route");
 if(typeof subject!=="string"||!/^(?:github:[1-9][0-9]{0,19}|automation:[A-Za-z0-9_-]{1,64})$/.test(subject))fail("identity_required");
 if(consent!==true||typeof prompt!=="string"||!prompt.trim()||Buffer.byteLength(prompt)>12000||!Number.isInteger(maxOutputTokens)||maxOutputTokens<16||maxOutputTokens>4096)fail("invalid_request");
 if(typeof credential!=="string"||credential.length<16||credential.length>1024||/\s/.test(credential))fail("credential_required");
 // Free access requires operator evidence of provider-enforced non-billable access,
 // reviewed commercial/use-case permission and a separate exact-model approval.
 // Flags record operator review, not independently verified provider guarantees.
 if(!approval||approval.subject!==subject||approval.provider!==provider||approval.model!==model||
    approval.modality!=="text"||approval.additionalSpendLimit!==0||approval.providerEnforcedNonBillable!==true||
    approval.commercialUseApproved!==true||!cleanEvidence(approval.billingEvidenceRef)||!cleanEvidence(approval.termsEvidenceRef)||
    !Number.isSafeInteger(approval.expires)||approval.expires<=now||approval.expires-now>7*86400000||
    !matchHash(approval.keySha256,digest(credential))||!Number.isInteger(approval.maxOutputTokens)||
    approval.maxOutputTokens<maxOutputTokens||!Number.isInteger(approval.maxCallsPerHour)||
    approval.maxCallsPerHour<1||approval.maxCallsPerHour>20)fail("reviewed_nonbillable_route_required");
}
const knownRoles=["answer","research","develop","review","test","consolidate","documents","data"];
function reviewedCapabilities(approval,now){
 const c=approval.capabilities;
 if(!c||!cleanEvidence(c.evidenceRef)||!Array.isArray(c.roles))return {roles:[],basis:"unknown"};
 const roles=[...new Set(c.roles.filter(r=>knownRoles.includes(r)))],scores={},sampleCounts={};
 // Legacy free-form scores are not measured evidence. A reviewed, exact-route,
 // time-bounded complete probe record is required; this is operator attestation,
 // not cryptographic proof of live inference or general model competence.
 const b=c.benchmark;
 if(b?.schema==="gateway.reviewed-benchmark.v1"&&b.suite==="gateway-exact-v1"&&b.provider===approval.provider&&b.model===approval.model&&b.source==="independently-reviewed-live"&&cleanEvidence(b.reviewRef)&&/^[a-f0-9]{64}$/.test(b.reportSha256||"")&&Number.isSafeInteger(b.reviewedAt)&&Number.isSafeInteger(b.expires)&&b.reviewedAt<=now&&b.expires>now&&b.expires-b.reviewedAt<=30*86400000){
  for(const role of roles){const row=b.roles?.[role];if(["answer","develop","review","data","documents"].includes(role)&&row?.total===5&&row.answered===5&&Number.isInteger(row.correct)&&row.correct>=0&&row.correct<=5){scores[role]=row.correct/row.total;sampleCounts[role]=row.total;}}
 }
 return {roles,basis:"operator-reviewed",scores,sampleCount:Object.keys(scores).length?Math.min(...Object.values(sampleCounts)):0,benchmarkBasis:Object.keys(scores).length?"reviewed-exact-probes":"not-admitted",qualityVerified:false};
}
// Read-only policy check used by the authenticated route inventory.
// This establishes configuration eligibility, not live availability.
export function describeApprovedRoute({provider,model,subject,credential,approval,now,workspace}){
 try{
  if(provider==="alibaba")return null; // fixture-only route is never advertised as a general-purpose model
  authorize({provider,model,subject,credential,approval,now,enabled:true,consent:true,prompt:"Configuration check",maxOutputTokens:16,workspace});
  if(provider==="gemini"&&!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(model))return null;
  return {provider,model,maxOutputTokens:Math.min(4096,approval.maxOutputTokens),attachmentMimeTypes:provider==="gemini"&&cleanEvidence(approval.multimodalEvidenceRef)&&Array.isArray(approval.attachmentMimeTypes)?["image/png","image/jpeg","image/webp","application/pdf"].filter(x=>approval.attachmentMimeTypes.includes(x)):[],capabilities:reviewedCapabilities(approval,now),independence:reviewedIdentity(approval,now),expires:approval.expires,status:"approved-not-live-tested",accountCostVerified:false};
 }catch{return null;}
}
function checkedAttachment(provider,approval,attachment){
 if(attachment===undefined)return null;
 if(provider!=="gemini"||!attachment||typeof attachment!=="object"||Array.isArray(attachment)||Object.keys(attachment).some(k=>!["mimeType","data"].includes(k)))fail("unsupported_attachment");
 const {mimeType,data}=attachment;
 const allowed=["image/png","image/jpeg","image/webp","application/pdf"];
 if(!allowed.includes(mimeType)||!Array.isArray(approval?.attachmentMimeTypes)||!approval.attachmentMimeTypes.includes(mimeType)||!cleanEvidence(approval.multimodalEvidenceRef))fail("multimodal_approval_required");
 if(typeof data!=="string"||data.length>1398104||data.length%4!==0||! /^[A-Za-z0-9+/]*={0,2}$/.test(data))fail("invalid_attachment");
 const bytes=Buffer.from(data,"base64");
 if(!bytes.length||bytes.length>1048576||bytes.toString("base64")!==data)fail("invalid_attachment");
 const signature=mimeType==="image/png"?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):mimeType==="image/jpeg"?bytes.subarray(0,3).equals(Buffer.from([255,216,255])):mimeType==="image/webp"?bytes.subarray(0,4).toString()==="RIFF"&&bytes.subarray(8,12).toString()==="WEBP":bytes.subarray(0,5).toString()==="%PDF-";
 if(!signature)fail("invalid_attachment");
 return {mimeType,data};
}
function requestFor(provider,model,prompt,key,tokens,attachment,workspace){
 const spec=DIRECT_TEXT[provider],headers={"Content-Type":"application/json",Accept:"application/json"};
 let url=provider==="alibaba"?alibabaWorkspaceOrigin(workspace)+"/compatible-mode/v1/chat/completions":spec.url,body;
 if(provider==="anthropic"){
  headers["x-api-key"]=key;headers["anthropic-version"]="2023-06-01";
  body={model,max_tokens:tokens,messages:[{role:"user",content:prompt}]};
 }else if(provider==="gemini"){
  if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(model))fail("unsupported_route");
  headers["x-goog-api-key"]=key;url+=encodeURIComponent(model)+":generateContent";
  body={contents:[{role:"user",parts:[{text:prompt},...(attachment?[{inlineData:attachment}]:[])]}],generationConfig:{maxOutputTokens:tokens}};
 }else{
  headers.Authorization="Bearer "+key;
  if(spec.format==="responses")body={model,input:prompt,max_output_tokens:tokens,store:false,tools:[]};
  else body={model,messages:[{role:"user",content:prompt}],stream:false,[provider==="groq"?"max_completion_tokens":"max_tokens"]:tokens};
 }
 return {url,options:{method:"POST",headers,body:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(25000)}};
}
async function boundedJSON(res){
 if(!res.ok)fail(res.status===429?"quota_exhausted":res.status===401||res.status===403?"provider_authorization_failed":"provider_unavailable");
 if(!res.body)fail("invalid_response");
 const reader=res.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2_000_000)fail("response_limit");chunks.push(Buffer.from(value));}return JSON.parse(Buffer.concat(chunks).toString("utf8"));}
 catch(e){if(e.code)throw e;fail("invalid_response");}finally{await reader.cancel().catch(()=>{});}
}
const tokenCount=x=>Number.isSafeInteger(x)&&x>=0?x:null;
function normalize(provider,model,raw){
 const format=DIRECT_TEXT[provider].format;
 let answer,returned=raw?.model,finishReason,usage=raw?.usage;
 if(format==="responses"){
  answer=Array.isArray(raw?.output)?raw.output.filter(x=>x.type==="message"&&x.role==="assistant").flatMap(x=>Array.isArray(x.content)?x.content:[]).filter(x=>x.type==="output_text"&&typeof x.text==="string").map(x=>x.text).join("\n"):null;
  finishReason=raw?.status;
 }else if(format==="messages"){
  answer=Array.isArray(raw?.content)?raw.content.filter(x=>x.type==="text"&&typeof x.text==="string").map(x=>x.text).join("\n"):null;
  finishReason=raw?.stop_reason;
 }else if(format==="gemini"){
  returned=raw?.modelVersion;answer=raw?.candidates?.[0]?.content?.parts?.filter(x=>!x.thought&&typeof x.text==="string").map(x=>x.text).join("\n");finishReason=raw?.candidates?.[0]?.finishReason;usage=raw?.usageMetadata;
 }else{
  answer=raw?.choices?.[0]?.message?.content;finishReason=raw?.choices?.[0]?.finish_reason;
 }
 if(returned!==model)fail("model_identity_mismatch");
 // Missing cost is unknown, never a claim of zero. Positive or malformed reported
 // cost blocks the result but cannot undo an upstream charge already incurred.
 for(const c of [raw?.cost,usage?.cost,usage?.total_cost,usage?.estimated_cost]){
  if(c!=null&&(!["number","string"].includes(typeof c)||String(c).trim()===""||!Number.isFinite(Number(c))||Number(c)!==0))fail("unexpected_reported_cost");
 }
 if(typeof answer!=="string"||!answer.trim())fail("no_text_output");
 const complete=["completed","end_turn","stop_sequence","STOP","stop"].includes(finishReason);
 return {provider,model,answer,status:complete?"answered":"incomplete",finishReason:typeof finishReason==="string"?finishReason:null,
 usage:{input:tokenCount(usage?.input_tokens??usage?.prompt_tokens??usage?.promptTokenCount),output:tokenCount(usage?.output_tokens??usage?.completion_tokens??usage?.candidatesTokenCount)},
 accountCostVerified:false,providerIdentityReported:true,independentVerification:false};
}
// reserve() MUST atomically consume an hourly allowance in trusted storage.
// No automatic retries, provider substitutions, tool calls or paid fallback.
export async function executeDirectText({provider,model,prompt,subject,credential,approval,enabled=false,consent=false,maxOutputTokens=512,attachment,reserve,fetcher=fetch,clock=Date.now,workspace,sourceCommit=null}){
 const now=clock();
 authorize({provider,model,prompt,subject,credential,approval,enabled,consent,maxOutputTokens,now,workspace});
 if(typeof reserve!=="function")fail("quota_store_required");
 const media=checkedAttachment(provider,approval,attachment);
 const request=requestFor(provider,model,prompt,credential,maxOutputTokens,media,workspace);
 if(!await reserve({subject,provider,model,hour:Math.floor(now/3600000),limit:approval.maxCallsPerHour}))fail("gateway_quota_exhausted");
 const source=await discoverProvider(provider,{credentials:{[provider]:credential},workspaces:provider==="alibaba"?{alibaba:workspace}:{},fetcher,maxPages:3});
 if(source.status!=="listed-not-inference-tested"&&!source.status.startsWith("partial-"))fail("catalog_unavailable");
 if(!source.models.some(m=>m.id===model&&(provider!=="gemini"||m.reportedMethods.includes("generateContent"))&&(provider!=="alibaba"||m.inputModalities.includes("text")&&m.outputModalities.includes("text"))))fail("model_not_listed");
 // Re-check expiry after catalog lookup and never fall back on a different model.
 authorize({provider,model,prompt,subject,credential,approval,enabled,consent,maxOutputTokens,now:clock(),workspace});
 // The receipt is generated only after an actual provider transport returns a valid,
 // exact-model result. In a test the transport may be injected; a receipt alone
 // is not independent live-provider or zero-billing proof.
 const executionId=randomUUID(),startedAt=clock();
 let res;try{res=await fetcher(request.url,request.options);}catch{fail("provider_unavailable");}
 const raw=await boundedJSON(res),result=normalize(provider,model,raw),finishedAt=clock();
 const providerId=raw?.id??raw?.responseId;
 const receipt={schema:"gateway.execution-receipt.v1",executionId,provider,requestedModel:model,reportedModel:result.model,
  startedAt:new Date(startedAt).toISOString(),finishedAt:new Date(finishedAt).toISOString(),durationMs:Math.max(0,finishedAt-startedAt),
  providerResponseId:typeof providerId==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(providerId)?providerId:null,
  promptSha256:digest(prompt),outputSha256:digest(result.answer),
  attachmentSha256:media?digest(Buffer.from(media.data,"base64")):null,
  maxOutputTokens,usage:result.usage,finishReason:result.finishReason,status:result.status,
  sourceCommit:typeof sourceCommit==="string"&&/^[a-f0-9]{40}$/.test(sourceCommit)?sourceCommit:null,
  policyVersion:"direct-text-zero-additional-spend.v1",modelRevision:null,
  settings:{maxOutputTokens,temperature:null,topP:null,seed:null,stream:false,providerDefaults:true},
  reportedCostStatus:[raw?.cost,raw?.usage?.cost,raw?.usage?.total_cost,raw?.usage?.estimated_cost,raw?.usageMetadata?.cost,raw?.usageMetadata?.total_cost,raw?.usageMetadata?.estimated_cost].some(c=>c!=null)?"reported-zero":"unknown",
  replayPolicy:"stored-output-only; new dispatch is a new execution",
  evidenceBasis:"provider-response-through-configured-transport",paidFallback:false,billingVerified:false,qualityVerified:false};
 // No request headers, credentials, raw prompts or provider reasoning are logged.
 // The answer is already returned through the existing authenticated boundary.
 return {...result,receipt};
}
