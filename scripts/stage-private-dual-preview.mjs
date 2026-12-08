// Explicit QA-only staging. Never called by production build or deployment.
import {cpSync,existsSync,mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const out=resolve('private-dual-preview');assert(!existsSync(out),'Preview already exists');
mkdirSync(out);cpSync('site/fact-check',out,{recursive:true});
renameSync(join(out,'index.html'),join(out,'workspace.html'));
const specs=[
 {key:'general',directory:'acceptance-smollm2',scope:'/local-lab/',shell:'eg-local-shell-v1',cache:'eg-local-model-v1-smollm2',model:'HuggingFaceTB/SmolLM2-135M-Instruct',revision:'12fd25f77366fa6b3b4b768ec3050bf629380bac'},
 {key:'coding',directory:'acceptance-qwen-coder',scope:'/local-coder/',shell:'eg-local-shell-v1-qwen-coder',cache:'eg-local-model-v1-qwen-coder',model:'onnx-community/Qwen2.5-Coder-0.5B-Instruct',revision:'604bb1988ff789d5024d589c63cf9ae81c0c8ab5'}
];
if(process.env.GATEWAY_PRIVATE_DOCUMENT_PREVIEW==='1')specs.push({key:'document-classification',directory:'acceptance-docornot-classification',scope:'/local-document/',shell:'eg-local-shell-v1-docornot-classification',cache:'eg-local-model-v1-docornot-classification',model:'Mozilla/docornot',revision:'95e2baacb5ded72b62bc8e193980cad67ae2f2d3'});
// Apply the exact verified storage guard and cleanup to the frozen QA installer shells.
const verifiedInstaller=readFileSync('local-lab/lab.mjs','utf8');
const admissionStart=verifiedInstaller.indexOf(' let writeStarted=false;'),admissionEnd=verifiedInstaller.indexOf('  for(const [i,f] of manifest.files.entries())',admissionStart);
assert(admissionStart>=0&&admissionEnd>admissionStart,'Verified storage admission block missing');
const admission=verifiedInstaller.slice(admissionStart,admissionEnd);
assert(admission.includes('storage.quota-storage.usage<reserve')&&admission.includes('writeStarted=true'),'Verified storage policy drift');
const cleanup=verifiedInstaller.split('\n').find(line=>line.includes('if(writeStarted)await caches.delete(cacheName)'));
assert(cleanup,'Verified storage cleanup missing');
const legacyAdmission=" try{\n  const required=manifest.files.reduce((n,f)=>n+f.size,0);\n  const storage=await navigator.storage?.estimate?.();\n  if(storage?.quota&&storage.quota-(storage.usage||0)<required*1.2)throw Error(\"Insufficient browser storage.\");\n  await caches.delete(cacheName);const cache=await caches.open(cacheName);\n",legacyCleanup=" }catch(e){await caches.delete(cacheName);installed=false;status(e.name===\"AbortError\"?\"Download cancelled.\":e.message);}";
const config=specs.map(({directory,...s})=>{
 const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));
 assert.equal(manifest.model,s.model);assert.equal(manifest.revision,s.revision);assert.equal(manifest.runtime,'3.8.1');if(s.key==='document-classification'){assert.equal(manifest.task,'image-classification');assert.equal(manifest.productionApproved,false);assert.equal(manifest.redistributionApproved,false);assert.equal(manifest.files.find(f=>f.path==='onnx/model_quantized.onnx')?.hash,'4cb04ab245d2959ec971fb2d9275fa86466fb33f6826e60296945c0147edaaed');}else assert.equal(manifest.license,'Apache-2.0');
 const target=join(out,s.scope.slice(1,-1));cpSync(directory,target,{recursive:true,errorOnExist:true,force:false});
 const installerPath=join(target,'lab.mjs'),installer=readFileSync(installerPath,'utf8');
 assert.equal(installer.split(legacyAdmission).length,2,'Pinned installer admission anchor drifted');
 assert.equal(installer.split(legacyCleanup).length,2,'Pinned installer cleanup anchor drifted');
 let admitted=installer.replace(legacyAdmission,admission).replace(legacyCleanup,cleanup);
 // A root workspace controller is not the model installer's own controller.
 const legacyReady=' await navigator.serviceWorker.ready;\n if(!navigator.serviceWorker.controller){await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Reload to activate the private cache.")),8000);navigator.serviceWorker.addEventListener("controllerchange",()=>{clearTimeout(timer);resolve();},{once:true});if(navigator.serviceWorker.controller){clearTimeout(timer);resolve();}});}';
 const scopedReady=' const expectedController=new URL("sw.js",scope).href;\n if(navigator.serviceWorker.controller?.scriptURL!==expectedController){await new Promise((resolve,reject)=>{const cleanup=()=>{clearTimeout(timer);navigator.serviceWorker.removeEventListener("controllerchange",check);};const check=()=>{if(navigator.serviceWorker.controller?.scriptURL===expectedController){cleanup();resolve();}};const timer=setTimeout(()=>{cleanup();reject(Error("Reload to activate the model-specific private cache."));},15000);navigator.serviceWorker.addEventListener("controllerchange",check);check();});}';
 assert.equal(admitted.split(legacyReady).length,2,'Pinned installer controller anchor drifted');
 admitted=admitted.replace(legacyReady,scopedReady);
 writeFileSync(installerPath,admitted);
 // Model/runtime provenance stays pinned; installer resource admission is updated separately.
 if(s.key==='document-classification')return {...s,manifest,maxNewTokens:null};
 const maxNewTokens=s.key==='coding'?128:48;
 const workerPath=join(target,'worker.mjs'),source=readFileSync(workerPath,'utf8');
 assert.equal(source.split('max_new_tokens:48').length,2,'Pinned generation setting drifted');
 if(maxNewTokens!==48)writeFileSync(workerPath,source.replace('max_new_tokens:48','max_new_tokens:'+maxNewTokens));
 return {...s,manifest,maxNewTokens};
});
writeFileSync(join(out,'private-dual-config.mjs'),'export default '+JSON.stringify(config)+';\n');
cpSync('scripts/private-dual-workspace.mjs',join(out,'private-dual-workspace.mjs'));
cpSync('scripts/private-routing-policy.mjs',join(out,'private-routing-policy.mjs'));
const app=join(out,'app.mjs');
const appSource=readFileSync(app,'utf8'),catalogAnchor='async function independentCatalog(){';
assert(appSource.includes(catalogAnchor),'Private catalog guard requires review');
writeFileSync(app,appSource.replace(catalogAnchor,catalogAnchor+'\n if(!hostedRuntime||navigator.onLine===false)throw Error("Catalog unavailable in isolated private preview");')+`
import {mountPrivateDual} from "./private-dual-workspace.mjs";
if(navigator.onLine!==false&&navigator.serviceWorker)navigator.serviceWorker.register("/private-dual-offline-sw.js",{scope:"/"}).catch(error=>console.warn("Private offline preparation failed",error));
mountPrivateDual({
 begin(){
  if(busy||durableBusy||authPending)return false;
  busy=true;report=null;original=null;
  $("results").replaceChildren();$("results").hidden=true;$("empty-state").hidden=false;
  $("export").disabled=true;$("progress").textContent="Running private workspace task…";authUI();
  return true;
 },
 complete(value){
  report=value;render(report);const incomplete=value.status==="incomplete-workflow";
  const experimentalReview=value.workflow?.reviewQualification?.qualified===false;
  $("export").textContent=incomplete?"Download diagnostic":experimentalReview?"Download unverified draft":"Download handoff";
  if(experimentalReview){
   const warning=document.createElement("p");warning.id="private-review-qualification";warning.className="note";warning.setAttribute("role","status");
   warning.textContent="Experimental review only — no qualified reviewer; human review required. Do not treat the output as validated.";
   $("results").prepend(warning);
   const title=$("results").querySelector('[data-role="review"] h3');if(title)title.textContent="Experimental reviewer response (unqualified)";
  }
  $("progress").textContent=incomplete?"Private workflow incomplete · no deliverable · diagnostic only":experimentalReview?"Private execution recorded · reviewer unqualified · human review required":"Private execution recorded · quality not verified";
  busy=false;authUI();updateMobileExecution();
 },
 fail(message){
  report=null;original=null;$("export").disabled=true;showTaskError(message);
  busy=false;authUI();updateMobileExecution();
 }
});
`);
// Cache only the explicitly enumerated public shell, never private prompts,
// reports, credentials, provider API responses or model downloads.
const assets=['/workspace','/style.css?v=elephant-14','/app.mjs?v=elephant-marketing-entry-1','/engine.mjs','/orchestrator.mjs','/private-dual-workspace.mjs','/private-routing-policy.mjs','/private-dual-config.mjs'];
const runtimeAssets=config.flatMap(c=>['worker.mjs','model-cache.js','manifest.json',...c.manifest.runtimeFiles].map(file=>[c.scope+file,c.shell]));
const digest=createHash('sha256');
for(const path of [...assets,...runtimeAssets.map(([url])=>url)]){digest.update(path);digest.update(readFileSync(join(out,path==='/workspace'?'workspace.html':path.slice(1).split('?')[0])));}
const revision=digest.digest('hex').slice(0,24);
// The frozen installer imports model-cache.js before init() fetches manifest.json.
// Both public bootstrap dependencies must be available to its exact window.
// Never grant the workspace or an inference worker an uncached runtime fallback.
const bootstrapAssets=config.flatMap(c=>['model-cache.js','manifest.json'].map(file=>[c.scope+file,[c.scope,c.scope+'index.html']]));
const header='const cacheName='+JSON.stringify('eg-private-dual-shell-'+revision)+';\nconst assets=new Set('+JSON.stringify(assets)+'),runtimeAssets=new Map('+JSON.stringify(runtimeAssets)+'),bootstrapAssets=new Map('+JSON.stringify(bootstrapAssets)+');\n';
writeFileSync(join(out,'private-dual-offline-sw.js'),header+"\nself.addEventListener(\"install\",event=>event.waitUntil((async()=>{\n const cache=await caches.open(cacheName);\n await cache.addAll([...assets].map(url=>new Request(url,{cache:\"reload\",credentials:\"omit\"})));\n await self.skipWaiting();\n})()));\nself.addEventListener(\"activate\",event=>event.waitUntil((async()=>{\n await Promise.all((await caches.keys()).filter(name=>name.startsWith(\"eg-private-dual-shell-\")&&name!==cacheName).map(name=>caches.delete(name)));\n await self.clients.claim();\n})()));\nself.addEventListener(\"fetch\",event=>{\n const request=event.request,url=new URL(request.url),key=url.pathname+url.search;\n if(request.method!==\"GET\"||url.origin!==self.location.origin)return;\n if(assets.has(key)){event.respondWith((async()=>await (await caches.open(cacheName)).match(url.href)||new Response(\"Offline workspace asset missing\",{status:503}))());return;}\n // Read exact installed runtime assets only from the appropriate model's own cache.\n if(runtimeAssets.has(key))event.respondWith((async()=>{\n  const cached=await (await caches.open(runtimeAssets.get(key))).match(url.href);if(cached)return cached;\n  // Only an exact installer document may bootstrap its two public initialization dependencies over same-origin GET.\n  const permitted=bootstrapAssets.get(key),client=permitted&&event.clientId?await self.clients.get(event.clientId):null;\n  if(client?.type===\"window\"){const source=new URL(client.url);if(source.origin===self.location.origin&&permitted.includes(source.pathname)&&!source.search)return fetch(new Request(request,{credentials:\"omit\",cache:\"no-store\"}));}\n  return new Response(\"Installed runtime asset missing\",{status:503});\n })());\n});\n");
console.log("Staged QA-only private dual-model workspace with explicit offline shell.");
