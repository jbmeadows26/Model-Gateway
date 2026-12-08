// Local preprocessing for the exact SmolVLM and Whisper evaluation workers.
// These bounds match or narrow the pinned worker/installer contracts. No uploads.
const fail=()=>{throw Error('Unsupported or invalid local media.');};
const dimensions=(w,h)=>{if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>4096||h>4096)fail();return {w,h};};
export function inspectMedia(bytes,mime){
 if(!(bytes instanceof Uint8Array)||bytes.length<20||bytes.length>5000000)fail();
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),tag=(i,s)=>i+s.length<=bytes.length&&[...s].every((c,j)=>bytes[i+j]===c.charCodeAt(0));
 if(mime==='image/png'){
  if(bytes.length<33||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||d.getUint32(8)!==13||!tag(12,'IHDR'))fail();
  return dimensions(d.getUint32(16),d.getUint32(20));
 }
 if(mime==='image/jpeg'){
  if(bytes[0]!==255||bytes[1]!==216)fail();
  let p=2;
  while(p<bytes.length){
   if(bytes[p++]!==255)fail();
   while(bytes[p]===255)p++;
   const marker=bytes[p++];if(marker===218||marker===217||p+2>bytes.length)fail();
   const len=d.getUint16(p);if(len<2||p+len>bytes.length)fail();
   if([192,193,194].includes(marker)){if(len<8)fail();return dimensions(d.getUint16(p+5),d.getUint16(p+3));}
   p+=len;
  }
  fail();
 }
 if(mime==='audio/wav'){
  if(bytes.length<44||!tag(0,'RIFF')||!tag(8,'WAVE')||d.getUint32(4,true)+8!==bytes.length)fail();
  let p=12,fmt,data;
  while(p+8<=bytes.length){
   const len=d.getUint32(p+4,true),start=p+8,end=start+len;
   if(end+(len%2)>bytes.length)fail();
   if(tag(p,'fmt ')){
    if(fmt||len<16)fail();
    fmt={format:d.getUint16(start,true),channels:d.getUint16(start+2,true),rate:d.getUint32(start+4,true),byteRate:d.getUint32(start+8,true),align:d.getUint16(start+12,true),bits:d.getUint16(start+14,true)};
   }else if(tag(p,'data')){if(data!==undefined)fail();data=len;}
   p=end+(len%2);
  }
  if(p!==bytes.length||!fmt||!data||![1,2].includes(fmt.channels)||fmt.rate<8000||fmt.rate>96000||!((fmt.format===1&&[8,16,24,32].includes(fmt.bits))||(fmt.format===3&&fmt.bits===32))||fmt.align!==fmt.channels*fmt.bits/8||fmt.byteRate!==fmt.rate*fmt.align||data%fmt.align)fail();
  const duration=data/fmt.byteRate;if(duration<0.25||duration>30)fail();
  return {duration};
 }
 fail();
}
export async function prepareMedia({task,file,prompt='',signal}){
 signal.throwIfAborted();
 if(!(file instanceof Blob)||file.size<20||file.size>5000000)fail();
 if(task==='vision'&&(!['image/png','image/jpeg'].includes(file.type)||typeof prompt!=='string'||!prompt.trim()||prompt.length>1000))fail();
 if(task==='transcription'&&file.type!=='audio/wav')fail();
 if(!['vision','transcription'].includes(task))fail();
 const raw=await file.arrayBuffer();signal.throwIfAborted();const header=inspectMedia(new Uint8Array(raw),file.type);
 if(task==='vision'){
  const bitmap=await createImageBitmap(file);
  try{
   signal.throwIfAborted();dimensions(bitmap.width,bitmap.height);
   if(bitmap.width!==header.w||bitmap.height!==header.h)fail();
   const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height)),width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));
   const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)fail();
   ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.drawImage(bitmap,0,0,width,height);
   const rgba=ctx.getImageData(0,0,width,height).data,image=new Uint8Array(width*height*3);
   for(let i=0,j=0;i<rgba.length;i+=4){image[j++]=rgba[i];image[j++]=rgba[i+1];image[j++]=rgba[i+2];}
   signal.throwIfAborted();return {data:{prompt,image,width,height},transfer:[image.buffer],metadata:{kind:'image',width,height,bytes:file.size}};
  }finally{bitmap.close();}
 }
 const context=new OfflineAudioContext(1,16000,16000),decoded=await context.decodeAudioData(raw);
 signal.throwIfAborted();
 if(decoded.sampleRate!==16000||decoded.length<4000||decoded.length>480000||![1,2].includes(decoded.numberOfChannels)||Math.abs(decoded.duration-header.duration)>0.05)fail();
 const audio=new Float32Array(decoded.length);
 for(let c=0;c<decoded.numberOfChannels;c++){const samples=decoded.getChannelData(c);for(let i=0;i<audio.length;i++)audio[i]+=samples[i]/decoded.numberOfChannels;}
 if(!audio.every(Number.isFinite))fail();
 return {data:{audio},transfer:[audio.buffer],metadata:{kind:'audio',samples:audio.length,sampleRate:16000,bytes:file.size}};
}
