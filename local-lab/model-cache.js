// Shared by the installer, dedicated runtime worker and offline service worker.
// Bound individual CacheStorage writes to 16 MiB. Publish the index only after
// all chunks are stored; installation failure deletes the entire model cache.
(() => {
 const CHUNK = 16 * 1024 * 1024;
 const key = (url, index) => {const u=new URL(url);u.searchParams.set("__eg_chunk",String(index));return u.href;};
 const mime = url => new URL(url).pathname.endsWith(".json")?"application/json":"application/octet-stream";
 async function put(cache,url,bytes,signal){
  signal?.throwIfAborted();
  if(bytes.byteLength<=CHUNK){
   await cache.put(url,new Response(new Blob([bytes]),{headers:{"Content-Type":mime(url)}}));return;
  }
  const count=Math.ceil(bytes.byteLength/CHUNK);
  for(let i=0;i<count;i++){
   signal?.throwIfAborted();
   const part=new Uint8Array(bytes,i*CHUNK,Math.min(CHUNK,bytes.byteLength-i*CHUNK));
   await cache.put(key(url,i),new Response(new Blob([part])));
  }
  signal?.throwIfAborted();
  await cache.put(url,new Response(null,{headers:{"X-EG-Chunk-Count":String(count),"X-EG-Byte-Length":String(bytes.byteLength)}}));
 }
 async function match(cache,url){
  const index=await cache.match(url);
  if(!index)return undefined;
  const marker=index.headers.get("X-EG-Chunk-Count");
  if(marker===null)return index;
  const count=Number(marker),size=Number(index.headers.get("X-EG-Byte-Length"));
  if(!Number.isSafeInteger(size)||size<=CHUNK||size>=1900000000||!Number.isSafeInteger(count)||count!==Math.ceil(size/CHUNK))return undefined;
  const parts=[];
  for(let i=0;i<count;i++){
   const response=await cache.match(key(url,i));if(!response)return undefined;
   const part=await response.blob();
   if(part.size!==Math.min(CHUNK,size-i*CHUNK))return undefined;
   parts.push(part);
  }
  return new Response(new Blob(parts,{type:mime(url)}),{headers:{"Content-Type":mime(url),"Content-Length":String(size)}});
 }
 globalThis.egModelCache=Object.freeze({put,match});
})();
