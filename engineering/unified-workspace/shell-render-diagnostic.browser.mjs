// Controlled browser diagnostic only: actual frozen shell template and renderer,
// no model download, inference, native gate substitution, or production change.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const engine=process.env.LOCAL_QA_ENGINE,engines={chromium,webkit,firefox};assert(Object.hasOwn(engines,engine));
const staged=await readFile('scripts/stage-private-dual-preview.mjs','utf8');
const prefix="writeFileSync(join(out,'private-dual-offline-sw.js'),header+";
const line=staged.split('\n').find(x=>x.startsWith(prefix));assert(line?.endsWith(');'));
const template=JSON.parse(line.slice(prefix.length,-2));
const cacheName='eg-private-dual-shell-diagnostic';
const sw='const cacheName='+JSON.stringify(cacheName)+';\nconst assets=new Set(["/workspace","/style.css","/app.js"]),runtimeAssets=new Map([]);\n'+template;
const source=await readFile('site/fact-check/app.mjs','utf8');
const text=source.split('\n').find(x=>x.startsWith('const text=(tag,value,cls)=>'));assert(text);
const begin=source.indexOf('function details(title,body)'),end=source.indexOf('function workflowStageStatus(',begin);assert(begin>=0&&end>begin);
const app=text+'\n'+source.slice(begin,end)+`
window.showAnswer=(answer)=>{const cards=document.createElement('div');cards.className='answers';cards.append(answerCard({requestedModel:'controlled browser fixture',status:'answered',answer}));document.querySelector('#results').replaceChildren(cards);};
if(navigator.onLine!==false)navigator.serviceWorker.register('/private-dual-offline-sw.js',{scope:'/'}).catch(error=>console.error(error));
`;
const html='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><main class="workspace"><section class="output"><div id="results"></div></section></main><script src="/app.js"></script>';
const css=await readFile('site/fact-check/style.css','utf8');
const assets={'/workspace':[html,'text/html'],'/style.css':[css,'text/css'],'/app.js':[app,'text/javascript'],'/private-dual-offline-sw.js':[sw,'text/javascript'],'/installer/':['<!doctype html><title>Controlled installer</title>','text/html']};
let privatePhase=false;const evidence={scope:'controlled browser diagnostic, not inference',engine,commit:process.env.GATEWAY_TEST_SHA,requests:[],checks:[],observations:[]};
const server=createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(privatePhase){evidence.requests.push({method:req.method,path:p});res.writeHead(503).end();return;}const a=assets[p];if(req.method!=='GET'||!a){res.writeHead(404).end();return;}res.writeHead(200,{'Content-Type':a[1],'Cache-Control':'no-store'}).end(a[0]);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'eg-shell-diagnostic-'));let context,browser,page;
const snapshot=p=>p.evaluate(async name=>{const names=await caches.keys();let entries=[],sha=null;if(names.includes(name)){const c=await caches.open(name);entries=(await c.keys()).map(r=>r.url);const r=await c.match(location.origin+'/workspace');if(r)sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');}const reg=await navigator.serviceWorker.getRegistration('/');return {entries,sha,scope:reg?.scope??null,active:reg?.active?.scriptURL??null,controller:navigator.serviceWorker.controller?.scriptURL??null,online:navigator.onLine};},cacheName);
try{
 const opts={viewport:{width:390,height:844},...(engine==='firefox'?{}:{isMobile:true,hasTouch:true})};
 if(engine==='chromium'){browser=await engines[engine].launch();context=await browser.newContext(opts);}else context=await engines[engine].launchPersistentContext(profile,opts);
 page=context.pages()[0]??await context.newPage();await page.goto(origin+'/workspace');await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000});
 const expected=createHash('sha256').update(html).digest('hex');
 const installer=await context.newPage();await installer.goto(origin+'/installer/');await installer.close();
 const before=await snapshot(page);evidence.observations.push({phase:'before-offline',...before});assert.equal(before.sha,expected);
 // Run the display diagnostic independently of offline navigation success.
 for(const raw of ['red','blue','  red  ','Line one\nLine two','And so my fellow Americans ask not what your country can do for you']){
  await page.evaluate(raw=>window.showAnswer(raw),raw);
  const pre=page.locator('#results .answers > article > pre');
  await pre.waitFor({state:'visible',timeout:5000});await pre.scrollIntoViewIfNeeded();
  const got=await pre.evaluate(el=>({textContent:el.textContent,innerText:el.innerText,whiteSpace:getComputedStyle(el).whiteSpace,display:getComputedStyle(el).display,bounds:el.getBoundingClientRect().toJSON()}));
  evidence.checks.push({id:'render',raw,...got,exact:got.innerText.trim()===raw.trim()});
 }
 privatePhase=true;await context.setOffline(true);const previous=page;page=await context.newPage();await previous.close();
 const response=await page.goto(origin+'/workspace',{timeout:15000});
 const after=await snapshot(page);evidence.observations.push({phase:'offline-cold',status:response?.status(),...after});
 assert.equal(response?.status(),200);assert.equal(after.sha,expected);assert.equal(await page.evaluate(()=>typeof window.showAnswer),'function');
 assert.deepEqual(evidence.requests,[]);assert(evidence.checks.every(x=>x.exact),'visible text mismatch');evidence.passed=true;
}catch(e){evidence.failure=String(e);evidence.passed=false;throw e;}
finally{await mkdir('workspace-storage-evidence',{recursive:true});await writeFile('workspace-storage-evidence/shell-render-'+engine+'.json',JSON.stringify(evidence,null,2));await context?.close().catch(()=>{});await browser?.close().catch(()=>{});await rm(profile,{recursive:true,force:true});await new Promise(r=>server.close(r));}
