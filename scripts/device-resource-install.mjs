import {withDeviceResourceLease} from './device-resource-lease.mjs';
const bytes=n=>Number.isSafeInteger(n)&&n>=0;
// Trusted callbacks; all writes must settle before unlock. No deletion before attempted mutation.
export async function runReservedInstall({locks,signal,consent,artifactBytes,temporaryBytes,estimate,alreadyVerified,install,rollback,timeoutMs=600000}={}){
 if(consent!==true)throw Error('Explicit model download consent required.');
 if(!bytes(artifactBytes)||!artifactBytes||!bytes(temporaryBytes)||!bytes(timeoutMs)||timeoutMs<1||timeoutMs>2147483647)throw Error('Invalid installation resource profile.');
 if([estimate,alreadyVerified,install,rollback].some(x=>typeof x!=='function'))throw TypeError('Trusted installer callbacks required.');
 const required=artifactBytes+Math.ceil(artifactBytes/5)+temporaryBytes;
 if(!bytes(required))throw Error('Installation resource profile overflow.');
 const active=new AbortController(),forward=()=>active.abort(signal.reason);
 if(signal?.aborted)forward();else signal?.addEventListener('abort',forward,{once:true});
 const deadline=setTimeout(()=>active.abort(Error('Installation deadline exceeded.')),timeoutMs);
 let attempted=false,verified=false;
 try{
  return await withDeviceResourceLease({locks,signal:active.signal,work:async s=>{
   s.throwIfAborted();const present=await alreadyVerified(s);s.throwIfAborted();
   if(present===true)return Object.freeze({state:'already-verified',downloaded:false,reservedBytes:0});
   if(present!==false)throw Error('Existing artifact status unknown.');
   const e=await estimate();s.throwIfAborted();
   if(!e||!bytes(e.quota)||!bytes(e.usage)||e.usage>e.quota)throw Error('Browser storage availability could not be verified.');
   if(e.quota-e.usage<required)throw Error('Insufficient browser storage.');
   attempted=true;
   const installed=await install(s);s.throwIfAborted();
   if(installed!==true)throw Error('Installation integrity not confirmed.');
   verified=true;return Object.freeze({state:'verified',downloaded:true,reservedBytes:required});
  },dispose:async()=>{
   if(!attempted)return true;
   if(verified&&!active.signal.aborted)return true;
   return await rollback()===true;
  }});
 }finally{clearTimeout(deadline);signal?.removeEventListener('abort',forward);}
}
