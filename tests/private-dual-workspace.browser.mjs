import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('private-dual-preview'),engine=process.env.LOCAL_QA_ENGINE==='webkit'?'webkit':'chromium';
const evidence={engine,sha:process.env.GATEWAY_TEST_SHA,scope:'isolated-unified-workspace-preview',physicalDevice:false,qualityVerified:false,checks:[],reports:[],requests:[]};
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');
  if(req.method!=='GET'||u.pathname.startsWith('/api/')){evidence.requests.push({method:req.method,path:u.pathname});res.writeHead(503).end();return;}
  let p=resolve(root,'.'+decodeURIComponent(u.pathname==='/workspace'?'/workspace.html':u.pathname));
  if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,'index.html');
  res.setHeader('Content-Type',types[extname(p)]||'application/octet-stream');
  if(p.endsWith('/worker.mjs'))res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser,page,privatePhase=false;const outbound=[],workerURLs=[];
try{
 browser=await (engine==='webkit'?webkit:chromium).launch();
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 context.on('request',r=>{if(privatePhase&&!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))outbound.push(r.url().split('?')[0]);});
 await context.route('**/*',r=>{const u=r.request().url();if(u.startsWith(origin+'/'))return r.continue();if(!privatePhase&&/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(u).hostname))return r.continue();return r.abort();});
 await context.addInitScript(()=>{
  window.__runs=[];const post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(data,...args){
   if(typeof data?.prompt==='string'){const record={prompt:data.prompt,started:Date.now()};window.__runs.push(record);const worker=this;const listener=e=>{if(['result','error'].includes(e.data?.type)){record.ended=Date.now();record.terminal=e.data;worker.removeEventListener('message',listener);}};worker.addEventListener('message',listener);}
   return Reflect.apply(post,this,[data,...args]);
  };
 });
 const tabs=[];
 for(const path of ['/local-lab/','/local-coder/']){
  const lab=await context.newPage();tabs.push(lab);await lab.goto(origin+path);
  await lab.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});
  await lab.locator('#consent').check();await lab.locator('#install').click();
  await lab.getByText('Download verified. Ready for local execution.',{exact:true}).waitFor({timeout:300000});
 }
 page=await context.newPage();page.on('worker',w=>workerURLs.push(w.url()));await page.goto(origin+'/workspace');await page.locator('#private-dual-run').waitFor();privatePhase=true;
 const baseline=evidence.requests.length;
 const modelA='HuggingFaceTB/SmolLM2-135M-Instruct',modelB='onnx-community/Qwen2.5-Coder-0.5B-Instruct';
 const record=name=>evidence.checks.push({name,passed:true});
 async function execute(kind,prompt,models){
  const start=await page.evaluate(()=>window.__runs.length),urlStart=workerURLs.length;
  await page.locator('#private-dual-kind').selectOption(kind);await page.locator('#prompt').fill(prompt);await page.locator('#private-dual-run').click();
  await page.waitForFunction(()=>['complete','error','cancelled'].includes(document.querySelector('#private-dual-status')?.dataset.state),null,{timeout:650000});
  assert.equal(await page.locator('#private-dual-status').getAttribute('data-state'),'complete',await page.locator('#private-dual-status').innerText());
  const runs=await page.evaluate(n=>window.__runs.slice(n),start);assert.equal(runs.length,models.length);
  assert(runs.every(r=>r.terminal?.type==='result'&&r.terminal.answer.trim()));
  const urls=workerURLs.slice(urlStart);assert.equal(urls.length,models.length);
  assert.equal(urls.filter(u=>u.includes('/local-coder/worker.mjs')).length,models.filter(m=>m===modelB).length);
  assert.equal(urls.filter(u=>u.includes('/local-lab/worker.mjs')).length,models.filter(m=>m===modelA).length);
  assert(await page.locator('#results').isVisible());
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:15000}),page.locator('#export').click()]);
  const report=JSON.parse(await readFile(await download.path(),'utf8'));
  assert.equal(report.task,prompt);assert.deepEqual(report.stages.map(s=>s.requested),models);
  for(const s of report.stages){assert.equal(s.status,'responses-received');assert(runs.some(r=>r.terminal.answer===s.answer));assert(report.modelResponses.some(a=>a.stageId===s.id&&a.answer===s.answer&&a.requestedModel===s.requested));}
  assert.equal(report.validation,'not-executed');assert.equal(report.workflow.execution.qualityVerified,false);
  evidence.reports.push({kind,report,runs});return {report,runs};
 }
 await execute('general','Name one color.',[modelA]);record('general-profile-uses-installed-general-model');
 await execute('coding','Write a short JavaScript add function.',[modelB]);record('coding-profile-uses-installed-coder');
 const pair=await execute('compare','Write a short JavaScript add function.',[modelA,modelB]);
 assert(Math.max(...pair.runs.map(r=>r.started))<Math.min(...pair.runs.map(r=>r.ended)));record('workspace-two-native-workers-overlap');
 const chain=await execute('engineering','Write a JavaScript function to add two numbers.',[modelB,modelA,modelB]);
 assert(chain.runs[1].prompt.includes(JSON.stringify(chain.runs[0].terminal.answer)));
 assert(chain.runs[2].prompt.includes(JSON.stringify(chain.runs[0].terminal.answer))&&chain.runs[2].prompt.includes(JSON.stringify(chain.runs[1].terminal.answer)));
 assert.equal(chain.report.candidate,chain.runs[2].terminal.answer);record('workspace-automatic-engineering-chain-and-real-export');
 await tabs[1].locator('#remove').click();await tabs[1].getByText('Model removed.',{exact:true}).waitFor();
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#private-dual-kind').selectOption('engineering');await page.locator('#private-dual-run').click();
 await page.waitForFunction(()=>document.querySelector('#private-dual-status')?.dataset.state==='error',null,{timeout:60000});
 assert.match(await page.locator('#private-dual-status').innerText(),/Install the required private model/);
 assert.equal(await page.evaluate(()=>window.__runs.length),before);assert(await page.locator('#export').isDisabled());record('missing-required-model-blocks-all-dispatch');
 assert.deepEqual(outbound,[]);assert(!evidence.requests.slice(baseline).some(r=>r.method!=='GET'||r.path.includes('/infer')));record('no-hosted-inference-or-external-request');
 evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#private-dual-status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{await mkdir('private-dual-evidence',{recursive:true});await writeFile('private-dual-evidence/'+engine+'.json',JSON.stringify({...evidence,outbound,workerURLs},null,2));await page?.screenshot({path:'private-dual-evidence/'+engine+'.png',timeout:5000}).catch(()=>{});console.log(JSON.stringify({...evidence,outbound,workerURLs}));await browser?.close();server.close();}
