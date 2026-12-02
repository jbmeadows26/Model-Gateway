import {readFile,writeFile,realpath,stat} from "node:fs/promises";
import {resolve,relative,isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {route} from "../site/fact-check/engine.mjs";
import {orchestrate,MODES,handoff,inspect,normalizeWorkflow} from "../site/fact-check/orchestrator.mjs";
export function configuration(raw,env={}){
 if(!raw||typeof raw!=="object"||!["answer","fact-check",...MODES].includes(raw.mode)||typeof raw.prompt!=="string"||!raw.prompt.trim()||raw.prompt.length>12000)throw Error("Invalid task configuration");
 const models=raw.models??[];
 const workflow=raw.mode==="workflow"?normalizeWorkflow(raw.workflow):undefined;
 if(!Array.isArray(models)||models.some(x=>typeof x!=="string")||models.length>6||new Set(models).size!==models.length)throw Error("Invalid explicit model IDs");
 const local=["deliver","automate"].includes(raw.mode)||(raw.mode==="examine"&&!models.length);
 if(!local&&raw.allowHosted!==true)throw Error("Hosted processing requires allowHosted: true");
 if(!local&&inspect(raw.prompt).findings.some(f=>f.rule==="possible-secret"))throw Error("Possible credential in task; remove before hosted execution");
 if(env.GATEWAY_PUBLIC_ARTIFACT==="1"&&raw.allowArtifactPublication!==true)throw Error("Public artifact publication requires explicit approval");
 if(!local&&models.some(id=>!route(id)?.native))throw Error("Hosted tasks require approved exact native model IDs");
 if(!local&&workflow?.steps.some(s=>s.model!=="auto"&&!route(s.model)?.native))throw Error("Hosted workflows require approved exact native model IDs");
 return {local,config:{mode:raw.mode,prompt:raw.prompt,models,workflow,consent:raw.allowHosted===true,shareCandidate:raw.shareCandidate===true,query:raw.query,reviewer:raw.reviewer,target:raw.target,destination:raw.destination,key:"",session:{nativeOnly:true,allowTraining:false}}};
}
export async function execute(raw,env={},fetcher=fetch){
 const {local,config}=configuration(raw,env);
 if(!local)throw Error("Hosted CLI execution requires scripts/native-automation.mjs and scoped native approvals");
 const report=await orchestrate(config,fetcher);
 return report.schema==="model-gateway.task.v1"?handoff(report):report;
}
async function main(){
 const [input,output]=process.argv.slice(2);
 if(!input||!output||resolve(input)===resolve(output))throw Error("Usage: node scripts/gateway-task.mjs task.json report.json");
 const root=await realpath(process.cwd()),path=await realpath(input),rel=relative(root,path);
 if(rel.startsWith("..")||isAbsolute(rel))throw Error("Task must be inside the current workspace");
 if(process.env.GATEWAY_PUBLIC_ARTIFACT==="1"&&!rel.startsWith(".gateway/tasks/"))throw Error("Public automation tasks must be in .gateway/tasks/");
 if((await stat(path)).size>65536)throw Error("Task file too large");
 const report=await execute(JSON.parse(await readFile(path,"utf8")),process.env);
 await writeFile(output,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
 console.log("Report created; validation and delivery status are recorded in the report.");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error("Gateway task failed:",e.message);process.exitCode=1;});
