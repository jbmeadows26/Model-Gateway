// Actual native cross-encoder raw logits, not embedding similarity.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('acceptance-msmarco-reranking'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'cross-encoder/ms-marco-MiniLM-L6-v2');assert.equal(manifest.revision,'233902d25c440f23af6f7d6e94d2946bac0bee0a');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-msmarco-private-reranking',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
const cases=[
 {id:'medical',query:'How does insulin regulate blood sugar?',docs:['Insulin helps cells absorb glucose and reduces blood glucose levels.','A violin has four strings and is played with a bow.','Mountains form through tectonic uplift and erosion.'],expected:0},
 {id:'software',query:'How can I undo a Git commit without losing changes?',docs:['Bread dough rises as yeast ferments sugar.','A soft Git reset moves HEAD but keeps changes staged.','Coral reefs support diverse marine ecosystems.'],expected:1},
 {id:'gardening',query:'When should tomatoes be watered?',docs:['The train runs every twenty minutes.','Solar panels convert sunlight into electricity.','Water tomato plants at the base in the morning when the soil is dry.'],expected:2},
 {id:'heldout-paraphrase',query:'Where can I see the date my passport expires?',docs:['The expiry date is printed on the passport identity page.','A passport application appointment can be rescheduled online.','The library closes at six.'],expected:0}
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
  const input=JSON.stringify([c.query,...c.docs]);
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
 const invalid=['query','doc','', 'other'];
 const start=await page.evaluate(()=>window.__runs.length);
 await page.locator('#prompt').fill(JSON.stringify(invalid));await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
 const bad=await page.evaluate(n=>window.__runs.slice(n),start);
 assert.equal(bad.length,1);assert.equal(bad[0].terminal?.type,'error');assert.match(bad[0].terminal.message,/Invalid reranking batch/);evidence.invalidInputRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.length===4&&evidence.cases.every(c=>c.correct),'Frozen retrieval fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('msmarco-reranking-evidence',{recursive:true});await writeFile('msmarco-reranking-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
