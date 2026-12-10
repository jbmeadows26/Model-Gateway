// Actual native speech recognition on a pinned public speech recording.
import {chromium,webkit,firefox} from 'playwright';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {speechScores} from './metrics.mjs';
const root=resolve('acceptance-moonshine-base-transcription'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'onnx-community/moonshine-base-ONNX');assert.equal(manifest.revision,'b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad');assert.equal(manifest.productionApproved,false);
const evidence={scope:'extended-moonshine-base-human-speech',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
evidence.runtime=manifest.runtime;evidence.backend='wasm (pinned builder configuration)';evidence.artifactHashes=manifest.files;evidence.peakMemoryBytes=null;evidence.memoryMeasurement='unavailable; not measured';
// Exact official corpus selection and transcripts prepared before inference.
const corpus=JSON.parse(await readFile('human-speech-fixtures/manifest.json','utf8'));
assert.equal(corpus.schema,'eg.human-speech-fixtures.v1');assert.equal(corpus.publisherMD5,'32fa31d27d2e1cad72775fee3f4849a9');
assert.equal(corpus.license,'CC BY 4.0');assert.match(corpus.archiveSHA256,/^[a-f0-9]{64}$/);
assert.deepEqual(corpus.cases.map(c=>c.id),['260-123286-0000','1221-135766-0002','672-122797-0000','two-speaker-sequential']);
assert.deepEqual(corpus.cases.map(c=>c.speakers),[['260'],['1221'],['672'],['260','1221']]);
const fixtures=[];
for(const c of corpus.cases){
 assert.equal(c.file,c.id+'.wav');assert.equal(c.maxWER,.2);assert.equal(c.maxCER,.15);
 assert(typeof c.reference==='string'&&c.reference.trim()&&c.reference.length<=2000);
 assert(Number.isSafeInteger(c.samples)&&c.samples>=4000&&c.samples<=480000);
 const bytes=await readFile(resolve('human-speech-fixtures',c.file));
 assert.equal(bytes.length,c.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),c.sha256);
 fixtures.push({...c,bytes});
}
evidence.fixture={source:corpus.source,archiveSHA256:corpus.archiveSHA256,publisherMD5:corpus.publisherMD5,license:corpus.license,attribution:corpus.attribution,scope:'three distinct real read-speech speakers and one sequential two-speaker clip; not unseen training-data guarantee, accent/noise or diarization certification'};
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
 for(const c of fixtures){
  const before=await page.evaluate(()=>window.__runs.length);
  await page.locator('#audio-file').setInputFiles({name:'speech.wav',mimeType:'audio/wav',buffer:c.bytes});
  await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),before);
  assert.equal(runs.length,1);assert.equal(runs[0].samples,c.samples);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal(typeof raw,'string');assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const scores=speechScores(c.reference,raw);
  const row={id:c.id,speakers:c.speakers,reference:c.reference,transcript:raw,sha256:c.sha256,sourceSHA256:c.sourceSHA256,modified:c.modified,...scores,correct:scores.wer<=.2&&scores.cer<=.15,samples:c.samples,latencyMs:runs[0].latencyMs};
  evidence.cases.push(row);console.log(JSON.stringify(row));
 }
 // Invalid audio must fail without dispatching model execution.
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#audio-file').setInputFiles({name:'invalid.wav',mimeType:'audio/wav',buffer:Buffer.alloc(128)});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Local audio decode failed:'),null,{timeout:10000});
 assert.equal(await page.evaluate(()=>window.__runs.length),before);evidence.invalidAudioRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 evidence.summary={correct:evidence.cases.filter(c=>c.correct).length,total:4};assert(evidence.cases.length===4&&evidence.cases.every(c=>c.correct),'Frozen ASR accuracy or non-speech rejection gate failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.failureClassification=evidence.cases.length===4&&evidence.cases.some(c=>!c.correct)?'model-accuracy':'requires-diagnosis';evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('human-speech-accuracy-evidence',{recursive:true});await writeFile('human-speech-accuracy-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
