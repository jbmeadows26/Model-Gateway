import {captureLimits} from './microphone.mjs';
// Strict WAV upload admission. Unknown/compressed file types are not decoded.
// This parser accepts only PCM16 RIFF/WAVE, one or two channels.
export function readPcm16Wav(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength<44 || buffer.byteLength>captureLimits.maxBytes) throw Error('WAV byte limit or invalid header');
  const v=new DataView(buffer), ascii=(p,n)=>String.fromCharCode(...new Uint8Array(buffer,p,n));
  if(ascii(0,4)!=='RIFF'||ascii(8,4)!=='WAVE'||v.getUint32(4,true)!==buffer.byteLength-8) throw Error('Invalid RIFF/WAVE');
  let fmt,data;
  for(let p=12;p<buffer.byteLength;) {
    if(p+8>buffer.byteLength) throw Error('Truncated WAV chunk');
    const id=ascii(p,4),n=v.getUint32(p+4,true),start=p+8,end=start+n;
    if(end+(n%2)>buffer.byteLength) throw Error('Truncated WAV chunk');
    if(id==='fmt '){
      if(fmt||n!==16) throw Error('Unsupported or duplicate WAV format');
      fmt={format:v.getUint16(start,true),channels:v.getUint16(start+2,true),rate:v.getUint32(start+4,true),bytesPerSecond:v.getUint32(start+8,true),align:v.getUint16(start+12,true),bits:v.getUint16(start+14,true)};
    }else if(id==='data'){
      if(data) throw Error('Duplicate WAV data');
      data={start,n};
    }
    p=end+n%2;
  }
  if(!fmt||!data||fmt.format!==1||![1,2].includes(fmt.channels)||fmt.bits!==16||fmt.rate<8000||fmt.rate>48000||fmt.align!==fmt.channels*2||fmt.bytesPerSecond!==fmt.rate*fmt.align||data.n%fmt.align) throw Error('Unsupported PCM16 WAV format');
  const frames=data.n/fmt.align, duration=frames/fmt.rate;
  if(duration<0.25||duration>30) throw Error('Audio duration outside 0.25–30 seconds');
  const mono=new Float32Array(frames);
  for(let i=0;i<frames;i++)for(let ch=0;ch<fmt.channels;ch++) mono[i]+=v.getInt16(data.start+i*fmt.align+2*ch,true)/(32768*fmt.channels);
  return {mono,sampleRate:fmt.rate,duration};
}
// Resampling delegates to native audio processing (including downsampling).
// Caller must check resource admission before starting this operation.
export async function wavForTranscription(file,{signal,env=globalThis}={}) {
  if(!signal||signal.aborted)throw new DOMException('Decode cancelled','AbortError');
  if(!file||file.size>captureLimits.maxBytes||file.size<44)throw Error('WAV byte limit');
  const parsed=readPcm16Wav(await file.arrayBuffer());
  if(signal.aborted)throw new DOMException('Decode cancelled','AbortError');
  let samples=parsed.mono;
  if(parsed.sampleRate!==16000){
    const length=Math.round(parsed.duration*16000);
    const ctx=new env.OfflineAudioContext(1,length,16000);
    const source=ctx.createBufferSource(), b=ctx.createBuffer(1,samples.length,parsed.sampleRate);
    b.copyToChannel(samples,0);source.buffer=b;source.connect(ctx.destination);source.start();
    samples=(await ctx.startRendering()).getChannelData(0).slice();
  }
  if(signal.aborted)throw new DOMException('Decode cancelled','AbortError');
  if(samples.length<4000||samples.length>480000||!samples.every(Number.isFinite))throw Error('Unsupported decoded audio');
  // Only exact digital silence is classified here. No speech/noise inference.
  if(samples.every(x=>x===0))throw Error('Silent audio');
  return {samples,sampleRate:16000,duration:samples.length/16000};
}
