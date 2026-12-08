import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {changedInputs,fullNativeRun,reusableRun,nativeEvidence} from '../scripts/qa/qualification-plan.mjs';
const registry=JSON.parse(readFileSync(new URL('../governance/isolated-qualification.json',import.meta.url),'utf8'));
const key='gemma4-e2b-litert',cfg=registry.candidates[key];
test('Only explicitly scoped foreign model paths are ignored; shared and unknown files invalidate',()=>{
 assert.deepEqual(changedInputs(['tests/gemma4-audio-lab/app.mjs','docs/qa/new-model-commercial-use-preflight.md'],key,registry),[]);
 for(const p of ['tests/gemma4-lab/app.mjs','tests/private-quality-fixtures.mjs','package.json','package-lock.json','scripts/qa/qualification-plan.mjs','governance/isolated-qualification.json','local-lab/worker.mjs','unknown/new.mjs','.github/workflows/gemma4-e2b-litert.yml'])assert.deepEqual(changedInputs([p],key,registry),[p]);
 assert.deepEqual(changedInputs(['scripts/build-whisper-transcription-candidate.mjs'],'kokoro-private-tts',registry),['scripts/build-whisper-transcription-candidate.mjs']);
 assert.deepEqual(changedInputs(['tests/gemma4-audio-lab-other/app.mjs'],key,registry),['tests/gemma4-audio-lab-other/app.mjs']);
});
test('Skipped, partial, failed or isolation-only jobs cannot qualify as native evidence',()=>{
 const job=name=>({name,status:'completed',conclusion:'success',steps:[{name:cfg.step,status:'completed',conclusion:'success'}]});
 assert(fullNativeRun([job('candidate')],cfg));
 assert(!fullNativeRun([{name:'candidate',status:'completed',conclusion:'skipped',steps:[]}],cfg));
 assert(!fullNativeRun([job('isolation-contract')],cfg));
 assert(!fullNativeRun([{...job('candidate'),conclusion:'cancelled'}],cfg));
 const matrix=registry.candidates['bge-private-retrieval'],mj=name=>({...job(name),steps:[{name:matrix.step,status:'completed',conclusion:'success'}]});
 assert(!fullNativeRun(matrix.jobs.slice(0,2).map(mj),matrix));
 assert(fullNativeRun(matrix.jobs.map(mj),matrix));
});
test('Evidence must be fresh, successful, same-repository and branch, and from a different exact revision',()=>{
 const now=Date.parse('2026-12-06T23:00:00Z'),repo='jbmeadows26/Model-Gateway',branch='qa/functional-acceptance',head='a'.repeat(40),ctx={head,repo,branch,now,maxAgeHours:72};
 const run={id:1,run_attempt:1,event:'pull_request',status:'completed',conclusion:'success',head_sha:'b'.repeat(40),head_branch:branch,head_repository:{full_name:repo},repository:{full_name:repo},updated_at:'2026-12-06T12:00:00Z'};
 assert(reusableRun(run,ctx));
 for(const patch of [{conclusion:'cancelled'},{head_sha:head},{updated_at:'2026-12-01T12:00:00Z'},{head_repository:{full_name:'other/repo'}},{head_branch:'another'},{event:'workflow_dispatch'},{head_sha:'invalid'}])assert(!reusableRun({...run,...patch},ctx));
});
test('All optimized workflows retain a real candidate job and explicit dispatch; ready PRs run full',()=>{
 for(const [name,c] of Object.entries(registry.candidates)){
  const w=readFileSync(new URL('../.github/workflows/'+name+'.yml',import.meta.url),'utf8');
  assert(w.includes('workflow_dispatch:')&&w.includes('ready_for_review')&&w.includes('needs: qualification-plan')&&w.includes("needs.qualification-plan.outputs.execute == 'true'"));
  assert(w.includes(c.step)&&w.includes('actions: read')&&w.includes('fetch-depth: 0'));
 }
});

// These are evidence API contract fixtures, not fabricated model inference results.
test('native evidence requires a complete unique job/step list, rejects contradictory and partial evidence',()=>{
 const job={name:'candidate',status:'completed',conclusion:'success',steps:[{name:cfg.step,status:'completed',conclusion:'success'}]};
 const valid=nativeEvidence([job],cfg,1);assert.equal(valid.eligible,true);assert.equal(valid.jobs[0].reason,'actual-native-step-completed');
 for(const count of [undefined,null,0,2,101,'1',NaN])assert.equal(nativeEvidence([job],cfg,count).reason,'incomplete-or-invalid-job-list');
 assert.equal(nativeEvidence([job,job],cfg,2).jobs[0].reason,'duplicate-job');
 assert.equal(nativeEvidence([],cfg,0).jobs[0].reason,'missing-job');
 assert.equal(nativeEvidence([{...job,steps:[]}],cfg,1).jobs[0].reason,'missing-native-step');
 assert.equal(nativeEvidence([{...job,steps:[...job.steps,{...job.steps[0],conclusion:'failure'}]}],cfg,1).jobs[0].reason,'duplicate-native-step');
 assert.equal(nativeEvidence([{...job,steps:[{...job.steps[0],conclusion:'skipped'}]}],cfg,1).jobs[0].reason,'native-step-not-successful');
 assert.equal(nativeEvidence([{...job,steps:[null]}],cfg,1).jobs[0].reason,'invalid-step-list');
 assert.equal(nativeEvidence([{...job,conclusion:'failure'}],cfg,1).jobs[0].reason,'job-not-successful');
 for(const invalid of [null,{jobs:[]},{jobs:['candidate','candidate'],step:cfg.step},{jobs:['candidate'],step:''}])assert.equal(nativeEvidence([job],invalid,1).reason,'invalid-candidate-contract');
 assert.equal(nativeEvidence([null],cfg,1).eligible,false);
 const matrix=registry.candidates['bge-private-retrieval'];const rows=matrix.jobs.map(name=>({...job,name,steps:[{name:matrix.step,status:'completed',conclusion:'success'}]}));
 assert.equal(nativeEvidence(rows,matrix,rows.length).eligible,true);
 assert.equal(nativeEvidence(rows.slice(1),matrix,rows.length).eligible,false);
 assert.equal(nativeEvidence(rows.slice(1),matrix,rows.length-1).eligible,false);
});
