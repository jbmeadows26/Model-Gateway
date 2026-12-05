// Model-free controller. A forced stop is never a completed model answer.
export function runIsolated({createWorker, request, deadlineMs, graceMs=100, signal, onProgress=()=>{}, schedule=setTimeout, unschedule=clearTimeout}) {
 if(!Number.isFinite(deadlineMs)||deadlineMs<=0||!Number.isFinite(graceMs)||graceMs<0)throw Error('Invalid watchdog limits');
 return new Promise(resolve=>{
  let worker, deadline, grace, stopping=null, settled=false;
  function settle(state, detail=null){
   if(settled)return;settled=true;unschedule(deadline);unschedule(grace);
   signal?.removeEventListener('abort',cancel);
   let cleanupError=null;
   if(worker){try{worker.removeEventListener('message',message);worker.removeEventListener('error',crash);worker.removeEventListener('messageerror',crash);}catch(e){cleanupError=String(e);}
    try{worker.terminate();}catch(e){cleanupError=String(e);}}
   resolve({state,detail,cleanupError,accepted:false});
  }
  function stop(state){
   if(settled||stopping)return;stopping=state;unschedule(deadline);
   try{worker.postMessage({type:'cancel'});}catch{settle(state,{forced:true});return;}
   if(!settled)grace=schedule(()=>settle(state,{forced:true}),graceMs);
  }
  function cancel(){stop('cancelled');}
  function message(event){
   if(settled)return;
   const m=event.data;
   if(stopping){if(m?.type==='cancelled')settle(stopping,{forced:false});return;}
   if(m?.type==='result')settle('returned',m.result);
   else if(m?.type==='error')settle('runtime-error',m.error??null);
   else if(m?.type==='cancelled')settle('unexpected-cancel');
   else if(m?.type==='progress'){try{onProgress(m.value);}catch(e){settle('protocol-error',{message:String(e)});}}
   else settle('protocol-error');
  }
  function crash(event){settle(stopping??'worker-crash',{message:event?.message??null,forced:!!stopping});}
  if(signal?.aborted){settle('cancelled',{notStarted:true});return;}
  try{
   worker=createWorker();
   worker.addEventListener('message',message);worker.addEventListener('error',crash);worker.addEventListener('messageerror',crash);
   signal?.addEventListener('abort',cancel,{once:true});
   deadline=schedule(()=>stop('timed-out'),deadlineMs);
   if(signal?.aborted){cancel();return;}
   worker.postMessage({type:'run',request});
  }catch(e){settle(stopping??'worker-start-failed',{message:String(e)});}
 });
}
