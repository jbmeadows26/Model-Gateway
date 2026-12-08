// Real native object detection on pinned photo and blank-image fixtures. No simulated inference.
import {chromium,webkit,firefox} from 'playwright';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('acceptance-rtdetr-detection'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'onnx-community/rtdetr_v2_r18vd-ONNX');assert.equal(manifest.revision,'1e28de7a962b74d55513849470a9d6c4e5f7d966');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-rtdetr-private-detection',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
// Deliberately simple visual smoke tests; not a comprehensive image benchmark.
const prompt='Detect local objects';
const cases=[
 {id:'street-bus',kind:'photo',file:'bus.jpg',sha:'b43e311165c785f000eb7493ff8fb662d06a3f83',size:487438,required:{bus:1,person:1}},
 {id:'two-people',kind:'photo',file:'zidane.jpg',sha:'92d72ea124760ce5dbf9425e3aa8f371e7481328',size:168949,required:{person:2},forbidden:['bus']},
 {id:'blank',kind:'blank',required:{},empty:true}
];
const fixtureBase='https://raw.githubusercontent.com/ultralytics/yolov5/915bbf294bb74c859f0b41f1c23bc395014ea679/data/images/';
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
  const png=c.kind==='blank'?await page.evaluate(()=>{
   const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,512,512);return canvas.toDataURL('image/png').split(',')[1];
  }):null;
  const before=await page.evaluate(()=>window.__runs.length);
  await page.locator('#image-file').setInputFiles(c.kind==='blank'?{name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}:{name:'fixture.jpg',mimeType:'image/jpeg',buffer:photos.get(c.id)});
  await page.locator('#prompt').fill(prompt);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),before);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,prompt);assert.equal(runs[0].bytes,runs[0].width*runs[0].height*3);assert(runs[0].width<=512&&runs[0].height<=512);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const rows=JSON.parse(raw);assert(Array.isArray(rows)&&rows.length<=300);
  const {width,height}=runs[0];
  for(const row of rows){const box=row.box;assert(typeof row.label==='string'&&Number.isFinite(row.score)&&row.score>=0.5&&row.score<=1);assert(box&&['xmin','ymin','xmax','ymax'].every(k=>Number.isFinite(box[k])));assert(box.xmin<box.xmax&&box.ymin<box.ymax);assert(box.xmin>=-width*0.1&&box.ymin>=-height*0.1&&box.xmax<=width*1.1&&box.ymax<=height*1.1);assert(box.xmax>0&&box.ymax>0&&box.xmin<width&&box.ymin<height);}
  const counts={};for(const row of rows)counts[row.label]=(counts[row.label]??0)+1;
  const correct=Object.entries(c.required).every(([label,n])=>(counts[label]??0)>=n)&&!(c.forbidden??[]).some(label=>counts[label])&&(!c.empty||rows.length===0);
  evidence.cases.push({id:c.id,raw:rows,expected:c.required,empty:c.empty??false,counts,correct,width,height});
 }
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#image-file').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.alloc(128)});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Local image decode failed:'),null,{timeout:10000});
 assert.equal(await page.evaluate(()=>window.__runs.length),before);evidence.invalidImageRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.length===3&&evidence.cases.every(c=>c.correct),'Frozen object detection fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('rtdetr-detection-evidence',{recursive:true});await writeFile('rtdetr-detection-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
