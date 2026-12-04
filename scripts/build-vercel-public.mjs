import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const marketing = path.join(root, 'marketing');
const workspace = path.join(root, 'site/fact-check');
const output = path.join(root, 'vercel-public');
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', GATEWAY_MARKETING_BASE_PATH: '', GATEWAY_COMBINED_MARKETING: '1' };

if (process.env.GATEWAY_SKIP_INSTALL !== '1') {
  execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: marketing, env, stdio: 'inherit' });
}
execFileSync('npm', ['run', 'build'], { cwd: marketing, env, stdio: 'inherit' });
const exported = path.join(marketing, 'out');
assert(existsSync(path.join(exported, 'index.html')), 'Marketing export missing');
const html = readFileSync(path.join(exported, 'index.html'), 'utf8');
assert(html.includes('/_next/') && !html.includes('/marketing/_next/'), 'Marketing assets must use root paths');
assert(html.includes('href="/workspace"'), 'Combined marketing CTA must stay on this origin');
assert(html.includes('whole picture.'), 'Marketing homepage missing');
assert(!existsSync(path.join(workspace, 'workspace.html')), 'Workspace entry collision');

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
cpSync(workspace, output, { recursive: true });
renameSync(path.join(output, 'index.html'), path.join(output, 'workspace.html'));
// Root is the actual marketing document; never depend on rewrite precedence or a redirect.
for (const entry of readdirSync(exported)) {
  const target = path.join(output, entry);
  assert(!existsSync(target), 'Marketing/workspace asset collision: '+entry);
  cpSync(path.join(exported, entry), target, {recursive:true, force:false, errorOnExist:true});
}
function compare(source, target) {
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const a = path.join(source, entry.name), b = path.join(target, source===workspace&&entry.name==='index.html'?'workspace.html':entry.name);
    if (entry.isDirectory()) compare(a, b);
    else if (entry.isFile()) assert(readFileSync(a).equals(readFileSync(b)), 'Workspace asset modified: '+entry.name);
    else throw new Error('Unexpected workspace entry: '+entry.name);
  }
}
compare(workspace, output);
console.log('Marketing export staged at /; workspace at /workspace, original workspace assets byte-identical.');

// Explicit opt-in for isolated integration previews only; production remains unchanged.
if (process.env.GATEWAY_LOCAL_LAB_PREVIEW === '1') {
  execFileSync(process.execPath, [path.join(root, 'scripts/build-local-lab.mjs')], {cwd:root, env, stdio:'inherit'});
  const target=path.join(output,'local-lab');
  assert(!existsSync(target),'Local lab asset collision');
  cpSync(path.join(root,'.local-lab-build'),target,{recursive:true,force:false,errorOnExist:true});
  assert(existsSync(path.join(target,'manifest.json')),'Local runtime manifest missing');
  const entry=path.join(output,'workspace.html');
  const workspaceHtml=readFileSync(entry,'utf8');
  const anchor='<p id="workspace-subtitle"';
  assert(workspaceHtml.includes(anchor),'Workspace integration anchor missing');
  writeFileSync(entry,workspaceHtml.replace(anchor,'<p class="note"><a href="/local-lab/">Install or manage private on-device AI</a></p>'+anchor));
  const bridge=path.join(output,'local-workspace.mjs');
  writeFileSync(bridge,`export function mountPrivateWorkspace({begin,complete,fail}){\nconst button=document.createElement("button");
button.type="button";button.id="private-model-run";button.textContent="Run installed private model";
const prompt=document.getElementById("prompt");
const result=document.createElement("pre");result.id="private-model-result";result.dataset.state="idle";result.setAttribute("aria-live","polite");
const cancel=document.createElement("button");cancel.type="button";cancel.id="private-model-cancel";cancel.textContent="Cancel private run";cancel.disabled=true;
let worker,sequence=0;
button.onclick=async()=>{
 if(worker||button.disabled)return;
 const task=prompt.value.trim();if(!task||task.length>2000){result.textContent="Enter a task of 1–2000 characters.";return;}
 if(!begin(task)){result.textContent="Another task is active.";return;}\n button.disabled=true;cancel.disabled=false;const run=++sequence;result.dataset.state="verifying";result.textContent="Verifying installed model…";
 try{
 const response=await (await caches.open("eg-local-shell-v1")).match(new URL("/local-lab/manifest.json",location.origin).href);
 if(!response?.ok)throw Error("Install the private model first.");
 const m=await response.json();
 if(m.model!=="HuggingFaceTB/SmolLM2-135M-Instruct"||m.revision!=="12fd25f77366fa6b3b4b768ec3050bf629380bac"||m.runtime!=="3.8.1"||m.files.length!==6)throw Error("Unexpected private runtime manifest.");
 const cache=await caches.open("eg-local-model-v1-smollm2");
 for(const f of m.files){
 if(run!==sequence)return;
 const entry=await cache.match(new URL("/local-lab/models/"+m.model+"/"+f.path,location.origin).href);
 if(!entry)throw Error("Install the private model first.");
 const bytes=await entry.arrayBuffer();
 const data=f.kind==="git-sha1"?await new Blob([new TextEncoder().encode("blob "+bytes.byteLength+"\\0"),bytes]).arrayBuffer():bytes;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest(f.kind==="git-sha1"?"SHA-1":"SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
 if(bytes.byteLength!==f.size||hash!==f.hash)throw Error("Stored model integrity failed. Reinstall it.");
 }
 if(run!==sequence)return;
 worker=new Worker("/local-lab/worker.mjs",{type:"module"});
 cancel.disabled=false;
 const finish=()=>{worker?.terminate();worker=null;button.disabled=false;cancel.disabled=true;};
 worker.onmessage=({data})=>{if(run!==sequence)return;if(data.type==="progress"){result.dataset.state="running";result.textContent=data.message;return;}\n if(data.type==="result"&&typeof data.answer==="string"&&data.answer.trim()){\n  try{complete(task,data.answer,m);result.dataset.state="complete";result.textContent=data.answer;}catch(e){result.dataset.state="error";result.textContent="Private report could not be created.";fail(result.textContent);}\n }else{result.dataset.state="error";result.textContent=data.message||"Private execution failed.";fail(result.textContent);}\n finish();};
 worker.onerror=()=>{if(run!==sequence)return;result.dataset.state="error";result.textContent="Private runtime failed.";fail(result.textContent);finish();};
 result.dataset.state="running";result.textContent="Running on device…";worker.postMessage({prompt:task});
 }catch(e){if(run!==sequence)return;result.dataset.state="error";result.textContent=e.message;fail(result.textContent);worker?.terminate();worker=null;button.disabled=false;cancel.disabled=true;}
};
cancel.onclick=()=>{sequence++;worker?.terminate();worker=null;button.disabled=false;cancel.disabled=true;result.dataset.state="cancelled";result.textContent="Private execution cancelled.";fail(result.textContent);};
document.getElementById("prompt").after(button,cancel,result);\n}\n`);
  // Wire the preview-only bridge directly to the existing report state and export handler.
  // No DOM event can masquerade as a worker response; the production app remains untouched.
  const appEntry=path.join(output,'app.mjs');
  assert(existsSync(appEntry),'Workspace report module missing');
  writeFileSync(appEntry,readFileSync(appEntry,'utf8')+`
import {mountPrivateWorkspace} from "./local-workspace.mjs";
let privateStartedAt=null;
mountPrivateWorkspace({
 begin(task){
  if(busy||durableBusy||authPending)return false;
  busy=true;privateStartedAt=new Date().toISOString();report=null;original=null;
  $("results").replaceChildren();$("results").hidden=true;$("empty-state").hidden=false;
  $("export").disabled=true;$("progress").textContent="Running installed model privately…";authUI();
  return true;
 },
 complete(task,answer,manifest){
  const model=manifest.model;
  const response={requestedModel:model,model,provider:"on-device",revision:manifest.revision,runtime:manifest.runtime,status:"answered",answer,costBasis:"Local CPU/WASM inference; no hosted inference request."};
  report={schema:"ea.fact-check.v1",mode:"answer",prompt:task,models:[model],answers:[response],sourceStatus:"not-requested",createdAt:privateStartedAt,completedAt:new Date().toISOString()};
  original={prompt:task,model,answer};
  render(report);$("export").textContent="Download results";$("progress").textContent="On-device response complete · no hosted inference";
  busy=false;privateStartedAt=null;authUI();updateMobileExecution();
 },
 fail(message){
  report=null;original=null;$("export").disabled=true;
  showTaskError(message);busy=false;privateStartedAt=null;authUI();updateMobileExecution();
 }
});
`);
  const previewHtml=readFileSync(entry,'utf8');
  assert(previewHtml.includes('</body>'),'Workspace script anchor missing');
  writeFileSync(entry,previewHtml.replace('</body>','<script type="module" src="/local-workspace.mjs"></script></body>'));
  console.log('Isolated local model lab staged at /local-lab/; no hosted inference activation.');
}
