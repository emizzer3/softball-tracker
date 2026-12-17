// Production builds inject the complete asset list and a release-specific cache name.
const CACHE = 'softball-shell-dev'
const ASSETS = []
const root = self.registration.scope

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([root, ...ASSETS])))
})

// Wait until the previous app's tabs close before retiring its files.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key !== CACHE &&
      (key.startsWith('softball-shell-') || key === 'softball-v2')).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(root)) return
  if (request.mode === 'navigate' && new URL(request.url).pathname !== new URL(root).pathname) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const cached = await cache.match(request.mode === 'navigate' ? root : request.url)
    return cached || fetch(request)
  })())
})
