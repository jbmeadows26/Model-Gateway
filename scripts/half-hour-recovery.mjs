// Deterministic remediation policy. No provider calls, credentials, deployments,
// code changes, PR execution or automatic merges. Only re-run an already failed
// exact-main hosted-release evidence workflow after a fresh independent pass.
import {pathToFileURL} from "node:url";
import {readFileSync} from "node:fs";
export function recoveryRun({runs,report,sha,event,repository,ref}){
 if(repository!=="jbmeadows26/Model-Gateway"||ref!=="refs/heads/main"||!["schedule","workflow_dispatch"].includes(event)||!(/^[a-f0-9]{40}$/).test(sha||""))return null;
 if(report?.schema!=="gateway.hosted-observation.v1"||report.commit!==sha||report.releaseVerified!==true||report.security?.passed!==true||report.health?.releaseMatch!==true)return null;
 if(!Array.isArray(runs))return null;
 // Only the most recent matching push run; never retry older attempts, a
 // cancelled run, a pending run, a PR run, or an unrelated workflow.
 const matching=runs.filter(r=>r?.head_sha===sha&&r.head_branch==="main"&&r.event==="push"&&r.path===".github/workflows/hosted-release-qa.yml");
 if(!matching.length)return null;
 const latest=[...matching].sort((a,b)=>Number(b.run_number)-Number(a.run_number))[0];
 if(latest.status!=="completed"||latest.conclusion!=="failure"||latest.run_attempt!==1||!Number.isSafeInteger(latest.id)||latest.id<1)return null;
 return latest.id;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [runPath,reportPath]=process.argv.slice(2);
 const runs=JSON.parse(readFileSync(runPath,"utf8")).workflow_runs;
 const report=JSON.parse(readFileSync(reportPath,"utf8"));
 const id=recoveryRun({runs,report,sha:process.env.GITHUB_SHA,event:process.env.GITHUB_EVENT_NAME,repository:process.env.GITHUB_REPOSITORY,ref:process.env.GITHUB_REF});
 if(id!==null)console.log(id);
}
