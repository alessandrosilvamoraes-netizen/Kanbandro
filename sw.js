"use strict";
/* Kanbandro PWA — service worker (cache offline do app shell).
   Caminhos relativos: funciona na raiz ou em subpasta (/kanbandro/). */
const CACHE = "kanbandro-v28";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./drive-sync-v28.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-180.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Google (login/Drive) e qualquer origem externa: rede direta, sem cache.
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    // Página: rede primeiro (pega versão nova), cache como reserva offline.
    event.respondWith(
      fetch(req)
        .then(resp => {
          const copy = resp.clone();
          caches.open(CACHE).then(c => c.put("./index.html", copy));
          return resp;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }
  // Arquivos do app: cache primeiro, atualiza em segundo plano.
  event.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req).then(resp => {
        if (resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return resp;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
