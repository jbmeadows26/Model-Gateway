// Actual native speech recognition on a pinned public speech recording.
import {chromium,webkit,firefox} from 'playwright';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {ttsCases,gate} from './kokoro-quality-fixtures.mjs';
import {speechScores} from './metrics.mjs';
const root=resolve('acceptance-whisper-transcription'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'Xenova/whisper-tiny.en');assert.equal(manifest.revision,'2652e278597dfbdcae0e1fb71608abc7b39a991b');assert.equal(manifest.productionApproved,false);
const evidence={scope:'delivery-reset-kokoro-independent-diagnosis',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
// Reuse the original failed-run WAVs, not new synthesis. Both controls have identical hashes in all three original engines.
const originalSha='a136191328e87de068e7b223fbc550493a6c54a6',originalRun=48187377183;
const pins=Object.freeze({'spoken-numbers':'81779eb144f43970576ac7c3377b76bbe8fc9589297404b33b13e5bdf40d09ce','proper-names':'7bf3061d582c649d5e509815f9a37c46191d888506c6ecb91bf12f36b0b1c32f'});
const dir='original-kokoro-artifact';
const generatedEvidence=JSON.parse(await readFile(dir+'/extended-kokoro-quality-evidence/'+engine+'.json','utf8'));
const prior=JSON.parse(await readFile(dir+'/extended-kokoro-intelligibility-evidence/'+engine+'.json','utf8'));
assert.equal(generatedEvidence.sha,originalSha);assert.equal(prior.sha,originalSha);assert.equal(generatedEvidence.engine,engine);assert.equal(prior.engine,engine);assert.equal(generatedEvidence.passed,true);
evidence.originalRun=originalRun;evidence.originalSha=originalSha;evidence.originalGateRemainsFailed=true;evidence.diagnosticOnly=true;evidence.synthesisGatePassed=generatedEvidence.passed===true;evidence.runtime=manifest.runtime;evidence.artifactHashes=manifest.files;evidence.listeningReview='not performed';
const selected=ttsCases.filter(c=>Object.hasOwn(pins,c.id));assert.equal(selected.length,2);
const fixtures=await Promise.all(selected.map(async c=>{
 const row=generatedEvidence.cases.find(r=>r.id===c.id),old=prior.cases.find(r=>r.id===c.id);
 assert(row?.correct&&old);assert.equal(row.wavSHA256,pins[c.id]);assert.equal(old.sha256,pins[c.id]);assert.equal(old.reference,c.text);
 const audio=await readFile(dir+'/extended-kokoro-quality-evidence/'+engine+'-'+c.id+'.wav');
 assert.equal(createHash('sha256').update(audio).digest('hex'),pins[c.id]);
 return {id:c.id,reference:c.text,sha256:pins[c.id],audio,priorTranscript:old.transcript,priorWER:old.wer,priorCER:old.cer,priorPassed:old.correct};
}));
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
 for(const fixture of fixtures){
 if(fixture.unavailable){evidence.cases.push({id:fixture.id,reference:fixture.reference,correct:false,unavailable:true});continue;}
 const start=await page.evaluate(()=>window.__runs.length);
 await page.locator('#audio-file').setInputFiles({name:'speech.wav',mimeType:'audio/wav',buffer:fixture.audio});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
 const runs=await page.evaluate(n=>window.__runs.slice(n),start);
 assert.equal(runs.length,1);assert(runs[0].samples>4000&&runs[0].samples<=480000);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
 const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
 const scores=speechScores(fixture.reference,raw);
 evidence.cases.push({id:fixture.id,transcript:raw,reference:fixture.reference,sha256:fixture.sha256,priorTranscript:fixture.priorTranscript,priorWER:fixture.priorWER,priorCER:fixture.priorCER,priorPassed:fixture.priorPassed,...scores,correct:scores.wer<=gate.maxWER&&scores.cer<=gate.maxCER,samples:runs[0].samples,latencyMs:runs[0].latencyMs});
 }
 // Invalid audio must fail without dispatching model execution.
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#audio-file').setInputFiles({name:'invalid.wav',mimeType:'audio/wav',buffer:Buffer.alloc(128)});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Local audio decode failed:'),null,{timeout:10000});
 assert.equal(await page.evaluate(()=>window.__runs.length),before);evidence.invalidAudioRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 evidence.summary={correct:evidence.cases.filter(c=>c.correct).length,total:selected.length};assert(evidence.synthesisGatePassed&&evidence.cases.length===selected.length&&evidence.cases.every(c=>c.correct),'Independent intelligibility or synthesis gate failed; no promotion');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('delivery-reset-kokoro-diagnostic-evidence',{recursive:true});await writeFile('delivery-reset-kokoro-diagnostic-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
