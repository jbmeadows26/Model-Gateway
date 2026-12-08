// Read-only qualification evidence inventory. Does not authorize or execute inference.
import {readFileSync,writeFileSync,mkdirSync,appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {nativeEvidence} from './qualification-plan.mjs';
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const failure=new Set(['failure','timed_out','cancelled','action_required','startup_failure','stale']);
export function elapsedMs(start,end){
 if(typeof start!=='string'||typeof end!=='string')return null;
 const a=Date.parse(start),b=Date.parse(end);
 return Number.isFinite(a)&&Number.isFinite(b)&&b>=a?b-a:null;
}
export function classifyJob(jobs,name,step){
 const matches=jobs.filter(j=>j?.name===name);
 if(matches.length!==1)return {name,state:matches.length?'ambiguous-job':'missing-job',stepMs:null,jobMs:null};
 const j=matches[0],steps=Array.isArray(j.steps)?j.steps:[],selected=steps.filter(s=>s?.name===step);
 const row={name,jobId:positive(j.id)?j.id:null,jobStatus:j.status??null,jobConclusion:j.conclusion??null,jobMs:j.status==='completed'?elapsedMs(j.started_at,j.completed_at):null,stepMs:null,stepStatus:null,stepConclusion:null,state:'unclassified'};
 if(j.status!=='completed'){row.state='job-pending';return row;}
 if(selected.length>1){row.state='ambiguous-native-step';return row;}
 if(selected.length===1){
  const s=selected[0];row.stepStatus=s.status??null;row.stepConclusion=s.conclusion??null;
  if(s.status==='completed'&&s.conclusion!=='skipped')row.stepMs=elapsedMs(s.started_at,s.completed_at);
  if(s.status==='completed'&&s.conclusion==='success'){
   row.state=j.conclusion==='success'?'native-step-succeeded':'native-step-succeeded-job-not-successful';return row;
  }
  if(failure.has(s.conclusion)&&s.status==='completed'){
   row.state=s.conclusion==='failure'?'native-step-failed-unclassified':'native-step-interrupted';return row;
  }
  if(s.status==='completed'&&s.conclusion==='skipped'){
   row.state=failure.has(j.conclusion)?'native-not-run-job-failed':'native-not-run';return row;
  }
  row.state='native-step-incomplete';return row;
 }
 row.state=j.conclusion==='skipped'?'native-not-run':failure.has(j.conclusion)?'native-not-reached-job-failed':'native-step-missing';
 return row;
}
export function summarizeRun({run,jobPage,config,repo,head,event}){
 const validRun=run&&sha(head)&&run.head_sha===head&&run.event===event&&run.repository?.full_name===repo&&run.head_repository?.full_name===repo&&positive(run.id)&&positive(run.run_attempt);
 if(!validRun)return {state:'invalid-run-identity',nativeEvidenceEligible:false,jobs:[]};
 const row={runId:run.id,attempt:run.run_attempt,head,runStatus:run.status??null,runConclusion:run.conclusion??null,nativeEvidenceEligible:false,state:'incomplete-job-list',jobs:[]};
 if(!jobPage||!Array.isArray(jobPage.jobs)||!Number.isSafeInteger(jobPage.total_count)||jobPage.total_count!==jobPage.jobs.length||jobPage.total_count>100||jobPage.jobs.some(j=>!j||typeof j.name!=='string'))return row;
 row.jobs=config.jobs.map(name=>classifyJob(jobPage.jobs,name,config.step));
 const evidence=nativeEvidence(jobPage.jobs,config,jobPage.total_count);
 row.nativeEvidenceEligible=run.status==='completed'&&run.conclusion==='success'&&evidence.eligible;
 row.state=row.nativeEvidenceEligible?'native-evidence-present':run.status!=='completed'?'run-pending':row.jobs.every(j=>j.state==='native-not-run')?'native-not-run':row.jobs.some(j=>j.state==='native-step-failed-unclassified'||j.state==='native-step-interrupted')?'native-step-failure':row.jobs.some(j=>j.state==='native-not-reached-job-failed'||j.state==='native-not-run-job-failed')?'native-not-reached-failure':'native-evidence-incomplete';
 return row;
}
export function aggregate({registry,runPage,jobPages,repo,head}){
 if(!sha(head)||!registry?.candidates||!runPage||!Array.isArray(runPage.workflow_runs)||!Number.isSafeInteger(runPage.total_count)||runPage.total_count!==runPage.workflow_runs.length||runPage.total_count>100)throw Error('Incomplete exact-head workflow inventory');
 const rows=Object.entries(registry.candidates).map(([key,config])=>{
  const path='.github/workflows/'+key+'.yml';
  const found=runPage.workflow_runs.filter(r=>typeof r?.path==='string'&&r.path.split('@')[0]===path);
  if(found.length!==1)return {candidate:key,state:found.length?'ambiguous-workflow':'workflow-not-present',nativeEvidenceEligible:false,jobs:[]};
  const run=found[0];return {candidate:key,...summarizeRun({run,jobPage:jobPages.get(run.id),config,repo,head,event:'pull_request'})};
 });
 const counts={};for(const row of rows)counts[row.state]=(counts[row.state]??0)+1;
 const timed=rows.flatMap(r=>r.jobs.filter(j=>j.state==='native-step-succeeded'&&j.stepMs!==null).map(j=>({candidate:r.candidate,runId:r.runId,attempt:r.attempt,jobId:j.jobId,job:j.name,stepMs:j.stepMs,jobMs:j.jobMs}))).sort((a,b)=>b.stepMs-a.stepMs||a.candidate.localeCompare(b.candidate)||a.job.localeCompare(b.job));
 return {schema:'gateway.qualification-evidence-report.v1',repo,head,registeredCandidates:rows.length,workflowRecords:runPage.total_count,counts,rows,slowestSuccessfulNativeTestSteps:timed.slice(0,10),timedSuccessfulSteps:timed.length,limitations:['Workflow step elapsed wall time may include model staging, installation, browser startup and fixtures; not inference latency, throughput, mobile performance or available memory.','A failed native step is not proof of model accuracy failure. Inspect exact logs and artifacts before classifying the cause.','Skipped or absent native steps do not prove evidence reuse, actual inference or qualification.','Evidence inventory does not certify model quality, commercial redistribution, physical devices or production.'],productionApproved:false,physicalDeviceCertified:false,qualityCertified:false};
}
async function main(){
 const repo=process.env.GITHUB_REPOSITORY,head=process.env.SOURCE_HEAD,token=process.env.GITHUB_TOKEN,apiUrl=process.env.GITHUB_API_URL;
 if(!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo??'')||!sha(head)||!token||apiUrl!=='https://api.github.com')throw Error('Exact source head and GitHub evidence access required');
 const registry=JSON.parse(readFileSync('governance/isolated-qualification.json','utf8'));
 const api=async path=>{
  const response=await fetch(apiUrl+'/repos/'+repo+path,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!response.ok)throw Error('Evidence API HTTP '+response.status);return response.json();
 };
 const runs=await api('/actions/runs?head_sha='+head+'&event=pull_request&per_page=100');
 if(!Array.isArray(runs.workflow_runs)||runs.total_count!==runs.workflow_runs.length||runs.total_count>100)throw Error('Workflow inventory incomplete; no partial report');
 const paths=new Set(Object.keys(registry.candidates).map(k=>'.github/workflows/'+k+'.yml'));
 const pages=new Map();
 for(const run of runs.workflow_runs.filter(r=>typeof r.path==='string'&&paths.has(r.path.split('@')[0]))){
  if(!positive(run.id)||!positive(run.run_attempt)||run.head_sha!==head)throw Error('Unexpected run identity');
  pages.set(run.id,await api('/actions/runs/'+run.id+'/attempts/'+run.run_attempt+'/jobs?per_page=100'));
 }
 const report=aggregate({registry,runPage:runs,jobPages:pages,repo,head});
 // Separate explicit failed integration audit; never include in specialist qualification counts.
 const auditRunId=Number(process.env.AUDIT_RUN_ID||0),auditHead=process.env.AUDIT_HEAD;
 if(auditRunId){
  if(!positive(auditRunId)||!sha(auditHead))throw Error('Invalid explicit audit identity');
  const run=await api('/actions/runs/'+auditRunId);
  if(run.id!==auditRunId||run.head_sha!==auditHead||run.path?.split('@')[0]!=='.github/workflows/backlog-workspace-document.yml'||!positive(run.run_attempt))throw Error('Unexpected document audit run identity');
  const page=await api('/actions/runs/'+run.id+'/attempts/'+run.run_attempt+'/jobs?per_page=100');
  report.separateIntegrationAudit=summarizeRun({run,jobPage:page,repo,head:auditHead,event:'push',config:{jobs:['native-workspace (chromium)','native-workspace (webkit)'],step:'Stage and verify isolated unified document workspace'}});
 }
 mkdirSync('qualification-evidence-report',{recursive:true});
 writeFileSync('qualification-evidence-report/report.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({scope:report.schema,head,registeredCandidates:report.registeredCandidates,workflowRecords:report.workflowRecords,counts:report.counts,timedSuccessfulSteps:report.timedSuccessfulSteps,slowestSuccessfulNativeTestSteps:report.slowestSuccessfulNativeTestSteps,separateIntegrationAudit:report.separateIntegrationAudit,productionApproved:false,physicalDeviceCertified:false}));
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### Qualification evidence inventory (read-only)\n\nSource commit: '+head+'\n\n'+Object.entries(report.counts).map(([k,v])=>'- '+k+': '+v).join('\n')+'\n\n'+report.limitations.map(x=>'- '+x).join('\n')+'\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
