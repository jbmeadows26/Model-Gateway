import {createHash} from "node:crypto";
// Operator-pilot entitlements, not subscriptions. No payment or model spend authorization.
const fail=code=>{throw Object.assign(Error(code),{code});};
const validSubject=s=>typeof s==="string"&&/^(?:github:[1-9][0-9]{0,19}|automation:[A-Za-z0-9_-]{1,64})$/.test(s);
const bounded=(x,max)=>Number.isSafeInteger(x)&&x>=0&&x<=max;
const tiers=["free","pro","teams","enterprise"],kinds=["text","media"];
export function accountPolicy({session,env,clock=Date.now}){
 const now=clock();
 if(!session||!validSubject(session.subject)||!Number.isSafeInteger(session.expires)||session.expires<=now)fail("identity_required");
 if(env.GATEWAY_ACCOUNT_LIMITS_ENABLED!=="true")return {tier:"free",grant:"preview",limitsEnabled:false,billingEnabled:false,limits:null};
 let grants;try{grants=JSON.parse(env.GATEWAY_ACCOUNT_GRANTS||"[]");}catch{fail("account_policy_invalid");}
 if(!Array.isArray(grants)||grants.length>1000)fail("account_policy_invalid");
 const own=grants.filter(g=>g?.subject===session.subject);
 if(own.length>1)fail("account_policy_invalid");
 const base={text:Number(env.GATEWAY_FREE_TEXT_DAILY_LIMIT??"0"),media:Number(env.GATEWAY_FREE_MEDIA_DAILY_LIMIT??"0")};
 if(!bounded(base.text,200)||!bounded(base.media,50))fail("account_policy_invalid");
 if(own.length){
  const g=own[0];
  if(!tiers.includes(g.tier)||!Number.isSafeInteger(g.expires)||!bounded(g.text,200)||!bounded(g.media,50))fail("account_policy_invalid");
  if(g.expires>now)return {tier:g.tier,grant:"operator-pilot",limitsEnabled:true,billingEnabled:false,limits:{text:g.text,media:g.media}};
 }
 return {tier:"free",grant:"preview",limitsEnabled:true,billingEnabled:false,limits:base};
}
const key=(subject,kind,now)=>"account-usage/"+createHash("sha256").update(subject).digest("hex")+"/"+kind+"/"+Math.floor(now/86400000);
export async function reserveAccountUsage({session,env,store,kind,clock=Date.now}){
 if(!kinds.includes(kind))fail("account_policy_invalid");
 const now=clock(),p=accountPolicy({session,env,clock:()=>now});
 if(!p.limitsEnabled)return;
 if(!p.limits[kind])fail("account_daily_limit");
 if(typeof store?.consume!=="function")fail("account_meter_unavailable");
 if(!await store.consume(key(session.subject,kind,now),p.limits[kind],(Math.floor(now/86400000)+1)*86400000))fail("account_daily_limit");
}
export async function accountSummary({session,env,store,clock=Date.now}){
 const now=clock(),p=accountPolicy({session,env,clock:()=>now});
 let usage=null;
 if(p.limitsEnabled){
  if(typeof store?.consume!=="function"||typeof store?.read!=="function")fail("account_meter_unavailable");
  usage={};
  for(const kind of kinds){
   const row=await store.read(key(session.subject,kind,now)),reserved=row?.count??0;
   if(!bounded(reserved,1000000))fail("account_meter_unavailable");
   usage[kind]={reserved,limit:p.limits[kind],remaining:Math.max(0,p.limits[kind]-reserved)};
  }
 }
 return {...p,usage,resetAt:new Date((Math.floor(now/86400000)+1)*86400000).toISOString(),usageBasis:"Reserved hosted requests, including failed upstream attempts; not token usage, charges or successful outcomes.",providerAccess:"Separate exact-model approval required.",paidFallback:false};
}
export function configurationStatus(env){
 const vault=typeof env.GATEWAY_VAULT_KEY==="string"&&Buffer.from(env.GATEWAY_VAULT_KEY,"base64").length===32;
 return {identityConfigured:Boolean(env.GITHUB_CLIENT_ID&&env.GITHUB_CLIENT_SECRET&&vault),nativeTextEnabled:env.GATEWAY_NATIVE_TEXT_ENABLED==="true",nativeMediaEnabled:env.GATEWAY_NATIVE_MEDIA_ENABLED==="true",accountLimitsEnabled:env.GATEWAY_ACCOUNT_LIMITS_ENABLED==="true",billingEnabled:false,commercialLaunchApproved:false,hostedWorkflowEnabled:env.GATEWAY_HOSTED_WORKFLOW_ENABLED==="true",projectCollaborationEnabled:env.GATEWAY_PROJECT_COLLABORATION_ENABLED==="true",geminiDevelopmentConfigured:typeof env.GATEWAY_GEMINI_DEVELOPMENT_GRANT==="string"&&env.GATEWAY_GEMINI_DEVELOPMENT_GRANT.trim()!=="",legacyPilotEnabled:env.GATEWAY_DIRECT_PILOT==="true"&&env.GATEWAY_ACCOUNT_LIMITS_ENABLED!=="true",release:/^[a-f0-9]{40}$/.test(env.VERCEL_GIT_COMMIT_SHA||"")?env.VERCEL_GIT_COMMIT_SHA:null};
}
