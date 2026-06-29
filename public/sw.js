// Macro service worker — offline support
// Strategy:
//   - /_next/static & /_next/image  -> cache-first (immutable hashed assets)
//   - navigations & RSC fetches     -> network-first, fall back to cache, then offline.html
//   - everything else GET           -> network-first with cache fallback
// Bump VERSION to invalidate all caches on next deploy.

const VERSION = 'v1'
const STATIC_CACHE = `static-${VERSION}`
const PAGE_CACHE = `pages-${VERSION}`
const SHELL_CACHE = `shell-${VERSION}`

const SHELL_ASSETS = ['/offline.html', '/manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => !key.endsWith(VERSION)).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  )
})

function isStaticAsset(url) {
  return url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/_next/image')
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Never cache auth or AI API routes — they need the network.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE))
    return
  }

  const isRSC = request.headers.get('RSC') === '1'
  if (request.mode === 'navigate' || isRSC) {
    event.respondWith(networkFirst(request, PAGE_CACHE))
  }
})

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName)
  const cached = await cache.match(request)
  if (cached) return cached
  try {
    const response = await fetch(request)
    if (response.ok) cache.put(request, response.clone())
    return response
  } catch {
    return cached || Response.error()
  }
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName)
  try {
    const response = await fetch(request)
    // Only cache real, successful, same-origin responses.
    // Skips 302 redirects to /login so we never poison the cache with an auth bounce.
    if (response.ok && response.type === 'basic' && !response.redirected) {
      cache.put(request, response.clone())
    }
    return response
  } catch {
    const cached = await cache.match(request)
    if (cached) return cached
    if (request.mode === 'navigate') {
      const offline = await caches.match('/offline.html')
      if (offline) return offline
    }
    return Response.error()
  }
}
