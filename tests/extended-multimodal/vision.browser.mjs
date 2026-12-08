// Extended native vision accuracy; isolated copy of the pinned qualification harness.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cases,render} from './vision-fixtures.mjs';
import {visionCorrect} from './metrics.mjs';
const root=resolve('acceptance-smolvlm-vision'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'HuggingFaceTB/SmolVLM-256M-Instruct');assert.equal(manifest.revision,'c2bf2d847b92fbb2abe5a5b6e8825c99efcfade2');assert.equal(manifest.productionApproved,false);
const evidence={scope:'extended-smolvlm-vision',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
evidence.runtime=manifest.runtime;evidence.backend='wasm (pinned builder configuration)';evidence.artifactHashes=manifest.files;evidence.peakMemoryBytes=null;evidence.memoryMeasurement='unavailable; not measured';evidence.fixtureProvenance='project-authored procedural images; controlled, not real-world holdout';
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
   if(typeof data?.prompt==='string'&&data.image instanceof Uint8Array){const run={prompt:data.prompt,width:data.width,height:data.height,bytes:data.image.length,started:performance.now()};window.__runs.push(run);const observer=e=>{if(['result','error'].includes(e.data?.type)){run.terminal=e.data;run.latencyMs=performance.now()-run.started;this.removeEventListener('message',observer);}};this.addEventListener('message',observer);}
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
 for(const c of cases){
  const png=await page.evaluate(render,{scene:c.scene,variant:c.variant});
  const fixtureBytes=Buffer.from(png,'base64');
  const before=await page.evaluate(()=>window.__runs.length);
  await page.locator('#image-file').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:fixtureBytes});
  await page.locator('#prompt').fill(c.prompt);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),before);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,c.prompt);assert.equal(runs[0].bytes,runs[0].width*runs[0].height*3);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  evidence.cases.push({id:c.id,prompt:c.prompt,answer:raw,expected:c.expected,critical:!!c.critical,correct:visionCorrect(c.expected,raw),sha256:createHash('sha256').update(fixtureBytes).digest('hex'),width:runs[0].width,height:runs[0].height,latencyMs:runs[0].latencyMs});
 }
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#image-file').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.alloc(128)});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Local image decode failed:'),null,{timeout:10000});
 assert.equal(await page.evaluate(()=>window.__runs.length),before);evidence.invalidImageRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 evidence.summary={correct:evidence.cases.filter(c=>c.correct).length,total:cases.length,criticalPassed:evidence.cases.filter(c=>c.critical).every(c=>c.correct)};
 assert(evidence.cases.length===cases.length&&evidence.cases.every(c=>c.correct),'Frozen extended vision gate failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.failureClassification=evidence.cases.length===cases.length&&evidence.cases.some(c=>!c.correct)?'model-accuracy':'requires-diagnosis';evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('extended-vision-evidence',{recursive:true});await writeFile('extended-vision-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
