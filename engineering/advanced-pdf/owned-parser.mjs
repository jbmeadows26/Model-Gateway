// Own the dedicated port, not merely PDF.js's cooperative destroy promise.
export function createOwnedPdfParser(nativeParser, makeSource,
 {createPort=url=>new Worker(url,{type:'module'})}={}){
 const live=new Set();
 return {
  version:nativeParser.version,OPS:nativeParser.OPS,AnnotationMode:nativeParser.AnnotationMode,
  isReleased:()=>live.size===0,
  getDocument(options){
   if(live.size!==0)throw Error('PDF worker release not confirmed');
   const {url,revoke=()=>{}}=makeSource();
   let port,wrapped,task,terminated=false,teardown;
   const terminate=()=>{
    if(terminated)return;
    // If termination throws, retain the live entry: the lease must quarantine.
    if(port)port.terminate();
    terminated=true;
    try{wrapped?.destroy();}catch{/* best-effort PDF.js bookkeeping */}
    try{revoke();}finally{if(port)live.delete(port);}
   };
   try{
    port=createPort(url);live.add(port);
    wrapped=new nativeParser.PDFWorker({port});
    task=nativeParser.getDocument({...options,worker:wrapped});
    return {
     promise:task.promise,
     set onPassword(callback){task.onPassword=callback;},
     destroy:()=>teardown??=Promise.resolve().then(()=>task.destroy()),
     forceTerminate:terminate
    };
   }catch(error){terminate();throw error;}
  }
 };
}
