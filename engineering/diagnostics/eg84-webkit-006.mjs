// Authorization #007: corrected #006 runtime-only observation of pinned acceptance candidate.
// No behavior, deadlines, fixture, result assertions or acceptance criteria changed.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const patch=(path,changes)=>{
 let text=readFileSync(path,'utf8');
 for(const [old,next] of changes){assert.equal(text.split(old).length,2,'Unique diagnostic anchor missing: '+path+' '+old.slice(0,100));text=text.replace(old,()=>next);}
 writeFileSync(path,text);
};
const outer='engineering/advanced-pdf/ocr.browser.mjs';
patch(outer,[
 ["import assert from 'node:assert/strict';","import assert from 'node:assert/strict';\nimport {appendFileSync} from 'node:fs';"],
 ['const server=createServer(', 'const trace=label=>{const line="EG84_PHASE "+new Date().toISOString()+" "+label;console.log(line);appendFileSync("advanced-pdf-ocr-evidence/phase-trace.log",line+"\\n");};\nconst server=createServer('],
 ['browser=await pw[engine].launch();const context=await browser.newContext();','trace("launch:start");browser=await pw[engine].launch();trace("launch:end");trace("context:start");const context=await browser.newContext();trace("context:end");'],
 ['page=await context.newPage();','trace("new-page:start");page=await context.newPage();trace("new-page:end");page.on("console",message=>{const value=message.text();if(/^EG84_PHASE [a-z0-9:_-]+$/.test(value))trace("browser:"+value.slice(11));});'],
 ["await page.goto(origin+'/local-lab/');","trace('navigation:start');await page.goto(origin+'/local-lab/');trace('navigation:end');"],
 ["await page.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});","trace('ready:start');await page.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});trace('ready:end');"],
 ["await page.locator('#consent').check();await page.locator('#install').click();","trace('install:start');await page.locator('#consent').check();await page.locator('#install').click();"],
 ["await page.getByText('Download verified. Ready for local execution.',{exact:true}).waitFor({timeout:300000});","await page.getByText('Download verified. Ready for local execution.',{exact:true}).waitFor({timeout:300000});trace('install:end');trace('fixture:start');"],
 ["await page.evaluate(async()=>{\n  const nativeParser=await import('./pdf-assets/pdf.mjs');","trace('fixture:end');trace('browser-setup:start');await page.evaluate(async()=>{\n  const phase=s=>console.log('EG84_PHASE '+s);phase('parser-import:start');const nativeParser=await import('./pdf-assets/pdf.mjs');phase('parser-import:end');"],
 ['port=new Worker(url,{type:\'module\'});','phase("pdf-worker-create:start");port=new Worker(url,{type:\'module\'});phase("pdf-worker-create:end");'],
 ['wrapped=new nativeParser.PDFWorker({port});','phase("pdf-worker-wrap:start");wrapped=new nativeParser.PDFWorker({port});phase("pdf-worker-wrap:end");'],
 ['task=nativeParser.getDocument({...options,worker:wrapped});','phase("pdf-get-document:start");task=nativeParser.getDocument({...options,worker:wrapped});phase("pdf-get-document:end");'],
 ['try{await originalDestroy();}finally{if(!disposed){disposed=true;release();}}','try{phase("pdf-original-destroy:start");await originalDestroy();phase("pdf-original-destroy:end");}finally{if(!disposed){disposed=true;phase("pdf-release:start");release();phase("pdf-release:end");}}'],
 ["const {runPdfOcr,OCR_MODEL,OCR_REVISION}=await import('./pdf-assets/ocr-pipeline.mjs');","phase('ocr-import:start');const {runPdfOcr,OCR_MODEL,OCR_REVISION}=await import('./pdf-assets/ocr-pipeline.mjs');phase('ocr-import:end');"],
 ["const {withDeviceResourceLease}=await import('./pdf-assets/device-resource-lease.mjs');","phase('lease-import:start');const {withDeviceResourceLease}=await import('./pdf-assets/device-resource-lease.mjs');phase('lease-import:end');"],
 ["const {pdfResourceEnvelope}=await import('./pdf-assets/device-pdf-resource.mjs');","phase('envelope-import:start');const {pdfResourceEnvelope}=await import('./pdf-assets/device-pdf-resource.mjs');phase('envelope-import:end');"],
 ["let worker=new Worker(new URL('./worker.mjs',location.href),{type:'module'});","phase('ocr-worker-create:start');let worker=new Worker(new URL('./worker.mjs',location.href),{type:'module'});phase('ocr-worker-create:end');"],
 ["await new Promise((resolve,reject)=>{\n    const finish=error=>","phase('ocr-preload:start');await new Promise((resolve,reject)=>{\n    const finish=error=>"],
 ["if(data?.type==='runtime-preloaded')finish();","if(data?.type==='eg84-phase'){if(/^[a-z0-9:_-]+$/.test(data.label))phase('worker:'+data.label);return;}\n     if(data?.type==='runtime-preloaded'){phase('ocr-preload:end');finish();}"],
 ["const bitmap=await createImageBitmap(blob);let rgb,w,h;","phase('bitmap:start');const bitmap=await createImageBitmap(blob);phase('bitmap:end');phase('canvas:start');let rgb,w,h;"],
 ["const pixelSha256=Array.from","phase('canvas:end');phase('pixel-hash:start');const pixelSha256=Array.from"],
 ["const raw=await new Promise((resolve,reject)=>","phase('pixel-hash:end');phase('recognition:start');const raw=await new Promise((resolve,reject)=>"],
 ["worker.onmessage=({data})=>{if(data.type==='result')","worker.onmessage=({data})=>{if(data.type==='eg84-phase'){if(/^[a-z0-9:_-]+$/.test(data.label))phase('worker:'+data.label);return;}if(['result','settled','error','disposal-failed','progress'].includes(data.type))phase('ocr-message:'+data.type);if(data.type==='result')"],
 ["seen++;return {raw,model:OCR_MODEL","phase('recognition:end');seen++;return {raw,model:OCR_MODEL"],
 ["const result=await runPdfOcr(","phase('pipeline:start');const result=await runPdfOcr("],
 ["dispose:()=>{worker.terminate();worker=null;return true;}});","dispose:()=>{phase('ocr-worker-terminate:start');worker.terminate();worker=null;phase('ocr-worker-terminate:end');return true;}});phase('pipeline:end');"],
 ["evidence.parserCache=await page.evaluate(","trace('browser-setup:end');trace('parser-cache:start');evidence.parserCache=await page.evaluate("],
 ["evidence.ocrRuntimePreloaded=true;","trace('parser-cache:end');evidence.ocrRuntimePreloaded=true;trace('offline:start');"],
 ["privatePhase=true;await context.setOffline(true);","privatePhase=true;await context.setOffline(true);trace('offline:end');trace('verified-worker-bytes:start');"],
 ["evidence.offlineWorker=await page.evaluate(()=>window.loadVerifiedPdfWorker());","evidence.offlineWorker=await page.evaluate(()=>window.loadVerifiedPdfWorker());trace('verified-worker-bytes:end');"],
 ["const t=performance.now(),out=await page.evaluate(","trace('evaluation:start');const t=performance.now(),out=await page.evaluate("],
 ["await page.evaluate(()=>{delete window.pdfWorkerBytes;});","trace('evaluation:end');await page.evaluate(()=>{delete window.pdfWorkerBytes;});trace('worker-bytes-cleared');"],
 ["}finally{await browser?.close();await new Promise(r=>server.close(r));await mkdir(","}finally{trace('browser-close:start');await browser?.close();trace('browser-close:end');trace('server-close:start');await new Promise(r=>server.close(r));trace('server-close:end');trace('receipt-write:start');await mkdir("],
 ["console.log(JSON.stringify(evidence));}","console.log(JSON.stringify(evidence));trace('receipt-write:end');}"]
]);
const root='acceptance-florence-ocr/pdf-assets/';
patch(root+'ingest.mjs',[
 ['export const LIMITS=','const phase=s=>console.log("EG84_PHASE ingest:"+s);\nexport const LIMITS='],
 ['const doc=await task.promise;guard();','phase("task-promise:start");const doc=await task.promise;phase("task-promise:end");guard();'],
 ["stage='page-load';guard();const page=await doc.getPage(number);guard();","stage='page-load';guard();phase('page-load:start');const page=await doc.getPage(number);phase('page-load:end');guard();"],
 ['guard();const {done,value}=await reader.read();guard();','guard();phase("reader-read:start");const {done,value}=await reader.read();phase("reader-read:end");guard();'],
 ['await reader.cancel().catch(()=>{});reader.releaseLock();','phase("reader-cancel:start");await reader.cancel().catch(()=>{});phase("reader-cancel:end");reader.releaseLock();'],
 ["stage='operator-list';const list=await page.getOperatorList();guard();","stage='operator-list';phase('operator-list:start');const list=await page.getOperatorList();phase('operator-list:end');guard();"],
 ['await renderTask.promise;renderTask=null;guard();','phase("render:start");await renderTask.promise;phase("render:end");renderTask=null;guard();'],
 ["stage='raster-encoding';const blob=await new Promise(","stage='raster-encoding';phase('encoding:start');const blob=await new Promise("],
 ['const bytes=await blob.arrayBuffer();guard();','phase("encoding:end");phase("raster-bytes:start");const bytes=await blob.arrayBuffer();phase("raster-bytes:end");guard();'],
 ["stage='raster-consumer';await onRaster({blob,...raster});guard();","stage='raster-consumer';phase('raster-consumer:start');await onRaster({blob,...raster});phase('raster-consumer:end');guard();"],
 ['await(teardown??Promise.resolve().then(()=>task.destroy()));','phase("teardown:start");await(teardown??Promise.resolve().then(()=>task.destroy()));phase("teardown:end");']
]);
patch(root+'ocr-pipeline.mjs',[
 ['const digest=async blob=>','const phase=s=>console.log("EG84_PHASE pipeline:"+s);\nconst digest=async blob=>'],
 ['const {sha256}=await admitPdf(file,active);const results=[];','phase("admission:start");const {sha256}=await admitPdf(file,active);phase("admission:end");const results=[];'],
 ['const parsed=await extractPdf(file,','phase("extract:start");const parsed=await extractPdf(file,'],
 ['const out=await recognize({blob:image.blob,receipt,signal:active});','phase("recognize:start");const out=await recognize({blob:image.blob,receipt,signal:active});phase("recognize:end");']
]);
patch(root+'device-resource-lease.mjs',[
 ['export const DEVICE_RESOURCE_LOCK=','const phase=s=>console.log("EG84_PHASE lease:"+s);\nexport const DEVICE_RESOURCE_LOCK='],
 ['const acquired=async lock=>{','const acquired=async lock=>{phase("acquired");'],
 ['result=await work(signal);','phase("work:start");result=await work(signal);phase("work:end");'],
 ['if(await dispose()!==true)','phase("dispose:start");if(await dispose()!==true)'],
 ['if(failed)reject(error);else if(signal?.aborted)','phase("dispose:end");if(failed)reject(error);else if(signal?.aborted)'],
 ['try{Promise.resolve(locks.request(','try{phase("request:start");Promise.resolve(locks.request(']
]);
patch('acceptance-florence-ocr/worker.mjs',[
 ['const runtimeReady=import(runtimeModule).then(()=>true,()=>false);','const phase=label=>self.postMessage({type:"eg84-phase",label});phase("runtime-import:start");const runtimeReady=import(runtimeModule).then(()=>{phase("runtime-import:end");return true;},()=>{phase("runtime-import:error");return false;});'],
 ['await prepareRuntime();','phase("prepare-runtime:start");await prepareRuntime();phase("prepare-runtime:end");'],
 ['processor=await AutoProcessor.from_pretrained(','phase("processor-load:start");processor=await AutoProcessor.from_pretrained('],
 ['modelInstance=await Florence2ForConditionalGeneration.from_pretrained(','phase("processor-load:end");phase("model-load:start");modelInstance=await Florence2ForConditionalGeneration.from_pretrained('],
 ['const image=new RawImage(','phase("model-load:end");const image=new RawImage('],
 ['const inputs=await processor(image,prompts);','phase("preprocess:start");const inputs=await processor(image,prompts);phase("preprocess:end");'],
 ['const generated=await modelInstance.generate(','phase("generate:start");const generated=await modelInstance.generate('],
 ['const raw=processor.batch_decode(','phase("generate:end");const raw=processor.batch_decode('],
 ['await modelInstance?.dispose?.();self.postMessage({type:"settled"});','phase("model-dispose:start");await modelInstance?.dispose?.();phase("model-dispose:end");self.postMessage({type:"settled"});']
]);
// Exercise the actual injected trace in a separate process, not just its syntax.
const instrumented=readFileSync(outer,'utf8');
const binding=instrumented.split('\n').find(line=>line==="import {appendFileSync} from 'node:fs';");
const logger=instrumented.split('\n').find(line=>line.startsWith('const trace=label=>'));
assert(binding&&logger,'Missing injected runtime trace binding');
const temp=mkdtempSync(join(tmpdir(),'eg84-trace-'));
try{
 const target=join(temp,'phase-trace.log'),program=binding+'\n'+logger.replace('"advanced-pdf-ocr-evidence/phase-trace.log"',JSON.stringify(target))+'\ntrace("preflight:start");trace("preflight:end");';
 const result=spawnSync(process.execPath,['--input-type=module','-e',program],{encoding:'utf8',timeout:5000});
 assert.equal(result.status,0,result.stderr||String(result.error||'Trace preflight failed'));
 const lines=readFileSync(target,'utf8').trim().split('\n');
 assert.equal(lines.length,2);assert(lines[0].endsWith(' preflight:start'));assert(lines[1].endsWith(' preflight:end'));
 console.log('EG84_TRACE_PREFLIGHT PASS — actual injected runtime import and file writes');
}finally{rmSync(temp,{recursive:true,force:true});}
console.log('EG84_DIAGNOSTIC instrumented exact pinned staged assets; no acceptance promotion');
