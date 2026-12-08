// Actual native speech recognition on a pinned public speech recording.
import {chromium,webkit,firefox} from 'playwright';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {speechScores} from './metrics.mjs';
import {robustnessCases} from './speech-robustness-fixtures.mjs';
const root=resolve('acceptance-moonshine-base-transcription'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'onnx-community/moonshine-base-ONNX');assert.equal(manifest.revision,'b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad');assert.equal(manifest.productionApproved,false);
const evidence={scope:'extended-moonshine-base-speech-robustness',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
evidence.runtime=manifest.runtime;evidence.backend='wasm (pinned builder configuration)';evidence.artifactHashes=manifest.files;evidence.peakMemoryBytes=null;evidence.memoryMeasurement='unavailable; not measured';
// Reference and threshold frozen before model execution; expected transcript is never sent to browser.
const fixture={url:'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/47434bbc0cc31505529ab99fd92112b67df3e38e/jfk.wav',sha256:'aa81c2552465568567e670f3823117e633900d16bd6202346a72f3c8464c74c8',reference:'And so my fellow Americans ask not what your country can do for you ask what you can do for your country',maxWER:0.2};
const res=await fetch(fixture.url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned audio unavailable');
const audio=Buffer.from(await res.arrayBuffer());assert.equal(audio.length,1940478);assert.equal(createHash('sha256').update(audio).digest('hex'),fixture.sha256);
evidence.fixture={source:fixture.url,sha256:fixture.sha256,maxWER:fixture.maxWER,scope:'one public speech recording; not broad ASR accuracy certification'};
function controlWav(tone){const rate=16000,n=rate*2,buf=Buffer.alloc(44+n*2);buf.write('RIFF',0);buf.writeUInt32LE(buf.length-8,4);buf.write('WAVEfmt ',8);buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(rate,24);buf.writeUInt32LE(rate*2,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);buf.write('data',36);buf.writeUInt32LE(n*2,40);for(let i=0;i<n;i++)buf.writeInt16LE(tone?Math.round(3000*Math.sin(2*Math.PI*440*i/rate)):0,44+i*2);return buf;}
const types={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm'};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');if(req.method!=='GET'||!u.pathname.startsWith('/local-lab/')){res.writeHead(403).end();return;}
  let p=resolve(root,'.'+decodeURIComponent(u.pathname.slice('/local-lab'.length)));
  if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,'index.html');
  res.setHeader('Content-Type',types[extname(p)]||'application/octet-stream');
  if(p.endsWith('/worker.mjs'))res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser,page,privatePhase=false;
try{
 browser=await {chromium,webkit,firefox}[engine].launch();
 evidence.browserVersion=browser.version();
 const context=await browser.newContext({viewport:{width:390,height:844},...(engine==='firefox'?{}:{isMobile:true,hasTouch:true})});
 context.on('request',r=>{if(privatePhase&&!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))evidence.outbound.push(r.url().split('?')[0]);});
 await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/'))return r.continue();if(!privatePhase&&/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(url).hostname))return r.continue();return r.abort();});
 await context.addInitScript(()=>{
  window.__runs=[];const post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(data,...args){
   if(data?.audio instanceof Float32Array){const run={samples:data.audio.length,started:performance.now()};window.__runs.push(run);const observer=e=>{if(['result','error'].includes(e.data?.type)){run.terminal=e.data;run.latencyMs=performance.now()-run.started;this.removeEventListener('message',observer);}};this.addEventListener('message',observer);}
   return Reflect.apply(post,this,[data,...args]);
  };
 });
 page=await context.newPage();await page.goto(origin+'/local-lab/');
 await page.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});
 assert(await page.locator('#install').isDisabled());
 await page.locator('#consent').check();await page.locator('#install').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Download verified. Ready for local execution.'||document.querySelector('#cancel')?.disabled&&!document.querySelector('#install')?.disabled,null,{timeout:300000});
 evidence.installation=await page.locator('#status').innerText();assert.equal(evidence.installation,'Download verified. Ready for local execution.');
 privatePhase=true;await context.setOffline(true);evidence.offline=true;
 const start=await page.evaluate(()=>window.__runs.length);
 await page.locator('#audio-file').setInputFiles({name:'speech.wav',mimeType:'audio/wav',buffer:audio});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
 const runs=await page.evaluate(n=>window.__runs.slice(n),start);
 assert.equal(runs.length,1);assert(runs[0].samples>4000&&runs[0].samples<=480000);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
 const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
 const scores=speechScores(fixture.reference,raw);
 evidence.cases.push({id:'jfk-speech',transcript:raw,reference:fixture.reference,sha256:fixture.sha256,...scores,correct:scores.wer<=fixture.maxWER&&scores.cer<=0.15,samples:runs[0].samples,latencyMs:runs[0].latencyMs});
 // Require genuine model output for silence and a tone; no VAD shortcut or fabricated blank transcript.
 for(const [id,tone] of [['silence',false],['tone',true]]){
  const control=controlWav(tone),before=await page.evaluate(()=>window.__runs.length);
  await page.locator('#audio-file').setInputFiles({name:'audio.wav',mimeType:'audio/wav',buffer:control});
  await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const observed=await page.evaluate(n=>window.__runs.slice(n),before);
  assert.equal(observed.length,1);assert.equal(observed[0].samples,32000);assert.equal(observed[0].terminal?.type,'result',observed[0].terminal?.message);
  const answer=observed[0].terminal.answer;assert.equal(typeof answer,'string');assert.equal((await page.locator('#answer').innerText()).trim(),answer.trim());
  evidence.cases.push({id,sha256:createHash('sha256').update(control).digest('hex'),transcript:answer,...speechScores('',answer),correct:answer.trim()==='',samples:32000,latencyMs:observed[0].latencyMs});
 }

 // Decode the same hash-pinned source using the browser's native decoder. Node-only transforms and scoring.
 const decoded=await page.evaluate(async bytes=>{const ctx=new OfflineAudioContext(1,16000,16000);const b=await ctx.decodeAudioData(Uint8Array.from(bytes).buffer);const mono=new Float32Array(b.length);for(let ch=0;ch<b.numberOfChannels;ch++){const values=b.getChannelData(ch);for(let i=0;i<mono.length;i++)mono[i]+=values[i]/b.numberOfChannels;}return {rate:b.sampleRate,values:Array.from(mono)}},Array.from(audio));
 assert.equal(decoded.rate,16000);
 for(const c of robustnessCases(Float32Array.from(decoded.values),fixture.reference)){
  const before=await page.evaluate(()=>window.__runs.length);
  const sha256=createHash('sha256').update(c.bytes).digest('hex');
  evidence.activeFixture={id:c.id,sha256,durationSeconds:c.durationSeconds,transform:c.transform};
  console.log(JSON.stringify({phase:'native-robustness-start',...evidence.activeFixture}));
  await page.locator('#audio-file').setInputFiles({name:'speech.wav',mimeType:'audio/wav',buffer:c.bytes});
  await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const observed=await page.evaluate(n=>window.__runs.slice(n),before);
  assert.equal(observed.length,1);assert.equal(observed[0].samples,c.samples.length);assert.equal(observed[0].terminal?.type,'result',observed[0].terminal?.message);
  const answer=observed[0].terminal.answer;assert.equal(typeof answer,'string');assert.equal((await page.locator('#answer').innerText()).trim(),answer.trim());
  const scores=speechScores(c.reference,answer);
  const row={id:c.id,reference:c.reference,transcript:answer,sourceSha256:fixture.sha256,sha256,transform:c.transform,durationSeconds:c.durationSeconds,rms:c.rms,...scores,correct:scores.wer<=0.2&&scores.cer<=0.15,samples:observed[0].samples,latencyMs:observed[0].latencyMs};
  evidence.cases.push(row);delete evidence.activeFixture;console.log(JSON.stringify(row));
 }
 // Invalid audio must fail without dispatching model execution.
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#audio-file').setInputFiles({name:'invalid.wav',mimeType:'audio/wav',buffer:Buffer.alloc(128)});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Local audio decode failed:'),null,{timeout:10000});
 assert.equal(await page.evaluate(()=>window.__runs.length),before);evidence.invalidAudioRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 evidence.summary={correct:evidence.cases.filter(c=>c.correct).length,total:8};assert(evidence.cases.length===8&&evidence.cases.every(c=>c.correct),'Frozen ASR accuracy or non-speech rejection gate failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.failureClassification=evidence.cases.length===8&&evidence.cases.some(c=>!c.correct)?'model-accuracy':'requires-diagnosis';evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('extended-moonshine-robustness-evidence',{recursive:true});await writeFile('extended-moonshine-robustness-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
