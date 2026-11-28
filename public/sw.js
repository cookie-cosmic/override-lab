// Keep notification clicks, but never cache HTML or bundled assets. Vite replaces hashed
// assets on deployment, so a cached shell can otherwise point at files that no longer exist.
self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('override-lab-shell-')).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || request.mode !== 'navigate') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  event.respondWith(fetch(request).catch(() => new Response(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Override Lab is offline</title><body style="font:16px system-ui;background:#0b0f16;color:#f3f6fc;max-width:34rem;margin:15vh auto;padding:1rem"><h1>You are offline</h1><p>Reconnect to load Override Lab and your latest team data.</p><button onclick="location.reload()" style="padding:10px 18px">Try again</button></body></html>',
    { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } }
  )))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => (list.length ? list[0].focus() : self.clients.openWindow('/#/match-day?tab=schedule'))))
})
