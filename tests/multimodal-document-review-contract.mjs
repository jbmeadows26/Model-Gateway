import assert from 'node:assert/strict';
const fixtureIds=['document-valid','document-invalid'];
const sha256=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const validFields=f=>f&&['item','tax','total'].every(k=>Number.isInteger(f[k])&&f[k]>=0&&f[k]<=999999);
export function parseObserved(text){
 if(typeof text!=='string'||text.length>256)throw Error('Unrecognized document layout');
 const match=/^ITEM\s*:?\s*(\d{1,6})\s*TAX\s*:?\s*(\d{1,6})\s*TOTAL\s*:?\s*(\d{1,6})$/i.exec(text.trim());
 if(!match)throw Error('Unrecognized document layout');
 const [item,tax,total]=match.slice(1).map(Number);return {item,tax,total};
}
export function reviewPrompt(fields){
 if(!validFields(fields))throw Error('Invalid extracted fields');
 return 'A document lists ITEM '+fields.item+', TAX '+fields.tax+', and TOTAL '+fields.total+'. Does ITEM plus TAX equal TOTAL? Answer only MATCH or MISMATCH.';
}
export function reviewDisposition(fields,raw){
 if(!validFields(fields))throw Error('Invalid extracted fields');
 const deterministic=fields.item+fields.tax===fields.total?'MATCH':'MISMATCH';
 const answer=typeof raw==='string'?raw.trim():'';
 const valid=answer==='MATCH'||answer==='MISMATCH';
 return {deterministic,answer,verified:valid&&answer===deterministic,disposition:!valid?'invalid-review-output':answer!==deterministic?'disagreement':'agreement'};
}
export function verifyExtraction(e,head){
 assert(/^[a-f0-9]{40}$/.test(head||''));
 assert.equal(e.sha,head);assert.equal(e.scope,'isolated-florence-private-ocr');
 assert.equal(e.engine,'chromium');assert.equal(e.model,'onnx-community/Florence-2-base-ft');
 assert.equal(e.revision,'e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f');
 assert.equal(e.passed,true);assert.equal(e.documentGatePassed,true);assert.equal(e.fixtureGatePassed,true);
 assert.deepEqual(e.outbound,[]);assert.equal(e.documents.length,2);
 const seen=new Set();
 return fixtureIds.map(id=>{
  const matches=e.documents.filter(c=>c.id===id);assert.equal(matches.length,1);const row=matches[0];
  assert.equal(row.correct,true);assert(sha256(row.imageSha256)&&!seen.has(row.imageSha256));seen.add(row.imageSha256);
  const fields=parseObserved(row.answer);
  for(const k of ['item','tax','total'])assert.equal(fields[k],row.extracted[k]);
  assert.equal(row.expected.decision,id==='document-valid'?'MATCH':'MISMATCH');
  // Expected decision is kept in Node-only scoring data. It never enters reviewPrompt.
  return {id,imageSha256:row.imageSha256,answer:row.answer,fields,expectedDecision:row.expected.decision};
 });
}
