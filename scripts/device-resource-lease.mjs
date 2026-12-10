// One origin-wide exclusive lease. No localStorage/BroadcastChannel race fallback.
// The caller must use the same lock for every participating installer and runtime.
// Jobs and cleanup must settle before unlock; cancellation alone never releases.
export const DEVICE_RESOURCE_LOCK='elephant-gateway:device-resource:v1';
export async function withDeviceResourceLease({locks=globalThis.navigator?.locks,signal,work,dispose}={}){
 if(typeof work!=='function'||typeof dispose!=='function')throw new TypeError('Work and disposal callbacks are required.');
 if(typeof locks?.request!=='function')throw new Error('Cross-tab resource coordination unavailable; local execution blocked.');
 signal?.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const options={mode:'exclusive',...(signal?{signal}:{})};
  const acquired=async lock=>{
   if(!lock){reject(new Error('Resource lease unavailable.'));return;}
   let result,error,failed=false;
   try{signal?.throwIfAborted();result=await work(signal);signal?.throwIfAborted();}
   catch(e){failed=true;error=e;}
   try{if(await dispose()!==true)throw new Error('Runtime disposal or storage settlement not confirmed.');}
   catch(e){
    // Keep the origin-wide lock until this document is closed/reloaded. Do not
    // dispatch another job into uncertain memory or partially settled storage.
    reject(new Error('Resource lease quarantined: close this workspace after cleanup. No new local jobs admitted.',{cause:e}));
    await new Promise(()=>{});
    return;
   }
   if(failed)reject(error);else if(signal?.aborted)reject(signal.reason);else resolve(result);
  };
  try{Promise.resolve(locks.request(DEVICE_RESOURCE_LOCK,options,acquired)).catch(reject);}
  catch(e){reject(e);}
 });
}
