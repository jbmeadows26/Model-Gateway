// Apply a reviewed patch to a new local branch and optionally push ONLY that new
// branch to the explicitly matched existing GitHub/GitLab/Bitbucket origin.
// No generated code, tests, hooks or model instructions are executed.
import {spawnSync} from "node:child_process";
import {readFileSync,statSync} from "node:fs";
import {createHash} from "node:crypto";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const hash=x=>createHash("sha256").update(x).digest("hex");
const basePattern=/^[a-f0-9]{40}$/;
const branchPattern=/^gateway\/review-[A-Za-z0-9-]{1,80}$/;
const safePath=p=>/^(?:src|lib|app|site|backend|tests?|scripts|marketing|api|netlify|docs)\/[A-Za-z0-9_./-]+$/.test(p)||["README.md","upstream-release.json"].includes(p);
function checkPath(p){return safePath(p)&&p.split("/").every(s=>s&&!s.startsWith(".")&&s!==".git")&&!/(?:^|\/)(?:node_modules|vendor|credentials|secrets)(?:\/|$)/i.test(p);}
export function normalizeDestination(url){
 if(typeof url!=="string")return null;
 const m=url.match(/^(?:https:\/\/|git@)(github\.com|gitlab\.com|bitbucket\.org)(?:\/|:)([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+?)(?:\.git)?\/?$/);
 if(!m||m[2].split("/").some(p=>p==="."||p===".."||!p))return null;
 return m[1]+"/"+m[2].replace(/\.git$/,"");
}
function git(repo,args,input){
 const out=spawnSync("git",["-C",repo,"-c","core.hooksPath=/dev/null","-c","commit.gpgsign=false",...args],{input,encoding:"utf8",timeout:45000,maxBuffer:4*1024*1024,env:{...process.env,GIT_TERMINAL_PROMPT:"0"}});
 if(out.error||out.status!==0)throw Error("Git operation failed: "+args[0]);
 return out.stdout;
}
export function deliverReviewedPatch({repository,patchPath,baseSha,patchSha,branch,destination,push=false,approved=false}){
 if(approved!==true||!basePattern.test(baseSha||"")||!/^[a-f0-9]{64}$/.test(patchSha||"")||!branchPattern.test(branch||""))throw Error("Exact base, patch digest, new review branch and explicit approval required");
 const repo=resolve(repository),path=resolve(patchPath);
 if(statSync(path).size>2097152)throw Error("Patch exceeds limit");
 const patch=readFileSync(path);
 if(hash(patch)!==patchSha||patch.includes(0)||!patch.toString("utf8").startsWith("diff --git "))throw Error("Patch digest or format invalid");
 const origin=git(repo,["remote","get-url","--push","--all","origin"]).trim().split(/\r?\n/);
 const matched=origin.length===1?normalizeDestination(origin[0]):null;
 // Local fixture repositories may prepare a branch without pushing; network delivery always requires exact destination.
 if(push&&(!matched||destination!==matched))throw Error("Configured origin differs from approved destination");
 if(git(repo,["rev-parse","HEAD"]).trim()!==baseSha||git(repo,["status","--porcelain=v1","--untracked-files=all"]).trim())throw Error("Clean checkout at exact base required");
 const original=git(repo,["symbolic-ref","--quiet","--short","HEAD"]).trim();
 git(repo,["check-ref-format","--branch",branch]);
 git(repo,["apply","--check","--index","--whitespace=error","-"],patch);
 git(repo,["switch","-c",branch]);
 let committed=false;
 try{
  git(repo,["apply","--index","--whitespace=error","-"],patch);
  const paths=git(repo,["diff","--cached","--name-only","--no-renames","-z"]).split("\0").filter(Boolean);
  if(!paths.length||paths.length>200||paths.some(p=>!checkPath(p)))throw Error("Patch includes unapproved paths");
  const raw=git(repo,["diff","--cached","--raw","--no-renames","-z"]).split("\0").filter(Boolean);
  // No symlinks, submodules, executable files or mode changes.
  for(let i=0;i<raw.length;i+=2){
   const m=raw[i].match(/^:(\d{6}) (\d{6}) [a-f0-9]+ [a-f0-9]+ [AMD]$/);
   if(!m||![m[1],m[2]].every(x=>["000000","100644"].includes(x)))throw Error("Unsupported file type or mode");
  }
  git(repo,["diff","--cached","--check"]);
  git(repo,["commit","-m","Apply reviewed Gateway patch "+patchSha.slice(0,12)]);
  committed=true;const commit=git(repo,["rev-parse","HEAD"]).trim();
  if(push){
   // An empty lease permits only creation of a previously nonexistent remote ref.
   git(repo,["push","--force-with-lease=refs/heads/"+branch+":","origin","HEAD:refs/heads/"+branch]);
   const remote=git(repo,["ls-remote","--heads","origin","refs/heads/"+branch]).trim().split(/\s+/)[0];
   if(remote!==commit)throw Error("Remote commit verification failed");
  }
  return {schema:"gateway.reviewed-patch-delivery.v1",baseSha,patchSha,commit,branch,destination:matched,files:paths,validation:"git-apply-and-whitespace-checked",delivery:push?"remote-branch-verified":"local-branch-created",buildTests:"not-executed",merge:"not-requested"};
 }catch(e){
  if(!committed){git(repo,["reset","--hard",baseSha]);git(repo,["switch",original]);git(repo,["branch","-D",branch]);}
  throw e;
 }
}
function main(){
 const [repository,patchPath,baseSha,patchSha,branch,destination,action,confirmation]=process.argv.slice(2);
 if(!["prepare","push"].includes(action)||confirmation!=="APPROVE_REVIEWED_PATCH")throw Error("Usage: node scripts/apply-reviewed-patch.mjs repo patch baseSha patchSha gateway/review-name host/owner/repo prepare|push APPROVE_REVIEWED_PATCH");
 console.log(JSON.stringify(deliverReviewedPatch({repository,patchPath,baseSha,patchSha,branch,destination,push:action==="push",approved:true}),null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main();
