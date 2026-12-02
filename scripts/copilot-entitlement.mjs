// Local-only read-only Copilot SDK entitlement probe. No session creation,
// prompt, inference, tool execution, billing activation or ambient auth.
import {pathToFileURL} from "node:url";
const modelId=s=>typeof s==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/.test(s);
const num=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0?n:null;
const quota=q=>({entitlementRequests:q?.entitlementRequests===-1?-1:num(q?.entitlementRequests),usedRequests:num(q?.usedRequests),remainingPercentage:num(q?.remainingPercentage)!==null&&q.remainingPercentage<=100?q.remainingPercentage:null});
const base={schema:"gateway.copilot-entitlement.v1",provider:"github-copilot",inferenceAuthorized:false,liveInferenceVerified:false,providerHardCapVerified:false,commercialLaunchApproved:false};
const denied=status=>({...base,status,models:[],quota:{}});
export async function inspectCopilot({token,consent,createClient}){
 // Deliberately exclude PATs, installation tokens, Actions tokens and
 // implicit CLI credentials. Only separately delegated OAuth user tokens.
 if(consent!==true||typeof token!=="string"||!/^gh[ou]_[A-Za-z0-9_]{20,500}$/.test(token)||typeof createClient!=="function")return denied("delegated-authorization-required");
 let client,result=denied("sdk-unavailable");
 try{
  client=await createClient({gitHubToken:token,useLoggedInUser:false});
  await client.start();
  const auth=await client.getAuthStatus();
  if(auth?.isAuthenticated!==true)result=denied("account-not-authorized");
  else{
   const [catalog,entitlement]=await Promise.all([client.rpc.models.list({}),client.rpc.account.getQuota({})]);
   if(!Array.isArray(catalog?.models)||catalog.models.length>1000||!entitlement?.quotaSnapshots||typeof entitlement.quotaSnapshots!=="object"||Array.isArray(entitlement.quotaSnapshots))throw Error("Invalid metadata");
   const models=[],seen=new Set();
   for(const m of catalog.models){
    if(!modelId(m?.id)||seen.has(m.id))continue;
    seen.add(m.id);
    const p=m.billing?.tokenPrices;
    models.push({id:m.id,billing:p?{inputPrice:num(p.inputPrice),outputPrice:num(p.outputPrice),batchSize:num(p.batchSize)>0?p.batchSize:null,multiplier:num(m.billing?.multiplier)}:null});
   }
   const snapshots={};
   for(const name of ["premium_interactions","chat","completions"])if(Object.hasOwn(entitlement.quotaSnapshots,name))snapshots[name]=quota(entitlement.quotaSnapshots[name]);
   result={...base,status:"account-metadata-observed",models,quota:snapshots};
  }
 }catch{result=denied("sdk-or-account-metadata-unavailable");}
 finally{
  if(client){try{const errors=await client.stop();if(Array.isArray(errors)&&errors.length)result=denied("sdk-cleanup-unconfirmed");}catch{result=denied("sdk-cleanup-unconfirmed");}}
 }
 return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 // The CLI never runs in CI or installs the SDK. An operator must first
 // review/install a pinned official SDK locally and obtain delegated OAuth.
 let report;
 if(process.env.CI||process.env.GITHUB_ACTIONS||process.argv.length!==3||process.argv[2]!=="--read-only-consent")report=denied("local-explicit-consent-required");
 else report=await inspectCopilot({token:process.env.GATEWAY_COPILOT_DELEGATED_TOKEN,consent:true,createClient:async options=>{
  const {CopilotClient}=await import("@github/copilot-sdk");
  return new CopilotClient(options);
 }});
 console.log(JSON.stringify(report,null,2));
 if(report.status!=="account-metadata-observed")process.exitCode=1;
}
