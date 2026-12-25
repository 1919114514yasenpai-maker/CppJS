// Adds COOP/COEP headers via a service worker so SharedArrayBuffer
// (needed for std::thread) works on static hosts that cannot set headers,
// e.g. GitHub Pages. Based on the well-known coi-serviceworker approach.
if (typeof window !== 'undefined') {
  if (window.crossOriginIsolated) {
    // Already isolated (server sent the headers); nothing to do.
  } else if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register(document.currentScript.src).then((reg) => {
      if (reg.active && !navigator.serviceWorker.controller) {
        window.location.reload();
      }
    }).catch(() => { /* threads simply stay unavailable */ });
  }
} else {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (ev) => ev.waitUntil(self.clients.claim()));
  self.addEventListener('fetch', (ev) => {
    if (ev.request.cache === 'only-if-cached' && ev.request.mode !== 'same-origin') return;
    ev.respondWith(
      fetch(ev.request).then((res) => {
        if (res.status === 0) return res;
        const headers = new Headers(res.headers);
        headers.set('Cross-Origin-Opener-Policy', 'same-origin');
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
      }).catch((e) => { throw e; })
    );
  });
}
