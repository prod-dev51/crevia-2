/* =============================================================================
 * Crevia 2.0 — auth & approval-status views
 * Sign in / Sign up / Verify / Reset password / Request access / Pending /
 * Rejected / Suspended / No profile
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;

  var GOOGLE_SVG = '<svg class="oauth-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1C3.3 21.3 7.3 24 12 24Z"/><path fill="#FBBC05" d="M5.3 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.3C.5 8.2 0 10 0 12s.5 3.8 1.3 5.4l4-3.1Z"/><path fill="#EA4335" d="M12 4.7c1.8 0 3.3.6 4.6 1.8l3.4-3.4C18 1.2 15.2 0 12 0 7.3 0 3.3 2.7 1.3 6.6l4 3.1c.9-2.9 3.6-5 6.7-5Z"/></svg>';
  var GITHUB_SVG = '<svg class="oauth-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3Z"/></svg>';

  function clearSupportFlash() {
    var f = st.supportFlash;
    st.supportFlash = null;
    return f;
  }

  function policyLine() {
    var ps = st.platformSettings || {};
    var free = (st.plans || []).filter(function (p) { return p.code === 'free'; })[0] || null;
    var quota = (free && free.per_account_quota_bytes) || ps.per_account_quota_bytes || 52428800;
    var seats = ps.max_beta_members != null ? ps.max_beta_members : 10;
    return 'Invite-only beta · up to ' + seats + ' active members · 1 personal blog per account · ' +
      C2.fmtMb(quota) + ' storage per account · free for everyone (ads off until review approval) · billing disabled';
  }

  /* ------------------------------------------------------------------- auth */

  function authHero() {
    return '<div class="auth-hero">' +
      '<p class="eyebrow">Crevia 2.0 · Invite-only beta</p>' +
      '<h1>Your own little world.</h1>' +
      '<p class="lede">A calm, mint-fresh space for one personal blog per member. Every request is reviewed by an admin before a blog is created.</p>' +
      '<ul class="hero-points">' +
        '<li><span class="dot" aria-hidden="true"></span>One personal blog per account</li>' +
        '<li><span class="dot" aria-hidden="true"></span>Email, Google or GitHub sign-in</li>' +
        '<li><span class="dot" aria-hidden="true"></span>Free for all members · ads disabled until review approval</li>' +
        '<li><span class="dot" aria-hidden="true"></span>Beta · Free Plan Only · Billing Disabled</li>' +
      '</ul>' +
    '</div>';
  }

  function oauthButtons() {
    var o = st.oauth || {};
    function btn(id, label, svg) {
      var state = o[id];
      var badge = state === false ? '<span class="badge badge-neutral">Setup needed</span>' : '';
      return '<button type="button" class="btn btn-oauth" data-action="oauth" data-provider="' + id + '">' + svg + '<span>Continue with ' + label + '</span>' + badge + '</button>';
    }
    return '<div class="divider"><span>or continue with</span></div>' +
      '<div class="oauth-row">' + btn('google', 'Google', GOOGLE_SVG) + btn('github', 'GitHub', GITHUB_SVG) + '</div>' +
      '<div id="oauth-msg" class="oauth-msg" aria-live="polite"></div>';
  }

  C2.views.auth = function (mode) {
    if (['signin', 'signup', 'forgot'].indexOf(mode) < 0) mode = 'signin';
    st.authMode = mode;
    var tabs = '<div class="seg-tabs" role="tablist" aria-label="Account access">' +
      '<button type="button" role="tab" aria-selected="' + (mode === 'signin') + '" class="seg-tab' + (mode === 'signin' ? ' active' : '') + '" data-action="auth-mode" data-mode="signin">Sign in</button>' +
      '<button type="button" role="tab" aria-selected="' + (mode === 'signup') + '" class="seg-tab' + (mode === 'signup' ? ' active' : '') + '" data-action="auth-mode" data-mode="signup">Sign up</button>' +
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
        '<label class="field"><span class="label">Email</span><input class="input" type="email" name="email" autocomplete="email" required placeholder="you@example.com"></label>' +
        '<label class="field"><span class="label">Password</span><input class="input" type="password" name="password" autocomplete="current-password" required placeholder="Your password"></label>' +
        C2.fieldError(null) +
        authErrHtml +
        captchaHtml +
        '<button class="btn primary block" type="submit">Sign in</button>' +
        '<div class="form-links"><button type="button" class="link-btn" data-action="auth-mode" data-mode="forgot">Forgot password?</button></div>' +
      '</form>' + oauthButtons();
    } else if (mode === 'signup') {
      body = '<form class="form" data-form="signup" novalidate>' +
        '<label class="field"><span class="label">Email</span><input class="input" type="email" name="email" autocomplete="email" required placeholder="you@example.com"></label>' +
        '<label class="field"><span class="label">Password</span><input class="input" type="password" name="password" autocomplete="new-password" minlength="8" required placeholder="At least 8 characters"></label>' +
        '<label class="field"><span class="label">Confirm password</span><input class="input" type="password" name="confirm" autocomplete="new-password" minlength="8" required placeholder="Repeat your password"></label>' +
        '<label class="hp-field" aria-hidden="true"><span>Website</span><input type="text" name="website" tabindex="-1" autocomplete="off"></label>' +
        '<p class="help">Email verification is required. New accounts enter the admin approval queue before a blog is created.</p>' +
        (window.C2 && C2.country ? C2.country.disclosureHtml('signup') : '') +
        authErrHtml +
        captchaHtml +
        '<button class="btn primary block" type="submit">Create account</button>' +
      '</form>' + oauthButtons();
    } else {
      body = '<form class="form" data-form="forgot" novalidate>' +
        '<p class="help">Enter your account email and we will send a password reset link.</p>' +
        '<label class="field"><span class="label">Email</span><input class="input" type="email" name="email" autocomplete="email" required placeholder="you@example.com"></label>' +
        '<p class="field-error" id="auth-error" role="alert" hidden></p>' +
        '<div id="forgot-msg" aria-live="polite"></div>' +
        '<button class="btn primary block" type="submit">Send reset link</button>' +
        '<div class="form-links"><button type="button" class="link-btn" data-action="auth-mode" data-mode="signin">' + C2.icon('arrow-left', 16) + 'Back to sign in</button></div>' +
      '</form>';
    }

    C2.setMain('<section class="auth-wrap">' + authHero() +
      '<div class="auth-card card">' + (mode === 'forgot' ? '<h2 class="auth-card-title">Reset password</h2>' : tabs) + body +
      '<p class="auth-foot">Beta · Free Plan Only · Billing Disabled</p></div></section>');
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
    if (!email || !password) { authError('Please enter your email and password.'); return; }
    if (window.C2_CAPTCHA) {
      if (C2_CAPTCHA.isLocked()) { authError(C2.t('captcha.lockedBlocked')); await C2.rerenderKeepScroll(); return; }
      if (C2_CAPTCHA.required() && C2_CAPTCHA.isConfigured() && !C2_CAPTCHA.state().verified) { authError(C2.t('captcha.pleaseComplete')); return; }
    }
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Signing in…';
    var res = await st.sb.auth.signInWithPassword({ email: email, password: password });
    btn.disabled = false; btn.textContent = 'Sign in';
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
    C2.toast('Signed in');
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
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { authError('Please enter a valid email address.'); return; }
    if (password.length < 8) { authError('Password must be at least 8 characters.'); return; }
    if (password !== confirm) { authError('The two passwords do not match.'); return; }
    if (window.C2_CAPTCHA) {
      if (C2_CAPTCHA.isLocked()) { authError(C2.t('captcha.lockedBlocked')); await C2.rerenderKeepScroll(); return; }
      if (C2_CAPTCHA.required() && C2_CAPTCHA.isConfigured() && !C2_CAPTCHA.state().verified) { authError(C2.t('captcha.pleaseComplete')); return; }
    }
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Creating account…';
    var res = await st.sb.auth.signUp({ email: email, password: password, options: { emailRedirectTo: C2.buildRedirect('verified') } });
    btn.disabled = false; btn.textContent = 'Create account';
    if (res.error) {
      var m = String(res.error.message || '');
      if (/rate limit|too many/i.test(m) || res.error.status === 429) {
        if (window.C2_CAPTCHA) {
          C2_CAPTCHA.flagRateLimit();
          if (C2_CAPTCHA.required()) { st.authError = C2.authErrMsg(m); await C2.rerenderKeepScroll(); return; }
        }
      }
      if (res.error.code === 'user_already_exists' || /already registered/i.test(m)) { authError('That email is already registered. Try signing in instead.'); return; }
      authError(C2.authErrMsg(m));
      return;
    }
    if (window.C2_CAPTCHA) C2_CAPTCHA.resetOnSuccess();
    st.authError = null;
    if (res.data && res.data.user && Array.isArray(res.data.user.identities) && res.data.user.identities.length === 0) {
      authError('That email is already registered. Try signing in or reset your password.');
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
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { authError('Please enter a valid email address.'); return; }
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Sending…';
    var res = await st.sb.auth.resetPasswordForEmail(email, { redirectTo: C2.buildRedirect('reset-password') });
    btn.disabled = false; btn.textContent = 'Send reset link';
    if (res.error) { authError(C2.authErrMsg(res.error.message)); return; }
    var box = document.getElementById('forgot-msg');
    if (box) box.innerHTML = C2.alertHtml('ok', 'If an account exists for ' + email + ', a password reset link has been sent. Check your inbox and follow the link.');
  };

  C2.actions['oauth'] = async function (el) {
    var provider = el.dataset.provider === 'github' ? 'github' : 'google';
    var label = provider === 'github' ? 'GitHub' : 'Google';
    var known = st.oauth ? st.oauth[provider] : null;
    var box = document.getElementById('oauth-msg');
    if (known === false) {
      var msg = label + ' sign-in is not enabled on this Supabase project yet. Ask the admin to add ' + label +
        ' OAuth credentials in Supabase → Authentication → Providers (then set the Site URL and redirect URL). You can still use email and password.';
      if (box) box.innerHTML = C2.alertHtml('warn', msg);
      return;
    }
    try {
      var res = await st.sb.auth.signInWithOAuth({ provider: provider, options: { redirectTo: C2.buildRedirect('oauth') } });
      if (res && res.error) {
        if (box) box.innerHTML = C2.alertHtml('warn', label + ' sign-in could not start: ' + C2.authErrMsg(res.error.message) + ' Email and password still work.');
      }
    } catch (e) {
      if (box) box.innerHTML = C2.alertHtml('warn', label + ' sign-in could not start (' + (e.message || e) + '). Email and password still work.');
    }
  };

  /* ------------------------------------------------------------ verify email */

  C2.views.verify = function () {
    var email = st.pendingEmail || '';
    C2.setMain('<section class="center-card card verify-card">' +
      '<div class="big-icon" aria-hidden="true">' + C2.icon('mail', 22) + '</div>' +
      '<h1>Check your inbox</h1>' +
      (email ? '<p>We sent a verification link to <strong>' + esc(email) + '</strong>. Click the link to verify your email, then continue.</p>'
             : '<p>Open the verification link from your sign-up email, then continue.</p>') +
      '<div class="btn-row center">' +
        '<button type="button" class="btn primary" data-action="verify-refresh">I’ve verified — continue</button>' +
        '<button type="button" class="btn" data-action="resend-verify">Resend email</button>' +
      '</div>' +
      '<div id="verify-msg" aria-live="polite"></div>' +
      '<div class="form-links center"><button type="button" class="link-btn" data-action="auth-mode" data-mode="signin">' + C2.icon('arrow-left', 16) + 'Back to sign in</button></div>' +
      '<p class="help center">Didn’t get it? Check spam, or resend once. Built-in email is rate-limited on the free tier.</p>' +
      '</section>');
  };

  C2.actions['resend-verify'] = async function () {
    var email = st.pendingEmail;
    var box = document.getElementById('verify-msg');
    if (!email) { if (box) box.innerHTML = C2.alertHtml('warn', 'Enter your email on the sign-up screen first so we know where to resend.'); return; }
    var res = await st.sb.auth.resend({ type: 'signup', email: email, options: { emailRedirectTo: C2.buildRedirect('verified') } });
    if (res.error) { if (box) box.innerHTML = C2.alertHtml('danger', C2.authErrMsg(res.error.message)); return; }
    if (box) box.innerHTML = C2.alertHtml('ok', 'Verification email sent again to ' + email + '.');
  };

  C2.actions['verify-refresh'] = async function () {
    var box = document.getElementById('verify-msg');
    var res = await st.sb.auth.getSession();
    var session = res.data && res.data.session;
    if (!session) {
      if (box) box.innerHTML = C2.alertHtml('warn', 'Still waiting for verification — click the link in your email first, then try again.');
      return;
    }
    st.session = session; st.user = session.user; st.contextUserId = null; st.pendingEmail = null;
    C2.toast('Email verified — welcome!');
    C2.go('/');
    await C2.render();
  };

  /* ----------------------------------------------------------- reset password */

  C2.views.resetPassword = function (hasSession) {
    if (!hasSession) {
      C2.setMain('<section class="center-card card">' +
        '<div class="big-icon" aria-hidden="true">' + C2.icon('key-round', 22) + '</div><h1>Reset link expired or invalid</h1>' +
        '<p class="muted">Password reset links can only be used once and expire quickly. Request a fresh link to continue.</p>' +
        '<div class="btn-row center"><button type="button" class="btn primary" data-action="auth-mode" data-mode="forgot">Send a new reset link</button>' +
        '<button type="button" class="btn" data-action="auth-mode" data-mode="signin">Back to sign in</button></div></section>');
      return;
    }
    if (st.resetDone) {
      C2.setMain('<section class="center-card card"><div class="big-icon" aria-hidden="true">' + C2.icon('circle-check', 22) + '</div><h1>Password updated</h1>' +
        '<p class="muted">You are signed in with your new password.</p>' +
        '<div class="btn-row center"><button type="button" class="btn primary" data-action="reset-done">Continue to Crevia</button></div></section>');
      return;
    }
    C2.setMain('<section class="center-card card">' +
      '<div class="big-icon" aria-hidden="true">' + C2.icon('key-round', 22) + '</div><h1>Choose a new password</h1>' +
      '<p class="muted">You followed a secure password reset link. Pick a password with at least 8 characters.</p>' +
      '<form class="form" data-form="reset-password" novalidate>' +
        '<label class="field"><span class="label">New password</span><input class="input" type="password" name="password" autocomplete="new-password" minlength="8" required placeholder="At least 8 characters"></label>' +
        '<label class="field"><span class="label">Confirm new password</span><input class="input" type="password" name="confirm" autocomplete="new-password" minlength="8" required placeholder="Repeat the password"></label>' +
        '<p class="field-error" id="reset-error" role="alert" hidden></p>' +
        '<button class="btn primary block" type="submit">Update password</button>' +
      '</form></section>');
  };

  C2.forms['reset-password'] = async function (form) {
    var password = form.elements.password.value || '';
    var confirm = form.elements.confirm.value || '';
    var err = document.getElementById('reset-error');
    function fail(m) { err.textContent = m; err.hidden = false; }
    if (password.length < 8) { fail('Password must be at least 8 characters.'); return; }
    if (password !== confirm) { fail('The two passwords do not match.'); return; }
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Updating…';
    var res = await st.sb.auth.updateUser({ password: password });
    btn.disabled = false; btn.textContent = 'Update password';
    if (res.error) { fail(C2.authErrMsg(res.error.message)); return; }
    st.resetDone = true;
    st.recovery = false;
    C2.toast('Password updated');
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

  C2.views.requestAccess = function (g) {
    var p = st.profile;
    var req = g.request || null;
    var draft = st.requestDraft || {};
    var handle = draft.handle != null ? draft.handle : ((p && p.handle) || (req && req.requested_handle) || '');
    var display = draft.display_name != null ? draft.display_name : ((p && p.display_name) || (req && req.display_name) || '');
    var reason = draft.reason != null ? draft.reason : '';
    var flashOk = clearSupportFlash();
    var err = st.requestError;

    var errBlock = '';
    if (err) {
      if (err.missing) {
        errBlock = '<div class="alert alert-danger" role="alert"><strong>Signup request service isn’t available yet.</strong><br>' +
          'Nothing was submitted. The <code>signup-ip-check</code> Edge Function has not been deployed on this project (or <code>IP_HASH_SECRET</code> is not set), so the IP-hash check cannot run. ' +
          'You can use Contact Support to ask the admin instead.</div>';
      } else {
        errBlock = C2.alertHtml('danger', err.text);
      }
    }

    var html = '<section class="status-page stack">' +
      '<div class="card status-card">' +
        '<div class="card-head"><div><p class="eyebrow">Approval-gated beta</p><h1>Request access to Crevia 2.0</h1></div>' + C2.badge('Invite-only', 'info') + '</div>' +
        '<p class="lede">Signed in as <strong>' + esc((p && p.email) || (st.user && st.user.email) || '') + '</strong>. Tell the admin who you are and what you plan to write. Approval usually takes less than a day.</p>' +
        errBlock +
        '<form class="form" data-form="request-access" novalidate>' +
          '<div class="field-row">' +
            '<label class="field grow"><span class="label">Desired handle</span>' +
              '<span class="input-prefix"><span class="prefix">@</span><input class="input" id="req-handle" name="handle" type="text" maxlength="24" required value="' + esc(handle) + '" placeholder="mint_notes" autocomplete="off" autocapitalize="none" spellcheck="false" data-input="req-handle-normalize"></span>' +
              '<span class="help">3–24 lowercase letters, numbers or underscores. Your public page will be <code>#/u/handle</code>.</span>' +
            '</label>' +
            '<label class="field grow"><span class="label">Display name / nickname</span>' +
              '<input class="input" id="req-display" name="display_name" type="text" maxlength="80" value="' + esc(display) + '" placeholder="How others will see you"></label>' +
          '</div>' +
          '<label class="field"><span class="label">Short intro or reason <span class="muted">(optional)</span></span>' +
            '<textarea class="input" name="reason" rows="3" maxlength="1000" placeholder="What kind of blog do you want to run?">' + esc(reason) + '</textarea></label>' +
          '<div class="info-box"><strong>How the IP check works (fairness &amp; privacy):</strong> to prevent abuse, the signup service hashes your IP address with a server-side secret (HMAC-SHA256) before it is saved. The raw IP is never stored. A matching hash is only a warning signal for the admin to review — <strong>it is never used alone to assume accounts belong to the same person</strong>.</div>' +
          (window.C2 && C2.country ? C2.country.disclosureHtml('request') : '') +
          '<div class="btn-row"><button class="btn primary" type="submit">Submit request</button>' +
          '<button class="btn" type="button" data-action="goto-support">Contact Support instead</button></div>' +
        '</form>' +
        '<div class="info-box soft"><strong>Beta policy:</strong> ' + esc(policyLine()) + '</div>' +
      '</div>' +
      C2.supportSectionHtml({ flashOk: flashOk }) +
    '</section>';
    C2.setMain(html);
  };

  C2.actions['req-handle-normalize'] = function (el) {
    var v = String(el.value || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (v !== el.value) el.value = v;
  };

  C2.forms['request-access'] = async function (form) {
    var handle = String(form.elements.handle.value || '').trim().toLowerCase();
    var display = String(form.elements.display_name.value || '').trim();
    var reason = String(form.elements.reason.value || '').trim();
    st.requestDraft = { handle: handle, display_name: display, reason: reason };
    if (!/^[a-z0-9_]{3,24}$/.test(handle)) {
      st.requestError = { text: 'Handles are 3–24 characters: lowercase letters, numbers, and underscores only.' };
      await C2.rerenderKeepScroll();
      return;
    }
    if (reason.length > 1000) { st.requestError = { text: 'Please keep the intro under 1000 characters.' }; await C2.rerenderKeepScroll(); return; }
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Submitting…';
    var out = await C2.callSignupIpCheck({ requested_handle: handle, display_name: display, reason: reason });
    btn.disabled = false; btn.textContent = 'Submit request';
    if (out.error) {
      st.requestError = out.missing ? { missing: true } : { text: C2.signupErrMsg(out.error, out.payload) };
      await C2.rerenderKeepScroll();
      return;
    }
    st.requestError = null;
    st.requestDraft = null;
    C2.toast('Request submitted — waiting for admin review');
    await C2.loadContext();
    C2.go('/pending');
    await C2.render();
  };

  /* ------------------------------------------------------------- pending etc. */

  C2.views.pending = function (g) {
    var req = g.request || {};
    var flashOk = clearSupportFlash();
    var html = '<section class="status-page stack">' +
      '<div class="card status-card">' +
        '<div class="status-head"><span class="status-icon" aria-hidden="true">' + C2.icon('hourglass', 22) + '</span><div><p class="eyebrow">Approval pending</p><h1>Thanks — your request is in the queue</h1></div>' + C2.statusBadge('pending') + '</div>' +
        '<p class="lede">An admin reviews every beta request by hand. You’ll get an in-app notification as soon as it is decided — you can come back here to check any time.</p>' +
        '<dl class="kv">' +
          '<div><dt>Desired handle</dt><dd>' + (req.requested_handle ? '@' + esc(req.requested_handle) : '—') + '</dd></div>' +
          '<div><dt>Display name</dt><dd>' + esc(req.display_name || (st.profile && st.profile.display_name) || '—') + '</dd></div>' +
          '<div><dt>Submitted</dt><dd>' + C2.timeHtml(req.created_at) + '</dd></div>' +
          '<div><dt>Account</dt><dd>' + esc((st.profile && st.profile.email) || '') + '</dd></div>' +
        '</dl>' +
        '<div class="info-box soft"><strong>Current beta policy:</strong> ' + esc(policyLine()) + '</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn primary" data-action="goto-support">Contact Support</button>' +
          '<button type="button" class="btn" data-action="refresh-context">Check status again</button>' +
        '</div>' +
        '<p class="help">Need to change your handle or ask a question while you wait? Use Contact Support — it works while your request is pending.</p>' +
      '</div>' +
      C2.supportSectionHtml({ flashOk: flashOk }) +
    '</section>';
    C2.setMain(html);
  };

  C2.views.rejected = function (g) {
    var req = g.request || {};
    var flashOk = clearSupportFlash();
    var html = '<section class="status-page stack">' +
      '<div class="card status-card">' +
        '<div class="status-head"><span class="status-icon" aria-hidden="true">' + C2.icon('inbox', 22) + '</span><div><p class="eyebrow">Request not approved</p><h1>Your beta request wasn’t approved</h1></div>' + C2.statusBadge('rejected') + '</div>' +
        '<p class="lede">Thanks for your interest in Crevia 2.0. The admin reviewed your request — the note below explains why, if one was left.</p>' +
        (req.admin_note ? '<blockquote class="quote"><span class="quote-label">Note from the admin</span><p class="pre-wrap">' + esc(req.admin_note) + '</p></blockquote>' : '<div class="info-box soft">No note was left with this decision.</div>') +
        '<dl class="kv">' +
          '<div><dt>Requested handle</dt><dd>' + (req.requested_handle ? '@' + esc(req.requested_handle) : '—') + '</dd></div>' +
          '<div><dt>Submitted</dt><dd>' + C2.timeHtml(req.created_at) + '</dd></div>' +
          '<div><dt>Reviewed</dt><dd>' + C2.timeHtml(req.reviewed_at) + '</dd></div>' +
        '</dl>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn primary" data-action="goto-support">Contact Support</button>' +
          '<button type="button" class="btn" data-action="go" data-path="/request">Submit a new request</button>' +
          '<button type="button" class="btn ghost" data-action="refresh-context">Check status again</button>' +
        '</div>' +
        '<p class="help">Think this was a mistake or your situation changed? Contact Support below — it works even after a rejection.</p>' +
      '</div>' +
      C2.supportSectionHtml({ flashOk: flashOk }) +
    '</section>';
    C2.setMain(html);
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
        '<div class="status-head"><span class="status-icon" aria-hidden="true">' + C2.icon('octagon-alert', 22) + '</span><div><p class="eyebrow">Account suspended</p><h1>Your account is suspended</h1></div>' + C2.statusBadge('suspended') + '</div>' +
        '<p class="lede">Your blog is hidden from public view while the suspension is in place. If you believe this is a mistake, contact support — the admin reads every reply.</p>' +
        (note ? '<blockquote class="quote"><span class="quote-label">Reason from the admin · ' + C2.timeHtml(note.created_at) + '</span><p class="pre-wrap">' + esc(note.body || note.title) + '</p></blockquote>' : '') +
        '<dl class="kv">' +
          '<div><dt>Account</dt><dd>' + esc((st.profile && st.profile.email) || '') + '</dd></div>' +
          '<div><dt>Handle</dt><dd>' + (st.profile && st.profile.handle ? '@' + esc(st.profile.handle) : '—') + '</dd></div>' +
        '</dl>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn primary" data-action="goto-support">Contact Support</button>' +
          '<button type="button" class="btn" data-action="refresh-context">Check status again</button>' +
          '<button type="button" class="btn ghost" data-action="signout">Sign out</button>' +
        '</div>' +
        '<p class="help">Contact Support works while your account is suspended.</p>' +
      '</div>' +
      C2.supportSectionHtml({ flashOk: flashOk }) +
    '</section>';
    C2.setMain(html);
  };

  C2.views.noProfile = function () {
    C2.setMain('<section class="center-card card"><div class="big-icon" aria-hidden="true">' + C2.icon('id-card', 22) + '</div><h1>No Crevia profile yet</h1>' +
      '<p class="muted">Your login worked, but no Crevia profile exists for this account yet. This usually means the signup trigger hasn’t created it — ask the admin to check <code>handle_new_user()</code>.</p>' +
      '<div class="btn-row center"><button type="button" class="btn primary" data-action="refresh-context">Check again</button>' +
      '<button type="button" class="btn" data-action="signout">Sign out</button></div></section>');
  };
})();
