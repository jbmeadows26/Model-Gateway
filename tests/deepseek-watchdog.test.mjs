import test from 'node:test';
import assert from 'node:assert/strict';
import {runIsolated} from './deepseek-watchdog.mjs';
function setup({onPost,terminateError=false}={}){
 let clock=0,id=0,terminations=0;const timers=new Map(),listeners=new Map(),posts=[];
 const worker={addEventListener(t,f){listeners.set(t,f)},removeEventListener(t,f){if(listeners.get(t)===f)listeners.delete(t)},postMessage(m){posts.push(m);onPost?.(m,emit)},terminate(){terminations++;if(terminateError)throw Error('cleanup failed')}};
 function emit(type,data){listeners.get(type)?.(type==='message'?{data}:data)}
 function tick(ms){const end=clock+ms;while(true){const due=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;timers.delete(due[0]);clock=due[1].at;due[1].fn()}clock=end;}
 const options={createWorker:()=>worker,request:{prompt:'synthetic'},deadlineMs:100,graceMs:20,schedule:(fn,ms)=>{timers.set(++id,{fn,at:clock+ms});return id},unschedule:i=>timers.delete(i)};
 return {options,emit,tick,posts,terminated:()=>terminations,pending:()=>timers.size};
}
test('normal return does not certify completion or correctness',async()=>{const x=setup();const p=runIsolated(x.options);x.emit('message',{type:'result',result:{text:'answer'}});const r=await p;assert.equal(r.state,'returned');assert.equal(r.accepted,false);assert.equal(x.terminated(),1);assert.equal(x.pending(),0)});
test('reported runtime failure settles immediately',async()=>{const x=setup();const p=runIsolated(x.options);x.emit('message',{type:'error',error:'opaque'});assert.equal((await p).state,'runtime-error');assert.equal(x.pending(),0)});
test('hung operation is forcibly terminated after deadline plus grace',async()=>{const x=setup();const p=runIsolated(x.options);x.tick(100);assert.equal(x.posts.at(-1).type,'cancel');assert.equal(x.terminated(),0);x.tick(20);assert.deepEqual(await p,{state:'timed-out',detail:{forced:true},cleanupError:null,accepted:false});assert.equal(x.terminated(),1)});
test('late success cannot override timeout',async()=>{const x=setup();const p=runIsolated(x.options);x.tick(100);x.emit('message',{type:'result',result:'late'});x.tick(20);assert.equal((await p).state,'timed-out');assert.equal(x.terminated(),1)});
test('cooperative acknowledgement is cancellation not success',async()=>{const x=setup({onPost(m,emit){if(m.type==='cancel')emit('message',{type:'cancelled'})}});const c=new AbortController();const p=runIsolated({...x.options,signal:c.signal});c.abort();assert.deepEqual(await p,{state:'cancelled',detail:{forced:false},cleanupError:null,accepted:false});assert.equal(x.pending(),0)});
test('pre-aborted request starts no worker',async()=>{const x=setup();const c=new AbortController();c.abort();const r=await runIsolated({...x.options,signal:c.signal});assert.equal(r.state,'cancelled');assert.equal(x.posts.length,0)});
test('first terminal cause wins cancellation race',async()=>{const x=setup();const c=new AbortController();const p=runIsolated({...x.options,signal:c.signal});x.tick(100);c.abort();x.tick(20);assert.equal((await p).state,'timed-out')});
test('crash and malformed message fail closed',async()=>{for(const [event,data,state] of [['error',{message:'crash'},'worker-crash'],['messageerror',{},'worker-crash'],['message',{type:'bogus'},'protocol-error']]){const x=setup();const p=runIsolated(x.options);x.emit(event,data);assert.equal((await p).state,state);assert.equal(x.terminated(),1)}});
test('duplicate and late events do not produce new results',async()=>{const x=setup();const p=runIsolated(x.options);x.emit('message',{type:'result',result:'first'});x.emit('message',{type:'result',result:'second'});x.tick(1000);assert.equal((await p).detail,'first');assert.equal(x.terminated(),1)});
test('cleanup error is explicit, never accepted',async()=>{const x=setup({terminateError:true});const p=runIsolated(x.options);x.emit('message',{type:'result',result:'answer'});const r=await p;assert.match(r.cleanupError,/cleanup failed/);assert.equal(r.accepted,false)});
test('worker construction failure and invalid deadline',async()=>{const x=setup();assert.equal((await runIsolated({...x.options,createWorker(){throw Error('construction')}})).state,'worker-start-failed');assert.throws(()=>runIsolated({...x.options,deadlineMs:0}))});
