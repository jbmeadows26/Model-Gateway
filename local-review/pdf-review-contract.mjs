// Isolated #82 integration candidate. Browser-native, no external requests or tool dispatch.
// Call only with the record delivered directly by the trusted local parser adapter (#84).
// Document hash binds identity, not the correctness or visual visibility of parser text.
const SHA=/^[a-f0-9]{64}$/;
const trustedSources=new WeakSet(),trustedRasters=new WeakSet();
const dense=a=>Array.isArray(a)&&Object.keys(a).filter(k=>/^(0|[1-9]\d*)$/.test(k)).length===a.length;
const MAX_BYTES=16*1024*1024,MAX_PAGES=100,MAX_SPANS=20000,MAX_CHARS=1000000;
const MAX_PNG_BYTES=5*1024*1024,MAX_PIXELS=1048576;
const CONTROL=/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u;
const isSha=x=>typeof x==='string'&&x.length===64&&SHA.test(x);
const fail=code=>{throw Object.assign(new Error(code),{code});};
const check=signal=>{if(signal?.aborted)fail('cancelled');};
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
async function digest(blob,signal){check(signal);const bytes=await blob.arrayBuffer();check(signal);const result=hex(await crypto.subtle.digest('SHA-256',bytes));check(signal);return {bytes,digest:result};}
const validId=x=>typeof x==='string'&&!CONTROL.test(x)&&/^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(x);
const split=(s,i)=>i>0&&i<s.length&&/[\uD800-\uDBFF]/.test(s[i-1])&&/[\uDC00-\uDFFF]/.test(s[i]);
const bounded=x=>x===null||(typeof x==='string'&&x.length<=4096);
export async function createPdfReviewSource(blob,record,{signal}={}){
 if(!(blob instanceof Blob)||blob.size<1||blob.size>MAX_BYTES)fail('document-byte-limit');
 if(record?.schema!=='gateway.pdf-extraction.candidate.v1'||record.parserVersion!=='6.5.438'||!isSha(record.sha256)||!Array.isArray(record.pages)||record.pages.length<1||record.pages.length>MAX_PAGES||!dense(record.pages))fail('invalid-parser-record');
 const d=await digest(blob,signal);if(d.digest!==record.sha256)fail('document-hash-mismatch');
 if(!/^%PDF-(?:1\.[0-7]|2\.0)(?:\r\n|\r|\n)/.test(new TextDecoder('latin1').decode(d.bytes.slice(0,16))))fail('invalid-pdf-header');
 let chars=0,spans=0;
 const pages=record.pages.map((p,i)=>{
  check(signal);
  if(p?.number!==i+1||p.source!=='pdf-text-layer'||p.order!=='parser-content-order-unverified'||!Array.isArray(p.spans)||p.spans.length>MAX_SPANS-spans||!dense(p.spans))fail('invalid-page-record');
  const rows=p.spans.map((s,j)=>{if(s?.index!==j||typeof s.text!=='string'||++spans>MAX_SPANS||(chars+=s.text.length)>MAX_CHARS)fail('invalid-span-record');return Object.freeze({index:j,text:s.text});});
  if(p.classification!==(rows.some(s=>s.text.trim())?'text-present':'needs-ocr-or-empty'))fail('invalid-page-classification');
  let raster=null;
  if(p.raster!==null&&p.raster!==undefined){
   const r=p.raster;
   if(r.documentSha256!==d.digest||r.page!==i+1||r.source!=='pdf-page-raster'||!isSha(r.imageSha256)||!Number.isSafeInteger(r.width)||!Number.isSafeInteger(r.height)||r.width<1||r.height<1||r.width>1024||r.height>1024||r.width*r.height>MAX_PIXELS||![0,90,180,270].includes(r.rotation)||!Number.isFinite(r.scale)||r.scale<=0||r.scale>2)fail('invalid-raster-record');
   raster=Object.freeze({documentSha256:r.documentSha256,page:r.page,imageSha256:r.imageSha256,width:r.width,height:r.height,rotation:r.rotation,scale:r.scale,source:r.source});
  }
  return Object.freeze({page:i+1,spans:Object.freeze(rows),classification:p.classification,raster,imageOperators:p.imageOperators??'not-assessed'});
 });
 const source=Object.freeze({schema:'gateway.document-review-source.candidate.v1',documentSha256:d.digest,pages:Object.freeze(pages),parserVersion:record.parserVersion,sourceTrust:'local-parser-text-layer-not-visual-proof',documentVerified:false});trustedSources.add(source);return source;
}
export function resolvePdfCitation(source,ref){
 if(!trustedSources.has(source)||ref?.documentSha256!==source.documentSha256||!Number.isSafeInteger(ref.page)||ref.page<1||ref.page>source.pages.length||!Number.isSafeInteger(ref.span)||ref.span<0)return null;
 const row=source.pages[ref.page-1].spans[ref.span];
 if(!row||!Number.isSafeInteger(ref.start)||!Number.isSafeInteger(ref.end)||ref.start<0||ref.end<=ref.start||ref.end>row.text.length||split(row.text,ref.start)||split(row.text,ref.end)||ref.end-ref.start>4096)return null;
 const quote=row.text.slice(ref.start,ref.end);
 if(typeof ref.quote!=='string'||ref.quote!==quote)return null;
 return Object.freeze({documentSha256:source.documentSha256,page:ref.page,span:ref.span,start:ref.start,end:ref.end,quote,source:'pdf-text-layer',order:'parser-content-order-unverified'});
}
export async function verifyPageRaster(source,receipt,blob,{signal}={}){
 if(!trustedSources.has(source)||receipt?.documentSha256!==source.documentSha256||!Number.isSafeInteger(receipt.page)||receipt.page<1||receipt.page>source.pages.length)fail('raster-source-mismatch');
 const r=source.pages[receipt.page-1].raster;
 if(!r||['documentSha256','page','imageSha256','width','height','rotation','scale','source'].some(k=>r[k]!==receipt[k]))fail('raster-receipt-mismatch');
 if(!(blob instanceof Blob)||blob.type!=='image/png'||blob.size<33||blob.size>MAX_PNG_BYTES)fail('invalid-raster-blob');
 const d=await digest(blob,signal);if(d.digest!==r.imageSha256)fail('raster-hash-mismatch');
 const b=new Uint8Array(d.bytes),v=new DataView(d.bytes);
 if([137,80,78,71,13,10,26,10].some((x,i)=>b[i]!==x)||v.getUint32(8)!==13||String.fromCharCode(...b.slice(12,16))!=='IHDR'||v.getUint32(16)!==r.width||v.getUint32(20)!==r.height)fail('raster-header-mismatch');
 const verified=Object.freeze({...r,status:'encoded-image-identity-verified',decodedPixelsVerified:false,ocrVerified:false,documentVerified:false});trustedRasters.add(verified);return verified;
}
// Only exact, unique, schema-selected literal labels within one span; no cross-span
// reading-order inference. Schema must be developer/operator-controlled, not document supplied.
// This remains a parser-text observation, never visual proof or reviewer independence.
export function findLiteralAnchor(source,field){
 if(!trustedSources.has(source)||!validId(field?.id)||typeof field.label!=='string'||field.label.length<1||field.label.length>80||CONTROL.test(field.label)||!['amount','date','text','reference','quantity','percent'].includes(field.type))fail('invalid-field-schema');
 const prefix=field.label+': ';
 const hits=[];let shadow=false;
 for(const p of source.pages)for(const s of p.spans){
  if(!s.text.startsWith(prefix)){if(s.text.normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu,'').trimStart().startsWith(prefix))shadow=true;continue;}
  const value=s.text.slice(prefix.length);
  if(hits.length<2)hits.push({page:p.page,span:s.index,start:prefix.length,end:s.text.length,quote:value,documentSha256:source.documentSha256});
 }
 if(shadow||hits.length!==1)return {status:'unresolved',classification:shadow||hits.length?'source ambiguity':'missing information',source:null};
 const ref=resolvePdfCitation(source,hits[0]);if(!ref||CONTROL.test(ref.quote)||ref.quote!==ref.quote.trim())return {status:'unresolved',classification:'source ambiguity',source:null};
 const q=ref.quote;
 const dateValid=()=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(q))return false;const d=new Date(q+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===q;};
 const valid=field.type==='amount'?/^(0|[1-9]\d{0,11})\.\d{2}$/.test(q):field.type==='date'?dateValid():field.type==='quantity'?/^[1-9]\d{0,5}$/.test(q):field.type==='percent'?/^(?:100\.00|(?:0|[1-9]\d?)\.\d{2})$/.test(q):field.type==='reference'?/^[A-Za-z0-9_-]{1,80}$/.test(q):q.length<=400;
 if(!valid)return {status:'unresolved',classification:'source ambiguity',source:ref};
 return {status:'literal-source-observation',classification:'none',source:ref};
}
export function reviewPdfFields(source,schema,observations){
 if(!trustedSources.has(source)||!Array.isArray(schema)||schema.length<1||schema.length>128||!dense(schema)||!Array.isArray(observations)||observations.length>128||!dense(observations))fail('review-field-limit');
 const ids=new Set(),byId=new Map();
 for(const o of observations){
  if(!validId(o?.id)||byId.has(o.id)||!bounded(o.primary)||!bounded(o.secondary))fail('invalid-field-observation');
  byId.set(o.id,o);
 }
 const fields=schema.map(f=>{
  if(!validId(f?.id)||ids.has(f.id))fail('duplicate-field-schema');
  ids.add(f.id);
  const a=findLiteralAnchor(source,f),o=byId.get(f.id),primary=o?.primary??null,secondary=o?.secondary??null;
  const common={id:f.id,primary,secondary,source:a.source,correctedValue:null,independentlyCorroborated:false,deterministicallyVerified:false,documentVerified:false};
  if(a.status!=='literal-source-observation')return {...common,status:'unresolved',classification:a.classification};
  const literal=a.source.quote,am=primary===literal,bm=secondary===literal;
  if(am&&bm)return {...common,status:'text-layer-literal-match',classification:'agreement'};
  if(am||bm)return {...common,status:'text-layer-correction-candidate',classification:primary===null||secondary===null?'missing information':'extraction disagreement',correctedValue:literal,reason:'Unique schema-selected text-layer span; not a verified visible value'};
  return {...common,status:'unresolved',classification:primary===null||secondary===null?'missing information':'extraction disagreement'};
 });
 for(const id of byId.keys())if(!ids.has(id))fail('unknown-field-observation');
 return {schema:'gateway.document-field-review.candidate.v1',documentSha256:source.documentSha256,fields,documentVerified:false,independentReviewVerified:false,limitations:['text-layer content and visibility unverified','no OCR digit normalization','no inferred reading order','model independence requires verified execution receipts']};
}
// Attach OCR evidence only as an observation; hashes bind the original page, not OCR correctness.
// An alternate model's self-reported identity or agreement is never sufficient for promotion.
export function recordOcrObservation(raster,receipt){
 if(!trustedRasters.has(raster)||receipt?.documentSha256!==raster.documentSha256||receipt.page!==raster.page||receipt.imageSha256!==raster.imageSha256||typeof receipt.raw!=='string'||receipt.raw.length>4096||typeof receipt.model!=='string'||receipt.model.length<1||receipt.model.length>256||typeof receipt.revision!=='string'||receipt.revision.length!==40||!/^[a-f0-9]{40}$/.test(receipt.revision)||!isSha(receipt.workerPixelSha256))fail('ocr-observation-mismatch');
 return {documentSha256:raster.documentSha256,page:raster.page,imageSha256:raster.imageSha256,workerPixelSha256:receipt.workerPixelSha256,model:receipt.model,revision:receipt.revision,raw:receipt.raw,status:'unverified-ocr-observation',independentlyCorroborated:false,ocrVerified:false,documentVerified:false};
}
