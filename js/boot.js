/* Crevia 2.0 — entry point: boots the app once the deferred scripts are loaded. */
(function () {
  'use strict';
  function start() {
    if (window.C2 && typeof window.C2.boot === 'function') {
      window.C2.boot().catch(function (err) {
        console.error(err);
        var app = document.getElementById('app');
        if (app) app.innerHTML = '<section class="center-card card" role="alert"><h1>Startup failed</h1><p class="muted">' + String((err && err.message) || err) + '</p></section>';
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
