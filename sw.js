const key='flex-route-v3.2-'+self.registration.scope;
self.addEventListener('install',e=>e.waitUntil(caches.open(key).then(c=>c.addAll(['index.html','app.js','ocr.js','manifest.json','192.png','512.png'])).then(()=>self.skipWaiting())));
self.addEventListener('fetch',e=>{if(e.request.url.startsWith(self.registration.scope))e.respondWith(caches.open(key).then(async c=>(await c.match(e.request))||(e.request.mode==='navigate'&&await c.match('index.html'))||fetch(e.request)))});
