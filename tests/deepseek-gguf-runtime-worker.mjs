import {executeRuntime} from './runtime-adapter.mjs';
// Wllama 2.3.7 absoluteUrl resolves even absolute paths against document.baseURI.
// Supply only that read-only base in the isolated worker, without modifying pinned vendor bytes.
if(typeof document==='undefined')Object.defineProperty(globalThis,'document',{value:Object.freeze({baseURI:self.location.href}),configurable:false,writable:false});
let controller=null;
self.onmessage=async({data})=>{
 if(data?.type==='cancel'){controller?.abort();return;}
 if(data?.type!=='run'||controller){self.postMessage({type:'error',error:'Unexpected worker request'});return;}
 controller=new AbortController();
 try{
  if(self.location.hostname!=='127.0.0.1')throw Error('Local evaluation only');
  const result=await executeRuntime({request:data.request,loadRuntime:()=>import('./runtime/index.js'),progress:value=>self.postMessage({type:'progress',value}),signal:controller.signal,baseUrl:self.location.href,isolated:crossOriginIsolated&&typeof SharedArrayBuffer!=='undefined'});
  self.postMessage(controller.signal.aborted?{type:'cancelled'}:{type:'result',result});
 }catch(e){self.postMessage(controller.signal.aborted&&e?.name==='AbortError'?{type:'cancelled'}:{type:'error',error:String(e?.stack??e)});}
};
