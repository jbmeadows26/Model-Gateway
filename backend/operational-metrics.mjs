// Optional bounded HTTP outcome counts. No request content or identifiers.
const HOUR=3600000,CAP=200;
const groups={identity:["session","login","callback","logout"],catalog:["catalog"],text:["native/models","native/infer","infer","native/development/gemini"],media:["native/media","native/media/start","native/media/status"],workflow:["native/workflow/capabilities","native/workflow/start","native/workflow/status","native/workflow/advance","native/workflow/cancel","native/workflow/delete"],project:["native/project/list","native/project/read","native/project/put","native/project/remove","native/project/delete"],account:["native/account"],report:["bug-report"]};
const outcomes=["success","client-error","rate-limited","server-error"];
const key=(h,g,o)=>"operations/v1/"+h+"/"+g+"/"+o;
export function classifyOutcome(path,status){
 const group=Object.keys(groups).find(g=>groups[g].includes(path));
 if(!group||!Number.isInteger(status)||status<200||status>599)return null;
 return {group,outcome:status<400?"success":status===429?"rate-limited":status<500?"client-error":"server-error"};
}
export async function recordOutcome({env,store,path,status,clock=Date.now}){
 if(env.GATEWAY_OPERATIONAL_METRICS_ENABLED!=="true")return false;
 const c=classifyOutcome(path,status);if(!c||typeof store?.consume!=="function")return false;
 const h=Math.floor(clock()/HOUR);
 try{return await store.consume(key(h,c.group,c.outcome),CAP,(h+25)*HOUR);}catch{return false;}
}
export async function summarizeOperationalHour({store,hour,clock=Date.now}){
 const current=Math.floor(clock()/HOUR);
 if(!Number.isSafeInteger(hour)||hour<current-24||hour>=current||typeof store?.read!=="function")throw Error("Complete retained UTC hour required");
 const rows=[];
 for(const group of Object.keys(groups)){
  const counts={};let capped=false,available=true;
  for(const outcome of outcomes){
   try{const row=await store.read(key(hour,group,outcome)),count=row?.count??0;
    if(!Number.isSafeInteger(count)||count<0||count>CAP)throw Error();
    counts[outcome]=count;if(count===CAP)capped=true;
   }catch{counts[outcome]=null;available=false;}
  }
  rows.push({group,counts,capped,available});
 }
 return {schema:"gateway.operational-hour.v1",hour:new Date(hour*HOUR).toISOString(),rows,capPerOutcome:CAP,coverageVerified:false,uniqueUsers:null,errorRate:null,scope:"Observed HTTP outcomes only. Zero means no stored count, not proven absence. Capped buckets, disabled collection and storage failures prevent complete coverage."};
}
