const SHELL='eg-gemma4-vision-shell-v1';
self.addEventListener('install',e=>e.waitUntil((async()=>{const paths=await(await fetch('/shell.json')).json(),cache=await caches.open(SHELL);for(const p of paths){const r=await fetch(p);if(!r.ok)throw Error('Missing runtime '+p);await cache.put(p,r);}await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(u.origin!==self.location.origin||e.request.method!=='GET'||u.pathname.startsWith('/chunks/'))return;e.respondWith((async()=>{const r=await(await caches.open(SHELL)).match(u.pathname);if(!r)return new Response('Not cached',{status:404});return r;})());});
