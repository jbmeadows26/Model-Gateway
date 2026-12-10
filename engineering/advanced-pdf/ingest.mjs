export const PARSER_VERSION='6.5.438';
export const LIMITS=Object.freeze({bytes:16*1024*1024,pages:100,spans:20000,characters:1000000,deadlineMs:30000,rasterPixels:1048576,rasterSide:1024,maxEmbeddedImagePixels:4194304});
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
export async function extractPdf(file,{parser,signal,onProgress=()=>{},onRaster,rasterPage,onDiagnostic}={}){
 if(parser?.version!==PARSER_VERSION||typeof parser.getDocument!=='function'||typeof parser.isReleased!=='function')fail('unverified-parser-version');
 if(rasterPage!==undefined&&(!Number.isSafeInteger(rasterPage)||rasterPage<1||rasterPage>LIMITS.pages||typeof onRaster!=='function'))fail('invalid-raster-page');
 const {data,sha256}=await admitPdf(file,signal);check(signal);
 // No viewer, annotation/action execution, external resource URLs or model inference.
 // Only use inside a verified worker under a restrictive CSP.
 let stage='worker-document-initialization';
 const report=e=>{if(typeof onDiagnostic==='function'){const name=typeof e?.name==='string'&&/^[A-Za-z]{1,64}$/.test(e.name)?e.name:'UnknownError';const message=typeof e?.message==='string'?e.message:'';const category=/fake worker|worker|importing a module|module script/i.test(message)?'worker-or-module':/network|fetch|load failed|offline/i.test(message)?'network-or-resource':/invalid pdf|xref|format error/i.test(message)?'pdf-format':/image|decode|flate/i.test(message)?'image-decode':/canvas|render/i.test(message)?'rendering':'unclassified';try{onDiagnostic({stage,name,category});}catch{}}};
 let task;
 try{task=parser.getDocument({data,stopAtErrors:true,enableXfa:false,useWorkerFetch:false,disableFontFace:true,
  useSystemFonts:false,disableRange:true,disableStream:true,disableAutoFetch:true,isEvalSupported:false,useWasm:false,maxImageSize:LIMITS.maxEmbeddedImagePixels});}catch(e){report(e);fail('parser-rejected');}
 if(typeof task.forceTerminate!=='function')fail('parser-worker-ownership-required');
 let reason,renderTask,rejectStopped;
 const stopped=new Promise((_,reject)=>{rejectStopped=reject;});
 void stopped.catch(()=>{});
 const bounded=value=>Promise.race([Promise.resolve(value),stopped]);
 const stop=code=>{if(reason)return;reason=code;try{renderTask?.cancel();}catch{}rejectStopped(new PdfError(code));};
 const abort=()=>stop('cancelled');
 signal?.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(()=>stop('deadline'),LIMITS.deadlineMs);
 task.onPassword=()=>stop('encrypted-pdf-unsupported');
 const guard=()=>{if(reason)fail(reason);check(signal);};
 try{
  if(signal?.aborted)abort();
  const doc=await bounded(task.promise);guard();
  if(!Number.isSafeInteger(doc.numPages)||doc.numPages<1||doc.numPages>LIMITS.pages)fail('page-limit');
  if(rasterPage!==undefined&&rasterPage>doc.numPages)fail('invalid-raster-page');
  const pages=[];let spans=0,characters=0;
  for(let number=1;number<=doc.numPages;number++){
   stage='page-load';guard();const page=await bounded(doc.getPage(number));guard();
   const view=Array.from(page.view),rotation=page.rotate;
   if(view.length!==4||!view.every(Number.isFinite)||!Number.isFinite(rotation))fail('invalid-page-geometry');
   stage='text-extraction';const reader=page.streamTextContent({includeMarkedContent:false,disableNormalization:true}).getReader(),records=[];
   try{
    while(true){
     guard();const {done,value}=await bounded(reader.read());guard();if(done)break;
     for(const item of value.items){
      if(++spans>LIMITS.spans)fail('span-limit');
      if(typeof item.str!=='string'||!Array.isArray(item.transform)||item.transform.length!==6||
       !item.transform.every(Number.isFinite)||!Number.isFinite(item.width)||!Number.isFinite(item.height))fail('invalid-text-span');
      characters+=item.str.length;if(characters>LIMITS.characters)fail('character-limit');
      records.push({index:records.length,text:item.str,transform:[...item.transform],width:item.width,height:item.height,
       direction:typeof item.dir==='string'?item.dir:null,endOfLine:item.hasEOL===true});
     }
    }
   }finally{try{await bounded(Promise.resolve().then(()=>reader.cancel()));}finally{reader.releaseLock();}}
   guard();
   const textPresent=records.some(x=>x.text.trim());
   let raster=null,imageOperators='not-assessed';
   if(onRaster!==undefined){
    if(typeof onRaster!=='function')fail('invalid-raster-consumer');
    // PDF.js operator IDs are taken from the exact pinned parser, not guessed.
    const ops=parser.OPS;
    if(!ops)fail('missing-parser-operators');
    stage='operator-list';const list=await bounded(page.getOperatorList());guard();
    const imageOps=new Set(['paintImageXObject','paintInlineImageXObject','paintInlineImageXObjectGroup','paintImageMaskXObject','paintImageMaskXObjectGroup','paintImageXObjectRepeat','paintImageMaskXObjectRepeat','paintSolidColorImageMask'].map(k=>ops[k]).filter(Number.isInteger));
    imageOperators=list.fnArray.some(x=>imageOps.has(x))?'image-operator-present':'no-image-operator-observed';
    if((rasterPage===undefined||rasterPage===number)&&(!textPresent||imageOperators==='image-operator-present')){
     const base=page.getViewport({scale:1});
     if(!Number.isFinite(base.width)||!Number.isFinite(base.height)||base.width<=0||base.height<=0)fail('invalid-page-geometry');
     const scale=Math.min(2,LIMITS.rasterSide/base.width,LIMITS.rasterSide/base.height,Math.sqrt(LIMITS.rasterPixels/(base.width*base.height)));
     const viewport=page.getViewport({scale});
     const width=Math.ceil(viewport.width),height=Math.ceil(viewport.height);
     if(width<1||height<1||width>LIMITS.rasterSide||height>LIMITS.rasterSide||width*height>LIMITS.rasterPixels)fail('raster-limit');
     const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
     try{
      const ctx=canvas.getContext('2d');if(!ctx)fail('canvas-unavailable');
      stage='page-render';renderTask=page.render({canvas,canvasContext:ctx,viewport,background:'#ffffff',annotationMode:parser.AnnotationMode.DISABLE});
      await bounded(renderTask.promise);renderTask=null;guard();
      stage='raster-encoding';const blob=await bounded(new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new PdfError('raster-encode-failed')),'image/png')));guard();
      const bytes=await bounded(blob.arrayBuffer());guard();
      const hash=Array.from(new Uint8Array(await bounded(crypto.subtle.digest('SHA-256',bytes))),b=>b.toString(16).padStart(2,'0')).join('');guard();
      raster={page:number,documentSha256:sha256,imageSha256:hash,width,height,rotation,scale,source:'pdf-page-raster',ocr:'not-run'};
      stage='raster-consumer';await bounded(onRaster({blob,...raster}));guard();
     }finally{renderTask=null;canvas.width=0;canvas.height=0;}
    }
   }
   page.cleanup();
   pages.push({number,rotation,view,spans:records,source:'pdf-text-layer',
    classification:textPresent?'text-present':'needs-ocr-or-empty',order:'parser-content-order-unverified',imageOperators,raster});
   onProgress({completed:number,total:doc.numPages});guard();
  }
  return {schema:'gateway.pdf-extraction.candidate.v1',sha256,parserVersion:PARSER_VERSION,pages,limits:LIMITS,
   interpretation:'none',mixedContent:'not-assessed'};
 }catch(e){report(e);if(reason)fail(reason);if(e instanceof PdfError)throw e;fail('parser-rejected');}
 finally{
  try{
   if(reason){void Promise.resolve().then(()=>task.destroy()).catch(()=>{});}
   else{await bounded(Promise.resolve().then(()=>task.destroy()));}
  }catch(e){if(reason)fail(reason);fail('parser-teardown-failed');}
  finally{
   try{task.forceTerminate();}catch{fail('parser-termination-failed');}
   finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
 }
}
