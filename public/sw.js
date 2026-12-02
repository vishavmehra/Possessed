/* Possessed service worker (hand-written, no dependencies).
 *
 * What it does
 *  - install: precaches the app shell ("/" = index.html, manifest, icons) plus the hashed /_app/ files that
 *    index.html loads, then warms the Demo Crypt route (its chunk, the chunks it imports, the 12 demo cutouts)
 *    so /crypt opens offline after a single visit. The warm-up is best effort and never fails the install.
 *  - /_app/*     cache-first (files are content-hashed, so a cached copy never goes stale).
 *  - /assets/*   stale-while-revalidate (not hashed: demo cutouts and models).
 *  - /csp-init.js cache-first from the shell cache (index.html runs it before the modules; see public/csp-init.js).
 *  - navigations network-first; offline falls back to the cached shell so the client router can render.
 *  - NEVER touches /api/, non-GET requests, Range requests, cross-origin requests or /.well-known/.
 *  - cache names are versioned; old versions are deleted on activate.
 *
 * Bump CACHE_VERSION when this file's caching rules change. The browser re-checks sw.js on every load.
 */
const CACHE_VERSION = 'v3'
const SHELL_CACHE = `possessed-shell-${CACHE_VERSION}`
const APP_CACHE = `possessed-app-${CACHE_VERSION}`
const ASSET_CACHE = `possessed-assets-${CACHE_VERSION}`
const CURRENT_CACHES = [SHELL_CACHE, APP_CACHE, ASSET_CACHE]

const SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/csp-init.js', // classic script index.html runs before the modules (zod jitless, see the file); keeps the offline shell identical to online
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
]

// Demo Crypt cutouts (src/data/demoCrypt.ts builds `/assets/demo/<slug>.png`). Keep in sync when a demo is added.
const DEMO_CUTOUTS = [
  'captain-grudge',
  'dhamaka-cooker',
  'dimly-lamp',
  'gloomies-snack',
  'grandpa-mug',
  'gravehopper-sneaker',
  'maison-spectre',
  'moonwell-pot',
  'sauce-boss',
  'stuckup-memo',
  'telebrick-phone',
  'zap-can',
].map((slug) => `/assets/demo/${slug}.png`)

const APP_CACHE_MAX_ENTRIES = 160 // hashed files from older deploys pile up inside one cache name; trim the oldest
// Static files here send `Vary: Origin`; module imports and the SW's own fetches differ in that header, so ignore Vary
// when reading the cache (URLs are content-hashed or revalidated, so a Vary mismatch is not a correctness risk).
const MATCH_OPTIONS = { ignoreVary: true }
const WARM_MAX_FILES = 60
const WARM_MAX_DEPTH = 3

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE)
      await shell.addAll(SHELL_URLS.map((u) => new Request(u, { cache: 'reload' })))
      const html = await (await shell.match('/')).clone().text()
      const app = await caches.open(APP_CACHE)
      const entryAssets = [...html.matchAll(/(?:src|href)="(\/_app\/[^"]+)"/g)].map((m) => m[1])
      await Promise.all(entryAssets.map((u) => cachePut(app, u)))
      // Best effort from here on: a failed warm-up must not block the shell from installing.
      await warmDemoCrypt(app, entryAssets).catch(() => {})
    })(),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(names.filter((n) => n.startsWith('possessed-') && !CURRENT_CACHES.includes(n)).map((n) => caches.delete(n)))
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || request.headers.has('range')) return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  const path = url.pathname
  if (path.startsWith('/api/') || path.startsWith('/.well-known/') || path.startsWith('/downloads/') || path === '/sw.js') return

  if (request.mode === 'navigate') {
    event.respondWith(navigate(request))
  } else if (path.startsWith('/_app/')) {
    event.respondWith(cacheFirst(request, APP_CACHE))
  } else if (path.startsWith('/assets/')) {
    event.respondWith(staleWhileRevalidate(event, request, ASSET_CACHE))
  } else if (path === '/csp-init.js') {
    // Precached with the shell and needed BEFORE the app modules run: without it offline, zod probes for eval and trips the CSP.
    event.respondWith(caches.match(request, { cacheName: SHELL_CACHE, ignoreVary: true }).then((hit) => hit || fetch(request)))
  }
})

async function navigate(request) {
  try {
    const res = await fetch(request)
    // Every client route is served index.html (SPA fallback), so one cached copy under "/" is the shell.
    if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
      const shell = await caches.open(SHELL_CACHE)
      await shell.put('/', res.clone())
    }
    return res
  } catch (err) {
    const cached = await caches.match('/', { cacheName: SHELL_CACHE, ignoreVary: true })
    if (cached) return cached
    throw err
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(request, MATCH_OPTIONS)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok) {
    await cache.put(request, res.clone())
    await trimCache(cache, APP_CACHE_MAX_ENTRIES)
  }
  return res
}

async function staleWhileRevalidate(event, request, cacheName) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(request, MATCH_OPTIONS)
  const refresh = fetch(request)
    .then(async (res) => {
      if (res.ok) await cache.put(request, res.clone())
      return res
    })
    .catch(() => undefined)
  if (hit) {
    event.waitUntil(refresh)
    return hit
  }
  const res = await refresh
  return res || Response.error()
}

async function cachePut(cache, url) {
  try {
    const res = await fetch(url)
    if (res.ok) await cache.put(url, res)
  } catch {
    /* offline during install: the file is cached at runtime when it is first requested */
  }
}

async function trimCache(cache, max) {
  const keys = await cache.keys()
  for (const key of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(key)
}

/** Cache the Crypt route chunk and everything it statically imports, found by reading the built files. */
async function warmDemoCrypt(app, entryAssets) {
  const entry = entryAssets.find((u) => u.endsWith('.js') && /\/index-[^/]+\.js$/.test(u))
  if (!entry) return
  const entryText = await (await fetch(entry)).text()
  const crypt = entryText.match(/CryptPage-[\w-]+\.js/)
  if (!crypt) return

  const seen = new Set(entryAssets)
  let queue = [`/_app/${crypt[0]}`]
  for (let depth = 0; depth < WARM_MAX_DEPTH && queue.length && seen.size < WARM_MAX_FILES; depth++) {
    const next = []
    for (const url of queue) {
      if (seen.has(url)) continue
      seen.add(url)
      const res = await fetch(url)
      if (!res.ok) continue
      await app.put(url, res.clone())
      if (!url.endsWith('.js')) continue
      const text = await res.text()
      for (const m of text.matchAll(/(?:\.\/|_app\/)([\w.-]+\.(?:js|css))/g)) {
        const dep = `/_app/${m[1]}`
        if (!seen.has(dep)) next.push(dep)
      }
    }
    queue = next
  }

  const assets = await caches.open(ASSET_CACHE)
  await Promise.all(DEMO_CUTOUTS.map((u) => cachePut(assets, u)))
}
