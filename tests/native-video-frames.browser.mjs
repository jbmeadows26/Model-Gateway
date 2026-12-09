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
const alternate=Buffer.from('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','base64');assert.equal(createHash('sha256').update(alternate).digest('hex'),'b70b939993238d74c07cfe5cf070a1348fab0a2c2b7a58dfa3d27eb2202ba5de');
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
 await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/')||(url.startsWith('blob:')&&new URL(url).origin===origin))return r.continue();evidence.outbound.push(r.request().url());return r.abort();});
 const page=await context.newPage();await page.goto(origin);await page.evaluate(()=>import('/frames.mjs'));await context.setOffline(true);
 evidence.capabilities=await page.evaluate(()=>{const v=document.createElement('video');return {webm:v.canPlayType('video/webm; codecs="vp8"'),mp4:v.canPlayType('video/mp4; codecs="avc1.42c00a"'),requestVideoFrameCallback:typeof v.requestVideoFrameCallback==='function'};});
 const cases=[{type:'video/webm',bytes}];if(engine==='webkit')cases.push({type:'video/mp4',bytes:alternate});
 evidence.formats=[];let failed=false;
 for(const fixture of cases){try{
 const observed=await page.evaluate(async ({raw,type})=>{
  const {selectedVideoFrames}=await import('/frames.mjs');
  const file=new Blob([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))],{type});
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
  let malformedRejected=false;try{await selectedVideoFrames(new Blob([new Uint8Array(128)],{type}),{consent:true,signal:new AbortController().signal,timestamps:[0],consume:async()=>{throw Error('Unexpected malformed dispatch');}});}catch(e){malformedRejected=/decode failed|decode timed out/.test(e.message);}
  return {rows,receipts,cancelled,count,malformedRejected,created:created.size,revoked:[...created].filter(u=>revoked.has(u)).length};
 },{raw:fixture.bytes.toString('base64'),type:fixture.type});
 const result={type:fixture.type,observed,passed:false};evidence.formats.push(result);assert.equal(observed.rows.length,3);assert.equal(observed.receipts.length,3);
 for(const [i,r] of observed.rows.entries()){assert.equal(r.index,i);assert.equal(r.requestedTime,[0,.4,1.4][i]);assert(Math.abs(r.mediaPosition-r.requestedTime)<.1);assert.equal(r.sourceWidth,64);assert.equal(r.sourceHeight,48);assert.equal(r.width,64);assert.equal(r.height,48);assert.equal(r.exactEncodedTimestampVerified,false);assert(r.pixel[i<2?0:2]>200&&r.pixel[i<2?2:0]<50&&r.pixel[1]<50);}
 assert(observed.cancelled);assert.equal(observed.count,1);assert(observed.malformedRejected);assert.equal(observed.created,3);assert.equal(observed.revoked,3);result.passed=true;
 }catch(e){failed=true;evidence.formats.push({type:fixture.type,passed:false,failure:String(e)});}}
 assert.deepEqual(evidence.outbound,[]);assert(!failed,'One or more native codec gates failed; see retained per-format evidence');evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);throw e;}
finally{await mkdir('native-video-evidence',{recursive:true});await writeFile('native-video-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();}
