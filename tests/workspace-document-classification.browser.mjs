// Real vision model output on controlled, paired engineering image fixtures. No simulated inference.
import {chromium,webkit,firefox} from 'playwright';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('private-dual-preview'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'local-document/manifest.json'),'utf8'));
assert.equal(manifest.model,'Mozilla/docornot');assert.equal(manifest.revision,'95e2baacb5ded72b62bc8e193980cad67ae2f2d3');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-workspace-document-classification',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
// Deliberately simple visual smoke tests; not a comprehensive image benchmark.
const prompt='Classify local image';
const cases=[
 {id:'invoice',kind:'document',expected:'document'},
 {id:'letter',kind:'document',expected:'document'},
 {id:'architecture-photo',kind:'photo',file:'china.jpg',sha:'e6105b5d477883e457ce3cbdd526adac65f3ac47',size:196653,expected:'picture'},
 {id:'flower-photo',kind:'photo',file:'flower.jpg',sha:'988f972277f1acbbb15fbf07a7d790953fd3540f',size:142987,expected:'picture'}
];
const fixtureBase='https://raw.githubusercontent.com/scikit-learn/scikit-learn/25dee604bae18205b01548348388baf7a1cdfe0e/sklearn/datasets/images/';
const photos=new Map();
for(const c of cases.filter(c=>c.kind==='photo')){
 const r=await fetch(fixtureBase+c.file,{signal:AbortSignal.timeout(30000)});assert(r.ok);
 const bytes=Buffer.from(await r.arrayBuffer());assert.equal(bytes.length,c.size);
 assert.equal(createHash('sha1').update('blob '+bytes.length).update(Buffer.from([0])).update(bytes).digest('hex'),c.sha);
 photos.set(c.id,bytes);
}
const types={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm'};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');if(req.method!=='GET'||u.pathname.startsWith('/api/')){res.writeHead(403).end();return;}
  let p=resolve(root,'.'+decodeURIComponent(u.pathname==='/workspace'?'/workspace.html':u.pathname));
  if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,'index.html');
  res.setHeader('Content-Type',types[extname(p)]||'application/octet-stream');
  if(p.endsWith('/worker.mjs'))res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser,page,lab,privatePhase=false;
try{
 browser=await {chromium,webkit,firefox}[engine].launch();
 const context=await browser.newContext({viewport:{width:390,height:844},...(engine==='firefox'?{}:{isMobile:true,hasTouch:true})});
 context.on('request',r=>{if(privatePhase&&!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))evidence.outbound.push(r.url().split('?')[0]);});
 await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/'))return r.continue();if(!privatePhase&&/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(url).hostname))return r.continue();return r.abort();});
 await context.addInitScript(()=>{
  window.__runs=[];const post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(data,...args){
   if(typeof data?.prompt==='string'&&data.image instanceof Uint8Array){const run={prompt:data.prompt,width:data.width,height:data.height,bytes:data.image.length};window.__runs.push(run);const observer=e=>{if(['result','error'].includes(e.data?.type)){run.terminal=e.data;this.removeEventListener('message',observer);}};this.addEventListener('message',observer);}
   return Reflect.apply(post,this,[data,...args]);
  };
 });
 page=await context.newPage();await page.goto(origin+'/workspace');await page.locator('#private-dual-run').waitFor();
 await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL===new URL('/private-dual-offline-sw.js',location.origin).href,null,{timeout:30000});

 const blocked=await page.evaluate(async()=>{
  const paths=['manifest.json','model-cache.js','worker.mjs','vendor/transformers.min.js'];
  return Promise.all(paths.map(async path=>({path,status:(await fetch('/local-document/'+path,{cache:'no-store'})).status})));
 });
 assert(blocked.every(x=>x.status===503),'Workspace may not bootstrap missing child runtime assets: '+JSON.stringify(blocked));
 evidence.workspaceMissingManifestBlocked=true;evidence.workspaceMissingRuntimeBlocked=blocked;
 await page.locator('#private-dual-kind').selectOption('document-classification');
 const fixture=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=64;c.height=64;c.getContext('2d').fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1];});
 await page.locator('#private-document-file').setInputFiles({name:'missing.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')});
 await page.locator('#private-dual-run').click();
 await page.waitForFunction(()=>document.querySelector('#private-dual-status')?.dataset.state==='error',null,{timeout:30000});
 assert.match(await page.locator('#private-dual-status').innerText(),/Install the required private model/);
 assert.equal(await page.evaluate(()=>window.__runs.length),0);assert(await page.locator('#export').isDisabled());evidence.missingModelRejected=true;
 lab=await context.newPage();evidence.installerDiagnostics=[];
 lab.on('pageerror',e=>evidence.installerDiagnostics.push({kind:'pageerror',message:String(e.message).slice(0,300)}));
 lab.on('response',r=>{if(r.url().startsWith(origin+'/local-document/')&&r.status()>=400)evidence.installerDiagnostics.push({kind:'http',path:new URL(r.url()).pathname,status:r.status()});});
 await lab.goto(origin+'/local-document/');
 await lab.getByText('Ready to download.',{exact:true}).waitFor({timeout:30000});
 assert.deepEqual(evidence.installerDiagnostics.filter(x=>x.kind==='http'&&x.status===503),[],'Installer bootstrap must not receive 503');
 evidence.bootstrapDependenciesReady=true;
 evidence.installerController=await lab.evaluate(()=>navigator.serviceWorker.controller?.scriptURL);
 assert.equal(evidence.installerController,origin+'/local-document/sw.js','Installer must own its model-specific controller');
 assert(await lab.locator('#install').isDisabled());
 await lab.locator('#consent').check();await lab.locator('#install').click();
 await lab.waitForFunction(()=>document.querySelector('#status')?.textContent==='Download verified. Ready for local execution.'||document.querySelector('#cancel')?.disabled&&!document.querySelector('#install')?.disabled,null,{timeout:300000});
 evidence.installation=await lab.locator('#status').innerText();assert.equal(evidence.installation,'Download verified. Ready for local execution.');
 await lab.close();
 // Explicitly request parallel mode; document classification still must use one worker.
 await page.locator('#private-dual-parallel').check();
 privatePhase=true;await context.setOffline(true);
 for(const c of cases){
  const png=c.kind==='document'?await page.evaluate(id=>{
   const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
   const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,512,512);
   ctx.fillStyle='#111';ctx.font='bold 26px sans-serif';ctx.fillText(id==='invoice'?'INVOICE 1042':'BUSINESS LETTER',32,48);
   ctx.font='15px sans-serif';
   const lines=id==='invoice'?['Date: December 7, 2026','Bill to: Example Company','Description            Amount','Consulting services     250.00','Office supplies          35.00','Subtotal                285.00','Tax                      14.25','TOTAL                   299.25','Payment due in 30 days']:['December 7, 2026','Dear Morgan,','Thank you for your recent correspondence.','We confirm the meeting on Thursday.','Please bring the signed agreement.','The enclosed schedule lists the dates.','Contact our office with any questions.','Sincerely,','Alex Rivera'];
   lines.forEach((line,i)=>ctx.fillText(line,32,100+i*35));
   return canvas.toDataURL('image/png').split(',')[1];
  },c.id):null;
  const before=await page.evaluate(()=>window.__runs.length);
  await page.locator('#private-document-file').setInputFiles(c.kind==='document'?{name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}:{name:'fixture.jpg',mimeType:'image/jpeg',buffer:photos.get(c.id)});
  await page.locator('#private-dual-run').click();
  await page.waitForFunction(()=>['complete','error','cancelled'].includes(document.querySelector('#private-dual-status')?.dataset.state),null,{timeout:180000});
  assert.equal(await page.locator('#private-dual-status').getAttribute('data-state'),'complete');
  const runs=await page.evaluate(n=>window.__runs.slice(n),before);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,prompt);assert.equal(runs[0].bytes,runs[0].width*runs[0].height*3);assert(runs[0].width<=512&&runs[0].height<=512);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert((await page.locator('#results').innerText()).includes(raw));
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:15000}),page.locator('#export').click()]);
  const report=JSON.parse(await readFile(await download.path(),'utf8'));
  assert.equal(report.task,prompt);assert.equal(report.workflow.kind,'document-classification');assert.equal(report.workflow.routing.resources.maxConcurrent,1);
  assert.equal(report.workflow.execution.dispatchAttempts,1);assert.equal(report.validation,'not-executed');assert.equal(report.requiresHumanApproval,true);
  assert(report.modelResponses.some(r=>r.model===manifest.model&&r.answer===raw));
  assert(!JSON.stringify(report).includes('fixture.png')&&!JSON.stringify(report).includes('fixture.jpg'));
  assert.equal(await page.locator('#private-document-file').inputValue(),'');
  const rows=JSON.parse(raw);assert(Array.isArray(rows)&&rows.length===2);assert.deepEqual(rows.map(x=>x.label).sort(),['document','picture']);assert(rows.every(x=>Number.isFinite(x.score)&&x.score>=0&&x.score<=1));assert(Math.abs(rows.reduce((n,x)=>n+x.score,0)-1)<0.001);
  const ranked=rows.slice().sort((a,b)=>b.score-a.score);
  evidence.cases.push({id:c.id,raw:rows,expected:c.expected,correct:ranked[0].label===c.expected&&ranked[0].score>ranked[1].score,width:runs[0].width,height:runs[0].height});
 }
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#private-document-file').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.alloc(128)});
 await page.locator('#private-dual-run').click();
 await page.waitForFunction(()=>document.querySelector('#private-dual-status')?.textContent.startsWith('Local image decode failed:'),null,{timeout:10000});
 assert(await page.locator('#export').isDisabled());
 assert.equal(await page.evaluate(()=>window.__runs.length),before);evidence.invalidImageRejected=true;
 // A controlled pending decode exercises cancellation without replacing any native model output.
 await page.evaluate(()=>{const original=window.createImageBitmap;window.createImageBitmap=async(...args)=>{window.__qaDecodePending=true;await new Promise(resolve=>window.__qaReleaseDecode=resolve);window.createImageBitmap=original;return original(...args);};});
 await page.locator('#private-document-file').setInputFiles({name:'cancel.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')});
 await page.locator('#private-dual-run').click();await page.waitForFunction(()=>window.__qaDecodePending===true);await page.locator('#private-dual-cancel').click();await page.evaluate(()=>window.__qaReleaseDecode());
 await page.waitForFunction(()=>document.querySelector('#private-dual-status')?.dataset.state==='cancelled',null,{timeout:15000});
 assert.equal(await page.evaluate(()=>window.__runs.length),before);assert(await page.locator('#export').isDisabled());evidence.decodeCancellationRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.length===4&&evidence.cases.every(c=>c.correct),'Frozen document classification fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#private-dual-status').innerText({timeout:3000}).catch(()=>null);if(lab&&!lab.isClosed()){evidence.installerTerminal=await lab.locator('#status').innerText({timeout:3000}).catch(()=>null);evidence.installerController=await lab.evaluate(()=>navigator.serviceWorker.controller?.scriptURL).catch(()=>null);}throw e;}
finally{
 await mkdir('workspace-document-evidence',{recursive:true});await writeFile('workspace-document-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
