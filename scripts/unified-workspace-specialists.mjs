// Explicit isolated QA only. NOT a production admission path; both candidates
// currently have redistributionApproved:false. Do not import into production.
import {verify} from './private-dual-workspace.mjs';
import candidates from './unified-specialist-config.mjs';
import {prepareMedia} from './unified-workspace-media.mjs';
const $=id=>document.getElementById(id);
function runWorker(c,payload,signal,progress){
 signal.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL(c.scope+'worker.mjs',location.origin),{type:'module'});
  let settled=false;
  const finish=(err,answer)=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);worker.terminate();err?reject(err):resolve(answer);};
  const cancel=()=>finish(signal.reason||Error('Evaluation cancelled.'));
  const timer=setTimeout(()=>finish(Error('Local evaluation timed out.')),180000);
  signal.addEventListener('abort',cancel,{once:true});
  worker.onmessage=({data})=>{if(data?.type==='progress'){progress(String(data.message||'Running locally').slice(0,240));return;}
   if(data?.type==='result'&&typeof data.answer==='string'&&data.answer.trim())finish(null,data.answer);
   else finish(Error('Local worker returned an error or invalid result.'));
  };
  worker.onerror=()=>finish(Error('Local worker failed.'));worker.onmessageerror=()=>finish(Error('Local worker message invalid.'));
  try{signal.throwIfAborted();worker.postMessage(payload.data,payload.transfer);}catch(e){finish(e);}
 });
}
export function mountSpecialists({begin,complete,fail}){
 const group=document.createElement('section');group.setAttribute('aria-label','Isolated multimodal evaluation');
 const title=document.createElement('p');title.textContent='QA-only local image and speech evaluation — not production-approved or redistribution-approved. Close installers before evaluation. Online shell required; no hosted inference.';
 const task=document.createElement('select');task.id='unified-media-task';task.setAttribute('aria-label','Evaluation task');
 for(const c of candidates){task.add(new Option(c.label,c.task));const a=document.createElement('a');a.href=c.scope;a.target='_blank';a.rel='noopener';a.textContent='Install '+c.label+' (browser storage download)';group.append(a,document.createTextNode(' '));}
 const file=document.createElement('input');file.id='unified-media-file';file.type='file';file.setAttribute('aria-label','Local evaluation attachment');
 const run=document.createElement('button');run.id='unified-media-run';run.type='button';run.textContent='Run local evaluation';
 const cancel=document.createElement('button');cancel.id='unified-media-cancel';cancel.type='button';cancel.textContent='Cancel local evaluation';cancel.disabled=true;
 const status=document.createElement('p');status.id='unified-media-status';status.dataset.state='idle';status.setAttribute('aria-live','polite');
 const update=()=>{file.accept=task.value==='vision'?'image/png,image/jpeg':'audio/wav';file.value='';};task.onchange=update;update();
 group.append(title,task,file,run,cancel,status);$('prompt').after(group);
 let controller;
 cancel.onclick=()=>controller?.abort(Error('Local evaluation cancelled.'));
 run.onclick=async()=>{
  if(controller||!begin())return;
  const c=candidates.find(x=>x.task===task.value),attachment=file.files?.[0],prompt=$('prompt').value.trim();
  controller=new AbortController();const active=controller,signal=active.signal;
  run.disabled=task.disabled=file.disabled=true;cancel.disabled=false;status.dataset.state='running';status.textContent='Checking local evaluation prerequisites…';
  const deadline=setTimeout(()=>active.abort(Error('Evaluation time budget exceeded.')),240000);
  try{
   if(!c||c.manifest.productionApproved!==false||c.manifest.redistributionApproved!==false||navigator.onLine===false)throw Error('Isolated online evaluation only.');
   // Cross-tab lease integration is not complete; isolated QA uses the common
   // origin-wide exclusive lock while a worker is active. No lock fallback.
   if(typeof navigator.locks?.request!=='function')throw Error('Resource coordination unavailable.');
   const startedAt=new Date().toISOString();
   const value=await navigator.locks.request('elephant-gateway:device-resource:v1',{mode:'exclusive',signal},async()=>{
    signal.throwIfAborted();await verify(c,signal);
    const payload=await prepareMedia({task:c.task,file:attachment,prompt,signal});
    const answer=await runWorker(c,payload,signal,message=>status.textContent=message);
    signal.throwIfAborted();
    return {schema:'ea.fact-check.v1',mode:'answer',prompt:'Local '+c.task+' evaluation',models:[c.model],answers:[{requestedModel:c.model,model:c.model,revision:c.revision,provider:'on-device',runtime:c.manifest.runtime,status:'answered',answer,qualityVerified:false,productionApproved:false,redistributionApproved:false,input:payload.metadata}],sourceStatus:'not-requested',createdAt:startedAt,completedAt:new Date().toISOString(),scope:'isolated-evaluation',policy:{paidFallback:false,additionalSpendLimit:0}};
   });
   signal.throwIfAborted();complete(value);status.dataset.state='complete';status.textContent='Local evaluation output received; quality not certified.';
  }catch(e){fail(signal.aborted?String(signal.reason?.message||'Cancelled'):String(e.message||e));status.dataset.state=signal.aborted?'cancelled':'error';status.textContent=signal.aborted?String(signal.reason?.message||'Cancelled'):String(e.message||e);}
  finally{clearTimeout(deadline);controller=null;run.disabled=task.disabled=file.disabled=false;cancel.disabled=true;}
 };
}
