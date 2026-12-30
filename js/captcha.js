/* =============================================================================
 * Crevia 2.0 — modular CAPTCHA adapter (client side)
 * -----------------------------------------------------------------------------
 * Provider interface (swap with one config line — no paid API, no key here):
 *   · hcaptcha      — image-selection grid · RECOMMENDED · native Supabase Auth CAPTCHA
 *   · turnstile     — Cloudflare Turnstile · native Supabase Auth · unlimited free challenges
 *   · recaptcha_v2  — optional, verified via the same verify-captcha Edge Function
 *   · none          — default while unconfigured (local dev) · honest notice only
 *
 * Rules this module enforces:
 *   · Low friction: a challenge is shown ONLY on risk signals —
 *       repeated failed logins (>= 3) · rate-limit signal · bot/signup signal.
 *   · The widget token is verified SERVER-SIDE by the `verify-captcha` Edge
 *     Function. The client result is never trusted on its own, and passing a
 *     CAPTCHA never grants any role (the server response carries no role).
 *   · 5 CAPTCHA failures → 15 minute local cooldown banner (mirrors the server
 *     lockout window in the Edge Function).
 *   · Unconfigured state is shown honestly: "CAPTCHA not yet configured —
 *     provider keys required before live rollout" (no fake solved challenge,
 *     no external script is loaded).
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = (window.C2 = window.C2 || {});
  var CFG = (window.CREVIA2_CONFIG && window.CREVIA2_CONFIG.CAPTCHA) || {};
  var t = function (k, f, v) { return window.C2_I18N ? window.C2_I18N.t(k, f, v) : (f || k); };
  var esc = function (v) { return C2.esc ? C2.esc(v) : String(v == null ? '' : v); };
  var ico = function (n, s) { return C2.icon ? C2.icon(n, s || 18) : ''; };

  var LS = {
    loginFail: 'crevia2_login_failures',
    capFail: 'crevia2_captcha_failures',
    lockUntil: 'crevia2_captcha_locked_until',
    rate: 'crevia2_rate_limit_signal',
    bot: 'crevia2_bot_signal',
    botCtx: 'crevia2_bot_signal_ctx'
  };
  var LOGIN_FAIL_THRESHOLD = 3;
  var LOCKOUT_FAILURES = 5;
  var LOCKOUT_MS = 15 * 60 * 1000;

  var PROVIDERS = {
    hcaptcha: {
      id: 'hcaptcha', label: 'hCaptcha', kind: 'image_grid', recommended: true, nativeSupabase: true,
      script: 'https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off',
      accessibility: 'hCaptcha Accessibility Challenge (audio / cookie-free alternative).'
    },
    turnstile: {
      id: 'turnstile', label: 'Cloudflare Turnstile', kind: 'managed', nativeSupabase: true,
      script: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
      accessibility: 'Turnstile offers an accessibility mode for screen-reader and keyboard users.'
    },
    recaptcha_v2: {
      id: 'recaptcha_v2', label: 'reCAPTCHA v2', kind: 'checkbox', nativeSupabase: false,
      script: 'https://www.google.com/recaptcha/api.js?render=explicit',
      accessibility: 'reCAPTCHA v2 includes an audio challenge alternative.'
    },
    none: { id: 'none', label: 'Not configured', kind: 'none', script: null, accessibility: '' }
  };

  /* ------------------------------------------------------------ storage ---- */

  function lsGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function lsSet(key, v) { try { localStorage.setItem(key, String(v)); } catch (e) { /* ignore */ } }
  function lsDel(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }
  function num(v) { var n = parseInt(v, 10); return isFinite(n) && n > 0 ? n : 0; }

  function loginFailures() { return num(lsGet(LS.loginFail)); }
  function captchaFailures() { return num(lsGet(LS.capFail)); }
  function lockedUntil() { return num(lsGet(LS.lockUntil)); }
  function lockedRemainingMs() { return Math.max(0, lockedUntil() - Date.now()); }
  function isLocked() { return lockedRemainingMs() > 0; }
  function hasRateSignal() { return lsGet(LS.rate) === '1'; }
  function hasBotSignal() { return lsGet(LS.bot) === '1'; }
  function botSignalContext() { return lsGet(LS.botCtx) || ''; }

  function state() {
    if (!C2.state) C2.state = {};
    if (!C2.state.captcha) C2.state.captcha = { token: null, verified: false, busy: false, message: null, messageKind: null, outcome: null };
    return C2.state.captcha;
  }

  /* ----------------------------------------------------------- providers --- */

  function providerId() {
    var p = String(CFG.provider || 'none').toLowerCase();
    return PROVIDERS[p] ? p : 'none';
  }
  function provider() { return PROVIDERS[providerId()]; }
  function siteKey() { return String(CFG.siteKey || '').trim(); }
  function isConfigured() { return providerId() !== 'none' && !!siteKey(); }
  function verifyEndpoint() { return String(CFG.verifyEndpoint || 'verify-captcha'); }

  /* ------------------------------------------------------- risk policy ----- */

  /** Trigger CAPTCHA UI ONLY on risk signals; null = no challenge (low friction). */
  function riskTrigger() {
    if (loginFailures() >= LOGIN_FAIL_THRESHOLD) return 'login_failures';
    if (hasRateSignal()) return 'rate_limit';
    if (hasBotSignal()) return botSignalContext() === 'signup' ? 'signup' : 'bot_signal';
    return null;
  }

  function current() {
    var trig = riskTrigger();
    var lockMs = lockedRemainingMs();
    return {
      trigger: trig,
      required: !!trig || lockMs > 0,
      locked: lockMs > 0,
      remainingMs: lockMs,
      failures: captchaFailures(),
      configured: isConfigured(),
      provider: providerId()
    };
  }

  function recordLoginFailure() {
    var n = loginFailures() + 1;
    lsSet(LS.loginFail, n);
    return n;
  }
  function resetLoginFailures() { lsDel(LS.loginFail); }
  function flagRateLimit() { lsSet(LS.rate, '1'); }
  function flagBotSignal(context) { lsSet(LS.bot, '1'); lsSet(LS.botCtx, context || 'signup'); }

  /** Records one CAPTCHA failure; the 5th failure starts the 15-minute cooldown. */
  function recordFailure() {
    var now = Date.now();
    if (lockedUntil() && lockedUntil() <= now) { lsDel(LS.lockUntil); lsSet(LS.capFail, 0); }
    var n = captchaFailures() + 1;
    lsSet(LS.capFail, n);
    if (n >= LOCKOUT_FAILURES) {
      lsSet(LS.lockUntil, now + LOCKOUT_MS);
      lsSet(LS.capFail, 0);
      return { failures: n, locked: true, until: now + LOCKOUT_MS };
    }
    return { failures: n, locked: false, until: 0 };
  }
  function resetFailures() { lsDel(LS.capFail); lsDel(LS.lockUntil); }

  /** Called after a verified, successful sign-in / sign-up. */
  function resetOnSuccess() {
    resetLoginFailures();
    lsDel(LS.rate);
    lsDel(LS.bot);
    lsDel(LS.botCtx);
    var s = state();
    s.token = null; s.verified = false; s.busy = false; s.message = null; s.messageKind = null; s.outcome = null;
  }

  /* ------------------------------------------------------- server verify --- */

  async function verifyToken(token, trigger) {
    var st = C2.state;
    var s = state();
    s.busy = true; s.message = t('captcha.verifying'); s.messageKind = '';
    if (!st.sb || !st.sb.functions || !st.sb.functions.invoke) {
      s.busy = false; s.verified = false; s.message = t('captcha.failedMsg'); s.messageKind = 'error';
      return { ok: false, error: 'not_ready' };
    }
    var res;
    try {
      res = await st.sb.functions.invoke(verifyEndpoint(), {
        body: { provider: providerId(), token: String(token || ''), trigger_reason: trigger || riskTrigger() || 'login_failures' }
      });
    } catch (e) {
      res = { error: { message: 'network_error' }, data: null };
    }
    s.busy = false;
    if (res && res.error) {
      var status = res.error.context && res.error.context.status;
      var payload = res.data || {};
      if (status === 409 || payload.error === 'captcha_token_replayed') {
        s.verified = false; s.outcome = 'failed'; recordFailure();
        s.message = t('captcha.replayMsg'); s.messageKind = 'error';
        return { ok: false, error: 'captcha_token_replayed' };
      }
      if (status === 429 || payload.error === 'captcha_locked_out') {
        s.verified = false; s.outcome = 'locked_out';
        if (!isLocked()) lsSet(LS.lockUntil, Date.now() + LOCKOUT_MS);
        s.message = t('captcha.locked', null, { minutes: Math.max(1, Math.ceil(lockedRemainingMs() / 60000)) });
        s.messageKind = 'error';
        return { ok: false, error: 'captcha_locked_out' };
      }
      if (status === 503 || payload.error === 'captcha_not_configured') {
        s.verified = false;
        s.message = t('captcha.notConfigured'); s.messageKind = '';
        return { ok: false, error: 'captcha_not_configured' };
      }
      s.verified = false; s.outcome = 'failed'; recordFailure();
      s.message = t('captcha.failedMsg'); s.messageKind = 'error';
      return { ok: false, error: payload.error || (res.error && res.error.message) || 'captcha_failed' };
    }
    s.verified = true; s.token = String(token || ''); s.outcome = 'passed';
    s.message = t('captcha.passedMsg'); s.messageKind = 'ok';
    resetFailures();
    return { ok: true, verified: true, outcome: 'passed', role_granted: false };
  }

  /* --------------------------------------------------------------- UI ------ */

  function panelHtml() {
    var c = current();
    if (!c.required) return '';
    var p = provider();
    var s = state();
    var out = '<div class="captcha-panel' + (c.locked ? ' is-locked' : '') + (c.configured ? ' is-configured' : ' is-unconfigured') + '" id="captcha-panel" data-captcha-panel="1" data-trigger="' + esc(c.trigger || '') + '" data-provider="' + esc(c.provider) + '" data-configured="' + (c.configured ? 'true' : 'false') + '" role="region" aria-labelledby="captcha-title">';
    out += '<div class="captcha-head">' +
      '<span class="captcha-ico" aria-hidden="true">' + ico('shield-alert', 20) + '</span>' +
      '<span class="captcha-title-wrap"><strong id="captcha-title">' + esc(t('captcha.title')) + '</strong>' +
      (c.trigger ? '<span class="captcha-reason">' + esc(t('captcha.reason.' + c.trigger)) + '</span>' : '') + '</span>' +
      '<span class="captcha-provider">' + esc(p.label) + '</span>' +
      '</div>';
    if (c.locked) {
      var mins = Math.max(1, Math.ceil(c.remainingMs / 60000));
      out += '<p class="captcha-locked" role="alert" data-captcha-locked="1">' + ico('lock', 18) + '<span>' + esc(t('captcha.locked', null, { minutes: mins })) + '</span></p>';
    } else if (!c.configured) {
      out += '<p class="captcha-notice" data-captcha-unconfigured="1">' + esc(t('captcha.notConfigured')) + '</p>' +
        '<p class="captcha-help">' + esc(t('captcha.unconfiguredHelp')) + '</p>';
    } else {
      out += '<div class="captcha-widget" id="captcha-widget" data-captcha-widget="1"></div>' +
        '<p class="captcha-help">' + esc(t('captcha.configuredHelp', null, { provider: p.label })) + '</p>' +
        '<button type="button" class="btn small captcha-verify-btn" id="captcha-verify-btn" data-action="captcha-verify"' + (s.busy ? ' disabled' : '') + '>' + ico('shield-check', 18) + '<span>' + esc(t('captcha.verifyBtn')) + '</span></button>';
    }
    var a11yExtra = p.accessibility || PROVIDERS.hcaptcha.accessibility;
    out += '<p class="captcha-a11y">' + ico('info', 16) + '<span>' + esc(t('captcha.a11y')) + (a11yExtra ? ' ' + esc(a11yExtra) : '') + '</span></p>';
    if (s.message) out += '<p class="captcha-msg' + (s.messageKind ? ' is-' + esc(s.messageKind) : '') + '" role="status" data-captcha-msg="1">' + esc(s.message) + '</p>';
    out += '</div>';
    return out;
  }

  var scriptPromises = {};
  function loadScript(src) {
    if (!src) return Promise.resolve(false);
    if (scriptPromises[src]) return scriptPromises[src];
    scriptPromises[src] = new Promise(function (resolve) {
      var el = document.createElement('script');
      el.src = src; el.async = true; el.defer = true;
      el.onload = function () { resolve(true); };
      el.onerror = function () { resolve(false); };
      document.head.appendChild(el);
    });
    return scriptPromises[src];
  }

  /** Mounts the configured provider widget into #captcha-widget (never called when unconfigured). */
  async function mount() {
    var c = current();
    if (!c.required || c.locked || !c.configured) return;
    var host = document.getElementById('captcha-widget');
    if (!host) return;
    var id = providerId();
    var p = provider();
    var ok = await loadScript(p.script);
    if (!ok) {
      state().message = t('captcha.failedMsg'); state().messageKind = 'error';
      return;
    }
    var key = siteKey();
    try {
      if (id === 'hcaptcha' && window.hcaptcha && window.hcaptcha.render) {
        window.hcaptcha.render(host, { sitekey: key, callback: function (tok) { verifyToken(tok, c.trigger); } });
      } else if (id === 'turnstile' && window.turnstile && window.turnstile.render) {
        window.turnstile.render(host, { sitekey: key, callback: function (tok) { verifyToken(tok, c.trigger); } });
      } else if (id === 'recaptcha_v2' && window.grecaptcha && window.grecaptcha.render) {
        window.grecaptcha.render(host, { sitekey: key, callback: function (tok) { verifyToken(tok, c.trigger); } });
      }
    } catch (e) { /* widget errors never break the auth form */ }
  }

  C2.actions = C2.actions || {};
  C2.actions['captcha-verify'] = async function () {
    var s = state();
    if (isLocked()) { C2.rerenderKeepScroll(); return; }
    if (!s.token) { s.message = t('captcha.pleaseComplete'); s.messageKind = 'error'; await C2.rerenderKeepScroll(); return; }
    await verifyToken(s.token, riskTrigger());
    await C2.rerenderKeepScroll();
  };

  window.C2_CAPTCHA = {
    PROVIDERS: PROVIDERS,
    THRESHOLDS: { LOGIN_FAIL_THRESHOLD: LOGIN_FAIL_THRESHOLD, LOCKOUT_FAILURES: LOCKOUT_FAILURES, LOCKOUT_MS: LOCKOUT_MS },
    providerId: providerId,
    provider: provider,
    siteKey: siteKey,
    isConfigured: isConfigured,
    verifyEndpoint: verifyEndpoint,
    riskTrigger: riskTrigger,
    current: current,
    required: function () { return current().required; },
    isLocked: isLocked,
    lockedRemainingMs: lockedRemainingMs,
    loginFailures: loginFailures,
    captchaFailures: captchaFailures,
    recordLoginFailure: recordLoginFailure,
    resetLoginFailures: resetLoginFailures,
    flagRateLimit: flagRateLimit,
    flagBotSignal: flagBotSignal,
    recordFailure: recordFailure,
    resetFailures: resetFailures,
    resetOnSuccess: resetOnSuccess,
    verifyToken: verifyToken,
    panelHtml: panelHtml,
    mount: mount,
    state: state
  };
})();
