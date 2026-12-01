import {discoverRegistry,PROVIDERS} from "../backend/model-registry.mjs";
// CI always uses public catalogs. An operator may explicitly opt into read-only
// account-specific listing from a private machine; do not publish those reports.
const args=process.argv.slice(2);
if(args.some(a=>a!=="--authorized-catalogs"))throw Error("Unknown argument");
const credentials={};
if(args.includes("--authorized-catalogs")){
  if(process.env.CI)throw Error("Account-specific discovery is disabled in CI");
  for(const [p,spec] of Object.entries(PROVIDERS))if(spec.env&&process.env[spec.env])credentials[p]=process.env[spec.env];
}
const report=await discoverRegistry({credentials});
console.log(JSON.stringify(report,null,2));
if(report.sources.some(s=>s.status!=="authorization-required"&&s.status!=="listed-not-inference-tested"))process.exitCode=1;
