// Native CacheStorage lifecycle diagnostic: public controlled bytes, not inference.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const engine=process.env.LOCAL_QA_ENGINE,engines={chromium,webkit,firefox};
assert(Object.hasOwn(engines,engine));
const workerSource="self.onmessage=async({data:{name,key}})=>{try{const names=await caches.keys();if(!names.includes(name)){self.postMessage({names,keys:[],value:null,origin:self.location.origin});return;}const c=await caches.open(name),r=await c.match(key);self.postMessage({names,keys:(await c.keys()).map(x=>x.url),value:r?await r.text():null,origin:self.location.origin});}catch(e){self.postMessage({error:String(e)});}};";
const server=createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(req.method!=='GET'){res.writeHead(403).end();return;}
 if(p==='/worker.js'){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'}).end(workerSource);return;}
 if(p==='/sw.js'){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'}).end("self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));");return;}
 res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end('<!doctype html><title>Controlled storage diagnostic</title>');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const evidence={engine,commit:process.env.GATEWAY_TEST_SHA,scope:'controlled CacheStorage lifecycle; no model inference',cases:[]};
const profiles=await mkdtemp(join(tmpdir(),'workspace-cache-diagnostic-'));let browser,context;
async function snapshot(page,name,key){return page.evaluate(async({name,key})=>{const names=await caches.keys();let value=null,keys=[],sha256=null;
 if(names.includes(name)){const c=await caches.open(name);keys=(await c.keys()).map(x=>x.url);const r=await c.match(key);if(r){value=await r.text();sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');}}
 const w=new Worker('/worker.js');let worker;try{worker=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('worker diagnostic timeout')),10000);w.onmessage=e=>{clearTimeout(timer);resolve(e.data);};w.onerror=e=>{clearTimeout(timer);reject(Error(e.message));};w.postMessage({name,key});});}finally{w.terminate();}
 return {origin:location.origin,controller:navigator.serviceWorker.controller?.scriptURL??null,names,keys,value,sha256,worker,estimate:await navigator.storage.estimate()};},{name,key});}
async function open(path){const p=await context.newPage();await p.goto(origin+path);await p.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;});await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000});return p;}
async function run(mode,recreate){
 const entry={mode,recreate,phases:[]};evidence.cases.push(entry);
 const name='eg-controlled-'+mode+'-'+recreate,key=origin+'/artifact/'+mode+'-'+recreate,expected='pinned public diagnostic bytes';
 const workspace=await open('/workspace');const installer=await open('/installer/');
 // Simulate an initial existence check and exact delete/reopen pattern used by the installer.
 await installer.evaluate(async({name,key,expected,recreate})=>{await caches.open(name);if(recreate)await caches.delete(name);const c=await caches.open(name);await c.put(key,new Response(expected));},{name,key,expected,recreate});
 const record=async(phase,p)=>{const observed=await snapshot(p,name,key);entry.phases.push({phase,...observed});return observed;};
 const installed=await record('installer-before-close',installer);assert.equal(installed.value,expected);assert.equal(installed.worker.value,expected);
 await record('workspace-before-installer-close',workspace);
 await installer.close();await record('workspace-after-installer-close',workspace);
 await workspace.reload();await record('workspace-cold-reload',workspace);
 await workspace.close();const reopened=await open('/workspace');await record('workspace-after-last-page-close',reopened);
 await reopened.close();entry.allPhasesReadable=entry.phases.every(x=>x.value===expected&&x.worker.value===expected);
}
try{
 for(const mode of ['temporary','persistent']){
  if(mode==='temporary'){browser=await engines[engine].launch();context=await browser.newContext();}
  else context=await engines[engine].launchPersistentContext(join(profiles,engine));
  try{for(const recreate of [false,true])await run(mode,recreate);}finally{await context.close();await browser?.close();browser=null;context=null;}
 }
 evidence.completed=true;
 // A divergence is an observed storage failure, never a passing persistence gate.
 assert(evidence.cases.every(x=>x.allPhasesReadable),'Controlled storage visibility failed in one or more lifecycle cases');
}catch(e){evidence.failure=String(e);throw e;}finally{await context?.close().catch(()=>{});await browser?.close().catch(()=>{});await mkdir('workspace-storage-evidence',{recursive:true});await writeFile('workspace-storage-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));await rm(profiles,{recursive:true,force:true});await new Promise(r=>server.close(r));}
