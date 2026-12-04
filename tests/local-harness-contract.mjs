import {mkdir,writeFile,rename} from 'node:fs/promises';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
export function classifyExecution(snapshot){
 const state=snapshot?.state??null;
 if(state===null||state==='running')return {terminal:false,state};
 if(state==='succeeded'&&snapshot.status==='Local response received; quality not certified.'&&!snapshot.failure)return {terminal:true,state:'succeeded'};
 if(state==='failed'||state==='cancelled')return {terminal:true,state,failure:snapshot.failure??null};
 return {terminal:true,state:'invalid',failure:{message:'Inconsistent execution state: '+String(state)}};
}
export async function waitForExecution({read,now=()=>performance.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),timeoutMs,pollMs=100}){
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0||!Number.isFinite(pollMs)||pollMs<=0)throw Error('Invalid execution deadline');
 const start=now();
 while(true){
  const remaining=timeoutMs-(now()-start);
  if(remaining<=0)return {terminal:true,state:'timeout',failure:{message:'Execution deadline exceeded'}};
  const snapshot=await read(Math.min(remaining,5000));
  if(now()-start>=timeoutMs)return {terminal:true,state:'timeout',failure:{message:'Execution deadline exceeded'}};
  const outcome=classifyExecution(snapshot);if(outcome.terminal)return outcome;
  const left=timeoutMs-(now()-start);if(left>0)await sleep(Math.min(pollMs,left));
 }
}
export function checkTermination(m){
 const t=m?.termination,arrays=[t?.generationEos,t?.modelEos,t?.tokenizerEos],eos=arrays.find(a=>Array.isArray(a)&&a.length>0);
 const evidenceComplete=!!t&&Number.isSafeInteger(t.lastTokenId)&&t.lastTokenId>=0&&arrays.every(a=>Array.isArray(a)&&a.every(v=>Number.isSafeInteger(v)&&v>=0))&&!!eos&&typeof t.observedEos==='boolean'&&['configured-eos-observed','budget-exhausted','unknown-early-stop'].includes(t.classification);
 return {evidenceComplete,accepted:evidenceComplete&&t.classification==='configured-eos-observed'&&t.observedEos===true&&eos.includes(t.lastTokenId)&&m.tokenLimitReached===false};
}
export function evaluatePerformance(samples,thresholds){
 const results=samples.map(metrics=>({metrics,passed:!!metrics&&['loadMs','ttftMs','decodeTokensPerSecond','totalMs','generatedTokens'].every(k=>Number.isFinite(metrics[k])&&metrics[k]>=0)&&metrics.loadMs<=thresholds.loadMsMax&&metrics.ttftMs<=thresholds.ttftMsMax&&metrics.generatedTokens>=thresholds.minGeneratedTokens&&metrics.decodeTokensPerSecond>=thresholds.decodeTokensPerSecondMin&&metrics.totalMs<=thresholds.totalMsMax}));
 return {thresholds,results,passed:results.length===2&&results.every(r=>r.passed)};
}
export function stageOutcome({jobConclusion,executionConclusion,required=true}){
 if(jobConclusion==='cancelled'||executionConclusion==='cancelled')return {state:'cancelled',accepted:false,required};
 if(jobConclusion==='failure'||executionConclusion==='failure'||jobConclusion==='timed_out'||executionConclusion==='timed_out')return {state:'failed',accepted:false,required};
 if(executionConclusion==='skipped')return {state:'skipped',accepted:false,required};
 if(jobConclusion==='success'&&executionConclusion==='success')return {state:'passed',accepted:true,required};
 return {state:'unverified',accepted:false,required};
}
export async function checkpoint(path,record){
 await mkdir(dirname(path),{recursive:true});const tmp=path+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify(record,null,2)+'\n',{flag:'wx'});await rename(tmp,path);
}
export function auditFailure({stage,installation,performance,quality,failure}){
 const cases=Array.isArray(quality?.qualityResults)?quality.qualityResults:[];
 return {disposition:stage.state==='failed'?'failed-audit-required':stage.state==='passed'?'execution-passed-only':'unverified',stage,installationRecorded:!!installation,performanceRecorded:!!performance,performancePassed:performance?.performanceGate?.passed??null,completedFixtures:cases.filter(c=>c.completed===true).length,formatPasses:cases.filter(c=>c.formatPassed===true).length,terminationPasses:cases.filter(c=>c.terminationAccepted===true).length,compositePasses:cases.filter(c=>c.passed===true).length,failure:failure??null,rootCause:failure?.executionFailure||failure?.installFailure?'reported-error-requires-diagnosis':cases.some(c=>c.formatPassed===false)?'observed-format-noncompliance':'undetermined',releaseAuthorized:false,retryAuthorized:false};
}

// An acceptance record is invalid unless it identifies the exact requested checkout.
export function verifyCheckoutIdentity(actual,expected){
 if(!/^[a-f0-9]{40}$/.test(actual??'')||!/^[a-f0-9]{40}$/.test(expected??'')||actual!==expected)throw Error('Missing or mismatched exact checkout identity');
 return actual;
}
