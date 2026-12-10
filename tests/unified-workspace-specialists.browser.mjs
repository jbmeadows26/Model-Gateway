// Actual model inference through ONE existing workspace UI; online shell only.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {resolve,extname,sep,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const engine=process.env.LOCAL_QA_ENGINE,engines={chromium,webkit,firefox};assert(Object.hasOwn(engines,engine));
const root=resolve('private-dual-preview'),types={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml'};
const evidence={scope:'isolated-unified-specialist-workspace-online-shell',engine,sha:process.env.GATEWAY_TEST_SHA,physicalDevice:false,productionApproved:false,redistributionApproved:false,checks:[],outbound:[],forbidden:[]};
const publicWorkerPaths=new Set(['/private-dual-offline-sw.js','/local-vision/sw.js','/local-speech/sw.js']);
let privatePhase=false;
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost');if(privatePhase){const headers={};for(const k of ['service-worker','sec-fetch-dest','sec-fetch-mode','cache-control','pragma'])if(req.headers[k])headers[k]=req.headers[k];evidence.forbidden.push({method:req.method,path:u.pathname,headers});res.writeHead(503).end();return;}
 if(req.method!=='GET'||u.pathname.startsWith('/api/')){if(privatePhase)evidence.forbidden.push({method:req.method,path:u.pathname});res.writeHead(403).end();return;}
 let p=resolve(root,'.'+decodeURIComponent(u.pathname==='/workspace'?'/workspace.html':u.pathname));if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
 if((await stat(p)).isDirectory())p=resolve(p,'index.html');res.setHeader('Content-Type',types[extname(p)]||'application/octet-stream');
 // Isolated fresh-profile preview: only exact public SW script responses
 // receive the same cache lifetime as the successful diagnostic. No private
 // request is served, and this is not a production caching policy.
 if(publicWorkerPaths.has(u.pathname)&&!u.search)res.setHeader('Cache-Control','public, max-age=86400');
 if(p.endsWith('/worker.mjs'))res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
 res.end(await readFile(p));
}catch{res.writeHead(404).end();}});
const url='https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/47434bbc0cc31505529ab99fd92112b67df3e38e/jfk.wav';
const response=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(response.ok);const speech=Buffer.from(await response.arrayBuffer());assert.equal(speech.length,1940478);assert.equal(createHash('sha256').update(speech).digest('hex'),'aa81c2552465568567e670f3823117e633900d16bd6202346a72f3c8464c74c8');
const reference='And so my fellow Americans ask not what your country can do for you ask what you can do for your country';
function wer(a,b){const tokens=s=>s.toLowerCase().replace(/[^a-z0-9\s]/g,' ').trim().split(/\s+/).filter(Boolean);a=tokens(a);b=tokens(b);let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}return row[b.length]/a.length;}
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
// Read-only observations distinguish shell absence, cache identity and artifact absence.
const cacheSnapshot=async p=>p.evaluate(async()=>{
 const snapshots=[];
 const rootCaches=[];for(const name of (await caches.keys()).filter(n=>n.startsWith('eg-private-dual-shell-'))){const cache=await caches.open(name),response=await cache.match(location.origin+'/workspace');rootCaches.push({name,workspacePresent:!!response,workspaceSHA256:response?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await response.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join(''):null});}
 const reg=await navigator.serviceWorker.getRegistration('/');
 for(const spec of [{scope:'/local-vision/',shell:'eg-local-shell-v1-smolvlm-vision',modelCache:'eg-local-model-v1-smolvlm-vision'},{scope:'/local-speech/',shell:'eg-local-shell-v1-whisper-transcription',modelCache:'eg-local-model-v1-whisper-transcription'}]){
  const names=await caches.keys(),entry={scope:spec.scope,shellPresent:names.includes(spec.shell),modelCachePresent:names.includes(spec.modelCache)};
  if(entry.shellPresent){const c=await caches.open(spec.shell),key=new URL(spec.scope+'manifest.json',location.origin).href;const response=await c.match(key);entry.manifestPresent=!!response;entry.shellKeys=(await c.keys()).map(r=>new URL(r.url).pathname);if(response){try{const bytes=await response.arrayBuffer();entry.manifestBytes=bytes.byteLength;entry.manifestSHA256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');}catch{entry.manifestUnreadable=true;}}}
  if(entry.modelCachePresent){const c=await caches.open(spec.modelCache);entry.artifactKeys=(await c.keys()).map(r=>new URL(r.url).pathname+new URL(r.url).search);const configKey=entry.artifactKeys.find(k=>k.endsWith('/config.json'));if(configKey){entry.configKey=new URL(configKey,location.origin).href;const response=await c.match(entry.configKey);if(response){const bytes=new Uint8Array(await response.arrayBuffer()),prefix=new TextEncoder().encode('blob '+bytes.byteLength+'\0'),input=new Uint8Array(prefix.length+bytes.length);input.set(prefix);input.set(bytes,prefix.length);entry.configBytes=bytes.byteLength;entry.configGitSHA1=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1',input)),x=>x.toString(16).padStart(2,'0')).join('');}}}
  snapshots.push(entry);
 }
 return {origin:location.origin,rootCaches,registration:{scope:reg?.scope??null,active:reg?.active?.scriptURL??null},controller:navigator.serviceWorker?.controller?.scriptURL??null,estimate:await navigator.storage.estimate().catch(()=>null),persisted:await navigator.storage.persisted?.().catch(()=>null),snapshots};
});
evidence.storageObservations=[];
let browser,page,context;const profile=await mkdtemp(join(tmpdir(),'eg-unified-native-'));
try{
 const options={viewport:{width:390,height:844},...(engine==='firefox'?{}:{isMobile:true,hasTouch:true})};
 // WebKit temporary-profile CacheStorage loses entries on reload in both
 // stable and recreated namespaces (48187460466); fresh persistent control
 // retains them. Scope this test to a normal persistent profile, not a workaround
 // for private/temporary browsing. No seeded bytes.
 if(engine==='webkit'||engine==='firefox'){context=await engines[engine].launchPersistentContext(profile,options);evidence.profileMode='fresh-persistent';}
 else{browser=await engines[engine].launch();context=await browser.newContext(options);evidence.profileMode='fresh-temporary';}
 // A persistent WebKit context exits when its final page closes. Reuse its
 // initial page rather than destroying the browser before starting the test.
 page=context.pages()[0]??await context.newPage();
 for(const p of context.pages().slice(1))await p.close();
 context.on('request',r=>{if(privatePhase&&!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))evidence.outbound.push(r.url().split('?')[0]);});
 // Do not intercept same-origin navigation; Firefox's native service worker
 // must handle it. External requests remain subject to the identical allowlist;
 // every private-phase local server request still fails closed with 503.
 await context.route(u=>u.origin!==origin,r=>{const u=r.request().url();if(!privatePhase&&/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(u).hostname))return r.continue();return r.abort();});
 await context.addInitScript(()=>{window.__mediaRuns=[];const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(data,...args){if(data?.image instanceof Uint8Array||data?.audio instanceof Float32Array){const entry={kind:data.image?'image':'audio',bytes:data.image?.length,samples:data.audio?.length};window.__mediaRuns.push(entry);this.addEventListener('message',e=>{if(['result','error'].includes(e.data?.type))entry.terminal=e.data;});}return Reflect.apply(post,this,[data,...args]);};});
 // Match the actual user flow: workspace stays open while installer links open
 // separate tabs. Unlike the prior test, the temporary context never has zero pages.
 await page.goto(origin+'/workspace');
 await page.locator('#unified-media-run').waitFor({timeout:60000});
 await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/private-dual-offline-sw.js'),null,{timeout:60000});
 evidence.storageObservations.push({phase:'workspace-before-install',observed:await cacheSnapshot(page)});
 for(const scope of ['/local-vision/','/local-speech/']){const p=await context.newPage();await p.goto(origin+scope);await p.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});assert(await p.locator('#install').isDisabled());await p.locator('#consent').check();await p.locator('#install').click();await p.getByText('Download verified. Ready for local execution.',{exact:true}).waitFor({timeout:300000});evidence.storageObservations.push({phase:'installer-before-close',scope,observed:await cacheSnapshot(p)});await p.close();evidence.storageObservations.push({phase:'workspace-after-installer-close',scope,observed:await cacheSnapshot(page)});evidence.checks.push({id:'install:'+scope,passed:true});}
 // Close every page, then load the exact cached workspace offline before
 // any model dispatch. No permanent installer/workspace tab, no network fallback.
 evidence.storageObservations.push({phase:'workspace-immediately-before-offline',observed:await cacheSnapshot(page)});
 evidence.expectedWorkspaceSHA256=createHash('sha256').update(await readFile(resolve(root,'workspace.html'))).digest('hex');
 const registrations=await page.evaluate(async()=> (await navigator.serviceWorker.getRegistrations()).map(r=>({scope:r.scope,script:r.active?.scriptURL??null,updateViaCache:r.updateViaCache})));
 evidence.workerRegistrations=registrations;
 for(const [scope,script] of [['/','/private-dual-offline-sw.js'],['/local-vision/','/local-vision/sw.js'],['/local-speech/','/local-speech/sw.js']]){
  assert(registrations.some(r=>r.scope===origin+scope&&r.script===origin+script&&r.updateViaCache==='all'),'Expected exact cache-all worker registration missing: '+scope);
 }
 privatePhase=true;await context.setOffline(true);
 // Keep the browser context alive, but replace the workspace document with a
 // blank page before opening a new workspace document offline. No retained
 // application document, worker, or installer tab may provide the result.
 const previous=page;page=await context.newPage();await previous.close();
 const nav=await page.goto(origin+'/workspace');assert.equal(nav?.status(),200);
 evidence.scope='isolated-unified-specialist-workspace-offline-cold-reload';
 const run=page.locator('#unified-media-run'),status=page.locator('#unified-media-status'),file=page.locator('#unified-media-file');await run.waitFor({timeout:60000});const offlineSnapshot=await cacheSnapshot(page);evidence.storageObservations.push({phase:'workspace-before-dispatch',observed:offlineSnapshot});assert(offlineSnapshot.rootCaches.some(x=>x.workspacePresent&&x.workspaceSHA256===evidence.expectedWorkspaceSHA256),'Exact cached workspace bytes missing');
 const wait=()=>page.waitForFunction(()=>['complete','error','cancelled'].includes(document.querySelector('#unified-media-status')?.dataset.state),null,{timeout:240000});
 // Verify native Web Lock cancellation while another same-origin operation owns
 // the lock. This is a resource/lifecycle test, not model inference.
 await page.evaluate(async()=>{window.__holdLease=new Promise(resolve=>{navigator.locks.request('elephant-gateway:device-resource:v1',async()=>{resolve();await new Promise(release=>window.__releaseLease=release);});});await window.__holdLease;});
 try{
  await page.locator('#prompt').fill('What color is the large circle? Answer with one color word.');
  await file.setInputFiles({name:'queued.png',mimeType:'image/png',buffer:Buffer.alloc(128)});
  const before=await page.evaluate(()=>window.__mediaRuns.length);
  await run.click();await page.locator('#unified-media-cancel').click();await wait();
  assert.equal(await status.getAttribute('data-state'),'cancelled');
  assert.equal(await page.evaluate(()=>window.__mediaRuns.length),before);
  assert.equal(await page.locator('#export').isDisabled(),true);
  evidence.checks.push({id:'cancel-queued-resource-no-dispatch',passed:true});
 }finally{await page.evaluate(()=>window.__releaseLease?.());}
 // The unchanged real image/speech accuracy gates below prove subsequent recovery.

 for(const [color,expected] of [['#e02020','red'],['#2050e0','blue']]){
  const png=await page.evaluate(color=>{const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,512,512);x.fillStyle=color;x.beginPath();x.arc(256,256,190,0,Math.PI*2);x.fill();return c.toDataURL('image/png').split(',')[1];},color);
  await page.locator('#unified-media-task').selectOption('vision');await page.locator('#prompt').fill('What color is the large circle? Answer with one color word.');await file.setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  const before=await page.evaluate(()=>window.__mediaRuns.length);await run.click();await wait();assert.equal(await status.getAttribute('data-state'),'complete',await status.innerText());
  const runs=await page.evaluate(n=>window.__mediaRuns.slice(n),before);assert.equal(runs.length,1);assert.equal(runs[0].terminal?.type,'result');assert.equal(runs[0].bytes,512*512*3);const raw=runs[0].terminal.answer;const rendered=page.locator('#results .answers > article > pre');await rendered.waitFor({state:'visible',timeout:10000});await rendered.scrollIntoViewIfNeeded();evidence.renderObservations??=[];evidence.renderObservations.push({raw,observed:await rendered.evaluate(el=>({textContent:el.textContent,innerText:el.innerText,whiteSpace:getComputedStyle(el).whiteSpace,display:getComputedStyle(el).display,visibility:getComputedStyle(el).visibility,bounds:el.getBoundingClientRect().toJSON(),viewport:{width:innerWidth,height:innerHeight},ancestors:Array.from((function*(node){while(node){yield node;node=node.parentElement;}})(el),n=>({tag:n.tagName,id:n.id,hidden:n.hidden,overflow:getComputedStyle(n).overflow,visibility:getComputedStyle(n).visibility,rect:n.getBoundingClientRect().toJSON()}))}))});await page.waitForFunction(expected=>document.querySelector('#results .answers > article > pre')?.innerText.trim()===expected,raw.trim(),{timeout:10000});assert.equal((await rendered.innerText()).trim(),raw.trim());
  const passed=raw.trim().toLowerCase().replace(/[.!]$/,'')===expected;evidence.checks.push({id:'vision:'+expected,raw,expected,passed});assert(passed);
 }
 await page.locator('#unified-media-task').selectOption('transcription');await file.setInputFiles({name:'speech.wav',mimeType:'audio/wav',buffer:speech});
 const before=await page.evaluate(()=>window.__mediaRuns.length);await run.click();await wait();assert.equal(await status.getAttribute('data-state'),'complete',await status.innerText());
 const runs=await page.evaluate(n=>window.__mediaRuns.slice(n),before);assert.equal(runs.length,1);assert.equal(runs[0].terminal?.type,'result');assert(runs[0].samples>=4000&&runs[0].samples<=480000);const raw=runs[0].terminal.answer;const rendered=page.locator('#results .answers > article > pre');await rendered.waitFor({state:'visible',timeout:10000});await rendered.scrollIntoViewIfNeeded();evidence.renderObservations??=[];evidence.renderObservations.push({raw,observed:await rendered.evaluate(el=>({textContent:el.textContent,innerText:el.innerText,whiteSpace:getComputedStyle(el).whiteSpace,display:getComputedStyle(el).display,visibility:getComputedStyle(el).visibility,bounds:el.getBoundingClientRect().toJSON(),viewport:{width:innerWidth,height:innerHeight},ancestors:Array.from((function*(node){while(node){yield node;node=node.parentElement;}})(el),n=>({tag:n.tagName,id:n.id,hidden:n.hidden,overflow:getComputedStyle(n).overflow,visibility:getComputedStyle(n).visibility,rect:n.getBoundingClientRect().toJSON()}))}))});await page.waitForFunction(expected=>document.querySelector('#results .answers > article > pre')?.innerText.trim()===expected,raw.trim(),{timeout:10000});assert.equal((await rendered.innerText()).trim(),raw.trim());const errorRate=wer(reference,raw);evidence.checks.push({id:'speech',raw,reference,wordErrorRate:errorRate,passed:errorRate<=0.2});assert(errorRate<=0.2);
 await file.setInputFiles({name:'invalid.wav',mimeType:'audio/wav',buffer:Buffer.alloc(128)});const count=await page.evaluate(()=>window.__mediaRuns.length);await run.click();await wait();assert.equal(await status.getAttribute('data-state'),'error');assert.equal(await page.evaluate(()=>window.__mediaRuns.length),count);evidence.checks.push({id:'invalid-media-no-dispatch',passed:true});
 assert.deepEqual(evidence.outbound,[]);assert.deepEqual(evidence.forbidden,[]);evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.status=await page?.locator('#unified-media-status').innerText({timeout:2000}).catch(()=>null);if(page)evidence.storageObservations.push({phase:'failure',observed:await cacheSnapshot(page).catch(()=>null)});throw e;}
finally{await mkdir('unified-specialist-evidence',{recursive:true});await writeFile('unified-specialist-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));await context?.close();await browser?.close();await rm(profile,{recursive:true,force:true});await new Promise(r=>server.close(r));}
