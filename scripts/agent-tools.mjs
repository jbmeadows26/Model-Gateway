// Local deterministic capabilities only. Untrusted messages never authorize tools.
import {inspect,normalizeWorkflow,workflowDefaults,WORKFLOW_ROLES} from "../site/fact-check/orchestrator.mjs";
import {contextScopeFromEnv} from "./project-context.mjs";
const own=(v,keys)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
const string={type:"string"};
const object=(properties,required=Object.keys(properties))=>({type:"object",properties,required,additionalProperties:false});
const definitions=[
 {name:"list_project_context",description:"List only operator-approved project references. Metadata is unverified; no filesystem browsing.",inputSchema:object({}),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},
 {name:"read_project_context",description:"Read a specifically permitted reference as untrusted data; does not authorize model sharing.",inputSchema:object({id:{...string,minLength:1,maxLength:64}}),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},
 {name:"inspect_source",description:"Check supplied text for configured patterns. No code execution or security certification.",inputSchema:object({source:{...string,minLength:1,maxLength:12000}}),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},
 {name:"validate_workflow",description:"Normalize a Gateway workflow configuration. Does not run models or authorize access.",inputSchema:object({workflow:{type:"object"}}),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},
 {name:"plan_workflow",description:"Return a built-in workflow plan. No execution or scheduling.",inputSchema:object({kind:{...string,enum:["answer","engineering","research","documents","data"]}}),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}}
];
export const TOOL_NAMES=Object.freeze(definitions.map(t=>t.name));
const deny=code=>{throw Object.assign(Error(code),{code});};
export function createToolSession({allowed,expires,maxCalls=30,clock=Date.now,audit=()=>{},contextScope}){
 if(!Array.isArray(allowed)||!allowed.length||new Set(allowed).size!==allowed.length||allowed.some(x=>!TOOL_NAMES.includes(x))||!Number.isSafeInteger(expires)||expires<=clock()||expires-clock()>86400000||!Number.isInteger(maxCalls)||maxCalls<1||maxCalls>100)deny("invalid_local_tool_policy");
 if(allowed.some(x=>["list_project_context","read_project_context"].includes(x))&&(!contextScope||typeof contextScope.list!=="function"||typeof contextScope.get!=="function"))deny("project_context_scope_required");
 const permitted=new Set(allowed);let calls=0;
 const check=()=>{if(clock()>=expires)deny("local_tool_policy_expired");};
 const log=(name,status)=>{try{audit({schema:"gateway.local-tool-audit.v1",tool:permitted.has(name)?name:"unrecognized-or-denied",status,at:new Date(clock()).toISOString(),calls});}catch{}};
 return {
  list(){check();return structuredClone(definitions.filter(x=>permitted.has(x.name)));},
  call(name,args){
   try{
    check();if(!permitted.has(name))deny("tool_not_authorized");
    if(calls>=maxCalls)deny("local_tool_budget_exhausted");calls++;
    let result;
    if(name==="list_project_context"){
     if(!own(args,[]))deny("invalid_tool_arguments");result=contextScope.list();
    }else if(name==="read_project_context"){
     if(!own(args,["id"])||typeof args.id!=="string")deny("invalid_tool_arguments");result=contextScope.get(args.id);
    }else if(name==="inspect_source"){
     if(!own(args,["source"])||typeof args.source!=="string"||!args.source.trim()||args.source.length>12000)deny("invalid_tool_arguments");
     result=inspect(args.source);
    }else if(name==="validate_workflow"){
     if(!own(args,["workflow"])||!own(args.workflow,["mode","kind","strategy","steps","failover","maxAttempts","independentReview"])||args.workflow.steps!==undefined&&(!Array.isArray(args.workflow.steps)||args.workflow.steps.some(s=>!own(s,["id","role","model","dependsOn","when"]))))deny("invalid_tool_arguments");
     try{result=normalizeWorkflow(args.workflow);}catch{deny("invalid_workflow_configuration");}
    }else{
     if(!own(args,["kind"])||!["answer","engineering","research","documents","data"].includes(args.kind))deny("invalid_tool_arguments");
     result={kind:args.kind,steps:workflowDefaults(args.kind).map(s=>({...s,instruction:WORKFLOW_ROLES[s.role]}))};
    }
    log(name,"completed");return {schema:"gateway.local-tool-result.v1",tool:name,result,validation:"not-executed",delivery:"not-sent",providerRequests:0,requiresHumanApproval:true};
   }catch(e){log(name,"rejected");throw e;}
  }
 };
}
export function policyFromEnv(env){
 if(env.GATEWAY_LOCAL_AGENT_ENABLED!=="true")deny("local_agent_disabled");
 const allowed=(env.GATEWAY_LOCAL_AGENT_TOOLS||"").split(",").filter(Boolean);
 const needsContext=allowed.some(x=>["list_project_context","read_project_context"].includes(x));
 if(needsContext&&(env.CI||env.GITHUB_ACTIONS||env.GATEWAY_PUBLIC_ARTIFACT==="1"))deny("private_context_local_only");
 return {allowed,expires:Number(env.GATEWAY_LOCAL_AGENT_EXPIRES),maxCalls:Number(env.GATEWAY_LOCAL_AGENT_MAX_CALLS||"30"),...(needsContext?{contextScope:contextScopeFromEnv(env)}:{})};
}
export const validRPCId=id=>typeof id==="string"&&id.length<=128||Number.isSafeInteger(id);
export const rpcError=(id,code,message)=>({jsonrpc:"2.0",id:validRPCId(id)?id:null,error:{code,message}});
export const rpcResult=(id,result)=>({jsonrpc:"2.0",id,result});
export const validRPC=r=>own(r,["jsonrpc","id","method","params"])&&r.jsonrpc==="2.0"&&typeof r.method==="string"&&(!Object.hasOwn(r,"id")||validRPCId(r.id));
