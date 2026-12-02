// One invocation per operator-scheduled tick. No automatic scheduler installation.
import {createHash,randomBytes,createCipheriv,createDecipheriv} from "node:crypto";
import {constants,openSync,closeSync,readSync,fstatSync,lstatSync,realpathSync,writeFileSync,fsyncSync} from "node:fs";
import {resolve,relative,isAbsolute,dirname} from "node:path";
import {pathToFileURL} from "node:url";
import {configuration} from "./gateway-task.mjs";
import {executeNativeTask} from "./native-automation.mjs";
import {listApprovedText} from "../backend/direct-service.mjs";
import {route} from "../site/fact-check/engine.mjs";
const DAY=86400000,MINUTE=60000,MAX_PLAN=32000,MAX_REPORT=1000000,SCHEMA="gateway.scheduled-report.encrypted.v1";
const hash=x=>createHash("sha256").update(x).digest("hex");
const own=(x,keys)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k));
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const fail=code=>{throw Object.assign(Error(code),{code});};
export function scheduledPlanDigest(raw){return hash(JSON.stringify(raw));}
function localOnly(env){
 if(env.CI||env.GITHUB_ACTIONS||env.GATEWAY_PUBLIC_ARTIFACT==="1"||env.GATEWAY_PRIVATE_CHECKPOINT_DIR)fail("scheduled_local_only");
}
// The hosted entry point additionally pins the trusted workflow, source SHA and
// isolated approval. Local CLI remains local-only, including inspection.
export function hostedSchedulePolicy(env){
 if(env.GATEWAY_HOSTED_SCHEDULE_ENABLED!=="true"||env.GITHUB_ACTIONS!=="true"||env.CI!=="true"||env.GITHUB_REPOSITORY!=="jbmeadows26/Model-Gateway"||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_WORKFLOW_REF!=="jbmeadows26/Model-Gateway/.github/workflows/scheduled-gateway.yml@refs/heads/main"||!["schedule","workflow_dispatch"].includes(env.GITHUB_EVENT_NAME)||!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||"")||env.GATEWAY_HOSTED_SCHEDULE_SHA!==env.GITHUB_SHA||env.GATEWAY_PUBLIC_ARTIFACT==="1"||env.GATEWAY_PRIVATE_CHECKPOINT_DIR)fail("hosted_schedule_not_approved");
}
export function validateScheduledPlan(raw,env,now=Date.now(),execution="local"){
 if(execution==="hosted")hostedSchedulePolicy(env);else if(execution==="local")localOnly(env);else fail("invalid_schedule_execution");
 if(env.GATEWAY_SCHEDULED_EXECUTION_ENABLED!=="true"||env.GATEWAY_NATIVE_AUTOMATION_ENABLED!=="true")fail("scheduled_execution_disabled");
 if(!own(raw,["schema","id","subject","validFrom","expires","utcMinute","windowMinutes","task"])||raw.schema!=="gateway.scheduled-plan.v1"||typeof raw.id!=="string"||!/^[A-Za-z0-9_-]{1,64}$/.test(raw.id)||!/^automation:[A-Za-z0-9_-]{1,64}$/.test(raw.subject||"")||raw.subject!==env.GATEWAY_NATIVE_AUTOMATION_SUBJECT||!hex(env.GATEWAY_SCHEDULE_PLAN_SHA256)||scheduledPlanDigest(raw)!==env.GATEWAY_SCHEDULE_PLAN_SHA256)fail("schedule_plan_not_approved");
 if(!Number.isSafeInteger(raw.validFrom)||!Number.isSafeInteger(raw.expires)||raw.expires<=raw.validFrom||raw.expires-raw.validFrom>7*DAY||now<raw.validFrom||now>=raw.expires||!Number.isInteger(raw.utcMinute)||raw.utcMinute<0||raw.utcMinute>1439||!Number.isInteger(raw.windowMinutes)||raw.windowMinutes<1||raw.windowMinutes>30||raw.utcMinute+raw.windowMinutes>1440)fail("schedule_window_invalid");
 const task=raw.task;
 if(!own(task,["mode","prompt","workflow","allowHosted","shareCandidate","target","destination"])||task.mode!=="workflow"||task.allowHosted!==true||!own(task.workflow,["mode","kind","strategy","steps","failover","maxAttempts","independentReview"])||task.workflow.mode!=="manual"||task.workflow.failover!==false||!Number.isInteger(task.workflow.maxAttempts)||task.workflow.maxAttempts<1||task.workflow.maxAttempts>6||!Array.isArray(task.workflow.steps)||task.workflow.steps.some(s=>!own(s,["id","role","model","dependsOn","when"])))fail("scheduled_exact_workflow_required");
 const {config}=configuration(task,env),steps=config.workflow.steps;
 if(steps.some(s=>!route(s.model)?.native)||steps.length>config.workflow.maxAttempts||steps.some(s=>s.dependsOn.length)&&task.shareCandidate!==true)fail("scheduled_exact_workflow_required");
 // Hosted pilot permits a serial dependency chain only; no in-flight parallel
 // stages following an ambiguous response. This does not override native approvals.
 if(execution==="hosted"&&(raw.utcMinute!==720||raw.windowMinutes!==30||steps.some((step,i)=>i>0&&!step.dependsOn.includes(steps[i-1].id))))fail("hosted_schedule_serial_noon_window_required");
 return config;
}
function windowFor(raw,now){
 const day=Math.floor(now/DAY),start=day*DAY+raw.utcMinute*MINUTE,until=Math.min(start+raw.windowMinutes*MINUTE,raw.expires);
 return {day,start,until,active:now>=start&&now<until};
}
export async function runScheduledTick(raw,{env={},store,fetcher=fetch,clock=Date.now,persist,execution="local"}={}){
 const now=clock(),config=validateScheduledPlan(raw,env,now,execution);
 if(typeof store?.create!=="function"||typeof store?.compareAndSwap!=="function"||typeof persist!=="function")fail("scheduled_storage_required");
 const {day,until,active}=windowFor(raw,now);
 if(!active)return {status:"outside-window",providerRequests:0};
 const session={subject:raw.subject,expires:Math.min(now+420000,until)};
 const models=listApprovedText({session,env,clock}).models;
 if(!config.workflow.steps.every(s=>{const r=route(s.model);return models.some(m=>m.provider===r.provider&&m.model===r.model);}))fail("scheduled_route_not_approved");
 // Same subject and schedule ID cannot execute twice in a UTC day, even if the plan changes.
 const slot="scheduled-run/"+hash(raw.subject+"/"+raw.id)+"/"+day,expires=(day+8)*DAY;
 const intent={revision:1,expires,status:"reserved",plan:scheduledPlanDigest(raw),startedAt:now};
 if(!await store.create(slot,intent))return {status:"already-reserved",providerRequests:0};
 let report,dispatched=0,uncertain=false;
 const checkedFetch=async(url,opts={})=>{
  if(execution==="hosted")hostedSchedulePolicy(env);
  if(uncertain||clock()>=until||clock()>=session.expires||env.GATEWAY_SCHEDULED_EXECUTION_ENABLED!=="true")throw Error("Schedule authorization expired or previous outcome unresolved");
  if(opts.method!=="POST")return fetcher(url,opts);
  dispatched++;
  try{const response=await fetcher(url,opts);if(!response.ok)uncertain=true;return response;}
  catch(e){uncertain=true;throw e;}
 };
 try{
  // The same native quota, exact model and consent checks apply. No extra retries.
  report=await executeNativeTask(raw.task,env,store,checkedFetch,clock);
  // The native runner can retain unavailable responses rather than throwing.
  // Conservatively distinguish them from a completed response if inference was attempted.
  uncertain ||= dispatched>0&&report.modelResponses?.some(x=>x.status==="unavailable");
  const summary={schema:"gateway.scheduled-run.v1",scheduleId:raw.id,utcDay:new Date(day*DAY).toISOString().slice(0,10),planSha256:intent.plan,status:uncertain?"uncertain-review-required":report.status==="review-required"?"responses-review-required":"incomplete-review-required",dispatchesObserved:dispatched,validation:"not-executed",delivery:"not-sent",billingVerified:false};
  await persist({summary,report},{slot,expires});
  if(!await store.compareAndSwap(slot,1,{...intent,revision:2,status:summary.status,completedAt:clock(),dispatchesObserved:dispatched}))fail("scheduled_state_conflict");
  return summary;
 }catch{
  // Retain intent on crash or failure. Never release the slot for a blind retry.
  try{await store.compareAndSwap(slot,1,{...intent,revision:2,status:"uncertain",completedAt:clock(),dispatchesObserved:dispatched});}catch{}
  fail("scheduled_outcome_uncertain");
 }
}
function keyBytes(v){
 if(typeof v!=="string"||!/^[A-Za-z0-9+/]{43}=$/.test(v))fail("scheduled_report_key_required");
 const k=Buffer.from(v,"base64");if(k.length!==32||k.toString("base64")!==v)fail("scheduled_report_key_required");return k;
}
export function sealScheduledReport(report,key){
 const plain=Buffer.from(JSON.stringify(report));if(plain.length>MAX_REPORT)fail("scheduled_report_limit");
 const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",keyBytes(key),iv);c.setAAD(Buffer.from(SCHEMA));
 const data=Buffer.concat([c.update(plain),c.final()]);return JSON.stringify({schema:SCHEMA,iv:iv.toString("base64"),tag:c.getAuthTag().toString("base64"),data:data.toString("base64")});
}
export function openScheduledReport(text,key){
 if(typeof text!=="string"||Buffer.byteLength(text)>1400000)fail("scheduled_report_limit");
 try{
  const r=JSON.parse(text);if(!own(r,["schema","iv","tag","data"])||r.schema!==SCHEMA||![r.iv,r.tag,r.data].every(x=>typeof x==="string"))throw Error();
  const [iv,tag,data]=[r.iv,r.tag,r.data].map(x=>Buffer.from(x,"base64"));
  if(iv.length!==12||tag.length!==16||data.length>MAX_REPORT||[iv,tag,data].some((x,i)=>x.toString("base64")!==[r.iv,r.tag,r.data][i]))throw Error();
  const d=createDecipheriv("aes-256-gcm",keyBytes(key),iv);d.setAAD(Buffer.from(SCHEMA));d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(data),d.final()]).toString("utf8"));
 }catch{fail("scheduled_report_authentication_failed");}
}
function privatePath(path){
 if(typeof path!=="string"||!isAbsolute(path)||resolve(path)!==path)fail("scheduled_private_path_required");
 const rel=relative(realpathSync(process.cwd()),path);
 if(rel===""||(!isAbsolute(rel)&&rel!==".."&&!rel.startsWith("../")))fail("scheduled_private_path_required");
 const dir=dirname(path),s=lstatSync(dir);
 if(!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o077)!==0||typeof process.getuid==="function"&&s.uid!==process.getuid()||realpathSync(dir)!==dir)fail("scheduled_private_directory_required");
 return path;
}
function readPrivate(path,max){
 const fd=openSync(privatePath(path),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=fstatSync(fd);if(!s.isFile()||s.nlink!==1||(s.mode&0o077)!==0||typeof process.getuid==="function"&&s.uid!==process.getuid()||s.size<1||s.size>max)fail("scheduled_private_file_required");
  const buf=Buffer.alloc(s.size+1);let offset=0;while(offset<buf.length){const n=readSync(fd,buf,offset,buf.length-offset,null);if(!n)break;offset+=n;}
  if(offset!==s.size)fail("scheduled_file_changed");return buf.subarray(0,offset).toString("utf8");
 }finally{closeSync(fd);}
}
async function main(){
 const [action,input,out]=process.argv.slice(2),env=process.env;localOnly(env);
 if(action==="digest"&&!out){const raw=JSON.parse(readPrivate(input,MAX_PLAN));console.log(scheduledPlanDigest(raw));return;}
 if(action==="inspect"&&!out){const report=openScheduledReport(readPrivate(input,1400000),env.GATEWAY_SCHEDULE_REPORT_KEY);console.log(JSON.stringify(report.summary));return;}
 if(action!=="tick"||!input||!out||input===out||!env.DATABASE_URL)fail("invalid_schedule_command");
 const raw=JSON.parse(readPrivate(input,MAX_PLAN)),now=Date.now();validateScheduledPlan(raw,env,now);keyBytes(env.GATEWAY_SCHEDULE_REPORT_KEY);
 if(!windowFor(raw,now).active){console.log(JSON.stringify({status:"outside-window",providerRequests:0}));return;}
 // Reserve a new private output file before any provider work. An empty file
 // means the attempt did not produce a report; never assume it is safe to retry.
 const fd=openSync(privatePath(out),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{
  const {neon}=await import("@neondatabase/serverless"),{makeNeonStore}=await import("../backend/neon-store.mjs");
  const store=makeNeonStore(neon(env.DATABASE_URL));if(!await store.check())fail("scheduled_store_unavailable");
  const result=await runScheduledTick(raw,{env,store,persist:async report=>{writeFileSync(fd,sealScheduledReport(report,env.GATEWAY_SCHEDULE_REPORT_KEY));fsyncSync(fd);const dir=openSync(dirname(out),"r");try{fsyncSync(dir);}finally{closeSync(dir);}}});
  console.log(JSON.stringify({status:result.status,validation:"not-executed",delivery:"not-sent"}));
 }finally{closeSync(fd);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error("Scheduled tick refused or outcome uncertain; inspect private state before any new authorization. No automatic retry.");process.exitCode=1;});
