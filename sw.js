'use strict';
const CACHE_NAME = 'ratl-pwa-v4';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './logo.jpg',
  './assets/bg-arches.jpg',
  './assets/bg-light-mosque.jpg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // لا نخزّن طلبات Firebase أو لوحة التحكم أو الأرشيف أو البث المباشر
  if (
    url.origin !== self.location.origin ||
    url.pathname.includes('/admin') ||
    url.pathname.includes('/old/') ||
    url.pathname.includes('/api/')
  ) {
    return;
  }

  // استراتيجية Network-First لضمان ظهور أحدث البيانات والتعديلات دائمًا
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
