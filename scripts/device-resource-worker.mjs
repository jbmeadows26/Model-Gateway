import {runReservedRuntime} from './device-resource-lifecycle.mjs';
// Dedicated, trusted same-origin worker factory; no arbitrary URL or user-supplied code.
// No nested persistent workers or external side effects. Terminate on every terminal path.
// Termination requests stop JS execution; browser APIs do not measure reclaimed RAM.
export async function runReservedWorker({controller,request,locks,signal,timeoutMs,prepare,createWorker,payload,transfer=[],validateResult,onProgress=()=>{},settleStorage=()=>true}={}){
 if([createWorker,validateResult,onProgress,settleStorage].some(f=>typeof f!=='function'))throw TypeError('Trusted worker adapter required.');
 let worker=null,terminationFailed=false;
 function terminate(){
  if(!worker)return true;
  try{worker.terminate();worker=null;return true;}catch{terminationFailed=true;return false;}
 }
 return runReservedRuntime({controller,request,locks,signal,timeoutMs,prepare,execute:active=>new Promise((resolve,reject)=>{
  let done=false;
  const finish=(error,value)=>{
   if(done)return;done=true;active.removeEventListener('abort',cancel);
   if(worker){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;}
   if(!terminate()){reject(Error('Worker termination failed.'));return;}
   error?reject(error):resolve(value);
  };
  const cancel=()=>finish(active.reason||Error('Cancelled.'));
  try{
   active.throwIfAborted();worker=createWorker();
   active.addEventListener('abort',cancel,{once:true});
   worker.onmessage=({data})=>{
    try{
     if(data?.type==='progress'){onProgress(data);return;}
     if(data?.type!=='result'||validateResult(data)!==true)throw Error('Invalid worker result.');
     active.throwIfAborted();finish(null,data);
    }catch(e){finish(e);}
   };
   worker.onerror=e=>{e.preventDefault?.();finish(Error('Local worker failed.'));};
   worker.onmessageerror=()=>finish(Error('Local worker message invalid.'));
   active.throwIfAborted();worker.postMessage(payload,transfer);
  }catch(e){finish(e);}
 }),dispose:async()=>{
  const runtimeDisposed=!terminationFailed&&terminate();
  const storageSettled=await settleStorage()===true;
  return {runtimeDisposed,storageSettled};
 }});
}
