import * as pdf from './pdf-runtime/pdf.mjs';
import {createOwnedPdfParser} from './advanced-pdf/owned-parser.mjs';
import {extractStructuredPdf} from './advanced-pdf-structure/structure.mjs';
import {withDeviceResourceLease} from './device-resource-lease.mjs';
import {validateRasterReceipt,summarizePdfEvidence} from './pdf-evidence.mjs';
import {chunkPdf} from './advanced-pdf/chunks.mjs';
const WORKER='8336aabf764cb08c818555a2fd2545e4fed10837146de927564875c93b3c4f83';
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
// Public staged parser asset, no document bytes sent to fetch. Dedicated worker
// source is hash-checked before creation, including after an offline reload.
export async function runWorkspacePdf({file,signal,onProgress=()=>{}}){
 if(!(file instanceof Blob)||file.type!=='application/pdf'||file.size<1||file.size>16*1024*1024)throw Error('Choose a PDF up to 16 MiB.');
 const active=new AbortController(),forward=()=>active.abort(signal.reason);
 if(signal?.aborted)forward();else signal?.addEventListener('abort',forward,{once:true});
 const timer=setTimeout(()=>active.abort(Error('Document time budget exceeded.')),45000);
 let parser;
 try{
  return await withDeviceResourceLease({signal:active.signal,work:async s=>{
   s.throwIfAborted();onProgress('Checking local PDF runtime…');
   const response=await fetch(new URL('./pdf-runtime/pdf.worker.mjs',import.meta.url),{credentials:'omit',redirect:'error',signal:s});
   if(!response.ok)throw Error('Local PDF runtime unavailable.');
   const bytes=await response.arrayBuffer();s.throwIfAborted();
   if(bytes.byteLength>32*1024*1024||await hash(bytes)!==WORKER)throw Error('PDF runtime integrity failed.');
   s.throwIfAborted();
   // Same-origin dedicated worker in the staged isolated preview. Its source
   // matches the pinned official worker; no hosted or fake worker fallback.
   parser=createOwnedPdfParser(pdf,()=>({url:new URL('./pdf-runtime/pdf.worker.mjs',import.meta.url).href}));
   const receipts=[];
   const {extraction,structure}=await extractStructuredPdf(file,{parser,signal:s,
    onProgress:p=>onProgress('Extracting page '+p.completed+' of '+p.total),
    onRaster:async receipt=>{receipts.push(await validateRasterReceipt(receipt,receipt.documentSha256,s));}});
   s.throwIfAborted();
   const evidence=summarizePdfEvidence(extraction,chunkPdf(extraction),receipts);
   return {schema:'gateway.workspace.pdf-result.v1',documentSha256:extraction.sha256,structure,evidence,productionApproved:false,qualityVerified:false,independentReviewVerified:false,paidFallback:false};
  },dispose:()=>parser===undefined||parser.isReleased()});
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',forward);}
}
export function renderWorkspacePdf(root,value){
 if(value?.schema!=='gateway.workspace.pdf-result.v1'||value.qualityVerified!==false)throw Error('Invalid PDF result.');
 const el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
 root.replaceChildren(el('h2','Local PDF extraction'),el('p','Unverified text-layer and table candidates. Scans and mixed content need OCR or further assessment. No model review or cloud fallback.'));
 for(const p of value.structure.pages){
  const section=document.createElement('article');section.append(el('h3','Page '+p.page),el('p',p.reason.replaceAll('-',' ')));
  for(const table of p.tables){const t=document.createElement('table');const cap=el('caption','Aligned table candidate — not verified');t.append(cap);for(const r of table.rows){const tr=document.createElement('tr');for(const c of r.cells){const td=el('td',c.text);td.title='Page '+p.page+', span '+c.citation.span+', offsets '+c.citation.start+'–'+c.citation.end;tr.append(td);}t.append(tr);}section.append(t);}
  for(const c of value.structure.chunks.filter(c=>c.page===p.page)){const d=document.createElement('details');d.append(el('summary','Source text '+c.id.split(':').at(-1)),el('pre',c.text),el('p',c.citations.map(x=>'Span '+x.span+' ['+x.start+','+x.end+')').join(' · ')));section.append(d);}
  root.append(section);
 }
 root.hidden=false;
}
export function mountWorkspacePdf({begin,complete,fail}){
 const group=document.createElement('section');group.setAttribute('aria-label','Local PDF document evaluation');
 const note=document.createElement('p');note.textContent='Isolated PDF evaluation. Select a local PDF; no upload or automatic cloud review.';
 const file=document.createElement('input');file.type='file';file.accept='application/pdf';file.id='unified-pdf-file';file.setAttribute('aria-label','Local PDF document');
 const run=document.createElement('button');run.id='unified-pdf-run';run.type='button';run.textContent='Extract local PDF';
 const cancel=document.createElement('button');cancel.id='unified-pdf-cancel';cancel.type='button';cancel.textContent='Cancel PDF';cancel.disabled=true;
 const status=document.createElement('p');status.id='unified-pdf-status';status.dataset.state='idle';status.setAttribute('aria-live','polite');
 group.append(note,file,run,cancel,status);document.getElementById('prompt').after(group);
 let controller=null;
 cancel.onclick=()=>controller?.abort(Error('PDF cancelled.'));
 run.onclick=async()=>{
  if(controller||!begin())return;
  const active=controller=new AbortController();run.disabled=file.disabled=true;cancel.disabled=false;status.dataset.state='running';status.textContent='Waiting for local resource reservation…';
  try{const result=await runWorkspacePdf({file:file.files?.[0],signal:active.signal,onProgress:p=>status.textContent=p});active.signal.throwIfAborted();complete(result);status.dataset.state='complete';status.textContent='Local PDF extraction complete — unverified candidates.';}
  catch(e){fail(active.signal.aborted?'PDF cancelled or timed out.':String(e.message||e));status.dataset.state=active.signal.aborted?'cancelled':'error';status.textContent=active.signal.aborted?'PDF cancelled or timed out.':'PDF extraction unavailable. Select a valid PDF and retry.';}
  finally{controller=null;run.disabled=file.disabled=false;cancel.disabled=true;}
 };
}
