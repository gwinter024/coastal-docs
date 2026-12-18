const C='coastal-docs-v17';
const FILES=['./','index.html','manifest.json','icon-180.png','icon-192.png','icon-512.png','docs.json','asm.js','asm-spec.js','asm-ui.js','asm-draw.js','asm-draw-ui.js','logo.jpg','spec-template.json','vendor/pdf.min.js','vendor/pdf.worker.min.js','vendor/pdf-lib.min.js','vendor/jszip.min.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(FILES))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x))))));
self.addEventListener('fetch',e=>{
  if(new URL(e.request.url).origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request)));
});
