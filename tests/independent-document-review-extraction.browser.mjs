// Real vision model output on controlled, paired engineering image fixtures. No simulated inference.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root=resolve('acceptance-smolvlm-vision'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'HuggingFaceTB/SmolVLM-256M-Instruct');assert.equal(manifest.revision,'c2bf2d847b92fbb2abe5a5b6e8825c99efcfade2');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-independent-image-extraction',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,manifest,fixtureProvenance:'original paired Florence controlled invoice images',outbound:[],cases:[]};
// Deliberately simple visual smoke tests; not a comprehensive image benchmark.
const prompt='Read the ITEM, TAX and TOTAL amounts printed in the image. Answer exactly ITEM number TAX number TOTAL number.';
const cases=[{id:'document-valid',item:20,tax:5,total:25},{id:'document-invalid',item:20,tax:5,total:35}];
const primary=JSON.parse(await readFile('florence-ocr-evidence/'+engine+'.json','utf8'));assert.equal(primary.sha,process.env.GATEWAY_TEST_SHA);assert.equal(primary.model,'onnx-community/Florence-2-base-ft');assert.equal(primary.documentGatePassed,true);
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
  const png=await page.evaluate(({item,tax,total})=>{
   const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
   const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,512,512);
   ctx.fillStyle='black';ctx.font='bold 56px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
   ctx.fillText('ITEM '+item,256,110,480);ctx.fillText('TAX '+tax,256,256,480);ctx.fillText('TOTAL '+total,256,402,480);
   return canvas.toDataURL('image/png').split(',')[1];
  },{item:c.item,tax:c.tax,total:c.total});
  const imageSha256=createHash('sha256').update(Buffer.from(png,'base64')).digest('hex');
  const original=primary.documents.find(x=>x.id===c.id);assert.equal(imageSha256,original.imageSha256);
  const started=performance.now();
  const before=await page.evaluate(()=>window.__runs.length);
  await page.locator('#image-file').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await page.locator('#prompt').fill(prompt);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),before);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,prompt);assert.equal(runs[0].bytes,512*512*3);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const match=/^ITEM\s*:?\s*(\d{1,6})\s*TAX\s*:?\s*(\d{1,6})\s*TOTAL\s*:?\s*(\d{1,6})$/i.exec(raw.trim());
  const extracted=match?{item:Number(match[1]),tax:Number(match[2]),total:Number(match[3])}:null;
  const fields=['item','tax','total'];const matches=fields.filter(k=>extracted?.[k]===c[k]&&original.extracted[k]===c[k]).length;
  evidence.cases.push({id:c.id,answer:raw,primaryAnswer:original.answer,imageSha256,expected:{item:c.item,tax:c.tax,total:c.total},extracted,matches,correct:matches===3,elapsedMs:performance.now()-started,width:runs[0].width,height:runs[0].height});
 }
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#image-file').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.alloc(128)});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Local image decode failed:'),null,{timeout:10000});
 assert.equal(await page.evaluate(()=>window.__runs.length),before);evidence.invalidImageRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.length===2&&evidence.cases.every(c=>c.correct),'Frozen paired vision fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('independent-image-extraction-evidence',{recursive:true});await writeFile('independent-image-extraction-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
