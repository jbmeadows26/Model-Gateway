import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium,webkit,firefox} from 'playwright';
const engine=process.env.LOCAL_QA_ENGINE;
assert(['chromium','webkit','firefox'].includes(engine),'explicit supported browser required');
const js=await readFile(new URL('../scripts/device-resource-lease.mjs',import.meta.url));
const server=createServer((req,res)=>{
 if(req.url==='/lease.mjs'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
 else {res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Resource lease test</title>');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await ({chromium,webkit,firefox})[engine].launch({headless:true});
 const context=await browser.newContext();
 const a=await context.newPage(),b=await context.newPage();
 const url='http://127.0.0.1:'+server.address().port;
 for(const page of [a,b]){
  await page.goto(url);
  await page.evaluate(async()=>{const m=await import('/lease.mjs');window.lease=m.withDeviceResourceLease;window.lockName=m.DEVICE_RESOURCE_LOCK;window.events=[];});
 }
 const available=await a.evaluate(()=>typeof navigator.locks?.request==='function');
 if(!available){
  // Explicit negative capability case, not an emulated successful lock or skip.
  const rejected=await a.evaluate(async()=>{try{await lease({work:()=>{events.push('unsafe');},dispose:()=>true});return false;}catch(e){return /coordination unavailable/.test(e.message)&&events.length===0;}});
  assert(rejected,'unsupported backend must fail closed');
  console.log(JSON.stringify({engine,lockAvailable:false,unsupportedRejected:true,crossTabAcceptance:false}));
  throw Error('Native cross-tab support not established; gate remains open.');
 }
 async function start(page,name){
  await page.evaluate(name=>{window.abortJob=new AbortController();window.job=lease({signal:abortJob.signal,work:async signal=>{events.push(name+':start');await new Promise(r=>window.finishWork=r);signal.throwIfAborted();return name;},dispose:async()=>{events.push(name+':dispose');await new Promise(r=>window.finishDispose=r);events.push(name+':settled');return true;}}).then(value=>({value}),error=>({error:error.message}));},name);
 }
 async function waitEvent(page,event){await page.waitForFunction(e=>events.includes(e),event,{timeout:10000});}
 async function waitPending(page){await page.waitForFunction(async()=>{const q=await navigator.locks.query();return q.pending.some(l=>l.name===lockName);},null,{timeout:10000});}
 await start(a,'a');await waitEvent(a,'a:start');await start(b,'b');await waitPending(b);
 assert.deepEqual(await b.evaluate(()=>events),[],'second tab starts before first settles');
 await a.evaluate(()=>{abortJob.abort(new Error('cancel active'));finishWork();});await waitEvent(a,'a:dispose');
 assert.deepEqual(await b.evaluate(()=>events),[],'cancellation must not release during disposal');
 await a.evaluate(()=>finishDispose());assert.equal((await a.evaluate(()=>job)).error,'cancel active');
 await waitEvent(b,'b:start');
 await start(a,'queued');await waitPending(a);await a.evaluate(()=>abortJob.abort(new Error('cancel queued')));
 assert.equal((await a.evaluate(()=>job)).error,'cancel queued');
 assert(!await a.evaluate(()=>events.includes('queued:start')),'cancelled waiter dispatched');
 await b.evaluate(()=>finishWork());await waitEvent(b,'b:dispose');await b.evaluate(()=>finishDispose());assert.equal((await b.evaluate(()=>job)).value,'b');
 await start(a,'recovery');await waitEvent(a,'recovery:start');await a.evaluate(()=>finishWork());await waitEvent(a,'recovery:dispose');await a.evaluate(()=>finishDispose());assert.equal((await a.evaluate(()=>job)).value,'recovery');
 // Failed disposal quarantines the lock until document termination.
 const quarantined=await a.evaluate(async()=>{try{await lease({work:()=>1,dispose:()=>false});return false;}catch(e){return /quarantined/.test(e.message);}});
 assert(quarantined);await start(b,'after-quarantine');await waitPending(b);assert(!await b.evaluate(()=>events.includes('after-quarantine:start')));
 await a.close();await waitEvent(b,'after-quarantine:start');await b.evaluate(()=>finishWork());await waitEvent(b,'after-quarantine:dispose');await b.evaluate(()=>finishDispose());assert.equal((await b.evaluate(()=>job)).value,'after-quarantine');
 console.log(JSON.stringify({engine,lockAvailable:true,crossTabAcceptance:true,checks:['exclusive cross-tab queue','active cancellation holds until disposal','queued cancellation never dispatches','successful recovery','failed cleanup quarantine','lock release on document termination'],inference:false,physicalDevice:false}));
}finally{try{await browser?.close();}finally{await new Promise(r=>server.close(r));}}
