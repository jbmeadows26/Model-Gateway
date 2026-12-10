import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdmissionController,detectResourceHints} from '../scripts/device-adaptive-admission.mjs';
function runCases(check){
 const req={id:'a',backend:'wasm',modelRevision:'fixture@revision',quantization:'q8',artifactState:'verified',artifactBytes:100,contextTokens:20,inputTokens:10,maxContextTokens:40,outputTokens:10,runtimeBytes:30,gpuBytes:0,contextBytes:10,inputBytes:5,initializationBytes:5,temporaryBytes:10,profileReviewed:true,sequentialEligible:true,downloadTemporaryBytes:10};
 const make=(o={})=>createAdmissionController({backends:['wasm'],...o});
 let c=make();let a=c.reserve(req);check(a.admitted,'reviewed sequential unknown memory');check(c.reserve({...req,id:'b'}).code==='QUEUE_REQUIRED','unknown memory sequential');check(!c.releaseAfterDisposal(a.token,{runtimeDisposed:true}),'unsettled storage retains lease');check(!c.releaseAfterDisposal({id:'a'},{runtimeDisposed:true,storageSettled:true}),'forged token rejected');check(c.releaseAfterDisposal(a.token,{runtimeDisposed:true,storageSettled:true}),'disposal releases');check(c.reserve({...req,id:'b'}).admitted,'subsequent admission');check(make().reserve({...req,sequentialEligible:false}).code==='MEMORY_UNKNOWN','unknown memory unreviewed fit rejected');
 check(make({memoryBudgetBytes:59}).reserve(req).code==='MEMORY_INSUFFICIENT','insufficient memory');check(make().reserve({...req,runtimeBytes:NaN}).code==='RESOURCE_PROFILE_UNKNOWN','invalid estimate');check(make().reserve({...req,runtimeBytes:Number.MAX_SAFE_INTEGER}).code==='RESOURCE_PROFILE_UNKNOWN','overflow');check(make().reserve({...req,profileReviewed:false}).code==='RESOURCE_PROFILE_UNKNOWN','unreviewed profile');check(make().reserve({...req,outputTokens:21}).code==='INVALID_CONTEXT_OR_ARTIFACT','context overflow');check(make().reserve({...req,backend:'webgpu'}).code==='BACKEND_UNAVAILABLE','backend unavailable');check(make().reserve({...req,artifactState:'corrupt'}).code==='ARTIFACT_UNVERIFIED','corrupt artifact rejected');
 c=make({memoryBudgetBytes:119,reportedMemoryGiB:8,parallelConsent:true});check(c.reserve(req).admitted,'first reservation');check(c.reserve({...req,id:'b'}).code==='MEMORY_RESERVED','sum of active memory enforced');
 c=make({memoryBudgetBytes:120,reportedMemoryGiB:8,parallelConsent:true});check(c.reserve(req).admitted&&c.reserve({...req,id:'b'}).admitted,'exact-fit parallel');check(c.reserve({...req,id:'c'}).code==='QUEUE_REQUIRED','third job queued');
 c=make({memoryBudgetBytes:120,reportedMemoryGiB:8,parallelConsent:'true'});check(c.snapshot().maxConcurrent===1,'literal consent required');c=make({memoryBudgetBytes:120,reportedMemoryGiB:4,parallelConsent:true});check(c.snapshot().maxConcurrent===1,'low reported memory sequential');c=make({reportedMemoryGiB:8,parallelConsent:true});check(c.snapshot().maxConcurrent===1,'total memory hint is not allocatable budget');
 const install={...req,artifactState:'needs-install'};check(make().reserve(install).code==='STORAGE_UNKNOWN','unknown storage rejected');check(make({storage:{quota:129,usage:0}}).reserve(install).code==='STORAGE_INSUFFICIENT','one byte below reserve');check(make({storage:{quota:100,usage:101}}).reserve(install).code==='STORAGE_UNKNOWN','invalid storage rejected');
 c=make({storage:{quota:130,usage:0}});a=c.reserve(install);check(a.admitted&&a.storageBytes===130,'exact artifact plus 20 percent plus temp');check(c.releaseAfterDisposal(a.token,{runtimeDisposed:true,storageSettled:true}),'download settled');check(c.reserve({...install,id:'b'}).code==='STORAGE_UNKNOWN','stale estimate invalidated');check(c.reserve({...req,id:'b'}).admitted,'verified installed model not blocked by storage estimate');
 c=make({storage:{quota:260,usage:0},memoryBudgetBytes:120,reportedMemoryGiB:8,parallelConsent:true});check(c.reserve(install).admitted,'parallel install reservation');check(c.reserve({...install,id:'b'}).code==='INSTALL_IN_PROGRESS','duplicate install queued');
 c=make({storage:{quota:259,usage:0},memoryBudgetBytes:120,reportedMemoryGiB:8,parallelConsent:true});check(c.reserve(install).admitted,'first storage reservation');check(c.reserve({...install,id:'b',modelRevision:'other@revision'}).code==='STORAGE_RESERVED','concurrent storage accounting');
}
test('resource admission policy (controlled non-inference fixtures)',()=>runCases((ok,msg)=>assert.ok(ok,msg)));
test('API hints never establish available RAM or verified backend',async()=>{const h=await detectResourceHints({navigator:{deviceMemory:8,storage:{estimate:async()=>({quota:100,usage:20}),persisted:async()=>false}}});assert.equal(h.availableMemoryBytes,null);assert.deepEqual(h.verifiedBackends,[]);assert.equal(h.storageEstimate.usage,20);assert.equal(h.persisted,false);});
test('denied storage APIs remain unknown',async()=>{const h=await detectResourceHints({navigator:{deviceMemory:NaN,storage:{estimate:async()=>{throw Error('denied')},persisted:async()=>{throw Error('denied')}}}});assert.equal(h.storageEstimate,null);assert.equal(h.persisted,null);assert.equal(h.reportedMemoryGiB,null);});

test('zero is insufficient, invalid supplied budgets are not unknown',()=>{const base={id:'zero',backend:'wasm',modelRevision:'x',quantization:'q8',artifactState:'verified',artifactBytes:1,contextTokens:1,inputTokens:1,maxContextTokens:2,outputTokens:1,runtimeBytes:1,gpuBytes:0,contextBytes:0,inputBytes:0,initializationBytes:0,temporaryBytes:0,profileReviewed:true,sequentialEligible:true};assert.equal(createAdmissionController({memoryBudgetBytes:0,backends:['wasm']}).reserve(base).code,'MEMORY_INSUFFICIENT');for(const v of [-1,NaN,Infinity,'8'])assert.equal(createAdmissionController({memoryBudgetBytes:v,backends:['wasm']}).reserve(base).code,'INVALID_MEMORY_BUDGET');});

// Controlled accounting tests, not measured RAM or model inference.
test('fresh storage after concurrent writes settle preserves active runtime reservations',()=>{
 const make=(id,state='needs-install')=>({id,backend:'wasm',modelRevision:id,quantization:'q8',artifactState:state,artifactBytes:100,contextTokens:20,inputTokens:10,maxContextTokens:40,outputTokens:10,runtimeBytes:30,gpuBytes:0,contextBytes:10,inputBytes:5,initializationBytes:5,temporaryBytes:10,profileReviewed:true,sequentialEligible:true,downloadTemporaryBytes:10});
 const settled={runtimeDisposed:true,storageSettled:true};
 const c=createAdmissionController({storage:{quota:260,usage:0},memoryBudgetBytes:120,reportedMemoryGiB:8,parallelConsent:true,backends:['wasm']});
 const a=c.reserve(make('a')),b=c.reserve(make('b'));assert(a.admitted&&b.admitted);
 assert.equal(c.refreshStorage({quota:260,usage:0}),false);
 assert(c.releaseAfterDisposal(a.token,settled));assert.equal(c.snapshot().storageEstimateFreeBytes,null);
 assert.equal(c.refreshStorage({quota:260,usage:100}),false);
 assert.equal(c.reserve(make('c')).code,'STORAGE_UNKNOWN');
 assert(c.releaseAfterDisposal(b.token,settled));assert(c.reserve(make('live','verified')).admitted);
 assert(c.refreshStorage({quota:330,usage:201}));assert.equal(c.reserve(make('c')).code,'STORAGE_INSUFFICIENT');
 assert(c.refreshStorage({quota:330,usage:200}));assert(c.reserve(make('c')).admitted);
 assert.equal(c.snapshot().activeJobs,2);
});
test('invalid refresh revokes stale estimate and immutable input snapshot',()=>{
 const initial={quota:130,usage:0};
 const c=createAdmissionController({storage:initial,backends:['wasm']});initial.usage=130;
 assert.equal(c.snapshot().storageEstimateFreeBytes,130);
 assert.equal(c.refreshStorage({quota:1,usage:2}),false);assert.equal(c.snapshot().storageEstimateFreeBytes,null);
 assert(c.refreshStorage({quota:200,usage:10}));assert.equal(c.snapshot().storageEstimateFreeBytes,190);
});
