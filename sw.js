/* =============================================================================
 * Crevia 2.0 — privacy-safe service worker (static shell ONLY)
 * -----------------------------------------------------------------------------
 * Caches ONLY the static app shell: index.html, styles.css, js/*.js,
 * vendor/supabase.js, assets/** and manifest.webmanifest.
 *
 * NEVER intercepted or cached:
 *   · Supabase API calls — any path containing /rest/, /auth/, /storage/ or
 *     /functions/ (same-origin proxy or remote project domain alike)
 *   · cross-origin requests (the real Supabase project lives on another origin)
 *   · non-GET requests (writes, auth, uploads) and requests carrying
 *     Authorization / apikey headers
 *   · private data, friends-only posts, messages, settings, admin routes — nothing
 *     from the database is ever stored here; API responses always go straight
 *     to the network.
 *
 * Strategy:
 *   · HTML navigations + config.js → network-first (fresh when online, cached
 *     shell as offline fallback)
 *   · static assets (js/css) / icons / manifest → network-first too (fresh when
 *     online, cached copy only as offline fallback) so a new deploy is never
 *     hidden behind an older cached script
 * ========================================================================== */
'use strict';

var CACHE_NAME = 'crevia2-shell-v24';

/* Static shell assets — relative to this worker's scope (e.g. /crevia-2/). */
var SHELL = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'data/ai-model-catalog.json',
  'vendor/supabase.js',
  'js/icons.js',
  'js/i18n.js',
  'js/languages.js',
  'js/core.js',
  'js/translate.js',
  'js/crevibot-core.js',
  'js/crevibot-reasoning.js',
  'js/ai-model-adapter.js',
  'js/archive-crypto.js',
  'js/crevibot.js',
  'js/crevibot-room.js',
  'js/avatars.js',
  'js/qr.js',
  'js/country.js',
  'js/captcha.js',
  'js/ads.js',
  'js/friends.js',
  'js/feed.js',
  'js/views-messages.js',
  'js/views-nav.js',
  'js/views-more.js',
  'js/views-auth.js',
  'js/views-blog.js',
  'js/blog-home.js',
  'js/composer.js',
  'js/zip.js',
  'js/export.js',
  'js/gallery.js',
  'js/bookmarks.js',
  'js/memory.js',
  'js/views-settings.js',
  'js/views-admin.js',
  'js/pwa.js',
  'js/boot.js',
  'assets/mascots/crevia-bee-mark.svg',
  'assets/mascots/bee-home-line.svg',
  'assets/mascots/crevibot.svg',
  'assets/mascots/crevibot-face.svg',
  'assets/mascots/crevia-guardian.svg',
  'assets/mascots/crevia-guardian-avatar.webp',
  'assets/mascots/crevia-guardian-avatar.png',
  'assets/avatars/bee-mint.svg',
  'assets/avatars/bee-honey.svg',
  'assets/avatars/bee-bluegray.svg',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/icon-192-maskable.png',
  'assets/icons/icon-512-maskable.png',
  'assets/icons/apple-touch-icon-180.png',
  'assets/icons/favicon-32.png'
];

/* Private / live API path guard — NEVER cache or intercept these. */
var BYPASS_PATH = /\/(rest|auth|storage|functions)(\/|$)/i;
var STATIC_EXT = /\.(css|js|png|webp|svg|ico|webmanifest)$/i;

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(SHELL);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (event) {
  if (event && event.data && event.data.type === 'C2_SW_SKIP_WAITING') {
    try { self.skipWaiting(); } catch (e) { /* ignore */ }
  }
});

function isBypass(url) {
  if (url.origin !== self.location.origin) return true;          // remote Supabase / any cross-origin
  if (BYPASS_PATH.test(url.pathname)) return true;              // /rest/ /auth/ /storage/ /functions/
  if (/^\/(mock|\.netlify)(\/|$)/i.test(url.pathname)) return true;
  var scopePath = new URL(self.registration.scope).pathname;
  if (url.pathname.indexOf(scopePath) !== 0) return true;       // outside app scope
  return false;
}

/* Network-first (HTML shell + config.js) with cache fallback. */
function networkFirst(request, fallbackUrl) {
  return fetch(request).then(function (res) {
    if (res && res.ok && res.type === 'basic') {
      var copy = res.clone();
      caches.open(CACHE_NAME).then(function (cache) { cache.put(request, copy); });
    }
    return res;
  }).catch(function () {
    return caches.match(request).then(function (hit) {
      if (hit) return hit;
      if (fallbackUrl) return caches.match(fallbackUrl);
      return caches.match('index.html');
    });
  });
}

/* Network-first for static shell assets with the cached copy as offline fallback.
   When online, every script/style comes fresh from the server; the match also
   falls back to the bare pathname so a `?v=` cache-busting query still resolves
   to the precached shell offline. */
function freshFirst(request) {
  return fetch(request, { cache: 'no-store' }).then(function (res) {
    if (res && res.ok && res.type === 'basic') {
      var copy = res.clone();
      caches.open(CACHE_NAME).then(function (cache) { cache.put(request, copy); });
    }
    return res;
  }).catch(function () {
    return caches.match(request).then(function (hit) {
      if (hit) return hit;
      var bare = null;
      try { var u = new URL(request.url); bare = u.origin + u.pathname; } catch (e) { /* ignore */ }
      return bare ? caches.match(bare) : undefined;
    });
  });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  // Writes, uploads, auth and everything non-GET: never touched.
  if (!req || req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // PRIVACY BOUNDARY — Supabase APIs, cross-origin and out-of-scope requests go
  // straight to the browser's network stack. They are NEVER cached, and nothing
  // from /rest/, /auth/, /storage/ or /functions/ can ever enter a cache.
  if (isBypass(url)) return;

  // Any request that carries credentials/API headers is never cached.
  try {
    if (req.headers && (req.headers.get('authorization') || req.headers.get('apikey'))) return;
  } catch (e) { /* ignore */ }

  // HTML navigations → network-first shell.
  if (req.mode === 'navigate' || /\/$/.test(url.pathname) || /\.html?$/i.test(url.pathname)) {
    event.respondWith(networkFirst(req, './'));
    return;
  }

  // config.js → network-first (runtime configuration may change).
  if (/\/config\.js(\?|$)/.test(url.pathname)) {
    event.respondWith(networkFirst(req));
    return;
  }

  // Only known static shell asset types are cached (CSS / JS / PNG / SVG / ICO / manifest).
  if (!STATIC_EXT.test(url.pathname)) return;
  event.respondWith(freshFirst(req));
});
