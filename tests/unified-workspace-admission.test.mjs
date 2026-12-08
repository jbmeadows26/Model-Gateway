import test from 'node:test';
import assert from 'node:assert/strict';
import {admitWorkspaceTask,validateWorkspaceInput} from '../scripts/unified-workspace-admission.mjs';
// All metadata below is synthetic policy-fixture data; NO native inference.
const commit='a'.repeat(40),identity={model:'fixture/model',revision:'fixture-rev',artifactDigest:'b'.repeat(64),runtime:'fixture-runtime',adapter:'fixture-adapter'};
function fixture(task='general',input={kind:'text',text:'fixture private content'}){
 return {task,input,entry:{...identity,task,discovered:true,qualification:'verified',actualInference:true,licenseVerified:true,redistributionApproved:true,evidenceValidated:true,evidenceCommit:commit,evidenceRef:'fixture-only',execution:'local',workspaceAdapterVerified:true,workspaceCommit:commit,browser:'chromium',backend:'wasm'},environment:{commit,browser:'chromium',backend:'wasm',offline:false},installation:{...identity,integrityVerified:true,state:'installed',offlineReady:true},resource:{...identity,task,admitted:true,admissionId:'fixture-lease',workspaceCommit:commit}};
}
test('supported envelope and exact observations produce local-only metadata without content',()=>{
 for(const [task,input] of [['general',{kind:'text',text:'fixture private content'}],['vision',{kind:'image',mime:'image/png',byteLength:1024}],['transcription',{kind:'audio',mime:'audio/wav',byteLength:2048}]]){
  const result=admitWorkspaceTask(fixture(task,input));assert.equal(result.allowed,true);assert.equal(result.execution,'local');assert.equal(result.paidFallback,false);assert.equal(result.model,identity.model);assert.ok(!JSON.stringify(result).includes('fixture private content'));
 }
});
test('unsupported, malformed and oversized inputs fail closed',()=>{
 for(const [task,input] of [['pdf',{kind:'document',mime:'application/pdf',byteLength:1}],['video',{kind:'video'}],['general',{kind:'text',text:'   '}],['coding',{kind:'text',text:'x'.repeat(1001)}],['vision',{kind:'image',mime:'image/svg+xml',byteLength:2}],['vision',{kind:'image',mime:'image/png',byteLength:5*1024*1024+1}],['vision',{kind:'image',mime:'image/png',byteLength:NaN}],['transcription',{kind:'audio',mime:'audio/mp3',byteLength:1}],['general',null]])assert.equal(validateWorkspaceInput(task,input).allowed,false);
 assert.equal(validateWorkspaceInput('vision',{kind:'image',mime:'image/jpeg',byteLength:5*1024*1024}).allowed,true);
});
test('discovery, strict qualification, rights and exact task are separate gates',()=>{
 for(const patch of [{discovered:false},{qualification:'pending'},{actualInference:false},{licenseVerified:false},{redistributionApproved:false},{evidenceValidated:false},{evidenceCommit:'bad'},{artifactDigest:'bad'},{evidenceRef:''},{task:'review'}]){
  const f=fixture();Object.assign(f.entry,patch);assert.equal(admitWorkspaceTask(f).allowed,false);
 }
});
test('local integration, browser/backend and current build are mandatory',()=>{
 for(const patch of [{execution:'hosted'},{workspaceAdapterVerified:false},{browser:'webkit'},{backend:'webgpu'},{workspaceCommit:'c'.repeat(40)}]){
  const f=fixture();Object.assign(f.entry,patch);assert.equal(admitWorkspaceTask(f).allowed,false);
 }
});
test('installation, integrity and offline state are separate',()=>{
 for(const patch of [{state:'missing'},{integrityVerified:false},{revision:'other'},{artifactDigest:'c'.repeat(64)},{runtime:'other'},{adapter:'other'}]){
  const f=fixture();Object.assign(f.installation,patch);assert.equal(admitWorkspaceTask(f).code,'installation-not-verified');
 }
 const f=fixture();f.environment.offline=true;f.installation.offlineReady=false;assert.equal(admitWorkspaceTask(f).code,'offline-unavailable');f.installation.offlineReady=true;assert.equal(admitWorkspaceTask(f).allowed,true);
});
test('resource denial, wrong identity and cancellation cannot fall back',()=>{
 for(const patch of [{admitted:false},{admissionId:''},{task:'coding'},{model:'other'},{workspaceCommit:'c'.repeat(40)}]){
  const f=fixture();Object.assign(f.resource,patch);const result=admitWorkspaceTask(f);assert.equal(result.code,'resource-not-admitted');assert.equal(result.paidFallback,false);
 }
 const f=fixture();const controller=new AbortController();controller.abort();f.signal=controller.signal;assert.equal(admitWorkspaceTask(f).code,'cancelled');
});
