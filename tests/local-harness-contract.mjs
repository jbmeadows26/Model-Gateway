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
export async function waitForExecution({read,now=()=>performance.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),timeoutMs,pollMs=100,classify=classifyExecution,deadlineMessage='Execution deadline exceeded'}){
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0||!Number.isFinite(pollMs)||pollMs<=0)throw Error('Invalid execution deadline');
 const start=now();
 while(true){
  const remaining=timeoutMs-(now()-start);
  if(remaining<=0)return {terminal:true,state:'timeout',failure:{message:deadlineMessage}};
  const snapshot=await read(Math.min(remaining,5000));
  if(now()-start>=timeoutMs)return {terminal:true,state:'timeout',failure:{message:deadlineMessage}};
  const outcome=classify(snapshot);if(outcome.terminal)return outcome;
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
 return {disposition:stage.state==='failed'?'failed-audit-required':stage.state==='passed'?'execution-passed-only':'unverified',stage,installationRecorded:!!installation,performanceRecorded:!!performance,performancePassed:performance?.performanceGate?.passed??null,completedFixtures:cases.filter(c=>c.completed===true).length,formatPasses:cases.filter(c=>c.formatPassed===true).length,terminationPasses:cases.filter(c=>c.terminationAccepted===true).length,compositePasses:cases.filter(c=>c.passed===true).length,failure:failure??null,rootCause:failure?.setupFailure?'reported-setup-error-requires-diagnosis':failure?.executionFailure||failure?.installFailure?'reported-error-requires-diagnosis':cases.some(c=>c.formatPassed===false)?'observed-format-noncompliance':'undetermined',releaseAuthorized:false,retryAuthorized:false};
}

// An acceptance record is invalid unless it identifies the exact requested checkout.
export function verifyCheckoutIdentity(actual,expected){
 if(!/^[a-f0-9]{40}$/.test(actual??'')||!/^[a-f0-9]{40}$/.test(expected??'')||actual!==expected)throw Error('Missing or mismatched exact checkout identity');
 return actual;
}

export const DEEPSEEK_FIXTURES=[
   {id:"original-add",question:"A box has 3 red balls and 2 blue balls. How many balls are in the box?",expected:5},
   {id:"original-multiply",question:"If each of 2 bags contains 4 apples, how many apples are there altogether?",expected:8},
   {id:"subtract",question:"There are 12 books on a shelf. Four are removed. How many remain?",expected:8},
   {id:"divide",question:"Share 18 pencils equally among 3 children. How many pencils does each child get?",expected:6},
   {id:"two-step",question:"A shop has 4 boxes with 6 pens in each. It sells 5 pens. How many pens remain?",expected:19},
   {id:"negative",question:"The temperature is 2 degrees and falls by 7 degrees. What is the new temperature in degrees?",expected:-5}
  ];
export const DEEPSEEK_FORMAT_SUFFIX="\nSolve briefly. End with a separate plain-text line FINAL: <integer>.";
export function compactQuestion(fixture){return fixture.question+DEEPSEEK_FORMAT_SUFFIX;}
export function scoreCompactFixture(fixture,output){
 const raw=typeof output?.output==='string'?output.output.trim():'';
 // The exact native GGUF prompt already ends in <think>\\n. The response must close that marker once; no additional markers are allowed.
 const markers=raw.match(/<\/?think>/gi)??[];
 const reasoningClosed=markers.length===1&&markers[0].toLowerCase()==='</think>';
 const visible=reasoningClosed?raw.slice(raw.toLowerCase().indexOf('</think>')+8):'';
 const final=visible.trim().match(/(?:^|\n)FINAL:\s*(-?\d+)\s*$/i);
 const parsedFinal=final?Number(final[1]):null;
 const termination=checkTermination(output);
 const budgetValid=output?.tokenBudget===256&&Number.isSafeInteger(output.sampledTokens)&&output.sampledTokens>0&&output.sampledTokens<256&&output.sampledTokens===output.generatedTokens+1&&output.tokenLimitReached===false;
 const completed=budgetValid&&reasoningClosed&&termination.accepted;
 const formatPassed=!!final&&Number.isSafeInteger(parsedFinal);
 const mathStatus=!formatPassed?'unscored-format-failure':parsedFinal===fixture.expected?'correct':'incorrect';
 return {id:fixture.id,expected:fixture.expected,prompt:compactQuestion(fixture),output,reasoningClosed,completed,formatPassed,parsedFinal,mathStatus,terminationEvidenceComplete:termination.evidenceComplete,terminationAccepted:termination.accepted,passed:completed&&formatPassed&&mathStatus==='correct'};
}
export function compactQualityGate(results){const ids=DEEPSEEK_FIXTURES.map(f=>f.id);return {required:ids.length,completed:results.filter(r=>r.completed===true).length,formatPasses:results.filter(r=>r.formatPassed===true).length,terminationPasses:results.filter(r=>r.terminationAccepted===true).length,compositePasses:results.filter(r=>r.passed===true).length,passed:results.length===ids.length&&ids.every(id=>results.filter(r=>r.id===id&&r.passed===true).length===1)};}

export function compactScreenAllowsRemaining(results){return results.length===1&&results[0].id==='original-add'&&results[0].passed===true;}

export function classifySetup(snapshot,expectedStatus){
 const state=snapshot?.state??null;
 if(state===null||state==='running')return {terminal:false,state};
 if(state==='ready'&&snapshot.status===expectedStatus&&!snapshot.failure)return {terminal:true,state:'ready'};
 if(state==='failed')return {terminal:true,state:'failed',failure:snapshot.failure??{message:snapshot.status??'Setup failed'}};
 return {terminal:true,state:'invalid',failure:{message:'Inconsistent setup state: '+String(state)}};
}
export function waitForSetup({expectedStatus,...options}){
 return waitForExecution({...options,classify:snapshot=>classifySetup(snapshot,expectedStatus),deadlineMessage:'Setup deadline exceeded'});
}
