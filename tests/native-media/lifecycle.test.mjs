import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureLimits,startMicrophone,microphoneSupport} from '../../scripts/native-media/microphone.mjs';
import {readPcm16Wav,wavForTranscription} from '../../scripts/native-media/wav.mjs';
// Controlled lifecycle mocks, NOT model inference or native-device evidence.
function fixture({request,format=true}={}) {
  const track=Object.assign(new EventTarget(),{readyState:'live',stop(){this.readyState='ended';}});
  const stream={getTracks:()=>[track]};
  const document=Object.assign(new EventTarget(),{visibilityState:'visible'});
  let calls=0,rec;
  class Recorder {
    static isTypeSupported(){return format;}
    constructor(s,{mimeType}){rec=this;this.mimeType=mimeType;this.state='inactive';}
    start(){this.state='recording';}
    stop(){this.state='inactive';queueMicrotask(()=>this.onstop?.());}
    emit(size){this.ondataavailable?.({data:new Blob([new Uint8Array(size)])});}
  }
  const env={isSecureContext:true,navigator:{mediaDevices:{getUserMedia:opts=>{calls++;assert.deepEqual(opts,{audio:true,video:false});return request?request():Promise.resolve(stream);}}},document,MediaRecorder:Recorder,setTimeout,clearTimeout};
  const controller=new AbortController();
  return {env,track,stream,document,controller,get calls(){return calls;},get rec(){return rec;},start:()=>startMicrophone({consent:true,signal:controller.signal,env})};
}
test('no explicit consent: never requests microphone',async()=>{
  const f=fixture();await assert.rejects(startMicrophone({consent:false,signal:f.controller.signal,env:f.env}),/consent/);assert.equal(f.calls,0);
});
test('unsupported codec: no permission request',async()=>{
  const f=fixture({format:false});assert.deepEqual(microphoneSupport(f.env).formats,[]);await assert.rejects(f.start(),/format/);assert.equal(f.calls,0);
});
test('permission denial remains rejection',async()=>{
  const f=fixture({request:()=>Promise.reject(new DOMException('Denied','NotAllowedError'))});await assert.rejects(f.start(),{name:'NotAllowedError'});
});
test('normal stop returns bounded local blob and ends tracks',async()=>{
  const f=fixture(),s=await f.start();f.rec.emit(32);s.stop();s.stop();const blob=await s.result;assert.equal(blob.size,32);assert.equal(f.track.readyState,'ended');assert.equal(blob.type,'audio/webm;codecs=opus');
});
test('late permission grant after cancellation releases track',async()=>{
  let grant;const f=fixture({request:()=>new Promise(resolve=>{grant=resolve;})});const p=f.start();f.controller.abort();grant(f.stream);await assert.rejects(p,{name:'AbortError'});await Promise.resolve();assert.equal(f.track.readyState,'ended');
});
test('cancel, hidden document and ended track reject and release',async()=>{
  for(const kind of ['cancel','hide','end']){
    const f=fixture(),s=await f.start();f.rec.emit(8);
    if(kind==='cancel')s.cancel();
    if(kind==='hide'){f.document.visibilityState='hidden';f.document.dispatchEvent(new Event('visibilitychange'));}
    if(kind==='end')f.track.dispatchEvent(new Event('ended'));
    await assert.rejects(s.result);assert.equal(f.track.readyState,'ended');
  }
});
test('byte overflow and empty recording reject',async()=>{
  for(const n of [0,captureLimits.maxBytes+1]){
    const f=fixture(),s=await f.start();if(n)f.rec.emit(n);s.stop();await assert.rejects(s.result);assert.equal(f.track.readyState,'ended');
  }
});
function wav({rate=16000,frames=4000,channels=1,silence=false}={}){
  const b=new ArrayBuffer(44+frames*channels*2),v=new DataView(b);
  const put=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i));};
  put(0,'RIFF');v.setUint32(4,b.byteLength-8,true);put(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,rate,true);v.setUint32(28,rate*channels*2,true);v.setUint16(32,channels*2,true);v.setUint16(34,16,true);put(36,'data');v.setUint32(40,b.byteLength-44,true);
  if(!silence)for(let i=44;i<b.byteLength;i+=2)v.setInt16(i,4096,true);return b;
}
test('PCM16 bounds, mono conversion and exact silence rejection',async()=>{
  const x=readPcm16Wav(wav({channels:2}));assert.equal(x.mono.length,4000);assert.equal(x.mono[0],0.125);
  const signal=new AbortController().signal;
  const decoded=await wavForTranscription(new Blob([wav()]),{signal});assert.equal(decoded.samples.length,4000);
  await assert.rejects(wavForTranscription(new Blob([wav({silence:true})]),{signal}),/Silent/);
});
test('invalid, truncated, forged format and overlength rejected',()=>{
  const malformed=wav();new DataView(malformed).setUint32(40,0xffffffff,true);
  const compressed=wav();new DataView(compressed).setUint16(20,3,true);
  for(const b of [new ArrayBuffer(12),malformed,compressed,wav({frames:480001}),wav({frames:3999})])assert.throws(()=>readPcm16Wav(b));
});

import {recordingForTranscription} from '../../scripts/native-media/recorded-audio.mjs';
test('compressed uploads cannot impersonate a locally captured recording',async()=>{await assert.rejects(recordingForTranscription(new Blob([new Uint8Array(80)],{type:'audio/webm'}),{signal:new AbortController().signal}),/Untrusted recording/);});

import {validateTimestamps,videoLimits,selectedVideoFrames} from '../../scripts/native-media/video-frames.mjs';
test('selected video timestamps reject ambiguous, oversized and unordered requests',()=>{assert.deepEqual(validateTimestamps([0,1,2],3),[0,1,2]);for(const x of [[],[0,0],[2,1],[-1],[3],[NaN],Array.from({length:videoLimits.frames+1},(_,i)=>i)])assert.throws(()=>validateTimestamps(x,3));assert.throws(()=>validateTimestamps([0],31));});
test('video without consent or with unsupported type fails before decode',async()=>{const signal=new AbortController().signal;await assert.rejects(selectedVideoFrames(new Blob([new Uint8Array(64)],{type:'video/mp4'}),{signal,consume:async()=>{}}),/consent/);await assert.rejects(selectedVideoFrames(new Blob([new Uint8Array(64)],{type:'application/octet-stream'}),{consent:true,signal,consume:async()=>{}}),/Unsupported/);});

test('pagehide stops active capture and rejects late permission grants',async()=>{
 for(const pending of [true,false]){
  let grant;const f=fixture(pending?{request:()=>new Promise(r=>grant=r)}:{});
  const events=new EventTarget();f.env.addEventListener=events.addEventListener.bind(events);f.env.removeEventListener=events.removeEventListener.bind(events);
  if(pending){const p=f.start();events.dispatchEvent(new Event('pagehide'));grant(f.stream);await assert.rejects(p,{name:'AbortError'});await Promise.resolve();}
  else{const s=await f.start();f.rec.emit(16);events.dispatchEvent(new Event('pagehide'));await assert.rejects(s.result,{name:'AbortError'});}
  assert.equal(f.track.readyState,'ended');
 }
});
