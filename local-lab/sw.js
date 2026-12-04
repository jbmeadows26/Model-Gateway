importScripts("./runtime-integrity.js");
const scope=new URL(self.registration.scope), shell="eg-local-shell-v1", models="eg-local-model-v1-smollm2";
const url=f=>new URL(f,scope).href;
self.addEventListener("install",event=>event.waitUntil((async()=>{
 const res=await fetch(url("manifest.json"),{cache:"no-store"});if(!res.ok)throw Error("Missing runtime manifest");
 const m=await res.json(),c=await caches.open(shell);
 globalThis.egRuntimeIntegrity.validate(m);
 await c.addAll(["./","index.html","lab.css","lab.mjs","worker.mjs","runtime-integrity.js","manifest.json",...m.runtimeFiles].map(url));
 try{await globalThis.egRuntimeIntegrity.check(c,scope,m);}catch(error){await caches.delete(shell);throw error;}
 await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=="GET"||u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname))return;
 const relative=u.pathname.slice(scope.pathname.length);
 if(relative.startsWith("models/")){
  event.respondWith((async()=>await (await caches.open(models)).match(req.url)||new Response("Model not installed",{status:404}))());return;
 }
 event.respondWith((async()=>await (await caches.open(shell)).match(req)||fetch(req))());
});