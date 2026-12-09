import {executePrivateModel} from './resource-preview-bridge.mjs';
export function mountPrivateWorkspace({begin,complete,fail}){
 const button=document.createElement('button');button.type='button';button.id='private-model-run';button.textContent='Run installed private model';
 const prompt=document.getElementById('prompt'),result=document.createElement('pre');result.id='private-model-result';result.dataset.state='idle';result.setAttribute('aria-live','polite');
 const cancel=document.createElement('button');cancel.type='button';cancel.id='private-model-cancel';cancel.textContent='Cancel private run';cancel.disabled=true;let active;
 // Public QA receipt metadata only: no prompt or response bytes.
 const receipt=document.createElement('output');receipt.id='resource-receipt';receipt.hidden=true;
 button.onclick=async()=>{if(active||button.disabled)return;const task=prompt.value.trim();if(!task||!begin(task))return;
 active=new AbortController();const c=active,events=[];button.disabled=true;cancel.disabled=false;result.dataset.state='verifying';result.textContent='Verifying installed model…';receipt.textContent='[]';
 try{const value=await executePrivateModel({task,signal:c.signal,onProgress:message=>{result.dataset.state='running';result.textContent=message;},onReceipt:e=>{events.push(e);receipt.textContent=JSON.stringify(events);}});c.signal.throwIfAborted();complete(task,value.answer,value.manifest);result.dataset.state='complete';result.textContent=value.answer;}
 catch(e){result.dataset.state=c.signal.aborted?'cancelled':'error';result.textContent=c.signal.aborted?'Private execution cancelled.':e.message;fail(result.textContent);}
 finally{active=null;button.disabled=false;cancel.disabled=true;}
 };
 cancel.onclick=()=>active?.abort(Error('Private execution cancelled.'));
 prompt.after(button,cancel,result,receipt);
}
