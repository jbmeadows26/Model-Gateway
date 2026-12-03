import {allowedGatewayOrigin} from "../../backend/gateway-origin.mjs";
import {recordOutcome} from "../../backend/operational-metrics.mjs";
import {configurationStatus} from "../../backend/account-policy.mjs";
import {neon} from "@neondatabase/serverless";
import {makeHandler} from "../../backend/gateway.mjs";
import {makeNeonStore} from "../../backend/neon-store.mjs";
export const config={maxDuration:60};
export default {async fetch(req){
 const fail=()=>Response.json({error:"backend_unavailable"},{status:503,headers:{"Cache-Control":"no-store"}});
 try{
  const url=new URL(req.url);
  if(!allowedGatewayOrigin(process.env.GATEWAY_ORIGIN,url.origin)||!process.env.DATABASE_URL)return fail();
  const store=makeNeonStore(neon(process.env.DATABASE_URL));
  if(url.pathname==="/api/gateway/health"&&req.method==="GET"){
   // This reports configuration presence, not provider integration.
   const db=await store.check();
   return Response.json({status:db?"available":"unavailable",storage:db?"available":"unavailable",...configurationStatus(process.env),inferencePilotEnabled:process.env.GATEWAY_DIRECT_PILOT==="true"},{status:db?200:503,headers:{"Cache-Control":"no-store"}});
  }
  if(req.method==="POST"&&url.pathname==="/api/gateway/bug-report"&&[url.origin,"https://jbmeadows26.github.io"].includes(req.headers.get("origin"))){await store.cleanup();}
  if(req.method==="GET"&&url.pathname==="/api/gateway/login"){
   // Global hourly login budget; slots are atomic across instances.
   const hour=Math.floor(Date.now()/3600000);let allowed=false;
   for(let i=0;i<30;i++)if(await store.create("login-rate/"+hour+"/"+i,{expires:(hour+1)*3600000})){allowed=true;break;}
   if(!allowed)return Response.json({error:"gateway_rate_limit"},{status:429,headers:{"Cache-Control":"no-store"}});
   await store.cleanup();
  }
  const response=await makeHandler({store,env:process.env})(req);
  await recordOutcome({env:process.env,store,path:url.pathname.slice("/api/gateway/".length),status:response.status});
  return response;
 }catch{return fail();}
}};
