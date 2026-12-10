// Isolated QA extension of the existing staged workspace; no production assets.
import {cpSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const out='private-dual-preview';
const resourceSource='verified-resource-source/scripts';
for(const name of ['device-resource-install.mjs','device-resource-lease.mjs','device-resource-profiles.mjs'])cpSync(join(resourceSource,name),join(out,name));
const specs=[
 {task:'vision',label:'SmolVLM image',key:'vision',directory:'acceptance-smolvlm-vision',scope:'/local-vision/',shell:'eg-local-shell-v1-smolvlm-vision',cache:'eg-local-model-v1-smolvlm-vision',model:'HuggingFaceTB/SmolVLM-256M-Instruct',revision:'c2bf2d847b92fbb2abe5a5b6e8825c99efcfade2'},
 {task:'transcription',label:'Whisper speech',key:'transcription',directory:'acceptance-whisper-transcription',scope:'/local-speech/',shell:'eg-local-shell-v1-whisper-transcription',cache:'eg-local-model-v1-whisper-transcription',model:'Xenova/whisper-tiny.en',revision:'2652e278597dfbdcae0e1fb71608abc7b39a991b'}
];
const installer=readFileSync('local-lab/lab.mjs','utf8'),start=installer.indexOf(' let writeStarted=false;'),end=installer.indexOf('  for(const [i,f] of manifest.files.entries())',start);
assert(start>=0&&end>start);const admission=installer.slice(start,end),cleanup=installer.split('\n').find(l=>l.includes('if(writeStarted)await caches.delete(cacheName)'));assert(cleanup&&admission.includes('storage.quota-storage.usage<reserve'));
const legacyAdmission=' try{\n  const required=manifest.files.reduce((n,f)=>n+f.size,0);\n  const storage=await navigator.storage?.estimate?.();\n  if(storage?.quota&&storage.quota-(storage.usage||0)<required*1.2)throw Error("Insufficient browser storage.");\n  await caches.delete(cacheName);const cache=await caches.open(cacheName);\n';
const legacyCleanup=' }catch(e){await caches.delete(cacheName);installed=false;status(e.name==="AbortError"?"Download cancelled.":e.message);}';
const config=specs.map(({directory,...c})=>{
 const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));assert.equal(manifest.model,c.model);assert.equal(manifest.revision,c.revision);assert.equal(manifest.runtime,'3.8.1');assert.equal(manifest.productionApproved,false);assert.equal(manifest.redistributionApproved,false);
 const target=join(out,c.scope.slice(1,-1));cpSync(directory,target,{recursive:true,errorOnExist:true,force:false});
 const path=join(target,'lab.mjs'),source=readFileSync(path,'utf8');
 assert.equal(source.split(legacyAdmission).length,2);assert.equal(source.split(legacyCleanup).length,2);
 // Consume exact #83 verified storage adapter under the common origin lock.
 // Existing pinned artifact downloader and digest checks stay unchanged.
 const exact={...c,manifest};
 let upgraded=source.replace(legacyAdmission,admission).replace(legacyCleanup,cleanup);
 const begin=upgraded.indexOf(' let writeStarted=false;'),loop=upgraded.indexOf('  for(const [i,f] of manifest.files.entries())',begin),finish=upgraded.indexOf('  await check();status(installed?',loop),after=upgraded.indexOf(' finally{controller=null;',finish);
 assert(begin>=0&&loop>begin&&finish>loop&&after>finish);
 const body=upgraded.slice(loop,finish).replaceAll('controller.signal','active');
 const pre=`import {runReservedInstall} from '../device-resource-install.mjs';
import {withDeviceResourceLease} from '../device-resource-lease.mjs';
import {pinnedArtifactProfile} from '../device-resource-profiles.mjs';
import {verify} from '../private-dual-workspace.mjs';
const expectedCandidate=${JSON.stringify(exact)};
async function verifyInstalled(signal){
 try{await verify(expectedCandidate,signal);return true;}
 catch(e){if(signal.aborted)throw e;if(/^(Installed artifact absent:|Installed manifest absent:|Private artifact read failed:|Private model integrity failed:)/.test(e.message))return false;throw e;}
}
`;
 upgraded=pre+upgraded.slice(0,begin)+` try{
  if(JSON.stringify(manifest)!==JSON.stringify(expectedCandidate.manifest))throw Error('Pinned installation manifest mismatch.');
  const files=manifest.files;
  if(!Array.isArray(files)||!files.length||files.some(f=>!Number.isSafeInteger(f.size)||f.size<=0))throw Error('Invalid model storage requirements.');
  const profile=pinnedArtifactProfile(expectedCandidate.task,manifest);
  if(profile.evaluationOnly!==true||profile.profileReviewed!==false||profile.manifestIntegrityVerified!==false)throw Error('Unexpected specialist resource profile.');
  const artifactBytes=profile.artifactBytes,temporaryBytes=Math.max(...files.map(f=>f.size));
  await runReservedInstall({signal:controller.signal,consent:$("consent").checked,artifactBytes,temporaryBytes,
   estimate:()=>navigator.storage.estimate(),alreadyVerified:verifyInstalled,
   install:async active=>{
    await caches.delete(cacheName);const cache=await caches.open(cacheName);
`+body+`
    active.throwIfAborted();return await verifyInstalled(active);
   },rollback:async()=>{await caches.delete(cacheName);return !await caches.has(cacheName);}
  });
  installed=true;status('Download verified. Ready for local execution.');
 }catch(e){installed=false;status(e.name==='AbortError'?'Download cancelled.':e.message);}
`+upgraded.slice(after);
 const removeStart=upgraded.indexOf('$("remove").onclick='),removeEnd=upgraded.indexOf(String.fromCharCode(10),removeStart);
 assert(removeStart>=0&&removeEnd>removeStart);
 upgraded=upgraded.slice(0,removeStart)+`$("remove").onclick=async()=>{if(busy)return;busy=true;controls();try{
  await withDeviceResourceLease({work:async()=>{worker?.terminate();worker=null;await caches.delete(cacheName);},dispose:async()=>!await caches.has(cacheName)});
  installed=false;$("answer").textContent="";status("Model removed.");
 }catch(e){status(e.message);}finally{busy=false;controls();}};`+upgraded.slice(removeEnd);
 // Direct specialist installer inference bypasses shared workspace admission.
 // Disable that route in this overlay, retaining explicit install/remove.
 const runStart=upgraded.indexOf('$("run").onclick='),cancelStart=upgraded.indexOf('$("cancel").onclick=');
 assert(runStart>=0&&cancelStart>runStart);
 upgraded=upgraded.slice(0,runStart)+'$("run").onclick=()=>status("Use the isolated workspace for local evaluation.");'+String.fromCharCode(10)+upgraded.slice(cancelStart);
 // Match the successful controlled cache-all registration configuration.
 // Scope and script identity must match exactly; an inherited root registration
 // is not the specialist registration. No change to production registrations.
 const registrationAnchor='const registration=await navigator.serviceWorker.register(new URL("sw.js",scope),{scope:scope.pathname});';
 assert.equal(upgraded.split(registrationAnchor).length,2,'Pinned SW registration drift');
 upgraded=upgraded.replace(registrationAnchor,`const expectedScript=new URL("sw.js",scope).href;
 const existingRegistration=await navigator.serviceWorker.getRegistration(scope.href);
 const registration=existingRegistration?.scope===scope.href&&existingRegistration.active?.scriptURL===expectedScript&&existingRegistration.updateViaCache==="all"
 ?existingRegistration:await navigator.serviceWorker.register(expectedScript,{scope:scope.pathname,updateViaCache:"all"});`);
 writeFileSync(path,upgraded);
 return {...c,manifest};
});
writeFileSync(join(out,'unified-specialist-config.mjs'),'export default '+JSON.stringify(config)+';\n');
for(const name of ['unified-workspace-media.mjs','unified-workspace-specialists.mjs'])cpSync('scripts/'+name,join(out,name));
// Instrument the staged verifier only: preserve all equality and byte-hash gates.
const dual=join(out,'private-dual-workspace.mjs');
let verifier=readFileSync(dual,'utf8');
const manifestGate="if(!response||JSON.stringify(await response.json())!==JSON.stringify(c.manifest))throw Error('Install the required private model: '+c.model);";
const artifactGate="if(!bytes)throw Error('Install the required private model: '+c.model);";
assert.equal(verifier.split(manifestGate).length,2);assert.equal(verifier.split(artifactGate).length,2);
verifier=verifier.replace(manifestGate,[
 "if(!response)throw Error('Installed manifest absent: '+c.key);",
 "let observed;try{observed=await response.json();}catch{throw Error('Installed manifest unreadable: '+c.key);}",
 "if(JSON.stringify(observed)!==JSON.stringify(c.manifest))throw Error('Installed manifest mismatch: '+c.key);"
].join('\n ')).replace(artifactGate,"if(!bytes)throw Error('Installed artifact absent: '+c.key+' / '+f.path);");
writeFileSync(dual,verifier+'\nexport {verify};\n');
// Isolated specialist controls make the fixed-height phone grid overflow. Use
// a normal scrollable document flow for this QA overlay only; no base UI edits.
const pagePath=join(out,'workspace.html');
const html=readFileSync(pagePath,'utf8');
assert.equal(html.split('<main class="workspace">').length,2);
writeFileSync(pagePath,html.replace('<main class="workspace">','<main class="workspace" data-isolated-multimodal="true">'));
const cssPath=join(out,'style.css');
writeFileSync(cssPath,readFileSync(cssPath,'utf8')+`\n@media (max-width: 700px){\n.workspace[data-isolated-multimodal="true"]{height:auto!important;min-height:100dvh;overflow:visible!important;grid-template-rows:auto!important;align-content:start;}\n.workspace[data-isolated-multimodal="true"] .workarea{display:block;min-height:0;height:auto;overflow:visible;}\n.workspace[data-isolated-multimodal="true"] .composer,.workspace[data-isolated-multimodal="true"] .output,.workspace[data-isolated-multimodal="true"] .composer-scroll,.workspace[data-isolated-multimodal="true"] .output-body{height:auto;max-height:none;min-height:0;overflow:visible!important;}\n}\n`);
const app=join(out,'app.mjs');
const rootRegistration='if(navigator.onLine!==false&&navigator.serviceWorker)navigator.serviceWorker.register("/private-dual-offline-sw.js",{scope:"/"}).catch(error=>console.warn("Private offline preparation failed",error));';
const stagedApp=readFileSync(app,'utf8');
assert.equal(stagedApp.split(rootRegistration).length,2,'Root SW registration drift');
const rootCacheRegistration=`if(navigator.onLine!==false&&navigator.serviceWorker)(async()=>{
 const scope=new URL('/',location.origin).href,script=new URL('/private-dual-offline-sw.js',location.origin).href;
 const existing=await navigator.serviceWorker.getRegistration(scope);
 if(existing?.scope!==scope||existing.active?.scriptURL!==script||existing.updateViaCache!=="all")
  await navigator.serviceWorker.register(script,{scope:'/',updateViaCache:'all'});
})().catch(error=>console.warn("Private offline preparation failed",error));`;
writeFileSync(app,stagedApp.replace(rootRegistration,rootCacheRegistration)+`
import('./unified-workspace-specialists.mjs').then(({mountSpecialists})=>mountSpecialists({
 begin(){if(busy||durableBusy||authPending)return false;busy=true;report=null;original=null;$('results').replaceChildren();$('results').hidden=true;$('empty-state').hidden=false;$('export').disabled=true;authUI();return true;},
 complete(value){report=value;render(value);$('export').textContent='Download evaluation results';$('progress').textContent='Isolated local evaluation · not production approved';busy=false;authUI();updateMobileExecution();},
 fail(message){report=null;original=null;$('export').disabled=true;showTaskError(message);busy=false;authUI();updateMobileExecution();}
})).catch(error=>console.warn('Isolated evaluation interface unavailable',error));
`);

 // Rebuild the exact shell revision after overlay edits. Cache only enumerated
 // public modules, never user inputs, outputs or downloaded model bytes.
 const swPath=join(out,'private-dual-offline-sw.js'),sw=readFileSync(swPath,'utf8'),lines=sw.split('\n');
 const header=/^const assets=new Set\((.*)\),runtimeAssets=new Map\((.*)\);$/.exec(lines[1]);
 assert(header,'Base shell header drift');
 const assets=JSON.parse(header[1]),runtimeAssets=JSON.parse(header[2]);
 assets.push('/unified-workspace-media.mjs','/unified-workspace-specialists.mjs','/unified-specialist-config.mjs','/device-resource-install.mjs','/device-resource-lease.mjs','/device-resource-profiles.mjs');
 for(const c of config)for(const file of ['worker.mjs','model-cache.js','manifest.json',...c.manifest.runtimeFiles])runtimeAssets.push([c.scope+file,c.shell]);
 const digest=createHash('sha256');
 for(const url of [...assets,...runtimeAssets.map(([url])=>url)]){digest.update(url);digest.update(readFileSync(join(out,url==='/workspace'?'workspace.html':url.slice(1).split('?')[0])));}
 lines[0]='const cacheName='+JSON.stringify('eg-private-dual-shell-'+digest.digest('hex').slice(0,24))+';';
 lines[1]='const assets=new Set('+JSON.stringify(assets)+'),runtimeAssets=new Map('+JSON.stringify(runtimeAssets)+');';
 // Installer bootstrap imports model-cache.js before its own SW controls the
 // page. Allow precisely the same-origin installer GETs, not model downloads.
 const original='if(runtimeAssets.has(key))event.respondWith((async()=>await (await caches.open(runtimeAssets.get(key))).match(url.href)||new Response("Installed runtime asset missing",{status:503}))());';
 const bootstrap=JSON.stringify(config.flatMap(c=>['model-cache.js','manifest.json'].map(file=>[c.scope+file,[c.scope,c.scope+'index.html']])));
 const updated='if(runtimeAssets.has(key))event.respondWith((async()=>{const cached=await (await caches.open(runtimeAssets.get(key))).match(url.href);if(cached)return cached;const permitted=new Map('+bootstrap+').get(key),client=permitted&&event.clientId?await self.clients.get(event.clientId):null;if(client?.type==="window"){const source=new URL(client.url);if(source.origin===self.location.origin&&permitted.includes(source.pathname)&&!source.search)return fetch(new Request(request,{credentials:"omit",cache:"no-store"}));}return new Response("Installed runtime asset missing",{status:503});})());';
 const revised=lines.join('\n');assert.equal(revised.split(original).length,2);writeFileSync(swPath,revised.replace(original,updated));
