import {withDeviceResourceLease} from './device-resource-lease.mjs';
// Adapter for trusted runtime owners. No inference, fallback or artifact mutation here.
// Runtime work must settle on abort; disposal must independently confirm termination.
export async function runReservedRuntime({controller,request,locks,signal,timeoutMs,execute,dispose,prepare=()=>{}}={}){
 if(!controller||typeof controller.reserve!=='function'||typeof controller.releaseAfterDisposal!=='function'||typeof execute!=='function'||typeof dispose!=='function'||typeof prepare!=='function')throw new TypeError('Trusted runtime adapter required.');
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>2147483647)throw new RangeError('Invalid runtime deadline.');
 const abort=new AbortController();
 const forward=()=>abort.abort(signal.reason);
 if(signal?.aborted)forward();else signal?.addEventListener('abort',forward,{once:true});
 const timer=setTimeout(()=>abort.abort(new Error('Runtime deadline exceeded.')),timeoutMs);
 let reservation=null;
 try{
  return await withDeviceResourceLease({locks,signal:abort.signal,work:async active=>{
   active.throwIfAborted();
   reservation=controller.reserve(request);
   if(!reservation.admitted){const e=new Error(reservation.reason);e.code=reservation.code;throw e;}
   await prepare(active,reservation);active.throwIfAborted();
   return await execute(active);
  },dispose:async()=>{
   if(!reservation?.admitted)return true;
   const settled=await dispose();
   if(settled?.runtimeDisposed!==true||settled?.storageSettled!==true)return false;
   return controller.releaseAfterDisposal(reservation.token,settled)===true;
  }});
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',forward);}
}
