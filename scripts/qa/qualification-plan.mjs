import {readFileSync,appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const exactSha=s=>typeof s==='string'&&/^[0-9a-f]{40}$/.test(s);
export function matchesPath(path,pattern){return pattern.endsWith('/**')?path.startsWith(pattern.slice(0,-2)):path===pattern;}
export function changedInputs(changes,key,registry){
 const own=registry.candidates[key];if(!own)throw Error('Unknown candidate');
 const foreign=Object.entries(registry.candidates).filter(([k])=>k!==key).flatMap(([,v])=>v.paths);
 // Own paths take precedence over foreign scopes (e.g. Kokoro's Whisper dependency).
 // Unknown/shared files always invalidate. Only explicitly scoped independent candidate files
 // and the evidence-only append log are eligible to be ignored.
 return changes.filter(p=>own.paths.some(x=>matchesPath(p,x))||
   (p!=='docs/qa/new-model-commercial-use-preflight.md'&&!foreign.some(x=>matchesPath(p,x))));
}
export function fullNativeRun(jobs,config){
 if(!Array.isArray(jobs)||!config.jobs.length)return false;
 return config.jobs.every(name=>{
  const found=jobs.filter(j=>j.name===name);
  return found.length===1&&found[0].status==='completed'&&found[0].conclusion==='success'&&
   found[0].steps?.some(s=>s.name===config.step&&s.status==='completed'&&s.conclusion==='success');
 });
}
export function reusableRun(run,{head,repo,branch,now,maxAgeHours}){
 const finished=Date.parse(run.updated_at);
 return run.event==='pull_request'&&run.status==='completed'&&run.conclusion==='success'&&
  exactSha(run.head_sha)&&run.head_sha!==head&&run.head_branch===branch&&
  run.head_repository?.full_name===repo&&run.repository?.full_name===repo&&
  Number.isFinite(finished)&&finished<=now&&now-finished<=maxAgeHours*3600000&&
  Number.isSafeInteger(run.id)&&run.id>0&&Number.isSafeInteger(run.run_attempt)&&run.run_attempt>0;
}
function git(args){return execFileSync('git',args,{encoding:'utf8',maxBuffer:32*1024*1024,timeout:30000});}
export async function decide({key,registry,env=process.env,fetcher=fetch,now=Date.now()}){
 const full=reason=>({execute:true,reason});
 const cfg=registry.candidates[key];if(!cfg)return full('Unknown candidate');
 if(env.GITHUB_EVENT_NAME!=='pull_request')return full('Explicit or release qualification: run all applicable fixtures');
 const event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8')),pr=event.pull_request,repo=env.GITHUB_REPOSITORY,head=env.QA_HEAD_SHA;
 if(!pr?.draft||pr.head?.repo?.full_name!==repo||pr.head?.sha!==head||!exactSha(head)||git(['rev-parse','HEAD']).trim()!==head)return full('Not a same-repository draft at the exact checked-out revision');
 if(!env.GITHUB_TOKEN||!env.GITHUB_API_URL)return full('Evidence API unavailable');
 if(!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo))return full('Invalid repository');
 const api=async suffix=>{const r=await fetcher(env.GITHUB_API_URL+'/repos/'+repo+suffix,{headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Evidence API HTTP '+r.status);return r.json();};
 const data=await api('/actions/workflows/'+encodeURIComponent(key+'.yml')+'/runs?event=pull_request&status=success&branch='+encodeURIComponent(pr.head.ref)+'&per_page=50');
 for(const run of data.workflow_runs??[]){
  if(!reusableRun(run,{head,repo,branch:pr.head.ref,now,maxAgeHours:registry.maxEvidenceAgeHours}))continue;
  try{git(['merge-base','--is-ancestor',run.head_sha,head]);}catch{continue;}
  const paths=git(['diff','--no-renames','--name-only','-z',run.head_sha,head]).split('\0').filter(Boolean);
  if(changedInputs(paths,key,registry).length)continue;
  // A skipped/reused result is never a source of new evidence. Exact native jobs
  // and original inference steps must have actually completed successfully.
  const j=await api('/actions/runs/'+run.id+'/attempts/'+run.run_attempt+'/jobs?per_page=100');
  if(j.total_count>100||!fullNativeRun(j.jobs,cfg))continue;
  return {execute:false,reason:'Unchanged isolated inputs; prior native run verified',sourceCommit:run.head_sha,sourceRun:run.id,sourceAttempt:run.run_attempt,sourceUpdatedAt:run.updated_at,head,changedPaths:paths};
 }
 return full('No recent successful native run with identical relevant inputs');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let plan;const key=process.argv[2];
 try{const registry=JSON.parse(readFileSync('governance/isolated-qualification.json','utf8'));plan=await decide({key,registry});}catch(e){plan={execute:true,reason:'Preflight unavailable: '+String(e.message).slice(0,300)};}
 console.log(JSON.stringify({candidate:key,...plan},null,2));
 appendFileSync(process.env.GITHUB_OUTPUT,'execute='+String(plan.execute)+'\n');
 appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### Isolated qualification: '+key+'\n\n'+(plan.execute?'**Execute native fixtures.**':'**Reuse prior isolated evidence — no new inference performed.**')+'\n\n'+plan.reason+'\n\n'+(plan.sourceRun?'Source: '+process.env.GITHUB_SERVER_URL+'/'+process.env.GITHUB_REPOSITORY+'/actions/runs/'+plan.sourceRun+' (attempt '+plan.sourceAttempt+', commit '+plan.sourceCommit+').\n\nCurrent head: '+plan.head+'\n\n':'')+'This is not production or physical-device certification.\n');
}
