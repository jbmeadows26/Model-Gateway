// Actual native embedding vectors, not synthetic retrieval results.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('acceptance-nomic-retrieval'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'nomic-ai/nomic-embed-text-v1.5');assert.equal(manifest.revision,'d2b69e1ef22de7e4c571959be752fc77c2383fec');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-nomic-private-retrieval',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
// Three shared-category but deliberately new document-ranking fixtures.
// Expected indices are never supplied to the worker.
const cases=[
 {id:'accounting',query:'What document shows money coming into and leaving a business?',docs:['A balance sheet lists assets, liabilities and equity at a particular date.','A cash flow statement reports cash receipts and cash payments during a period.','An income statement summarizes revenue and expenses.'],expected:1},
 {id:'networking',query:'What should I change to make a website domain resolve to a new IPv4 address?',docs:['An MX record tells mail servers where to deliver email.','A TXT record publishes text-based verification or policy data.','An A record maps a domain name to an IPv4 address.'],expected:2},
 {id:'cooking',query:'How can I keep bread from sticking to the baking pan?',docs:['Grease the baking pan or line it with parchment paper.','Use a thermometer to check the temperature of cooked bread.','Let dough rise in a warm place before baking.'],expected:0}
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
  const input=JSON.stringify(['search_query: '+c.query,...c.docs.map(d=>'search_document: '+d)]);
  const started=performance.now();const start=await page.evaluate(()=>window.__runs.length);
  await page.locator('#prompt').fill(input);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),start);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,input);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const vectors=JSON.parse(raw);assert.equal(vectors.length,4);
  for(const v of vectors){assert.equal(v.length,768);assert(v.every(Number.isFinite));assert(Math.abs(Math.hypot(...v)-1)<0.001);}
  const scores=vectors.slice(1).map(v=>v.reduce((n,x,i)=>n+x*vectors[0][i],0));
  const ranked=scores.map((score,i)=>({score,i})).sort((a,b)=>b.score-a.score);
  evidence.cases.push({id:c.id,elapsedMs:performance.now()-started,scores,ranked:ranked.map(x=>x.i),expected:c.expected,correct:ranked[0].i===c.expected&&ranked[0].score>ranked[1].score,dimensions:768});
 }
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.length===3&&evidence.cases.every(c=>c.correct),'Frozen retrieval fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('nomic-retrieval-evidence',{recursive:true});await writeFile('nomic-retrieval-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
