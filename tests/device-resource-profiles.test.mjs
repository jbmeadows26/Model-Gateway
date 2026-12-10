import test from 'node:test';import assert from 'node:assert/strict';import {pinnedArtifactProfile} from '../scripts/device-resource-profiles.mjs';
const fixture={model:'HuggingFaceTB/SmolLM2-135M-Instruct',revision:'12fd25f77366fa6b3b4b768ec3050bf629380bac',runtime:'3.8.1',license:'Apache-2.0',files:[{path:'onnx/model_quantized.onnx',size:100,kind:'sha256',hash:'a'.repeat(64)},{path:'config.json',size:1,kind:'git-sha1',hash:'b'.repeat(40)}]};
test('pinned route and manifest-derived storage only (controlled metadata, not weights)',()=>{const p=pinnedArtifactProfile('general',fixture);assert.equal(p.artifactBytes,101);assert.equal(p.storageReserveBytes,122);assert.equal(p.memoryBudgetBytes,null);assert.equal(p.profileReviewed,false);assert.equal(p.manifestIntegrityVerified,false);assert.equal(p.physicalDeviceVerified,false);assert(Object.isFrozen(p));});
test('mismatched model, revision, runtime and unknown route rejected',()=>{for(const field of ['model','revision','runtime','license'])assert.throws(()=>pinnedArtifactProfile('general',{...fixture,[field]:'wrong'}),/identity mismatch/);assert.throws(()=>pinnedArtifactProfile('coding',fixture));assert.throws(()=>pinnedArtifactProfile('__proto__',fixture));});
test('duplicate, malformed, traversal, digest and overflow entries rejected',()=>{for(const files of [[],[fixture.files[0],fixture.files[0]],[{...fixture.files[0],size:0}],[{...fixture.files[0],path:'../model'}],[{...fixture.files[0],hash:'bad'}],[{...fixture.files[0],size:Number.MAX_SAFE_INTEGER}]])assert.throws(()=>pinnedArtifactProfile('general',{...fixture,files}));});

test('exact specialist storage profiles do not certify RAM, licensing or native accuracy',()=>{
 const specs=[
 ['vision','HuggingFaceTB/SmolVLM-256M-Instruct','c2bf2d847b92fbb2abe5a5b6e8825c99efcfade2','Apache-2.0 declared; exact notices and runtime review pending'],
 ['transcription','Xenova/whisper-tiny.en','2652e278597dfbdcae0e1fb71608abc7b39a991b','Apache-2.0 HF upstream and matching conversion artifacts; OpenAI original project MIT; notices pending'],
 ['ocr','onnx-community/Florence-2-base-ft','e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f','MIT upstream and conversion declared; exact notices and runtime review pending']];
 for(const [route,model,revision,license] of specs){
  const m={...fixture,model,revision,license,productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation'};
  const p=pinnedArtifactProfile(route,m);
  assert.equal(p.artifactBytes,101);assert.equal(p.storageReserveBytes,122);assert.equal(p.memoryBudgetBytes,null);assert.equal(p.manifestIntegrityVerified,false);assert.equal(p.profileReviewed,false);assert.equal(p.physicalDeviceVerified,false);assert.equal(p.evaluationOnly,true);
  for(const change of [{productionApproved:true},{redistributionApproved:true},{distributionMode:'production'},{revision:'wrong'},{license:'MIT'}])assert.throws(()=>pinnedArtifactProfile(route,{...m,...change}));
 }
});
