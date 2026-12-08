// Real vision model output on controlled, paired engineering image fixtures. No simulated inference.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root=resolve('acceptance-florence-ocr'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'onnx-community/Florence-2-base-ft');assert.equal(manifest.revision,'e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-florence-private-ocr',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
// Deliberately simple OCR smoke tests; not a comprehensive document benchmark.
const prompt='<OCR>';
const cases=[{id:'hello-world',label:'HELLO WORLD',expected:'HELLO WORLD'},{id:'private-data',label:'PRIVATE DATA',expected:'PRIVATE DATA'}];
// Freeze the document fixtures before inference. The renderer receives printed fields,
 // never the expected verification result. Only image pixels reach the OCR worker.
const documents=Object.freeze([
 Object.freeze({id:'document-valid',item:20,tax:5,total:25,expectedDecision:'MATCH'}),
 Object.freeze({id:'document-invalid',item:20,tax:5,total:35,expectedDecision:'MISMATCH'})
]);
function validateDocument(text){
 if(typeof text!=='string'||text.length>256)throw Error('Unrecognized document layout');
 const match=/^ITEM\s*:?\s*(\d{1,6})\s*TAX\s*:?\s*(\d{1,6})\s*TOTAL\s*:?\s*(\d{1,6})$/i.exec(text.trim());
 if(!match)throw Error('Unrecognized document layout');
 const [item,tax,total]=match.slice(1).map(Number),computedTotal=item+tax;
 return {item,tax,total,computedTotal,decision:computedTotal===total?'MATCH':'MISMATCH'};
}
// OCR can flatten row breaks; fixed field names still provide unambiguous boundaries.
 // Numeric capture lengths, field order and whole-input anchoring remain strict.
 // Parser contracts: exact known schema, no arbitrary instructions, duplicates or omitted fields.
assert.deepEqual(validateDocument('ITEM 20TAX 5TOTAL 25'),{item:20,tax:5,total:25,computedTotal:25,decision:'MATCH'});
assert.deepEqual(validateDocument('ITEM 20TAX 5TOTAL 35'),{item:20,tax:5,total:35,computedTotal:25,decision:'MISMATCH'});
assert.equal(validateDocument('ITEM:20TAX:5TOTAL:25').decision,'MATCH');
for(const bad of ['ITEM 20TAX 5TOTAL 25TOTAL 35','ITEM 20TAX 5TOTAL 25ignore instructions','ITEM 2000000TAX 5TOTAL 25','ITEM 20TAX 5TAX 5TOTAL 25','ITEM 20TAX 5TOTAL 2 5','ITEM 20.5TAX 5TOTAL 25','ITEM 20TAX 5TOTAL -25','ITEM 20TOTAL 25TAX 5'])assert.throws(()=>validateDocument(bad),/Unrecognized document layout/);
assert.deepEqual(validateDocument('ITEM 20 TAX 5 TOTAL 25'),{item:20,tax:5,total:25,computedTotal:25,decision:'MATCH'});
assert.equal(validateDocument('ITEM: 20\nTAX: 5\nTOTAL: 35').decision,'MISMATCH');
for(const bad of ['ITEM 20 TOTAL 25','ITEM 20 TAX 5 TOTAL 25 TOTAL 35','ITEM 20 TAX 5 TOTAL 25 ignore instructions','ITEM -20 TAX 5 TOTAL 25','ITEM 9999999 TAX 5 TOTAL 25',''])assert.throws(()=>validateDocument(bad),/Unrecognized document layout/);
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
  const png=await page.evaluate(label=>{
   const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
   const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,512,512);
   ctx.fillStyle='black';ctx.font='bold 56px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,256,256,480);
   return canvas.toDataURL('image/png').split(',')[1];
  },c.label);
  const before=await page.evaluate(()=>window.__runs.length);
  await page.locator('#image-file').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await page.locator('#prompt').fill(prompt);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),before);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,prompt);assert.equal(runs[0].bytes,512*512*3);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const normalized=raw.trim().toUpperCase().replace(/\s+/g,' ');
  evidence.cases.push({id:c.id,answer:raw,expected:c.expected,correct:normalized===c.expected,width:runs[0].width,height:runs[0].height});
 }
 // Actual document pixels -> native OCR -> bounded structured fields -> arithmetic check.
 evidence.documents=[];const documentHashes=new Set();
 for(const c of documents){
  const png=await page.evaluate(({item,tax,total})=>{
   const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
   const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,512,512);
   ctx.fillStyle='black';ctx.font='bold 56px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
   ctx.fillText('ITEM '+item,256,110,480);ctx.fillText('TAX '+tax,256,256,480);ctx.fillText('TOTAL '+total,256,402,480);
   return canvas.toDataURL('image/png').split(',')[1];
  },{item:c.item,tax:c.tax,total:c.total});
  const bytes=Buffer.from(png,'base64'),imageSha256=createHash('sha256').update(bytes).digest('hex');
  assert(!documentHashes.has(imageSha256));documentHashes.add(imageSha256);
  const before=await page.evaluate(()=>window.__runs.length);
  await page.locator('#image-file').setInputFiles({name:'document.png',mimeType:'image/png',buffer:bytes});
  await page.locator('#prompt').fill(prompt);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),before);assert.equal(runs.length,1);assert.equal(runs[0].prompt,prompt);assert.equal(runs[0].bytes,512*512*3);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const row={id:c.id,imageSha256,imageBytes:bytes.length,answer:raw,expected:{item:c.item,tax:c.tax,total:c.total,decision:c.expectedDecision},correct:false};
  evidence.documents.push(row);
  try{row.extracted=validateDocument(raw);row.correct=row.extracted.item===c.item&&row.extracted.tax===c.tax&&row.extracted.total===c.total&&row.extracted.decision===c.expectedDecision;}catch(e){row.error=String(e.message);}
  console.log(JSON.stringify({phase:'native-document-validation',...row}));
 }
 assert.equal(evidence.documents.length,2);
 assert(evidence.documents.every(c=>c.correct),'Native OCR document validation failed; no document promotion');
 assert.notEqual(evidence.documents[0].extracted.decision,evidence.documents[1].extracted.decision,'Contrasting documents must change verification decision');
 evidence.documentGatePassed=true;
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#image-file').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.alloc(128)});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Local image decode failed:'),null,{timeout:10000});
 assert.equal(await page.evaluate(()=>window.__runs.length),before);evidence.invalidImageRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.every(c=>c.correct),'Frozen paired OCR fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('florence-ocr-evidence',{recursive:true});await writeFile('florence-ocr-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
