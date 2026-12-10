// Selected local video frames only; not continuous video understanding.
// Call from the #83 trusted resource owner with an active exclusive lease.
export const videoLimits=Object.freeze({bytes:16*1024*1024,seconds:30,sourcePixels:1920*1080,sourceSide:1920,outputSide:768,frames:6,deadlineMs:20000});
const allowed=['video/mp4','video/webm'];
export function validateTimestamps(timestamps,duration){
 if(!Array.isArray(timestamps)||timestamps.length<1||timestamps.length>videoLimits.frames||!Number.isFinite(duration)||duration<=0||duration>videoLimits.seconds)throw Error('Video duration or frame count outside bounds');
 let previous=-1;
 for(const t of timestamps){if(!Number.isFinite(t)||t<0||t>=duration||t<=previous)throw Error('Choose strictly increasing in-range timestamps');previous=t;}
 return [...timestamps];
}
function wait(video,event,signal,begin){
 return new Promise((resolve,reject)=>{
  const finish=error=>{clearTimeout(timer);video.removeEventListener(event,ok);video.removeEventListener('error',bad);signal.removeEventListener('abort',abort);error?reject(error):resolve();};
  const ok=()=>finish(),bad=()=>finish(Error('Local video decode failed: media error '+(video.error?.code??'unknown')+'; readyState '+video.readyState)),abort=()=>finish(signal.reason??new DOMException('Cancelled','AbortError'));
  const timer=setTimeout(()=>finish(Error('Local video decode timed out')),5000);
  video.addEventListener(event,ok,{once:true});video.addEventListener('error',bad,{once:true});signal.addEventListener('abort',abort,{once:true});
  if(signal.aborted){abort();return;}
  try{begin();}catch(e){finish(e);}
 });
}
export async function selectedVideoFrames(file,{consent,signal,timestamps,consume,env=globalThis}={}){
 if(consent!==true)throw Error('Explicit local video consent required');
 if(!signal||typeof consume!=='function')throw Error('Cancellation and sequential frame consumer required');
 signal.throwIfAborted();
 if(!(file instanceof env.Blob)||!allowed.includes(file.type)||file.size<32||file.size>videoLimits.bytes)throw Error('Unsupported local video file or byte limit');
 const video=env.document.createElement('video'),canvas=env.document.createElement('canvas');
 video.preload='auto';video.muted=true;video.playsInline=true;
 const combined=AbortSignal.any([signal,AbortSignal.timeout(videoLimits.deadlineMs)]);
 const url=env.URL.createObjectURL(file);
 try{
  // WebKit may decode detached media without presenting drawable frames.
  // Attach a bounded local video element for the lifetime of the operation.
  // No autoplay, audio, external source, or retained media after cleanup.
  video.width=1;video.height=1;video.setAttribute('aria-hidden','true');
  env.document.body.appendChild(video);
  if(!video.canPlayType(file.type))throw Error('Video container unsupported by this browser');
  await wait(video,'loadedmetadata',combined,()=>{video.src=url;video.load();});
  const times=validateTimestamps(timestamps,video.duration),width=video.videoWidth,height=video.videoHeight;
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>videoLimits.sourceSide||height>videoLimits.sourceSide||width*height>videoLimits.sourcePixels)throw Error('Video source dimensions outside bounds');
  if(video.readyState<2)await wait(video,'loadeddata',combined,()=>{});
  // Initial currentTime=0 does not prove a decoded frame was presented.
  // Force a genuine seek cycle before requesting the exact first frame.
  // Do not substitute a later timestamp or inspect pixels to decide when to stop.
  if(times[0]===0){
   await wait(video,'seeked',combined,()=>{video.currentTime=Math.min(.2,video.duration/2);});
   await wait(video,'seeked',combined,()=>{video.currentTime=0;});
  }
  const scale=Math.min(1,videoLimits.outputSide/Math.max(width,height));
  canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  const context=canvas.getContext('2d',{alpha:false});if(!context)throw Error('Canvas unavailable');
  const receipts=[];
  for(const [index,requestedTime] of times.entries()){
   combined.throwIfAborted();
   if(Math.abs(video.currentTime-requestedTime)>0.0001||video.seeking)await wait(video,'seeked',combined,()=>{video.currentTime=requestedTime;});
   if(video.readyState<2)await wait(video,'loadeddata',combined,()=>{video.preload='auto';});
   // A seeked event can precede compositor presentation in Chromium.
   // Yield two animation frames, with a bounded deadline and cancellation.
   await new Promise((resolve,reject)=>{
    let id;const done=error=>{clearTimeout(timer);if(id!==undefined)env.cancelAnimationFrame(id);combined.removeEventListener('abort',abort);error?reject(error):resolve();};
    const abort=()=>done(combined.reason);
    const timer=setTimeout(()=>done(Error('Frame presentation timed out')),2000);
    combined.addEventListener('abort',abort,{once:true});if(combined.aborted){abort();return;}
    id=env.requestAnimationFrame(()=>{id=env.requestAnimationFrame(()=>done());});
   });
   combined.throwIfAborted();
   if(video.readyState<2||video.seeking)throw Error('Frame unavailable');
   context.drawImage(video,0,0,canvas.width,canvas.height);
   const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Frame encoding failed')),'image/png'));
   combined.throwIfAborted();
   const metadata=Object.freeze({index,requestedTime,mediaPosition:video.currentTime,sourceWidth:width,sourceHeight:height,width:canvas.width,height:canvas.height,kind:'selected-frame',exactEncodedTimestampVerified:false});
   // Sequential consumer must settle on abort; it must not retain or queue frames.
   await consume(blob,metadata,combined);
   combined.throwIfAborted();receipts.push(metadata);
  }
  return receipts;
 }finally{video.pause();video.removeAttribute('src');video.load();env.URL.revokeObjectURL(url);video.remove();canvas.width=canvas.height=0;}
}
