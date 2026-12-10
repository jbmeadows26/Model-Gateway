// Extended Florence OCR accuracy; actual native output, no synthetic inference.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {render,exactOCR,normalize} from './florence-ocr-fixtures.mjs';
import {cases,crop,regionVerdict,numericExact} from './florence-regional-fixtures.mjs';
import {distance} from './metrics.mjs';
const root=resolve('acceptance-florence-ocr'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'onnx-community/Florence-2-base-ft');assert.equal(manifest.revision,'e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f');assert.equal(manifest.productionApproved,false);
const evidence={scope:'extended-florence-regional-ocr',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
const prompt='<OCR>';
evidence.runtime=manifest.runtime;evidence.backend='wasm (pinned builder configuration)';evidence.artifactHashes=manifest.files;evidence.peakMemoryBytes=null;evidence.fixtureProvenance='original failed fixture layouts and three new same-template controls; not independent real-world holdouts';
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
 evidence.browserVersion=browser.version();
 const context=await browser.newContext({viewport:{width:390,height:844},...(engine==='firefox'?{}:{isMobile:true,hasTouch:true})});
 context.on('request',r=>{if(privatePhase&&!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))evidence.outbound.push(r.url().split('?')[0]);});
 await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/'))return r.continue();if(!privatePhase&&/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(url).hostname))return r.continue();return r.abort();});
 await context.addInitScript(()=>{
  window.__runs=[];const post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(data,...args){
   if(typeof data?.prompt==='string'&&data.image instanceof Uint8Array){const run={prompt:data.prompt,width:data.width,height:data.height,bytes:data.image.length,started:performance.now()};window.__runs.push(run);const observer=e=>{if(['result','error'].includes(e.data?.type)){run.terminal=e.data;run.latencyMs=performance.now()-run.started;this.removeEventListener('message',observer);}};this.addEventListener('message',observer);}
   return Reflect.apply(post,this,[data,...args]);
  };
 });
 page=await context.newPage();await page.goto(origin+'/local-lab/');
 await page.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});
 assert(await page.locator('#install').isDisabled());
 await page.locator('#consent').check();await page.locator('#install').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Download verified. Ready for local execution.'||document.querySelector('#cancel')?.disabled&&!document.querySelector('#install')?.disabled,null,{timeout:300000});
 evidence.installation=await page.locator('#status').innerText();assert.equal(evidence.installation,'Download verified. Ready for local execution.');
 privatePhase=true;await context.setOffline(true);evidence.offline=true;
 const evidenceDir='extended-florence-regional-evidence';await mkdir(evidenceDir,{recursive:true});
 for(const c of cases){
  const source=Buffer.from(await page.evaluate(render,{lines:c.lines,kind:c.kind,size:c.size,angle:c.angle}),'base64');
  const sourceSha256=createHash('sha256').update(source).digest('hex');
  await writeFile(evidenceDir+'/'+engine+'-'+c.id+'-source.png',source);
  const row={id:c.id,phase:c.phase,expected:c.expected,sourceSha256,sourceWidth:512,sourceHeight:512,regions:[],correct:false};
  evidence.cases.push(row);
  for(let i=0;i<c.regions.length;i++){
   const region=c.regions[i],expected=c.lines[i];
   const bytes=Buffer.from(await page.evaluate(crop,{base64:source.toString('base64'),region}),'base64');
   const imageSha256=createHash('sha256').update(bytes).digest('hex');
   await writeFile(evidenceDir+'/'+engine+'-'+c.id+'-region-'+i+'.png',bytes);
   evidence.activeFixture={id:c.id,index:i,sourceSha256,imageSha256,region};console.log(JSON.stringify({phase:'native-region-start',...evidence.activeFixture}));
   const before=await page.evaluate(()=>window.__runs.length);
   await page.locator('#image-file').setInputFiles({name:'region.png',mimeType:'image/png',buffer:bytes});
   await page.locator('#prompt').fill(prompt);await page.locator('#run').click();
   await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
   const runs=await page.evaluate(n=>window.__runs.slice(n),before);
   assert.equal(runs.length,1);assert.equal(runs[0].prompt,prompt);assert.equal(runs[0].width,region.width);assert.equal(runs[0].height,region.height);assert.equal(runs[0].bytes,region.width*region.height*3);
   const result={index:i,region,expected,imageSha256,sourceSha256,latencyMs:runs[0].latencyMs,correct:false,numericExact:false,textExact:false};row.regions.push(result);
   if(runs[0].terminal?.type==='result'){
    const raw=runs[0].terminal.answer;assert.equal(typeof raw,'string');assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());result.answer=raw;
    Object.assign(result,regionVerdict(expected,raw));result.correct=result.textExact&&result.numericExact;
    const a=Array.from(normalize(expected)),b=Array.from(normalize(raw));result.characterErrorRate=distance(a,b)/a.length;
   }else{result.nativeError=runs[0].terminal??null;result.failureClassification='requires-diagnosis';}
   delete evidence.activeFixture;console.log(JSON.stringify({phase:'native-region-result',id:c.id,...result}));
  }
  if(row.regions.every(x=>typeof x.answer==='string')){
   row.assembled=row.regions.map(x=>normalize(x.answer)).join(' ');row.numericExact=numericExact(c.expected,row.assembled);
   row.correct=row.regions.length===c.regions.length&&row.regions.every(x=>x.correct)&&exactOCR(c.expected,row.assembled)&&row.numericExact;
  }else row.numericExact=false;
  console.log(JSON.stringify({phase:'regional-document-result',...row}));
 }
 const before=await page.evaluate(()=>window.__runs.length);
 await page.locator('#image-file').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.alloc(128)});
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Local image decode failed:'),null,{timeout:10000});
 assert.equal(await page.evaluate(()=>window.__runs.length),before);evidence.invalidImageRejected=true;
 assert.deepEqual(evidence.outbound,[]);
 const regions=evidence.cases.flatMap(c=>c.regions);evidence.summary={correct:evidence.cases.filter(c=>c.correct).length,total:cases.length,regionCorrect:regions.filter(c=>c.correct).length,regionTotal:12,numericCorrect:evidence.cases.filter(c=>c.numericExact).length};
 assert(evidence.cases.length===cases.length&&regions.length===12&&evidence.cases.every(c=>c.correct),'Frozen extended OCR gate failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.failureClassification=evidence.cases.length===cases.length&&evidence.cases.some(c=>!c.correct)&&evidence.cases.every(c=>c.regions.every(r=>!r.failureClassification))?'model-accuracy':'requires-diagnosis';evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('extended-florence-regional-evidence',{recursive:true});await writeFile('extended-florence-regional-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
