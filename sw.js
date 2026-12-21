const C='coastal-docs-v36';
const FILES=['./','index.html','manifest.json','icon-180.png','icon-192.png','icon-512.png','docs.json','asm.js','asm-spec.js','asm-fasten.js','asm-ui.js','asm-draw.js','asm-detail.js','asm-draw-ui.js','logo.jpg','carlisle-logo.jpg','spec-template.json','vendor/pdf.min.js','vendor/pdf.worker.min.js','vendor/pdf-lib.min.js','vendor/jszip.min.js'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(new URL(e.request.url).origin!==location.origin)return;
  // always ask the server (no browser cache) so a new version shows on the next open; cache is only for offline
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request)));
});
