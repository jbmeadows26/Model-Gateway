import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import * as pw from 'playwright';
import {pdfFixture} from './fixtures.mjs';
const engine=process.env.LOCAL_QA_ENGINE||'chromium';
const paths={'/owned-parser.mjs':'engineering/advanced-pdf/owned-parser.mjs','/ingest.mjs':'engineering/advanced-pdf/ingest.mjs','/pdf.mjs':'node_modules/pdfjs-dist/legacy/build/pdf.mjs','/pdf.worker.mjs':'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'};
const assets=Object.fromEntries(await Promise.all(Object.entries(paths).map(async([url,path])=>[url,await readFile(path)])));
const csp="default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
const server=createServer((req,res)=>{
 res.setHeader('Content-Security-Policy',csp);res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>PDF isolated candidate</title>');}
 else if(assets[req.url]){res.setHeader('Content-Type','text/javascript');res.end(assets[req.url]);}
 else{res.statusCode=404;res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;const evidence={engine,sha:process.env.GATEWAY_TEST_SHA,scope:'pdf-parser-candidate-not-inference',results:[],external:[],requests:[],assets:Object.fromEntries(Object.entries(assets).map(([k,v])=>[k,createHash('sha256').update(v).digest('hex')]))};
try{
 browser=await pw[engine].launch();const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',async route=>{const u=route.request().url();evidence.requests.push(u.replace(origin,'local'));if(!u.startsWith(origin+'/')){evidence.external.push(u);await route.abort();}else await route.continue();});
 const page=await context.newPage();await page.goto(origin);
 await page.evaluate(async()=>{const nativeParser=await import('/pdf.mjs');const {createOwnedPdfParser}=await import('/owned-parser.mjs');const parser=createOwnedPdfParser(nativeParser,()=>({url:'/pdf.worker.mjs'}));const api=await import('/ingest.mjs');window.runPdf=async(s,cancel=false,raster=false)=>{const controller=new AbortController();const progress=[],rasters=[];try{const result=await api.extractPdf(new Blob([s],{type:'application/pdf'}),{parser,signal:controller.signal,onProgress:p=>{progress.push(p);if(cancel)controller.abort();},onRaster:raster?async({blob,...meta})=>{const image=await createImageBitmap(blob);try{const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,c.width,c.height).data;let colored=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]!==pixels[i+1]||pixels[i+1]!==pixels[i+2])colored++;rasters.push({...meta,bytes:blob.size,colored});c.width=0;c.height=0;}finally{image.close();}}:undefined});return {result,progress,rasters};}catch(e){return {error:e.code||e.name,progress};}};});
 const cases=[
  {id:'two-pages',pdf:pdfFixture(),expected:['HELLO LOCAL','SECOND PAGE']},
  {id:'blank-page',pdf:pdfFixture(['','TEXT']),expected:['','TEXT']},
  {id:'rotated',pdf:pdfFixture(['ROTATED'],{rotate:90}),expected:['ROTATED'],rotation:90},
  {id:'inert-action',pdf:pdfFixture(['INERT'],{action:true}),expected:['INERT']},
  {id:'malformed',pdf:'%PDF-1.4\nnot a document\n%%EOF\n',error:'parser-rejected'},
  {id:'page-limit',pdf:pdfFixture(Array(101).fill('A')),error:'page-limit'},
  {id:'cancel',pdf:pdfFixture(),cancel:true,error:'cancelled'},
  {id:'recovery',pdf:pdfFixture(['RECOVERED']),expected:['RECOVERED']},
  {id:'image-only',pdf:pdfFixture([''],{images:[0]}),expected:[''],raster:true,rasterPages:[1]},
  {id:'mixed',pdf:pdfFixture(['TEXT','MIXED',''],{images:[1,2]}),expected:['TEXT','MIXED',''],raster:true,rasterPages:[2,3]},
  {id:'rotated-image',pdf:pdfFixture([''],{images:[0],rotate:90}),expected:[''],rotation:90,raster:true,rasterPages:[1]}
 ];
 let dialogs=0;page.on('dialog',async d=>{dialogs++;await d.dismiss();});
 for(const c of cases){
  const t=performance.now();const out=await page.evaluate(({pdf,cancel,raster})=>window.runPdf(pdf,cancel,raster),c);
  evidence.results.push({id:c.id,elapsedMs:performance.now()-t,out});
  if(c.error)assert.equal(out.error,c.error,c.id);
  else{assert.deepEqual(out.result.pages.map(p=>p.spans.map(s=>s.text).join('')),c.expected,c.id);assert.deepEqual(out.result.pages.map(p=>p.number),c.expected.map((_,i)=>i+1));assert.equal(out.result.sha256,createHash('sha256').update(c.pdf).digest('hex'));if(c.rotation)assert.equal(out.result.pages[0].rotation,c.rotation);assert.equal(out.progress.length,c.expected.length);if(c.raster){assert.deepEqual(out.rasters.map(r=>r.page),c.rasterPages);for(const r of out.rasters){assert.equal(r.documentSha256,out.result.sha256);assert.match(r.imageSha256,/^[a-f0-9]{64}$/);assert(r.width*r.height<=1048576&&r.bytes>0&&r.colored>0);assert.equal(r.ocr,'not-run');assert.equal(out.result.pages[r.page-1].imageOperators,'image-operator-present');}assert.deepEqual(out.result.pages.filter(p=>p.raster).map(p=>p.number),c.rasterPages);}if(c.id==='blank-page')assert.equal(out.result.pages[0].classification,'needs-ocr-or-empty');}
 }
 assert.equal(dialogs,0);assert.deepEqual(evidence.external,[]);evidence.passed=true;
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));await mkdir('advanced-pdf-evidence',{recursive:true});await writeFile('advanced-pdf-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));}
