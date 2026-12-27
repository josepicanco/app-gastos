// Guarda só os arquivos do app, para abrir direto. Os dados financeiros nunca passam por este cache.
const CACHE = 'gastos-v2', RAIZ = new URL('./', location).href
async function atualizar() {
  const r = await fetch(RAIZ, { cache: 'no-store' })
  if (!r.ok) return
  const c = await caches.open(CACHE), html = await r.clone().text()
  if (!html.includes('id="raiz"')) return
  await c.addAll([...new Set(html.match(/assets\/[\w.-]+/g))].map(a => RAIZ + a)) // a página nova só entra junto com os arquivos dela
  await c.put(RAIZ, r)
}
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(atualizar().catch(() => {})) })
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || !u.href.startsWith(RAIZ)) return
  if (e.request.mode === 'navigate') {
    if (u.origin + u.pathname !== RAIZ) return
    e.waitUntil(atualizar().catch(() => {}))
    e.respondWith(caches.match(RAIZ).then(r => r || fetch(e.request)))
  } else if (u.href.startsWith(RAIZ + 'assets/')) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(n => {
      if (n.ok) { const c = n.clone(); e.waitUntil(caches.open(CACHE).then(k => k.put(e.request, c))) }
      return n
    })))
  }
})
