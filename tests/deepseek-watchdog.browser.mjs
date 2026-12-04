import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const engine=process.env.LOCAL_QA_ENGINE;
assert(['chromium','webkit'].includes(engine));
const source=await readFile(new URL('./deepseek-watchdog.mjs',import.meta.url));
const server=createServer((req,res)=>{if(req.url==='/controller.mjs'){res.setHeader('Content-Type','text/javascript');res.end(source)}else if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Watchdog fault injection</title>')}else res.writeHead(404).end()});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await (engine==='chromium'?chromium:webkit).launch();const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
 const results=await page.evaluate(async()=>{
  const {runIsolated}=await import('/controller.mjs');
  async function scenario(name,source,deadlineMs=500,graceMs=150){
   const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));let terminated=0;
   try{const start=performance.now();const result=await runIsolated({createWorker(){const w=new Worker(url);return {addEventListener:w.addEventListener.bind(w),removeEventListener:w.removeEventListener.bind(w),postMessage:w.postMessage.bind(w),terminate(){terminated++;w.terminate()}}},request:{},deadlineMs,graceMs});return {name,result,terminated,elapsedMs:performance.now()-start}}finally{URL.revokeObjectURL(url)}
  }
  return [await scenario('spinning-worker',"onmessage=e=>{if(e.data.type==='run')while(true){}}"),await scenario('cooperative-stop',"onmessage=e=>{if(e.data.type==='cancel')postMessage({type:'cancelled'})}",500,2000),await scenario('normal-return',"onmessage=e=>{if(e.data.type==='run')postMessage({type:'result',result:{synthetic:true}})}",5000),await scenario('runtime-error',"onmessage=e=>{if(e.data.type==='run')postMessage({type:'error',error:'synthetic'})}",5000)];
 });
 console.log(JSON.stringify({engine,browserVersion:browser.version(),results,modelDownloads:0,actualModelInference:false}));
 assert.deepEqual(results.map(x=>x.result.state),['timed-out','timed-out','returned','runtime-error']);assert.equal(results[0].result.detail.forced,true);assert.equal(results[1].result.detail.forced,false);for(const x of results){assert.equal(x.terminated,1);assert.equal(x.result.accepted,false);assert.equal(x.result.cleanupError,null);assert(x.elapsedMs<10000)}
}finally{await browser?.close();server.close()}
