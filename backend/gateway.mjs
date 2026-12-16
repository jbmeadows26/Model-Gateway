import {allowedGatewayOrigin} from "./gateway-origin.mjs";
import {geminiDevelopment} from "./gemini-development.mjs";
import {hostedWorkflow} from "./hosted-workflow.mjs";
import {collaborativeProject} from "./collaborative-project.mjs";
import {accountSummary,configurationStatus} from "./account-policy.mjs";
import {listMedia,startMedia,mediaStatus} from "./media-service.mjs";
import {listApprovedText,runApprovedText} from "./direct-service.mjs";
import {discoverRegistry} from "./model-registry.mjs";
import {randomBytes,createHash,createCipheriv,createDecipheriv,timingSafeEqual} from "node:crypto";
const token=()=>randomBytes(32).toString("base64url");
const hash=s=>createHash("sha256").update(s).digest("hex");
const equal=(a,b)=>typeof a==="string"&&typeof b==="string"&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const validToken=s=>typeof s==="string"&&/^[A-Za-z0-9_-]{43}$/.test(s);
const HOUR=3600000;
const providers=Object.freeze({groq:{models:["openai/gpt-oss-20b","openai/gpt-oss-120b","qwen/qwen3.8-27b"],catalog:"https://api.groq.com/openai/v1/models"},gemini:{models:["gemini-3.5-flash-lite"],catalog:"https://generativelanguage.googleapis.com/v1beta/models?pageSize=100"}});
const fail=(status,code)=>{throw Object.assign(new Error(code),{status,code});};
const headers={"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'"};
function json(body,status=200,extra={}){return Response.json(body,{status,headers:{...headers,...extra}});}
function redirect(url,cookies=[]){const h=new Headers({...headers,Location:url});for(const c of cookies)h.append("Set-Cookie",c);return new Response(null,{status:303,headers:h});}
const cookie=(name,value,age)=>name+"="+value+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+age;
const getCookie=(req,name)=>{const match=(req.headers.get("cookie")||"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(name+"="));return match.length===1?match[0].slice(name.length+1):"";};
async function body(req,maxBytes=16000){if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")||""))fail(415,"json_required");const reader=req.body?.getReader();if(!reader)fail(400,"body_required");let size=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes)fail(413,"body_limit");chunks.push(Buffer.from(value));}return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch(e){if(e.status)throw e;fail(400,"invalid_json");}finally{await reader.cancel().catch(()=>{});}}
async function upstream(fetcher,url,options={}){
 let res;try{res=await fetcher(url,{...options,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});}catch(e){if(e?.code==="session_expired"&&e.status===401)throw e;fail(502,"provider_unavailable");}
 if(!res.ok)fail(res.status===429?429:res.status===401||res.status===403?403:502,res.status===429?"quota_exhausted":res.status===401||res.status===403?"provider_authorization_failed":"provider_unavailable");
 const reader=res.body?.getReader();if(!reader)fail(502,"provider_invalid_response");let size=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2000000)fail(502,"provider_response_limit");chunks.push(Buffer.from(value));}return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch(e){if(e.status)throw e;fail(502,"provider_invalid_response");}finally{await reader.cancel().catch(()=>{});}
}
export function seal(key,value,aad){const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);cipher.setAAD(Buffer.from(aad));const data=Buffer.concat([cipher.update(value,"utf8"),cipher.final()]);return [iv,cipher.getAuthTag(),data].map(b=>b.toString("base64url")).join(".");}
export function unseal(key,value,aad){const [iv,tag,data]=value.split(".").map(x=>Buffer.from(x,"base64url"));const d=createDecipheriv("aes-256-gcm",key,iv);d.setAAD(Buffer.from(aad));d.setAuthTag(tag);return Buffer.concat([d.update(data),d.final()]).toString("utf8");}
function providerHeaders(p,key){return p==="groq"?{Authorization:"Bearer "+key}:{"x-goog-api-key":key};}
async function catalog(p,key,fetcher){const raw=await upstream(fetcher,providers[p].catalog,{headers:providerHeaders(p,key)});const entries=p==="groq"?raw.data:raw.models;if(!Array.isArray(entries))fail(502,"provider_invalid_catalog");return providers[p].models.filter(m=>entries.some(x=>p==="groq"?x.id===m&&x.active!==false:x.name==="models/"+m&&x.supportedGenerationMethods?.includes("generateContent")));}
async function inference(p,model,key,prompt,fetcher){
 const url=p==="groq"?"https://api.groq.com/openai/v1/chat/completions":"https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent";
 const input=p==="groq"?{model,messages:[{role:"user",content:prompt}],max_completion_tokens:512,stream:false}:{contents:[{role:"user",parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:512}};
 const raw=await upstream(fetcher,url,{method:"POST",headers:{"Content-Type":"application/json",...providerHeaders(p,key)},body:JSON.stringify(input)});
 const returned=p==="groq"?raw.model:raw.modelVersion;
 const result=p==="groq"?raw.choices?.[0]?.message?.content:raw.candidates?.[0]?.content?.parts?.filter(x=>!x.thought&&typeof x.text==="string").map(x=>x.text).join("");
 if(returned!==model||typeof result!=="string"||!result.trim())fail(502,"provider_response_unverified");
 if(raw.usage?.cost!=null&&Number(raw.usage.cost)!==0)fail(502,"unexpected_reported_cost");
 return {provider:p,model,answer:result,finishReason:p==="groq"?raw.choices?.[0]?.finish_reason:raw.candidates?.[0]?.finishReason,accountCostVerified:false};
}
// Store API: read(key), create(key,value) atomic create-if-absent, write(key,value), remove(key).
// The pilot intentionally requires an operator-reviewed key fingerprint, user confirmation,
// and an expiring approval. Provider billing settings cannot be independently locked by these APIs.
export function makeHandler({store,env,fetcher=fetch,now=Date.now}){
 return async(req)=>{
  try{
   const url=new URL(req.url),origin=url.origin;
   if(!allowedGatewayOrigin(env.GATEWAY_ORIGIN,origin))fail(503,"backend_not_configured");
   const path=url.pathname.replace(/^\/api\/gateway\/?/,"");
   if(path==="health"&&req.method==="GET")return json({status:"available",...configurationStatus(env),inferencePilotEnabled:env.GATEWAY_DIRECT_PILOT==="true"});
   // Public, read-only catalog. Never passes credentials, prompts or inference requests.
   if(path==="catalog"){
    const source=req.headers.get("origin");
    if(source&&source!==origin&&source!=="https://jbmeadows26.github.io")fail(403,"origin_rejected");
    const cors=source?{"Access-Control-Allow-Origin":source,Vary:"Origin"}:{};
    if(req.method!=="GET")return json({error:"method_not_allowed"},405,cors);
    // Shared time-bucket cache and atomic refresh slot bound upstream requests across instances.
    const bucket=Math.floor(now()/600000),ref="public-catalog/"+bucket,expires=(bucket+2)*600000;
    const saved=await store.read(ref);
    if(saved?.report)return json(saved.report,200,cors);
    if(!await store.create(ref+"/refresh",{expires})){
     const previous=await store.read("public-catalog/"+(bucket-1));
     if(previous?.report)return json({...previous.report,stale:true},200,cors);
     return json({error:"catalog_refresh_in_progress"},503,cors);
    }
    const report=await discoverRegistry({fetcher,maxPages:1});
    // The scheduled audit retains deeper pagination; the interactive catalog is bounded.
    const publicReport={schema:report.schema,checkedAt:report.checkedAt,policy:report.policy,sources:report.sources.map(s=>({provider:s.provider,source:s.source,status:s.status,pages:s.pages,models:s.models.slice(0,500).map(m=>({key:m.key,id:m.id,provider:m.provider,tags:m.tags,outputModalities:m.outputModalities,executionAuthorized:false})),truncated:s.models.length>500})),coverage:report.coverage,limitations:report.limitations};
    await store.write(ref,{expires,report:publicReport});
    return json(publicReport,200,cors);
   }
   // Private, bounded anonymous report intake. No OAuth or provider account required.
   if(path==="bug-report"){
    const source=req.headers.get("origin");
    if(source!==origin&&source!=="https://jbmeadows26.github.io")return json({error:"origin_rejected"},403);
    const cors={"Access-Control-Allow-Origin":source,"Vary":"Origin","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type"};
    if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{...headers,...cors}});
    if(req.method!=="POST")return json({error:"method_not_allowed"},405,cors);
    try{
     const data=await body(req),areas=["Workspace / layout","Model selection","Provider sign-in","Task execution","Results / export","Other"];
     if(!data||!areas.includes(data.area)||typeof data.description!=="string"||!data.description.trim()||data.description.length>1200||Object.keys(data).some(k=>!["area","description","diagnostics"].includes(k)))fail(400,"invalid_report");
     const d=data.diagnostics;
     if(d!==null&&(!d||Object.keys(d).some(k=>!["width","height","browser"].includes(k))||![d.width,d.height].every(x=>Number.isInteger(x)&&x>0&&x<=20000)||!["Firefox","Edge","Chromium","Safari/WebKit","Other"].includes(d.browser)))fail(400,"invalid_diagnostics");
     if(/(?:api[_-]?key|password|secret|token)\s*[:=]\s*["']?[^\s"']{8,}/i.test(data.description))fail(400,"possible_secret");
     const hour=Math.floor(now()/HOUR);let allowed=false;
     for(let i=0;i<20;i++)if(await store.create("bug-rate/"+hour+"/"+i,{expires:(hour+1)*HOUR})){allowed=true;break;}
     if(!allowed)fail(429,"report_rate_limit");
     const receipt="bug_"+token(),createdAt=now(),expires=createdAt+30*24*HOUR;
     if(!await store.create("bug-report/"+receipt,{area:data.area,description:data.description.trim(),diagnostics:d,createdAt,expires}))fail(503,"report_storage_failed");
     return json({receipt,status:"submitted"},201,cors);
    }catch(e){return json({error:e.status?e.code:"report_storage_failed"},e.status||503,cors);}
   }
   if(!env.GITHUB_CLIENT_ID||!env.GITHUB_CLIENT_SECRET)fail(503,"identity_not_configured");
   const master=Buffer.from(env.GATEWAY_VAULT_KEY||"","base64");if(master.length!==32)fail(503,"vault_not_configured");
   if(req.method==="POST"&&req.headers.get("origin")!==origin)fail(403,"origin_rejected");
   if(path==="login"&&req.method==="GET"){
    const state=token(),verifier=token(),challenge=createHash("sha256").update(verifier).digest("base64url");
    await store.write("oauth/"+hash(state),{verifier:seal(master,verifier,"oauth:"+hash(state)),origin,expires:now()+600000});
    const dest=new URL("https://github.com/login/oauth/authorize");dest.search=new URLSearchParams({client_id:env.GITHUB_CLIENT_ID,redirect_uri:origin+"/api/gateway/callback",state,code_challenge:challenge,code_challenge_method:"S256",scope:"read:user"});
    return redirect(dest.href,[cookie("__Host-gw_oauth",state,600)]);
   }
   if(path==="callback"&&req.method==="GET"){
    const state=url.searchParams.get("state"),code=url.searchParams.get("code");
    if(!validToken(state)||!equal(getCookie(req,"__Host-gw_oauth"),state)||url.searchParams.getAll("state").length!==1||url.searchParams.getAll("code").length!==1||!code||code.length>1024||url.searchParams.has("error"))fail(400,"oauth_rejected");
    const ref="oauth/"+hash(state),pending=await store.read(ref);
    if(!pending||pending.origin!==origin||pending.expires<=now()||!await store.create("used/"+hash(state),{expires:now()+600000}))fail(400,"oauth_expired_or_replayed");
    await store.remove(ref);
    const auth=await upstream(fetcher,"https://github.com/login/oauth/access_token",{method:"POST",headers:{Accept:"application/json","Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,code,redirect_uri:origin+"/api/gateway/callback",code_verifier:unseal(master,pending.verifier,"oauth:"+hash(state))})});
    if(typeof auth.access_token!=="string"||!auth.access_token)fail(403,"identity_rejected");
    const identity=await upstream(fetcher,"https://api.github.com/user",{headers:{Authorization:"Bearer "+auth.access_token,Accept:"application/vnd.github+json","User-Agent":"Model-Gateway"}});
    if(!Number.isSafeInteger(identity.id)||identity.id<=0)fail(403,"identity_rejected");
    // GitHub identity access token is discarded; no email matching or Copilot authorization is implied.
    const existing=getCookie(req,"__Host-gw_session");if(validToken(existing)){await store.remove("session/"+hash(existing));for(const p of Object.keys(providers))await store.remove("credential/"+hash(existing)+"/"+p);}
    const session=token();await store.write("session/"+hash(session),{subject:"github:"+identity.id,expires:now()+HOUR});
    return redirect(origin+"/workspace",[cookie("__Host-gw_oauth","",0),cookie("__Host-gw_session",session,3600)]);
   }
   const sid=getCookie(req,"__Host-gw_session");if(!validToken(sid))fail(401,"sign_in_required");
   const sessionRef="session/"+hash(sid),session=await store.read(sessionRef);
   if(!session||session.expires<=now()){if(session){await store.remove(sessionRef);for(const p of Object.keys(providers))await store.remove("credential/"+hash(sid)+"/"+p);}fail(401,"session_expired");}
   if(path==="session"&&req.method==="GET")return json({signedIn:true,issuer:"github",expires:session.expires,providerAuthorization:false});
   const credentialRef=p=>"credential/"+hash(sid)+"/"+p;
   if(path==="logout"&&req.method==="POST"){await store.remove(sessionRef);for(const p of Object.keys(providers))await store.remove(credentialRef(p));return json({signedIn:false},200,{"Set-Cookie":cookie("__Host-gw_session","",0)});}
   if(path==="native/development/gemini"){
    if(req.headers.get("origin")&&req.headers.get("origin")!==origin)fail(403,"origin_rejected");
    if(!["GET","POST"].includes(req.method))fail(405,"method_not_allowed");
    const checkedFetch=async(u,o)=>{const current=await store.read(sessionRef);if(!current||current.subject!==session.subject||current.expires<=now())fail(401,"session_expired");return fetcher(u,o);};
    return json(await geminiDevelopment({session,env,store,clock:now,fetcher:checkedFetch},req.method,req.method==="POST"?await body(req,1024):null));
   }
   if(path.startsWith("native/project/")){
    if(req.headers.get("origin")&&req.headers.get("origin")!==origin)fail(403,"origin_rejected");
    const action=path.slice("native/project/".length);
    if(!["list","read","put","remove","delete"].includes(action))fail(404,"not_found");
    if(req.method!==(action==="list"?"GET":"POST"))fail(405,"method_not_allowed");
    const checkSession=async()=>{const current=await store.read(sessionRef);if(!current||current.subject!==session.subject||current.expires<=now())fail(401,"session_expired");};
    return json(await collaborativeProject({session,env,store,clock:now,checkSession},action,action==="list"?null:await body(req,16000)));
   }
   if(path.startsWith("native/workflow/")){
    if(req.headers.get("origin")&&req.headers.get("origin")!==origin)fail(403,"origin_rejected");
    const action=path.slice("native/workflow/".length);
    if(!["capabilities","start","status","advance","retry","cancel","delete"].includes(action))fail(404,"not_found");
    if(req.method!==(action==="capabilities"?"GET":"POST"))fail(405,"method_not_allowed");
    const checkedFetch=async(u,o)=>{const current=await store.read(sessionRef);if(!current||current.subject!==session.subject||current.expires<=now())fail(401,"session_expired");return fetcher(u,o);};
    return json(await hostedWorkflow({session,env,store,fetcher:checkedFetch,clock:now},action,action==="capabilities"?null:await body(req,24000)));
   }
   // One account-scoped, read-only inventory for the consolidated workspace.
   // No provider requests, new authorizations, credentials or inference.
   if(path==="native/access"){
    if(req.method!=="GET")fail(405,"method_not_allowed");
    if(req.headers.get("origin")&&req.headers.get("origin")!==origin)fail(403,"origin_rejected");
    try{
     const ctx={session,env,store,clock:now};
     const account=await accountSummary(ctx);
     const text=listApprovedText(ctx),media=listMedia(ctx);
     const routes=[...text.models.map(m=>({...m,kind:"text"})),...media.routes].map(m=>{
      const kind=m.kind==="text"?"text":"media";
      const remaining=account.usage?.[kind]?.remaining??null;
      return {provider:m.provider,model:m.model,kind:m.kind,expires:m.expires,
       additionalSignInRequired:false,costPolicy:"reviewed-nonbillable-only",
       status:remaining===0?"account-limit-reached":"approved-not-live-tested",
       eligibleToAttempt:remaining!==0,liveInferenceVerified:false,accountRemaining:remaining};
     });
     return json({schema:"gateway.unified-access.v1",identity:{signedIn:true,expires:session.expires},
      policy:{additionalAccountTarget:2,paidFallback:false,discoveryGrantsAccess:false},
      hosted:{textEnabled:text.enabled,mediaEnabled:media.enabled,routes,approvedCount:routes.length,eligibleToAttemptCount:routes.filter(r=>r.eligibleToAttempt).length,liveVerifiedCount:0},
      local:{additionalSignInRequired:false,status:"device-check-required"},
      connections:{status:"no-delegated-connections-enabled",active:[],settingsOnly:true},
      account:{limitsEnabled:account.limitsEnabled,usage:account.usage,resetAt:account.resetAt}});
    }catch{return json({error:"access_inventory_unavailable"},503);}
   }
   if(path==="native/account"){
    if(req.method!=="GET")fail(405,"method_not_allowed");
    if(req.headers.get("origin")&&req.headers.get("origin")!==origin)fail(403,"origin_rejected");
    try{return json(await accountSummary({session,env,store,clock:now}));}
    catch{return json({error:"account_meter_unavailable"},503);}
   }
   if(["native/media","native/media/start","native/media/status"].includes(path)){
    if(req.headers.get("origin")&&req.headers.get("origin")!==origin)fail(403,"origin_rejected");
    const checkedFetch=async(u,o)=>{
     const current=await store.read(sessionRef);
     if(!current||current.subject!==session.subject||current.expires<=now())fail(401,"session_expired");
     return fetcher(u,o);
    };
    try{
     const ctx={session,env,store,fetcher:checkedFetch,clock:now};
     if(path==="native/media"&&req.method==="GET")return json(listMedia(ctx));
     if(path==="native/media/start"&&req.method==="POST")return json(await startMedia({...ctx,request:await body(req)}));
     if(path==="native/media/status"&&req.method==="POST"){
      const data=await body(req);
      if(!data||Object.keys(data).length!==1||!Object.hasOwn(data,"jobId"))fail(400,"invalid_request");
      return json(await mediaStatus({...ctx,jobId:data.jobId}));
     }
     fail(405,"method_not_allowed");
    }catch(e){
     if(e.status)throw e;
     const codes={identity_required:401,invalid_request:400,reviewed_nonbillable_route_required:403,provider_authorization_failed:403,job_not_found:404,model_not_listed:409,quota_exhausted:429,gateway_quota_exhausted:429,account_daily_limit:429,account_policy_invalid:503,account_meter_unavailable:503,approval_config_invalid:503,quota_store_required:503,provider_unavailable:502,model_identity_mismatch:502,unexpected_reported_cost:502,invalid_response:502,response_limit:502};
     const code=Object.hasOwn(codes,e.code)?e.code:"native_media_unavailable";
     return json({error:code},codes[code]||503);
    }
   }
   if(path==="native/models"||path==="native/infer"){
    // Same-origin session only. No provider secrets or approvals in request data.
    if(req.headers.get("origin")&&req.headers.get("origin")!==origin)fail(403,"origin_rejected");
    try{
     if(path==="native/models"&&req.method==="GET")return json(listApprovedText({session,env,clock:now}));
     if(path!=="native/infer"||req.method!=="POST")fail(405,"method_not_allowed");
     const request=await body(req,1420000);
     const checkedFetch=async(u,o)=>{
      const current=await store.read(sessionRef);
      if(!current||current.subject!==session.subject||current.expires<=now())fail(401,"session_expired");
      return fetcher(u,o);
     };
     return json(await runApprovedText({session,request,env,store,fetcher:checkedFetch,clock:now}));
    }catch(e){
     if(e.status)throw e;
     const codes={identity_required:401,invalid_request:400,unsupported_route:400,unsupported_attachment:400,invalid_attachment:400,multimodal_approval_required:403,credential_required:403,reviewed_nonbillable_route_required:403,provider_authorization_failed:403,model_not_listed:409,quota_exhausted:429,gateway_quota_exhausted:429,account_daily_limit:429,account_policy_invalid:503,account_meter_unavailable:503,direct_execution_disabled:503,approval_config_invalid:503,quota_store_required:503,catalog_unavailable:502,provider_unavailable:502,model_identity_mismatch:502,unexpected_reported_cost:502,no_text_output:502,invalid_response:502,response_limit:502};
     const code=Object.hasOwn(codes,e.code)?e.code:"native_execution_unavailable";
     return json({error:code},codes[code]||503);
    }
   }
   if(req.method!=="POST")fail(404,"not_found");
   const data=await body(req),p=data?.provider;if(!Object.hasOwn(providers,p))fail(400,"unsupported_provider");
   if(path==="disconnect"){await store.remove(credentialRef(p));return json({provider:p,connected:false});}
   if(env.GATEWAY_DIRECT_PILOT!=="true"||env.GATEWAY_ACCOUNT_LIMITS_ENABLED==="true")fail(503,"direct_pilot_disabled");
   let approvals;try{approvals=JSON.parse(env.GATEWAY_FREE_APPROVALS||"{}");}catch{fail(503,"approval_config_invalid");}
   const approved=key=>{const a=approvals[session.subject]?.[p];return a&&a.expires>now()&&typeof key==="string"&&key.length<=512&&key.length>=16&&equal(a.keySha256,hash(key));};
   const ref=credentialRef(p),aad=session.subject+":"+hash(sid)+":"+p;
   // Legacy dispatch must recheck the live session at every external boundary.
   // In particular, logout during catalog discovery must prevent a later POST.
   const checkSession=async()=>{
    const current=await store.read(sessionRef);
    if(!current||current.subject!==session.subject||current.expires<=now())fail(401,"session_expired");
   };
   const checkedFetch=async(u,o)=>{await checkSession();return fetcher(u,o);};
   // At most 12 provider operations per hour/user and provider. Each slot is claimed atomically.
   async function limit(){const hour=Math.floor(now()/HOUR);for(let i=0;i<12;i++)if(await store.create("rate/"+hash(session.subject)+"/"+p+"/"+hour+"/"+i,{expires:(hour+1)*HOUR}))return;fail(429,"gateway_rate_limit");}
   if(path==="connect"){
    if(data.confirmNonBillable!==true||!approved(data.key))fail(403,"reviewed_free_account_required");
    await limit();const models=await catalog(p,data.key,checkedFetch);await checkSession();if(!models.length)fail(409,"no_eligible_models");
    await store.write(ref,{sealed:seal(master,data.key,aad),expires:session.expires});
    try{await checkSession();}catch(e){await store.remove(ref);throw e;}
    return json({provider:p,connected:true,models,integrated:false,accountCostVerified:false});
   }
   const saved=await store.read(ref);if(!saved||saved.expires<=now())fail(401,"provider_connection_required");
   const key=unseal(master,saved.sealed,aad);if(!approved(key))fail(403,"free_approval_expired");
   if(path==="models"){await limit();return json({provider:p,models:await catalog(p,key,checkedFetch)});}
   if(path==="infer"){
    if(data.consent!==true||typeof data.prompt!=="string"||!data.prompt.trim()||data.prompt.length>3000||!providers[p].models.includes(data.model))fail(400,"invalid_inference_request");
    await limit();if(!(await catalog(p,key,checkedFetch)).includes(data.model))fail(409,"model_not_available");
    return json(await inference(p,data.model,key,data.prompt,checkedFetch));
   }
   fail(404,"not_found");
  }catch(e){return json({error:e.status?e.code:"backend_error"},e.status||500);}
 };
}
