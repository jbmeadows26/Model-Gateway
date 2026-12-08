export const PARSER_VERSION='6.5.438';
export const LIMITS=Object.freeze({bytes:16*1024*1024,pages:100,spans:20000,characters:1000000,deadlineMs:30000});
export class PdfError extends Error{constructor(code){super(code);this.name='PdfError';this.code=code;}}
const fail=code=>{throw new PdfError(code);};
const check=signal=>{if(signal?.aborted)fail('cancelled');};
export async function admitPdf(file,signal){
 check(signal);
 if(!(file instanceof Blob))fail('invalid-input');
 if(file.type&&!['application/pdf','application/octet-stream'].includes(file.type))fail('unsupported-format');
 if(!file.size||file.size>LIMITS.bytes)fail('byte-limit');
 const data=new Uint8Array(await file.arrayBuffer());check(signal);
 const ascii=new TextDecoder('latin1');
 if(!/^%PDF-(?:1\.[0-7]|2\.0)(?:\r\n|\r|\n)/.test(ascii.decode(data.subarray(0,16))))fail('invalid-header');
 if(!/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/.test(ascii.decode(data.subarray(Math.max(0,data.length-1024)))))fail('invalid-trailer');
 const digest=await crypto.subtle.digest('SHA-256',data);check(signal);
 return {data,sha256:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')};
}
export async function extractPdf(file,{parser,signal,onProgress=()=>{}}={}){
 if(parser?.version!==PARSER_VERSION||typeof parser.getDocument!=='function')fail('unverified-parser-version');
 const {data,sha256}=await admitPdf(file,signal);check(signal);
 // No viewer, annotation/action execution, external resource URLs or model inference.
 // Only use inside a verified worker under a restrictive CSP.
 const task=parser.getDocument({data,stopAtErrors:true,enableXfa:false,useWorkerFetch:false,disableFontFace:true,
  useSystemFonts:false,disableRange:true,disableStream:true,disableAutoFetch:true,isEvalSupported:false,useWasm:false});
 let reason,teardown;
 const stop=code=>{reason??=code;teardown??=Promise.resolve().then(()=>task.destroy()).catch(()=>{});};
 const abort=()=>stop('cancelled');
 signal?.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(()=>stop('deadline'),LIMITS.deadlineMs);
 task.onPassword=()=>stop('encrypted-pdf-unsupported');
 const guard=()=>{if(reason)fail(reason);check(signal);};
 try{
  if(signal?.aborted)abort();
  const doc=await task.promise;guard();
  if(!Number.isSafeInteger(doc.numPages)||doc.numPages<1||doc.numPages>LIMITS.pages)fail('page-limit');
  const pages=[];let spans=0,characters=0;
  for(let number=1;number<=doc.numPages;number++){
   guard();const page=await doc.getPage(number);guard();
   const view=Array.from(page.view),rotation=page.rotate;
   if(view.length!==4||!view.every(Number.isFinite)||!Number.isFinite(rotation))fail('invalid-page-geometry');
   const reader=page.streamTextContent({includeMarkedContent:false,disableNormalization:true}).getReader(),records=[];
   try{
    while(true){
     guard();const {done,value}=await reader.read();guard();if(done)break;
     for(const item of value.items){
      if(++spans>LIMITS.spans)fail('span-limit');
      if(typeof item.str!=='string'||!Array.isArray(item.transform)||item.transform.length!==6||
       !item.transform.every(Number.isFinite)||!Number.isFinite(item.width)||!Number.isFinite(item.height))fail('invalid-text-span');
      characters+=item.str.length;if(characters>LIMITS.characters)fail('character-limit');
      records.push({index:records.length,text:item.str,transform:[...item.transform],width:item.width,height:item.height,
       direction:typeof item.dir==='string'?item.dir:null,endOfLine:item.hasEOL===true});
     }
    }
   }finally{await reader.cancel().catch(()=>{});reader.releaseLock();page.cleanup();}
   guard();
   pages.push({number,rotation,view,spans:records,source:'pdf-text-layer',
    classification:records.some(x=>x.text.trim())?'text-present':'needs-ocr-or-empty',order:'parser-content-order-unverified'});
   onProgress({completed:number,total:doc.numPages});guard();
  }
  return {schema:'gateway.pdf-extraction.candidate.v1',sha256,parserVersion:PARSER_VERSION,pages,limits:LIMITS,
   interpretation:'none',mixedContent:'not-assessed'};
 }catch(e){if(reason)fail(reason);if(e instanceof PdfError)throw e;fail('parser-rejected');}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);await(teardown??Promise.resolve().then(()=>task.destroy()));}
}
