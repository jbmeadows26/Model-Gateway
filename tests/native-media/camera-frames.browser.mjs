import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
const engine=process.env.LOCAL_QA_ENGINE;assert(['chromium','firefox'].includes(engine));
const modules=new Map();for(const name of ['video-frames','camera-frames'])modules.set('/'+name+'.mjs',await readFile(new URL('../../scripts/native-media/'+name+'.mjs',import.meta.url)));
const server=createServer((req,res)=>{res.setHeader('Content-Security-Policy',"default-src 'none';script-src 'self';connect-src 'none';media-src blob:;img-src blob:");if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><button id="start">Capture selected camera frames</button>');}else if(modules.has(req.url)){res.setHeader('Content-Type','text/javascript');res.end(modules.get(req.url));}else res.writeHead(404).end();});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;const outbound=[];
try{
 const options=engine==='chromium'?{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}:{firefoxUserPrefs:{'media.navigator.streams.fake':true,'media.navigator.permission.disabled':true}};
 browser=await ({chromium,firefox})[engine].launch(options);const context=await browser.newContext();await context.route('**/*',r=>{if(r.request().url().startsWith(origin+'/'))return r.continue();outbound.push(r.request().url());return r.abort();});
 const page=await context.newPage();await page.goto(origin);
 await page.evaluate(async()=>{const {selectedCameraFrames}=await import('/camera-frames.mjs');const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);window.tracks=[];navigator.mediaDevices.getUserMedia=async opts=>{if(opts.audio!==false)throw Error('Unexpected audio request');const stream=await original(opts);window.tracks.push(...stream.getTracks());return stream;};
 document.getElementById('start').onclick=()=>{window.result=(async()=>{const rows=[],ctl=new AbortController();const receipts=await selectedCameraFrames({consent:true,signal:ctl.signal,offsets:[0,.4],consume:async(blob,receipt)=>{const b=await createImageBitmap(blob);try{rows.push({...receipt,decodedWidth:b.width,decodedHeight:b.height,bytes:blob.size});}finally{b.close();}}});const cancel=new AbortController();let count=0,cancelled=false;try{await selectedCameraFrames({consent:true,signal:cancel.signal,offsets:[0,.5],consume:async()=>{count++;cancel.abort();}});}catch(e){cancelled=e.name==='AbortError';}return {rows,receipts,count,cancelled,tracks:window.tracks.map(t=>({kind:t.kind,state:t.readyState})),remainingVideo:document.querySelectorAll('video').length};})();};});
 await page.click('#start');const r=await page.evaluate(()=>window.result);
 assert.equal(r.rows.length,2);assert.equal(r.receipts.length,2);for(const [i,x] of r.rows.entries()){assert.equal(x.index,i);assert.equal(x.requestedOffset,[0,.4][i]);assert(x.observedOffset>=x.requestedOffset-.05);assert.equal(x.width,x.decodedWidth);assert.equal(x.height,x.decodedHeight);assert(x.width<=768&&x.height<=768&&x.bytes>33);assert.equal(x.exactEncodedTimestampVerified,false);}
 assert.equal(r.count,1);assert.equal(r.cancelled,true);assert.deepEqual(r.tracks,[{kind:'video',state:'ended'},{kind:'video',state:'ended'}]);assert.equal(r.remainingVideo,0);assert.deepEqual(outbound,[]);
 console.log(JSON.stringify({schema:'eg.native-camera-selected-frames.v1',engine,head:process.env.GITHUB_SHA,passed:true,source:'browser configured fake camera; real media decode/canvas/track lifecycle',observed:r,outbound,physicalDevice:false,inference:false}));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
