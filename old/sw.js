const CACHE_NAME = 'quran-v1';
self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(['index.html'])));
});
self.addEventListener('fetch', (e) => {
    // Network first approach لحماية بيانات Firebase من التخزين الخاطئ
    e.respondWith(
        fetch(e.request).catch(() => caches.match(e.request))
    );
});
