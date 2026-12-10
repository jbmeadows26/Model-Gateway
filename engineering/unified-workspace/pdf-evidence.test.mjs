import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRasterReceipt,summarizePdfEvidence} from './pdf-evidence.mjs';
const doc='a'.repeat(64);
async function receipt(){
 const bytes=new Uint8Array(33);bytes.set([137,80,78,71,13,10,26,10]);const d=new DataView(bytes.buffer);d.setUint32(8,13);bytes.set(new TextEncoder().encode('IHDR'),12);d.setUint32(16,10);d.setUint32(20,20);
 const imageSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 return {blob:new Blob([bytes],{type:'image/png'}),page:1,documentSha256:doc,imageSha256,width:10,height:20,rotation:0,scale:1,source:'pdf-page-raster',ocr:'not-run'};
}
test('controlled raster receipt binds exact bytes, dimensions and document; no blob retention',async()=>{const raw=await receipt(),r=await validateRasterReceipt(raw,doc);assert.equal(r.imageSha256,raw.imageSha256);assert.equal(r.blob,undefined);for(const patch of [{documentSha256:'b'.repeat(64)},{imageSha256:'b'.repeat(64)},{width:11},{ocr:'passed'},{page:0}])await assert.rejects(validateRasterReceipt({...raw,...patch},doc));const c=new AbortController();c.abort();await assert.rejects(validateRasterReceipt(raw,doc,c.signal));});
test('scanned/mixed evidence stays partial and no OCR approval is manufactured',async()=>{const r=await validateRasterReceipt(await receipt(),doc);const p={number:1,classification:'text-present',imageOperators:'image-operator-present',raster:r};const record={schema:'gateway.pdf-extraction.candidate.v1',parserVersion:'6.5.438',sha256:doc,pages:[p]};const chunked={schema:'gateway.pdf-chunks.candidate.v1',documentSha256:doc,pages:[{page:1,classification:'text-present',chunkCount:1}],chunks:[]};const out=summarizePdfEvidence(record,chunked,[r]);assert.equal(out.partial,true);assert.equal(out.ocr,'not-run');assert.equal(out.productionApproved,false);assert.throws(()=>summarizePdfEvidence(record,chunked,[]));assert.throws(()=>summarizePdfEvidence(record,chunked,[r,r]));assert.throws(()=>summarizePdfEvidence(record,chunked,[{...r,imageSha256:'b'.repeat(64)}]));});
