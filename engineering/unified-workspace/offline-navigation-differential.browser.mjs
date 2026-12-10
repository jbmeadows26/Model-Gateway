// Controlled differential only. Never substitute for actual native offline acceptance.
// Same frozen root SW template; controlled child registrations (no models or inference).
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
const engine=process.env.LOCAL_QA_ENGINE,engines={chromium,firefox,webkit};
assert(Object.hasOwn(engines,engine));
const staged=await readFile('scripts/stage-private-dual-preview.mjs','utf8');
const prefix="writeFileSync(join(out,'private-dual-offline-sw.js'),header+";
const line=staged.split('\n').find(x=>x.startsWith(prefix));
assert(line?.endsWith(');'));
const template=JSON.parse(line.slice(prefix.length,-2));
const cache='eg-private-dual-shell-differential';
const rootWorker='const cacheName='+JSON.stringify(cache)+';\nconst assets=new Set(["/workspace"]),runtimeAssets=new Map([]);\n'+template;
const hash=s=>createHash('sha256').update(s).digest('hex');
const cases=[
 {id:'three-scopes-no-route-existing-registration',children:true,route:false,transport:'offline',closeBefore:false,registration:'existing',updateViaCache:'imports'},
 {id:'three-scopes-no-route-cache-all',children:true,route:false,transport:'offline',closeBefore:false,registration:'existing',updateViaCache:'all'},
 {id:'three-scopes-no-route-cache-all-no-registration',children:true,route:false,transport:'offline',closeBefore:false,registration:'never',updateViaCache:'all'},
 {id:'root-only-route',children:false,route:true,transport:'offline',closeBefore:false},
 {id:'three-scopes-route',children:true,route:true,transport:'offline',closeBefore:false},
 {id:'three-scopes-no-route',children:true,route:false,transport:'offline',closeBefore:false},
 {id:'three-scopes-close-first',children:true,route:true,transport:'offline',closeBefore:true},
 {id:'three-scopes-server-deny-control',children:true,route:true,transport:'server-deny-only',closeBefore:false},
];
const evidence={schema:'eg.workspace.offline-differential.v1',engine,commit:process.env.GATEWAY_TEST_SHA,scope:'controlled root template and child registrations; no model inference; no native qualification',templateSha256:hash(template),cases:[]};
const childWorker='self.addEventListener("install",e=>e.waitUntil(self.skipWaiting()));self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));self.addEventListener("fetch",()=>{});';
for(const spec of cases){
 const row={...spec,setup:false,serverRequests:[],outbound:[],navigation:null};evidence.cases.push(row);
 const registration=spec.registration??'always',updateViaCache=spec.updateViaCache??'imports';
 const source=JSON.stringify({scope:'/',updateViaCache});
 const boot=registration==='never'?'':registration==='existing'?`if(navigator.onLine!==false)navigator.serviceWorker.getRegistration('/').then(r=>{if(!r)return navigator.serviceWorker.register('/private-dual-offline-sw.js',${source});}).catch(()=>{});`:`if(navigator.onLine!==false)navigator.serviceWorker.register('/private-dual-offline-sw.js',${source}).catch(()=>{});`;
 const workspace='<!doctype html><title>Controlled workspace</title><main>OFFLINE SHELL</main><script>'+boot+'</script>';
 const expected=hash(workspace);row.workspaceSha256=expected;
 let phase='setup',browser,context,profile,server;
 try{
  server=createServer((req,res)=>{
   const pathname=new URL(req.url,'http://localhost').pathname;
   if(phase==='private'){
    const headers={};for(const k of ['service-worker','sec-fetch-dest','sec-fetch-mode','cache-control','pragma'])if(req.headers[k])headers[k]=req.headers[k];
    row.serverRequests.push({method:req.method,path:pathname,headers});
    res.writeHead(503).end();return;
   }
   let body,type;
   if(pathname==='/workspace'){body=workspace;type='text/html';}
   else if(pathname==='/private-dual-offline-sw.js'){body=rootWorker;type='text/javascript';}
   else if(/^\/local-(vision|speech)\/$/.test(pathname)){body='<!doctype html><title>Controlled installer</title>';type='text/html';}
   else if(/^\/local-(vision|speech)\/sw\.js$/.test(pathname)){body=childWorker;type='text/javascript';}
   if(req.method!=='GET'||body===undefined){res.writeHead(404).end();return;}
   res.writeHead(200,{'Content-Type':type,...(type==='text/javascript'&&spec.updateViaCache?{'Cache-Control':'public, max-age=86400'}:{})}).end(body);
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const origin='http://127.0.0.1:'+server.address().port;
  profile=await mkdtemp(join(tmpdir(),'eg-sw-differential-'));
  const opts={viewport:{width:390,height:844},...(engine==='firefox'?{}:{isMobile:true,hasTouch:true})};
  if(engine==='chromium'){browser=await engines[engine].launch();context=await browser.newContext(opts);}
  else context=await engines[engine].launchPersistentContext(profile,opts);
  const page=context.pages()[0]??await context.newPage();page.setDefaultTimeout(15000);
  context.on('request',request=>{const u=new URL(request.url());if(!['blob:','data:','about:'].includes(u.protocol)&&u.origin!==origin)row.outbound.push(u.origin);});
  if(spec.route)await context.route(u=>u.origin!==origin,r=>r.abort());
  await page.goto(origin+'/workspace',{timeout:15000});
  if(registration==='never')await page.evaluate(async updateViaCache=>{await navigator.serviceWorker.register('/private-dual-offline-sw.js',{scope:'/',updateViaCache});},updateViaCache);
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/private-dual-offline-sw.js'),null,{timeout:15000});
  if(spec.children)for(const scope of ['/local-vision/','/local-speech/']){
   const child=await context.newPage();
   await child.goto(origin+scope,{timeout:15000});
   await child.evaluate(async ({scope,updateViaCache})=>{await navigator.serviceWorker.register(scope+'sw.js',{scope,updateViaCache});},{scope,updateViaCache});
   await child.waitForFunction(scope=>navigator.serviceWorker.controller?.scriptURL.endsWith(scope+'sw.js'),scope,{timeout:15000});
   await child.close();
  }
  const snapshot=p=>p.evaluate(async cacheName=>{
   const reg=await navigator.serviceWorker.getRegistrations();
   const names=await caches.keys();
   let digest=null;if(names.includes(cacheName)){
    const response=await (await caches.open(cacheName)).match(location.origin+'/workspace');
    if(response)digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await response.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
   }
   return {digest,online:navigator.onLine,controller:navigator.serviceWorker.controller?.scriptURL??null,registrations:reg.map(r=>({scope:r.scope,active:r.active?.scriptURL??null,waiting:r.waiting?.scriptURL??null,installing:r.installing?.scriptURL??null,updateViaCache:r.updateViaCache}))};
  },cache);
  row.before=await snapshot(page);
  assert.equal(row.before.digest,expected);
  assert.equal(row.before.registrations.length,spec.children?3:1);
  assert(row.before.registrations.every(r=>r.updateViaCache===updateViaCache));
  row.setup=true;
  let cold;
  if(spec.closeBefore){cold=await context.newPage();await page.close();}
  phase='private';
  if(spec.transport==='offline')await context.setOffline(true);
  if(!cold){cold=await context.newPage();await page.close();}
  try{
   const response=await cold.goto(origin+'/workspace',{timeout:15000});
   row.navigation={status:response?.status()??null,body:await cold.locator('main').textContent({timeout:3000}),after:await snapshot(cold)};
  }catch(e){row.navigation={error:String(e)};}
  // Observe late browser-initiated update requests separately; no successful
  // private-phase server response is permitted in ANY diagnostic case.
  await new Promise(resolve=>setTimeout(resolve,1500));
  row.strictColdPass=spec.transport==='offline'&&row.navigation.status===200&&row.navigation.body==='OFFLINE SHELL'&&row.navigation.after?.digest===expected&&row.serverRequests.length===0&&row.outbound.length===0;
 }catch(e){row.setupError=String(e);}
 finally{
  await context?.close().catch(()=>{});await browser?.close().catch(()=>{});
  if(server?.listening)await new Promise(r=>server.close(r));
  if(profile)await rm(profile,{recursive:true,force:true});
 }
}
await mkdir('workspace-storage-evidence',{recursive:true});
await writeFile('workspace-storage-evidence/offline-differential-'+engine+'.json',JSON.stringify(evidence,null,2));
console.log(JSON.stringify(evidence));
assert(evidence.cases.every(r=>r.setup&&r.navigation&&r.outbound.length===0),'Diagnostic setup or evidence incomplete');
// Diagnostic success means all observations collected, NOT strict cold acceptance.
