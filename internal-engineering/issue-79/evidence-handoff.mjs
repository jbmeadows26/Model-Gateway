// EG79 isolated handoff of a genuine historical local model correction.
// Read-only GitHub evidence; no provider calls, no generated code executed unchecked.
// Never treat a successful historical coder or deterministic QA as independent review.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
const REPO='jbmeadows26/Model-Gateway',RUN=48245295379,JOB=148102154138,FAILED_REVIEW=148102154520;
const HEAD='b4c4b3f37fbd4b4789f05b0171df8dfdc154d647',BASE='6b1b14820d6fd706a9e28d3000085b23a4cd3fde';
const MODEL='onnx-community/Qwen2.5-Coder-1.5B-Instruct',REV='774cc908b6c2be23bc4e8d4e401e4f8b8fba7daf';
const TARGET='.engineering/control-plane/stage-evidence-review.mjs',EXPECTED='011ba56ee73a3fbfedb1c9a99c35c21cf97a5ef40ce4bdbb109bbeabd57c0b7d';
const sha=s=>createHash('sha256').update(s).digest('hex');
const token=process.env.GH_TOKEN;assert(token,'Read-only Actions token required');
const api=async path=>{
 const r=await fetch('https://api.github.com/repos/'+REPO+path,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},redirect:'manual',signal:AbortSignal.timeout(20000)});
 assert(r.ok,'GitHub evidence request failed: '+r.status);return r.json();
};
const logs=async job=>{
 const r=await fetch('https://api.github.com/repos/'+REPO+'/actions/jobs/'+job+'/logs',{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},redirect:'manual',signal:AbortSignal.timeout(20000)});
 assert.equal(r.status,302);const u=new URL(r.headers.get('location'));assert.equal(u.protocol,'https:');assert(!u.username&&!u.password);
 // Never forward credentials to the signed archive endpoint.
 const b=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(30000)});assert(b.ok,'Job log unavailable');const text=await b.text();assert(text.length<20000000);return text;
};
const [run,job,review]=await Promise.all([api('/actions/runs/'+RUN),api('/actions/jobs/'+JOB),api('/actions/jobs/'+FAILED_REVIEW)]);
assert.equal(run.head_sha,HEAD);assert.equal(job.run_id,RUN);assert.equal(job.head_sha,HEAD);assert.equal(job.conclusion,'success');assert.equal(job.name,'cpu-coder-native');
assert.equal(review.run_id,RUN);assert.equal(review.head_sha,HEAD);assert.equal(review.conclusion,'failure');assert.equal(review.name,'cpu-reviewer-native');
const log=await logs(JOB);
function receipt(marker){const rows=log.split(/\r?\n/).filter(l=>l.includes(marker));assert.equal(rows.length,1,'Missing or ambiguous native receipt');return JSON.parse(rows[0].slice(rows[0].indexOf(marker)+marker.length));}
const e=receipt('CPU CODING EVIDENCE: '),v=receipt('LARGER CPU CANDIDATE VERIFIED: ');
assert.equal(e.sha,HEAD);assert.equal(e.model,MODEL);assert.equal(e.revision,REV);assert.equal(e.network,'docker-none');assert.deepEqual(e.outbound,[]);assert.equal(e.passed,true);assert.equal(e.independentReview,false);assert.equal(e.productionApproved,false);
assert.equal(e.cases.length,10);assert(e.cases.every(c=>c.correct===true));assert.equal(new Set(e.cases.map(c=>c.id)).size,10);
const row=e.cases.find(c=>c.id==='eg94-nonblank-evidence-text');assert(row);
assert.equal(v.tests,'9/9');assert.equal(v.candidateSha256,EXPECTED);assert.equal(v.independentReviewRequired,true);assert.equal(v.repositoryWrites,0);
const source=row.answer.match(/^\x60\x60\x60javascript\r?\n([\s\S]*?)\r?\n\x60\x60\x60$/);
assert(source&&source[1]===v.candidate&&source[1]===row.verdict.code);
assert.match(source[1],/^function validText\(value\) \{\n  return typeof value === 'string' && value\.length <= 400 && value\.trim\(\)\.length > 0;\n\}$/);
const dir=resolve(process.argv[2]||'handoff-baseline'),output=resolve('eg79-handoff-evidence');
const git=(...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim();
assert.equal(git('rev-parse','HEAD'),BASE);assert.equal(git('status','--porcelain'),'');
const original=readFileSync(join(dir,TARGET),'utf8'),anchor="typeof x.premise==='string'&&typeof x.hypothesis==='string'&&x.premise.length<=400&&x.hypothesis.length<=400";
assert.equal(original.split(anchor).length,2);assert.equal(original.split('const cases=JSON.parse').length,2);
const candidate=original.replace(anchor,'validText(x.premise)&&validText(x.hypothesis)').replace('const cases=JSON.parse','\n'+source[1]+'\nconst cases=JSON.parse');
assert.equal(sha(candidate),EXPECTED);
const temp=mkdtempSync(join(tmpdir(),'eg79-worktree-'));
const report={schema:'eg79.isolated-handoff.v1',sourceRun:RUN,sourceJob:JOB,sourceHead:HEAD,model:MODEL,revision:REV,nativeEvidence:true,historicalReplay:true,newInference:false,originalSha256:sha(original),candidateSha256:sha(candidate),baseline:BASE,review:{status:'blocked',job:FAILED_REVIEW,conclusion:'failure',independentApproval:false},additionalInferenceSpend:0,productionWrite:false,handoffAccepted:false};
function runStager(path,text){
 const harness=join(temp,'harness.mjs'),cases=join(temp,'cases.json');
 writeFileSync(harness,'const types={};\nconst test= evidence.cases.length===6&&true;\n');
 writeFileSync(cases,JSON.stringify(Array.from({length:8},(_,i)=>({id:'actual-'+i,premise:i===0?text:'Observed behavior',hypothesis:'A claim',expected:1}))));
 const r=spawnSync(process.execPath,[path,harness,cases],{encoding:'utf8',timeout:10000});
 assert.equal(r.error,undefined);assert.equal(r.signal,null);return r.status;
}
try{
 const work=join(temp,'candidate');git('worktree','add','--detach',work,BASE);
 try{
  const target=join(work,TARGET);
  assert.equal(runStager(target,'   '),0,'Original defect not reproduced');
  writeFileSync(target,candidate);assert.equal(sha(readFileSync(target)),EXPECTED);
  const checks=[];
  for(const x of ['', '   ', '\t\n','x'.repeat(401),null,123]){assert.notEqual(runStager(target,x),0);checks.push('reject-invalid');}
  for(const x of ['observed','x'.repeat(400),'  meaningful  ']){assert.equal(runStager(target,x),0);checks.push('accept-valid');}
  const diff=execFileSync('git',['-C',work,'diff','--',TARGET],{encoding:'utf8'});
  assert(diff.length>0&&diff.length<8192);
  const changed=execFileSync('git',['-C',work,'diff','--name-only'],{encoding:'utf8'}).trim();assert.equal(changed,TARGET);
  mkdirSync(output,{recursive:false});writeFileSync(join(output,'candidate.patch'),diff);
  report.tests=checks.length;report.patchSha256=sha(diff);report.status='candidate-staged-review-required';report.repositoryWrites=0;
  writeFileSync(join(output,'handoff.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
 }finally{git('worktree','remove','--force',work);}
 assert.equal(git('status','--porcelain'),'');
}finally{rmSync(temp,{recursive:true,force:true});}
