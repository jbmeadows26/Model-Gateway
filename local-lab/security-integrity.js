// Verify the exact bytes returned to a consumer, not just cache presence.
// Expected digests must originate from a trusted, release-bound manifest.
async function verifiedArtifact(response, expected) {
  if (!expected || !Number.isSafeInteger(expected.size) || expected.size < 1 ||
      !['sha256', 'git-sha1'].includes(expected.kind) ||
      !(expected.kind === 'sha256' ? /^[a-f0-9]{64}$/ : /^[a-f0-9]{40}$/).test(expected.hash)) {
    throw new Error('Invalid trusted artifact metadata');
  }
  if (!response || response.status !== 200 || response.type === 'opaque') {
    throw new Error('Missing or unreadable cached artifact');
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== expected.size) throw new Error('Artifact size mismatch');
  const git = expected.kind === 'git-sha1';
  const input = git ? await new Blob([new TextEncoder().encode('blob ' + bytes.byteLength + '\0'), bytes]).arrayBuffer() : bytes;
  const digest = await crypto.subtle.digest(git ? 'SHA-1' : 'SHA-256', input);
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== expected.hash) throw new Error('Artifact digest mismatch');
  return new Response(bytes, {status: 200, headers: response.headers});
}

const modelId="HuggingFaceTB/SmolLM2-135M-Instruct";
const modelRevision="12fd25f77366fa6b3b4b768ec3050bf629380bac";
const modelPaths=["config.json","generation_config.json","tokenizer.json","tokenizer_config.json","special_tokens_map.json","onnx/model_quantized.onnx"];
function modelArtifactFor(manifest,relative){
 if(manifest?.model!==modelId||manifest.revision!==modelRevision||!Array.isArray(manifest.files)||manifest.files.length!==modelPaths.length||modelPaths.some(p=>manifest.files.filter(f=>f?.path===p).length!==1))throw Error("Invalid trusted model manifest");
 const weight=manifest.files.find(f=>f.path==="onnx/model_quantized.onnx");
 if(weight.kind!=="sha256"||weight.hash!=="ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39")throw Error("Invalid pinned model weights");
 return manifest.files.find(f=>relative==="models/"+modelId+"/"+f.path);
}

// Adapted from the existing pinned local-lab/model-cache.js at c410e593:
// fixed 16 MiB records, canonical chunk keys, index published last.
// The reviewed manifest, not the stored chunk index, determines the size.
const MODEL_CHUNK = 16 * 1024 * 1024;
const chunkKey=(url,i)=>{const u=new URL(url);u.searchParams.set("__eg_chunk",String(i));return u.href;};
const artifactMime=url=>new URL(url).pathname.endsWith(".json")?"application/json":"application/octet-stream";
async function storeArtifact(cache,url,bytes,signal,chunked=false){
 signal?.throwIfAborted();
 if(!chunked||bytes.byteLength<=MODEL_CHUNK){
  await cache.put(url,new Response(new Blob([bytes]),{headers:{"Content-Type":artifactMime(url)}}));return;
 }
 const count=Math.ceil(bytes.byteLength/MODEL_CHUNK);
 for(let i=0;i<count;i++){
  signal?.throwIfAborted();
  const part=bytes.slice(i*MODEL_CHUNK,Math.min((i+1)*MODEL_CHUNK,bytes.byteLength));
  await cache.put(chunkKey(url,i),new Response(new Blob([part])));
 }
 signal?.throwIfAborted();
 // Both installers delete the incomplete cache on any failure/cancellation.
 await cache.put(url,new Response(null,{headers:{"X-EG-Chunk-Count":String(count),"X-EG-Byte-Length":String(bytes.byteLength)}}));
}
async function storedArtifact(cache,url,expectedSize){
 if(!Number.isSafeInteger(expectedSize)||expectedSize<1||expectedSize>=700000000)throw Error("Invalid trusted artifact size");
 const index=await cache.match(url);
 if(!index)return undefined;
 if(index.status!==200||index.type==="opaque")throw Error("Unreadable stored artifact");
 const marker=index.headers.get("X-EG-Chunk-Count");
 if(marker===null)return index;
 const count=Math.ceil(expectedSize/MODEL_CHUNK);
 if(expectedSize<=MODEL_CHUNK||marker!==String(count)||index.headers.get("X-EG-Byte-Length")!==String(expectedSize))throw Error("Invalid stored chunk index");
 const parts=[];
 for(let i=0;i<count;i++){
  const res=await cache.match(chunkKey(url,i));
  if(!res||res.status!==200||res.type==="opaque")throw Error("Missing stored artifact chunk");
  const part=await res.blob();
  if(part.size!==Math.min(MODEL_CHUNK,expectedSize-i*MODEL_CHUNK))throw Error("Stored chunk size mismatch");
  parts.push(part);
 }
 return new Response(new Blob(parts,{type:artifactMime(url)}),{headers:{"Content-Type":artifactMime(url),"Content-Length":String(expectedSize)}});
}
async function verifiedStoredArtifact(cache,url,expected){
 return verifiedArtifact(await storedArtifact(cache,url,expected?.size),expected);
}
globalThis.egModelIntegrity=Object.freeze({verifiedArtifact,modelArtifactFor,storeArtifact,storedArtifact,verifiedStoredArtifact});
