// Sanitized, deterministic handoff. Never consume issue text, PR titles,
// logs, prompts, credentials or arbitrary check output as instructions.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const shaPattern=/^[a-f0-9]{40}$/;
const checksAllowed=new Set(["build","browser","contracts","hosted","verify","deploy","policy","observe","recover","handoff"]);
const statuses=new Set(["queued","in_progress","completed","waiting","requested","pending"]);
const conclusions=new Set(["success","failure","cancelled","timed_out","action_required","neutral","skipped","stale","startup_failure"]);
export const marker="<!-- gateway-readiness-handoff:v1 -->";
export function normalizeChecks(checks){
 if(!Array.isArray(checks))return [];
 return checks.filter(c=>checksAllowed.has(c?.name)&&statuses.has(c.status)).slice(0,100).map(c=>({name:c.name,status:c.status,conclusion:conclusions.has(c.conclusion)?c.conclusion:null})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
export function renderHandoff({sha,mainChecks,pulls,hosted}){
 if(!shaPattern.test(sha||""))throw Error("Invalid release SHA");
 const main=normalizeChecks(mainChecks);
 const rows=(Array.isArray(pulls)?pulls:[]).filter(p=>Number.isSafeInteger(p?.number)&&p.number>0&&shaPattern.test(p.sha||"")).slice(0,20).sort((a,b)=>a.number-b.number).map(p=>({number:p.number,sha:p.sha,draft:p.draft===true,checks:normalizeChecks(p.checks)}));
 const observation=hosted?.schema==="gateway.hosted-observation.v1"&&hosted.commit===sha;
 const release=observation?(hosted.releaseVerified===true?"verified":"failed"):"unavailable";
 const security=observation?(hosted.security?.passed===true?"passed":"not verified"):"unavailable";
 const failed=c=>["failure","cancelled","timed_out","action_required","startup_failure","stale"].includes(c.conclusion);
 const summary=[marker,"### Automated release handoff","Main: `"+sha+"`","Hosted release: "+release+"; unauthenticated security: "+security+".","No provider inference or billing certification is performed by this monitor.","","**Main checks**",...main.map(c=>"- "+c.name+": "+c.status+" / "+(c.conclusion||"pending")),"","**Open PR checks (bounded snapshot)**",...rows.flatMap(p=>["- #"+p.number+" `"+p.sha+"`"+(p.draft?" (draft)":""),...p.checks.map(c=>"  - "+c.name+": "+c.status+" / "+(c.conclusion||"pending"))]),"","**Next actions**"];
 if(release!=="verified"||security!=="passed")summary.push("- Investigate hosted evidence on the exact main commit; never redeploy blindly.");
 for(const c of main.filter(failed))summary.push("- Inspect main "+c.name+" failure; preserve checks and release gates.");
 for(const p of rows){if(p.checks.some(failed))summary.push("- Repair failing checks on existing PR #"+p.number+" at its current head, rather than opening a duplicate.");else if(p.checks.length&&p.checks.every(c=>c.status==="completed"&&["success","skipped","neutral"].includes(c.conclusion))&&!p.draft)summary.push("- Review exact-head checks and substantive changes for PR #"+p.number+" before requesting owner merge.");}
 summary.push("- Continue independent Copilot delegated-access, ChatGPT/Codex, and licensed on-device eligibility work without waiting for Gemini consent. No new spending or unapproved inference.");
 return summary.join("\n");
}
export function commentDecision(comments,body){
 const owned=(Array.isArray(comments)?comments:[]).filter(c=>c?.user?.login==="github-actions[bot]"&&c?.user?.type==="Bot"&&typeof c.body==="string"&&c.body.startsWith(marker)&&Number.isSafeInteger(c.id)&&c.id>0).sort((a,b)=>a.id-b.id);
 if(owned.length>1)return {action:"duplicate-blocked"};
 if(!owned.length)return {action:"create"};
 return owned[0].body===body?{action:"unchanged"}:{action:"update",id:owned[0].id};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [snapshot,report,comments]=process.argv.slice(2);
 const input=JSON.parse(readFileSync(snapshot,"utf8"));
 let hosted=null;try{hosted=JSON.parse(readFileSync(report,"utf8"));}catch{}
 const body=renderHandoff({...input,hosted});
 const decision=commentDecision(JSON.parse(readFileSync(comments,"utf8")),body);
 console.log(JSON.stringify({...decision,body}));
}
