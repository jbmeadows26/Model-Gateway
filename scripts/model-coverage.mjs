import {discoverRegistry,PROVIDERS} from "../backend/model-registry.mjs";
// CI always uses public catalogs. An operator may explicitly opt into read-only
// account-specific listing from a private machine; do not publish those reports.
const args=process.argv.slice(2);
if(args.some(a=>a!=="--authorized-catalogs"))throw Error("Unknown argument");
const credentials={},workspaces={};
if(args.includes("--authorized-catalogs")){
  if(process.env.CI||process.env.GITHUB_ACTIONS)throw Error("Account-specific discovery is disabled in CI");
  if(process.env.ALIBABA_WORKSPACE)workspaces.alibaba=process.env.ALIBABA_WORKSPACE;
  for(const [p,spec] of Object.entries(PROVIDERS))if(spec.env&&process.env[spec.env])credentials[p]=process.env[spec.env];
}
const report=await discoverRegistry({credentials,workspaces});
console.log(JSON.stringify(report,null,2));
if(report.sources.some(s=>s.status!=="authorization-required"&&s.status!=="listed-not-inference-tested"))process.exitCode=1;
