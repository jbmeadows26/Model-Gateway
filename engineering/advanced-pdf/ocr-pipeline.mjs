import {extractPdf,admitPdf,LIMITS,PdfError} from './ingest.mjs';
export const OCR_MODEL='onnx-community/Florence-2-base-ft';
export const OCR_REVISION='e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f';
const hashRE=/^[a-f0-9]{64}$/;
const bad=code=>{throw new PdfError(code);};
const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
// OCR alone cannot authorize numbers. Never repair digits, coerce to Number, or imply field verification.
export function observedFields(raw){
 if(typeof raw!=='string'||raw.length>256)return {status:'unresolved',fields:null};
 const m=/^ITEM\s*:?\s*(\d{1,6})\s*TAX\s*:?\s*(\d{1,6})\s*TOTAL\s*:?\s*(\d{1,6})$/i.exec(raw.trim());
 return m?{status:'unverified-ocr-digits',fields:{item:m[1],tax:m[2],total:m[3]},verified:false}:{status:'unresolved',fields:null};
}
export async function runPdfOcr(file,{parser,pages,signal,withLease,recognize,dispose,onProgress=()=>{},onDiagnostic}={}){
 if(!Array.isArray(pages)||pages.length<1||pages.length>4||new Set(pages).size!==pages.length||
 pages.some(p=>!Number.isSafeInteger(p)||p<1||p>LIMITS.pages))bad('invalid-ocr-page-selection');
 if([withLease,recognize,dispose,onProgress].some(f=>typeof f!=='function'))bad('resource-adapter-required');
 signal?.throwIfAborted();
 return withLease({signal,dispose:async()=>{const settled=await dispose();return settled===true&&parser?.isReleased?.()===true;},work:async active=>{
  const {sha256}=await admitPdf(file,active);const results=[];
  // Reparse for one selected raster, destroy parser, then run one OCR. Never retain all raster images.
  for(const number of pages){
   active?.throwIfAborted();let image=null;
   try{
    const parsed=await extractPdf(file,{parser,signal:active,rasterPage:number,onDiagnostic,onRaster:r=>{if(image)bad('multiple-raster-receipts');image=r;}});
    active?.throwIfAborted();
    const page=parsed.pages[number-1];if(parsed.sha256!==sha256)bad('document-identity-mismatch');
    if(!image){results.push({page:number,status:'text-layer-only',textSpans:page.spans,ocr:null});continue;}
    if(image.page!==number||image.documentSha256!==sha256||!hashRE.test(image.imageSha256)||await digest(image.blob)!==image.imageSha256||image.width*image.height>LIMITS.rasterPixels)bad('raster-identity-mismatch');
    const receipt={documentSha256:sha256,page:number,imageSha256:image.imageSha256,width:image.width,height:image.height,rotation:image.rotation};
    const out=await recognize({blob:image.blob,receipt,signal:active});active?.throwIfAborted();
    if(out?.model!==OCR_MODEL||out.revision!==OCR_REVISION||out.imageSha256!==receipt.imageSha256||!hashRE.test(out.pixelSha256??'')||typeof out.raw!=='string'||!out.raw.trim()||out.raw.length>4096)bad('invalid-ocr-receipt');
    results.push({page:number,status:'ocr-unverified',textSpans:page.spans,ocr:{...receipt,model:out.model,revision:out.revision,pixelSha256:out.pixelSha256,raw:out.raw,observed:observedFields(out.raw),verified:false}});
   }catch(e){
    active?.throwIfAborted();
    // Integrity failures fail the entire operation; only explicit runtime unavailability is partial.
    if(e?.code!=='ocr-runtime-unavailable')throw e;
    results.push({page:number,status:'ocr-unavailable',ocr:null});
   }finally{image=null;}
   onProgress({page:number,completed:results.length,total:pages.length});active?.throwIfAborted();
  }
  return {schema:'gateway.pdf-ocr.candidate.v1',documentSha256:sha256,selectedPages:[...pages],pages:results,complete:false,qualityCertified:false,reason:'selected-pages-only-ocr-unverified'};
 }});
}
