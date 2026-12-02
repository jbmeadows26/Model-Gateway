// Narrow, owner-authorized internal development diagnostic. Not an inference API,
// generic proxy, commercial entitlement or an independently verified billing cap.
import {createHash} from "node:crypto";
export const MODEL="gemini-4-hydrogen";
const URL="https://generativelanguage.googleapis.com/v1beta/models/"+MODEL+":generateContent";
const PROMPT="Return only the integer result of 17 multiplied by 19.";
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const hash=x=>createHash("sha256").update(x).digest("hex");
function grant({session,env,clock}){
 const now=clock();
 if(!session||!Number.isSafeInteger(session.expires)||session.expires<=now)fail(401,"identity_required");
 let g;try{g=JSON.parse(env.GATEWAY_GEMINI_DEVELOPMENT_GRANT||"null");}catch{return null;}
 const key=env.GATEWAY_NATIVE_GEMINI_API_KEY;
 if(!g||Object.keys(g).sort().join(",")!=="expires,id,subject"||!/^github:[1-9][0-9]{0,19}$/.test(g.subject||"")||g.subject!==session.subject||!(/^[a-f0-9]{32}$/).test(g.id||"")||!Number.isSafeInteger(g.expires)||g.expires<=now||g.expires-now>7*86400000||typeof key!=="string"||key.length<16||key.length>1024||/\s/.test(key))return null;
 return {...g,key,ref:"development-probe/gemini/"+hash(g.subject+"/"+g.id)};
}
const usageNumber=x=>Number.isSafeInteger(x)&&x>=0?x:null;
async function checkedResult(res){
 if(!res.ok){await res.body?.cancel();return {status:res.status===429?"quota-rejected":res.status===401||res.status===403?"authorization-rejected":"uncertain",httpStatus:res.status};}
 const reader=res.body?.getReader();if(!reader)return {status:"uncertain",httpStatus:res.status};
 let size=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536)return {status:"uncertain",httpStatus:res.status};chunks.push(Buffer.from(value));}
 const raw=JSON.parse(Buffer.concat(chunks).toString("utf8")),u=raw?.usageMetadata,c=raw?.candidates?.[0];
 if(raw?.modelVersion!==MODEL)return {status:"identity-mismatch",httpStatus:res.status};
 for(const cost of [raw?.cost,u?.cost,u?.total_cost,u?.estimated_cost])if(cost!=null&&(!["number","string"].includes(typeof cost)||String(cost).trim()===""||!Number.isFinite(Number(cost))||Number(cost)!==0))return {status:"cost-policy-rejected",httpStatus:res.status};
 const answer=Array.isArray(c?.content?.parts)?c.content.parts.filter(p=>!p?.thought&&typeof p?.text==="string").map(p=>p.text).join("").trim():"";
 return {status:c?.finishReason==="STOP"&&answer==="323"?"fixture-passed":"fixture-not-passed",httpStatus:res.status,usage:{input:usageNumber(u?.promptTokenCount),output:usageNumber(u?.candidatesTokenCount),thinking:usageNumber(u?.thoughtsTokenCount),total:usageNumber(u?.totalTokenCount)}};
 }catch{return {status:"uncertain",httpStatus:res.status};}finally{await reader.cancel().catch(()=>{});}
}
const view=(g,row)=>({enabled:true,model:MODEL,expires:g.expires,available:!row,status:row?.status||"ready",result:row?.result||null,accountCostVerified:false,commercialLaunchApproved:false});
export async function geminiDevelopment({session,env,store,clock=Date.now,fetcher=fetch},method,data){
 const g=grant({session,env,clock});
 if(!g){if(method==="GET")return {enabled:false};fail(403,"development_grant_required");}
 if(typeof store?.read!=="function"||typeof store?.create!=="function"||typeof store?.compareAndSwap!=="function")fail(503,"development_store_unavailable");
 if(method==="GET")return view(g,await store.read(g.ref));
 if(method!=="POST")fail(405,"method_not_allowed");
 // Exact fixed acknowledgments only. Arbitrary prompt, model, attachment, URL,
 // tool and identity fields are rejected before storage or network access.
 if(!data||Object.keys(data).sort().join(",")!=="adultUSDeveloper,confirmFreeProject,consent"||data.adultUSDeveloper!==true||data.confirmFreeProject!==true||data.consent!==true)fail(400,"development_consent_required");
 const expires=g.expires+7*86400000,startedAt=clock();
 if(!await store.create(g.ref,{revision:1,status:"reserved-uncertain",startedAt,expires}))fail(409,"development_attempt_already_reserved");
 let result={status:"uncertain",httpStatus:null};
 try{
  if(!grant({session,env,clock}))fail(403,"development_grant_expired");
  const res=await fetcher(URL,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json","x-goog-api-key":g.key},body:JSON.stringify({contents:[{role:"user",parts:[{text:PROMPT}]}],generationConfig:{maxOutputTokens:512}}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(25000)});
  result=await checkedResult(res);
 }catch{}
 // Reservation stays consumed after any failure, including lost responses.
 const row={revision:2,status:result.status,result,startedAt,expires};
 if(!await store.compareAndSwap(g.ref,1,row))fail(503,"development_result_uncertain");
 return view(g,row);
}
