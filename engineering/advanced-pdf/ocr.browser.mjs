import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {createHash} from 'node:crypto';
import * as pw from 'playwright';
import {scanPdf} from './scan-fixtures.mjs';
const root=resolve('acceptance-florence-ocr'),engine=process.env.LOCAL_QA_ENGINE;
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
const evidence={sha:process.env.GATEWAY_TEST_SHA,engine,model:manifest.model,revision:manifest.revision,runtime:manifest.runtime,scope:'actual-pdf-raster-to-native-ocr-narrow-fixtures',outbound:[],cases:[],diagnostics:[],localRequestFailures:[],passed:false};
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost');if(req.method!=='GET'||!u.pathname.startsWith('/local-lab/'))return res.writeHead(403).end();
 // A cached worker URL must not silently obtain code from the HTTP server offline.
 if(privatePhase&&u.pathname==='/local-lab/pdf-assets/pdf.worker.mjs'){evidence.localRequestFailures.push({asset:'pdf.worker.mjs',failure:'unexpected-server-request-offline'});return res.writeHead(503).end();}
 let p=resolve(root,'.'+decodeURIComponent(u.pathname.slice('/local-lab'.length)));if(p!==root&&!p.startsWith(root+sep))return res.writeHead(403).end();
 if((await stat(p)).isDirectory())p=resolve(p,'index.html');
 res.setHeader('Content-Type',{'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.css':'text/css','.wasm':'application/wasm'}[extname(p)]||'application/octet-stream');
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co; worker-src 'self' blob:; style-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'");
 res.end(await readFile(p));
}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser,page,privatePhase=false;
try{
 browser=await pw[engine].launch();const context=await browser.newContext();
 context.on('request',req=>{if(privatePhase&&!req.url().startsWith(origin+'/')&&!req.url().startsWith('blob:'))evidence.outbound.push(req.url().split('?')[0]);});
 await context.route('**/*',r=>{const u=r.request().url();if(u.startsWith(origin+'/'))return r.continue();if(!privatePhase&&/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(u).hostname))return r.continue();return r.abort();});
 page=await context.newPage();
 await page.exposeFunction('recordPdfDiagnostic',d=>{if(evidence.diagnostics.length<30)evidence.diagnostics.push(d);});
 page.on('requestfailed',req=>{const u=new URL(req.url());if(u.origin===origin&&u.pathname.startsWith('/local-lab/pdf-assets/')&&evidence.localRequestFailures.length<30)evidence.localRequestFailures.push({asset:u.pathname.split('/').at(-1),failure:req.failure()?.errorText?.slice(0,160)});});
 await page.goto(origin+'/local-lab/');
 await page.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});
 await page.locator('#consent').check();await page.locator('#install').click();
 await page.getByText('Download verified. Ready for local execution.',{exact:true}).waitFor({timeout:300000});
 // Freeze two source scans using original controlled canvas text and pin hashes before any OCR.
 const specs=[{id:'scan',item:'20',tax:'5',total:'25',mixed:false},{id:'mixed',item:'30',tax:'7',total:'39',mixed:true}];
 const docs=[];
 for(const spec of specs){
  const rgb=await page.evaluate(({item,tax,total})=>{const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,512,512);ctx.fillStyle='black';ctx.font='bold 56px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';['ITEM '+item,'TAX '+tax,'TOTAL '+total].forEach((s,i)=>ctx.fillText(s,256,[110,256,402][i],480));const rgba=ctx.getImageData(0,0,512,512).data,rgb=new Uint8Array(512*512*3);for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];}return Array.from(rgb);},spec);
  const bytes=Uint8Array.from(rgb);const pdf=scanPdf(bytes,{mixed:spec.mixed});docs.push({spec,pdf,sourcePixelsSha256:createHash('sha256').update(bytes).digest('hex'),pdfSha256:createHash('sha256').update(pdf).digest('hex')});
 }
 await page.evaluate(async({engine})=>{
  const nativeParser=await import('./pdf-assets/pdf.mjs');
  // Dedicated real workers only. The #007 trace localized WebKit's stall to
  // document load on the blob module worker, then originalDestroy. Use the
  // installed same-origin module URL for WebKit (the previously passing URL
  // transport), with no fake-worker fallback and no offline server access.
  const expectedWorkerHash='8336aabf764cb08c818555a2fd2545e4fed10837146de927564875c93b3c4f83';
  const parser={version:nativeParser.version,OPS:nativeParser.OPS,AnnotationMode:nativeParser.AnnotationMode,
   getDocument(options){
    // Keep PDF.js's public worker port API; ingest owns cancellation and task
    // disposal. No private API, network fallback or parser setting changes.
    if(!window.pdfWorkerBytes)throw Error('Verified offline worker absent');
    const fromCacheUrl=engine==='webkit';
    const url=fromCacheUrl?new URL('./pdf-assets/pdf.worker.mjs',location.href).href:URL.createObjectURL(new Blob([window.pdfWorkerBytes],{type:'text/javascript'}));
    let port,wrapped,task,released=false;
    const release=()=>{if(released)return;released=true;try{wrapped?.destroy();}finally{port?.terminate();if(!fromCacheUrl)URL.revokeObjectURL(url);}};
    try{
     port=new Worker(url,{type:'module'});
     wrapped=new nativeParser.PDFWorker({port});
     task=nativeParser.getDocument({...options,worker:wrapped});
     const originalDestroy=task.destroy.bind(task);
     // WebKit diagnostic #007: task.promise never settled; at the existing
     // parser deadline, originalDestroy also never settled. Terminate the
     // dedicated port on cancellation rather than await an unresponsive worker.
     // Never turn an incomplete load/cleanup into an accepted result.
     if(fromCacheUrl){
      let loaded=false,teardown;
      const began=performance.now();
      let rejectTerminated;
      const terminated=new Promise((_,reject)=>{rejectTerminated=reject;});
      const documentReady=Promise.race([task.promise.then(doc=>{loaded=true;return doc;}),terminated]);
      const destroy=()=>teardown??=(async()=>{
       if(!loaded){
        try{rejectTerminated(Error('PDF worker terminated before document initialization'));}finally{release();}
        // Best-effort PDF.js bookkeeping, never wait for a dead worker.
        void Promise.resolve().then(originalDestroy).catch(()=>{});
        return;
       }
       let timer;
       try{
        await Promise.race([Promise.resolve().then(originalDestroy),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PDF worker teardown exceeded parser deadline')),Math.max(0,30000-(performance.now()-began)));})]);
       }finally{clearTimeout(timer);release();}
      })();
      return {promise:documentReady,set onPassword(callback){task.onPassword=callback;},destroy};
     }
     let disposed=false;
     let teardown;
     const destroy=()=>teardown??=(async()=>{try{await originalDestroy();}finally{if(!disposed){disposed=true;release();}}})();
     task.destroy=destroy;
     return task;
    }catch(e){release();throw e;}
   }};
  window.loadVerifiedPdfWorker=async()=>{
   const key=new URL('./pdf-assets/pdf.worker.mjs',location.href).href;
   if(!await caches.has('eg-local-shell-v1-florence-ocr'))throw Error('Installed PDF shell absent');
   const response=await (await caches.open('eg-local-shell-v1-florence-ocr')).match(key);
   if(!response?.ok)throw Error('Installed PDF worker absent');
   const bytes=await response.arrayBuffer();
   if(bytes.byteLength<1||bytes.byteLength>16*1024*1024)throw Error('PDF worker byte limit');
   const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
   if(actual!==expectedWorkerHash)throw Error('PDF worker integrity mismatch');
   window.pdfWorkerBytes=bytes;
   return {sha256:actual,bytes:bytes.byteLength,source:'installed-cache',workerMode:'dedicated-module',transport:engine==='webkit'?'same-origin-cache-url':'verified-blob'};
  };
  const {runPdfOcr,OCR_MODEL,OCR_REVISION}=await import('./pdf-assets/ocr-pipeline.mjs');
  const {withDeviceResourceLease}=await import('./pdf-assets/device-resource-lease.mjs');
  const {pdfResourceEnvelope}=await import('./pdf-assets/device-pdf-resource.mjs');
  // One idle same-origin worker loaded before going offline; no inference during parser stage.
  let worker=new Worker(new URL('./worker.mjs',location.href),{type:'module'});
  // Worker construction is not a readiness handshake. Firefox can otherwise
  // start the ONNX dynamic module import after offline mode has been enabled.
  try{
   await new Promise((resolve,reject)=>{
    const finish=error=>{clearTimeout(timer);worker.onmessage=null;worker.onerror=null;error?reject(error):resolve();};
    const timer=setTimeout(()=>finish(Error('OCR runtime preload timeout')),30000);
    worker.onerror=()=>finish(Error('OCR worker startup failed'));
    worker.onmessage=({data})=>{
     if(data?.type==='runtime-preloaded')finish();
     else if(data?.type==='runtime-preload-failed')finish(Error('OCR runtime module preload failed'));
    };
   });
  }catch(error){worker.terminate();worker=null;throw error;}
  // The existing installed shell verifies model hashes; new path consumes the same read-only cache.
  window.pdfOcr=async(pdf,pages)=>{
   const signal=new AbortController().signal;let seen=0;
   const recognize=async({blob,receipt,signal})=>{
    pdfResourceEnvelope({inputBytes:new Blob([pdf]).size,pages:Math.max(...pages),spans:0,characters:0,width:receipt.width,height:receipt.height,embeddedImagePixels:512*512});
    const bitmap=await createImageBitmap(blob);let rgb,w,h;
    try{const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));w=Math.round(bitmap.width*scale);h=Math.round(bitmap.height*scale);const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(bitmap,0,0,w,h);const rgba=ctx.getImageData(0,0,w,h).data;rgb=new Uint8Array(w*h*3);for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];}c.width=c.height=0;}finally{bitmap.close();}
    const pixelSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgb)),b=>b.toString(16).padStart(2,'0')).join('');
    const raw=await new Promise((resolve,reject)=>{let result=null,settled=false;const fail=e=>{cleanup();reject(e);};const timer=setTimeout(()=>fail(Error('OCR timeout')),180000);const cancel=()=>fail(signal.reason||Error('cancelled'));function cleanup(){clearTimeout(timer);signal.removeEventListener('abort',cancel);worker.onmessage=null;worker.onerror=null;}signal.addEventListener('abort',cancel,{once:true});worker.onerror=()=>fail(Error('OCR worker failed'));worker.onmessage=({data})=>{if(data.type==='result')result=data.answer;else if(data.type==='settled'){settled=true;cleanup();if(typeof result==='string')resolve(result);else reject(Error('OCR failed'));}else if(data.type==='disposal-failed')fail(Error('OCR worker disposal failed'));else if(data.type==='error'){const message=typeof data.message==='string'?data.message:'';const code=/ONNX module preload failed/.test(message)?'onnx-module-preload':/Cached ONNX WASM missing/.test(message)?'cached-wasm-missing':/Unsupported runtime or prompt/.test(message)?'runtime-input-contract':/model|cache|local.file/i.test(message)?'local-model-runtime':'unclassified';fail(Error('OCR worker execution failed: '+code));}};signal.throwIfAborted();worker.postMessage({prompt:'<OCR>',image:rgb,width:w,height:h},[rgb.buffer]);});
    seen++;return {raw,model:OCR_MODEL,revision:OCR_REVISION,imageSha256:receipt.imageSha256,pixelSha256};
   };
   const result=await runPdfOcr(new Blob([pdf],{type:'application/pdf'}),{parser,pages,signal,withLease:withDeviceResourceLease,recognize,onDiagnostic:d=>{void window.recordPdfDiagnostic(d);},dispose:()=>{worker.terminate();worker=null;return true;}});
   return {result,seen};
  };
 },{engine});
 // Actual OCR offline. Parser assets are installed in the same-origin SW shell; cold worker
 // fetch may fail in some engines: preserve the failure, do not enable networking as fallback.
 evidence.parserCache=await page.evaluate(async()=>{const c=await caches.open('eg-local-shell-v1-florence-ocr');const names=['pdf.mjs','pdf.worker.mjs','ingest.mjs','ocr-pipeline.mjs'];const rows=[];for(const name of names){const url=new URL('./pdf-assets/'+name,location.href).href;const res=await c.match(url);let sha256=null;if(res){const data=await res.arrayBuffer();sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('');}rows.push({name,present:!!res,sha256});}return {controller:navigator.serviceWorker.controller?.scriptURL===new URL('./sw.js',location.href).href,rows};});
 evidence.ocrRuntimePreloaded=true;
 privatePhase=true;await context.setOffline(true);
 evidence.offlineWorker=await page.evaluate(()=>window.loadVerifiedPdfWorker());
 assert.equal(evidence.offlineWorker.sha256,'8336aabf764cb08c818555a2fd2545e4fed10837146de927564875c93b3c4f83');
 // Combine both distinct scanned cases into separate isolated page lifetimes. Only one is run per job
 // to avoid opening a second OCR worker while offline; execute cases via separate matrix dimension.
 const d=docs.find(x=>x.spec.id===process.env.PDF_OCR_CASE);assert(d);
 const record={id:d.spec.id,sourcePixelsSha256:d.sourcePixelsSha256,pdfSha256:d.pdfSha256,expected:{item:d.spec.item,tax:d.spec.tax,total:d.spec.total}};evidence.cases.push(record);
 const t=performance.now(),out=await page.evaluate(({pdf,pages})=>window.pdfOcr(pdf,pages),{pdf:d.pdf,pages:d.spec.mixed?[1,2]:[1]});
 await page.evaluate(()=>{delete window.pdfWorkerBytes;});
 Object.assign(record,{elapsedMs:performance.now()-t,out});
 assert.equal(out.result.documentSha256,d.pdfSha256);assert.equal(out.seen,1);assert.equal(out.result.complete,false);
 if(d.spec.mixed){assert.equal(out.result.pages[0].status,'text-layer-only');assert.equal(out.result.pages[0].textSpans.map(x=>x.text).join(''),'COVER');}
 const row=out.result.pages.at(-1);assert.equal(row.status,'ocr-unverified');assert.equal(row.ocr.verified,false);assert.equal(row.ocr.page,d.spec.mixed?2:1);assert.match(row.ocr.pixelSha256,/^[a-f0-9]{64}$/);
 assert.deepEqual(row.ocr.observed.fields,{item:d.spec.item,tax:d.spec.tax,total:d.spec.total});
 assert.deepEqual(evidence.outbound,[]);assert(!evidence.localRequestFailures.some(x=>x.failure==='unexpected-server-request-offline'),'Offline PDF worker reached HTTP server');evidence.passed=true;
}finally{await browser?.close();await new Promise(r=>server.close(r));await mkdir('advanced-pdf-ocr-evidence',{recursive:true});await writeFile('advanced-pdf-ocr-evidence/'+engine+'-'+process.env.PDF_OCR_CASE+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
