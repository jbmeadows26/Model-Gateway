// Actual native start/end logits and context-only answer span, not generated answers.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('acceptance-minilm-extractive-qa'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'onnx-community/all-MiniLM-L12-v2-qa-all-ONNX');assert.equal(manifest.revision,'222ce933417187f06dd936952104aabfe889925c');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-minilm-private-extractive-qa',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
const cases=[
 {id:'location',question:'Where does Nora live?',context:'Nora lives in Boston. Her sister lives in Chicago.',expected:'boston'},
 {id:'date',question:'When does the library open?',context:'The museum opens at ten. The library opens at nine every weekday.',expected:'nine'},
 {id:'document',question:'Who signed the contract?',context:'The contract was signed by Alice. Bob delivered the document.',expected:'alice'},
 {id:'numeric',question:'How many chairs are in the room?',context:'The room contains twelve chairs and three tables.',expected:'twelve'},
 {id:'unanswerable',question:'What is the name of the mayor?',context:'The city park has two ponds and a walking trail. The park closes at dusk.',expected:''}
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
  const input=JSON.stringify([c.question,c.context]);
  const start=await page.evaluate(()=>window.__runs.length);
  await page.locator('#prompt').fill(input);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),start);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,input);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const result=JSON.parse(raw);
  assert.equal(typeof result.answer,'string');assert(Number.isFinite(result.nullScore)&&Number.isFinite(result.bestSpanScore));
  const observed=result.answer.toLowerCase().trim();assert(!observed||c.context.toLowerCase().includes(observed));
  assert.equal(observed!=='',result.bestSpanScore>result.nullScore);
  evidence.cases.push({id:c.id,observed,expected:c.expected,raw:result,correct:observed===c.expected});

 }
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.length===5&&evidence.cases.every(c=>c.correct),'Frozen extractive QA or abstention fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('minilm-extractive-qa-evidence',{recursive:true});await writeFile('minilm-extractive-qa-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
