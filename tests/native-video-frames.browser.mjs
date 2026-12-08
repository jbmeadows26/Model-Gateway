import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {chromium,webkit,firefox} from 'playwright';
const engine=process.env.LOCAL_QA_ENGINE;assert(Object.hasOwn({chromium,webkit,firefox},engine));
// Original synthetic red/blue clip, 64x48, 5 fps, 2 seconds; no model inference or personal data.
const bytes=Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAMbEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggLz7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuNy4xMDNXQYxMYXZmNjEuNy4xMDNEiYhAn0AAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WIxSiCmgrwriacgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QL68IA4JCwgUC6gTCagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYxLjcuMTAzc3PWY8CLY8WIxSiCmgrwriZnyKFFo4dFTkNPREVSRIeUTGF2YzYxLjE5LjEwMSBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAyLjAwMDAwMDAwMAAfQ7Z1QUrngQCjwoEAAICQAwCdASpAADAAAEcIhYWIhYSIAgICdaoD+AP6Agc7eeLPMx5eAP79bvP/45k3MMT/jm3/8WE8DijI//FRAKOWgQDIANEBAAUQrAAYABhYL/QACIwAAKOWgQGQANEBAAUQrAAYABhYL/QACIwAAKOWgQJYANEBAAUQrAAYABhYL/QACIwAAKOWgQMgANEBAAUQrAAYABhYL/QACIwAAKPBgQPogFADAJ0BKkAAMAAARwiFhYiFhIgCAgJ1qgP4AgcI1WeZjzfSAP7/TRL//FhX8WFfxYV/8WFf/PzO7cX85gCjloEEsADRAQAFEKwAGAAYWC/0AAiMAACjloEFeADRAQAFEKwAGAAYWC/0AAiMAACjloEGQADRAQAFEKwAGAAYWC/0AAiMAACjloEHCADRAQAFEKwAGAAYWC/0AAiMAAAcU7tro7uPs4EAt4r3gQHxggGj8IEDu5CzggPot4r3gQHxggGj8IGn','base64');
const digest=createHash('sha256').update(bytes).digest('hex');
assert.equal(digest,'644100c682c9346a223b073629238cf42952c14e863ec907c2113142fd29c9ac');
const module=await readFile(new URL('../scripts/native-media/video-frames.mjs',import.meta.url));
const evidence={sha:process.env.GATEWAY_TEST_SHA,engine,fixtureSHA256:digest,moduleSHA256:createHash('sha256').update(module).digest('hex'),scope:'native video extraction only',physicalDevice:false,outbound:[]};
const server=createServer((req,res)=>{
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; media-src blob:; img-src blob:; connect-src 'none'");
 if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Native selected frames</title>');}
 else if(req.url==='/frames.mjs'){res.setHeader('Content-Type','text/javascript');res.end(module);}
 else res.writeHead(404).end();
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await {chromium,webkit,firefox}[engine].launch();const context=await browser.newContext();
 await context.route('**/*',r=>{if(r.request().url().startsWith(origin+'/'))return r.continue();evidence.outbound.push(r.request().url());return r.abort();});
 const page=await context.newPage();await page.goto(origin);await page.evaluate(()=>import('/frames.mjs'));await context.setOffline(true);
 const observed=await page.evaluate(async raw=>{
  const {selectedVideoFrames}=await import('/frames.mjs');
  const file=new Blob([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))],{type:'video/webm'});
  const created=new Set(),revoked=new Set(),create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
  URL.createObjectURL=blob=>{const url=create(blob);created.add(url);return url;};
  URL.revokeObjectURL=url=>{revoked.add(url);revoke(url);};
  const rows=[];
  const pixel=async(blob,meta)=>{
   const bitmap=await createImageBitmap(blob);const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;const ctx=c.getContext('2d');
   ctx.drawImage(bitmap,0,0);rows.push({...meta,pixel:Array.from(ctx.getImageData(20,20,1,1).data)});bitmap.close();c.width=c.height=0;
  };
  const receipts=await selectedVideoFrames(file,{consent:true,signal:new AbortController().signal,timestamps:[0,.4,1.4],consume:pixel});
  const aborted=new AbortController();let count=0,cancelled=false;
  try{await selectedVideoFrames(file,{consent:true,signal:aborted.signal,timestamps:[0,1.4],consume:async()=>{count++;aborted.abort();}});}catch(e){cancelled=e.name==='AbortError';}
  let malformedRejected=false;try{await selectedVideoFrames(new Blob([new Uint8Array(128)],{type:'video/webm'}),{consent:true,signal:new AbortController().signal,timestamps:[0],consume:async()=>{throw Error('Unexpected malformed dispatch');}});}catch(e){malformedRejected=/decode failed|decode timed out/.test(e.message);}
  return {rows,receipts,cancelled,count,malformedRejected,created:created.size,revoked:[...created].filter(u=>revoked.has(u)).length};
 },bytes.toString('base64'));
 evidence.observed=observed;assert.equal(observed.rows.length,3);assert.equal(observed.receipts.length,3);
 for(const [i,r] of observed.rows.entries()){assert.equal(r.index,i);assert.equal(r.requestedTime,[0,.4,1.4][i]);assert(Math.abs(r.mediaPosition-r.requestedTime)<.1);assert.equal(r.sourceWidth,64);assert.equal(r.sourceHeight,48);assert.equal(r.width,64);assert.equal(r.height,48);assert.equal(r.exactEncodedTimestampVerified,false);assert(r.pixel[i<2?0:2]>200&&r.pixel[i<2?2:0]<50&&r.pixel[1]<50);}
 assert(observed.cancelled);assert.equal(observed.count,1);assert(observed.malformedRejected);assert.equal(observed.created,3);assert.equal(observed.revoked,3);assert.deepEqual(evidence.outbound,[]);evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);throw e;}
finally{await mkdir('native-video-evidence',{recursive:true});await writeFile('native-video-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();}
