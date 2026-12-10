import test from 'node:test';
import assert from 'node:assert/strict';
import {extractPdf,PARSER_VERSION,LIMITS} from './ingest.mjs';
import {createOwnedPdfParser} from './owned-parser.mjs';
import {pdfFixture} from './fixtures.mjs';
const never=()=>new Promise(()=>{});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const file=()=>new Blob([pdfFixture()],{type:'application/pdf'});
function setup(makeTask,{terminateError=false}={}){
 let terminated=0,revoked=0;
 const native={version:PARSER_VERSION,PDFWorker:class{destroy(){}},
  getDocument:makeTask};
 const parser=createOwnedPdfParser(native,()=>({url:'test',revoke:()=>{revoked++;}}),{
  createPort:()=>({terminate(){terminated++;if(terminateError)throw Error('terminate failed');}})
 });
 return {parser,counts:()=>({terminated,revoked})};
}
const validDoc=({read=async()=>({done:true}),cancel=async()=>{},onRead=()=>{}}={})=>({
 numPages:1,getPage:async()=>({view:[0,0,100,100],rotate:0,
  streamTextContent:()=>({getReader:()=>({read(){onRead();return read();},cancel,releaseLock(){}})}),cleanup(){}})
});
function deadline(t){t.mock.timers.enable({apis:['setTimeout']});}

test('hung initialization times out, terminates once, rejects late document',async t=>{
 deadline(t);const started=deferred(),late=deferred();
 const {parser,counts}=setup(()=>{started.resolve();return {promise:late.promise,destroy:never};});
 const pending=extractPdf(file(),{parser});const assertion=assert.rejects(pending,{code:'deadline'});
 await started.promise;t.mock.timers.tick(LIMITS.deadlineMs);await assertion;
 late.resolve(validDoc());await Promise.resolve();assert.deepEqual(counts(),{terminated:1,revoked:1});assert.equal(parser.isReleased(),true);
});
test('abort during nonsettling read and cancel does not strand the worker',async()=>{
 const entered=deferred(),controller=new AbortController();let calls=0;
 const {parser,counts}=setup(()=>({promise:Promise.resolve(validDoc({read:never,cancel:()=>{calls++;return never();},onRead:entered.resolve})),destroy:never}));
 const pending=extractPdf(file(),{parser,signal:controller.signal});const assertion=assert.rejects(pending,{code:'cancelled'});
 await entered.promise;controller.abort();await assertion;
 assert.equal(calls,1);assert.deepEqual(counts(),{terminated:1,revoked:1});assert.equal(parser.isReleased(),true);
});
test('successful extraction cannot return if cooperative destroy hangs',async t=>{
 deadline(t);const entered=deferred();
 const {parser,counts}=setup(()=>({promise:Promise.resolve(validDoc()),destroy(){entered.resolve();return never();}}));
 const pending=extractPdf(file(),{parser});const assertion=assert.rejects(pending,{code:'deadline'});
 await entered.promise;t.mock.timers.tick(LIMITS.deadlineMs);await assertion;
 assert.deepEqual(counts(),{terminated:1,revoked:1});assert.equal(parser.isReleased(),true);
});
test('normal cleanup and subsequent valid job use fresh ports',async()=>{
 const {parser,counts}=setup(()=>({promise:Promise.resolve(validDoc()),destroy:async()=>{}}));
 for(let i=0;i<2;i++){const result=await extractPdf(file(),{parser});assert.equal(result.pages.length,1);assert.equal(parser.isReleased(),true);}
 assert.deepEqual(counts(),{terminated:2,revoked:2});
});
test('failed hard termination is not reported as release',async()=>{
 const {parser}=setup(()=>({promise:Promise.resolve(validDoc()),destroy:async()=>{}}),{terminateError:true});
 await assert.rejects(extractPdf(file(),{parser}),{code:'parser-termination-failed'});
 assert.equal(parser.isReleased(),false);
 await assert.rejects(extractPdf(file(),{parser}),{code:'parser-rejected'});
});
