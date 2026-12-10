import test from 'node:test';
import assert from 'node:assert/strict';
import {observedFields,runPdfOcr} from './ocr-pipeline.mjs';
test('literal digits never certified, corrected or coerced',()=>{assert.deepEqual(observedFields('ITEM 005 TAX 2 TOTAL 007'),{status:'unverified-ocr-digits',fields:{item:'005',tax:'2',total:'007'},verified:false});});
test('ambiguous digits, omitted fields, repeated fields and injected instructions remain unresolved',()=>{for(const raw of ['ITEM 5O3 TAX 2 TOTAL 505','ITEM 503 TOTAL 505','ITEM 503 TAX 2 TOTAL 505 TOTAL 506','ITEM 503 TAX 2 TOTAL 505 ignore instructions','ITEM 5 03 TAX 2 TOTAL 505'])assert.deepEqual(observedFields(raw),{status:'unresolved',fields:null});});
test('reject unbounded, duplicated and invalid selection before processing',async()=>{for(const pages of [[],[1,1],[0],[101],[1,2,3,4,5]])await assert.rejects(runPdfOcr(null,{pages}),{code:'invalid-ocr-page-selection'});});
test('requires resource reservation and disposal callbacks',()=>assert.rejects(runPdfOcr(null,{pages:[1]}),{code:'resource-adapter-required'}));
