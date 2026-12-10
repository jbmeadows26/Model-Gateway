// Read-only integration with the existing primary planner. This adapter is
// only fed a freshly verified artifact_portfolio.py report in the same job.
// It never decides whether inference may be skipped, or authorizes execution.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {changedInputs} from '../scripts/qa/qualification-plan.mjs';
const SHA=/^[0-9a-f]{40}$/;
const HASH=/^[0-9a-f]{64}$/;
const states=new Set(['artifact-fixtures-verified','rejected-isolation-only']);
const unique=(rows,key)=>{assert(Array.isArray(rows));const out=new Map();for(const row of rows){assert(row&&typeof row[key]==='string'&&!out.has(row[key]));out.set(row[key],row);}return out;};
export function projectHistoricalEvidence({report,registry,head,paths,reportDigest}){
 assert(SHA.test(head)&&HASH.test(reportDigest));
 assert.equal(report.schema,'gateway.qualification-artifact-inventory.v1');
 assert.equal(report.historical,true);assert.equal(report.new_qualified_models,0);assert.equal(report.production_approved,false);assert.equal(report.physical_device_certified,false);
 const canonical=report.canonical_inventory;
 assert.equal(canonical.schema,'gateway.canonical-qualification-inventory.v1');
 assert.equal(canonical.source_head,report.source_head);assert(SHA.test(report.source_head));
 assert.equal(canonical.historical,true);assert.equal(canonical.qualification_count_authoritative,false);assert.equal(canonical.production_approved,false);assert.equal(canonical.new_qualified_models,0);
 assert(Array.isArray(paths)&&paths.every(p=>typeof p==='string'&&p.length>0));
 assert.equal(registry.schema,'gateway.isolated-qualification.v1');
 const rows=unique(canonical.rows,'candidate'),reports=unique(report.reports,'candidate'),rejected=unique(report.rejected_isolation,'candidate');
 const keys=Object.keys(registry.candidates).sort();assert.equal(rows.size,keys.length);
 assert.equal(canonical.registered_capabilities,keys.length);assert.equal(reports.size+rejected.size,keys.length);
 const output=keys.map(candidate=>{
  const row=rows.get(candidate);assert(row&&states.has(row.evidence_state));assert.equal(row.source_head,report.source_head);
  assert.equal(row.production_approved,false);assert.equal(row.qualification,'not-determined');
  assert.equal(row.physical_device_acceptance,'not-established');assert.equal(row.license_provenance,'not-complete');
  const passed=row.evidence_state==='artifact-fixtures-verified',source=passed?reports.get(candidate):rejected.get(candidate);
  assert(source&&!((passed?rejected:reports).has(candidate)));
  assert(Number.isSafeInteger(row.source_run)&&row.source_run>0&&row.source_run===source.source_run);
  assert(Number.isSafeInteger(row.source_attempt)&&row.source_attempt>0&&row.source_attempt===source.source_attempt);
  let receipts=[];
  if(passed){
   assert.equal(source.qualification,'not-determined');assert.equal(row.artifact_identity,source.model);assert.equal(row.artifact_revision,source.revision);
   assert(typeof source.model==='string'&&source.model.length&&SHA.test(source.revision));
   assert(typeof row.canonical_checkpoint==='string'&&row.canonical_checkpoint.length);
   const expected=registry.candidates[candidate].jobs.map(n=>n==='candidate'?'chromium':/^candidate \((chromium|firefox|webkit)\)$/.exec(n)?.[1]);
   assert(expected.every(Boolean)&&new Set(expected).size===expected.length);
   assert(Array.isArray(source.results)&&source.results.length===expected.length);
   const engineSet=new Set(),ids=new Set();
   receipts=source.results.map(r=>{
    assert.equal(r.candidate,candidate);assert.equal(r.state,'artifact-fixtures-verified');assert(expected.includes(r.engine)&&!engineSet.has(r.engine));engineSet.add(r.engine);
    assert(Number.isSafeInteger(r.artifact_id)&&r.artifact_id>0&&!ids.has(r.artifact_id));ids.add(r.artifact_id);
    assert(HASH.test(r.archive_sha256)&&Number.isSafeInteger(r.fixtures)&&r.fixtures>0);
    assert.equal(r.runtime_version??null,row.runtime_version);assert.equal(r.weight_sha256??null,row.weight_sha256);
    return {engine:r.engine,artifactId:r.artifact_id,archiveSHA256:r.archive_sha256,fixtures:r.fixtures};
   });
  }else{
   assert.equal(source.state,'rejected-isolation-only');assert.equal(source.actual_native_execution,false);
   assert(Number.isSafeInteger(row.historical_failure_run)&&row.historical_failure_run>0&&row.historical_failure_run===source.historical_failure_run);
  }
  return {candidate,canonicalCheckpoint:row.canonical_checkpoint,capability:row.capability,evidenceState:row.evidence_state,
   sourceHead:report.source_head,sourceRun:row.source_run,sourceAttempt:row.source_attempt,historicalFailureRun:row.historical_failure_run??null,
   model:row.artifact_identity,revision:row.artifact_revision,runtimeVersion:row.runtime_version,weightSHA256:row.weight_sha256,
   receipts,relevantChangedPaths:changedInputs(paths,candidate,registry),
   // Explicit negative authority: historical report cannot admit a workspace task
   // or bypass the existing planner's age, ancestry and native job checks.
   reuseEligible:false,qualification:'not-determined',actualInference:false,licenseVerified:false,redistributionApproved:false,workspaceAdapterVerified:false,physicalDeviceCertified:false,productionApproved:false,executionAuthorized:false};
 });
 const distinct=new Set(output.filter(r=>r.evidenceState==='artifact-fixtures-verified').map(r=>r.canonicalCheckpoint)).size;
 assert.equal(distinct,canonical.distinct_checkpoints_with_verified_artifact_fixtures);
 return {schema:'gateway.planner-historical-evidence.v1',head,sourceHead:report.source_head,reportSHA256:reportDigest,historical:true,qualificationCountAuthoritative:false,newQualifiedModels:0,productionApproved:false,distinctCheckpointsWithHistoricalEvidence:distinct,candidates:output};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const raw=readFileSync('qualification-artifact-pilot/report.json');
 assert(raw.length>0&&raw.length<=8_000_000);
 const report=JSON.parse(raw),registry=JSON.parse(readFileSync('governance/isolated-qualification.json','utf8'));
 const git=args=>execFileSync('git',args,{encoding:'utf8',maxBuffer:8*1024*1024,timeout:30000});
 const head=git(['rev-parse','HEAD']).trim();assert.equal(head,process.env.GITHUB_SHA);
 assert(SHA.test(report.source_head));
 git(['merge-base','--is-ancestor',report.source_head,head]);
 const paths=git(['diff','--no-renames','--name-only','-z',report.source_head,head]).split('\0').filter(Boolean);
 const result=projectHistoricalEvidence({report,registry,head,paths,reportDigest:createHash('sha256').update(raw).digest('hex')});
 mkdirSync('qualification-artifact-pilot',{recursive:true});writeFileSync('qualification-artifact-pilot/planner-handoff.json',JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({schema:result.schema,head,candidates:result.candidates.length,verified:result.candidates.filter(r=>r.evidenceState==='artifact-fixtures-verified').length,rejected:result.candidates.filter(r=>r.evidenceState==='rejected-isolation-only').length,distinct:result.distinctCheckpointsWithHistoricalEvidence,receipts:result.candidates.flatMap(r=>r.receipts).length,eligibleForReuse:result.candidates.filter(r=>r.reuseEligible).length,authorized:result.candidates.filter(r=>r.executionAuthorized).length}));
}
