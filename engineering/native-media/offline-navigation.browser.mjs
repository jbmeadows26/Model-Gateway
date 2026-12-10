// Controlled actual Firefox service-worker navigation test, not inference.
// Distinguishes reload vs cold navigation and temporary vs persistent storage.
import {firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const frozen='qualified-model-source/local-lab';
const base=await readFile(frozen+'/sw.js','utf8');
const helper=await readFile(frozen+'/model-cache.js','utf8');
const shell='eg-local-shell-v2-native-media-whisper';
const sw=base.replaceAll('eg-local-shell-v1',shell).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-whisper-transcription').replace('"manifest.json",...m.runtimeFiles','"manifest.json","microphone.mjs","wav.mjs","recorded-audio.mjs",...m.runtimeFiles');
assert(sw.includes(shell)&&sw.includes('"recorded-audio.mjs"'));
const html='<!doctype html><meta charset="utf-8"><title>Offline navigation control</title><script type="module" src="./lab.mjs"></script><p>controlled public shell</p>';
const app=`const r=await navigator.serviceWorker.getRegistration('./');if(navigator.onLine!==false&&!r?.active)await navigator.serviceWorker.register('./sw.js',{scope:'./'});document.body.dataset.ready='true';`;
const assets=new Map([['',html],['index.html',html],['lab.css',''],['lab.mjs',app],['model-cache.js',helper],['worker.mjs',''],['manifest.json',JSON.stringify({runtimeFiles:[]})],['microphone.mjs',''],['wav.mjs',''],['recorded-audio.mjs',''],['sw.js',sw]]);
let privatePhase=false,activeCase;const evidence={scope:'Firefox controlled offline navigation; no model inference',commit:process.env.GATEWAY_TEST_SHA,cases:[]};
const server=createServer((req,res)=>{const u=new URL(req.url,'http://localhost'),key=u.pathname.slice('/local-lab/'.length);
 if(privatePhase){activeCase.serverRequests.push({method:req.method,path:u.pathname});res.writeHead(503).end();return;}
 if(req.method!=='GET'||!u.pathname.startsWith('/local-lab/')||!assets.has(key)){res.writeHead(404).end();return;}
 const type=key.endsWith('.mjs')||key.endsWith('.js')?'text/javascript':key.endsWith('.json')?'application/json':key.endsWith('.css')?'text/css':'text/html';
 res.writeHead(200,{'Content-Type':type}).end(assets.get(key));});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/local-lab/';
const expected=createHash('sha256').update(html).digest('hex');
const snapshot=page=>page.evaluate(async shell=>{const names=await caches.keys();const reg=await navigator.serviceWorker.getRegistration('./');let sha256=null,keys=[];if(names.includes(shell)){const c=await caches.open(shell);keys=(await c.keys()).map(x=>x.url);const r=await c.match(new URL('./',location.href).href);if(r)sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');}
 return {url:location.href,online:navigator.onLine,scope:reg?.scope??null,controller:navigator.serviceWorker.controller?.scriptURL??null,active:reg?.active?.scriptURL??null,keys,sha256};},shell);
const dir=await mkdtemp(join(tmpdir(),'eg-asr-nav-'));
try{
 for(const mode of ['temporary','persistent'])for(const navigation of ['reload','cold']){
  const row={mode,navigation,serverRequests:[],observations:[],passed:false};evidence.cases.push(row);activeCase=row;privatePhase=false;let browser,context,page;
  try{
   if(mode==='temporary'){browser=await firefox.launch();context=await browser.newContext({viewport:{width:390,height:844}});}
   else context=await firefox.launchPersistentContext(join(dir,mode+'-'+navigation),{viewport:{width:390,height:844}});
   page=context.pages()[0]??await context.newPage();
   await page.goto(url);await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000});
   const before=await snapshot(page);row.observations.push({phase:'before-offline',...before});assert.equal(before.sha256,expected);
   privatePhase=true;await context.setOffline(true);
   let response;
   if(navigation==='reload')response=await page.reload({timeout:15000});
   else{const previous=page;page=await context.newPage();await previous.close();response=await page.goto(url,{timeout:15000});}
   const after=await snapshot(page);row.observations.push({phase:'after-offline',status:response?.status(),...after});assert.equal(response?.status(),200);assert.equal(after.sha256,expected);assert.equal(after.online,false);assert.deepEqual(row.serverRequests,[]);row.passed=true;
  }catch(e){row.failure=String(e);if(page)row.observations.push({phase:'failure',observed:await snapshot(page).catch(()=>null)});}
  finally{await context?.close().catch(()=>{});await browser?.close().catch(()=>{});}
 }
 console.log(JSON.stringify(evidence));assert(evidence.cases.every(x=>x.passed),'Offline navigation diagnostic observed a failure');
}finally{await mkdir('native-media-navigation-evidence',{recursive:true});await writeFile('native-media-navigation-evidence/firefox.json',JSON.stringify(evidence,null,2));await rm(dir,{recursive:true,force:true});await new Promise(r=>server.close(r));}
