// Explicit operator-only, one-role evaluation. Never runs automatically or publishes raw answers.
import {readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {CASES,SUITE_VERSION,evaluate} from "./evaluate-models.mjs";
import {listApprovedText,runApprovedText} from "../backend/direct-service.mjs";
import {summarizeAttempts} from "../backend/performance.mjs";
const terminalPolicy=new Set(["unexpected_reported_cost","model_identity_mismatch","reviewed_nonbillable_route_required","identity_required","gateway_quota_exhausted","account_daily_limit","quota_exhausted"]);
export async function runEvaluation(raw,{env={},store,fetcher=fetch,clock=Date.now}={}){
 const cases=CASES.filter(c=>c.role===raw?.role);
 if(!raw||Object.keys(raw).some(k=>!["provider","model","role","consent","maxAttempts","suite"].includes(k))||raw.suite!==SUITE_VERSION||raw.consent!==true||!cases.length||raw.maxAttempts!==cases.length||typeof raw.provider!=="string"||typeof raw.model!=="string")throw Error("Explicit exact-model benchmark and full role attempt budget required");
 if(env.GATEWAY_NATIVE_AUTOMATION_ENABLED!=="true"||env.GATEWAY_NATIVE_EVALUATION_ENABLED!=="true"||!/^automation:[A-Za-z0-9_-]{1,64}$/.test(env.GATEWAY_NATIVE_AUTOMATION_SUBJECT||"")||typeof store?.create!=="function")throw Error("Scoped benchmark authorization and quota store required");
 if(env.GATEWAY_PUBLIC_ARTIFACT==="1")throw Error("Benchmark reports are private; public publication disabled");
 const started=clock(),session={subject:env.GATEWAY_NATIVE_AUTOMATION_SUBJECT,expires:started+420000},ctx={session,env,store,fetcher,clock};
 const inventory=()=>listApprovedText(ctx).models.find(m=>m.provider===raw.provider&&m.model===raw.model);
 if(!inventory())throw Error("Exact benchmark model is not approved");
 const rows=[],attempts=[],responses=[];let stopReason=null;
 for(const c of cases){
  if(session.expires<=clock()||!inventory()){stopReason="authorization-expired";break;}
  const begin=clock();let status="unavailable",usage=null,reason=null;
  try{
   const m=inventory(),result=await runApprovedText({...ctx,request:{provider:raw.provider,model:raw.model,prompt:c.prompt,consent:true,maxOutputTokens:Math.min(128,m.maxOutputTokens)}});
   status=result.status==="answered"?"answered":"incomplete";usage=result.usage;
   if(status==="answered")responses.push({id:c.id,answer:result.answer});
  }catch(e){
   reason=terminalPolicy.has(e.code)?e.code:"uncertain_provider_outcome";
   status=terminalPolicy.has(e.code)?"unavailable":"uncertain";stopReason=reason;
  }
  const durationMs=Math.max(0,clock()-begin);
  attempts.push({model:"native::"+raw.provider+"::"+raw.model,status,usage,durationMs});
  rows.push({id:c.id,status,durationMs,...(reason?{reason}:{})});
  if(stopReason)break;
 }
 const scored=evaluate({provider:raw.provider,model:raw.model,suite:SUITE_VERSION,responses});
 return {schema:"gateway.native-evaluation.v1",suite:SUITE_VERSION,provider:raw.provider,model:raw.model,role:raw.role,startedAt:new Date(started).toISOString(),finishedAt:new Date(clock()).toISOString(),planned:cases.length,attempted:rows.length,score:scored.roles[raw.role],cases:rows,performance:summarizeAttempts(attempts),stopReason,provenance:"native-service-execution-requires-independent-review",liveVerified:false,routingAdmission:false,rawAnswersRetained:false,billingVerified:false};
}
async function main(){
 const [input,out]=process.argv.slice(2);
 if(!input||!out||resolve(input)===resolve(out)||!process.env.DATABASE_URL)throw Error("Usage: node scripts/run-model-evaluation.mjs private-config.json new-private-report.json");
 if(process.env.CI||process.env.GITHUB_ACTIONS)throw Error("Benchmark CLI is local operator only");
 const raw=await readFile(input,"utf8");if(Buffer.byteLength(raw)>16000)throw Error("Configuration too large");
 // Reserve a new private output path before any network request. An empty file signals an incomplete run.
 const {open}=await import("node:fs/promises"),file=await open(out,"wx",0o600);
 try{
  const {neon}=await import("@neondatabase/serverless"),{makeNeonStore}=await import("../backend/neon-store.mjs");
  const store=makeNeonStore(neon(process.env.DATABASE_URL));if(!await store.check())throw Error("Quota database unavailable");
  const report=await runEvaluation(JSON.parse(raw),{env:process.env,store});
  await file.writeFile(JSON.stringify(report,null,2)+"\n");await file.sync();
 }finally{await file.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error("Evaluation not completed; inspect the private report and operator authorization. Do not automatically retry.");process.exitCode=1;});
