import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const marketing = path.join(root, 'marketing');
const workspace = path.join(root, 'site/fact-check');
const output = path.join(root, 'vercel-public');
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', GATEWAY_MARKETING_BASE_PATH: '', GATEWAY_COMBINED_MARKETING: '1', EG_PRIVATE_LICENSE_MAPS: '1' };

if (process.env.GATEWAY_SKIP_INSTALL !== '1') {
  execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: marketing, env, stdio: 'inherit' });
}
execFileSync('npm', ['run', 'build'], { cwd: marketing, env, stdio: 'inherit' });
const exported = path.join(marketing, 'out');
if (env.EG_PRIVATE_LICENSE_MAPS === '1') {
  // Capture source identifiers from every exact generated export and remove maps
  // before copying anything to the served output. No source contents published.
  execFileSync(process.execPath, [path.join(root, 'scripts/collect-private-bundle-mapping.mjs')], {cwd:root, env, stdio:'inherit'});
}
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

// Deliver the reviewed framework notice package in the ordinary static release as well.
// Local models and their routes remain isolated behind the existing explicit preview flag.
if (process.env.GATEWAY_LOCAL_LAB_PREVIEW !== '1') {
  execFileSync(process.execPath, [path.join(root, 'scripts/package-product-notices.mjs')], {cwd:root, env, stdio:'inherit'});
  const entry=path.join(output,'workspace.html');
  const text=readFileSync(entry,'utf8');
  const anchor='<p id="workspace-subtitle"';
  assert(text.includes(anchor),'Notice link anchor missing');
  writeFileSync(entry,text.replace(anchor,'<p class="note"><a href="/third-party-notices/index.html">Third-party notices</a></p>'+anchor));
}

// Explicit opt-in for isolated integration previews only; production remains unchanged.
if (process.env.GATEWAY_LOCAL_LAB_PREVIEW === '1') {
  execFileSync(process.execPath, [path.join(root, 'scripts/build-local-lab.mjs')], {cwd:root, env, stdio:'inherit'});
  // Deliver exact publisher notices in every isolated local-runtime package.
  // This does not approve redistribution or enable local inference in production.
  execFileSync(process.execPath, [path.join(root, 'scripts/collect-local-license-evidence.mjs')], {cwd:root, env, stdio:'inherit'});
  execFileSync(process.execPath, [path.join(root, 'scripts/package-local-notices.mjs')], {cwd:root, env, stdio:'inherit'});
  const target=path.join(output,'local-lab');
  assert(!existsSync(target),'Local lab asset collision');
  cpSync(path.join(root,'.local-lab-build'),target,{recursive:true,force:false,errorOnExist:true});
  assert(existsSync(path.join(target,'manifest.json')),'Local runtime manifest missing');
  // A second exact checkpoint is staged only in the explicit engineering
  // qualification build. No model weights are bundled; no licensing approval.
  const coderPreview=process.env.GATEWAY_LOCAL_CODER_PREVIEW==='1';
  const coderTarget=path.join(output,'local-coder');
  if(coderPreview){
    const {stageCoderPreview}=await import('./stage-private-coder-preview.mjs');
    await stageCoderPreview(target,coderTarget);
  }
  const entry=path.join(output,'workspace.html');
  const originalWorkspaceHtml=readFileSync(entry,'utf8');
  const workspaceHtml=coderPreview?originalWorkspaceHtml.replace('id="private-portfolio"','id="private-portfolio" data-coder-preview="true"'):originalWorkspaceHtml;
  const anchor='<p id="workspace-subtitle"';
  assert(workspaceHtml.includes(anchor),'Workspace integration anchor missing');
  writeFileSync(entry,workspaceHtml.replace(anchor,'<p class="note"><a href="/local-lab/">Install or manage private on-device AI</a></p>'+anchor));
  // Keep the preview's real workspace app offline-aware without changing the production source
  // or another active workstream's files. Fail the build if the integration anchors drift.
  const appEntry=path.join(output,'app.mjs');
  const appSource=readFileSync(appEntry,'utf8');
  const identityAnchor='async function refreshGatewayIdentity(){\n if(!hostedRuntime)return;';
  const catalogAnchor='async function refreshCatalog(){\n if(busy||authPending)return;';
  assert(appSource.includes(identityAnchor)&&appSource.includes(catalogAnchor),'Offline workspace network guards require review');
  const offlineIdentity='async function refreshGatewayIdentity(){\n if(!hostedRuntime)return;\n if(navigator.onLine===false){gatewaySignedIn=false;gatewayIdentityState="unavailable";nativeAccount=false;nativeRows=[];clearMedia();clearDurable();authUI();return;}';
  const offlineCatalog='async function refreshCatalog(){\n if(busy||authPending)return;\n if(navigator.onLine===false){++discovery;independentState="unavailable";nativeRows=[];nativeAccount=false;renderCatalog([]);showStates({openrouter:"unavailable"});$("inventory-total").textContent="Offline";$("catalog-status").textContent="Offline — installed private models remain available."; $("load").disabled=false;return;}';
  const filterAnchor='function filter(){';
  assert(appSource.includes(filterAnchor),'Offline catalog filter requires review');
  const offlineFilter='function filter(){\n if(navigator.onLine===false){$("catalog-status").textContent="Offline — installed private models remain available.";return;}';
  // Isolated local previews must not fall back to the production catalog, including during initial refresh.
  const independentAnchor='async function independentCatalog(){';
  assert(appSource.includes(independentAnchor),'Private catalog guard requires review');
  const privateCatalog=independentAnchor+'\n if(!hostedRuntime||navigator.onLine===false)throw Error("Catalog unavailable in isolated private preview");';
  writeFileSync(appEntry,appSource.replace(identityAnchor,offlineIdentity).replace(catalogAnchor,offlineCatalog).replace(filterAnchor,offlineFilter).replace(independentAnchor,privateCatalog));
  const bridge=path.join(output,'local-workspace.mjs');
  writeFileSync(bridge,`import {localPreviewSpec} from "./private-portfolio.mjs";\nexport function mountPrivateWorkspace({begin,complete,fail}){\nconst button=document.createElement("button");
button.type="button";button.id="private-model-run";button.textContent="Run installed private model";
const prompt=document.getElementById("prompt");
const result=document.createElement("pre");result.id="private-model-result";result.dataset.state="idle";result.setAttribute("aria-live","polite");
const cancel=document.createElement("button");cancel.type="button";cancel.id="private-model-cancel";cancel.textContent="Cancel private run";cancel.disabled=true;
let worker,sequence=0;
// Preview-only service worker; caches public shell assets, never account or API responses.
if(navigator.onLine!==false&&navigator.serviceWorker)navigator.serviceWorker.register("/workspace-offline-sw.js",{scope:"/"}).catch(error=>console.warn("Offline workspace preparation failed",error));
button.onclick=async()=>{
 if(worker||button.disabled)return;
 const task=prompt.value.trim();if(!task||task.length>2000){result.textContent="Enter a task of 1–2000 characters.";return;}
 if(!begin(task)){result.textContent="Another task is active.";return;}\n button.disabled=true;cancel.disabled=false;const run=++sequence;result.dataset.state="verifying";result.textContent="Verifying installed model…";
 try{
 const root=document.getElementById("private-portfolio");const spec=localPreviewSpec(root.dataset.activePrivateModel||"general",root.dataset.coderPreview==="true");\n if(spec.key==="coding"&&(matchMedia("(pointer: coarse)").matches||(navigator.deviceMemory&&navigator.deviceMemory<4)))throw Error("Coding preview requires a desktop-class browser.");\n const response=await (await caches.open(spec.shell)).match(new URL(spec.scope+"manifest.json",location.origin).href);
 if(!response?.ok)throw Error("Install the private model first.");
 const m=await response.json();
 const names=["config.json","generation_config.json","tokenizer.json","tokenizer_config.json","special_tokens_map.json","onnx/model_quantized.onnx"];
 if(m.model!==spec.model.id||m.revision!==spec.model.revision||m.runtime!=="3.8.1"||m.license!==spec.license||!Array.isArray(m.files)||m.files.length!==names.length||names.some(n=>m.files.filter(f=>f.path===n).length!==1)||!m.files.some(f=>f.path==="onnx/model_quantized.onnx"&&f.hash===spec.weight&&f.kind==="sha256"))throw Error("Unexpected private runtime manifest.");
 await import("/local-lab/security-integrity.js");
 const cache=await caches.open(spec.cache);
 for(const f of m.files){
 if(run!==sequence)return;
 let entry;try{entry=await globalThis.egModelIntegrity.storedArtifact(cache,new URL(spec.scope+"models/"+m.model+"/"+f.path,location.origin).href,f.size);}catch{throw Error("Stored model integrity failed. Reinstall it.");}
 if(!entry)throw Error("Install the private model first.");
 const bytes=await entry.arrayBuffer();
 const data=f.kind==="git-sha1"?await new Blob([new TextEncoder().encode("blob "+bytes.byteLength+"\\0"),bytes]).arrayBuffer():bytes;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest(f.kind==="git-sha1"?"SHA-1":"SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
 if(bytes.byteLength!==f.size||hash!==f.hash)throw Error("Stored model integrity failed. Reinstall it.");
 }
 if(run!==sequence)return;
 worker=new Worker(spec.scope+"worker.mjs",{type:"module"});
 cancel.disabled=false;
 const finish=()=>{worker?.terminate();worker=null;button.disabled=false;cancel.disabled=true;};
 worker.onmessage=({data})=>{if(run!==sequence)return;if(data.type==="progress"){result.dataset.state="running";result.textContent=data.message;return;}\n if(data.type==="result"&&typeof data.answer==="string"&&data.answer.trim()){\n  try{complete(task,data.answer,m);result.dataset.state="complete";result.textContent=data.answer;}catch(e){result.dataset.state="error";result.textContent="Private report could not be created.";fail(result.textContent);}\n }else{result.dataset.state="error";result.textContent=data.message||"Private execution failed.";fail(result.textContent);}\n finish();};
 worker.onerror=()=>{if(run!==sequence)return;result.dataset.state="error";result.textContent="Private runtime failed.";fail(result.textContent);finish();};
 result.dataset.state="running";result.textContent="Running on device…";worker.postMessage({prompt:task});
 }catch(e){if(run!==sequence)return;result.dataset.state="error";result.textContent=e.message;fail(result.textContent);worker?.terminate();worker=null;button.disabled=false;cancel.disabled=true;}
};
cancel.onclick=()=>{sequence++;worker?.terminate();worker=null;button.disabled=false;cancel.disabled=true;result.dataset.state="cancelled";result.textContent="Private execution cancelled.";fail(result.textContent);};
document.getElementById("prompt").after(button,cancel,result);\n}\n`);
  // Include candidate framework notices only in the isolated local release.
  execFileSync(process.execPath, [path.join(root, 'scripts/package-product-notices.mjs')], {cwd:root, env, stdio:'inherit'});
  const noticeLink='<p class="note"><a href="/third-party-notices/index.html">Third-party notices</a></p>';
  const noticeEntry=readFileSync(entry,'utf8');
  assert(noticeEntry.includes(anchor),'Workspace notice anchor missing');
  writeFileSync(entry,noticeEntry.replace(anchor,noticeLink+anchor));
  // Wire the preview-only bridge directly to the existing report state and export handler.
  // No DOM event can masquerade as a worker response; the production app remains untouched.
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
  // Cache only the explicitly enumerated public workspace shell; no user data, API responses or marketing pages.
  const assets=['/workspace','/style.css?v=elephant-14','/app.mjs?v=elephant-marketing-entry-1','/engine.mjs','/orchestrator.mjs','/local-workspace.mjs','/private-portfolio.mjs','/private-portfolio-ui.mjs'];
  const manifest=JSON.parse(readFileSync(path.join(target,'manifest.json'),'utf8'));
  const labScopes={"/local-lab/":"eg-local-shell-v1"};
  if(coderPreview)labScopes["/local-coder/"]="eg-local-shell-v1-qwen-coder";
  const labAssets=Object.entries(labScopes).flatMap(([scope,shell])=>['worker.mjs','manifest.json','runtime-integrity.js','security-integrity.js','security-integrity.mjs',...manifest.runtimeFiles].map(f=>[scope+f,shell]));
  const hash=createHash('sha256');
  for(const url of [...assets,...labAssets.map(([url])=>url)]) {
    const file=url==='/workspace'?'workspace.html':url.slice(1).split('?')[0];
    hash.update(url);hash.update(readFileSync(path.join(output,file)));
  }
  const revision=hash.digest('hex').slice(0,24);
  writeFileSync(path.join(output,'workspace-offline-sw.js'),readFileSync(path.join(target,'runtime-integrity.js'),'utf8')+`\nconst cacheName="eg-workspace-shell-${revision}";
const workspaceAssets=new Set(${JSON.stringify(assets)}),labAssets=new Map(${JSON.stringify(labAssets)}),labScopes=${JSON.stringify(labScopes)};
const key=u=>u.pathname+u.search;
self.addEventListener("install",event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 await cache.addAll([...workspaceAssets].map(p=>new Request(p,{cache:"reload",credentials:"omit"})));
 await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
 await Promise.all((await caches.keys()).filter(name=>name.startsWith("eg-workspace-shell-")&&name!==cacheName).map(name=>caches.delete(name)));
 await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=="GET"||u.origin!==self.location.origin)return;
 if(workspaceAssets.has(key(u))){
  event.respondWith((async()=>await (await caches.open(cacheName)).match(u.href)||fetch(req))());return;
 }
 // The root worker can also serve dedicated-worker module requests.
 // Revalidate the exact executable bytes and deny unknown/altered modules without network fallback.
 const labScope=Object.keys(labScopes).find(p=>u.pathname.startsWith(p+"vendor/"));\n if(labScope&&/\\.(?:m?js|wasm)$/i.test(u.pathname)){
  event.respondWith((async()=>{
   try{
    if(u.search)throw Error("Unexpected executable URL");
    const c=await caches.open(labScopes[labScope]),scope=new URL(labScope,self.location.origin);
    const relative=u.pathname.slice(scope.pathname.length),mres=await c.match(new URL("manifest.json",scope).href);
    if(!mres?.ok)throw Error("Runtime manifest missing");
    const m=await mres.json();globalThis.egRuntimeIntegrity.validate(m);
    if(!Object.hasOwn(m.runtimeHashes,relative))throw Error("Unapproved executable");
    const bytes=await globalThis.egRuntimeIntegrity.bytes(await c.match(u.href),m.runtimeHashes[relative],relative);
    return new Response(bytes,{headers:{"Content-Type":relative.endsWith(".wasm")?"application/wasm":"text/javascript","X-Content-Type-Options":"nosniff"}});
   }catch{return new Response("Runtime executable integrity failed",{status:422});}
  })());return;
 }
 // The lab installs and validates its own runtime; share only exact public runtime asset URLs.
 if(labAssets.has(key(u)))event.respondWith((async()=>await (await caches.open(labAssets.get(key(u)))).match(u.href)||fetch(req))());
});
`);
  console.log('Isolated local model lab staged at /local-lab/; no hosted inference activation.');
}
