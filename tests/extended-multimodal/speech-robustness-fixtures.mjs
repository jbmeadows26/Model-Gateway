// Deterministic, test-only transforms of a hash-pinned human speech recording.
// No synthesized speech, model output manipulation, or reference text in the audio.
import assert from 'node:assert/strict';
export const RATE=16000;
export function pcmWav(samples){assert(samples.length>=4000&&samples.length<=480000);const b=Buffer.alloc(44+samples.length*2);b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(RATE,24);b.writeUInt32LE(RATE*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(samples.length*2,40);let clipped=0;for(let i=0;i<samples.length;i++){const v=samples[i];assert(Number.isFinite(v));if(Math.abs(v)>1)clipped++;b.writeInt16LE(Math.round(Math.max(-1,Math.min(1,v))*32767),44+i*2)}assert.equal(clipped,0,'Fixture would clip');return b}
export function rms(a){assert(a.length);return Math.sqrt(a.reduce((n,x)=>n+x*x,0)/a.length)}
export function speed(a,factor){assert(factor>0);return Float32Array.from({length:Math.floor(a.length/factor)},(_,i)=>{const p=i*factor,k=Math.floor(p);return a[k]+(a[Math.min(k+1,a.length-1)]-a[k])*(p-k)})}
export function noise(a,snrDb,seed=0x5eeda11){assert(rms(a)>0);let state=seed>>>0;const n=Float32Array.from({length:a.length},()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/2147483648-1});const gain=rms(a)/(rms(n)*10**(snrDb/20));const mixed=Float32Array.from(a,(v,i)=>v+n[i]*gain);const peak=mixed.reduce((p,x)=>Math.max(p,Math.abs(x)),0);return {samples:Float32Array.from(mixed,v=>v*Math.min(1,0.98/peak)),snrDb}};
export function robustnessCases(samples,reference){assert(samples.length>=160000&&samples.length<=200000);assert(rms(samples)>0);const base=Float32Array.from(samples,v=>v*0.8);const repeated=new Float32Array(base.length*2+RATE/2);repeated.set(base);repeated.set(base,base.length+RATE/2);const noisy=noise(base,15);return [
{id:'quiet-20db',samples:Float32Array.from(base,v=>v*0.1),reference,transform:{gainDb:-20,baseGain:0.8}},
{id:'fast-125-percent',samples:speed(base,1.25),reference,transform:{speed:1.25,pitchChanges:true}},
{id:'slow-80-percent',samples:speed(base,0.8),reference,transform:{speed:0.8,pitchChanges:true}},
{id:'noise-15db-snr',samples:noisy.samples,reference,transform:{snrDb:15,seed:'0x5eeda11',kind:'seeded white noise'}},
{id:'long-repeated-speech',samples:repeated,reference:reference+' '+reference,transform:{repetitions:2,gapSeconds:0.5,sameSpeaker:true}}
].map(c=>({...c,bytes:pcmWav(c.samples),durationSeconds:c.samples.length/RATE,rms:rms(c.samples)}));}
