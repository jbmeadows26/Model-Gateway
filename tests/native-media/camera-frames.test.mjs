import test from 'node:test';
import assert from 'node:assert/strict';
import {selectedCameraFrames,validateCameraOffsets} from '../../scripts/native-media/camera-frames.mjs';
function fixture(request){
 const track=Object.assign(new EventTarget(),{kind:'video',readyState:'live',stop(){this.readyState='ended';}});
 const stream={getTracks:()=>[track]},document=Object.assign(new EventTarget(),{visibilityState:'visible'});
 let calls=0;const events=new EventTarget();
 const env={isSecureContext:true,document,navigator:{mediaDevices:{getUserMedia:o=>{calls++;assert.equal(o.audio,false);assert.equal(o.video.width.max,1920);return request?request():Promise.resolve(stream);}}},setTimeout,clearTimeout,performance,addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events)};
 const controller=new AbortController();
 return {track,stream,document,env,controller,events,get calls(){return calls;},start:()=>selectedCameraFrames({consent:true,signal:controller.signal,offsets:[0],consume:async()=>{},env})};
}
test('camera offsets bounded and strictly increasing',()=>{assert.deepEqual(validateCameraOffsets([0,.5,9]),[0,.5,9]);for(const x of [[],[0,0],[1,0],[10],[NaN],[-1],[0,1,2,3,4,5,6]])assert.throws(()=>validateCameraOffsets(x));});
test('no consent and hidden document never request camera',async()=>{const f=fixture();await assert.rejects(selectedCameraFrames({consent:false,signal:f.controller.signal,offsets:[0],consume:async()=>{},env:f.env}),/consent/);f.document.visibilityState='hidden';await assert.rejects(f.start(),/Visible/);assert.equal(f.calls,0);});
test('permission denial is not promoted to a capture',async()=>{const f=fixture(()=>Promise.reject(new DOMException('Denied','NotAllowedError')));await assert.rejects(f.start(),{name:'NotAllowedError'});});
test('late camera grant after abort, hide or pagehide stops tracks',async()=>{for(const kind of ['abort','hide','pagehide']){let grant;const f=fixture(()=>new Promise(r=>grant=r));const p=f.start();if(kind==='abort')f.controller.abort();else if(kind==='hide'){f.document.visibilityState='hidden';f.document.dispatchEvent(new Event('visibilitychange'));}else f.events.dispatchEvent(new Event('pagehide'));grant(f.stream);await assert.rejects(p,{name:'AbortError'});await Promise.resolve();assert.equal(f.track.readyState,'ended');}});
test('unexpected audio track rejected and stopped',async()=>{const f=fixture();f.track.kind='audio';await assert.rejects(f.start(),/Unexpected camera stream/);assert.equal(f.track.readyState,'ended');});
