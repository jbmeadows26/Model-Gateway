import {reserveAccountUsage} from "./account-policy.mjs";
import {createHash,randomBytes} from "node:crypto";
import {discoverProvider} from "./model-registry.mjs";
const fail=code=>{throw Object.assign(Error(code),{code});};
const hash=x=>createHash("sha256").update(x).digest("hex");
const id=x=>typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(x);
const evidence=x=>typeof x==="string"&&/^[A-Za-z0-9._:/-]{1,200}$/.test(x);
const SPECS=Object.freeze({
 image:{provider:"openai",url:"https://api.openai.com/v1/images/generations",key:"GATEWAY_NATIVE_OPENAI_API_KEY"},
 audio:{provider:"openai",url:"https://api.openai.com/v1/audio/speech",key:"GATEWAY_NATIVE_OPENAI_API_KEY"},
 video:{provider:"xai",url:"https://api.x.ai/v1/videos/generations",key:"GATEWAY_NATIVE_XAI_API_KEY"}
});
function approvals(session,env,now){
 if(!session||!/^github:[1-9][0-9]{0,19}$/.test(session.subject)||!Number.isSafeInteger(session.expires)||session.expires<=now)fail("identity_required");
 if(env.GATEWAY_NATIVE_MEDIA_ENABLED!=="true")return [];
 const limit=Number(env.GATEWAY_NATIVE_MEDIA_GLOBAL_HOURLY_LIMIT);
 if(!Number.isSafeInteger(limit)||limit<1||limit>20)fail("quota_store_required");
 let rows;try{rows=JSON.parse(env.GATEWAY_NATIVE_MEDIA_APPROVALS||"[]");}catch{fail("approval_config_invalid");}
 if(!Array.isArray(rows)||rows.length>1000)fail("approval_config_invalid");
 return rows.filter(a=>{
  const spec=Object.hasOwn(SPECS,a?.kind)?SPECS[a.kind]:null,key=spec&&env[spec.key];
  return spec&&a.subject===session.subject&&a.provider===spec.provider&&id(a.model)&&typeof key==="string"&&key.length>=16&&key.length<=1024&&!/\s/.test(key)&&a.keySha256===hash(key)&&a.additionalSpendLimit===0&&a.providerEnforcedNonBillable===true&&a.commercialUseApproved===true&&evidence(a.billingEvidenceRef)&&evidence(a.termsEvidenceRef)&&evidence(a.capabilityEvidenceRef)&&Number.isSafeInteger(a.expires)&&a.expires>now&&a.expires-now<=7*86400000&&Number.isSafeInteger(a.maxCallsPerHour)&&a.maxCallsPerHour>=1&&a.maxCallsPerHour<=5;
 }).filter(a=>rows.filter(b=>b?.subject===a.subject&&b.kind===a.kind&&b.provider===a.provider&&b.model===a.model).length===1);
}
export function listMedia({session,env,clock=Date.now}){
 return {enabled:env.GATEWAY_NATIVE_MEDIA_ENABLED==="true",routes:approvals(session,env,clock()).map(({kind,provider,model,expires})=>({kind,provider,model,expires,status:"approved-not-live-tested"}))};
}
async function bounded(res,max=3200000){
 if(!res.ok)fail(res.status===429?"quota_exhausted":res.status===401||res.status===403?"provider_authorization_failed":"provider_unavailable");
 if(!res.body)fail("invalid_response");
 const reader=res.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)fail("response_limit");chunks.push(Buffer.from(value));}return Buffer.concat(chunks);}
 finally{await reader.cancel().catch(()=>{});}
}
async function json(res){try{return JSON.parse((await bounded(res,4200000)).toString("utf8"));}catch(e){if(e.code)throw e;fail("invalid_response");}}
function checkCost(raw){for(const x of [raw?.cost,raw?.usage?.cost,raw?.usage?.total_cost])if(x!=null&&(!["number","string"].includes(typeof x)||String(x).trim()===""||!Number.isFinite(Number(x))||Number(x)!==0))fail("unexpected_reported_cost");}
function artifact(kind,bytes,mime){
 const ok=kind==="image"?bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):kind==="audio"?bytes.length>=3&&(bytes.subarray(0,3).toString()==="ID3"||(bytes[0]===255&&(bytes[1]&224)===224)):false;
 if(!ok||bytes.length>3000000)fail("invalid_response");
 return {mimeType:mime,data:bytes.toString("base64")};
}
async function send(fetcher,url,key,method="GET",body){
 try{return await fetcher(url,{method,headers:{Authorization:"Bearer "+key,Accept:method==="GET"?"application/json":"*/*",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(38000)});}catch{fail("provider_unavailable");}
}
const summary=(a,status)=>({kind:a.kind,provider:a.provider,requestedModel:a.model,status,accountCostVerified:false,providerIdentityReported:false});
async function reserve(store,subject,a,env,now){
 const hour=Math.floor(now/3600000),expires=(hour+1)*3600000;
 const claim=async(prefix,n)=>{for(let i=0;i<n;i++)if(await store.create(prefix+"/"+i,{expires}))return true;return false;};
 if(!await claim("media/global/"+hour,Number(env.GATEWAY_NATIVE_MEDIA_GLOBAL_HOURLY_LIMIT))||!await claim("media/subject/"+hash(subject)+"/"+a.kind+"/"+hour,a.maxCallsPerHour))fail("gateway_quota_exhausted");
}
export async function startMedia({session,env,store,request,fetcher=fetch,clock=Date.now}){
 const now=clock();
 const routes=approvals(session,env,now);
 if(!request||Array.isArray(request)||typeof request!=="object"||Object.keys(request).some(k=>!["kind","provider","model","prompt","consent"].includes(k))||request.consent!==true||typeof request.prompt!=="string"||!request.prompt.trim()||Buffer.byteLength(request.prompt)>3000)fail("invalid_request");
 const a=routes.find(a=>a.kind===request.kind&&a.provider===request.provider&&a.model===request.model);
 if(!a)fail("reviewed_nonbillable_route_required");
 const spec=SPECS[a.kind],key=env[spec.key];
 await reserve(store,session.subject,a,env,now);
 await reserveAccountUsage({session,env,store,kind:"media",clock});
 // Model identity must be explicitly approved. The OpenAI catalog is checked before generation.
 if(a.provider==="openai"){
  const catalog=await discoverProvider("openai",{credentials:{openai:key},fetcher,maxPages:1});
  if(!catalog.models.some(m=>m.id===a.model))fail("model_not_listed");
 }
 if(!approvals(session,env,clock()).some(x=>x.kind===a.kind&&x.model===a.model&&x.provider===a.provider))fail("reviewed_nonbillable_route_required");
 if(a.kind==="image"){
  const raw=await json(await send(fetcher,spec.url,key,"POST",{model:a.model,prompt:request.prompt,n:1,size:"1024x1024",quality:"low",output_format:"png"}));checkCost(raw);
  if(raw.model&&raw.model!==a.model)fail("model_identity_mismatch");
  const b64=raw.data?.[0]?.b64_json;
  if(typeof b64!=="string"||b64.length>4000000||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))fail("invalid_response");
  return {...summary(a,"completed"),providerIdentityReported:raw.model===a.model,artifact:artifact("image",Buffer.from(b64,"base64"),"image/png")};
 }
 if(a.kind==="audio"){
  const res=await send(fetcher,spec.url,key,"POST",{model:a.model,input:request.prompt,voice:"alloy",response_format:"mp3"});
  if(res.ok&&!/^audio\/(mpeg|mp3)(?:;|$)/i.test(res.headers.get("content-type")||""))fail("invalid_response");
  return {...summary(a,"completed"),artifact:artifact("audio",await bounded(res,3000000),"audio/mpeg")};
 }
 const raw=await json(await send(fetcher,spec.url,key,"POST",{model:a.model,prompt:request.prompt,duration:5,aspect_ratio:"16:9",resolution:"480p"}));checkCost(raw);
 if(!id(raw.request_id))fail("invalid_response");
 const jobId=randomBytes(24).toString("hex"),expires=Math.min(session.expires,a.expires,clock()+1800000);
 await store.write("media/job/"+jobId,{subject:session.subject,kind:a.kind,provider:a.provider,model:a.model,requestId:raw.request_id,keySha256:hash(key),expires});
 return {...summary(a,"submitted"),jobId,expires};
}
export async function mediaStatus({session,env,store,jobId,fetcher=fetch,clock=Date.now}){
 const now=clock(),routes=approvals(session,env,now);
 if(typeof jobId!=="string"||!/^[a-f0-9]{48}$/.test(jobId))fail("invalid_request");
 const job=await store.read("media/job/"+jobId);
 if(!job||job.subject!==session.subject||job.expires<=now||job.kind!=="video"||!id(job.requestId))fail("job_not_found");
 const a=routes.find(a=>a.kind===job.kind&&a.provider===job.provider&&a.model===job.model&&a.keySha256===job.keySha256);
 if(!a)fail("reviewed_nonbillable_route_required");
 if(job.result)return job.result;
 // No automatic polling: one explicitly requested status check per 10-second slot per job.
 const slot=Math.floor(now/10000);
 if(!await store.create("media/poll/"+jobId+"/"+slot,{expires:Math.min(job.expires,(slot+1)*10000)}))fail("gateway_quota_exhausted");
 const raw=await json(await send(fetcher,"https://api.x.ai/v1/videos/"+encodeURIComponent(job.requestId),env[SPECS.video.key]));checkCost(raw);
 let result;
 if(raw.status==="done"){
  let url;try{url=new URL(raw.video?.url);}catch{fail("invalid_response");}
  if(url.protocol!=="https:"||url.hostname!=="vidgen.x.ai"||url.username||url.password||url.port)fail("invalid_response");
  result={...summary(a,"completed"),artifact:{mimeType:"video/mp4",url:url.href},expires:job.expires,limitations:"Provider-hosted temporary URL; download before it expires."};
 }else if(["failed","expired"].includes(raw.status)){result=summary(a,raw.status);}
 else if(["pending","queued","processing","in_progress","running"].includes(raw.status))return {...summary(a,"processing"),jobId,expires:job.expires};
 else fail("invalid_response");
 await store.write("media/job/"+jobId,{...job,result});
 return result;
}
