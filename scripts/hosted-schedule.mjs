// Trusted main-only GitHub Actions runner. No public artifacts or raw task logs.
import {createHash} from "node:crypto";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {hostedSchedulePolicy,validateScheduledPlan,runScheduledTick,sealScheduledReport,openScheduledReport} from "./scheduled-execution.mjs";
const DAY=86400000;
const hash=x=>createHash("sha256").update(x).digest("hex");
const fail=code=>{throw Object.assign(Error(code),{code});};
function planFromEnv(env){
 hostedSchedulePolicy(env);
 const text=env.GATEWAY_HOSTED_SCHEDULE_PLAN||"";
 if(Buffer.byteLength(text)>32000)fail("hosted_schedule_plan_limit");
 try{return JSON.parse(text);}catch{fail("hosted_schedule_plan_invalid");}
}
export async function executeHostedSchedule({env={},store,fetcher=fetch,clock=Date.now}={}){
 const raw=planFromEnv(env);
 validateScheduledPlan(raw,env,clock(),"hosted");
 // Check encryption configuration before reservation or provider network work.
 sealScheduledReport({schema:"gateway.hosted-schedule-key-check.v1"},env.GATEWAY_SCHEDULE_REPORT_KEY);
 if(typeof store?.create!=="function"||typeof store?.compareAndSwap!=="function")fail("scheduled_storage_required");
 return runScheduledTick(raw,{env,store,fetcher,clock,execution:"hosted",persist:async(payload,{slot,expires})=>{
  const sealed=sealScheduledReport(payload,env.GATEWAY_SCHEDULE_REPORT_KEY);
  if(Buffer.byteLength(sealed)>400000)fail("hosted_schedule_report_limit");
  const record={schema:"gateway.hosted-schedule-report.v1",expires,sealed,sha256:hash(sealed)};
  if(!await store.create(slot+"/report",record))fail("hosted_schedule_report_conflict");
 }});
}
// Operator-only read, with exact schedule identity and date. No automatic output
// of task material; returned plaintext stays inside the explicitly trusted caller.
export async function readHostedScheduleReport({store,subject,id,utcDay,key,clock=Date.now}){
 if(!/^automation:[A-Za-z0-9_-]{1,64}$/.test(subject||"")||!/^[A-Za-z0-9_-]{1,64}$/.test(id||"")||!/^\d{4}-\d{2}-\d{2}$/.test(utcDay||"")||typeof store?.read!=="function")fail("invalid_report_reference");
 const time=Date.parse(utcDay+"T00:00:00.000Z");if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==utcDay)fail("invalid_report_reference");
 const slot="scheduled-run/"+hash(subject+"/"+id)+"/"+Math.floor(time/DAY),row=await store.read(slot+"/report"),state=await store.read(slot);
 if(!row||row.expires<=clock()||row.schema!=="gateway.hosted-schedule-report.v1"||typeof row.sealed!=="string"||Buffer.byteLength(row.sealed)>400000||hash(row.sealed)!==row.sha256)fail("hosted_schedule_report_unavailable");
 const payload=openScheduledReport(row.sealed,key);
 if(payload?.summary?.scheduleId!==id||payload.summary.utcDay!==utcDay||payload.summary.planSha256!==state?.plan)fail("hosted_schedule_report_binding_mismatch");
 return {reservationStatus:state.status,report:payload,releaseVerified:false};
}
async function main(){
 const env=process.env;
 planFromEnv(env);
 if(!env.DATABASE_URL)fail("scheduled_store_unavailable");
 const {neon}=await import("@neondatabase/serverless"),{makeNeonStore}=await import("../backend/neon-store.mjs");
 const store=makeNeonStore(neon(env.DATABASE_URL));if(!await store.check())fail("scheduled_store_unavailable");
 await store.cleanup();
 const result=await executeHostedSchedule({env,store});
 console.log(JSON.stringify({status:result.status,validation:"not-executed",delivery:"not-sent"}));
 if(result.status==="uncertain-review-required"||result.status==="incomplete-review-required")process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error("Hosted scheduled tick refused or outcome uncertain. Inspect the shared reservation and encrypted report before reauthorization.");process.exitCode=1;});
