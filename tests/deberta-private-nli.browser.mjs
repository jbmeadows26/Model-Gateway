// Actual native paired NLI logits, not keyword rules or generated answers.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('acceptance-deberta-nli'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'cross-encoder/nli-deberta-v3-xsmall');assert.equal(manifest.revision,'a150876415327c80daeff35ca6f68f5ed8cf5c24');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-deberta-private-nli',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
const cases=[
 {
  "id": "entailment-paraphrase",
  "premise": "The invoice was paid in full on Monday.",
  "hypothesis": "The invoice was completely paid on Monday.",
  "expected": 1
 },
 {
  "id": "contradiction-negation",
  "premise": "The office is closed on Sunday.",
  "hypothesis": "The office is open on Sunday.",
  "expected": 0
 },
 {
  "id": "neutral-unknown",
  "premise": "The contract was signed by both parties.",
  "hypothesis": "The contract is valid for twelve months.",
  "expected": 2
 },
 {
  "id": "entailment-inclusion",
  "premise": "A child is playing a violin on the stage.",
  "hypothesis": "Someone is playing a musical instrument.",
  "expected": 1
 },
 {
  "id": "contradiction-numeric",
  "premise": "There are exactly three chairs in the room.",
  "hypothesis": "There are exactly seven chairs in the room.",
  "expected": 0
 },
 {
  "id": "neutral-evidence",
  "premise": "The shipment arrived at the warehouse yesterday.",
  "hypothesis": "The shipment contained computer parts.",
  "expected": 2
 }
];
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
 const context=await browser.newContext({viewport:{width:390,height:844},...(engine==='firefox'?{}:{isMobile:true,hasTouch:true})});
 context.on('request',r=>{if(privatePhase&&!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))evidence.outbound.push(r.url().split('?')[0]);});
 await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/'))return r.continue();if(!privatePhase&&/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(url).hostname))return r.continue();return r.abort();});
 await context.addInitScript(()=>{
  window.__runs=[];const post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(data,...args){
   if(typeof data?.prompt==='string'){const run={prompt:data.prompt};window.__runs.push(run);const observer=e=>{if(['result','error'].includes(e.data?.type)){run.terminal=e.data;this.removeEventListener('message',observer);}};this.addEventListener('message',observer);}
   return Reflect.apply(post,this,[data,...args]);
  };
 });
 page=await context.newPage();await page.goto(origin+'/local-lab/');
 await page.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});
 assert(await page.locator('#install').isDisabled());
 await page.locator('#consent').check();await page.locator('#install').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Download verified. Ready for local execution.'||document.querySelector('#cancel')?.disabled&&!document.querySelector('#install')?.disabled,null,{timeout:300000});
 evidence.installation=await page.locator('#status').innerText();assert.equal(evidence.installation,'Download verified. Ready for local execution.');
 privatePhase=true;await context.setOffline(true);
 for(const c of cases){
  const input=JSON.stringify([c.premise,c.hypothesis]);
  const start=await page.evaluate(()=>window.__runs.length);
  await page.locator('#prompt').fill(input);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),start);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,input);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const scores=JSON.parse(raw);assert(Array.isArray(scores)&&scores.length===3&&scores.every(Number.isFinite));assert(!scores.every(x=>x===scores[0]));
  const ranked=scores.map((score,i)=>({score,i})).sort((a,b)=>b.score-a.score||a.i-b.i);
  evidence.cases.push({id:c.id,scores,ranked:ranked.map(x=>x.i),expected:c.expected,correct:ranked[0].i===c.expected&&ranked[0].score>ranked[1].score});
 }
 const invalid=['premise',''];
 const start=await page.evaluate(()=>window.__runs.length);
 await page.locator('#prompt').fill(JSON.stringify(invalid));await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
 const bad=await page.evaluate(n=>window.__runs.slice(n),start);
 assert.equal(bad.length,1);assert.equal(bad[0].terminal?.type,'error');assert.match(bad[0].terminal.message,/Invalid NLI pair/);evidence.invalidInputRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.length===6&&evidence.cases.every(c=>c.correct),'Frozen NLI fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('deberta-nli-evidence',{recursive:true});await writeFile('deberta-nli-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
