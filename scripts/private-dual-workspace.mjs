import config from './private-dual-config.mjs';
import {resolvePrivateIntent,resourcePolicy,engineeringStagePrompt,comparisonTask} from './private-routing-policy.mjs';
const $=id=>document.getElementById(id), now=()=>new Date().toISOString();
const byKey=key=>config.find(c=>c.key===key);
const absolute=path=>new URL(path,location.origin).href;
// Evidence-backed disposition, limited to the exact tested reviewer revision.
function reviewerQualification(){
 const c=byKey('general');
 const failed=c.model==='HuggingFaceTB/SmolLM2-135M-Instruct'&&c.revision==='12fd25f77366fa6b3b4b768ec3050bf629380bac';
 return {model:c.model,revision:c.revision,status:failed?'failed-conformance':'unqualified',qualified:false,independentModel:true,verifiedReview:false,humanReviewRequired:true,fixtureEvidence:failed?{commit:'58d61cc85cac26dd98a8a927fe0dd830fcfc0fec',run:47578362187,conforms:0,total:2,engines:['chromium','webkit']}:null};
}
const reviewWarning='Experimental review only — no qualified reviewer; human review required.';
const plans={
 'document-classification':[{id:'s1',name:'answer',key:'document-classification',dependsOn:[]}],
 general:[{id:'s1',name:'answer',key:'general',dependsOn:[]}],
 coding:[{id:'s1',name:'develop',key:'coding',dependsOn:[]}],
 compare:[{id:'s1',name:'answer',key:'general',dependsOn:[]},{id:'s2',name:'answer',key:'coding',dependsOn:[]}],
 engineering:[{id:'s1',name:'develop',key:'coding',dependsOn:[]},{id:'s2',name:'review',key:'general',dependsOn:['s1']},{id:'s3',name:'correct',key:'coding',dependsOn:['s1','s2']}]
};
// Verify the exact installed bytes without constructing a composite file-backed Blob.
// WebKit can fail to read a Blob composed of CacheStorage-backed chunk Blobs.
async function readVerifiedStorageBytes(cache,url,expectedSize,signal){
 const index=await cache.match(url);
 if(!index)return null;
 const marker=index.headers.get('X-EG-Chunk-Count');
 if(marker===null){
  const bytes=new Uint8Array(await index.arrayBuffer());
  if(bytes.byteLength!==expectedSize)throw Error('Stored artifact size mismatch.');
  return bytes;
 }
 const CHUNK=16*1024*1024,size=Number(index.headers.get('X-EG-Byte-Length')),count=Number(marker);
 if(!Number.isSafeInteger(size)||size!==expectedSize||size<=CHUNK||size>=700000000||!Number.isSafeInteger(count)||count!==Math.ceil(size/CHUNK))throw Error('Invalid stored chunk index.');
 const bytes=new Uint8Array(size);
 for(let i=0;i<count;i++){
  signal.throwIfAborted();
  const key=new URL(url);key.searchParams.set('__eg_chunk',String(i));
  const part=await cache.match(key.href);
  if(!part)throw Error('Missing stored chunk '+i+'.');
  const data=new Uint8Array(await part.arrayBuffer()),offset=i*CHUNK;
  if(data.byteLength!==Math.min(CHUNK,size-offset))throw Error('Stored chunk size mismatch: '+i+'.');
  bytes.set(data,offset);
 }
 return bytes;
}
async function verify(c,signal){
 const response=await (await caches.open(c.shell)).match(absolute(c.scope+'manifest.json'));
 if(!response||JSON.stringify(await response.json())!==JSON.stringify(c.manifest))throw Error('Install the required private model: '+c.model);
 const cache=await caches.open(c.cache);
 for(const f of c.manifest.files){
  signal.throwIfAborted();
  const url=absolute(c.scope+'models/'+c.model+'/'+f.path);
  let bytes;
  try{bytes=await readVerifiedStorageBytes(cache,url,f.size,signal);}
  catch(e){if(signal.aborted)throw e;throw Error('Private artifact read failed: '+c.key+' / '+f.path+' — '+e.message);}
  if(!bytes)throw Error('Install the required private model: '+c.model);
  let input=bytes;
  if(f.kind==='git-sha1'){
   const prefix=new TextEncoder().encode('blob '+bytes.byteLength+'\0');
   input=new Uint8Array(prefix.length+bytes.byteLength);
   input.set(prefix);input.set(bytes,prefix.length);
  }
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest(f.kind==='git-sha1'?'SHA-1':'SHA-256',input)),b=>b.toString(16).padStart(2,'0')).join('');
  if(bytes.byteLength!==f.size||hash!==f.hash)throw Error('Private model integrity failed: '+c.model);
 }
}
function infer(c,prompt,signal,resources,image=null){
 signal.throwIfAborted();
 if(!prompt.trim()||prompt.length>2000)throw Error('Private prompt exceeds the runtime context limit.');
 return new Promise((resolve,reject)=>{
  const worker=new Worker(absolute(c.scope+'worker.mjs'),{type:'module'});
  let done=false;const startedAt=now();
  const finish=(error,answer)=>{
   if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);worker.terminate();
   if(error)reject(error);else resolve({answer,startedAt,finishedAt:now()});
  };
  const abort=()=>finish(signal.reason instanceof Error?signal.reason:new Error('Private execution cancelled.'));
  const timer=setTimeout(()=>finish(new Error('Private runtime timed out.')),resources.stageTimeoutMs);
  signal.addEventListener('abort',abort,{once:true});
  worker.onmessage=({data})=>{
   if(data?.type==='progress')return;
   if(data?.type==='result'&&typeof data.answer==='string'&&data.answer.trim())finish(null,data.answer);
   else finish(new Error(data?.message||'Private runtime failed.'));
  };
  worker.onerror=()=>finish(new Error('Private worker failed.'));
  worker.onmessageerror=()=>finish(new Error('Private worker response could not be decoded.'));
  try{if(image)worker.postMessage({prompt,image:image.rgb,width:image.width,height:image.height},[image.rgb.buffer]);else worker.postMessage({prompt});}catch(e){finish(e);}
 });
}
function stagePrompt(s,task,completed,kind){
 if(kind==='compare')return comparisonTask(task);
 if(kind!=='engineering')return task;
 return engineeringStagePrompt(s.name,task,completed.get('s1')?.answer,completed.get('s2')?.answer);
}
async function decodeLocalImage(file,signal){
 if(!file||file.size>5000000||file.size<20||!['image/png','image/jpeg'].includes(file.type))throw Error('Choose a valid PNG or JPEG image up to 5 MB.');
 signal.throwIfAborted();
 const bitmap=await createImageBitmap(file);
 try{
  signal.throwIfAborted();
  if(bitmap.width<1||bitmap.height<1||bitmap.width>4096||bitmap.height>4096)throw Error('Unsupported image dimensions.');
  const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height)),width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.drawImage(bitmap,0,0,width,height);
  const rgba=ctx.getImageData(0,0,width,height).data,rgb=new Uint8Array(width*height*3);
  for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];}
  signal.throwIfAborted();return {rgb,width,height};
 }finally{bitmap.close();}
}
function validateDocumentOutput(answer){
 const rows=JSON.parse(answer);
 if(!Array.isArray(rows)||rows.length!==2||rows.map(r=>r.label).sort().join(',')!=='document,picture'||rows.some(r=>!Number.isFinite(r.score)||r.score<0||r.score>1)||Math.abs(rows.reduce((sum,r)=>sum+r.score,0)-1)>0.001)throw Error('Invalid native document classification.');
}
async function execute(route,task,signal,resources,image=null){
 const kind=route.kind,plan=plans[kind];if(!plan||plan.length>resources.maxAttempts)throw Error('Private task exceeds dispatch budget.');
 if(kind==='document-classification'&&(!byKey(kind)||!image||resources.maxConcurrent!==1))throw Error('Local document classification unavailable.');
 // Validate every required installation before starting any worker; never fall back to cloud.
 for(const key of new Set(plan.map(s=>s.key)))await verify(byKey(key),signal);
 const answers=[],completed=new Map(),stages=[],pending=[...plan],createdAt=now();
 let candidate=null;
 while(pending.length){
  signal.throwIfAborted();
  const ready=pending.filter(s=>s.dependsOn.every(id=>completed.has(id)));
  if(!ready.length)throw Error('Invalid private task dependency graph.');
  const batch=await Promise.all(ready.slice(0,resources.maxConcurrent).map(async s=>{
   const c=byKey(s.key),r={id:s.id,name:s.name,dependsOn:s.dependsOn,requested:c.model,attempts:[]};
   if(s.dependsOn.some(id=>completed.get(id).status!=='responses-received'))return {...r,status:'blocked-dependency-or-policy'};
   try{
    const prompt=stagePrompt(s,task,completed,kind);
    const output=await infer(c,prompt,signal,resources,kind==='document-classification'?image:null);
    if(kind==='document-classification')validateDocumentOutput(output.answer);
    const answer={requestedModel:c.model,model:c.model,provider:'on-device',revision:c.revision,maxNewTokens:c.maxNewTokens,status:'answered',...output,stageId:s.id,attempt:1,qualityVerified:false};
    answers.push(answer);
    if(s.name==='develop'||s.name==='correct')candidate=output.answer;
    return {...r,status:'responses-received',answer:output.answer,attempts:[{model:c.model,status:'answered'}]};
   }catch(e){return {...r,status:'incomplete',attempts:[{model:c.model,status:'unavailable',reason:String(e.message).slice(0,240)}]};}
  }));
  // Cancellation is atomic at the workflow boundary: never publish a cancelled candidate,
  // even when the last stage was active or some independent responses already arrived.
  signal.throwIfAborted();
  for(const r of batch){completed.set(r.id,r);stages.push(r);pending.splice(pending.findIndex(s=>s.id===r.id),1);}
 }
 signal.throwIfAborted();
 const responded=stages.filter(s=>s.status==='responses-received').length;
 // Preserve observed responses and failure evidence, but never promote an unfinished workflow to a candidate.
 if(responded!==plan.length)candidate=null;
 return {schema:'model-gateway.task.v1',mode:'workflow',task,target:'Local files',destination:'',createdAt,completedAt:now(),candidate,
  models:[...new Set(answers.map(a=>a.model))],answers,stages,status:responded===plan.length?'review-required':'incomplete-workflow',validation:'not-executed',delivery:'not-sent',
  policy:{paidFallback:false,additionalSpendLimit:0},
  workflow:{mode:route.source==='manual'?'manual':'automatic',kind,selectionBasis:route.reason,reviewQualification:kind==='engineering'?reviewerQualification():null,routing:{...route,resources,generationLimits:Object.fromEntries(config.map(c=>[c.model,c.maxNewTokens]))},execution:{plannedStages:plan.length,respondedStages:responded,skippedStages:0,incompleteStages:plan.length-responded,dispatchAttempts:stages.reduce((n,s)=>n+s.attempts.length,0),attemptBudget:plan.length,billingVerified:false,qualityVerified:false}}
 };
}
export function mountPrivateDual({begin,complete,fail}){
 const group=document.createElement('section');group.setAttribute('aria-label','Experimental private routing');
 const label=document.createElement('label');label.textContent='Private task type ';
 const select=document.createElement('select');select.id='private-dual-kind';
 for(const [value,name] of [['auto','Automatic — detect task type'],['general','General answer'],['coding','Coding'],['compare','Compare both models'],['engineering','Experimental draft, review and correct']])select.add(new Option(name,value));
 if(byKey('document-classification'))select.add(new Option('Document or picture classification (local, experimental)','document-classification'));
 label.append(select);
 const imageLabel=document.createElement('label');imageLabel.textContent='Choose a local PNG or JPEG image ';
 const imageInput=document.createElement('input');imageInput.type='file';imageInput.id='private-document-file';imageInput.accept='image/png,image/jpeg';imageInput.setAttribute('aria-label','Choose local document image');imageLabel.append(imageInput);
 imageLabel.hidden=true;
 const parallelLabel=document.createElement('label');const parallel=document.createElement('input');parallel.type='checkbox';parallel.id='private-dual-parallel';parallelLabel.append(parallel,document.createTextNode(' Request up to two simultaneous lightweight models (requires reported memory of at least 8 GiB; unknown or lower memory stays sequential).'));
 const explanation=document.createElement('p');explanation.id='private-dual-route';explanation.setAttribute('aria-live','polite');
 const updateRoute=()=>{const imageMode=select.value==='document-classification';imageLabel.hidden=!imageMode;if(imageMode){explanation.textContent='Classify one local image as document or picture. Sequential only; no OCR, PDF parsing, broad image understanding or cloud fallback. Model scores are not certified accuracy.';return;}try{const r=resolvePrivateIntent($('prompt').value.trim(),select.value),p=resourcePolicy(navigator.deviceMemory,parallel.checked);explanation.textContent=r.kind+' · '+r.reason+' '+p.reason+(r.kind==='engineering'?' '+reviewWarning:'');}catch(e){explanation.textContent=e.message;}};
 $('prompt').addEventListener('input',updateRoute);select.onchange=()=>{if(select.value!=='document-classification')imageInput.value='';updateRoute();};parallel.onchange=updateRoute;
 const run=document.createElement('button');run.id='private-dual-run';run.type='button';run.textContent='Run private task';
 const cancel=document.createElement('button');cancel.id='private-dual-cancel';cancel.type='button';cancel.textContent='Cancel private task';cancel.disabled=true;
 const status=document.createElement('p');status.id='private-dual-status';status.dataset.state='idle';status.setAttribute('aria-live','polite');
 for(const c of config){const a=document.createElement('a');a.href=c.scope;a.textContent='Install '+c.key+' model';group.append(a,document.createTextNode(' '));}
 group.append(label,imageLabel,parallelLabel,explanation,run,cancel,status);$('prompt').after(group);updateRoute();
 let controller;
 run.onclick=async()=>{
  if(controller||!begin())return;
  const selection=select.value,imageMode=selection==='document-classification',task=imageMode?'Classify local image':$('prompt').value.trim(),resources=resourcePolicy(navigator.deviceMemory,imageMode?false:parallel.checked),file=imageMode?imageInput.files?.[0]:null;
  controller=new AbortController();run.disabled=true;select.disabled=true;parallel.disabled=true;imageInput.disabled=true;cancel.disabled=false;status.dataset.state='running';status.textContent='Checking installed models and routing locally…';
  const active=controller;let timedOut=false;
  const deadline=setTimeout(()=>{timedOut=true;active.abort(new Error('Private task exceeded time budget.'));},resources.taskTimeoutMs);
  try{const route=imageMode?{kind:'document-classification',source:'manual',reason:'Explicit local image classification; narrow capability only.'}:resolvePrivateIntent(task,selection);const image=imageMode?await decodeLocalImage(file,active.signal).catch(e=>{if(active.signal.aborted)throw e;throw Error('Local image decode failed: '+e.message);}):null;const r=await execute(route,task,active.signal,resources,image);active.signal.throwIfAborted();complete(r);status.dataset.state=r.status==='review-required'?'complete':'error';status.textContent=r.status==='incomplete-workflow'?'Incomplete workflow · diagnostic only · no cloud fallback':r.status+' · no cloud fallback';}
  catch(e){const message=active.signal.aborted?(active.signal.reason?.message||'Private execution cancelled.'):(e?.message||'Private execution failed.');fail(message);status.dataset.state=active.signal.aborted&&!timedOut?'cancelled':'error';status.textContent=message;}
  finally{clearTimeout(deadline);controller=null;run.disabled=false;select.disabled=false;parallel.disabled=false;imageInput.disabled=false;imageInput.value='';cancel.disabled=true;updateRoute();}
 };
 cancel.onclick=()=>controller?.abort(new Error('Private execution cancelled.'));
}
