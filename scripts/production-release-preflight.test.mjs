import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REQUIRED, MANUAL, evaluate } from './production-release-preflight.mjs';
const sha = 'a'.repeat(40), stale = 'b'.repeat(40);
const runs = REQUIRED.map((name, i) => ({name, id: i+1, head_sha: sha, event:'pull_request', status:'completed', conclusion:'success'}));
const evidence = {candidateSha:sha, gates:Object.fromEntries(MANUAL.map(name=>[name,{candidateSha:sha,status:'verified',reviewer:'test-only',reference:'https://example.invalid/test'}]))};
test('complete fixture is eligible for review only',()=>assert.equal(evaluate(sha,runs,evidence).eligibleForReleaseReview,true));
test('missing, pending, failed, skipped and stale workflows block',()=>{
  assert.equal(evaluate(sha,runs.slice(1),evidence).eligibleForReleaseReview,false);
  for(const change of [{status:'in_progress'},{conclusion:'failure'},{conclusion:'skipped'},{head_sha:stale},{event:'schedule'}]){
    assert.equal(evaluate(sha,[{...runs[0],...change},...runs.slice(1)],evidence).eligibleForReleaseReview,false);
  }
});
test('additional nonpassing run blocks',()=>assert.equal(evaluate(sha,[...runs,{...runs[0],id:100,conclusion:'failure'}],evidence).eligibleForReleaseReview,false));
test('missing, stale and malformed manual evidence blocks',()=>{
  for(const bad of [null,{...evidence,candidateSha:stale},{...evidence,gates:{}},{...evidence,gates:{...evidence.gates,ownerVisualAcceptance:{...evidence.gates.ownerVisualAcceptance,reference:'not a URL'}}}]){
    assert.equal(evaluate(sha,runs,bad).eligibleForReleaseReview,false);
  }
});
test('invalid SHA is rejected',()=>assert.throws(()=>evaluate('main',runs,evidence)));
