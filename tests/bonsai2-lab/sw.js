const SHELL='eg-bonsai2-lab-shell-v1';
const paths=['/','/index.html','/app.mjs','/engine.mjs','/manifest.json'];
self.addEventListener('install',e=>e.waitUntil((async()=>{await (await caches.open(SHELL)).addAll(paths);await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(u.origin===self.location.origin&&e.request.method==='GET'&&paths.includes(u.pathname)){e.respondWith((async()=>{const r=await (await caches.open(SHELL)).match(u.pathname);if(!r)throw Error('Missing verified shell');return r;})());}});
