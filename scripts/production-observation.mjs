import {createHash} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";

export const ASSETS=["index.html","style.css","app.mjs","engine.mjs","orchestrator.mjs"];
export const digest=b=>createHash("sha256").update(b).digest("hex");
export async function probe({base,sha,manifest,fetcher=fetch,now=Date.now,latencyLimit=10000}){
 const origin=new URL(base);
 if(origin.protocol!=="https:" && origin.hostname!=="127.0.0.1")throw Error("HTTPS required");
 const checks=[];
 for(const path of ["upstream-release.json",...ASSETS,""]){
  const expected=path==="upstream-release.json"?digest(manifest):JSON.parse(manifest).assets[path||"index.html"];
  if(!/^[a-f0-9]{64}$/.test(expected||""))throw Error("Invalid asset hash");
  for(const variant of ["canonical","versioned"]){
   const url=new URL(path,base);
   if(variant==="versioned")url.searchParams.set("release",sha);
   const started=now();
   let status=null,match=false,error=null;
   try{
    const res=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(15000),credentials:"omit",...(variant==="versioned"?{cache:"no-store"}:{})});
    status=res.status;match=digest(Buffer.from(await res.arrayBuffer()))===expected;
   }catch{error="network-or-timeout";}
   const latencyMs=now()-started;
   checks.push({asset:path||"/",variant,status,match,latencyMs,error,passed:status===200&&match&&!error&&latencyMs<=latencyLimit});
  }
 }
 return {at:new Date(now()).toISOString(),checks,passed:checks.every(c=>c.passed)};
}
export async function observe(options,{interval=300000,samples=7,wait=sleep,clock=Date.now}={}){
 const results=[],started=clock();
 for(let i=0;i<samples;i++){if(i)await wait(Math.max(0,started+i*interval-clock()));results.push(await probe(options));}
 return {durationMs:clock()-started,samples:results,passed:results.every(r=>r.passed)};
}
async function main(){
 const sha=process.env.GITHUB_SHA;
 assert.match(sha||"",/^[a-f0-9]{40}$/);
 const manifest=await readFile("upstream-release.json","utf8");
 const result=await observe({base:"https://jbmeadows26.github.io/Model-Gateway/",sha,manifest});
 const report={schema:1,commit:sha,verifier:"GitHub Actions synthetic production probes",runId:process.env.GITHUB_RUN_ID,scope:"Static asset availability, response latency and cache consistency from one runner; not real-user telemetry or authenticated inference",...result};
 await writeFile("production-observation.json",JSON.stringify(report,null,2)+"\n");
 const checks=result.samples.flatMap(s=>s.checks),errors=checks.filter(c=>!c.passed).length;
 console.log(JSON.stringify({sha,samples:result.samples.length,checks:checks.length,errors,durationMs:result.durationMs,maxLatencyMs:Math.max(...checks.map(c=>c.latencyMs))}));
 if(!result.passed||result.durationMs<1800000)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
