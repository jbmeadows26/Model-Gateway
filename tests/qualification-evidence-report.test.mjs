import test from 'node:test';
import assert from 'node:assert/strict';
import {elapsedMs,classifyJob,summarizeRun,aggregate} from '../scripts/qa/qualification-evidence-report.mjs';
const repo='example/repository',head='a'.repeat(40),step='Native test',config={jobs:['candidate (chromium)','candidate (webkit)'],step};
const start='2026-12-08T01:00:00Z',end='2026-12-08T01:00:10Z';
const native={name:step,status:'completed',conclusion:'success',started_at:start,completed_at:end};
const job=(name,patch={})=>({id:name.includes('chromium')?11:12,name,status:'completed',conclusion:'success',started_at:start,completed_at:end,steps:[native],...patch});
const jobs=config.jobs.map(name=>job(name));
const run={id:1,run_attempt:1,head_sha:head,event:'pull_request',path:'.github/workflows/sample.yml',repository:{full_name:repo},head_repository:{full_name:repo},status:'completed',conclusion:'success'};
const page=rows=>({total_count:rows.length,jobs:rows});
const report=(r=run,p=page(jobs))=>summarizeRun({run:r,jobPage:p,config,repo,head,event:'pull_request'});
test('duration never fabricates missing, invalid or reversed clock data',()=>{
 assert.equal(elapsedMs(start,end),10000);assert.equal(elapsedMs(start,start),0);
 for(const [a,b] of [[null,end],[start,undefined],['invalid',end],[end,start],[0,10000]])assert.equal(elapsedMs(a,b),null);
});
test('classifies successful actual steps, failures, skipped and incomplete separately',()=>{
 const name=config.jobs[0],classify=patch=>classifyJob([job(name,patch)],name,step);
 assert.equal(classify({}).state,'native-step-succeeded');
 assert.equal(classify({conclusion:'failure'}).state,'native-step-succeeded-job-not-successful');
 assert.equal(classify({conclusion:'failure',steps:[{...native,conclusion:'failure'}]}).state,'native-step-failed-unclassified');
 assert.equal(classify({conclusion:'timed_out',steps:[{...native,conclusion:'timed_out'}]}).state,'native-step-interrupted');
 assert.equal(classify({conclusion:'failure',steps:[]}).state,'native-not-reached-job-failed');
 assert.equal(classify({conclusion:'failure',steps:[{...native,conclusion:'skipped'}]}).state,'native-not-run-job-failed');
 assert.equal(classify({conclusion:'skipped',steps:[]}).state,'native-not-run');
 assert.equal(classify({steps:[{...native,conclusion:'skipped'}]}).stepMs,null);
 assert.equal(classify({steps:[native,native]}).state,'ambiguous-native-step');
 assert.equal(classify({status:'in_progress',conclusion:null}).state,'job-pending');
 assert.equal(classifyJob([],name,step).state,'missing-job');
 assert.equal(classifyJob([job(name),job(name)],name,step).state,'ambiguous-job');
});
test('requires exact repository, event, commit, attempt and complete job page',()=>{
 assert.equal(report().nativeEvidenceEligible,true);
 for(const patch of [{head_sha:'b'.repeat(40)},{event:'push'},{head_repository:{full_name:'fork/repository'}},{repository:{full_name:'other/repository'}},{run_attempt:0},{id:0}])assert.equal(report({...run,...patch}).state,'invalid-run-identity');
 assert.equal(report(run,{...page(jobs),total_count:3}).state,'incomplete-job-list');
 assert.equal(report({...run,conclusion:'failure'}).nativeEvidenceEligible,false);
 assert.equal(report(run,page(jobs.slice(0,1))).nativeEvidenceEligible,false);
 assert.equal(report(run,page(jobs.map(j=>({...j,conclusion:'skipped',steps:[]})))).state,'native-not-run');
});
test('aggregates only exact registered paths; duplicates and absent records are not evidence',()=>{
 const registry={candidates:{sample:config,missing:config}};
 const options={registry,repo,head,runPage:{total_count:1,workflow_runs:[run]},jobPages:new Map([[1,page(jobs)]])};
 const result=aggregate(options);
 assert.deepEqual(result.counts,{'native-evidence-present':1,'workflow-not-present':1});assert.equal(result.timedSuccessfulSteps,2);
 assert(result.slowestSuccessfulNativeTestSteps.every(x=>x.stepMs===10000&&x.runId===1&&x.attempt===1));
 assert.equal(result.productionApproved,false);assert.equal(result.physicalDeviceCertified,false);assert.equal(result.qualityCertified,false);
 assert.throws(()=>aggregate({...options,runPage:{...options.runPage,total_count:2}}),/Incomplete/);
 const duplicate=aggregate({...options,runPage:{total_count:2,workflow_runs:[run,{...run,id:2}]}});
 assert.equal(duplicate.rows[0].state,'ambiguous-workflow');assert.equal(duplicate.timedSuccessfulSteps,0);
});
