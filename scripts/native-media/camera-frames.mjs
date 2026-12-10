// Explicitly authorized local camera stills. No recorder, audio, network or inference.
// Invoke inside the existing trusted exclusive device-resource lease, from a user gesture.
import {videoLimits} from './video-frames.mjs';
export const cameraLimits=Object.freeze({frames:6,seconds:10,deadlineMs:20000,permissionMs:15000});
const abortError=()=>new DOMException('Camera capture cancelled','AbortError');
export function validateCameraOffsets(offsets){
 if(!Array.isArray(offsets)||offsets.length<1||offsets.length>cameraLimits.frames)throw Error('Invalid selected camera frame count');
 let prev=-1;
 for(const n of offsets){if(!Number.isFinite(n)||n<0||n>=cameraLimits.seconds||n<=prev)throw Error('Choose increasing bounded camera offsets');prev=n;}
 return [...offsets];
}
const stop=stream=>{for(const t of stream?.getTracks()??[])t.stop();};
function bounded(p,signal,ms,env){
 return new Promise((resolve,reject)=>{
  let done=false;
  const finish=(err,value)=>{if(done)return;done=true;env.clearTimeout(timer);signal.removeEventListener('abort',cancel);err?reject(err):resolve(value);};
  const cancel=()=>finish(signal.reason??abortError());
  const timer=env.setTimeout(()=>finish(Error('Camera operation timed out')),ms);
  signal.addEventListener('abort',cancel,{once:true});
  Promise.resolve(p).then(v=>finish(null,v),e=>finish(e));
  if(signal.aborted)cancel();
 });
}
function delay(ms,signal,env){return new Promise((resolve,reject)=>{
 let timer;const cancel=()=>{env.clearTimeout(timer);signal.removeEventListener('abort',cancel);reject(signal.reason??abortError());};
 signal.addEventListener('abort',cancel,{once:true});
 if(signal.aborted){cancel();return;}
 timer=env.setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},Math.max(0,ms));
});}
export async function selectedCameraFrames({consent,signal,offsets,consume,env=globalThis}={}){
 if(consent!==true)throw Error('Explicit camera consent required');
 if(!signal||typeof consume!=='function')throw Error('Cancellation and sequential consumer required');
 const times=validateCameraOffsets(offsets);
 signal.throwIfAborted();
 if(!env.isSecureContext||env.document?.visibilityState!=='visible'||typeof env.navigator?.mediaDevices?.getUserMedia!=='function')throw Error('Visible secure camera context required');
 const active=new AbortController(),s=active.signal;
 const cancel=()=>active.abort(signal.reason??abortError()),hide=()=>{if(env.document.visibilityState!=='visible')active.abort(abortError());},pagehide=()=>active.abort(abortError());
 const ended=()=>active.abort(Error('Camera track ended'));
 let stream,video,canvas,tracks=[],deadline;
 signal.addEventListener('abort',cancel,{once:true});env.document.addEventListener('visibilitychange',hide);env.addEventListener?.('pagehide',pagehide,{once:true});
 try{
  if(signal.aborted)cancel();s.throwIfAborted();
  const request=env.navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:640,max:1920},height:{ideal:480,max:1080},frameRate:{ideal:15,max:30}}});
  try{stream=await bounded(request,s,cameraLimits.permissionMs,env);}
  catch(e){Promise.resolve(request).then(stop,()=>{});throw e;}
  s.throwIfAborted();hide();s.throwIfAborted();
  tracks=stream.getTracks();
  if(tracks.length!==1||tracks[0].kind!=='video'||tracks[0].readyState!=='live')throw Error('Unexpected camera stream');
  for(const t of tracks)t.addEventListener('ended',ended,{once:true});
  deadline=env.setTimeout(()=>active.abort(Error('Camera capture deadline exceeded')),cameraLimits.deadlineMs);
  video=env.document.createElement('video');canvas=env.document.createElement('canvas');
  video.muted=true;video.playsInline=true;video.width=1;video.height=1;video.setAttribute('aria-hidden','true');
  env.document.body.appendChild(video);video.srcObject=stream;
  await bounded(video.play(),s,5000,env);
  const start=env.performance.now(),receipts=[];
  for(const [index,requestedOffset] of times.entries()){
   await delay(start+requestedOffset*1000-env.performance.now(),s,env);
   // Wait for real decoded camera dimensions/readiness, not guessed device settings.
   const readyUntil=env.performance.now()+2000;
   while(video.readyState<2||!video.videoWidth||!video.videoHeight){if(env.performance.now()>=readyUntil)throw Error('Camera frame unavailable');await delay(25,s,env);}
   s.throwIfAborted();
   const width=video.videoWidth,height=video.videoHeight;
   if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>videoLimits.sourceSide||height>videoLimits.sourceSide||width*height>videoLimits.sourcePixels)throw Error('Camera source dimensions outside bounds');
   const scale=Math.min(1,videoLimits.outputSide/Math.max(width,height));canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
   const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Canvas unavailable');ctx.drawImage(video,0,0,canvas.width,canvas.height);
   const observedOffset=(env.performance.now()-start)/1000;
   const blob=await bounded(new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Camera frame encoding failed')),'image/png')),s,2000,env);
   s.throwIfAborted();
   if(blob.size<33||blob.size>5*1024*1024||blob.type!=='image/png')throw Error('Invalid camera frame encoding');
   const receipt=Object.freeze({index,requestedOffset,observedOffset,sourceWidth:width,sourceHeight:height,width:canvas.width,height:canvas.height,kind:'selected-camera-frame',exactEncodedTimestampVerified:false});
   // Consumer must settle on cancellation before the owning resource lease releases.
   await consume(blob,receipt,s);s.throwIfAborted();receipts.push(receipt);
  }
  return receipts;
 }finally{
  env.clearTimeout(deadline);
  signal.removeEventListener('abort',cancel);env.document.removeEventListener('visibilitychange',hide);env.removeEventListener?.('pagehide',pagehide);
  for(const t of tracks)t.removeEventListener('ended',ended);
  stop(stream);
  try{if(video){video.pause();video.srcObject=null;video.remove();}}finally{if(canvas)canvas.width=canvas.height=0;}
 }
}
