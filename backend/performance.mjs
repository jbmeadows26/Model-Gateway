// Content-free operational evidence, not a quality or billing certification.
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=1e9?x:null;
const routeId=x=>typeof x==="string"&&x.length<=240&&/^[A-Za-z0-9][A-Za-z0-9_.:/@-]*$/.test(x);
export function summarizeAttempts(attempts,{planned=null}={}){
 if(!Array.isArray(attempts)||attempts.length>1000||!(planned===null||Number.isSafeInteger(planned)&&planned>=attempts.length&&planned<=1000))throw Error("Invalid attempt sample");
 const byModel=new Map();
 for(const a of attempts){
  if(!a||!routeId(a.model)||!["answered","incomplete","unavailable","uncertain"].includes(a.status))throw Error("Invalid attempt");
  const x=byModel.get(a.model)||{model:a.model,attempts:0,answered:0,incomplete:0,unavailable:0,uncertain:0,durationSamples:0,durationTotalMs:0,inputTokenSamples:0,reportedInputTokens:0,outputTokenSamples:0,reportedOutputTokens:0};
  x.attempts++;x[a.status]++;
  const d=count(a.durationMs),i=count(a.usage?.input),o=count(a.usage?.output);
  if(d!==null){x.durationSamples++;x.durationTotalMs+=d;}
  if(i!==null){x.inputTokenSamples++;x.reportedInputTokens+=i;}
  if(o!==null){x.outputTokenSamples++;x.reportedOutputTokens+=o;}
  byModel.set(a.model,x);
 }
 const models=[...byModel.values()].sort((a,b)=>a.model.localeCompare(b.model)).map(x=>({...x,meanDurationMs:x.durationSamples?Math.round(x.durationTotalMs/x.durationSamples):null,reportedInputTokens:x.inputTokenSamples?x.reportedInputTokens:null,reportedOutputTokens:x.outputTokenSamples?x.reportedOutputTokens:null}));
 return {schema:"gateway.performance.v1",planned,observedAttempts:attempts.length,unobservedAttempts:planned===null?null:planned-attempts.length,models,actualCost:null,costPerVerifiedTask:null,qualityVerified:false,billingVerified:false,limitations:"Observed request/stage outcomes; missing usage and unresolved attempts are not zero. A response is not a verified task."};
}
export function hostedPerformance(state){
 const attempts=[...(state.retryHistory??[]),...state.stages].filter(s=>["responses-received","incomplete","uncertain","blocked-provider"].includes(s.status)).map(s=>({model:s.model,status:s.status==="responses-received"?"answered":s.status==="blocked-provider"?"unavailable":s.status,durationMs:s.durationMs,usage:s.usage}));
 return summarizeAttempts(attempts,{planned:state.attempts});
}
