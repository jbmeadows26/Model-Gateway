// Actual user text to audio, native local speech synthesis and WAV export.
import {chromium,webkit,firefox} from 'playwright';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {ttsCases,gate} from './kokoro-quality-fixtures.mjs';
const root=resolve('acceptance-kokoro-tts'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'onnx-community/Kokoro-82M-v1.0-ONNX');assert.equal(manifest.revision,'1939ad2a8e416c0acfeecc08a694d14ef25f2231');assert.equal(manifest.productionApproved,false);
const evidence={scope:'extended-kokoro-private-tts-quality',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
const cases=ttsCases;
evidence.runtime=manifest.runtime;evidence.artifactHashes=manifest.files;evidence.peakMemoryBytes=null;evidence.listeningReview='not performed';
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
  window.__runs=[];window.__terminatedWorkers=0;const post=Worker.prototype.postMessage,terminate=Worker.prototype.terminate;
  Worker.prototype.terminate=function(...args){window.__terminatedWorkers++;return Reflect.apply(terminate,this,args);};
  Worker.prototype.postMessage=function(data,...args){
   if(typeof data?.prompt==='string'){const run={prompt:data.prompt,started:performance.now()};window.__runs.push(run);const observer=e=>{if(['result','error'].includes(e.data?.type)){run.terminal=e.data;run.latencyMs=performance.now()-run.started;this.removeEventListener('message',observer);}};this.addEventListener('message',observer);}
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
 await mkdir('extended-kokoro-quality-evidence',{recursive:true});
 for(const c of cases){
  const input=c.text,start=await page.evaluate(()=>window.__runs.length);
  await page.locator('#prompt').fill(input);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),start);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,input);
  if(runs[0].terminal?.type!=='result'){evidence.cases.push({id:c.id,text:c.text,nativeError:runs[0].terminal??null,correct:false});continue;}
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const result=JSON.parse(raw);assert.equal(result.sampleRate,24000);assert(typeof result.phonemes==='string'&&result.phonemes.length>0);assert(result.tokenCount>0&&result.tokenCount<=200);
  const pcm=Buffer.from(result.pcm16,'base64');assert.equal(pcm.length,result.samples*2);
  assert(result.samples>=1200&&result.samples<=720000);
  let sum=0,peak=0,clipped=0;
  for(let i=0;i<pcm.length;i+=2){const v=pcm.readInt16LE(i)/32768;sum+=v*v;peak=Math.max(peak,Math.abs(v));if(Math.abs(v)>=0.999)clipped++;}
  const rms=Math.sqrt(sum/result.samples),sha256=createHash('sha256').update(pcm).digest('hex');
  const acousticPassed=rms>0.003&&rms<0.8&&peak>0.01&&clipped/result.samples<gate.maxClippedFraction;
  const wav=Buffer.alloc(44+pcm.length);
  wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(24000,24);wav.writeUInt32LE(48000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(pcm.length,40);pcm.copy(wav,44);
  await page.locator('#speech-player').waitFor({state:'visible'});
  await page.waitForFunction(()=>Number.isFinite(document.querySelector('#speech-player')?.duration)&&document.querySelector('#speech-player').duration>0,null,{timeout:15000});
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#speech-download').click()]);
  const exported=await readFile(await download.path());assert.deepEqual(exported,wav,'UI WAV export must equal worker waveform');
  await writeFile('extended-kokoro-quality-evidence/'+engine+'-'+c.id+'.wav',exported);
  evidence.cases.push({id:c.id,text:c.text,phonemes:result.phonemes,tokenCount:result.tokenCount,samples:result.samples,sampleRate:24000,rms,peak,sha256,wavSHA256:createHash('sha256').update(exported).digest('hex'),clippedFraction:clipped/result.samples,durationSeconds:result.samples/24000,latencyMs:runs[0].latencyMs,correct:acousticPassed});
 }
 assert(evidence.cases[0].sha256&&evidence.cases[1].sha256);assert.notEqual(evidence.cases[0].sha256,evidence.cases[1].sha256,'Distinct text inputs must change native waveform');
 assert(evidence.cases[1].samples>evidence.cases[0].samples,'Longer text fixture must produce longer waveform');
 const terminatedBefore=await page.evaluate(()=>window.__terminatedWorkers);
 evidence.rejections=[];
 for(const input of ['zqxvzz','123']){
  const start=await page.evaluate(()=>window.__runs.length);
  await page.locator('#prompt').fill(input);await page.locator('#run').click();
  await page.waitForFunction(()=>!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  assert.match(await page.locator('#status').innerText(),/Unsupported pronunciation|Unsupported text/);
  const runs=await page.evaluate(n=>window.__runs.slice(n),start);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,input);
  assert.equal(runs[0].terminal?.type,'error');assert.equal(runs[0].terminal?.inputRejected,true);
  assert.match(runs[0].terminal.message,/Unsupported pronunciation|Unsupported text/);
  assert.equal(await page.evaluate(()=>window.__terminatedWorkers),terminatedBefore,'Expected input rejection must not tear down the private worker');
  assert(await page.locator('#speech-player').isHidden());assert(await page.locator('#speech-download').isHidden());
  evidence.rejections.push({input,message:runs[0].terminal.message,workerPreserved:true});
 }evidence.invalidTextRejected=true;
 // Real offline synthesis must recover after both rejections, not just show an enabled button.
 const recoveryStart=await page.evaluate(()=>window.__runs.length);
 await page.locator('#prompt').fill(cases[0].text);await page.locator('#run').click();
 await page.waitForFunction(()=>!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
 const recovery=await page.evaluate(n=>window.__runs.slice(n),recoveryStart);
 assert.equal(recovery.length,1);assert.equal(recovery[0].terminal?.type,'result',recovery[0].terminal?.message);
 const recovered=JSON.parse(recovery[0].terminal.answer);
 assert.equal(createHash('sha256').update(Buffer.from(recovered.pcm16,'base64')).digest('hex'),evidence.cases[0].sha256);
 assert.equal(await page.evaluate(()=>window.__terminatedWorkers),terminatedBefore);
 assert(await page.locator('#speech-player').isVisible());assert(await page.locator('#speech-download').isVisible());
 evidence.recoveredAfterInvalidText=true;
 assert.deepEqual(evidence.outbound,[]);
 evidence.summary={correct:evidence.cases.filter(c=>c.correct).length,total:cases.length};
 assert(evidence.cases.length===cases.length&&evidence.cases.every(c=>c.correct),'Frozen extended text-to-speech fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('extended-kokoro-quality-evidence',{recursive:true});await writeFile('extended-kokoro-quality-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
