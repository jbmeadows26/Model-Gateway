// Native, scoped automation identity. No browser cookies, OpenRouter, or paid fallback.
import {readFile,writeFile,realpath,stat} from "node:fs/promises";
import {resolve,relative,isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {configuration} from "./gateway-task.mjs";
import {listApprovedText,runApprovedText} from "../backend/direct-service.mjs";
import {makeNeonStore} from "../backend/neon-store.mjs";
import {discoverProviders,run,rankModels,WIKI} from "../site/fact-check/engine.mjs";
import {orchestrate,MODES,handoff} from "../site/fact-check/orchestrator.mjs";
export async function executeNativeTask(raw,env={},store,fetcher=fetch,clock=Date.now){
 const {local,config}=configuration(raw,env);
 if(local)return handoff(await orchestrate(config,()=>{throw Error("local task must not contact network");}));
 if(env.GATEWAY_NATIVE_AUTOMATION_ENABLED!=="true"||!/^automation:[A-Za-z0-9_-]{1,64}$/.test(env.GATEWAY_NATIVE_AUTOMATION_SUBJECT||"")||typeof store?.create!=="function")throw Error("Scoped native automation and shared quota store required");
 const session={subject:env.GATEWAY_NATIVE_AUTOMATION_SUBJECT,expires:clock()+420000};
 const context={session,env,store,fetcher,clock};
 const inventory=listApprovedText(context);
 if(!inventory.enabled||!inventory.models.length)throw Error("No approved native automation models");
 const transport=async(url,opts={})=>{
  if(session.expires<=clock())return Response.json({error:"identity_required"},{status:401});
  if(url==="/api/gateway/native/models"&&!opts.method)return Response.json(listApprovedText(context));
  if(url==="/api/gateway/native/infer"&&opts.method==="POST"){
   try{return Response.json(await runApprovedText({...context,request:JSON.parse(opts.body)}));}
   catch(e){const codes={unexpected_reported_cost:502,model_identity_mismatch:502,quota_exhausted:429,gateway_quota_exhausted:429,account_daily_limit:429,account_policy_invalid:503,account_meter_unavailable:503,provider_unavailable:502};const code=Object.hasOwn(codes,e.code)?e.code:"native_execution_blocked";return Response.json({error:code},{status:codes[code]||403});}
  }
  // Independent evidence retrieval is allowed only for explicitly authorized fact-check tasks.
  if(raw.mode==="fact-check"&&typeof url==="string"&&url.startsWith(WIKI+"?")&&(!opts.method||opts.method==="GET"))return fetcher(url,{...opts,redirect:"error"});
  throw Error("Unexpected automation transport");
 };
 config.key="";config.session={native:true,nativeOnly:true,nativeLimits:Object.fromEntries(inventory.models.map(m=>["native::"+m.provider+"::"+m.model,m.maxOutputTokens]))};
 config.available=(await discoverProviders(config.session,transport)).models;
 if(!config.available.length)throw Error("No eligible native models");
 if(!config.models.length&&["answer","develop"].includes(config.mode))config.models=[rankModels(config.available,{role:config.mode==="develop"?"develop":"answer"})[0].id];
 const report=await (MODES.includes(config.mode)?orchestrate:run)(config,transport);
 return report.schema==="model-gateway.task.v1"?handoff(report):report;
}
async function main(){
 const [input,output]=process.argv.slice(2);
 if(!input||!output||resolve(input)===resolve(output))throw Error("Usage: node scripts/native-automation.mjs task.json report.json");
 const root=await realpath(process.cwd()),path=await realpath(input),rel=relative(root,path);
 if(rel.startsWith("..")||isAbsolute(rel)||!rel.startsWith(".gateway/tasks/")||(await stat(path)).size>65536)throw Error("Task must be a bounded file inside .gateway/tasks/");
 const raw=JSON.parse(await readFile(path,"utf8")),cfg=configuration(raw,process.env);
 let store;
 if(!cfg.local){
  if(!process.env.DATABASE_URL)throw Error("Shared quota database is required");
  const {neon}=await import("@neondatabase/serverless");
  store=makeNeonStore(neon(process.env.DATABASE_URL));
  if(!await store.check())throw Error("Quota database unavailable");
  await store.cleanup();
 }
 const report=await executeNativeTask(raw,process.env,store);
 await writeFile(output,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
 console.log("Native task report created; inspect recorded validation and delivery status.");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error("Native automation failed; check task approval, exact model configuration and shared quota store.");process.exitCode=1;});
