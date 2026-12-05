import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {runIsolated} from './deepseek-watchdog.mjs';
function realWorker(source){
 const node=new Worker(`const {parentPort}=require('node:worker_threads');${source}`,{eval:true});
 const listeners=new Map();let exit;
 const exited=new Promise(r=>{exit=r});node.once('exit',exit);
 return {exited,worker:{addEventListener(type,fn){const wrap=x=>fn(type==='message'?{data:x}:x);listeners.set(fn,wrap);node.on(type,wrap)},removeEventListener(type,fn){const wrap=listeners.get(fn);if(wrap)node.off(type,wrap)},postMessage(m){node.postMessage(m)},terminate(){void node.terminate()}}};
}
test('actual spinning worker is forcibly stopped, not accepted',async()=>{const x=realWorker(`parentPort.on('message',m=>{if(m.type==='run')while(true){}})`);const result=await runIsolated({createWorker:()=>x.worker,request:{},deadlineMs:150,graceMs:30});assert.equal(result.state,'timed-out');assert.equal(result.detail.forced,true);assert.equal(result.accepted,false);await x.exited});
test('actual worker can acknowledge cooperative cancellation',async()=>{const x=realWorker(`parentPort.on('message',m=>{if(m.type==='cancel')parentPort.postMessage({type:'cancelled'})})`);const result=await runIsolated({createWorker:()=>x.worker,request:{},deadlineMs:150,graceMs:1000});assert.equal(result.state,'timed-out');assert.equal(result.detail.forced,false);await x.exited});
test('actual worker result remains unqualified',async()=>{const x=realWorker(`parentPort.on('message',m=>{if(m.type==='run')parentPort.postMessage({type:'result',result:{synthetic:true}})})`);const result=await runIsolated({createWorker:()=>x.worker,request:{},deadlineMs:2000});assert.equal(result.state,'returned');assert.equal(result.accepted,false);await x.exited});
