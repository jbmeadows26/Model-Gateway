import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import * as pw from 'playwright';
const engine=process.env.LOCAL_QA_ENGINE;
assert(['chromium','firefox','webkit'].includes(engine));
const paths={'/advanced-pdf/ingest.mjs':'engineering/advanced-pdf/ingest.mjs','/advanced-pdf/owned-parser.mjs':'engineering/advanced-pdf/owned-parser.mjs','/advanced-pdf/chunks.mjs':'engineering/advanced-pdf/chunks.mjs','/advanced-pdf-structure/structure.mjs':'engineering/advanced-pdf-structure/structure.mjs','/pdf.mjs':'node_modules/pdfjs-dist/legacy/build/pdf.mjs','/pdf.worker.mjs':'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'};
const assets=Object.fromEntries(await Promise.all(Object.entries(paths).map(async([u,p])=>[u,await readFile(p)])));
const sha=b=>createHash('sha256').update(b).digest('hex');
assert.equal(sha(assets['/pdf.worker.mjs']),'8336aabf764cb08c818555a2fd2545e4fed10837146de927564875c93b3c4f83');
const server=createServer((req,res)=>{res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'");res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>Local PDF layout</title>');}if(assets[req.url]){res.setHeader('Content-Type','text/javascript');return res.end(assets[req.url]);}res.writeHead(404).end();});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
function fixture(entries,rotation=0){
 const stream=entries.map(([text,x,y])=>'BT /F1 12 Tf 1 0 0 1 '+x+' '+y+' Tm ('+text+') Tj ET').join('\n');
 const o=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [4 0 R] >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Rotate '+rotation+' /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
 let pdf='%PDF-1.4\n';const offsets=[];for(const [i,v] of o.entries()){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+v+'\nendobj\n';}const pos=pdf.length;
 return pdf+'xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n';
}
const grid=[['30',180,140],['ITEM',20,180],['TOTAL',180,180],['A',20,160],['20',180,160],['B',20,140]];
let browser;const evidence={schema:'eg.pdf.structure.browser.v1',head:process.env.GITHUB_SHA,engine,passed:false,external:[],cases:[]};
try{
 browser=await pw[engine].launch();const context=await browser.newContext({serviceWorkers:'block'});await context.route('**/*',async route=>{if(!route.request().url().startsWith(origin+'/')){evidence.external.push(route.request().url());await route.abort();}else await route.continue();});
 const page=await context.newPage();await page.goto(origin);await page.evaluate(async()=>{const native=await import('/pdf.mjs');const {createOwnedPdfParser}=await import('/advanced-pdf/owned-parser.mjs');const {extractStructuredPdf}=await import('/advanced-pdf-structure/structure.mjs');window.runLayout=async pdf=>extractStructuredPdf(new Blob([pdf],{type:'application/pdf'}),{parser:createOwnedPdfParser(native,()=>({url:'/pdf.worker.mjs'}))});});
 for(const c of [{id:'grid',pdf:fixture(grid),expected:[['ITEM','TOTAL'],['A','20'],['B','30']]},{id:'irregular',pdf:fixture(grid.slice(1))},{id:'rotated',pdf:fixture(grid,90)}]){
  const out=await page.evaluate(pdf=>window.runLayout(pdf),c.pdf);evidence.cases.push({id:c.id,out});assert.equal(out.extraction.sha256,sha(c.pdf));assert.equal(out.structure.documentSha256,out.extraction.sha256);assert.equal(out.structure.complete,false);assert.equal(out.structure.verified,false);const p=out.structure.pages[0];
  if(c.expected){assert.equal(p.tables.length,1);assert.deepEqual(p.tables[0].rows.map(r=>r.cells.map(s=>s.text)),c.expected);assert.equal(p.tables[0].verified,false);}else{assert.equal(p.tables.length,0);if(c.id==='rotated')assert.equal(p.reason,'rotated-page-layout-unresolved');}
  for(const row of p.rows)for(const s of row.spans)assert.equal(s.text,out.extraction.pages[0].spans[s.citation.span].text.slice(s.citation.start,s.citation.end));
  assert.equal(out.structure.chunks.map(x=>x.text).join(''),out.extraction.pages[0].spans.map(s=>s.text).join(''));
 }
 assert.deepEqual(evidence.external,[]);evidence.passed=true;
}finally{await browser?.close();await new Promise(r=>server.close(r));await mkdir('pdf-structure-evidence',{recursive:true});await writeFile('pdf-structure-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify({schema:evidence.schema,head:evidence.head,engine,passed:evidence.passed,cases:evidence.cases.map(c=>({id:c.id,rows:c.out.structure.pages[0].rows.length,tables:c.out.structure.pages[0].tables.length,reason:c.out.structure.pages[0].reason})),external:evidence.external}));}
