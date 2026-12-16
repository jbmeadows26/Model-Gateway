// Detect corrupted runtime assets against the build manifest. This is not a
// defense against a compromised origin that can replace the manifest and code.
(()=>{
 const pattern=/^vendor\/(?:transformers\.min\.js|ort-wasm[^/]+\.(?:mjs|wasm))$/;
 function validate(m){
  const list=m.runtimeFiles,hashes=m.runtimeHashes;
  if(!Array.isArray(list)||!list.length||!hashes||typeof hashes!=="object"||new Set(list).size!==list.length||Object.keys(hashes).length!==list.length||!list.includes("vendor/transformers.min.js")||!list.includes("vendor/ort-wasm-simd-threaded.jsep.mjs")||!list.includes("vendor/ort-wasm-simd-threaded.jsep.wasm")||list.some(p=>!pattern.test(p)||!Object.hasOwn(hashes,p)||!/^[a-f0-9]{64}$/.test(hashes[p])))throw Error("Runtime integrity manifest invalid.");
 }
 async function bytes(response,expected,path){
  if(!response?.ok)throw Error("Runtime integrity failed: "+path);
  const data=await response.arrayBuffer();
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),n=>n.toString(16).padStart(2,"0")).join("");
  if(actual!==expected)throw Error("Runtime integrity failed: "+path);
  return data;
 }
 async function check(cache,scope,m){
  validate(m);
  for(const path of m.runtimeFiles)await bytes(await cache.match(new URL(path,scope).href),m.runtimeHashes[path],path);
 }
 globalThis.egRuntimeIntegrity=Object.freeze({validate,bytes,check});
})();
