importScripts("./runtime-integrity.js","./security-integrity.js");
const scope=new URL(self.registration.scope), shell="eg-local-shell-v1", models="eg-local-model-v1-smollm2";
const url=f=>new URL(f,scope).href;
self.addEventListener("install",event=>event.waitUntil((async()=>{
 const res=await fetch(url("manifest.json"),{cache:"no-store"});if(!res.ok)throw Error("Missing runtime manifest");
 const m=await res.json(),c=await caches.open(shell);
 globalThis.egRuntimeIntegrity.validate(m);
 await c.addAll(["./","index.html","lab.css","lab.mjs","worker.mjs","runtime-integrity.js","security-integrity.js","security-integrity.mjs","manifest.json",...m.runtimeFiles].map(url));
 try{await globalThis.egRuntimeIntegrity.check(c,scope,m);}catch(error){await caches.delete(shell);throw error;}
 await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=="GET"||u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname))return;
 const relative=u.pathname.slice(scope.pathname.length);
 // Executable runtime files must be returned from the same verified bytes,
 // never an unchecked cache response or a network fallback.
 if(relative.startsWith("vendor/")&&/\.(?:m?js|wasm)$/i.test(relative)){
  event.respondWith((async()=>{
   try{
    if(u.search)throw Error("Unexpected executable URL");
    const c=await caches.open(shell),mres=await c.match(url("manifest.json"));
    if(!mres?.ok)throw Error("Runtime manifest missing");
    const m=await mres.json();
    globalThis.egRuntimeIntegrity.validate(m);
    if(!Object.hasOwn(m.runtimeHashes,relative))throw Error("Unapproved executable");
    const bytes=await globalThis.egRuntimeIntegrity.bytes(await c.match(url(relative)),m.runtimeHashes[relative],relative);
    return new Response(bytes,{headers:{"Content-Type":relative.endsWith(".wasm")?"application/wasm":"text/javascript","X-Content-Type-Options":"nosniff"}});
   }catch{return new Response("Runtime executable integrity failed",{status:422});}
  })());return;
 }
 if(relative.startsWith("models/")){
  event.respondWith((async()=>{
   try{
    const manifestResponse=await (await caches.open(shell)).match(url("manifest.json"));
    if(!manifestResponse)throw Error("Model manifest unavailable");
    const expected=globalThis.egModelIntegrity.modelArtifactFor(await manifestResponse.json(),relative);
    if(!expected||u.search)return new Response("Model artifact not approved",{status:404});
    return await globalThis.egModelIntegrity.verifiedArtifact(await (await caches.open(models)).match(req.url),expected);
   }catch{return new Response("Model artifact integrity failed",{status:422});}
  })());return;
 }
 event.respondWith((async()=>await (await caches.open(shell)).match(req)||fetch(req))());
});