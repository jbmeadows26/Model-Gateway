import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const candidates=[
 {workflow:'qwen3-compact-candidate.yml',model:'onnx-community/Qwen3-0.6B-ONNX',revision:'558750086ed49d78cb701ed6fa85af33fd16453f',cache:'eg-local-model-v1-qwen3-compact',failure:'Compact model failed frozen quality gate',run:'47608845662'},
 {workflow:'granite-nano-candidate.yml',model:'onnx-community/granite-4.0-350m-ONNX-web',revision:'62fc8f345c8aed0e1a28f856dc7e79b4cdb55cae',cache:'eg-local-model-v1-granite-nano',failure:'Granite failed frozen quality gate',run:'47608845716'}
];
const disposition=read('docs/qa/private-reviewer-disposition.md');
const entrypoints=['scripts/build-vercel-public.mjs','scripts/stage-private-dual-preview.mjs','scripts/build-local-lab.mjs','local-lab/lab.mjs','local-lab/worker.mjs','site/fact-check/app.mjs'];
for(const c of candidates){
 test(c.model+' remains rejected and isolated from existing local build entrypoints',()=>{
  const w=read('.github/workflows/'+c.workflow);
  assert.ok(disposition.includes(c.revision)&&disposition.includes(c.run));
  assert.ok(w.includes("github.event_name == 'workflow_dispatch' && inputs.requalify == true"));
  assert.ok(w.includes('productionApproved:false')&&w.includes('redistributionApproved:false'));
  assert.ok(w.includes('assert.equal(evidence.fixtureGatePassed,true')&&w.includes(c.failure));
  assert.ok(!w.includes('continue-on-error: true'),'Strict evaluation must not be converted to advisory success');
  for(const path of entrypoints){
   const src=read(path);
   for(const needle of [c.model,c.revision,c.cache])assert.ok(!src.includes(needle),path+' exposes rejected candidate '+needle);
  }
 });
}


test('Granite 1B desktop reviewer remains rejected and isolated',()=>{
 const w=read('.github/workflows/granite-1b-desktop.yml');
 const b=read('scripts/build-granite-1b-desktop-candidate.mjs');
 const t=read('tests/granite-1b-desktop.browser.mjs');
 const model='onnx-community/granite-4.0-1b-ONNX-web',revision='bfae914fa7af57f5937006bbb105cdb16c02219b';
 assert(disposition.includes(revision)&&disposition.includes('47629275411')&&disposition.includes('4/6'));
 assert(w.includes("github.event_name == 'workflow_dispatch' && inputs.requalify == true"));
 assert(b.includes('productionApproved:false')&&b.includes('redistributionApproved:false'));
 assert(t.includes('assert.equal(evidence.fixtureGatePassed,true')&&t.includes('Granite 1B failed frozen quality conformance; no promotion'));
 assert(!w.includes('continue-on-error: true'));
 for(const path of entrypoints)for(const needle of [model,revision,'eg-local-model-v1-granite-1b-desktop'])assert(!read(path).includes(needle),path+' exposes rejected candidate '+needle);
});


test('AMD OLMo 1B desktop reviewer remains rejected and isolated',()=>{
 const w=read('.github/workflows/olmo-1b-desktop.yml');
 const b=read('scripts/build-olmo-1b-desktop-candidate.mjs');
 const t=read('tests/olmo-1b-desktop.browser.mjs');
 const model='onnx-community/AMD-OLMo-1B-SFT',revision='011b675f1f6ec6e8f96dea341ae0e5f69305d548';
 assert(disposition.includes(revision)&&disposition.includes('47684057310')&&disposition.includes('0/3 general; 0/6 review'));
 assert(w.includes("github.event_name == 'workflow_dispatch' && inputs.requalify == true"));
 assert(w.includes('Rejected AMD OLMo isolation (not model acceptance)'));
 assert(b.includes('productionApproved:false')&&b.includes('redistributionApproved:false'));
 assert(t.includes('assert.equal(evidence.fixtureGatePassed,true')&&t.includes('AMD OLMo failed frozen quality conformance; no promotion'));
 assert(!w.includes('continue-on-error: true'));
 for(const path of entrypoints)for(const needle of [model,revision,'eg-local-model-v1-olmo-1b-desktop'])assert(!read(path).includes(needle),path+' exposes rejected candidate '+needle);
});


test('Phi-3 Mini desktop reviewer remains rejected and isolated',()=>{
 const w=read('.github/workflows/phi3-desktop.yml');
 const b=read('scripts/build-phi3-desktop-candidate.mjs');
 const t=read('tests/phi3-desktop.browser.mjs');
 const model='onnx-community/Phi-3-mini-4k-instruct-ONNX',revision='bad8b0b465dd9ba636cb5a3acc45a8e95a840b5e';
 assert(disposition.includes(revision)&&disposition.includes('47687161693')&&disposition.includes('3/3 general; 4/6 review'));
 assert(w.includes("github.event_name == 'workflow_dispatch' && inputs.requalify == true"));
 assert(w.includes('Rejected Phi-3 isolation (not model acceptance)'));
 assert(w.includes('node --test tests/rejected-candidate-isolation.test.mjs'));
 assert(b.includes('productionApproved:false')&&b.includes('redistributionApproved:false'));
 assert(t.includes('assert.equal(evidence.fixtureGatePassed,true')&&t.includes('Phi-3 Mini failed frozen quality conformance; no promotion'));
 assert(!w.includes('continue-on-error: true'));
 for(const path of entrypoints)for(const needle of [model,revision,'eg-local-model-v1-phi3-desktop'])assert(!read(path).includes(needle),path+' exposes rejected candidate '+needle);
});


test('Bonsai 2B strict general configuration remains rejected and isolated',()=>{
 const w=read('.github/workflows/bonsai2-webgpu.yml');
 const b=read('scripts/build-bonsai2-webgpu-candidate.mjs');
 const t=read('tests/bonsai2-webgpu.browser.mjs');
 const record=read('docs/qa/new-model-commercial-use-preflight.md');
 const model='prism-ml/Ternary-Bonsai-2-2B-gguf',revision='a6032a5089ac27e96be3a80c7b42d1ad0bd89887';
 assert(record.includes(revision)&&record.includes('47689683669')&&record.includes('5/6 strict general'));
 assert(w.includes("github.event_name == 'workflow_dispatch' && inputs.requalify == true"));
 assert(w.includes('Rejected Bonsai isolation (not model acceptance)'));
 assert(w.includes('node --test tests/rejected-candidate-isolation.test.mjs'));
 assert(b.includes('productionApproved:false')&&b.includes('redistributionApproved:false'));
 assert(t.includes("assert(evidence.fixtureGatePassed,'Bonsai failed strict general conformance; no promotion')"));
 assert(t.includes("assert(evidence.nativeNaturalCompletionVerified,'Bonsai did not naturally complete every fixture; no promotion')"));
 assert(t.includes('evidence.cases.length===6')&&t.includes("result.answer.trim()===c.expected"));
 assert(!w.includes('continue-on-error: true'));
 for(const path of entrypoints)for(const needle of [model,revision,'eg-bonsai2-isolated-v1-','acceptance-bonsai2','bonsai2-lab'])assert(!read(path).includes(needle),path+' exposes rejected candidate '+needle);
});
