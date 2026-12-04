import { chromium, webkit } from 'playwright';
import { createServer } from 'node:http';
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';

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
  if(file.endsWith('/local-lab/worker.mjs'))res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(file));
 } catch {res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const engine=process.env.LOCAL_QA_ENGINE==='webkit'?'webkit':'chromium';
const browser=await (engine==='webkit'?webkit:chromium).launch();
const evidence={engine,sha:process.env.GATEWAY_TEST_SHA??null,physicalDevice:false,isolatedPreview:true,checks:[],outputs:[],errors:[]};
let page;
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
 // Observe real worker messages without replacing worker implementation or model output.
 await context.addInitScript(()=>{
  const RealWorker=window.Worker;
  window.__acceptanceMessages=[];
  window.Worker=class extends RealWorker{
   constructor(url,options){super(url,options);if(String(url).includes('/local-lab/worker.mjs'))this.addEventListener('message',e=>window.__acceptanceMessages.push(e.data));}
  };
 });
 page=await context.newPage();
 page.on('pageerror',e=>evidence.errors.push(e.message));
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
 await page.getByRole('link',{name:'Install or manage private on-device AI'}).click();
 await page.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});
 assert(await page.locator('#install').isDisabled());
 await page.locator('#consent').check();
 await page.locator('#install').click();
 await page.getByText('Download verified. Ready for local execution.',{exact:true}).waitFor({timeout:300000});
 record('consented-real-installation');
 await page.goto(origin+'/workspace');
 await run.waitFor();
 // Test the online shell with hosted inference disabled, not offline workspace navigation.
 privatePhase=true;
 const baseline=requests.length;
 async function execute(task){
  const start=await page.evaluate(()=>window.__acceptanceMessages.length);
  await prompt.fill(task);await run.click();
  await page.waitForFunction(n=>window.__acceptanceMessages.slice(n).some(m=>m.type==='result'||m.type==='error'),start,{timeout:180000});
  const messages=await page.evaluate(n=>window.__acceptanceMessages.slice(n),start);
  const terminal=messages.find(m=>m.type==='result'||m.type==='error');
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
 await page.goto(origin+'/local-lab/');
 await page.getByText('Model stored on this device.',{exact:true}).waitFor({timeout:30000});
 await page.locator('#remove').click();
 await page.getByText('Model removed.',{exact:true}).waitFor();
 assert(await page.locator('#run').isDisabled());
 record('actual-model-removal');
 await page.goto(origin+'/workspace');
 await run.waitFor();
 await prompt.fill('Name one fruit.');await run.click();
 await page.waitForFunction(()=>document.querySelector('#private-model-result')?.dataset.state==='error',null,{timeout:30000});
 assert.equal(await result.textContent(),'Install the private model first.');
 record('workspace-rejects-removed-model');
 assert(evidence.checks.every(c=>c.passed),'One or more required acceptance checks failed. See independent evidence checks.');
 evidence.passed=true;
} catch(e){evidence.passed=false;evidence.failure=String(e);throw e;}
finally{
 await mkdir('functional-acceptance-evidence',{recursive:true});
 await writeFile('functional-acceptance-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));
 await page?.screenshot({path:'functional-acceptance-evidence/'+engine+'.png',timeout:5000}).catch(()=>{});
 console.log(JSON.stringify(evidence));
 await browser.close();server.close();
}
