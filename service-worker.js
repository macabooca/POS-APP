const CACHE_NAME = 'pos-app-cache-v101';

const APP_FILES = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

/* v89: the cloud library is saved together with the app, so the cloud still works after an update that is first opened offline */
const LIB_FILES = [
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js'
];
function saveLibs(cache) {
  return Promise.all(LIB_FILES.map((u) => fetch(u, { mode: 'cors', credentials: 'omit' })
    .then((r) => (r.ok ? cache.put(u, r) : null)).catch(() => null)));
}

/* v91: the page is asked for under this version's own address, so the website can never answer with the previous version */
function freshPage(cache) {
  return fetch('./index.html?v=' + CACHE_NAME, { cache: 'no-store' }).then((r) => {
    if (!r.ok) throw new Error('page ' + r.status);
    return Promise.all([cache.put('./', r.clone()), cache.put('./index.html', r)]);
  });
}

self.addEventListener('install', (event) => {
  /* v78: inside the installed app (APK) nothing of the app itself needs to be copied into the cache */
  if (self.location.hostname === 'localhost') {
    event.waitUntil(caches.open(CACHE_NAME).then(saveLibs));
    self.skipWaiting();
    return;
  }
  event.waitUntil(
    /* v89: 'reload' = straight from the website, never an older copy the browser kept from a few minutes ago */
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES.map((u) => new Request(u, { cache: 'reload' })))
      .then(() => freshPage(cache)).then(() => saveLibs(cache)))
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
  /* v66: the clock check (and anything that is not a normal GET) always goes to the network, never the cache */
  if (event.request.method !== 'GET' || event.request.url.indexOf('clock=') !== -1) return;
  /* v72: only the app's own files and the Firebase library files are kept for offline use.
     The live cloud connection (Firestore, sign-in) goes straight to the network and is never copied or stored,
     before v72 every one of those long streaming requests was copied into the phone's cache. */
  let url;
  try { url = new URL(event.request.url); } catch (e) { return; }
  const sameOrigin = url.origin === self.location.origin;
  /* v78: inside the installed app (APK) the app's own files already live in the phone, so they are always read
     fresh from the app itself and never from this cache; otherwise an updated APK could keep showing the old version.
     Only the Firebase library files are still kept for offline use there. The website is not affected by this line. */
  if (sameOrigin && self.location.hostname === 'localhost') return;
  const firebaseLib = url.hostname === 'www.gstatic.com' && url.pathname.indexOf('/firebasejs/') !== -1;
  if (!sameOrigin && !firebaseLib) return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return (firebaseLib ? fetch(event.request.url, { mode: 'cors', credentials: 'omit' }).catch(() => fetch(event.request)) : fetch(event.request))
        .then((response) => {
          /* v89: only a good answer is kept; an error page must never be saved and shown again later */
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);
    })
  );
});
