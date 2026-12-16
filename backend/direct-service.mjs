import {reserveAccountUsage} from "./account-policy.mjs";
import {executeDirectText,DIRECT_TEXT,describeApprovedRoute} from "./direct-execution.mjs";
import {PROVIDERS} from "./model-registry.mjs";
import {createHash} from "node:crypto";
const hash=x=>createHash("sha256").update(x).digest("hex");
const fail=code=>{throw Object.assign(Error(code),{code});};
// Trusted service boundary. session is a server-loaded, authenticated record,
// never request JSON. Credentials and approvals are server-only configuration.
// Account inventory never contacts a provider.
export function listApprovedText({session,env,clock=Date.now}){
 const now=clock();
 if(!session||typeof session.subject!=="string"||!Number.isSafeInteger(session.expires)||session.expires<=now)fail("identity_required");
 if(env.GATEWAY_NATIVE_TEXT_ENABLED!=="true")return {enabled:false,models:[],status:"disabled"};
 const limit=Number(env.GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT);
 if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail("quota_store_required");
 let approvals;try{approvals=JSON.parse(env.GATEWAY_NATIVE_TEXT_APPROVALS||"[]");}catch{fail("approval_config_invalid");}
 if(!Array.isArray(approvals)||approvals.length>1000)fail("approval_config_invalid");
 const own=approvals.filter(a=>a?.subject===session.subject&&Object.hasOwn(DIRECT_TEXT,a.provider)&&typeof a.model==="string");
 const counts=new Map();
 for(const a of own){const id=a.provider+"::"+a.model;counts.set(id,(counts.get(id)||0)+1);}
 const models=own.filter(a=>counts.get(a.provider+"::"+a.model)===1).map(a=>describeApprovedRoute({provider:a.provider,model:a.model,subject:session.subject,credential:env["GATEWAY_NATIVE_"+PROVIDERS[a.provider].env],approval:a,now})).filter(Boolean);
 return {enabled:true,models,status:models.length?"approved-not-live-tested":"no-approved-models"};
}
export async function runApprovedText({session,request,env,store,fetcher=fetch,clock=Date.now}){
 const now=clock();
 if(env.GATEWAY_NATIVE_TEXT_ENABLED!=="true")fail("direct_execution_disabled");
 if(!session||typeof session.subject!=="string"||!Number.isSafeInteger(session.expires)||session.expires<=now)fail("identity_required");
 if(!request||typeof request!=="object"||Array.isArray(request)||Object.keys(request).some(k=>!["provider","model","prompt","consent","maxOutputTokens","attachment"].includes(k)))fail("invalid_request");
 const {provider,model,prompt,consent,maxOutputTokens=512,attachment}=request;
 if(!Object.hasOwn(DIRECT_TEXT,provider)||typeof model!=="string")fail("unsupported_route");
 let approvals;try{approvals=JSON.parse(env.GATEWAY_NATIVE_TEXT_APPROVALS||"[]");}catch{fail("approval_config_invalid");}
 if(!Array.isArray(approvals)||approvals.length>1000)fail("approval_config_invalid");
 const matches=approvals.filter(a=>a?.subject===session.subject&&a.provider===provider&&a.model===model);
 if(matches.length!==1)fail("reviewed_nonbillable_route_required");
 const credential=env["GATEWAY_NATIVE_"+PROVIDERS[provider].env];
 const globalLimit=Number(env.GATEWAY_NATIVE_TEXT_GLOBAL_HOURLY_LIMIT);
 if(!Number.isSafeInteger(globalLimit)||globalLimit<1||globalLimit>100||typeof store?.create!=="function")fail("quota_store_required");
 const reserve=async({subject,provider,hour,limit})=>{
  if(session.expires<=clock())return false;
  const expires=(hour+1)*3600000;
  const claim=async(prefix,n)=>{for(let i=0;i<n;i++)if(await store.create(prefix+"/"+i,{expires}))return true;return false;};
  // A failed subsequent claim conservatively consumes the global slot. The
  // global allowance bounds all users and models; model changes cannot evade it.
  if(!await claim("native-text/global/"+hour,globalLimit))return false;
  if(!await claim("native-text/subject/"+hash(subject)+"/"+provider+"/"+hour,limit))return false;
  await reserveAccountUsage({session,env,store,kind:"text",clock});return true;
 };
 const sessionBoundFetch=async(url,options)=>{
  if(session.expires<=clock())fail("identity_required");
  return fetcher(url,options);
 };
 return executeDirectText({provider,model,prompt,subject:session.subject,credential,approval:matches[0],enabled:true,consent,maxOutputTokens,attachment,reserve,fetcher:sessionBoundFetch,clock,sourceCommit:env.VERCEL_GIT_COMMIT_SHA??null,workspace:provider==="alibaba"?env.GATEWAY_NATIVE_ALIBABA_WORKSPACE:undefined});
}
