import {setTimeout as sleep} from "node:timers/promises";
export async function fetchEvidence(url,{fetcher=fetch,delay=sleep,attempts=4}={}){
 for(let i=0;i<attempts;i++){
  let response;
  try{response=await fetcher(url,{signal:AbortSignal.timeout(120000),credentials:"omit"});}
  catch(error){if(i===attempts-1)throw error;console.warn("Publisher connection failed; retry",i+1,String(error));await delay(2000*2**i);continue;}
  if(response.ok)return response;
  const status=response.status;
  const retryable=status===429||status>=500||(status===403&&(response.headers.get("x-ratelimit-remaining")==="0"||response.headers.has("retry-after")));
  if(!retryable||i===attempts-1)throw Error("Publisher HTTP "+status+": "+url);
  await response.body?.cancel();
  console.warn("Publisher HTTP",status,"retry",i+1);
  await delay(Math.min(30000,Math.max(2000*2**i,1000*(Number(response.headers.get("retry-after"))||0))));
 }
 throw Error("Publisher fetch exhausted");
}
