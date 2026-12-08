import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {chromium,webkit,firefox} from 'playwright';
const engine=process.env.LOCAL_QA_ENGINE;
assert(['chromium','webkit','firefox'].includes(engine));
const evidence={engine,sha:process.env.GATEWAY_TEST_SHA,scope:'native-media browser primitives, no inference',physicalDevice:false,tests:[],outbound:[]};
const routes=new Map([['/','<!doctype html><meta charset="utf-8"><title>Private media regression</title><button id="start">Start local media</button>']]);
for(const name of ['microphone','wav','recorded-audio'])routes.set('/'+name+'.mjs',await readFile(new URL('../../scripts/native-media/'+name+'.mjs',import.meta.url),'utf8'));
const server=createServer((req,res)=>{
  if(!routes.has(req.url)){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',req.url==='/'?'text/html':'text/javascript');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'none'; media-src blob:; worker-src 'none'");
  res.end(routes.get(req.url));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try {
  const launch={headless:true};
  if(engine==='chromium')launch.args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'];
  if(engine==='firefox')launch.firefoxUserPrefs={'media.navigator.streams.fake':true,'media.navigator.permission.disabled':true};
  browser=await ({chromium,webkit,firefox}[engine]).launch(launch);
  const context=await browser.newContext();
  await context.route('**/*',route=>{if(route.request().url().startsWith(origin+'/'))return route.continue();evidence.outbound.push(route.request().url());return route.abort();});
  const page=await context.newPage();await page.goto(origin);
  const r=await page.evaluate(async()=>{
    const {wavForTranscription}=await import('/wav.mjs');
    const {microphoneSupport}=await import('/microphone.mjs');
    const rate=48000,frames=24000,b=new ArrayBuffer(44+frames*2),v=new DataView(b);
    const put=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i));};
    put(0,'RIFF');v.setUint32(4,b.byteLength-8,true);put(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);put(36,'data');v.setUint32(40,b.byteLength-44,true);
    for(let i=0;i<frames;i++)v.setInt16(44+i*2,Math.round(8192*Math.sin(2*Math.PI*440*i/rate)),true);
    const x=await wavForTranscription(new Blob([b],{type:'audio/wav'}),{signal:new AbortController().signal});
    return {samples:x.samples.length,rate:x.sampleRate,duration:x.duration,peak:x.samples.reduce((p,s)=>Math.max(p,Math.abs(s)),0),support:microphoneSupport()};
  });
  evidence.tests.push({id:'native-resample',...r});
  assert.equal(r.samples,8000);assert.equal(r.rate,16000);assert.equal(r.duration,.5);assert(r.peak>.15&&r.peak<.4);
  // Browser automation can establish a fake microphone only on engines with a documented test-device configuration.
  // WebKit capture remains explicitly outstanding, not silently counted as passing.
  if(engine==='webkit'){
    evidence.tests.push({id:'microphone-capture',status:'unverified',reason:'No configured physical or browser fake microphone on WebKit runner'});
  }else{
    await page.evaluate(async()=>{
      const {startMicrophone}=await import('/microphone.mjs');
      const {recordingForTranscription}=await import('/recorded-audio.mjs');
      document.querySelector('#start').addEventListener('click',()=>{
        window.captureResult=(async()=>{
          const ctl=new AbortController(),session=await startMicrophone({consent:true,signal:ctl.signal});
          await new Promise(r=>setTimeout(r,700));session.stop();
          const blob=await session.result;
          let decoded;try{const r=await recordingForTranscription(blob,{signal:ctl.signal});decoded={status:'decoded',samples:r.samples.length,rate:r.sampleRate};}catch(e){if(e.message!=='Silent audio')throw e;decoded={status:'digital-silence-rejected'};}return {bytes:blob.size,type:blob.type,decoded};
        })();
      },{once:true});
    });
    await page.click('#start');
    const capture=await page.evaluate(()=>window.captureResult);
    evidence.tests.push({id:'microphone-capture',status:'observed',source:'browser fake microphone',...capture});
    assert(capture.bytes>0&&capture.bytes<=4*1024*1024);
    assert.match(capture.type,/^audio\//);
    assert(['decoded','digital-silence-rejected'].includes(capture.decoded.status));
    if(capture.decoded.status==='decoded'){assert.equal(capture.decoded.rate,16000);assert(capture.decoded.samples>=4000&&capture.decoded.samples<=480000);}
  }
  assert.deepEqual(evidence.outbound,[]);
}finally{
  await mkdir('native-media-evidence',{recursive:true});
  await writeFile('native-media-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));
  console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
