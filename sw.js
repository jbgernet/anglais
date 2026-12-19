// Service worker : l'app s'ouvre même sans connexion (dernière version connue).
// Réseau d'abord, pour toujours avoir le dernier contenu ; cache si hors connexion.
const CACHE = 'anglais-v5';
// Les enregistrements ne changent jamais (leur nom vient du texte) : cache à part, gardé entre les versions.
// Changer de nom quand on change de voix, pour libérer la place prise par l'ancienne.
const AUDIO = 'anglais-audio-2';
const SHELL = [
  './', 'index.html', 'css/app.css?v=5', 'js/main.js?v=5',
  'js/util.js', 'js/data.js', 'js/store.js', 'js/sync.js', 'js/speech.js',
  'js/itemview.js', 'js/exercises.js', 'js/speak.js', 'js/dialogue.js', 'js/views.js',
  'data/lessons/index.json', 'data/chapters.json', 'data/fluency.json', 'data/legacy-ids.json', 'audio/index.json',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== AUDIO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (/\/audio\/[0-9a-f]{8}\.mp3$/.test(url.pathname)) {
    e.respondWith(caches.open(AUDIO).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }))));
    return;
  }
  e.respondWith(
    // no-cache : toujours revalider auprès du serveur, pour ne jamais garder une ancienne version du code.
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: false })
      .then((r) => r || caches.match(e.request, { ignoreSearch: true }))
      .then((r) => r || caches.match('./')))
  );
});
