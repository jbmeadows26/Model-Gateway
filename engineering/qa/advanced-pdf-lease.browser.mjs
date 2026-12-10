// Controlled parser failure injection; actual browser Worker and origin-wide Web Locks.
// This is not PDF.js/OCR quality qualification or independent approval.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
const sourceHead='7be7f1d90a327891e02503f9baf0dcb90ec4d896';
const resourceHead='0a954c03512ff140368130615a8f41e5c8ef205e';
const paths={
 '/ingest.mjs':['pdf-source/engineering/advanced-pdf/ingest.mjs','eec4ba47e340cc41b7b41e65bd806afa7be11127'],
 '/owned-parser.mjs':['pdf-source/engineering/advanced-pdf/owned-parser.mjs','ac72c28e1f8fb5c3d2e874b3a29e76fbcf2c1cb8'],
 '/ocr-pipeline.mjs':['pdf-source/engineering/advanced-pdf/ocr-pipeline.mjs','fa19de38eabd047e3bd779975c7e7415ef6f82bb'],
 '/lease.mjs':['resource-source/scripts/device-resource-lease.mjs','15656b66c87a6748649b9f515c97c61b42c02cca'],
};
const evidence={schema:'eg.pdf.cross-tab-lease.v1',head:process.env.GATEWAY_TEST_SHA,sourceHead,resourceHead,scope:'controlled parser faults, actual Chromium Workers and Web Locks; no inference',sourceBlobs:{},cases:[],unexpectedRequests:[],passed:false};
const assets=new Map();
for(const [url,[file,expected]] of Object.entries(paths)){
 const b=await readFile(file),sha=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
 assert.equal(sha,expected,'Source blob drift: '+file);evidence.sourceBlobs[url]=sha;assets.set(url,b);
}
const harness=`
import {createOwnedPdfParser} from './owned-parser.mjs';
import {PARSER_VERSION} from './ingest.mjs';
import {runPdfOcr} from './ocr-pipeline.mjs';
import {withDeviceResourceLease,DEVICE_RESOURCE_LOCK} from './lease.mjs';
const never=()=>new Promise(()=>{});
export function start({hang=false,failTerminate=false,holdDispose=false}={}){
 const state={created:0,terminated:0,revoked:0,beats:0,disposeEntered:false,finished:false,error:null};
 const c=new AbortController();
 let release,resolveLate;const barrier=new Promise(r=>release=r);
 const validDoc={numPages:1,getPage:async()=>({view:[0,0,100,100],rotate:0,
 streamTextContent(){let i=0;return new ReadableStream({pull(ctrl){if(i++)ctrl.close();else ctrl.enqueue({items:[{str:'TEXT',transform:[1,0,0,1,0,0],width:10,height:10}]});}});},getOperatorList:async()=>({fnArray:[]}),cleanup(){}})};
 const parser=createOwnedPdfParser({version:PARSER_VERSION,OPS:{},PDFWorker:class{destroy(){}},getDocument:()=>({promise:hang?new Promise(r=>resolveLate=r):Promise.resolve(validDoc),destroy:hang?never:async()=>{}})},()=>{const url=URL.createObjectURL(new Blob(['setInterval(()=>postMessage("beat"),20)'],{type:'text/javascript'}));return {url,revoke:()=>{state.revoked++;URL.revokeObjectURL(url);}};},{createPort:url=>{state.created++;const worker=new Worker(url,{type:'module'});worker.onmessage=()=>state.beats++;return {terminate(){if(failTerminate)throw Error('injected termination failure');state.terminated++;worker.terminate();}};}});
 const file=new Blob(['%PDF-1.4\\n%%EOF\\n'],{type:'application/pdf'});
 window.job={state,c,release,late:()=>resolveLate?.(validDoc),parser};
 window.job.promise=runPdfOcr(file,{parser,pages:[1],signal:c.signal,withLease:withDeviceResourceLease,recognize:()=>{throw Error('unexpected OCR');},dispose:async()=>{state.disposeEntered=true;if(holdDispose)await barrier;return true;}}).then(x=>{state.result=x.pages[0].status;state.finished=true;},e=>{state.error=e.message;state.errorName=e.name;state.errorCode=e.code??null;state.isAbortReason=e===c.signal.reason;state.finished=true;});
}
export async function locks(){const r=await navigator.locks.query();return {held:r.held.filter(x=>x.name===DEVICE_RESOURCE_LOCK).length,pending:r.pending.filter(x=>x.name===DEVICE_RESOURCE_LOCK).length};}
window.h={start,locks};
`;
assets.set('/harness.mjs',Buffer.from(harness));
const server=createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');
 if(req.method==='GET'&&u.pathname==='/'&&!u.search){res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'; script-src 'self'; worker-src blob:; connect-src 'self'; img-src 'self'"}).end('<!doctype html><title>Lease QA</title><link rel="icon" href="/favicon.ico"><script type="module" src="/harness.mjs"></script>');return;}
 if(req.method==='GET'&&u.pathname==='/favicon.ico'&&!u.search){res.writeHead(204).end();return;}
 if(req.method==='GET'&&assets.has(u.pathname)&&!u.search){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'}).end(assets.get(u.pathname));return;}
 evidence.unexpectedRequests.push({method:req.method,path:u.pathname});res.writeHead(403).end();
});
await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch();
 for(const failTerminate of [false,true]){
  const row={id:failTerminate?'quarantine-and-close-recovery':'cancel-and-disposal-barrier',passed:false};evidence.cases.push(row);
  const context=await browser.newContext();
  try{
   await context.route(u=>u.origin!==origin&&!['blob:','data:'].includes(u.protocol),r=>{evidence.unexpectedRequests.push({kind:'external',origin:new URL(r.request().url()).origin});return r.abort();});
   const [a,b]=await Promise.all([context.newPage(),context.newPage()]);
   for(const p of [a,b]){await p.goto(origin);await p.waitForFunction(()=>!!window.h,null,{timeout:10000});}
   const wait=(p,fn)=>p.waitForFunction(fn,null,{timeout:10000});
   const snap=p=>p.evaluate(async()=>({state:{...job.state},released:job.parser.isReleased(),locks:await h.locks()}));
   await a.evaluate(failTerminate=>h.start({hang:true,failTerminate,holdDispose:!failTerminate}),failTerminate);
   await wait(a,()=>job.state.beats>0);
   await b.evaluate(()=>h.start());
   await wait(b,async()=> (await h.locks()).pending===1);
   row.before=await snap(a);
   await a.evaluate(()=>job.c.abort());
   await wait(a,()=>job.state.disposeEntered);
   if(failTerminate)await wait(a,()=>job.state.finished);
   row.afterAbort=await snap(a);
   row.secondBeforeRelease=await snap(b);
   assert.deepEqual(row.afterAbort.locks,{held:1,pending:1});
   assert.equal(row.secondBeforeRelease.state.created,0);
   if(failTerminate){
    assert.match(row.afterAbort.state.error,/quarantin/i);assert.equal(row.afterAbort.released,false);assert.equal(row.afterAbort.state.terminated,0);
    await a.close();
   }else{
    assert.equal(row.afterAbort.state.terminated,1);assert.equal(row.afterAbort.state.revoked,1);assert.equal(row.afterAbort.released,true);assert.equal(row.afterAbort.state.finished,false);
    await a.evaluate(()=>job.late());await a.evaluate(()=>job.release());
    await wait(a,()=>job.state.finished);row.firstFinal=await snap(a);
    assert.equal(row.firstFinal.state.errorName,'AbortError');assert.equal(row.firstFinal.state.errorCode,20);assert.equal(row.firstFinal.state.isAbortReason,true);assert.equal(row.firstFinal.state.result,undefined);assert.equal(row.firstFinal.state.terminated,1);assert.equal(row.firstFinal.state.revoked,1);
   }
   await wait(b,()=>job.state.finished);row.secondFinal=await snap(b);
   assert.equal(row.secondFinal.state.result,'text-layer-only');assert.equal(row.secondFinal.state.error,null);assert.equal(row.secondFinal.state.created,1);assert.equal(row.secondFinal.state.terminated,1);assert.equal(row.secondFinal.state.revoked,1);assert.equal(row.secondFinal.released,true);
   await wait(b,async()=>{const l=await h.locks();return l.held===0&&l.pending===0;});
   row.passed=true;
  }catch(e){row.error=String(e);throw e;}finally{await context.close();}
 }
 assert.deepEqual(evidence.unexpectedRequests,[]);evidence.passed=true;
}finally{await browser?.close();await new Promise(r=>server.close(r));await mkdir('pdf-lease-qa-evidence',{recursive:true});await writeFile('pdf-lease-qa-evidence/result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
