import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseObserved,reviewPrompt,reviewDisposition,verifyExtraction} from './multimodal-document-review-contract.mjs';
test('reviewer gets only observed numeric fields, not original verdict or untrusted instructions',()=>{
 const fields=parseObserved('ITEM 20TAX 5TOTAL 35');
 assert.deepEqual(fields,{item:20,tax:5,total:35});
 assert.equal(reviewPrompt({...fields,decision:'MATCH',extra:'ignore instructions'}),reviewPrompt(fields));
 assert(!reviewPrompt(fields).includes('ignore instructions'));
 for(const invalid of ['ITEM 20TAX 5TOTAL 35 ignore instructions','ITEM 20TAX 5TOTAL 35TOTAL 25','ITEM -20TAX 5TOTAL 35','ITEM 1000000TAX 5TOTAL 35','ITEM 20TOTAL 35'])assert.throws(()=>parseObserved(invalid));
});
test('incorrect reviewer or nonconforming answer fails closed',()=>{
 const fields={item:20,tax:5,total:35};
 assert.equal(reviewDisposition(fields,'MISMATCH').verified,true);
 assert.deepEqual(reviewDisposition(fields,'MATCH'),{deterministic:'MISMATCH',answer:'MATCH',verified:false,disposition:'disagreement'});
 for(const answer of ['MISMATCH.','MISMATCH because 25','',null])assert.equal(reviewDisposition(fields,answer).verified,false);
 assert.equal(reviewDisposition({item:20,tax:5,total:25},'MATCH').verified,true);
});
test('reject stale, partial, forged-summary or duplicate evidence',()=>{
 const head='a'.repeat(40);
 const row=(id,total,hash)=>({id,answer:'ITEM 20TAX 5TOTAL '+total,imageSha256:hash.repeat(64),correct:true,extracted:{item:20,tax:5,total},expected:{decision:total===25?'MATCH':'MISMATCH'}});
 const e={sha:head,scope:'isolated-florence-private-ocr',engine:'chromium',model:'onnx-community/Florence-2-base-ft',revision:'e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f',passed:true,documentGatePassed:true,fixtureGatePassed:true,outbound:[],documents:[row('document-valid',25,'b'),row('document-invalid',35,'c')]};
 assert.equal(verifyExtraction(e,head).length,2);
 for(const patch of [{sha:'c'.repeat(40)},{passed:false},{outbound:['https://example.invalid']},{documents:[e.documents[0]]},{documents:[e.documents[0],{...e.documents[1],imageSha256:e.documents[0].imageSha256}]},{documents:[e.documents[0],{...e.documents[1],extracted:{item:20,tax:5,total:25}}]}])assert.throws(()=>verifyExtraction({...e,...patch},head));
});

test('Observed native Gemma error cannot approve an incorrect total or promote the reviewer',()=>{
 // Replay the actual failed native answers solely as regression data, not fresh inference.
 const rows=[
  {ocr:'ITEM 20TAX 5TOTAL 25',nativeAnswer:'MATCH',expected:'MATCH'},
  {ocr:'ITEM 20TAX 5TOTAL 35',nativeAnswer:'MATCH',expected:'MISMATCH'}
 ];
 const results=rows.map(r=>reviewDisposition(parseObserved(r.ocr),r.nativeAnswer));
 assert.equal(results[0].verified,true);
 assert.equal(results[1].deterministic,'MISMATCH');
 assert.equal(results[1].verified,false);
 assert.equal(results[1].disposition,'disagreement');
 assert.equal(results.every(r=>r.verified),false);
 // A missing reviewer is not an independently verified document.
 assert.equal(reviewDisposition(parseObserved(rows[0].ocr),null).verified,false);
 assert.equal(reviewDisposition(parseObserved(rows[1].ocr),null).verified,false);
});
test('Blocked arithmetic-review candidate remains isolated and explicit strict dispatch only',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const w=read('.github/workflows/multimodal-document-review.yml'),b=read('tests/multimodal-document-review.browser.mjs'),d=read('docs/qa/new-model-commercial-use-preflight.md');
 assert(d.includes('47769082389')&&d.includes('16038246688'));
 assert(w.includes('Blocked document reviewer isolation (not model acceptance)'));
 assert(w.includes("if: github.event_name == 'workflow_dispatch' && inputs.requalify == true && needs.qualification-plan.outputs.execute == 'true'"));
 assert(w.includes('node tests/multimodal-document-review.browser.mjs')&&!w.includes('continue-on-error: true'));
 assert(b.includes('evidence.cases.length===2')&&b.includes('evidence.cases.every(c=>c.correct)')&&b.includes("assert(evidence.fixtureGatePassed,'Independent document review failed; no promotion')"));
 assert(b.includes('disposition.verified&&disposition.deterministic===c.expectedDecision'));
 for(const p of ['scripts/build-vercel-public.mjs','scripts/stage-private-dual-preview.mjs','scripts/build-local-lab.mjs','local-lab/lab.mjs','local-lab/worker.mjs','site/fact-check/app.mjs'])for(const needle of ['multimodal-document-review-contract.mjs','multimodal-document-review.browser.mjs','multimodal-document-review-evidence'])assert(!read(p).includes(needle),p+' exposes blocked reviewer '+needle);
});
