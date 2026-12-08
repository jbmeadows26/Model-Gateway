// Pure workspace admission boundary. All evidence and observations must come from
// trusted registry/installer/resource services, NEVER from user input or model output.
// This does not perform inference, verify bytes, or reserve resources.
const textTasks=new Set(['general','coding','reasoning','review','tts','embedding','retrieval','reranking','language-detection','ner','nli','safety-classification']);
const imageTasks=new Set(['vision','ocr','document-classification']);
const deny=code=>Object.freeze({allowed:false,code,paidFallback:false});
const nonempty=v=>typeof v==='string'&&v.trim().length>0;
const positive=v=>Number.isSafeInteger(v)&&v>0;
const identity=['model','revision','artifactDigest','runtime','adapter'];
const exact=(a,b,fields)=>fields.every(k=>nonempty(a?.[k])&&a[k]===b?.[k]);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);

// Preliminary envelope limits, not context, duration or physical-device guarantees.
// The adapter must independently decode, validate bytes, dimensions, duration,
// token count and structured input before dispatch. Never trust MIME alone.
export function validateWorkspaceInput(task,input){
 if(!input||typeof input!=='object')return deny('input-required');
 if(textTasks.has(task)){
  if(input.kind!=='text'||typeof input.text!=='string'||!input.text.trim()||input.text.length>1000)return deny('invalid-text');
  return Object.freeze({allowed:true,kind:'text'});
 }
 if(imageTasks.has(task)||task==='transcription'){
  const image=imageTasks.has(task),kind=image?'image':'audio';
  if(input.kind!==kind||!(image?['image/png','image/jpeg']:['audio/wav']).includes(input.mime)||!positive(input.byteLength)||input.byteLength>(image?5:10)*1024*1024)return deny('unsupported-media-or-size');
  return Object.freeze({allowed:true,kind,mime:input.mime,byteLength:input.byteLength});
 }
 return deny('unsupported-task');
}

// Registry loader must verify provenance, expiry, license and native evidence.
// No inferred capabilities from catalog names, other modalities or green CI.
// Caller must recheck live observations at dispatch, consume a resource lease
// atomically, verify input bytes and own cancellation. No network fallback.
export function admitWorkspaceTask({task,input,entry,environment,installation,resource,signal}={}){
 if(signal?.aborted)return deny('cancelled');
 const checked=validateWorkspaceInput(task,input);
 if(!checked.allowed)return checked;
 if(entry?.discovered!==true)return deny('not-discovered');
 if(entry.qualification!=='verified'||entry.actualInference!==true||entry.licenseVerified!==true||entry.redistributionApproved!==true||entry.evidenceValidated!==true||!sha(entry.evidenceCommit)||!nonempty(entry.evidenceRef)||!hash(entry.artifactDigest)||!identity.every(k=>nonempty(entry[k]))||entry.task!==task)return deny('not-qualified-for-task');
 if(entry.execution!=='local'||entry.workspaceAdapterVerified!==true)return deny('local-workspace-adapter-unavailable');
 if(!sha(environment?.commit)||entry.workspaceCommit!==environment.commit||!exact(entry,environment,['browser','backend']))return deny('incompatible-or-stale-workspace');
 if(!exact(entry,installation,identity)||installation.integrityVerified!==true||installation.state!=='installed')return deny('installation-not-verified');
 if(typeof environment.offline!=='boolean'||(environment.offline&&installation.offlineReady!==true))return deny('offline-unavailable');
 if(!exact(entry,resource,identity)||resource.task!==task||resource.admitted!==true||!nonempty(resource.admissionId)||resource.workspaceCommit!==environment.commit)return deny('resource-not-admitted');
 if(signal?.aborted)return deny('cancelled');
 return Object.freeze({allowed:true,code:'admitted',execution:'local',paidFallback:false,task,model:entry.model,revision:entry.revision,artifactDigest:entry.artifactDigest,runtime:entry.runtime,adapter:entry.adapter,evidenceRef:entry.evidenceRef,workspaceCommit:environment.commit,browser:entry.browser,backend:entry.backend,admissionId:resource.admissionId,input:checked});
}
