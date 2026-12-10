import {installPrivateModel,removePrivateModel,executePrivateModel,installedPrivateModel,verifiedManifest} from './resource-preview-bridge.mjs';
const $=id=>document.getElementById(id);let active,ready=false,installed=false;
const status=t=>$('status').textContent=t;
function controls(){$('install').disabled=!!active||!ready||installed||!$('consent').checked;$('remove').disabled=!!active||!ready;$('run').disabled=!!active||!installed;$('cancel').disabled=!active;}
async function action(work){if(active)return;active=new AbortController();const c=active;controls();try{await work(c.signal);}catch(e){status(c.signal.aborted?'Operation cancelled.':e.name==='QuotaExceededError'?'Insufficient browser storage.':e.message);}finally{active=null;controls();}}
$('consent').onchange=controls;
$('install').onclick=()=>action(async signal=>{if(!$('consent').checked||!ready)return;await installPrivateModel({consent:true,signal,onProgress:status});installed=true;status('Download verified. Ready for local execution.');});
$('remove').onclick=()=>action(async signal=>{await removePrivateModel({signal});installed=false;$('answer').textContent='';status('Model removed.');});
$('run').onclick=()=>action(async signal=>{if(!installed)return;$('answer').textContent='';const {answer}=await executePrivateModel({task:$('prompt').value,signal,onProgress:status});$('answer').textContent=answer;status('Local response received; quality not certified.');});
$('cancel').onclick=()=>active?.abort(Error('Local operation cancelled.'));
async function init(){
 if(!isSecureContext||!navigator.serviceWorker||!globalThis.WebAssembly||!globalThis.caches||!crypto.subtle)throw Error('This browser lacks required secure local runtime features.');
 await navigator.serviceWorker.register(new URL('sw.js',location.href),{scope:'/local-lab/'});await navigator.serviceWorker.ready;
 if(!navigator.serviceWorker.controller)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Reload to activate the private cache.')),8000);navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timer);resolve();},{once:true});if(navigator.serviceWorker.controller){clearTimeout(timer);resolve();}});
 const {profile}=await verifiedManifest();$('details').textContent='Apache-2.0 · '+Math.ceil(profile.artifactBytes/1e6)+' MB model download · sequential evaluation only; available memory unknown.';
 installed=await installedPrivateModel();ready=true;controls();status(installed?'Model stored on this device.':'Ready to download.');
}
controls();init().catch(e=>status(e.message));
