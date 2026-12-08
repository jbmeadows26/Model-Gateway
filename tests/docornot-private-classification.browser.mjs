// Real vision model output on controlled, paired engineering image fixtures. No simulated inference.
import {chromium,webkit,firefox} from 'playwright';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('acceptance-docornot-classification'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'Mozilla/docornot');assert.equal(manifest.revision,'95e2baacb5ded72b62bc8e193980cad67ae2f2d3');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-docornot-private-classification',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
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
   if(typeof data?.prompt==='string'&&data.image instanceof Uint8Array){const run={prompt:data.prompt,width:data.width,height:data.height,bytes:data.image.length};window.__runs.push(run);const observer=e=>{if(['result','error'].includes(e.data?.type)){run.terminal=e.data;this.removeEventListener('message',observer);}};this.addEventListener('message',observer);}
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
  await page.locator('#image-file').setInputFiles(c.kind==='document'?{name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}:{name:'fixture.jpg',mimeType:'image/jpeg',buffer:photos.get(c.id)});
  await page.locator('#prompt').fill(prompt);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),before);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,prompt);assert.equal(runs[0].bytes,runs[0].width*runs[0].height*3);assert(runs[0].width<=512&&runs[0].height<=512);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const rows=JSON.parse(raw);assert(Array.isArray(rows)&&rows.length===2);assert.deepEqual(rows.map(x=>x.label).sort(),['document','picture']);assert(rows.every(x=>Number.isFinite(x.score)&&x.score>=0&&x.score<=1));assert(Math.abs(rows.reduce((n,x)=>n+x.score,0)-1)<0.001);
  const ranked=rows.slice().sort((a,b)=>b.score-a.score);
  evidence.cases.push({id:c.id,raw:rows,expected:c.expected,correct:ranked[0].label===c.expected&&ranked[0].score>ranked[1].score,width:runs[0].width,height:runs[0].height});
 }
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#image-file').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.alloc(128)});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Local image decode failed:'),null,{timeout:10000});
 assert.equal(await page.evaluate(()=>window.__runs.length),before);evidence.invalidImageRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.length===4&&evidence.cases.every(c=>c.correct),'Frozen document classification fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('docornot-classification-evidence',{recursive:true});await writeFile('docornot-classification-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
