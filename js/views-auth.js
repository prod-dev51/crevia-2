/* =============================================================================
 * Crevia 2.0 — auth & approval-status views (EN / KO)
 * Sign in / Sign up / Verify / Reset password / Request access / Pending /
 * Rejected / Suspended / No profile
 *
 * Signup UX (4-step progress, EN/KO, light/dark, mobile/PC):
 *   ① Account created  ② Email verified  ③ Request submitted  ④ Admin approval
 *   Every step is derived from the real server state (auth user +
 *   email_confirmed_at, public.signup_requests, public.profiles.status).
 *   A failed request never wipes what the member typed — the draft stays and
 *   only the approval request is retried. Success is shown only after the
 *   signup_requests row is read back from the server.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;

  function T(key, vars) { return C2.t(key, undefined, vars); }

  var DRAFT_KEY = 'crevia2_req_draft';
  var REQ_COLS = 'id,user_id,requested_handle,display_name,reason,status,admin_note,reviewed_at,created_at,ip_duplicate_flag,ip_over_account_limit';
  var REQ_PATHS = ['/request', '/pending', '/rejected'];

  function readDraft() {
    try {
      var raw = sessionStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (d && typeof d === 'object') return { handle: String(d.handle || ''), display_name: String(d.display_name || ''), reason: String(d.reason || '') };
    } catch (e) { /* ignore */ }
    return null;
  }
  function saveDraft(d) {
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d || {})); } catch (e) { /* ignore */ }
  }
  function clearDraft() {
    try { sessionStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }
  }

  var GOOGLE_SVG = '<svg class="oauth-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1C3.3 21.3 7.3 24 12 24Z"/><path fill="#FBBC05" d="M5.3 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.3C.5 8.2 0 10 0 12s.5 3.8 1.3 5.4l4-3.1Z"/><path fill="#EA4335" d="M12 4.7c1.8 0 3.3.6 4.6 1.8l3.4-3.4C18 1.2 15.2 0 12 0 7.3 0 3.3 2.7 1.3 6.6l4 3.1c.9-2.9 3.6-5 6.7-5Z"/></svg>';
  var GITHUB_SVG = '<svg class="oauth-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3Z"/></svg>';

  function clearSupportFlash() {
    var f = st.supportFlash;
    st.supportFlash = null;
    return f;
  }

  /* ------------------------------------------- signup progress (real state) */

  function latestRequest() {
    var list = st.requests || [];
    return list.length ? list[0] : null;
  }

  function emailVerified() {
    var u = st.user || (st.session && st.session.user) || null;
    return !!(u && (u.email_confirmed_at || u.confirmed_at));
  }

  /**
   * 4-step signup progress derived from actual server data only:
   *   st.user (auth.users), email_confirmed_at, st.requests[0] (signup_requests),
   *   st.profile.status (profiles.status).
   * states: done | current | todo | failed
   */
  function signupSteps() {
    var p = st.profile || null;
    var req = latestRequest();
    var created = !!(st.user || (st.session && st.session.user));
    var verified = created && emailVerified();
    var reqStatus = req ? req.status : null;
    var approved = (p && p.status === 'active') || reqStatus === 'approved';

    var s1 = created ? 'done' : 'current';

    var s2;
    if (verified) s2 = 'done';
    else if (created) s2 = 'current';
    else s2 = 'todo';

    var s3;
    if (req && (reqStatus === 'pending' || reqStatus === 'approved')) s3 = 'done';
    else if (req && reqStatus === 'rejected') s3 = 'done'; // it WAS submitted; the rejection shows on step 4
    else if (verified) s3 = st.requestError ? 'failed' : 'current';
    else s3 = 'todo';

    var s4;
    if (approved) s4 = 'done';
    else if (reqStatus === 'pending') s4 = 'current';
    else if (reqStatus === 'rejected') s4 = 'failed';
    else s4 = 'todo';

    return [
      { n: 1, state: s1, title: T('access.step1.title'), desc: T('access.step1.descDone'), stateText: T('access.state.done') },
      { n: 2, state: s2,
        title: T('access.step2.title'),
        desc: s2 === 'done' ? T('access.step2.descDone') : T('access.step2.descTodo'),
        stateText: s2 === 'done' ? T('access.state.done') : (s2 === 'current' ? T('access.state.action') : T('access.state.todo')) },
      { n: 3, state: s3,
        title: T('access.step3.title'),
        desc: s3 === 'done' ? T('access.step3.descDone') : (s3 === 'failed' ? T('access.step3.descFailed') : (s3 === 'current' ? T('access.step3.descTodo') : T('access.step3.descTodo'))),
        stateText: s3 === 'done' ? T('access.state.done') : (s3 === 'failed' ? T('access.state.action') : (s3 === 'current' ? T('access.state.action') : T('access.state.todo'))) },
      { n: 4, state: s4,
        title: T('access.step4.title'),
        desc: s4 === 'done' ? T('access.step4.descDone') : (s4 === 'current' ? T('access.step4.descWaiting') : (s4 === 'failed' ? T('access.step4.descRejected') : T('access.step4.descTodo'))),
        stateText: s4 === 'done' ? T('access.state.done') : (s4 === 'current' ? T('access.state.waiting') : (s4 === 'failed' ? T('access.state.rejected') : T('access.state.todo'))) }
    ];
  }

  function stepperHtml() {
    var steps = signupSteps();
    var items = steps.map(function (s) {
      var dot = s.state === 'done' ? '✓' : (s.state === 'failed' ? '✕' : String(s.n));
      return '<li class="signup-step" data-step="' + s.n + '" data-state="' + s.state + '"' + (s.state === 'current' ? ' aria-current="step"' : '') + '>' +
        '<span class="step-dot" aria-hidden="true">' + dot + '</span>' +
        '<span class="step-body">' +
          '<span class="step-title"><span>' + esc(s.n + '. ' + s.title) + '</span><span class="step-state">' + esc(s.stateText) + '</span></span>' +
          '<span class="step-desc">' + esc(s.desc) + '</span>' +
        '</span>' +
      '</li>';
    }).join('');
    return '<div class="signup-progress" data-signup-progress="1">' +
      '<p class="signup-progress-title">' + esc(T('access.stepsHeading')) + '</p>' +
      '<ol class="signup-steps" aria-label="' + esc(T('access.stepperAria')) + '">' + items + '</ol>' +
    '</div>';
  }

  function stateKey() {
    var p = st.profile || {};
    var req = latestRequest();
    return [p.status || '', p.handle || '', req ? req.id : '', req ? req.status : '', emailVerified() ? '1' : '0'].join('|');
  }

  /** Re-read the real signup state from the server (signup_requests, profiles, auth user). */
  C2.recheckSignupState = async function () {
    var SB = st.sb;
    if (!SB || !st.session || st._signupRechecking) return null;
    st._signupRechecking = true;
    try {
      var uid = st.session.user.id;
      try {
        var ur = await SB.auth.getUser();
        if (ur && ur.data && ur.data.user) {
          st.user = ur.data.user;
          if (st.session) st.session.user = ur.data.user;
        }
      } catch (e) { /* keep the cached user */ }
      var rq = await SB.from('signup_requests').select(REQ_COLS).eq('user_id', uid).order('created_at', { ascending: false }).limit(5);
      if (!rq.error) st.requests = rq.data || [];
      var pf = await SB.from('profiles').select('id,email,handle,display_name,role,status').eq('id', uid).maybeSingle();
      if (!pf.error && pf.data) {
        if (!st.profile) st.profile = pf.data;
        else { st.profile.status = pf.data.status; st.profile.handle = pf.data.handle; st.profile.display_name = pf.data.display_name; }
      }
      st.signupCheckedAt = Date.now();
      return latestRequest();
    } catch (e) {
      return null;
    } finally {
      st._signupRechecking = false;
    }
  };

  /** Auto-restore on navigation / refresh / re-focus: only re-render if the server state changed. */
  function scheduleRecheck() {
    if (!st.session) return;
    if (st._signupRecheckTimer) return;
    if (st.signupCheckedAt && (Date.now() - st.signupCheckedAt) < 4000) return;
    st._signupRecheckTimer = setTimeout(async function () {
      st._signupRecheckTimer = null;
      var before = stateKey();
      await C2.recheckSignupState();
      var after = stateKey();
      var route = C2.parseRoute();
      if (before !== after && REQ_PATHS.indexOf(route.path) >= 0 && st.session) C2.requestRender();
    }, 40);
  }

  // Re-check the real server state when the tab becomes visible again (reconnect / back to app).
  if (typeof document !== 'undefined' && !C2._signupVisibilityBound) {
    C2._signupVisibilityBound = true;
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      if (!st.session) return;
      var path = C2.parseRoute().path;
      if (REQ_PATHS.indexOf(path) >= 0) { st.signupCheckedAt = 0; C2.requestRender(); }
    });
  }

  function policyLine() {
    var ps = st.platformSettings || {};
    var free = (st.plans || []).filter(function (p) { return p.code === 'free'; })[0] || null;
    var quota = (free && free.per_account_quota_bytes) || ps.per_account_quota_bytes || 52428800;
    var seats = ps.max_beta_members != null ? ps.max_beta_members : 10;
    return T('access.policyLine', { seats: seats, quota: C2.fmtMb(quota) });
  }

  /* ------------------------------------------------------------------- auth */

  function authHero() {
    return '<div class="auth-hero">' +
      '<p class="eyebrow">' + esc(T('auth.heroEyebrow')) + '</p>' +
      '<h1>' + esc(T('auth.heroTitle')) + '</h1>' +
      '<p class="lede">' + esc(T('auth.heroLede')) + '</p>' +
      '<ul class="hero-points">' +
        '<li><span class="dot" aria-hidden="true"></span>' + esc(T('auth.heroP1')) + '</li>' +
        '<li><span class="dot" aria-hidden="true"></span>' + esc(T('auth.heroP2')) + '</li>' +
        '<li><span class="dot" aria-hidden="true"></span>' + esc(T('auth.heroP3')) + '</li>' +
        '<li><span class="dot" aria-hidden="true"></span>' + esc(T('auth.heroP4')) + '</li>' +
      '</ul>' +
    '</div>';
  }

  function oauthButtons() {
    var o = st.oauth || {};
    function btn(id, label, svg) {
      var state = o[id];
      var badge = state === false ? '<span class="badge badge-neutral">' + esc(T('auth.oauthSetupNeeded')) + '</span>' : '';
      return '<button type="button" class="btn btn-oauth" data-action="oauth" data-provider="' + id + '">' + svg + '<span>' + esc(T('auth.continueWith', { name: label })) + '</span>' + badge + '</button>';
    }
    return '<div class="divider"><span>' + esc(T('auth.orContinue')) + '</span></div>' +
      '<div class="oauth-row">' + btn('google', 'Google', GOOGLE_SVG) + btn('github', 'GitHub', GITHUB_SVG) + '</div>' +
      '<div id="oauth-msg" class="oauth-msg" aria-live="polite"></div>';
  }

  C2.views.auth = function (mode) {
    if (['signin', 'signup', 'forgot'].indexOf(mode) < 0) mode = 'signin';
    st.authMode = mode;
    var tabs = '<div class="seg-tabs" role="tablist" aria-label="' + esc(T('auth.tabsAria')) + '">' +
      '<button type="button" role="tab" aria-selected="' + (mode === 'signin') + '" class="seg-tab' + (mode === 'signin' ? ' active' : '') + '" data-action="auth-mode" data-mode="signin">' + esc(T('auth.tabSignin')) + '</button>' +
      '<button type="button" role="tab" aria-selected="' + (mode === 'signup') + '" class="seg-tab' + (mode === 'signup' ? ' active' : '') + '" data-action="auth-mode" data-mode="signup">' + esc(T('auth.tabSignup')) + '</button>' +
      '</div>';

    var body = '';
    // Risk-triggered CAPTCHA (js/captcha.js): only appears after >=3 failed logins,
    // a rate-limit signal or a bot/signup signal. Unconfigured → honest notice only.
    var captchaHtml = (window.C2_CAPTCHA && C2_CAPTCHA.panelHtml) ? C2_CAPTCHA.panelHtml() : '';
    var authErrHtml = st.authError
      ? '<p class="field-error" id="auth-error" role="alert">' + esc(st.authError) + '</p>'
      : '<p class="field-error" id="auth-error" role="alert" hidden></p>';
    if (mode === 'signin') {
      body = '<form class="form" data-form="signin" novalidate>' +
        '<label class="field"><span class="label">' + esc(T('auth.labelEmail')) + '</span><input class="input" type="email" name="email" autocomplete="email" required placeholder="' + esc(T('auth.phEmail')) + '"></label>' +
        '<label class="field"><span class="label">' + esc(T('auth.labelPassword')) + '</span><input class="input" type="password" name="password" autocomplete="current-password" required placeholder="' + esc(T('auth.phPassword')) + '"></label>' +
        C2.fieldError(null) +
        authErrHtml +
        captchaHtml +
        '<button class="btn primary block" type="submit">' + esc(T('auth.btnSignin')) + '</button>' +
        '<div class="form-links"><button type="button" class="link-btn" data-action="auth-mode" data-mode="forgot">' + esc(T('auth.btnForgot')) + '</button></div>' +
      '</form>' + oauthButtons();
    } else if (mode === 'signup') {
      body = '<form class="form" data-form="signup" novalidate>' +
        '<label class="field"><span class="label">' + esc(T('auth.labelEmail')) + '</span><input class="input" type="email" name="email" autocomplete="email" required placeholder="' + esc(T('auth.phEmail')) + '"></label>' +
        '<label class="field"><span class="label">' + esc(T('auth.labelPassword')) + '</span><input class="input" type="password" name="password" autocomplete="new-password" minlength="8" required placeholder="' + esc(T('auth.phNewPassword')) + '"></label>' +
        '<label class="field"><span class="label">' + esc(T('auth.labelConfirm')) + '</span><input class="input" type="password" name="confirm" autocomplete="new-password" minlength="8" required placeholder="' + esc(T('auth.phRepeatPassword')) + '"></label>' +
        '<label class="hp-field" aria-hidden="true"><span>Website</span><input type="text" name="website" tabindex="-1" autocomplete="off"></label>' +
        '<p class="help">' + esc(T('auth.signupHelp')) + '</p>' +
        (window.C2 && C2.country ? C2.country.disclosureHtml('signup') : '') +
        authErrHtml +
        captchaHtml +
        '<button class="btn primary block" type="submit">' + esc(T('auth.btnSignup')) + '</button>' +
      '</form>' + oauthButtons();
    } else {
      body = '<form class="form" data-form="forgot" novalidate>' +
        '<p class="help">' + esc(T('auth.forgotHelp')) + '</p>' +
        '<label class="field"><span class="label">' + esc(T('auth.labelEmail')) + '</span><input class="input" type="email" name="email" autocomplete="email" required placeholder="' + esc(T('auth.phEmail')) + '"></label>' +
        '<p class="field-error" id="auth-error" role="alert" hidden></p>' +
        '<div id="forgot-msg" aria-live="polite"></div>' +
        '<button class="btn primary block" type="submit">' + esc(T('auth.btnSendReset')) + '</button>' +
        '<div class="form-links"><button type="button" class="link-btn" data-action="auth-mode" data-mode="signin">' + C2.icon('arrow-left', 16) + esc(T('auth.verifyBack')) + '</button></div>' +
      '</form>';
    }

    C2.setMain('<section class="auth-wrap">' + authHero() +
      '<div class="auth-card card">' + (mode === 'forgot' ? '<h2 class="auth-card-title">' + esc(T('auth.resetTitle')) + '</h2>' : tabs) + body +
      '<p class="auth-foot">' + esc(T('auth.footNote')) + '</p></div></section>');
    if (window.C2_CAPTCHA && C2_CAPTCHA.mount) { try { C2_CAPTCHA.mount(); } catch (e) { /* never break auth */ } }
  };

  function authError(msg) {
    st.authError = msg;
    var el = document.getElementById('auth-error');
    if (!el) { C2.toast(msg, 'danger'); return; }
    el.textContent = msg;
    el.hidden = false;
  }

  C2.actions['auth-mode'] = function (el) {
    st.authNotice = null;
    st.authError = null;
    var mode = el.dataset.mode || 'signin';
    st.authMode = mode;
    C2.go('/' + mode);
  };

  C2.forms['signin'] = async function (form) {
    var email = (form.elements.email.value || '').trim().toLowerCase();
    var password = form.elements.password.value || '';
    if (!email || !password) { authError(T('auth.errEmailRequired')); return; }
    if (window.C2_CAPTCHA) {
      if (C2_CAPTCHA.isLocked()) { authError(C2.t('captcha.lockedBlocked')); await C2.rerenderKeepScroll(); return; }
      if (C2_CAPTCHA.required() && C2_CAPTCHA.isConfigured() && !C2_CAPTCHA.state().verified) { authError(C2.t('captcha.pleaseComplete')); return; }
    }
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = T('auth.btnSigningIn');
    var res = await st.sb.auth.signInWithPassword({ email: email, password: password });
    btn.disabled = false; btn.textContent = T('auth.btnSignin');
    if (res.error) {
      var msg = C2.authErrMsg(res.error.message);
      if (/email not confirmed/i.test(res.error.message || '')) {
        st.pendingEmail = email;
        C2.go('/verify');
        return;
      }
      if (window.C2_CAPTCHA) {
        var wasReq = C2_CAPTCHA.required();
        C2_CAPTCHA.recordLoginFailure();
        if (/rate limit|too many/i.test(res.error.message || '') || res.error.status === 429) C2_CAPTCHA.flagRateLimit();
        if (C2_CAPTCHA.required()) {
          if (!wasReq) C2_CAPTCHA.state().message = C2.t('captcha.afterFailure');
          st.authError = msg;
          await C2.rerenderKeepScroll();
          return;
        }
      }
      authError(msg);
      return;
    }
    if (window.C2_CAPTCHA) C2_CAPTCHA.resetOnSuccess();
    st.authError = null;
    st.session = res.data.session;
    st.user = res.data.session.user;
    st.contextUserId = null;
    st.authNotice = null;
    st.signupCheckedAt = 0;
    C2.toast(T('auth.signedInToast'));
    var r = C2.parseRoute();
    if (r.path === '/' || r.path === '/signin' || r.path === '/signup' || r.path === '/forgot') C2.go('/');
    else C2.requestRender();
    await C2.render();
  };

  C2.forms['signup'] = async function (form) {
    var email = (form.elements.email.value || '').trim().toLowerCase();
    var password = form.elements.password.value || '';
    var confirm = form.elements.confirm.value || '';
    // Bot signal: the hidden honeypot field is invisible to people and only bots fill it.
    var hp = form.elements.website ? String(form.elements.website.value || '').trim() : '';
    if (window.C2_CAPTCHA && hp) {
      C2_CAPTCHA.flagBotSignal('signup');
      C2_CAPTCHA.state().message = C2.t('captcha.botDetected');
      st.authError = C2.t('captcha.botDetected');
      await C2.rerenderKeepScroll();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { authError(T('auth.errEmailInvalid')); return; }
    if (password.length < 8) { authError(T('auth.errPasswordShort')); return; }
    if (password !== confirm) { authError(T('auth.errPasswordMismatch')); return; }
    if (window.C2_CAPTCHA) {
      if (C2_CAPTCHA.isLocked()) { authError(C2.t('captcha.lockedBlocked')); await C2.rerenderKeepScroll(); return; }
      if (C2_CAPTCHA.required() && C2_CAPTCHA.isConfigured() && !C2_CAPTCHA.state().verified) { authError(C2.t('captcha.pleaseComplete')); return; }
    }
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = T('auth.btnCreating');
    var res = await st.sb.auth.signUp({ email: email, password: password, options: { emailRedirectTo: C2.buildRedirect('verified') } });
    btn.disabled = false; btn.textContent = T('auth.btnSignup');
    if (res.error) {
      var m = String(res.error.message || '');
      if (/rate limit|too many/i.test(m) || res.error.status === 429) {
        if (window.C2_CAPTCHA) {
          C2_CAPTCHA.flagRateLimit();
          if (C2_CAPTCHA.required()) { st.authError = C2.authErrMsg(m); await C2.rerenderKeepScroll(); return; }
        }
      }
      if (res.error.code === 'user_already_exists' || /already registered/i.test(m)) { authError(T('auth.errAlreadyRegistered')); return; }
      authError(C2.authErrMsg(m));
      return;
    }
    if (window.C2_CAPTCHA) C2_CAPTCHA.resetOnSuccess();
    st.authError = null;
    if (res.data && res.data.user && Array.isArray(res.data.user.identities) && res.data.user.identities.length === 0) {
      authError(T('auth.errAlreadyRegisteredReset'));
      return;
    }
    if (res.data && res.data.session) {
      st.session = res.data.session;
      st.user = res.data.session.user;
      st.contextUserId = null;
      C2.go('/');
      await C2.render();
      return;
    }
    st.pendingEmail = email;
    C2.go('/verify');
  };

  C2.forms['forgot'] = async function (form) {
    var email = (form.elements.email.value || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { authError(T('auth.errEmailInvalid')); return; }
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = T('auth.btnSending');
    var res = await st.sb.auth.resetPasswordForEmail(email, { redirectTo: C2.buildRedirect('reset-password') });
    btn.disabled = false; btn.textContent = T('auth.btnSendReset');
    if (res.error) { authError(C2.authErrMsg(res.error.message)); return; }
    var box = document.getElementById('forgot-msg');
    if (box) box.innerHTML = C2.alertHtml('ok', T('auth.forgotSent', { email: email }));
  };

  C2.actions['oauth'] = async function (el) {
    var provider = el.dataset.provider === 'github' ? 'github' : 'google';
    var label = provider === 'github' ? 'GitHub' : 'Google';
    var known = st.oauth ? st.oauth[provider] : null;
    var box = document.getElementById('oauth-msg');
    if (known === false) {
      var msg = T('auth.oauthNotEnabled', { label: label });
      if (box) box.innerHTML = C2.alertHtml('warn', msg);
      return;
    }
    try {
      var res = await st.sb.auth.signInWithOAuth({ provider: provider, options: { redirectTo: C2.buildRedirect('oauth') } });
      if (res && res.error) {
        if (box) box.innerHTML = C2.alertHtml('warn', T('auth.oauthStartFail', { label: label, msg: C2.authErrMsg(res.error.message) }));
      }
    } catch (e) {
      if (box) box.innerHTML = C2.alertHtml('warn', T('auth.oauthStartFail', { label: label, msg: (e.message || e) }));
    }
  };

  /* ------------------------------------------------------------ verify email */

  C2.views.verify = function () {
    var email = st.pendingEmail || '';
    C2.setMain('<section class="center-card card verify-card">' +
      '<div class="big-icon" aria-hidden="true">' + C2.icon('mail', 22) + '</div>' +
      '<h1>' + esc(T('auth.verifyTitle')) + '</h1>' +
      (email ? '<p>' + T('auth.verifySentTo', { email: '<strong>' + esc(email) + '</strong>' }) + '</p>'
             : '<p>' + esc(T('auth.verifySentGeneric')) + '</p>') +
      '<div class="btn-row center">' +
        '<button type="button" class="btn primary" data-action="verify-refresh">' + esc(T('auth.verifyBtnContinue')) + '</button>' +
        '<button type="button" class="btn" data-action="resend-verify">' + esc(T('auth.verifyBtnResend')) + '</button>' +
      '</div>' +
      '<div id="verify-msg" aria-live="polite"></div>' +
      '<div class="form-links center"><button type="button" class="link-btn" data-action="auth-mode" data-mode="signin">' + C2.icon('arrow-left', 16) + esc(T('auth.verifyBack')) + '</button></div>' +
      '<p class="help center">' + esc(T('auth.verifyHelp')) + '</p>' +
      '</section>');
  };

  C2.actions['resend-verify'] = async function () {
    var email = st.pendingEmail;
    var box = document.getElementById('verify-msg');
    if (!email) { if (box) box.innerHTML = C2.alertHtml('warn', T('auth.verifyResendNeedEmail')); return; }
    var res = await st.sb.auth.resend({ type: 'signup', email: email, options: { emailRedirectTo: C2.buildRedirect('verified') } });
    if (res.error) { if (box) box.innerHTML = C2.alertHtml('danger', C2.authErrMsg(res.error.message)); return; }
    if (box) box.innerHTML = C2.alertHtml('ok', T('auth.verifyResent', { email: email }));
  };

  C2.actions['verify-refresh'] = async function () {
    var box = document.getElementById('verify-msg');
    var res = await st.sb.auth.getSession();
    var session = res.data && res.data.session;
    if (!session) {
      if (box) box.innerHTML = C2.alertHtml('warn', T('auth.verifyWaiting'));
      return;
    }
    st.session = session; st.user = session.user; st.contextUserId = null; st.pendingEmail = null;
    st.signupCheckedAt = 0;
    C2.toast(T('auth.verifyWelcome'));
    C2.go('/');
    await C2.render();
  };

  /* ----------------------------------------------------------- reset password */

  C2.views.resetPassword = function (hasSession) {
    if (!hasSession) {
      C2.setMain('<section class="center-card card">' +
        '<div class="big-icon" aria-hidden="true">' + C2.icon('key-round', 22) + '</div><h1>' + esc(T('auth.resetLinkInvalidTitle')) + '</h1>' +
        '<p class="muted">' + esc(T('auth.resetLinkInvalidBody')) + '</p>' +
        '<div class="btn-row center"><button type="button" class="btn primary" data-action="auth-mode" data-mode="forgot">' + esc(T('auth.resetSendNew')) + '</button>' +
        '<button type="button" class="btn" data-action="auth-mode" data-mode="signin">' + esc(T('auth.verifyBack')) + '</button></div></section>');
      return;
    }
    if (st.resetDone) {
      C2.setMain('<section class="center-card card"><div class="big-icon" aria-hidden="true">' + C2.icon('circle-check', 22) + '</div><h1>' + esc(T('auth.resetDoneTitle')) + '</h1>' +
        '<p class="muted">' + esc(T('auth.resetDoneBody')) + '</p>' +
        '<div class="btn-row center"><button class="btn primary" data-action="reset-done">' + esc(T('auth.resetContinue')) + '</button></div></section>');
      return;
    }
    C2.setMain('<section class="center-card card">' +
      '<div class="big-icon" aria-hidden="true">' + C2.icon('key-round', 22) + '</div><h1>' + esc(T('auth.resetChooseTitle')) + '</h1>' +
      '<p class="muted">' + esc(T('auth.resetChooseBody')) + '</p>' +
      '<form class="form" data-form="reset-password" novalidate>' +
        '<label class="field"><span class="label">' + esc(T('auth.labelNewPassword')) + '</span><input class="input" type="password" name="password" autocomplete="new-password" minlength="8" required placeholder="' + esc(T('auth.phNewPassword')) + '"></label>' +
        '<label class="field"><span class="label">' + esc(T('auth.labelConfirmNew')) + '</span><input class="input" type="password" name="confirm" autocomplete="new-password" minlength="8" required placeholder="' + esc(T('auth.phRepeatPassword')) + '"></label>' +
        '<p class="field-error" id="reset-error" role="alert" hidden></p>' +
        '<button class="btn primary block" type="submit">' + esc(T('auth.btnUpdatePassword')) + '</button>' +
      '</form></section>');
  };

  C2.forms['reset-password'] = async function (form) {
    var password = form.elements.password.value || '';
    var confirm = form.elements.confirm.value || '';
    var err = document.getElementById('reset-error');
    function fail(m) { err.textContent = m; err.hidden = false; }
    if (password.length < 8) { fail(T('auth.errPasswordShort')); return; }
    if (password !== confirm) { fail(T('auth.errPasswordMismatch')); return; }
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = T('auth.btnUpdating');
    var res = await st.sb.auth.updateUser({ password: password });
    btn.disabled = false; btn.textContent = T('auth.btnUpdatePassword');
    if (res.error) { fail(C2.authErrMsg(res.error.message)); return; }
    st.resetDone = true;
    st.recovery = false;
    C2.toast(T('auth.errPasswordUpdated'));
    await C2.render();
  };

  C2.actions['reset-done'] = async function () {
    st.resetDone = false;
    st.recovery = false;
    C2.go('/');
    await C2.render();
  };

  /* ------------------------------------------------------------ request access */

  C2.callSignupIpCheck = async function (body) {
    try {
      var res = await st.sb.functions.invoke('signup-ip-check', { body: body });
      if (!res.error) return { data: res.data, error: null, missing: false, payload: null };
      var err = res.error;
      var status = null;
      var payload = null;
      if (err && err.context) {
        status = err.context.status;
        try { payload = await err.context.json(); } catch (e) { payload = null; }
      }
      var code = (payload && (payload.error || payload.code)) || (err && err.message) || 'edge_error';
      var missing = status === 404 || /function not found|not found/i.test(String(code));
      return { data: null, error: code, status: status, missing: missing, payload: payload };
    } catch (e) {
      return { data: null, error: 'edge_unreachable', status: 0, missing: false, payload: null };
    }
  };

  /* pending / submitted card — shared by /pending and the duplicate-submit guard */
  function pendingCardHtml(g) {
    var req = g.request || latestRequest() || {};
    var flashOk = clearSupportFlash();
    return '<section class="status-page stack">' +
      '<div class="card status-card">' +
        '<div class="status-head"><span class="status-icon" aria-hidden="true">' + C2.icon('hourglass', 22) + '</span><div><p class="eyebrow">' + esc(T('pending.eyebrow')) + '</p><h1>' + esc(T('pending.title')) + '</h1></div>' + C2.badge(T('pending.savedBadge'), 'ok') + '</div>' +
        stepperHtml() +
        '<p class="lede">' + esc(T('pending.lede')) + '</p>' +
        '<dl class="kv">' +
          '<div><dt>' + esc(T('pending.desiredHandle')) + '</dt><dd>' + (req.requested_handle ? '@' + esc(req.requested_handle) : '—') + '</dd></div>' +
          '<div><dt>' + esc(T('pending.displayName')) + '</dt><dd>' + esc(req.display_name || (st.profile && st.profile.display_name) || '—') + '</dd></div>' +
          '<div><dt>' + esc(T('pending.submitted')) + '</dt><dd>' + C2.timeHtml(req.created_at) + '</dd></div>' +
          '<div><dt>' + esc(T('pending.account')) + '</dt><dd>' + esc((st.profile && st.profile.email) || (st.user && st.user.email) || '') + '</dd></div>' +
        '</dl>' +
        '<div class="info-box soft"><strong>' + esc(T('pending.policy')) + '</strong> ' + esc(policyLine()) + '</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn primary" data-action="goto-support">' + esc(T('pending.btnSupport')) + '</button>' +
          '<button type="button" class="btn" data-action="refresh-context">' + esc(T('pending.btnRefresh')) + '</button>' +
        '</div>' +
        '<p class="help">' + esc(T('pending.help')) + '</p>' +
        '<p class="help step-auto-note">' + esc(T('pending.autoNote')) + '</p>' +
      '</div>' +
      C2.supportSectionHtml({ flashOk: flashOk }) +
    '</section>';
  }

  C2.views.requestAccess = function (g) {
    var p = st.profile;
    var req = g.request || null;

    // Duplicate-submit guard: the server already has a pending/approved request.
    if (req && req.status === 'pending') {
      clearDraft();
      st.requestDraft = null;
      C2.setMain(pendingCardHtml({ request: req }));
      scheduleRecheck();
      return;
    }
    if (req && (req.status === 'approved' || (p && p.status === 'active'))) {
      clearDraft();
      st.requestDraft = null;
      C2.setMain('<section class="status-page stack"><div class="card status-card">' +
        '<div class="status-head"><span class="status-icon" aria-hidden="true">' + C2.icon('circle-check', 22) + '</span><div><p class="eyebrow">' + esc(T('pending.eyebrow')) + '</p><h1>' + esc(T('access.alreadyApprovedTitle')) + '</h1></div>' + C2.statusBadge('approved') + '</div>' +
        stepperHtml() +
        '<p class="lede">' + esc(T('access.alreadyApprovedBody')) + '</p>' +
        '<div class="btn-row"><button type="button" class="btn primary" data-action="go" data-path="/create-blog">' + esc(T('access.goCreateBlog')) + '</button></div>' +
      '</div></section>');
      scheduleRecheck();
      return;
    }

    var draft = st.requestDraft || readDraft() || {};
    st.requestDraft = draft;
    var handle = draft.handle != null ? draft.handle : ((p && p.handle) || (req && req.requested_handle) || '');
    var display = draft.display_name != null ? draft.display_name : ((p && p.display_name) || (req && req.display_name) || '');
    var reason = draft.reason != null ? draft.reason : '';
    var err = st.requestError;
    var verified = emailVerified();

    var errBlock = '';
    if (err) {
      if (err.missing) {
        errBlock = '<div class="alert alert-danger" role="alert"><strong>' + esc(T('access.serviceMissingTitle')) + '</strong><br>' + esc(T('access.serviceMissingBody')) + '</div>';
      } else {
        errBlock = '<div class="alert alert-danger" role="alert" data-error-code="' + esc(err.code || '') + '"><strong>' + esc(T('access.errorTitle')) + '</strong><br>' + esc(err.text || '') +
          (err.code !== 'save_unconfirmed' ? '<br><span class="alert-hint">' + esc(T('access.errorRetry')) + '</span>' : '') + '</div>';
      }
    }

    var safeBlock = '';
    if (st.user && (st.profile || st.session)) {
      safeBlock = verified
        ? '<div class="info-box safe-box" data-account-safe="1"><strong>' + C2.icon('shield-check', 16) + ' ' + esc(T('access.accountSafeTitle')) + '</strong><br>' + esc(T('access.accountSafeBody')) + '</div>'
        : '<div class="info-box safe-box" data-account-safe="1"><strong>' + C2.icon('shield-check', 16) + ' ' + esc(T('access.accountSafeTitle')) + '</strong><br>' + esc(T('access.accountSafeNoEmail')) + '</div>';
    }

    var html = '<section class="status-page stack">' +
      '<div class="card status-card">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(T('access.eyebrow')) + '</p><h1>' + esc(T('access.title')) + '</h1></div>' + C2.badge(T('access.badge'), 'info') + '</div>' +
        stepperHtml() +
        '<p class="lede">' + T('access.signedInAs', { email: esc((p && p.email) || (st.user && st.user.email) || '') }) + '</p>' +
        errBlock +
        safeBlock +
        '<form class="form" data-form="request-access" novalidate autocomplete="off">' +
          '<div class="field-row">' +
            '<label class="field grow"><span class="label">' + esc(T('access.desiredHandle')) + '</span>' +
              '<span class="input-prefix"><span class="prefix">@</span><input class="input" id="req-handle" name="handle" type="text" maxlength="24" required value="' + esc(handle) + '" placeholder="' + esc(T('access.phHandle')) + '" autocomplete="off" autocapitalize="none" spellcheck="false" data-input="req-draft"></span>' +
              '<span class="help">' + T('access.handleHelp') + '</span>' +
            '</label>' +
            '<label class="field grow"><span class="label">' + esc(T('access.displayName')) + '</span>' +
              '<input class="input" id="req-display" name="display_name" type="text" maxlength="80" value="' + esc(display) + '" placeholder="' + esc(T('access.phDisplay')) + '" data-input="req-draft"></label>' +
          '</div>' +
          '<label class="field"><span class="label">' + T('access.reasonLabel') + '</span>' +
            '<textarea class="input" id="req-reason" name="reason" rows="3" maxlength="1000" placeholder="' + esc(T('access.phReason')) + '" data-input="req-draft">' + esc(reason) + '</textarea></label>' +
          '<div class="info-box"><strong>' + esc(T('access.ipTitle')) + '</strong> ' + T('access.ipBody') + '</div>' +
          (window.C2 && C2.country ? C2.country.disclosureHtml('request') : '') +
          '<div class="btn-row"><button class="btn primary" type="submit">' + esc(T('access.btnSubmit')) + '</button>' +
          '<button class="btn" type="button" data-action="goto-support">' + esc(T('access.btnSupport')) + '</button></div>' +
        '</form>' +
        '<div class="info-box soft"><strong>' + esc(T('access.betaPolicy')) + '</strong> ' + esc(policyLine()) + '</div>' +
      '</div>' +
      C2.supportSectionHtml({ flashOk: null }) +
    '</section>';
    C2.setMain(html);
    scheduleRecheck();
  };

  /* Keep the draft in state + sessionStorage so a retry, navigation or reload
     never resets what the member already typed. */
  C2.actions['req-draft'] = function (el) {
    var form = el.closest ? el.closest('form[data-form="request-access"]') : null;
    if (!form) return;
    if (el.id === 'req-handle') {
      var v = String(el.value || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (v !== el.value) el.value = v;
    }
    var d = {
      handle: String(form.elements.handle ? form.elements.handle.value : '').trim().toLowerCase(),
      display_name: String(form.elements.display_name ? form.elements.display_name.value : '').trim(),
      reason: String(form.elements.reason ? form.elements.reason.value : '')
    };
    st.requestDraft = d;
    saveDraft(d);
  };
  // Back-compat alias (older markup used data-input="req-handle-normalize").
  C2.actions['req-handle-normalize'] = function (el) {
    var v = String(el.value || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (v !== el.value) el.value = v;
  };

  C2.forms['request-access'] = async function (form) {
    if (st.requestSubmitting) return;
    var handle = String(form.elements.handle.value || '').trim().toLowerCase();
    var display = String(form.elements.display_name.value || '').trim();
    var reason = String(form.elements.reason.value || '').trim();
    st.requestDraft = { handle: handle, display_name: display, reason: reason };
    saveDraft(st.requestDraft);

    if (!/^[a-z0-9_]{3,24}$/.test(handle)) {
      st.requestError = { code: 'invalid_handle', text: C2.signupErrMsg('invalid_handle') };
      await C2.rerenderKeepScroll();
      return;
    }
    if (reason.length > 1000) {
      st.requestError = { code: 'reason_too_long', text: T('access.introTooLong') };
      await C2.rerenderKeepScroll();
      return;
    }

    var btn = form.querySelector('button[type=submit]');
    st.requestSubmitting = true;
    btn.disabled = true; btn.textContent = T('access.btnSubmitting');
    var resetBtn = function () {
      st.requestSubmitting = false;
      if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = T('access.btnSubmit'); }
    };
    try {
      // 0) Duplicate-submit guard against the real server state.
      var dup = await st.sb.from('signup_requests').select(REQ_COLS)
        .eq('user_id', st.user.id).in('status', ['pending', 'approved'])
        .order('created_at', { ascending: false }).limit(1);
      if (!dup.error && dup.data && dup.data.length) {
        st.requestError = null;
        st.requestDraft = null;
        clearDraft();
        try { await C2.loadContext(); } catch (e2) { /* the confirmed row is enough */ }
        st.signupCheckedAt = Date.now();
        C2.toast(T('access.dupToast'));
        if (dup.data[0].status === 'approved') C2.go('/'); else C2.go('/pending');
        resetBtn();
        await C2.render();
        return;
      }

      // 1) Edge Function: hashed-IP rate limit + submit_signup_request().
      var out = await C2.callSignupIpCheck({ requested_handle: handle, display_name: display, reason: reason });
      if (out.error) {
        st.requestError = out.missing
          ? { missing: true }
          : { code: out.error, text: C2.signupErrMsg(out.error, out.payload) };
        resetBtn();
        await C2.rerenderKeepScroll();
        return;
      }

      // 2) Success is shown ONLY after the signup_requests row is read back from the server.
      btn.textContent = T('access.btnCheckingSave');
      var check = await st.sb.from('signup_requests').select(REQ_COLS)
        .eq('user_id', st.user.id).eq('status', 'pending')
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      var wantId = out.data && out.data.request_id ? String(out.data.request_id) : null;
      var saved = !check.error && check.data && (!wantId || String(check.data.id) === wantId);
      if (!saved) {
        st.requestError = { code: 'save_unconfirmed', text: C2.signupErrMsg('save_unconfirmed') };
        resetBtn();
        await C2.rerenderKeepScroll();
        return;
      }

      st.requestError = null;
      st.requestDraft = null;
      clearDraft();
      st.signupCheckedAt = Date.now();
      if (!st.requests || !st.requests.length || String(st.requests[0].id) !== String(check.data.id)) {
        st.requests = [check.data].concat((st.requests || []).filter(function (r) { return String(r.id) !== String(check.data.id); }));
      }
      try { await C2.loadContext(); } catch (e3) { /* row already confirmed from server */ }
      st.signupCheckedAt = Date.now();
      C2.toast(T('access.successToast'));
      resetBtn();
      C2.go('/pending');
      await C2.render();
    } catch (e) {
      st.requestError = { code: 'network_error', text: C2.signupErrMsg(e && e.name === 'TypeError' ? 'network_error' : 'server_error') };
      resetBtn();
      await C2.rerenderKeepScroll();
    } finally {
      resetBtn();
    }
  };

  /* ------------------------------------------------------------- pending etc. */

  C2.views.pending = function (g) {
    C2.setMain(pendingCardHtml(g));
    scheduleRecheck();
  };

  C2.views.rejected = function (g) {
    var req = g.request || latestRequest() || {};
    var flashOk = clearSupportFlash();
    var html = '<section class="status-page stack">' +
      '<div class="card status-card">' +
        '<div class="status-head"><span class="status-icon" aria-hidden="true">' + C2.icon('inbox', 22) + '</span><div><p class="eyebrow">' + esc(T('rejected.eyebrow')) + '</p><h1>' + esc(T('rejected.title')) + '</h1></div>' + C2.statusBadge('rejected') + '</div>' +
        stepperHtml() +
        '<p class="lede">' + esc(T('rejected.lede')) + '</p>' +
        (req.admin_note ? '<blockquote class="quote"><span class="quote-label">' + esc(T('rejected.noteLabel')) + '</span><p class="pre-wrap">' + esc(req.admin_note) + '</p></blockquote>' : '<div class="info-box soft">' + esc(T('rejected.noNote')) + '</div>') +
        '<dl class="kv">' +
          '<div><dt>' + esc(T('rejected.kvHandle')) + '</dt><dd>' + (req.requested_handle ? '@' + esc(req.requested_handle) : '—') + '</dd></div>' +
          '<div><dt>' + esc(T('rejected.kvSubmitted')) + '</dt><dd>' + C2.timeHtml(req.created_at) + '</dd></div>' +
          '<div><dt>' + esc(T('rejected.kvReviewed')) + '</dt><dd>' + C2.timeHtml(req.reviewed_at) + '</dd></div>' +
        '</dl>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn primary" data-action="goto-support">' + esc(T('pending.btnSupport')) + '</button>' +
          '<button type="button" class="btn" data-action="go" data-path="/request">' + esc(T('rejected.btnNew')) + '</button>' +
          '<button type="button" class="btn ghost" data-action="refresh-context">' + esc(T('pending.btnRefresh')) + '</button>' +
        '</div>' +
        '<p class="help">' + esc(T('rejected.help')) + '</p>' +
      '</div>' +
      C2.supportSectionHtml({ flashOk: flashOk }) +
    '</section>';
    C2.setMain(html);
    scheduleRecheck();
  };

  C2.views.suspended = async function (g) {
    if (!st.suspendedNote) {
      try {
        var r = await st.sb.from('notifications').select('title,body,created_at').eq('recipient_id', st.user.id).eq('type', 'system').ilike('title', '%suspended%').order('created_at', { ascending: false }).limit(1).maybeSingle();
        st.suspendedNote = r.error ? null : (r.data || null);
      } catch (e) { st.suspendedNote = null; }
    }
    var note = st.suspendedNote;
    var flashOk = clearSupportFlash();
    var html = '<section class="status-page stack">' +
      '<div class="card status-card">' +
        '<div class="status-head"><span class="status-icon" aria-hidden="true">' + C2.icon('octagon-alert', 22) + '</span><div><p class="eyebrow">' + esc(T('suspended.eyebrow')) + '</p><h1>' + esc(T('suspended.title')) + '</h1></div>' + C2.statusBadge('suspended') + '</div>' +
        '<p class="lede">' + esc(T('suspended.lede')) + '</p>' +
        (note ? '<blockquote class="quote"><span class="quote-label">' + esc(T('suspended.reasonLabel')) + ' · ' + C2.timeHtml(note.created_at) + '</span><p class="pre-wrap">' + esc(note.body || note.title) + '</p></blockquote>' : '') +
        '<dl class="kv">' +
          '<div><dt>' + esc(T('suspended.account')) + '</dt><dd>' + esc((st.profile && st.profile.email) || '') + '</dd></div>' +
          '<div><dt>' + esc(T('suspended.handle')) + '</dt><dd>' + (st.profile && st.profile.handle ? '@' + esc(st.profile.handle) : '—') + '</dd></div>' +
        '</dl>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn primary" data-action="goto-support">' + esc(T('pending.btnSupport')) + '</button>' +
          '<button type="button" class="btn" data-action="refresh-context">' + esc(T('pending.btnRefresh')) + '</button>' +
          '<button type="button" class="btn ghost" data-action="signout">' + esc(T('auth.signOut')) + '</button>' +
        '</div>' +
        '<p class="help">' + esc(T('suspended.help')) + '</p>' +
      '</div>' +
      C2.supportSectionHtml({ flashOk: flashOk }) +
    '</section>';
    C2.setMain(html);
  };

  C2.views.noProfile = function () {
    C2.setMain('<section class="center-card card"><div class="big-icon" aria-hidden="true">' + C2.icon('id-card', 22) + '</div><h1>' + esc(T('noProfile.title')) + '</h1>' +
      '<p class="muted">' + esc(T('noProfile.body')) + '</p>' +
      '<div class="btn-row center"><button type="button" class="btn primary" data-action="refresh-context">' + esc(T('noProfile.btnRefresh')) + '</button>' +
      '<button type="button" class="btn" data-action="signout">' + esc(T('auth.signOut')) + '</button></div></section>');
  };
})();
