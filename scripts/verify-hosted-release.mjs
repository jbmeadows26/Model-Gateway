import {inspectSecurity} from "./inspect-hosted-security.mjs";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const digest=x=>createHash("sha256").update(x).digest("hex"),origin="https://elephantgateway.com";
const expectedAssets=["app.mjs","engine.mjs","index.html","orchestrator.mjs","style.css"];
async function bounded(r,limit){
 const reader=r.body?.getReader();if(!reader)throw Error("missing body");let n=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>limit)throw Error("body limit");chunks.push(Buffer.from(value));}return Buffer.concat(chunks);}
 finally{await reader.cancel().catch(()=>{});}
}
export async function inspectHosted({manifest,commit,fetcher=fetch,securityChecks=false}){
 if(!/^[a-f0-9]{40}$/.test(commit||"")||JSON.stringify(Object.keys(manifest.assets).sort())!==JSON.stringify(expectedAssets))throw Error("Exact release and assets required");
 const assets=await Promise.all(Object.entries(manifest.assets).map(async([name,expected])=>{
  if(!/^[a-f0-9]{64}$/.test(expected))throw Error("Invalid manifest");
  try{const r=await fetcher(origin+"/"+(name==="index.html"?"workspace":name)+"?release="+commit,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   return {name,status:r.status,match:r.ok&&digest(await bounded(r,2000000))===expected};}
  catch{return {name,status:null,match:false};}
 }));
 let entry=null;
 try{const r=await fetcher(origin+"/",{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(15000)}),target=new URL(r.headers.get("location"),origin);const landing=await fetcher(origin+"/marketing/",{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)}),body=(await bounded(landing,2000000)).toString("utf8");entry={redirect:r.status===307&&target.href===origin+"/marketing/",marketing:landing.ok&&body.includes("whole picture.")&&(/href=["\']\/workspace["\']/.test(body)||body.includes(origin+"/workspace"))};}catch{}
 let health=null;
 try{const r=await fetcher(origin+"/api/gateway/health",{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)}),h=JSON.parse((await bounded(r,16384)).toString("utf8"));
 health={http:r.status,status:h.status==="available"?"available":"unavailable",storage:h.storage==="available"?"available":"unavailable",identityConfigured:h.identityConfigured===true,nativeTextEnabled:h.nativeTextEnabled===true,nativeMediaEnabled:h.nativeMediaEnabled===true,accountLimitsEnabled:h.accountLimitsEnabled===true,billingEnabled:h.billingEnabled===true,releaseMatch:h.release===commit};}catch{}
 const security=securityChecks&&assets.every(x=>x.match)&&health?.http===200&&health?.releaseMatch===true?await inspectSecurity({identityConfigured:health.identityConfigured,fetcher}):null;
 return {security,schema:"gateway.hosted-observation.v1",commit,checkedAt:new Date().toISOString(),assets,health,entry,releaseVerified:entry?.redirect===true&&entry?.marketing===true&&assets.every(x=>x.match)&&health?.releaseMatch===true&&health?.status==="available"&&health?.storage==="available"&&health?.http===200&&(!securityChecks||security?.safe===true),liveInferenceVerified:false,commercialLaunchApproved:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const report=await inspectHosted({manifest:JSON.parse(await readFile("upstream-release.json","utf8")),commit:process.argv[2]||process.env.GITHUB_SHA,securityChecks:true});console.log(JSON.stringify(report,null,2));if(!report.releaseVerified)process.exitCode=1;
}
