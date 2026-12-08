// Isolated QA extension of the existing staged workspace; no production assets.
import {cpSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const out='private-dual-preview';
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
 writeFileSync(path,source.replace(legacyAdmission,admission).replace(legacyCleanup,cleanup));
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
const app=join(out,'app.mjs');
writeFileSync(app,readFileSync(app,'utf8')+`
if(navigator.onLine!==false)import('./unified-workspace-specialists.mjs').then(({mountSpecialists})=>mountSpecialists({
 begin(){if(busy||durableBusy||authPending)return false;busy=true;report=null;original=null;$('results').replaceChildren();$('results').hidden=true;$('empty-state').hidden=false;$('export').disabled=true;authUI();return true;},
 complete(value){report=value;render(value);$('export').textContent='Download evaluation results';$('progress').textContent='Isolated local evaluation · not production approved';busy=false;authUI();updateMobileExecution();},
 fail(message){report=null;original=null;$('export').disabled=true;showTaskError(message);busy=false;authUI();updateMobileExecution();}
})).catch(error=>console.warn('Isolated evaluation interface unavailable',error));
`);
