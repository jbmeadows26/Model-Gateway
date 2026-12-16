import { chromium, webkit } from 'playwright';
import { createServer } from 'node:http';
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';

const deployment=JSON.parse(await readFile("vercel.json","utf8"));
const root=resolve('vercel-public');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.png':'image/png'};
const requests=[];
const server=createServer(async(req,res)=>{
 try {
  const u=new URL(req.url,'http://localhost');
  requests.push({method:req.method,path:u.pathname});
  if(req.method!=='GET'||u.pathname.startsWith('/api/')){res.writeHead(503).end();return;}
  let file=resolve(root,'.'+decodeURIComponent(u.pathname==='/workspace'?'/workspace.html':u.pathname));
  if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(file)).isDirectory())file=resolve(file,'index.html');
  res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream');
  // Use the actual deployment policy, not a relaxed CI substitute.
  const headerRule=deployment.headers.find(h=>h.source===u.pathname);
  for(const h of headerRule?.headers??[])res.setHeader(h.key,h.value);
  res.end(await readFile(file));
 } catch {res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const engine=process.env.LOCAL_QA_ENGINE==='webkit'?'webkit':'chromium';
const browser=await (engine==='webkit'?webkit:chromium).launch();
const evidence={engine,sha:process.env.GATEWAY_TEST_SHA??null,physicalDevice:false,isolatedPreview:true,checks:[],outputs:[],errors:[]};
let page,lab;
try {
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 let privatePhase=false;
 const external=[];
 context.on('request',r=>{if(privatePhase&&!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))external.push(r.url().split('?')[0]);});
 await context.route('**/*',r=>{
  const u=r.request().url();
  if(u.startsWith(origin+'/'))return r.continue();
  if(!privatePhase&&new URL(u).hostname==='huggingface.co')return r.continue();
  if(!privatePhase&&(/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(u).hostname)))return r.continue();
  return r.abort();
 });
 // Observe native workers without subclassing the browser's Worker constructor.
 // Attach before the first posted prompt; never substitute model output.
 await context.addInitScript(()=>{
  window.__acceptanceMessages=[];
  const post=Worker.prototype.postMessage, observed=new WeakSet();
  Worker.prototype.postMessage=function(data,...args){
   if(typeof data?.prompt==='string'&&!observed.has(this)){
    observed.add(this);
    this.addEventListener('message',e=>window.__acceptanceMessages.push(e.data));
   }
   return Reflect.apply(post,this,[data,...args]);
  };
 });
 const attach=tab=>{
  tab.on('pageerror',e=>evidence.errors.push(e.message));
  tab.on('console',m=>{if(m.type()==='error'||m.type()==='warning')evidence.errors.push(m.type()+': '+m.text().slice(0,400));});
 };
 context.on('requestfailed',r=>{if(r.url().startsWith(origin+'/local-lab/'))evidence.errors.push('local asset: '+r.url().split('?')[0]+' '+r.failure()?.errorText);});
 page=await context.newPage();attach(page);
 const run=page.locator('#private-model-run');
 const cancel=page.locator('#private-model-cancel');
 const prompt=page.locator('#prompt');
 const result=page.locator('#private-model-result');
 const record=name=>evidence.checks.push({name,passed:true});
 await page.goto(origin+'/workspace');
 await run.waitFor();
 await prompt.fill('Reply with one word.');
 await run.click();
 await page.waitForFunction(()=>document.querySelector('#private-model-result')?.dataset.state==='error',null,{timeout:30000});
 assert.equal(await result.textContent(),'Install the private model first.');
 record('missing-install-rejected');
 const installLink=await page.getByRole('link',{name:'Install or manage private on-device AI'}).getAttribute('href');
 assert.equal(installLink,'/local-lab/');
 // Exercise the new inline installer on the real preview, not a substitute.
 const before=page.url(),savedPrompt=await prompt.inputValue();
 await page.getByRole('link',{name:'Install or manage private on-device AI'}).click();
 const panel=page.locator('[data-inline-install]');
 await panel.getByText('Ready for explicit installation.',{exact:false}).waitFor({timeout:120000});
 assert.equal(page.url(),before);assert.equal(await prompt.inputValue(),savedPrompt);
 assert.equal(await panel.locator('[data-install]').isDisabled(),true);
 await panel.locator('input[type=checkbox]').check();
 await panel.locator('[data-install]').click();
 await panel.getByText('Verified model stored.',{exact:false}).waitFor({timeout:300000});
 assert.equal(page.url(),before);assert.equal(await prompt.inputValue(),savedPrompt);
 await page.locator('#done-models').click();
 record('consented-real-installation');
 record('inline-install-preserves-workspace-and-prompt');
 // Keep the lab open for the existing verified WebKit worker lifecycle;
 // it must recognize the installed cache, not download a second model.
 lab=await context.newPage();attach(lab);
 await lab.goto(origin+installLink);
 await lab.getByText('Model stored on this device.',{exact:true}).waitFor({timeout:120000});
 // Observe the entire reload and execution phase; no timing gap may hide catalog traffic.
 privatePhase=true;
 await page.reload();
 await run.waitFor();
 // Test the online shell with hosted inference disabled, not offline workspace navigation.
 privatePhase=true;
 const baseline=requests.length;
 async function execute(task){
  const start=await page.evaluate(()=>window.__acceptanceMessages.length);
  await prompt.fill(task);await run.click();
  // Wait on the actual application terminal state first, so pre-worker failures
  // are reported immediately rather than looking like an inference timeout.
  await page.waitForFunction(()=>['complete','error'].includes(document.querySelector('#private-model-result')?.dataset.state),null,{timeout:180000});
  assert.equal(await result.getAttribute('data-state'),'complete',await result.textContent());
  const messages=await page.evaluate(n=>window.__acceptanceMessages.slice(n),start);
  const terminal=messages.find(m=>m.type==='result'||m.type==='error');
  assert(terminal,'No native worker terminal message recorded: '+JSON.stringify(messages));
  assert.equal(terminal.type,'result',JSON.stringify(terminal));
  assert.equal(typeof terminal.answer,'string');assert(terminal.answer.trim());
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Run installed private model')?.disabled);
  assert.equal(await result.textContent(),terminal.answer);
  evidence.outputs.push({task,answer:terminal.answer});
 }
 await execute('Name one color.');
 record('actual-workspace-prompt-execution');
 await prompt.fill('Write a long list of animals.');
 await run.click();
 await page.waitForFunction(()=>document.querySelector('#private-model-result')?.dataset.state==='running',null,{timeout:30000});
 await cancel.click({timeout:30000});
 assert.equal(await result.textContent(),'Private execution cancelled.');
 assert(await run.isEnabled());
 assert(await cancel.isDisabled());
 record('workspace-cancellation');
 await execute('Name one animal.');
 record('successful-run-after-cancellation');
 // Inject a reversible corrupt artifact; never substitute a model response.
 await page.evaluate(async()=>{
  const shell=await caches.open('eg-local-shell-v1');
  const manifest=await (await shell.match(location.origin+'/local-lab/manifest.json')).json();
  const f=manifest.files.find(x=>x.path.endsWith('.json'));
  if(!f)throw Error('Missing JSON artifact fixture');
  const cache=await caches.open('eg-local-model-v1-smollm2');
  const url=location.origin+'/local-lab/models/'+manifest.model+'/'+f.path;
  window.__savedArtifact={url,response:await cache.match(url)};
  await cache.put(url,new Response('corrupted acceptance fixture'));
 });
 await prompt.fill('Name a planet.');await run.click();
 await page.waitForFunction(()=>document.querySelector('#private-model-result')?.dataset.state==='error',null,{timeout:30000});
 assert.match(await result.textContent(),/Stored model integrity failed/);
 record('corrupt-artifact-rejected');
 await page.evaluate(async()=>{
  const {url,response}=window.__savedArtifact;
  await (await caches.open('eg-local-model-v1-smollm2')).put(url,response);
  delete window.__savedArtifact;
 });
 await execute('Name one planet.');
 record('successful-run-after-failed-task');
 // The next acceptance gate checks the main workspace's actual result/export contract.
 // Preserve independent lifecycle evidence even if the unified-report gate fails.
 try {
  const actual=evidence.outputs.at(-1);
  const standard=page.locator('#results');
  assert(await standard.isVisible(),'Unified workspace results are not visible after real local inference.');
  assert((await standard.innerText()).includes(actual.answer),'Unified workspace results do not contain the observed real worker answer.');
  record('unified-real-execution-results');
  const exportButton=page.locator('#export');
  assert(await exportButton.isEnabled(),'Main workspace export is disabled after genuine local inference.');
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:15000}),exportButton.click()]);
  const data=JSON.parse(await readFile(await download.path(),'utf8'));
  assert.equal(data.prompt,actual.task,'Exported report prompt does not match the actual submitted task.');
  assert(data.answers?.some(a=>a.answer===actual.answer&&a.status==='answered'),'Export does not include the actual successful local model answer.');
  record('actual-execution-results-export');
 } catch(e) {
  evidence.checks.push({name:'unified-results-and-export',passed:false,error:String(e)});
 }

 assert(!requests.slice(baseline).some(r=>r.method!=='GET'||r.path.includes('/infer')));
 assert.deepEqual(external,[]);
 record('no-hosted-inference-requests');
 privatePhase=false;
 await lab.reload();
 await lab.getByText('Model stored on this device.',{exact:true}).waitFor({timeout:30000});
 await lab.locator('#remove').click();
 await lab.getByText('Model removed.',{exact:true}).waitFor();
 assert(await lab.locator('#run').isDisabled());
 record('actual-model-removal');
 await page.goto(origin+'/workspace');
 await run.waitFor();
 await prompt.fill('Name one fruit.');await run.click();
 await page.waitForFunction(()=>document.querySelector('#private-model-result')?.dataset.state==='error',null,{timeout:30000});
 assert.equal(await result.textContent(),'Install the private model first.');
 record('workspace-rejects-removed-model');
 assert(evidence.checks.every(c=>c.passed),'One or more required acceptance checks failed. See independent evidence checks.');
 evidence.passed=true;
} catch(e){evidence.passed=false;evidence.failure=String(e);
 evidence.terminal=await page?.evaluate(()=>({state:document.querySelector('#private-model-result')?.dataset.state,text:document.querySelector('#private-model-result')?.textContent,progress:document.querySelector('#progress')?.textContent,messages:window.__acceptanceMessages})).catch(()=>null);
 throw e;}
finally{
 await mkdir('functional-acceptance-evidence',{recursive:true});
 await writeFile('functional-acceptance-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));
 await page?.screenshot({path:'functional-acceptance-evidence/'+engine+'.png',timeout:5000}).catch(()=>{});
 console.log(JSON.stringify(evidence));
 await browser.close();server.close();
}
