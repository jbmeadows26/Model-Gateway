import test from 'node:test';
import assert from 'node:assert/strict';
import {projectHistoricalEvidence} from './planner-handoff.mjs';
// Controlled contract records, never inference or historical artifact evidence.
const sha='a'.repeat(40),digest='b'.repeat(64);
function fixture(){
 const registry={schema:'gateway.isolated-qualification.v1',candidates:{one:{paths:['one.mjs'],jobs:['candidate']},two:{paths:['two.mjs'],jobs:['candidate']}}};
 const base={source_head:sha,production_approved:false,qualification:'not-determined',physical_device_acceptance:'not-established',license_provenance:'not-complete',source_attempt:1,runtime_version:null,weight_sha256:null};
 const report={schema:'gateway.qualification-artifact-inventory.v1',historical:true,source_head:sha,new_qualified_models:0,production_approved:false,physical_device_certified:false,
  reports:[{candidate:'one',source_run:1,source_attempt:1,model:'example/model',revision:sha,qualification:'not-determined',results:[{candidate:'one',engine:'chromium',state:'artifact-fixtures-verified',artifact_id:1,archive_sha256:digest,fixtures:1}]}],
  rejected_isolation:[{candidate:'two',source_run:2,source_attempt:1,historical_failure_run:3,state:'rejected-isolation-only',actual_native_execution:false}],
  canonical_inventory:{schema:'gateway.canonical-qualification-inventory.v1',source_head:sha,historical:true,qualification_count_authoritative:false,production_approved:false,new_qualified_models:0,registered_capabilities:2,distinct_checkpoints_with_verified_artifact_fixtures:1,rows:[{...base,candidate:'one',canonical_checkpoint:'example/model',capability:'coding',evidence_state:'artifact-fixtures-verified',source_run:1,artifact_identity:'example/model',artifact_revision:sha,historical_failure_run:null},{...base,candidate:'two',canonical_checkpoint:'example/other',capability:'general',evidence_state:'rejected-isolation-only',source_run:2,historical_failure_run:3,artifact_identity:null,artifact_revision:null}]}};
 return {registry,report,head:'c'.repeat(40),paths:['one.mjs','shared.mjs'],reportDigest:digest};
}
test('primary planner path rules used; no new inference, skip or workspace authority',()=>{
 const out=projectHistoricalEvidence(fixture());assert.equal(out.candidates.length,2);
 assert.deepEqual(out.candidates[0].relevantChangedPaths,['one.mjs','shared.mjs']);assert.deepEqual(out.candidates[1].relevantChangedPaths,['shared.mjs']);
 assert.equal(out.distinctCheckpointsWithHistoricalEvidence,1);
 for(const row of out.candidates){for(const key of ['reuseEligible','executionAuthorized','actualInference','licenseVerified','redistributionApproved','workspaceAdapterVerified','productionApproved'])assert.equal(row[key],false);}
 assert.equal(out.candidates[1].historicalFailureRun,3);
});
test('fail closed on corrupted or authority-inflated reports',()=>{
 for(const mutate of [
  x=>x.report.production_approved=true,x=>x.report.new_qualified_models=1,
  x=>x.report.canonical_inventory.rows[0].qualification='verified',
  x=>x.report.canonical_inventory.rows[0].source_run=999,
  x=>x.report.canonical_inventory.rows[0].artifact_revision='d'.repeat(40),
  x=>x.report.reports[0].results[0].engine='firefox',
  x=>x.report.reports[0].results[0].archive_sha256='bad',
  x=>x.report.reports[0].results.push(x.report.reports[0].results[0]),
  x=>x.report.rejected_isolation[0].actual_native_execution=true,
  x=>x.report.canonical_inventory.rows.pop(),
  x=>x.report.canonical_inventory.distinct_checkpoints_with_verified_artifact_fixtures=2
 ]){const x=fixture();mutate(x);assert.throws(()=>projectHistoricalEvidence(x));}
});
