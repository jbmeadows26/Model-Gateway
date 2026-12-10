import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium,webkit,firefox} from 'playwright';
const engine=process.env.LOCAL_QA_ENGINE;assert(['chromium','webkit','firefox'].includes(engine));
const modules=new Map(await Promise.all(['device-resource-lease.mjs','device-resource-install.mjs'].map(async f=>['/'+f,await readFile(new URL('../scripts/'+f,import.meta.url))])));
const server=createServer((req,res)=>{if(modules.has(req.url)){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(modules.get(req.url));}else{res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Disposable resource test</title>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await ({chromium,webkit,firefox})[engine].launch();
 const context=await browser.newContext(),a=await context.newPage(),b=await context.newPage(),url='http://127.0.0.1:'+server.address().port;
 for(const p of [a,b]){await p.goto(url);await p.evaluate(async()=>{window.installAdapter=(await import('/device-resource-install.mjs')).runReservedInstall;window.lease=(await import('/device-resource-lease.mjs')).withDeviceResourceLease;window.lockName=(await import('/device-resource-lease.mjs')).DEVICE_RESOURCE_LOCK;window.events=[];});}
 await a.evaluate(async()=>{await (await caches.open('eg-test-user-docs')).put('/sentinel',new Response('preserve'));window.abortInstall=new AbortController();window.job=installAdapter({signal:abortInstall.signal,consent:true,artifactBytes:16,temporaryBytes:0,alreadyVerified:async()=>false,estimate:async()=>{events.push('estimate');return navigator.storage.estimate();},install:async()=>{await (await caches.open('eg-test-model')).put('/partial',new Response('partial'));events.push('write');await new Promise(r=>window.finishWrite=r);return false;},rollback:async()=>{events.push('rollback');await new Promise(r=>window.finishRollback=r);await caches.delete('eg-test-model');return true;}}).then(v=>({v}),e=>({error:e.message}));});
 await a.waitForFunction(()=>events.includes('write'));
 await b.evaluate(()=>{window.job=lease({work:async()=>{events.push('runtime');return (await caches.has('eg-test-model'));},dispose:()=>true});});
 await b.waitForFunction(async()=> (await navigator.locks.query()).pending.some(l=>l.name===lockName));assert.deepEqual(await b.evaluate(()=>events),[]);
 await a.evaluate(()=>{abortInstall.abort(Error('cancel install'));finishWrite();});await a.waitForFunction(()=>events.includes('rollback'));assert.deepEqual(await b.evaluate(()=>events),[]);
 await a.evaluate(()=>finishRollback());assert.match((await a.evaluate(()=>job)).error,/cancel install/);assert.equal(await b.evaluate(()=>job),false);
 assert.equal(await b.evaluate(async()=>await (await (await caches.open('eg-test-user-docs')).match('/sentinel')).text()),'preserve');
 const recovered=await b.evaluate(async()=>installAdapter({consent:true,artifactBytes:16,temporaryBytes:0,alreadyVerified:async()=>false,estimate:()=>navigator.storage.estimate(),install:async()=>{const c=await caches.open('eg-test-model');await c.put('/model',new Response('verified fixture'));return (await (await c.match('/model')).text())==='verified fixture';},rollback:async()=>{await caches.delete('eg-test-model');return true;}}));assert.equal(recovered.state,'verified');
 console.log(JSON.stringify({engine,checks:['native installer/runtime mutual exclusion','cancellation holds through real CacheStorage rollback','unrelated cache preserved','subsequent native storage installation'],inference:false,physicalDevice:false}));
 if(engine==='chromium'){
  await b.evaluate(()=>caches.delete('eg-test-model'));
  const cdp=await context.newCDPSession(b);
  try{
   await cdp.send('Storage.overrideQuotaForOrigin',{origin:url,quotaSize:1024*1024});
   const result=await b.evaluate(async()=>{let attempted=false,rolledBack=false;try{await installAdapter({consent:true,artifactBytes:1024,temporaryBytes:0,alreadyVerified:async()=>false,estimate:()=>navigator.storage.estimate(),install:async()=>{attempted=true;const c=await caches.open('eg-test-quota');await c.put('/oversized',new Response(new Uint8Array(2*1024*1024)));return true;},rollback:async()=>{await caches.delete('eg-test-quota');rolledBack=true;return true;}});return {unexpectedSuccess:true};}catch(e){return {name:e.name,message:e.message,attempted,rolledBack,cacheGone:!await caches.has('eg-test-quota'),sentinel:await (await (await caches.open('eg-test-user-docs')).match('/sentinel')).text()};}});
   console.log(JSON.stringify({engine,quotaOverrideBytes:1024*1024,attemptedWriteBytes:2*1024*1024,result}));
   assert.equal(result.attempted,true,'must reach actual write');assert.equal(result.name,'QuotaExceededError','must observe actual browser quota rejection');assert.equal(result.rolledBack,true);assert.equal(result.cacheGone,true);assert.equal(result.sentinel,'preserve');
  }finally{await cdp.send('Storage.overrideQuotaForOrigin',{origin:url});await cdp.detach();}
 }else console.log(JSON.stringify({engine,actualQuotaExhaustion:'not tested; CDP quota override Chromium only'}));
}finally{try{await browser?.close();}finally{await new Promise(r=>server.close(r));}}
