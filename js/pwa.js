/* =============================================================================
 * Crevia 2.0 — Android Chrome WebAPK-grade PWA (Install Crevia)
 * -----------------------------------------------------------------------------
 * · Registers the privacy-safe service worker (sw.js): caches ONLY the static
 *   app shell (HTML/CSS/JS/assets/manifest). Supabase API traffic
 *   (/rest/, /auth/, /storage/, /functions/) is NEVER intercepted or cached.
 * · Captures `beforeinstallprompt` for the Android Chrome WebAPK install flow
 *   and shows a clean "Install Crevia" button on Home (mobile) and in
 *   Settings → App info.
 * · Already installed (display-mode: standalone / navigator.standalone):
 *   the install prompt is hidden automatically.
 * · iOS Safari: clean 2-step "Share → Add to Home Screen" sheet.
 * · Unsupported Android browsers (in-app webviews): honest guidance to
 *   "Open in Chrome to install Crevia as an app".
 * · Future store listings come from config.js `appLinks`
 *   ({ googlePlay, appStore, oneStore }) — empty values show "Coming soon".
 * · Full EN / KO + Light / Dark support. Zero external requests, $0.
 *
 * API: window.C2.pwa
 *   .init()                  → bind events + register SWOT (called from boot)
 *   .isStandalone() / .isInstalled() / .platform() / .canPrompt()
 *   .homeBannerHtml()        → compact Home banner (empty when hidden)
 *   .settingsSectionHtml()   → Settings → App info install section
 *   .openSheet() / .closeSheet()
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }
  function ico(name, size) { return C2.icon(name, size || 18); }

  var deferredPrompt = null;
  var bound = false;

  function ensure() {
    var st = C2.state;
    if (!st.pwa) st.pwa = { installed: false, hasPrompt: false, sheetOpen: false };
    return st.pwa;
  }

  function ua() { return String((typeof navigator !== 'undefined' && navigator.userAgent) || ''); }

  function isStandalone() {
    try {
      if (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) return true;
    } catch (e) { /* ignore */ }
    if (typeof navigator !== 'undefined' && navigator.standalone === true) return true;
    return false;
  }

  function isIOS() {
    var u = ua();
    if (/iPad|iPhone|iPod/.test(u)) return true;
    if (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
    return false;
  }

  function isAndroid() { return /Android/i.test(ua()); }

  function isWebview() {
    var u = ua();
    if (/;\s*wv\)/i.test(u) || /WebView/i.test(u)) return true;
    return /(FBAN|FBAV|FB_IAB|Instagram|Line\/|KAKAOTALK|NAVER\(|DaumApps|Twitter|MicroMessenger|Snapchat|TikTok)/i.test(u);
  }

  function isInstalled() {
    var st = ensure();
    return st.installed === true || isStandalone();
  }

  function canPrompt() {
    return !!deferredPrompt && typeof deferredPrompt.prompt === 'function' && !isInstalled();
  }

  /** Current install situation: installed · prompt · ios · webview · android-guide · desktop-guide */
  function platform() {
    if (isInstalled()) return 'installed';
    if (canPrompt()) return 'prompt';
    if (isIOS()) return 'ios';
    if (isWebview()) return 'webview';
    if (isAndroid()) return 'android-guide';
    return 'desktop-guide';
  }

  function appLinks() {
    var cfg = C2.CFG || {};
    var a = (cfg.appLinks && typeof cfg.appLinks === 'object') ? cfg.appLinks : {};
    return { googlePlay: a.googlePlay || '', appStore: a.appStore || '', oneStore: a.oneStore || '' };
  }

  function storeLinksHtml() {
    var links = appLinks();
    var rows = [
      ['googlePlay', 'pwa.storeGooglePlay', 'Google Play', 'smartphone'],
      ['appStore', 'pwa.storeAppStore', 'App Store', 'smartphone'],
      ['oneStore', 'pwa.storeOneStore', 'ONE store', 'smartphone']
    ];
    return '<div class="pwa-store" data-pwa-store="1">' +
      '<h3 class="h4 pwa-store-title">' + ico('download', 16) + '<span>' + esc(t('pwa.storeTitle')) + '</span></h3>' +
      '<div class="pwa-store-list">' +
      rows.map(function (r) {
        var url = C2.safeUrl(links[r[0]]);
        var name = t(r[1], r[2]);
        if (url) {
          return '<a class="pwa-store-row" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" data-store="' + r[0] + '">' +
            '<span class="pwa-store-ico" aria-hidden="true">' + ico(r[3], 16) + '</span><span class="pwa-store-name">' + esc(name) + '</span>' + ico('external-link', 16) + '</a>';
        }
        return '<div class="pwa-store-row is-soon" data-store="' + r[0] + '" data-store-soon="1">' +
          '<span class="pwa-store-ico" aria-hidden="true">' + ico(r[3], 16) + '</span><span class="pwa-store-name">' + esc(name) + '</span>' +
          '<span class="badge badge-neutral">' + esc(t('pwa.storeSoon')) + '</span></div>';
      }).join('') +
      '</div></div>';
  }

  function installButtonHtml(opts) {
    opts = opts || {};
    if (isInstalled()) return '';
    var cls = opts.cls || 'btn small primary pwa-install-btn';
    var label = opts.label || t('pwa.install', 'Install Crevia');
    return '<button type="button" class="' + esc(cls) + '" data-action="pwa-install" data-install-btn="1" data-pwa-ctx="' + esc(opts.context || 'home') + '">' +
      ico('download', 16) + '<span>' + esc(label) + '</span></button>';
  }

  /** Home banner — shown on mobile (iOS/Android/webview) and whenever a native prompt is available. */
  function homeBannerHtml() {
    if (isInstalled()) return '';
    var p = platform();
    if (p === 'desktop-guide') return '';
    return '<section class="card pwa-banner" data-pwa-banner="1" data-pwa-platform="' + esc(p) + '" aria-label="' + esc(t('pwa.install', 'Install Crevia')) + '">' +
      '<span class="pwa-banner-icon" aria-hidden="true"><img src="assets/icons/icon-192.png" width="36" height="36" alt="" draggable="false"></span>' +
      '<span class="pwa-banner-text"><strong>' + esc(t('pwa.install', 'Install Crevia')) + '</strong><span class="pwa-banner-sub">' + esc(t('pwa.homeSub', 'Add Crevia to your home screen')) + '</span></span>' +
      installButtonHtml({ context: 'home' }) +
    '</section>';
  }

  function stepHtml(n, iconName, title, body) {
    return '<li class="pwa-step" data-pwa-step="' + n + '">' +
      '<span class="pwa-step-num" aria-hidden="true">' + n + '</span>' +
      '<span class="pwa-step-main"><span class="pwa-step-title">' + ico(iconName, 16) + '<span>' + esc(title) + '</span></span>' +
      '<span class="pwa-step-body">' + esc(body) + '</span></span></li>';
  }

  function sheetContentHtml() {
    var p = platform();
    if (p === 'installed') {
      return '<div class="pwa-card" data-pwa-guide="installed"><span class="pwa-installed-mark" aria-hidden="true">' + ico('circle-check', 22) + '</span>' +
        '<h3>' + esc(t('pwa.installed', 'Crevia is installed')) + '</h3><p class="muted">' + esc(t('pwa.installedSub')) + '</p></div>' +
        storeLinksHtml() + '<p class="help">' + esc(t('pwa.note')) + '</p>';
    }
    if (p === 'ios') {
      return '<div class="pwa-card" data-pwa-guide="ios">' +
        '<ol class="pwa-steps">' +
          stepHtml(1, 'share', t('pwa.iosStep1Title', 'Step 1 · Tap the Share button'), t('pwa.iosStep1Body', 'In Safari, tap the Share button in the toolbar.')) +
          stepHtml(2, 'plus', t('pwa.iosStep2Title', 'Step 2 · Add to Home Screen'), t('pwa.iosStep2Body', 'Scroll down and choose “Add to Home Screen”, then tap “Add”.')) +
        '</ol></div>' +
        storeLinksHtml() + '<p class="help">' + esc(t('pwa.note')) + '</p>';
    }
    if (p === 'webview') {
      return '<div class="pwa-card" data-pwa-guide="webview">' +
        '<h3 class="pwa-guide-title">' + ico('smartphone', 18) + '<span>' + esc(t('pwa.webviewTitle', 'Open in Chrome to install Crevia')) + '</span></h3>' +
        '<p class="muted">' + esc(t('pwa.webviewBody')) + '</p>' +
        '<p class="pwa-copy-hint"><code>https://prod-dev51.github.io/crevia-2/</code></p></div>' +
        storeLinksHtml() + '<p class="help">' + esc(t('pwa.note')) + '</p>';
    }
    if (p === 'prompt') {
      return '<div class="pwa-card" data-pwa-guide="prompt">' +
        '<h3 class="pwa-guide-title">' + ico('smartphone', 18) + '<span>' + esc(t('pwa.androidInstall', 'Install app')) + '</span></h3>' +
        '<p class="muted">' + esc(t('pwa.chromeBody')) + '</p>' +
        '<div class="btn-row">' + installButtonHtml({ context: 'sheet', cls: 'btn primary pwa-install-btn' }) + '</div></div>' +
        storeLinksHtml() + '<p class="help">' + esc(t('pwa.note')) + '</p>';
    }
    // android-guide / desktop-guide
    return '<div class="pwa-card" data-pwa-guide="' + esc(p) + '">' +
      '<h3 class="pwa-guide-title">' + ico('smartphone', 18) + '<span>' + esc(t('pwa.chromeTitle', 'Install from Chrome')) + '</span></h3>' +
      '<p class="muted">' + esc(t('pwa.chromeBody')) + '</p></div>' +
      storeLinksHtml() + '<p class="help">' + esc(t('pwa.note')) + '</p>';
  }

  function renderSheet() {
    var root = document.getElementById('pwa-root');
    if (!root) return;
    var st = ensure();
    if (!st.sheetOpen) {
      if (root.innerHTML) root.innerHTML = '';
      document.documentElement.classList.remove('pwa-sheet-open');
      return;
    }
    var p = platform();
    root.innerHTML = '<div class="sheet-backdrop" data-action="pwa-install-close" aria-hidden="true"></div>' +
      '<section class="sheet pwa-sheet" id="pwa-install-sheet" role="dialog" aria-modal="true" aria-labelledby="pwa-sheet-title" data-sheet="install" data-pwa-sheet="1" data-pwa-platform="' + esc(p) + '">' +
        '<header class="sheet-head pwa-sheet-head">' +
          '<span class="pwa-sheet-mark" aria-hidden="true"><img src="assets/icons/icon-192.png" width="34" height="34" alt="" draggable="false"></span>' +
          '<div class="pwa-sheet-titles"><h2 id="pwa-sheet-title">' + esc(t('pwa.sheetTitle', 'Install Crevia')) + '</h2>' +
            '<p class="pwa-sheet-lead">' + esc(t('pwa.sheetLead')) + '</p></div>' +
          '<button type="button" class="icon-btn sheet-x" data-action="pwa-install-close" aria-label="' + esc(t('common.close', 'Close')) + '">' + ico('x', 18) + '</button>' +
        '</header>' +
        '<div class="sheet-body">' + sheetContentHtml() +
          '<p class="help pwa-privacy-note">' + ico('shield-check', 16) + '<span>' + esc(t('pwa.offlineNote')) + '</span></p>' +
        '</div>' +
      '</section>';
    document.documentElement.classList.add('pwa-sheet-open');
  }

  function openSheet() {
    var st = ensure();
    if (C2.closeDrawer) C2.closeDrawer(true);
    if (C2.closeCreviBot) C2.closeCreviBot(false);
    st.sheetOpen = true;
    renderSheet();
    var modal = document.getElementById('pwa-install-sheet');
    if (modal) {
      setTimeout(function () {
        var x = modal.querySelector('.sheet-x');
        if (x) { try { x.focus({ preventScroll: true }); } catch (e) { x.focus(); } }
      }, 60);
    }
  }

  function closeSheet() {
    var st = ensure();
    if (!st.sheetOpen) return;
    st.sheetOpen = false;
    renderSheet();
    var btn = document.querySelector('[data-install-btn]');
    if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  function rerenderIfVisible() {
    try {
      var st = C2.state;
      if (!st || !st.booted) return;
      var route = C2.parseRoute();
      if (route.parts[0] === 'home' || route.parts[0] === 'settings') C2.rerenderKeepScroll();
    } catch (e) { /* ignore */ }
  }

  function markInstalled() {
    var st = ensure();
    st.installed = true;
    st.hasPrompt = false;
    deferredPrompt = null;
    renderSheet();
    rerenderIfVisible();
  }

  function capturePrompt(e) {
    try { if (e && typeof e.preventDefault === 'function') e.preventDefault(); } catch (err) { /* ignore */ }
    deferredPrompt = e || null;
    var st = ensure();
    st.hasPrompt = true;
    renderSheet();
    rerenderIfVisible();
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
      var base = C2.appBase();
      var hadController = !!navigator.serviceWorker.controller;
      // After an updated worker takes control, reload once so the page runs the
      // fresh shell instead of the scripts the old worker had cached.
      if (!window.__c2SwReloadBound) {
        window.__c2SwReloadBound = true;
        navigator.serviceWorker.addEventListener('controllerchange', function () {
          if (!hadController) return;
          if (window.__c2SwReloading) return;
          window.__c2SwReloading = true;
          try { window.location.reload(); } catch (e) { /* ignore */ }
        });
      }
      navigator.serviceWorker.register(base + 'sw.js', { scope: base, updateViaCache: 'none' }).then(function (reg) {
        // Always ask the server for a newer worker; if one is waiting, activate it now.
        try { if (reg && reg.update) reg.update(); } catch (e) { /* ignore */ }
        var activateWaiting = function () {
          try { if (reg && reg.waiting) reg.waiting.postMessage({ type: 'C2_SW_SKIP_WAITING' }); } catch (e) { /* ignore */ }
        };
        activateWaiting();
        try {
          reg.addEventListener('updatefound', function () {
            var nw = reg.installing;
            if (!nw) return;
            nw.addEventListener('statechange', function () {
              if (nw.state === 'installed') activateWaiting();
            });
          });
        } catch (e) { /* ignore */ }
        return null;
      }).catch(function (err) {
        // Never break the app when a browser blocks service workers (e.g. private mode).
        try { console.info('[Crevia] Service worker not registered:', err && err.message ? err.message : err); } catch (e) { /* ignore */ }
      });
      // Check for an updated worker whenever the app comes back to the foreground.
      try {
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState !== 'visible') return;
          navigator.serviceWorker.getRegistration(base).then(function (reg) {
            if (reg && reg.update) reg.update();
            if (reg && reg.waiting) reg.waiting.postMessage({ type: 'C2_SW_SKIP_WAITING' });
          }).catch(function () { /* ignore */ });
        });
      } catch (e) { /* ignore */ }
    } catch (e) { /* ignore */ }
  }

  function init() {
    ensure();
    if (bound) return;
    bound = true;
    window.addEventListener('beforeinstallprompt', capturePrompt);
    window.addEventListener('appinstalled', function () {
      markInstalled();
      C2.toast(t('pwa.installedToast', 'Crevia installed — open it from your home screen.'));
    });
    try {
      if (typeof window.matchMedia === 'function') {
        var mq = window.matchMedia('(display-mode: standalone)');
        if (mq && typeof mq.addEventListener === 'function') {
          mq.addEventListener('change', function (ev) {
            if (ev && ev.matches) { ensure().installed = true; renderSheet(); rerenderIfVisible(); }
          });
        }
      }
    } catch (e) { /* ignore */ }
    registerServiceWorker();
  }

  C2.actions['pwa-install'] = async function () {
    var st = ensure();
    if (isInstalled()) { renderSheet(); return; }
    if (canPrompt()) {
      var promptEv = deferredPrompt;
      try {
        var res = promptEv.prompt();
        if (res && typeof res.then === 'function') await res;
        var outcome = (promptEv.userChoice && typeof promptEv.userChoice.then === 'function')
          ? await promptEv.userChoice
          : { outcome: 'accepted' };
        if (outcome && outcome.outcome === 'accepted') {
          C2.toast(t('pwa.installedToast', 'Crevia installed — open it from your home screen.'));
          markInstalled();
          return;
        }
        // Dismissed by the visitor — hide the native prompt, keep honest guidance available.
        deferredPrompt = null;
        st.hasPrompt = false;
        renderSheet();
        C2.toast(t('pwa.dismissedToast', 'Install dismissed — you can install any time.'));
        rerenderIfVisible();
        return;
      } catch (e) {
        // Prompt failed → fall back to honest guidance.
        openSheet();
        return;
      }
    }
    openSheet();
  };
  C2.actions['pwa-install-close'] = function () { closeSheet(); };

  /* Settings → App info section */
  function settingsSectionHtml() {
    var p = platform();
    var installed = isInstalled();
    var lead;
    if (installed) {
      lead = '<div class="pwa-installed-row" data-pwa-installed="1"><span class="pwa-installed-mark" aria-hidden="true">' + ico('circle-check', 18) + '</span>' +
        '<span><strong>' + esc(t('pwa.installed')) + '</strong><span class="srow-sub">' + esc(t('pwa.installedSub')) + '</span></span>' +
        '<span class="badge badge-ok">' + esc(t('pwa.installedBadge')) + '</span></div>';
    } else {
      var note = p === 'ios' ? t('pwa.iosStep1Title') + ' → ' + t('pwa.iosStep2Title')
        : p === 'webview' ? t('pwa.webviewTitle')
        : p === 'prompt' ? t('pwa.androidInstall')
        : t('pwa.chromeTitle');
      lead = '<div class="pwa-settings-row" data-pwa-settings-btn="1" data-pwa-platform="' + esc(p) + '">' +
        '<span class="pwa-settings-text"><span class="srow-sub">' + esc(note) + '</span></span>' +
        installButtonHtml({ context: 'settings', cls: 'btn primary small pwa-install-btn' }) + '</div>';
    }
    return '<div class="sheet-block pwa-settings" data-pwa-settings="1">' +
      '<h3>' + ico('smartphone', 18) + '<span>' + esc(t('pwa.settingsTitle', 'Install Crevia app')) + '</span></h3>' +
      '<p class="help">' + esc(t('pwa.settingsSub')) + '</p>' +
      lead + storeLinksHtml() +
      '<p class="help pwa-privacy-note">' + ico('shield-check', 16) + '<span>' + esc(t('pwa.offlineNote')) + '</span></p>' +
    '</div>';
  }

  var api = {
    ensure: ensure,
    init: init,
    isStandalone: isStandalone,
    isInstalled: isInstalled,
    canPrompt: canPrompt,
    platform: platform,
    homeBannerHtml: homeBannerHtml,
    installButtonHtml: installButtonHtml,
    settingsSectionHtml: settingsSectionHtml,
    openSheet: openSheet,
    closeSheet: closeSheet,
    renderSheet: renderSheet,
    storeLinksHtml: storeLinksHtml
  };
  C2.pwa = api;
  window.C2_PWA = api;
})();
