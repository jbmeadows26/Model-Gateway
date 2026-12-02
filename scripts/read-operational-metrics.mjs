import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {summarizeOperationalHour} from "../backend/operational-metrics.mjs";
async function main(){
 if(process.env.CI||process.env.GITHUB_ACTIONS||process.env.GATEWAY_PUBLIC_ARTIFACT==="1"||!process.env.DATABASE_URL)throw Error();
 const raw=process.argv[2],ms=Date.parse(raw);
 if(!Number.isFinite(ms)||new Date(ms).toISOString()!==raw||ms%3600000)throw Error();
 const {neon}=await import("@neondatabase/serverless"),{makeNeonStore}=await import("../backend/neon-store.mjs");
 const store=makeNeonStore(neon(process.env.DATABASE_URL));if(!await store.check())throw Error();
 console.log(JSON.stringify(await summarizeOperationalHour({store,hour:ms/3600000}),null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error("Operational report unavailable; use authorized storage and a complete retained UTC hour.");process.exitCode=1;});
