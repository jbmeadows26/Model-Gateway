import {captureLimits,isLocalRecording} from './microphone.mjs';
// Only bytes originating in this page's explicit bounded capture are eligible.
// Arbitrary compressed uploads are intentionally excluded.
export async function recordingForTranscription(blob,{signal,env=globalThis}={}){
  if(!signal)throw Error('AbortSignal required');
  signal.throwIfAborted();
  if(!isLocalRecording(blob)||!blob.size||blob.size>captureLimits.maxBytes)throw Error('Untrusted recording');
  const bytes=await blob.arrayBuffer();
  signal.throwIfAborted();
  const ctx=new env.OfflineAudioContext(1,16000,16000);
  const decoded=await ctx.decodeAudioData(bytes);
  signal.throwIfAborted();
  if(decoded.sampleRate!==16000||decoded.length<4000||decoded.length>480000||![1,2].includes(decoded.numberOfChannels))throw Error('Unsupported captured audio');
  const samples=new Float32Array(decoded.length);
  for(let ch=0;ch<decoded.numberOfChannels;ch++){
    const values=decoded.getChannelData(ch);
    for(let i=0;i<samples.length;i++)samples[i]+=values[i]/decoded.numberOfChannels;
  }
  if(!samples.every(Number.isFinite))throw Error('Invalid captured audio samples');
  if(samples.every(x=>x===0))throw Error('Silent audio');
  return {samples,sampleRate:16000,duration:samples.length/16000};
}
