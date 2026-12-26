self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
 if(e.request.mode==='navigate'&&e.request.method==='GET')e.respondWith(fetch(e.request).catch(()=>new Response('Нет сети. Корзина сохранена на этом устройстве. Обновите страницу после подключения.',{headers:{'Content-Type':'text/plain;charset=utf-8'}})))
})
