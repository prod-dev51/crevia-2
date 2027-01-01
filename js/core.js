/* =============================================================================
 * Crevia 2.0 — core (config, state, helpers, routing, auth context, shell)
 * Zero-build classic script. Exposes the shared namespace `window.C2`.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = (window.C2 = window.C2 || {});
  var t = window.C2_I18N.t;

  var CFG = window.CREVIA2_CONFIG || {};
  C2.CFG = CFG;
  C2.SUPABASE_URL = String(CFG.SUPABASE_URL || '').replace(/\/+$/, '');
  C2.SUPABASE_ANON_KEY = CFG.SUPABASE_ANON_KEY || '';
  C2.VERSION = '0.1.0-phase1';
  C2.t = t;

  var KEYS = { theme: 'crevia2_theme', font: 'crevia2_font', prefs: 'crevia2_prefs' };

  C2.DEFAULT_PREFS = {
    font_size: 'default',
    language: 'en',
    // Reading / recommendation languages — separate from the Display Language
    // (language) and from the public country flag. ['all'] = every language equal.
    content_languages: ['all'],
    // Content translation target language (7 languages: ko,en,ja,zh,fr,de,es).
    // Stored per member in user_translation_prefs — separate from `language`.
    translation_lang: 'en',
    notify_comments: true,
    notify_likes: true,
    notify_followers: true,
    push_enabled: false,
    push_preview: true,
    quiet_hours_enabled: false,
    quiet_hours_start: '22:00',
    quiet_hours_end: '07:00',
    default_post_view: 'card',
    draft_autosave: true,
    video_autoplay: false
  };

  C2.state = {
    sb: null,
    session: null,
    user: null,
    profile: null,
    profilePrefsSupported: true,
    countrySupported: true,
    publicCountrySupported: true,
    officialSupported: true,
    avatarKeySupported: true,
    publicAvatarKeySupported: true,
    blogPanel: null,
    blogData: null,
    blogPolls: {},
    blogComments: {},
    feedPolls: {},
    composer: null,
    bookmarkMap: {},
    bm: null,
    gallery: null,
    memory: { items: [], loaded: false, loading: false, error: null },
    exp: null,
    onThisDaySupported: true,
    countryRequests: [],
    countryFilter: { explore: 'all', search: 'all' },
    _countryCheckedFor: null,
    _countryCheckResult: null,
    requests: [],
    guardianPublic: null,
    guardianReview: null,
    blog: null,
    isAdmin: false,
    entitlements: null,
    usage: null,
    plans: [],
    platformSettings: null,
    tickets: [],
    contextUserId: null,
    renderSeq: 0,
    renderQueued: false,
    authMode: 'signin',
    authNotice: null,
    authBusy: false,
    authError: null,
    captcha: null,
    pendingEmail: null,
    verifyNotice: null,
    recovery: false,
    oauth: { google: null, github: null },
    prefs: Object.assign({}, C2.DEFAULT_PREFS),
    prefsSync: 'local',
    adConfig: null,
    suspendedNote: null,
    wizardDraft: null,
    wizardError: null,
    wizardFile: null,
    wizardFileError: null,
    wizardAvatarPreview: null,
    requestError: null,
    requestNotice: null,
    appealError: null,
    appealSubmitting: false,
    supportFlash: null,
    settings: { sheet: null, supportPreset: null, pushMsg: null, resetMsg: null, deleteMsg: null, securityMsg: null },
    myStats: null,
    unreadCount: 0,
    drawerOpen: false,
    _drawerShown: false,
    creviBotOpen: false,
    drawerStatsTab: 'views',
    admin: { tab: 'queue', queueFilter: 'pending', memberPanel: null, flash: null },
    friends: { supported: true, loaded: false, friends: [], received: [], sent: [], blocked: [], muted: [], interests: [], profiles: {} },
    friendsTab: 'friends',
    feed: { tab: 'recommended', rows: [], error: null, sheetOpen: false, loading: false },
    booted: false
  };

  C2.actions = {};
  C2.forms = {};
  C2.views = {};

  /* ------------------------------------------------------------------ utils */

  /** Bundled Lucide-style line icon (js/icons.js). Uniform 1.75 stroke, currentColor. */
  C2.icon = function (name, size, cls) {
    return (window.C2_ICONS && window.C2_ICONS.svg) ? window.C2_ICONS.svg(name, size, cls) : '';
  };

  /** Category display name in ONE language only (UI language):
   *  KO → name_ko, EN → name_en (legacy `name` as fallback). */
  C2.catName = function (cat) {
    if (!cat) return '';
    var ko = !!(window.C2_I18N && window.C2_I18N.current === 'ko');
    if (ko) return cat.name_ko || cat.name || cat.name_en || '';
    return cat.name_en || cat.name || cat.name_ko || '';
  };

  C2.esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var esc = C2.esc;

  C2.safeUrl = function (u) {
    if (!u) return null;
    try {
      var x = new URL(String(u), location.href);
      if (x.protocol === 'https:' || x.protocol === 'http:') return x.href;
    } catch (e) { /* ignore */ }
    return null;
  };

  /* Strict absolute http(s) URL — unlike safeUrl it NEVER resolves a relative
   * string ("abc" / "h") against the current page, so half-typed image URLs
   * are rejected instead of being saved as a broken link. */
  C2.strictHttpUrl = function (v) {
    var s = String(v == null ? '' : v).trim();
    if (!/^https?:\/\/[^\s]+$/i.test(s)) return null;
    try {
      var x = new URL(s);
      if (x.protocol === 'https:' || x.protocol === 'http:') return x.href;
    } catch (e) { /* ignore */ }
    return null;
  };

  /* Avatar image upload rules — shared by the blog-creation wizard and
   * Edit Home: PNG / JPG / JPEG / WebP / GIF, 5 MiB (5,242,880 bytes) max. */
  C2.AVATAR_MAX_BYTES = 5242880;
  C2.AVATAR_MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  C2.avatarFileMax = function () {
    var q = (C2.state && C2.state.entitlements && C2.state.entitlements.per_account_quota_bytes) || 52428800;
    return Math.min(q, C2.AVATAR_MAX_BYTES);
  };
  /* Normalise a picked File to a canonical MIME + extension. Android galleries
   * sometimes report an empty type or the non-standard image/jpg, so the file
   * extension is used as the fallback. Returns null when neither matches. */
  C2.imageFileKind = function (file) {
    var byExt = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
    var t = String((file && file.type) || '').toLowerCase().trim();
    if (t === 'image/jpg' || t === 'image/pjpeg') t = 'image/jpeg';
    if (C2.AVATAR_MIME.indexOf(t) >= 0) return { mime: t, ext: t === 'image/jpeg' ? 'jpg' : t.split('/')[1] };
    var ext = String((file && file.name) || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (byExt[ext]) return { mime: byExt[ext], ext: ext === 'jpeg' ? 'jpg' : ext };
    return null;
  };
  /* Read a picked image into a data URL for an instant local preview. */
  C2.readImagePreview = function (file) {
    return new Promise(function (resolve, reject) {
      try {
        var reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result || '')); };
        reader.onerror = function () { reject(new Error('read_failed')); };
        reader.onabort = function () { reject(new Error('read_aborted')); };
        reader.readAsDataURL(file);
      } catch (e) { reject(e); }
    });
  };

  C2.fmtDate = function (iso, withTime) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    try {
      var f = new Intl.DateTimeFormat('en-US', withTime === false
        ? { month: 'short', day: 'numeric', year: 'numeric' }
        : { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
      return f.format(d);
    } catch (e) { return d.toISOString(); }
  };
  C2.timeHtml = function (iso, withTime) {
    if (!iso) return '<span class="muted">—</span>';
    return '<time datetime="' + esc(iso) + '">' + esc(C2.fmtDate(iso, withTime)) + '</time>';
  };

  C2.fmtBytes = function (n) {
    n = Number(n || 0);
    if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
    if (n >= 1048576) {
      var mb = n / 1048576;
      return (Math.abs(mb - Math.round(mb)) < 0.05 ? Math.round(mb) : mb.toFixed(1)) + ' MB';
    }
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  };
  C2.fmtMb = function (n) {
    var mb = Number(n || 0) / 1048576;
    if (mb >= 100) return Math.round(mb) + ' MB';
    return (Math.abs(mb - Math.round(mb)) < 0.05 ? Math.round(mb) : mb.toFixed(1)) + ' MB';
  };

  C2.badge = function (text, kind) {
    return '<span class="badge badge-' + (kind || 'neutral') + '">' + esc(text) + '</span>';
  };

  /* Official account badge — a small rounded mint square reading "Official"
   * (same label in EN and KO). Shared by every place an official / verified
   * account is shown (official blog header, CreviBot sheet, drawer, etc.). */
  C2.officialBadge = function (extraClass) {
    var title = t('official.badge.title', 'Official account');
    return '<span class="official-badge' + (extraClass ? ' ' + esc(extraClass) : '') + '" data-official-badge="1" title="' + esc(title) + '" aria-label="' + esc(title) + '">' + esc(t('official.badge', 'Official')) + '</span>';
  };

  C2.statusBadge = function (status) {
    var map = {
      pending: ['Pending review', 'warn'], held: ['On hold', 'warn'], approved: ['Approved', 'ok'], rejected: ['Rejected', 'danger'], withdrawn: ['Withdrawn', 'neutral'],
      active: ['Active', 'ok'], suspended: ['Suspended', 'danger'], banned: ['Banned', 'danger'], deleted: ['Deleted', 'neutral'],
      open: ['Open', 'warn'], in_progress: ['In progress', 'info'], resolved: ['Resolved', 'ok'], closed: ['Closed', 'neutral'],
      draft: ['Draft', 'neutral'], published: ['Published', 'ok'], archived: ['Archived', 'neutral'], hidden: ['Hidden', 'neutral'],
      admin: ['Admin', 'info'], user: ['Member', 'neutral']
    };
    var m = map[status] || [String(status || 'unknown'), 'neutral'];
    return C2.badge(C2.t('status.' + status, m[0]), m[1]);
  };

  C2.initials = function (name) {
    var parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
    return parts.map(function (s) { return s.charAt(0) || ''; }).join('').toUpperCase() || '?';
  };

  C2.avatarHtml = function (profile, sizeClass, alt) {
    // Every member avatar resolves through C2.avatars (custom upload first, else
    // the member's default honeybee SVG — 0 bytes of storage quota).
    if (C2.avatars && C2.avatars.avatarHtml) return C2.avatars.avatarHtml(profile, sizeClass, alt);
    var url = profile && profile.avatar_url ? C2.safeUrl(profile.avatar_url) : null;
    var name = (profile && (profile.display_name || profile.handle)) || '?';
    if (url) {
      return '<span class="avatar ' + (sizeClass || '') + '"><img src="' + esc(url) + '" alt="' + esc(alt || '') + '" loading="lazy"></span>';
    }
    return '<span class="avatar avatar-initials ' + (sizeClass || '') + '" aria-hidden="true">' + esc(C2.initials(name)) + '</span>';
  };

  C2.alertHtml = function (kind, text) {
    if (!text) return '';
    return '<div class="alert alert-' + kind + '" role="' + (kind === 'danger' ? 'alert' : 'status') + '">' + esc(text) + '</div>';
  };

  C2.fieldError = function (text) {
    return text ? '<p class="field-error" role="alert">' + esc(text) + '</p>' : '';
  };

  /* ------------------------------------------------------------ theme / font */

  C2.applyTheme = function (theme) {
    var th = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = th;
    try { localStorage.setItem(KEYS.theme, th); } catch (e) { /* ignore */ }
    C2.updateThemeButton();
  };
  C2.currentTheme = function () { return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'; };

  C2.applyFont = function (size) {
    var s = ['small', 'default', 'large'].indexOf(size) >= 0 ? size : 'default';
    document.documentElement.dataset.font = s;
    try { localStorage.setItem(KEYS.font, s); } catch (e) { /* ignore */ }
  };

  C2.updateThemeButton = function () {
    var btn = document.getElementById('theme-toggle');
    if (!btn) return;
    var dark = C2.currentTheme() === 'dark';
    btn.setAttribute('aria-label', dark ? t('theme.toLight', 'Switch to light mode') : t('theme.toDark', 'Switch to dark mode'));
    btn.setAttribute('title', dark ? t('theme.toLight', 'Switch to light mode') : t('theme.toDark', 'Switch to dark mode'));
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    btn.innerHTML = C2.icon(dark ? 'sun' : 'moon', 18);
  };

  /* ------------------------------------------------------------------ prefs */

  C2.readLocalPrefs = function () {
    try { return JSON.parse(localStorage.getItem(KEYS.prefs) || '{}') || {}; } catch (e) { return {}; }
  };

  C2.mergePrefs = function (serverPrefs) {
    var local = C2.readLocalPrefs();
    var theme = null; var font = null;
    try { theme = localStorage.getItem(KEYS.theme); font = localStorage.getItem(KEYS.font); } catch (e) { /* ignore */ }
    var merged = Object.assign({}, C2.DEFAULT_PREFS, serverPrefs && typeof serverPrefs === 'object' ? serverPrefs : {}, local);
    if (theme === 'dark' || theme === 'light') merged.theme = theme;
    if (font) merged.font_size = font;
    if (['small', 'default', 'large'].indexOf(merged.font_size) < 0) merged.font_size = 'default';
    if (merged.language !== 'ko') merged.language = 'en';
    merged.content_languages = (C2.contentLanguages && C2.contentLanguages.normalize)
      ? C2.contentLanguages.normalize(merged.content_languages)
      : (Array.isArray(merged.content_languages) && merged.content_languages.length ? merged.content_languages : ['all']);
    C2.state.prefs = merged;
    C2.applyTheme(merged.theme || C2.currentTheme());
    C2.applyFont(merged.font_size);
    if (window.C2_I18N && window.C2_I18N.setLanguage) window.C2_I18N.setLanguage(merged.language);
  };

  C2.writeLocalPrefs = function () {
    try { localStorage.setItem(KEYS.prefs, JSON.stringify(C2.state.prefs)); } catch (e) { /* ignore */ }
  };

  var prefsTimer = null;
  C2.syncPrefsToServer = function () {
    clearTimeout(prefsTimer);
    prefsTimer = setTimeout(async function () {
      var st = C2.state;
      if (!st.session || !st.profile || !st.sb) return;
      if (!st.profilePrefsSupported) { st.prefsSync = 'local'; C2.updatePrefsSyncNote(); return; }
      try {
        var res = await st.sb.from('profiles').update({ user_preferences: st.prefs }).eq('id', st.user.id);
        if (res.error) { st.prefsSync = 'local'; } else { st.prefsSync = 'server'; }
      } catch (e) { st.prefsSync = 'local'; }
      C2.updatePrefsSyncNote();
    }, 200);
  };

  C2.updatePrefsSyncNote = function () {
    var el = document.getElementById('prefs-sync-note');
    if (!el) return;
    el.textContent = C2.state.prefsSync === 'server' ? t('settings.sync.server') : t('settings.sync.local');
    el.dataset.sync = C2.state.prefsSync;
  };

  C2.setPref = function (key, value) {
    C2.state.prefs[key] = value;
    if (key === 'theme') C2.applyTheme(value);
    if (key === 'font_size') C2.applyFont(value);
    if (key === 'language' && window.C2_I18N && window.C2_I18N.setLanguage) window.C2_I18N.setLanguage(value);
    C2.writeLocalPrefs();
    if (C2.state.session) C2.syncPrefsToServer();
  };

  /* ------------------------------------------------------------------ toast */

  C2.toast = function (msg, kind) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.dataset.kind = kind || 'ok';
    el.hidden = false;
    clearTimeout(C2._toastTimer);
    C2._toastTimer = setTimeout(function () { el.hidden = true; }, 4200);
  };

  /* ------------------------------------------------------------- error maps */

  C2.authErrMsg = function (msg) {
    var m = String(msg || '').toLowerCase();
    if (m.indexOf('invalid login credentials') >= 0) return t('auth.error.invalidCredentials', 'Email or password is incorrect.');
    if (m.indexOf('email not confirmed') >= 0) return t('auth.error.emailNotConfirmed', 'Please verify your email first — check your inbox for the verification link.');
    if (m.indexOf('already registered') >= 0 || m.indexOf('user_already_exists') >= 0) return t('auth.error.alreadyRegistered', 'That email is already registered. Try signing in instead.');
    if (m.indexOf('password should be at least') >= 0 || m.indexOf('weak_password') >= 0) return t('auth.error.weakPassword', 'Password must be at least 8 characters.');
    if (m.indexOf('rate limit') >= 0 || m.indexOf('too many') >= 0) return t('auth.error.rateLimited', 'Too many attempts — please wait a minute and try again.');
    if (m.indexOf('invalid email') >= 0 || m.indexOf('unable to validate email') >= 0) return t('auth.error.invalidEmail', 'Please enter a valid email address.');
    if (m.indexOf('provider is not enabled') >= 0 || m.indexOf('unsupported provider') >= 0) return t('auth.error.providerNotEnabled', 'This sign-in provider is not enabled on the project yet.');
    if (m.indexOf('auth session missing') >= 0) return t('auth.error.sessionExpired', 'Your session has expired. Please sign in again.');
    return msg || t('auth.error.generic', 'Something went wrong. Please try again.');
  };

  C2.rpcErrMsg = function (msg) {
    var m = String(msg || '');
    var l = m.toLowerCase();
    if (l.indexOf('admin_only') >= 0) return t('err.adminOnly', 'Only an admin can do that.');
    if (l.indexOf('ip_account_limit_exceeded_requires_exception') >= 0) return t('err.ipLimit', 'This request is over the per-person account limit. Tick the shared/family network exception to approve it.');
    if (l.indexOf('beta_member_cap_reached') >= 0) return t('err.betaCap', 'The beta member cap is full. Raise “Max beta members” first.');
    if (l.indexOf('signup_request_not_pending') >= 0) return t('err.signupNotPending', 'This request was already reviewed. Refresh the queue.');
    if (l.indexOf('signup_request_not_found') >= 0) return t('err.signupNotFound', 'Signup request not found.');
    if (l.indexOf('cannot_suspend_self') >= 0) return t('err.cannotSuspendSelf', 'You cannot suspend your own admin account.');
    if (l.indexOf('cannot_suspend_admin') >= 0) return t('err.cannotSuspendAdmin', 'Admin accounts cannot be suspended here.');
    if (l.indexOf('already_suspended') >= 0) return t('err.alreadySuspended', 'That member is already suspended.');
    if (l.indexOf('not_suspended') >= 0) return t('err.notSuspended', 'That member is not suspended.');
    if (l.indexOf('profile_not_found') >= 0) return t('err.profileNotFound', 'Member profile not found.');
    if (l.indexOf('support_rate_limited') >= 0) return t('err.supportRateLimited', 'You have sent many tickets recently — please wait a bit before sending another.');
    if (l.indexOf('invalid_subject') >= 0) return t('err.invalidSubject', 'Please enter a subject (1–200 characters).');
    if (l.indexOf('invalid_message') >= 0) return t('err.invalidMessage', 'Please enter a message (1–5000 characters).');
    if (l.indexOf('not_authenticated') >= 0) return t('err.notAuthenticated', 'Your session expired. Please sign in again.');
    if (l.indexOf('row-level security') >= 0 || l.indexOf('permission denied') >= 0) return t('err.rls', 'You don’t have permission to do that.');
    if (l.indexOf('appeal_already_pending') >= 0) return t('err.appealPending', 'This request already has an appeal under review.');
    if (l.indexOf('appeal_message_length') >= 0) return t('err.appealLength', 'Please write the appeal between 10 and 2000 characters.');
    if (l.indexOf('appeal_not_allowed') >= 0) return t('err.appealNotAllowed', 'Appeals are available only for held or rejected requests.');
    if (l.indexOf('not_request_owner') >= 0) return t('err.notRequestOwner', 'You can only appeal your own request.');
    if (l.indexOf('appeal_not_found') >= 0) return t('err.appealNotFound', 'Appeal not found.');
    if (l.indexOf('appeal_not_pending') >= 0) return t('err.appealNotPending', 'This appeal was already resolved.');
    if (l.indexOf('invalid_appeal_status') >= 0) return t('err.invalidAppealStatus', 'Invalid appeal status.');
    if (l.indexOf('invalid_decision') >= 0) return t('err.invalidDecision', 'Invalid review decision.');
    if (l.indexOf('invalid_patch') >= 0) return t('err.invalidPatch', 'Invalid policy update.');
    if (l.indexOf('policy_field_not_allowed') >= 0) return t('err.policyField', 'That policy field cannot be changed.');
    if (l.indexOf('policy_guardrail_immutable') >= 0) return t('err.policyGuardrail', 'Hard policy guardrail: IP/VPN/country can only hold, never reject — this setting is locked.');
    if (l.indexOf('invalid_policy_value') >= 0) return t('err.invalidPolicyValue', 'Invalid policy value.');
    if (l.indexOf('policy_version_cannot_decrease') >= 0) return t('err.policyVersion', 'Policy version cannot decrease.');
    if (l.indexOf('already_approved_use_member_controls') >= 0) return t('err.alreadyApproved', 'This request is already approved. Use Members to suspend or manage the account.');
    if (l.indexOf('admin_or_service_role_only') >= 0) return t('err.adminOrService', 'Only the server or an admin can run the review.');
    if (l.indexOf('guardian_review_append_only') >= 0) return t('err.reviewAppendOnly', 'The review log is append-only and cannot be edited.');
    if (l.indexOf('appeal_response_too_long') >= 0) return t('err.appealResponseTooLong', 'The admin response must be 2000 characters or fewer.');
    var dk = ['dm_blocked','dm_cannot_message_self','dm_empty_message','dm_message_too_long','dm_recipient_unavailable','dm_thread_not_found','dm_rate_limited'];
    for (var d = 0; d < dk.length; d++) {
      if (l.indexOf(dk[d]) >= 0) {
        return (window.C2_I18N && window.C2_I18N.t) ? window.C2_I18N.t('dm.error.' + dk[d], m) : m;
      }
    }
    var ck = ['invalid_country_code','invalid_reason','country_request_already_pending','country_request_rate_limited','country_request_not_found','country_request_not_pending','invalid_decision','invalid_country_status','country_code_required','service_role_only','admin_only'];
    for (var i = 0; i < ck.length; i++) {
      if (l.indexOf(ck[i]) >= 0) {
        return (window.C2_I18N && window.C2_I18N.t) ? window.C2_I18N.t('country.error.' + ck[i], m) : m;
      }
    }
    var fk = ['not_active_member','cannot_friend_self','invalid_message','friend_request_blocked','already_friends','friend_request_already_pending','friend_request_cooldown','friend_request_pending_limit','friend_request_rate_limited','friend_request_not_found','not_request_recipient','not_request_sender','friend_request_not_pending','not_friends','cannot_block_self','cannot_mute_self','invalid_interest_kind','invalid_interest_value','too_many_interests','post_not_found','invalid_feed_tab'];
    for (var j = 0; j < fk.length; j++) {
      if (l.indexOf(fk[j]) >= 0) {
        return (window.C2_I18N && window.C2_I18N.t) ? window.C2_I18N.t('friend.error.' + fk[j], m) : m;
      }
    }
    var bk = ['blog_not_found','invalid_category_name','category_name_duplicate','category_limit_reached','invalid_visibility','invalid_rec_topic','category_not_found','cannot_delete_default_category','invalid_category_order','invalid_blog_name','invalid_intro','invalid_bio','invalid_avatar_key','invalid_cover_url','invalid_theme_bg','invalid_theme_accent','invalid_view_mode'];
    for (var k = 0; k < bk.length; k++) {
      if (l.indexOf(bk[k]) >= 0) {
        return (window.C2_I18N && window.C2_I18N.t) ? window.C2_I18N.t('blog.error.' + bk[k], m) : m;
      }
    }
    return m || t('err.generic', 'Something went wrong.');
  };

  // Friendly member-facing text for every signup/approval error code (EN / KO via i18n).
  // Raw developer codes are never shown in the UI (only kept as a data-error-code attribute).
  C2.signupErrMsg = function (code, payload) {
    var c = String(code || '');
    var mins = payload && payload.retry_after_seconds ? Math.max(1, Math.ceil(payload.retry_after_seconds / 60)) : null;
    switch (c) {
      case 'handle_taken': return t('signup.error.handle_taken', 'That handle is already taken — please try another one.');
      case 'handle_reserved': return t('signup.error.handle_reserved', 'That handle is reserved by Crevia. Please pick another one.');
      case 'invalid_handle': return t('signup.error.invalid_handle', 'Handles are 3–24 characters using lowercase letters, numbers and underscores only.');
      case 'signup_closed': return t('signup.error.signup_closed', 'Beta signups are paused right now. Please use Contact Support to ask the admin.');
      case 'signup_request_already_pending': return t('signup.error.signup_request_already_pending', 'You already have a request waiting for review.');
      case 'already_has_blog': return t('signup.error.already_has_blog', 'This account already has a blog.');
      case 'account_suspended': return t('signup.error.account_suspended', 'This account can’t send requests right now.');
      case 'rate_limited':
        return mins
          ? t('signup.error.rate_limitedMins', 'Too many requests from this network — please try again in about {mins} min.', { mins: mins })
          : t('signup.error.rate_limited', 'Too many requests from this network. Please try again a little later.');
      case 'rate_limit_unavailable': return t('signup.error.rate_limit_unavailable', 'The signup check service is briefly unavailable. Your account is safe — please try sending the approval request again in a moment.');
      case 'server_not_configured': return t('signup.error.server_not_configured', 'The signup service is not fully set up yet. Please contact the admin.');
      case 'ip_unavailable': return t('signup.error.ip_unavailable', 'We couldn’t read your connection address for the abuse check. Please try again.');
      case 'edge_unreachable':
      case 'network_error': return t('signup.error.network', 'Couldn’t reach the signup service. Check your connection and try again.');
      case 'not_authenticated': return t('signup.error.not_authenticated', 'Your sign-in has expired. Please sign in again.');
      case 'profile_not_found': return t('signup.error.profile_not_found', 'We couldn’t load your account. Please refresh and try again.');
      case 'save_unconfirmed': return t('signup.error.save_unconfirmed', 'We couldn’t confirm that your request was saved. Please check again in a moment — your entries are kept.');
      case 'server_error':
      case 'server': return t('signup.error.server', 'The signup service had a temporary problem. Please try again in a moment.');
      default: return t('signup.error.generic', 'We couldn’t send your approval request. Please try again in a moment.');
    }
  };

  /* ----------------------------------------------------------- app URL / nav */

  C2.appBase = function () {
    if (CFG.APP_BASE_URL) return String(CFG.APP_BASE_URL).replace(/\/?$/, '/');
    var p = location.pathname.replace(/index\.html$/, '');
    if (p.charAt(p.length - 1) !== '/') p = p.replace(/[^/]*$/, '');
    return location.origin + p;
  };
  C2.buildRedirect = function (next) {
    return C2.appBase() + '?next=' + encodeURIComponent(next);
  };

  C2.parseRoute = function () {
    var h = location.hash || '#/';
    if (h.charAt(0) === '#') h = h.slice(1);
    if (h.charAt(0) !== '/') h = '/' + h;
    var qi = h.indexOf('?');
    var pathPart = qi >= 0 ? h.slice(0, qi) : h;
    var queryPart = qi >= 0 ? h.slice(qi + 1) : '';
    var parts = pathPart.split('/').filter(Boolean).map(function (p) { try { return decodeURIComponent(p); } catch (e) { return p; } });
    var query = {};
    if (queryPart) new URLSearchParams(queryPart).forEach(function (v, k) { query[k] = v; });
    return { parts: parts, query: query, path: '/' + parts.join('/') };
  };

  C2.go = function (path) {
    if (path.charAt(0) !== '/') path = '/' + path;
    if (location.hash === '#' + path) { C2.requestRender(); return; }
    location.hash = path;
  };

  C2.redirectTo = function (path) {
    if (path.charAt(0) !== '/') path = '/' + path;
    if (location.hash === '#' + path) { C2.requestRender(); } else { location.hash = path; }
  };

  C2.setMain = function (html) {
    document.getElementById('app').innerHTML = html;
    C2.updatePrefsSyncNote();
  };

  C2.rerenderKeepScroll = async function () {
    var y = window.scrollY || 0;
    await C2.render();
    window.scrollTo(0, y);
  };

  /* ---------------------------------------------------- Supabase + auth boot */

  C2.fetchOAuthProviders = async function () {
    try {
      var res = await fetch(C2.SUPABASE_URL + '/auth/v1/settings', {
        headers: { apikey: C2.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + C2.SUPABASE_ANON_KEY }
      });
      if (!res.ok) return { google: null, github: null };
      var j = await res.json();
      var ext = (j && j.external) || {};
      return { google: ext.google === true, github: ext.github === true };
    } catch (e) { return { google: null, github: null }; }
  };

  /* ------------------------------------------- Crevia Guardian signup review (024) */
  C2.guardianPublicInfo = function () {
    var st = C2.state;
    var gi = (st.guardianReview && st.guardianReview.public_info) || st.guardianPublic || null;
    return gi && gi.available !== false ? gi : null;
  };
  /** 'rule_based' | 'mock_ai_advisory' | 'paused' | 'unavailable' */
  C2.guardianMode = function () {
    var gi = C2.guardianPublicInfo();
    if (!gi) return 'unavailable';
    if (!gi.auto_review_enabled) return 'paused';
    return gi.review_mode === 'mock_ai_advisory' ? 'mock_ai_advisory' : 'rule_based';
  };
  /** Review method badge (rule-based auto review / reference preview / admin override). */
  C2.guardianEngineBadge = function (engine, applied) {
    var label, cls;
    if (engine === 'admin_override') { label = C2.t('guardian.engine.admin_override'); cls = 'badge-info'; }
    else if (engine === 'mock_ai') { label = C2.t('guardian.engine.mock_ai'); cls = 'badge-warn'; }
    else { label = C2.t('guardian.engine.rule_based'); cls = 'badge-ok'; }
    return '<span class="badge ' + cls + ' engine-badge" data-engine="' + esc(engine || 'rule_based') + '">' + esc(label) + '</span>';
  };
  C2.refreshGuardianPublic = async function () {
    var st = C2.state;
    if (!st.sb) return null;
    try {
      var r = await st.sb.rpc('get_guardian_review_public_info');
      if (!r.error && r.data && r.data.available !== false) {
        st.guardianPublic = r.data;
        return r.data;
      }
    } catch (e) { /* mode info stays unavailable — honest fallback text is shown */ }
    return null;
  };
  C2.refreshMyGuardianReview = async function () {
    var st = C2.state;
    if (!st.sb || !st.session) return null;
    try {
      var r = await st.sb.rpc('get_my_guardian_review', { p_request_id: null });
      if (!r.error && r.data && r.data.ok) {
        st.guardianReview = r.data;
        if (r.data.public_info) st.guardianPublic = r.data.public_info;
        return r.data;
      }
    } catch (e) { /* keep previous */ }
    return null;
  };

  C2.resetContext = function () {
    var st = C2.state;
    st.session = null; st.user = null; st.profile = null; st.requests = []; st.guardianReview = null; st.blog = null;
    st.isAdmin = false; st.entitlements = null; st.usage = null; st.tickets = [];
    st.adConfig = null;
    st.contextUserId = null; st.suspendedNote = null; st.wizardDraft = null; st.wizardError = null;
    st.wizardFile = null; st.wizardFileError = null; st.wizardAvatarPreview = null;
    st.requestError = null; st.requestNotice = null; st.requestDraft = null; st.requestSubmitting = false;
    st.appealError = null; st.appealSubmitting = false;
    st.signupCheckedAt = 0;
    try { sessionStorage.removeItem('crevia2_req_draft'); } catch (e) { /* ignore */ }
    st.admin.memberPanel = null; st.admin.flash = null;
    st.settings.sheet = null;
    st.blogPanel = null; st.blogData = null;
    st.blogPolls = {}; st.blogComments = {}; st.feedPolls = {};
    st.composer = null;
    st.bookmarkMap = {}; st.bm = null; st.gallery = null;
    st.memory = { items: [], loaded: false, loading: false, error: null };
    st.exp = null;
    if (C2.composer && C2.composer.reset) C2.composer.reset();
    st.myStats = null; st.unreadCount = 0; st.dmUnread = 0;
    if (C2.messages && C2.messages.reset) C2.messages.reset();
    st.authError = null; st.captcha = null;
    st._countryCheckedFor = null; st._countryCheckResult = null;
    st.drawerOpen = false; st._drawerShown = false;
    st.creviBotOpen = false;
    if (C2.crevibotReset) C2.crevibotReset();
    if (C2.friends && C2.friends.reset) C2.friends.reset();
    if (C2.feed && C2.feed.reset) C2.feed.reset();
    st.friendsTab = 'friends';
    if (C2.clearDrawer) C2.clearDrawer();
    if (C2.renderCreviBot) C2.renderCreviBot();
  };

  C2.loadProfile = async function (uid) {
    var st = C2.state;
    var cols = 'id,email,handle,display_name,avatar_url,bio,role,status,plan_code,created_at';
    // Graceful capability fallback: if the 001 (user_preferences) or 003 (country_*)
    // or 005 (default_avatar_key) patches are not applied yet, keep loading with
    // the columns that exist.
    for (var attempt = 0; attempt < 5; attempt++) {
      var extra = '';
      if (st.profilePrefsSupported) extra += ',user_preferences';
      if (st.countrySupported) extra += ',country_code,country_status,country_updated_at';
      if (st.avatarKeySupported) extra += ',default_avatar_key';
      if (st.officialSupported) extra += ',official_role,is_verified,verified_kind,account_type';
      if (st.onThisDaySupported) extra += ',on_this_day_enabled';
      var r = await st.sb.from('profiles').select(cols + extra).eq('id', uid).maybeSingle();
      if (!r.error) return r;
      var msg = String(r.error.message || '');
      var missing = r.error.code === '42703' || /does not exist/i.test(msg);
      if (missing && st.profilePrefsSupported && msg.indexOf('user_preferences') >= 0) { st.profilePrefsSupported = false; continue; }
      if (missing && st.countrySupported && /country_/.test(msg)) { st.countrySupported = false; continue; }
      if (missing && st.avatarKeySupported && msg.indexOf('default_avatar_key') >= 0) { st.avatarKeySupported = false; continue; }
      if (missing && st.officialSupported && /official_role|is_verified|verified_kind|account_type/.test(msg)) { st.officialSupported = false; continue; }
      if (missing && st.onThisDaySupported && msg.indexOf('on_this_day_enabled') >= 0) { st.onThisDaySupported = false; continue; }
      return r;
    }
    return st.sb.from('profiles').select(cols).eq('id', uid).maybeSingle();
  };

  C2.loadContext = async function () {
    var st = C2.state;
    if (!st.session) return;
    var uid = st.session.user.id;
    var sb = st.sb;
    var profRes = await C2.loadProfile(uid);
    if (profRes.error) throw profRes.error;
    var rest = await Promise.all([
      sb.from('signup_requests').select('id,user_id,requested_handle,display_name,reason,status,admin_note,reviewed_at,created_at,ip_duplicate_flag,ip_over_account_limit').eq('user_id', uid).order('created_at', { ascending: false }).limit(5),
      (async function () {
        var bq = await sb.from('blogs').select('id,owner_id,name,slug,tagline,description,cover_url,theme_key,theme_bg,theme_accent,default_view_mode,is_public,is_suspended,created_at').eq('owner_id', uid).maybeSingle();
        if (bq.error && (bq.error.code === '42703' || /theme_bg|theme_accent|default_view_mode/.test(String(bq.error.message || '')))) {
          bq = await sb.from('blogs').select('id,owner_id,name,slug,tagline,description,cover_url,theme_key,is_public,is_suspended,created_at').eq('owner_id', uid).maybeSingle();
        }
        return bq;
      })(),
      sb.rpc('is_admin'),
      sb.from('effective_user_entitlements').select('*').eq('user_id', uid).maybeSingle(),
      sb.from('media_usage_summary').select('used_bytes,quota_bytes,remaining_bytes,used_ratio,over_quota,near_quota,uploads_locked,global_used_bytes,global_limit_bytes,global_used_ratio,global_blocked').eq('user_id', uid).maybeSingle(),
      sb.from('support_tickets').select('id,subject,category,message,status,admin_reply,replied_at,created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(20),
      sb.from('plans').select('code,display_name,per_account_quota_bytes,max_video_bytes,max_images_per_post,ads_enabled,is_active').order('sort_order', { ascending: true }),
      sb.from('platform_settings').select('max_beta_members,per_account_quota_bytes,max_accounts_per_person,storage_warn_ratio,storage_block_ratio,uploads_locked,global_free_storage_bytes,billing_enabled,signup_open').eq('id', 1).maybeSingle(),
      sb.from('public_ad_settings').select('*').maybeSingle(),
      sb.rpc('get_my_blog_stats', { p_days: 7 }),
      sb.from('notifications').select('id').eq('recipient_id', uid).eq('is_read', false).limit(50),
      st.countrySupported
        ? sb.from('country_change_requests').select('id,current_country_code,requested_country_code,reason,status,admin_note,reviewed_at,created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(20)
        : Promise.resolve({ data: [], error: null }),
      sb.rpc('get_my_guardian_review', { p_request_id: null })
    ]);
    st.profile = profRes.data || null;
    st.requests = rest[0].data || [];
    st.blog = rest[1].data || null;
    st.isAdmin = rest[2].data === true;
    st.entitlements = rest[3].data || null;
    st.usage = rest[4].data || null;
    st.tickets = rest[5].data || [];
    st.plans = rest[6].data || [];
    st.platformSettings = rest[7].data || null;
    st.adConfig = rest[8].data || null;
    st.myStats = (!rest[9].error && rest[9].data) ? rest[9].data : null;
    st.unreadCount = (rest[10].data || []).length;
    st.countryRequests = (!rest[11].error && rest[11].data) ? rest[11].data : [];
    st.guardianReview = (!rest[12].error && rest[12].data && rest[12].data.ok) ? rest[12].data : null;
    if (st.guardianReview && st.guardianReview.public_info) st.guardianPublic = st.guardianReview.public_info;
    st.contextUserId = uid;
    if (st.profile) {
      C2.mergePrefs(st.profile.user_preferences);
      if (C2.translate && C2.translate.loadMyPrefs) { try { await C2.translate.loadMyPrefs(); } catch (e) { /* ignore */ } }
      st.prefsSync = st.profilePrefsSupported ? 'server' : 'local';
      // Zero-cost connection-country check (server-side Edge Function, silent on
      // failure). Runs in the background so the first render is never blocked;
      // when the detected country changes, st.profile is updated and the screen
      // re-renders with the flag (globe → flag on first detection).
      if (C2.country && C2.country.check) {
        try {
          var ccPromise = C2.country.check();
          if (ccPromise && ccPromise.then) {
            ccPromise.then(function (d) {
              if (d && (d.changed === true || d._uiChanged === true)) { try { C2.requestRender(); } catch (e2) { /* ignore */ } }
            }).catch(function () { /* never break load */ });
          }
        } catch (e) { /* never break load */ }
      }
    }
    // Mutual friends + content interests summary (badges in nav/drawer). Never breaks load.
    if (C2.friends && C2.friends.load) { try { await C2.friends.load(); } catch (e) { /* ignore */ } }
    // Unread message counter for the home shortcut / drawer badge. Never breaks load.
    if (C2.messages && C2.messages.refreshUnread) { try { await C2.messages.refreshUnread(); } catch (e) { /* ignore */ } }
  };

  C2.gate = function () {
    var st = C2.state;
    var p = st.profile;
    var req = st.requests[0] || null;
    if (!p) return { kind: 'no-profile', request: null };
    if (p.status === 'suspended' || p.status === 'banned' || p.status === 'deleted') return { kind: 'suspended', request: req };
    if (p.status === 'active') {
      if (st.blog) return { kind: 'active', request: req };
      return { kind: st.isAdmin ? 'admin-noblog' : 'active-noblog', request: req };
    }
    if (req && req.status === 'pending') return { kind: 'pending', request: req };
    if (req && req.status === 'held') return { kind: 'held', request: req };
    if (req && req.status === 'rejected') return { kind: 'rejected', request: req };
    if (req && req.status === 'approved') return { kind: 'active-noblog', request: req };
    return { kind: 'request', request: req };
  };

  var PUBLIC_TABS = ['/home', '/explore', '/write', '/friends', '/alerts', '/search', '/bookmarks', '/photos', '/more'];
  var LEGACY_ROUTES = { 'following': '/friends' };
  var GATE_ALLOWED = {
    'suspended': ['/suspended', '/settings'].concat(PUBLIC_TABS),
    'pending': ['/pending', '/settings'].concat(PUBLIC_TABS),
    'held': ['/held', '/settings'].concat(PUBLIC_TABS),
    'rejected': ['/rejected', '/request', '/settings'].concat(PUBLIC_TABS),
    'request': ['/request', '/settings'].concat(PUBLIC_TABS),
    'active-noblog': ['/create-blog', '/settings'].concat(PUBLIC_TABS),
    'admin-noblog': ['/create-blog', '/settings'].concat(PUBLIC_TABS),
    'active': ['/settings'].concat(PUBLIC_TABS),
    'no-profile': ['/settings'].concat(PUBLIC_TABS)
  };
  var GATE_DEFAULT = {
    'suspended': '/suspended', 'pending': '/pending', 'held': '/held', 'rejected': '/rejected', 'request': '/request',
    'active-noblog': '/create-blog', 'admin-noblog': '/home', 'active': '/home', 'no-profile': '/settings'
  };

  /* ------------------------------------------------------------------ render */

  C2.requestRender = function () {
    var st = C2.state;
    if (st.renderQueued) return;
    st.renderQueued = true;
    setTimeout(function () { st.renderQueued = false; C2.render(); }, 0);
  };

  C2.render = async function () {
    var st = C2.state;
    var seq = ++st.renderSeq;
    var route = C2.parseRoute();
    // Blog management panels (Edit home / Categories / Share) live on the More hub
    // (#/more) and blog routes — clear them when navigating elsewhere.
    if (['u', 'c', 'more'].indexOf(route.parts[0]) < 0 && st.blogPanel) st.blogPanel = null;
    if (route.parts[0] !== 'u') { st.blogPolls = {}; st.blogComments = {}; }
    if (route.parts[0] !== 'home') { st.feedPolls = {}; }
    // Legacy one-way "Following" route → mutual Friends
    if (LEGACY_ROUTES[route.parts[0]]) { C2.redirectTo(LEGACY_ROUTES[route.parts[0]]); return; }
    C2.renderTopbar();

    if (!st.sb) {
      C2.setMain(C2.view_loadError(t('app.notConfigured', 'Crevia 2.0 is not configured: SUPABASE_URL / SUPABASE_ANON_KEY are missing from config.js.')));
      return;
    }

    // Public profile page works signed-out (anon) too. For a signed-in member we
    // first load their context (profile / blog / friends) so the OWNER view and the
    // mutual-friend bar stay correct even after a hard reload of #/u/<handle>.
    if (route.parts[0] === 'u') {
      if (st.session && st.contextUserId !== st.session.user.id) {
        C2.setMain('<div class="loading-card card" role="status"><span class="spinner" aria-hidden="true"></span><span>' + esc(t('app.loadingSpace', 'Loading your Crevia space…')) + '</span></div>');
        try { await C2.loadContext(); } catch (e) { /* keep the public page renderable */ }
        if (seq !== st.renderSeq) return;
        C2.renderTopbar();
      }
      if (route.parts[2] === 'photos' && C2.views.blogPhotos) await C2.views.blogPhotos(route.parts[1] || '', seq);
      else if (C2.views.publicBlog) await C2.views.publicBlog(route.parts[1] || '', seq);
      return;
    }

    if (st.session && st.contextUserId !== st.session.user.id) {
      C2.setMain('<div class="loading-card card" role="status"><span class="spinner" aria-hidden="true"></span><span>' + esc(t('app.loadingSpace', 'Loading your Crevia space…')) + '</span></div>');
      try {
        await C2.loadContext();
      } catch (e) {
        if (seq === st.renderSeq) {
          C2.setMain(C2.view_loadError(t('app.loadErrorAccount', 'We could not load your account: {msg}', { msg: (e && e.message ? e.message : 'unknown error') }), true));
        }
        return;
      }
      if (seq !== st.renderSeq) return;
      C2.renderTopbar();
    }

    if (route.parts[0] === 'c') {
      if (route.parts[2] === 'photos' && C2.views.blogPhotos) return C2.views.blogPhotos(route.parts[1] || '', seq);
      if (route.parts[2] === 'room' && C2.views.crevibotRoom) return C2.views.crevibotRoom(route.parts[1] || 'crevibot', seq);
      if (C2.views.officialBlog) return C2.views.officialBlog(route.parts[1] || 'crevibot', seq);
      C2.redirectTo('/');
      return;
    }

    if (!st.session) {
      if (route.parts[0] === 'reset-password') return C2.views.resetPassword(false);
      if (route.parts[0] === 'verify') return C2.views.verify();
      if (route.parts[0] === 'home' && C2.views.home) return C2.views.home();
      if (route.parts[0] === 'explore' && C2.views.explore) return C2.views.explore();
      if (route.parts[0] === 'search' && C2.views.search) return C2.views.search();
      var mode = (route.parts[0] === 'signup' || route.parts[0] === 'forgot') ? route.parts[0] : st.authMode;
      if (route.parts[0] === 'signin') mode = 'signin';
      return C2.views.auth(mode);
    }

    // Signed in
    if (st.recovery && route.parts[0] !== 'reset-password') {
      C2.redirectTo('/reset-password');
      return;
    }
    if (route.parts[0] === 'reset-password') return C2.views.resetPassword(true);
    if (route.parts[0] === 'verify') { C2.redirectTo('/'); return; }

    if (!st.profile) {
      if (route.parts[0] === 'settings') return C2.views.settings();
      return C2.views.noProfile();
    }

    if (route.parts[0] === 'admin') {
      if (!st.isAdmin) return C2.views.accessDenied();
      return C2.views.admin(route.parts[1] || 'queue', seq);
    }
    if (route.parts[0] === 'settings') return C2.views.settings();

    // Legacy /my-blog → the public personal blog page (#/u/<handle>)
    if (route.parts[0] === 'my-blog') {
      if (st.blog && st.profile.handle) C2.redirectTo('/u/' + encodeURIComponent(st.profile.handle));
      else if (st.profile.status === 'active') C2.redirectTo('/create-blog');
      else C2.redirectTo('/home');
      return;
    }

    if (route.parts[0] === 'messages') {
      var gm = C2.gate();
      if (gm.kind === 'active' || gm.kind === 'active-noblog' || gm.kind === 'admin-noblog') return C2.views.messages ? C2.views.messages(route.parts[1] || '') : C2.redirectTo('/home');
      C2.redirectTo(GATE_DEFAULT[gm.kind] || '/home');
      return;
    }
    var g = C2.gate();
    var allowed = GATE_ALLOWED[g.kind] || ['/home'];
    var path = route.path;
    if (path === '/' || allowed.indexOf(path) < 0) {
      C2.redirectTo(GATE_DEFAULT[g.kind] || '/home');
      return;
    }

    switch (path) {
      case '/pending': return C2.views.pending(g);
      case '/held': return C2.views.held(g);
      case '/rejected': return C2.views.rejected(g);
      case '/suspended': return C2.views.suspended(g);
      case '/request': return C2.views.requestAccess(g);
      case '/create-blog': return C2.views.blogWizard(g);
      case '/home': return C2.views.home ? C2.views.home() : C2.views.auth('signin');
      case '/explore': return C2.views.explore ? C2.views.explore() : C2.views.auth('signin');
      case '/write': return C2.views.write ? C2.views.write() : C2.views.auth('signin');
      case '/friends': return C2.views.friends ? C2.views.friends() : C2.views.auth('signin');
      case '/alerts': return C2.views.alerts ? C2.views.alerts() : C2.views.auth('signin');
      case '/search': return C2.views.search ? C2.views.search() : C2.views.auth('signin');
      case '/bookmarks': return C2.views.bookmarks ? C2.views.bookmarks() : C2.redirectTo('/home');
      case '/photos': return C2.views.photos ? C2.views.photos() : C2.redirectTo('/home');
      case '/more': return C2.views.more ? C2.views.more() : C2.redirectTo('/home');
      default: C2.redirectTo(GATE_DEFAULT[g.kind] || '/home');
    }
  };

  C2.view_loadError = function (msg, retry) {
    return '<section class="center-card card" role="alert"><div class="big-icon" aria-hidden="true">' + C2.icon('triangle-alert', 22) + '</div><h1>' + esc(t('app.loadErrorTitle', 'Something interrupted the page')) + '</h1><p class="muted">' + esc(msg) + '</p>' +
      (retry ? '<div class="btn-row"><button class="btn primary" data-action="refresh-context">' + esc(t('app.tryAgain', 'Try again')) + '</button><button class="btn" data-action="signout">' + esc(t('settings.row.logout.label')) + '</button></div>' : '') + '</section>';
  };

  /* ------------------------------------------------------------ topbar / nav */

  /* Fixed bottom navigation — the SAME five tabs on every screen (user #76832,
   * supersedes the earlier Explore↔Photos idea):
   *   Home · Explore · Write · Friends · More(··· → #/more)
   * The old Alerts tab moved inside More; unread notifications / messages show
   * as a badge on the More icon. */
  var NAV_TABS = [
    { path: '/home', key: 'nav.home', ico: C2.icon('bee-home', 20) },
    { path: '/explore', key: 'nav.explore', ico: C2.icon('compass', 20) },
    { path: '/write', key: 'nav.write', ico: C2.icon('square-pen', 20) },
    { path: '/friends', key: 'nav.friends', ico: C2.icon('users', 20) },
    { path: '/more', key: 'nav.more', ico: C2.icon('ellipsis', 20) }
  ];
  C2.NAV_TABS = NAV_TABS;

  var SEARCH_SVG = C2.icon('search', 18);
  var MENU_SVG = C2.icon('menu', 20);
  var GEAR_SVG = C2.icon('settings', 18);
  var BOT_SVG = '<img class="crevibot-face" src="assets/mascots/crevibot-face.svg" width="24" height="24" alt="" aria-hidden="true" draggable="false">';

  C2.renderTopbar = function () {
    var st = C2.state;
    var route = C2.parseRoute();
    var searchLink = document.getElementById('search-btn');
    var settingsLink = document.getElementById('settings-btn');
    var menuBtn = document.getElementById('menu-btn');
    var botBtn = document.getElementById('crevibot-btn');
    if (searchLink) { searchLink.innerHTML = SEARCH_SVG; searchLink.setAttribute('aria-label', t('nav.search')); searchLink.setAttribute('title', t('nav.search')); }
    if (botBtn) { botBtn.innerHTML = BOT_SVG; botBtn.setAttribute('aria-label', 'CreviBot'); botBtn.setAttribute('title', 'CreviBot'); botBtn.setAttribute('aria-expanded', st.creviBotOpen ? 'true' : 'false'); }
    if (settingsLink) { settingsLink.innerHTML = GEAR_SVG; settingsLink.setAttribute('aria-label', t('nav.settings')); settingsLink.setAttribute('title', t('nav.settings')); settingsLink.hidden = !st.session; }
    if (menuBtn) {
      menuBtn.innerHTML = MENU_SVG;
      menuBtn.setAttribute('aria-label', st.drawerOpen ? t('nav.menuClose') : t('nav.menuOpen'));
      menuBtn.setAttribute('title', t('nav.menu'));
      menuBtn.setAttribute('aria-expanded', st.drawerOpen ? 'true' : 'false');
    }
    var bottom = document.getElementById('bottomnav');
    if (bottom) {
      bottom.innerHTML = NAV_TABS.map(function (tb) {
        var on = route.path === tb.path;
        var badge = '';
        if (tb.path === '/more') {
          var moreUnread = (Number(st.unreadCount) || 0) + (Number(st.dmUnread) || 0);
          if (moreUnread > 0) badge = '<span class="bnav-badge" data-more-badge="1" aria-label="' + esc(moreUnread) + ' unread">' + (moreUnread > 9 ? '9+' : moreUnread) + '</span>';
        } else if (tb.path === '/friends' && st.friends && st.friends.received && st.friends.received.length > 0) {
          var frn = st.friends.received.length;
          badge = '<span class="bnav-badge" data-friend-badge="1" aria-label="' + esc(frn) + ' friend requests">' + (frn > 9 ? '9+' : frn) + '</span>';
        }
        return '<a class="bnav-link' + (on ? ' active' : '') + '" href="#' + tb.path + '"' + (on ? ' aria-current="page"' : '') + ' data-nav-tab="' + tb.path + '"><span class="bnav-ico">' + tb.ico + badge + '</span><span class="bnav-label">' + esc(t(tb.key)) + '</span></a>';
      }).join('');
      bottom.hidden = !st.session;
    }
    document.body.classList.toggle('has-bottomnav', !!st.session);
    C2.updateThemeButton();
    if (C2.renderDrawer) C2.renderDrawer();
    if (C2.state.creviBotOpen && C2.renderCreviBot) C2.renderCreviBot();
  };

  /* ------------------------------------------------------------ support C2 */

  C2.ticketHtml = function (tk) {
    var reply = tk.admin_reply
      ? '<div class="ticket-reply"><p class="ticket-reply-label">' + esc(t('support.adminReply', 'Admin reply')) + ' · ' + C2.timeHtml(tk.replied_at) + '</p><p class="pre-wrap">' + esc(tk.admin_reply) + '</p></div>'
      : '';
    return '<article class="ticket" data-ticket-id="' + esc(tk.id) + '">' +
      '<header class="ticket-head"><h4>' + esc(tk.subject) + '</h4><span class="ticket-badges">' + C2.statusBadge(tk.status) + ' ' + C2.badge(t('support.cat.' + tk.category, tk.category), 'neutral') + '</span></header>' +
      '<p class="ticket-meta">' + esc(t('support.sent', 'Sent')) + ' ' + C2.timeHtml(tk.created_at) + '</p>' +
      '<p class="pre-wrap ticket-msg">' + esc(tk.message) + '</p>' + reply + '</article>';
  };

  C2.supportSectionHtml = function (opts) {
    opts = opts || {};
    var st = C2.state;
    var preset = st.settings.supportPreset || {};
    var category = opts.category || preset.category || 'general';
    var subject = opts.subject != null ? opts.subject : (preset.subject || '');
    var cats = ['general', 'account', 'bug', 'feature', 'billing', 'abuse', 'other'];
    var options = cats.map(function (c) {
      return '<option value="' + c + '"' + (c === category ? ' selected' : '') + '>' + esc(t('support.cat.' + c, c)) + '</option>';
    }).join('');
    var tickets = st.tickets || [];
    return '<section class="card support-card" id="support-section" aria-labelledby="support-title">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(t('support.eyebrow', 'Contact Support')) + '</p><h2 id="support-title">' + esc(t('support.title', 'Send a message to the admin')) + '</h2></div>' + C2.badge(t('support.badge', 'Admin inbox'), 'info') + '</div>' +
      '<p class="muted small">' + esc(t('support.intro', 'Works in every account state — pending, rejected and suspended members can reach the admin here.')) + '</p>' +
      C2.alertHtml('ok', opts.flashOk) + C2.alertHtml('danger', opts.flashErr) +
      '<form data-form="support-ticket" class="form" novalidate>' +
        '<div class="field-row">' +
          '<label class="field field-cat"><span class="label">' + esc(t('support.category', 'Category')) + '</span><select class="input" name="category" id="support-category">' + options + '</select></label>' +
          '<label class="field grow"><span class="label">' + esc(t('support.subject', 'Subject')) + '</span><input class="input" name="subject" id="support-subject" type="text" maxlength="200" required value="' + esc(subject) + '" placeholder="' + esc(t('support.subjectPh', 'Short summary')) + '"></label>' +
        '</div>' +
        '<label class="field"><span class="label">' + esc(t('support.message', 'Message')) + '</span><textarea class="input" name="message" id="support-message" rows="4" maxlength="5000" required placeholder="' + esc(t('support.messagePh', 'How can we help?')) + '"></textarea></label>' +
        '<div class="btn-row"><button class="btn primary" type="submit">' + esc(t('support.send', 'Send to admin')) + '</button><span class="help">' + esc(t('support.sendHint', 'The admin notification inbox is notified immediately. Replies appear below.')) + '</span></div>' +
      '</form>' +
      '<div class="ticket-history"><h3>' + esc(t('support.yourTickets', 'Your tickets')) + ' <span class="count-pill">' + tickets.length + '</span></h3>' +
        (tickets.length ? tickets.map(C2.ticketHtml).join('') : '<p class="empty">' + esc(t('support.empty', 'No tickets yet.')) + '</p>') +
      '</div>' +
    '</section>';
  };

  /* ------------------------------------------------------------- CreviBot */
  /* Before AI is connected: a calm FAQ + Quick Guide + Contact Support sheet.
   * Zero fake AI chat, zero paid APIs. Works signed in or signed out. */

  C2.renderCreviBot = function () {
    var root = document.getElementById('crevibot-root');
    if (!root) return;
    var st = C2.state;
    var botBtn = document.getElementById('crevibot-btn');
    if (botBtn) botBtn.setAttribute('aria-expanded', st.creviBotOpen ? 'true' : 'false');
    if (!st.creviBotOpen) {
      if (root.innerHTML) root.innerHTML = '';
      document.documentElement.classList.remove('crevibot-open');
      return;
    }
    var faq = [1, 2, 3, 4].map(function (i) {
      return '<details class="faq-item">' +
        '<summary class="faq-q"><span>' + esc(t('crevibot.q' + i)) + '</span><span class="faq-chev" aria-hidden="true">' + C2.icon('chevron-down', 16) + '</span></summary>' +
        '<p class="faq-a">' + esc(t('crevibot.a' + i)) + '</p></details>';
    }).join('');
    var guide = [
      ['bee-home', t('crevibot.g1')],
      ['compass', t('crevibot.g2')],
      ['notebook-pen', t('crevibot.g3')],
      ['menu', t('crevibot.g4')],
      ['settings', t('crevibot.g5')]
    ].map(function (g) {
      return '<li class="guide-row"><span class="guide-ico" aria-hidden="true">' + C2.icon(g[0], 18) + '</span><span>' + esc(g[1]) + '</span></li>';
    }).join('');
    root.innerHTML = '<div class="sheet-backdrop crevi-backdrop" data-action="crevibot-close" aria-hidden="true"></div>' +
      '<section class="sheet crevi-sheet" id="crevibot-modal" role="dialog" aria-modal="true" aria-labelledby="crevibot-title" data-crevibot="1">' +
        '<header class="sheet-head crevi-head">' +
          '<span class="crevi-mark" aria-hidden="true"><img class="crevi-hero" src="assets/mascots/crevibot.svg" width="42" height="42" alt="" draggable="false"></span>' +
          '<div class="crevi-head-text"><h2 id="crevibot-title">' + esc(t('crevibot.title')) + '</h2>' +
            '<span class="badge badge-neutral crevi-badge">' + esc(t('crevibot.aiSoon')) + '</span></div>' +
          '<button type="button" class="icon-btn sheet-x crevi-x" data-action="crevibot-close" aria-label="' + esc(t('common.close')) + '">' + C2.icon('x', 18) + '</button>' +
        '</header>' +
        '<div class="sheet-body crevi-body">' +
          '<p class="crevi-intro">' + esc(t('crevibot.intro')) + '</p>' +
          '<h3 class="crevi-h">' + C2.icon('help-circle', 18) + '<span>' + esc(t('crevibot.faqTitle')) + '</span></h3>' +
          '<div class="faq-list">' + faq + '</div>' +
          '<h3 class="crevi-h">' + C2.icon('compass', 18) + '<span>' + esc(t('crevibot.guideTitle')) + '</span></h3>' +
          '<ul class="guide-list">' + guide + '</ul>' +
          '<div class="crevi-actions">' +
            '<button type="button" class="btn primary" data-action="crevibot-contact" data-cat="general" data-prefix="">' + C2.icon('message-circle', 18) + '<span>' + esc(t('crevibot.contact')) + '</span></button>' +
            '<button type="button" class="btn" data-action="crevibot-contact" data-cat="bug" data-prefix="Bug: ">' + C2.icon('bug', 18) + '<span>' + esc(t('crevibot.bug')) + '</span></button>' +
            '<button type="button" class="btn" data-action="crevibot-contact" data-cat="feature" data-prefix="Feature request: ">' + C2.icon('lightbulb', 18) + '<span>' + esc(t('crevibot.feature')) + '</span></button>' +
          '</div>' +
          '<p class="crevi-note">' + C2.icon('info', 16) + '<span>' + esc(t('crevibot.note')) + '</span></p>' +
        '</div>' +
      '</section>';
    document.documentElement.classList.add('crevibot-open');
  };

  C2.openCreviBot = function () {
    var st = C2.state;
    if (C2.closeDrawer) C2.closeDrawer(true);
    st.creviBotOpen = true;
    C2.renderCreviBot();
    var modal = document.getElementById('crevibot-modal');
    if (modal) {
      setTimeout(function () {
        var x = modal.querySelector('.crevi-x');
        if (x) { try { x.focus({ preventScroll: true }); } catch (e) { x.focus(); } }
      }, 60);
    }
  };

  C2.closeCreviBot = function (restoreFocus) {
    var st = C2.state;
    if (!st.creviBotOpen) return;
    st.creviBotOpen = false;
    C2.renderCreviBot();
    if (restoreFocus !== false) {
      var b = document.getElementById('crevibot-btn');
      if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }
  };

  C2.actions['crevibot-open'] = function () { C2.openCreviBot(); };
  C2.actions['crevibot-close'] = function () { C2.closeCreviBot(); };
  C2.actions['crevibot-contact'] = async function (el) {
    var cat = (el && el.dataset && el.dataset.cat) || 'general';
    var prefix = (el && el.dataset && el.dataset.prefix) || '';
    C2.closeCreviBot(false);
    if (!C2.state.session) {
      C2.toast(t('crevibot.signinToContact'));
      C2.go('/signin');
      return;
    }
    C2.state.settings.supportPreset = (cat !== 'general' || prefix) ? { category: cat, subject: prefix } : null;
    if (C2.parseRoute().path === '/settings') {
      await C2.rerenderKeepScroll();
    }
    await C2.actions['open-support']();
  };

  C2.isMissingFunctionError = function (err) {
    if (!err) return false;
    var code = String(err.code || '');
    var msg = String(err.message || '');
    return code === 'PGRST202' || code === '404' || err.status === 404 || /could not find the function/i.test(msg) || /does not exist/i.test(msg);
  };

  C2.submitSupportTicket = async function (subject, category, message) {
    var st = C2.state;
    var res = await st.sb.rpc('submit_support_ticket', { p_subject: subject, p_message: message, p_category: category });
    var error = res.error;
    var usedFallback = false;
    if (error && C2.isMissingFunctionError(error)) {
      usedFallback = true;
      var ins = await st.sb.from('support_tickets').insert({
        user_id: st.user.id,
        email: (st.profile && st.profile.email) || '',
        subject: subject, category: category, message: message, status: 'open'
      }).select('id').single();
      error = ins.error || null;
    }
    return { error: error, usedFallback: usedFallback };
  };

  C2.reloadMyTickets = async function () {
    var st = C2.state;
    if (!st.session) return;
    var r = await st.sb.from('support_tickets').select('id,subject,category,message,status,admin_reply,replied_at,created_at').eq('user_id', st.user.id).order('created_at', { ascending: false }).limit(20);
    if (!r.error) st.tickets = r.data || [];
  };

  /* ---------------------------------------------------- visitor tracking C2 */

  C2.excludeOwnVisits = function () {
    try { return localStorage.getItem('crevia2_exclude_own_visits') !== '0'; } catch (e) { return true; }
  };
  C2.setExcludeOwnVisits = function (on) {
    try { localStorage.setItem('crevia2_exclude_own_visits', on ? '1' : '0'); } catch (e) { /* ignore */ }
  };

  /** Records a real, privacy-light blog view (no raw IP; anonymous random visitor key only). */
  C2.trackBlogView = function (blog, handle) {
    try {
      var st = C2.state;
      if (!blog || !blog.id || !st.sb) return;
      if (!st.adConfig && false) return;
      var owner = !!(st.profile && st.profile.id && String(st.profile.id) === String(blog.owner_id));
      if (owner && C2.excludeOwnVisits()) return; // "Exclude my own visits" is ON → owner's own visit not counted
      var vk = 'anon';
      try {
        vk = localStorage.getItem('crevia2_visitor_key');
        if (!vk) { vk = 'v-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); localStorage.setItem('crevia2_visitor_key', vk); }
      } catch (e) { vk = 'anon'; }
      st.sb.rpc('track_analytics_event', {
        p_event_type: 'blog_view',
        p_path: '#/u/' + (handle || ''),
        p_post_id: null,
        p_blog_id: blog.id,
        p_language: (st.prefs && st.prefs.language) || 'en',
        p_metadata: { visitor_key: vk }
      }).then(function () { return null; }).catch(function () { return null; });
    } catch (e) { /* analytics must never break a page */ }
  };

  C2.loadMyStats = async function () {
    var st = C2.state;
    if (!st.sb || !st.session) return null;
    try {
      var r = await st.sb.rpc('get_my_blog_stats', { p_days: 7 });
      st.myStats = (!r.error && r.data) ? r.data : null;
    } catch (e) { st.myStats = null; }
    return st.myStats;
  };

  C2.refreshUnread = async function () {
    var st = C2.state;
    if (!st.sb || !st.session) return;
    try {
      var r = await st.sb.from('notifications').select('id').eq('recipient_id', st.session.user.id).eq('is_read', false).limit(50);
      if (!r.error) st.unreadCount = (r.data || []).length;
    } catch (e) { /* ignore */ }
    if (C2.messages && C2.messages.refreshUnread) { try { await C2.messages.refreshUnread(); } catch (e) { /* ignore */ } }
  };

  /* ----------------------------------------------------- shared action/forms */

  C2.actions['theme-toggle'] = function () {
    var next = C2.currentTheme() === 'dark' ? 'light' : 'dark';
    C2.setPref('theme', next);
    if (C2.parseRoute().parts[0] === 'settings') { C2.rerenderKeepScroll(); return; }
    if (C2.state.drawerOpen && C2.renderDrawer) C2.renderDrawer();
  };

  C2.actions['go'] = function (el) {
    var path = el.dataset.path;
    if (path) C2.go(path);
  };

  C2.actions['goto-support'] = function () {
    var sec = document.getElementById('support-section');
    if (!sec) { C2.go('/settings'); return; }
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var input = document.getElementById('support-subject');
    if (input) setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); } }, 250);
  };

  C2.actions['open-support'] = async function () {
    if (C2.parseRoute().path !== '/settings') {
      C2.go('/settings');
      await new Promise(function (r) { setTimeout(r, 250); });
    }
    C2.actions['goto-support']();
  };

  C2.actions['refresh-context'] = async function () {
    try {
      await C2.loadContext();
      C2.state.signupCheckedAt = Date.now();
      C2.toast(t('access.statusRefreshed', 'Status refreshed'));
      await C2.render();
    } catch (e) { C2.toast(t('access.statusRefreshFailed', 'Could not refresh: {msg}', { msg: (e.message || e) }), 'danger'); }
  };

  C2.actions['signout'] = async function () {
    var st = C2.state;
    try { await st.sb.auth.signOut(); } catch (e) { /* ignore network errors */ }
    C2.resetContext();
    C2.toast(t('auth.signedOutToast', 'Signed out'));
    C2.redirectTo('/');
    await C2.render();
  };

  C2.forms['support-ticket'] = async function (form) {
    var st = C2.state;
    var subject = (form.elements.subject.value || '').trim();
    var category = form.elements.category.value || 'general';
    var message = (form.elements.message.value || '').trim();
    var flash = document.getElementById('support-flash');
    if (subject.length < 1) { C2.toast(t('support.errSubject', 'Please add a subject'), 'danger'); form.elements.subject.focus(); return; }
    if (message.length < 1) { C2.toast(t('support.errMessage', 'Please write a message'), 'danger'); form.elements.message.focus(); return; }
    var btn = form.querySelector('button[type=submit]');
    if (btn) { btn.disabled = true; btn.textContent = t('support.sending', 'Sending…'); }
    var res = await C2.submitSupportTicket(subject, category, message);
    if (btn) { btn.disabled = false; btn.textContent = t('support.send', 'Send to admin'); }
    if (res.error) {
      var msg = C2.rpcErrMsg(res.error.message || '');
      if (/row-level security|permission denied/i.test(String(res.error.message || ''))) {
        msg = t('support.unavailable', 'Support tickets aren’t available right now. Please try again shortly.');
      }
      C2.toast(msg, 'danger');
      if (flash) flash.innerHTML = C2.alertHtml('danger', msg);
      return;
    }
    await C2.reloadMyTickets();
    st.settings.supportPreset = null;
    st.supportFlash = t('support.sentFlash', 'Ticket sent — the admin inbox has been notified.');
    C2.toast(t('support.sentToast', 'Ticket sent to the admin inbox'));
    await C2.rerenderKeepScroll();
  };

  /* --------------------------------------------------------- global listeners */

  function bindEvents() {
    document.addEventListener('click', function (e) {
      var el = e.target.closest('[data-action]');
      if (!el) return;
      var fn = C2.actions[el.dataset.action];
      if (!fn) return;
      if (el.tagName !== 'A' && el.tagName !== 'INPUT') e.preventDefault();
      Promise.resolve(fn(el, e)).catch(function (err) {
        console.error(err);
        C2.toast((err && err.message) || 'Something went wrong', 'danger');
      });
    });
    document.addEventListener('submit', function (e) {
      var form = e.target.closest('form[data-form]');
      if (!form) return;
      e.preventDefault();
      var fn = C2.forms[form.dataset.form];
      if (!fn) return;
      Promise.resolve(fn(form, e)).catch(function (err) {
        console.error(err);
        C2.toast((err && err.message) || 'Something went wrong', 'danger');
      });
    });
    document.addEventListener('change', function (e) {
      var el = e.target.closest('[data-change]');
      if (!el) return;
      var fn = C2.actions[el.dataset.change];
      if (fn) Promise.resolve(fn(el, e)).catch(function (err) { console.error(err); C2.toast((err && err.message) || 'Something went wrong', 'danger'); });
    });
    document.addEventListener('input', function (e) {
      var el = e.target.closest('[data-input]');
      if (!el) return;
      var fn = C2.actions[el.dataset.input];
      if (fn) fn(el, e);
    });
    window.addEventListener('hashchange', function () {
      if (C2.closeCreviBot) C2.closeCreviBot(false);
      if (C2.closeDrawer) C2.closeDrawer(true);
      window.scrollTo(0, 0);
      C2.requestRender();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (C2.state.creviBotOpen && C2.closeCreviBot) { C2.closeCreviBot(); return; }
      if (C2.state.drawerOpen && C2.closeDrawer) { C2.closeDrawer(); return; }
      if (C2.state.blogPanel) {
        if (C2.blog && C2.blog.closePanel) C2.blog.closePanel();
        return;
      }
      if (C2.state.pwa && C2.state.pwa.sheetOpen) {
        if (C2.pwa && C2.pwa.closeSheet) C2.pwa.closeSheet();
        return;
      }
      if (C2.state.settings && C2.state.settings.sheet) {
        C2.state.settings.sheet = null;
        if (C2.parseRoute().parts[0] === 'settings') C2.rerenderKeepScroll();
        return;
      }
      if (C2.state.feed && C2.state.feed.sheetOpen) {
        C2.state.feed.sheetOpen = false;
        if (C2.parseRoute().parts[0] === 'home') C2.rerenderKeepScroll();
        return;
      }
      if (C2.state.feed && C2.state.feed.writeSheetOpen) {
        C2.state.feed.writeSheetOpen = false;
        if (C2.parseRoute().parts[0] === 'home') C2.rerenderKeepScroll();
      }
    });
  }

  /* -------------------------------------------------------------------- boot */

  C2.consumeRedirectParams = async function () {
    var st = C2.state;
    var params = new URLSearchParams(location.search);
    var next = params.get('next');
    var langParam = params.get('lang');
    var hasLang = (langParam === 'en' || langParam === 'ko');
    // hreflang language query (?lang=en | ?lang=ko) — a Display Language hint
    // from crawled / shared links. It only sets the UI locale, never content.
    if (hasLang) {
      st.prefs.language = langParam;
      var lp = C2.readLocalPrefs();
      lp.language = langParam;
      try { localStorage.setItem(KEYS.prefs, JSON.stringify(Object.assign({}, C2.readLocalPrefs(), lp))); } catch (e) { /* ignore */ }
      if (window.C2_I18N && window.C2_I18N.setLanguage) window.C2_I18N.setLanguage(langParam);
    }
    if (!params.has('code') && !next && !hasLang) return;
    if (next === 'reset-password') { st.recovery = true; }
    if (next === 'verified') { st.verifyNotice = t('auth.verifyWelcomeToast', 'Your email is verified. Welcome to Crevia 2.0!'); }
    try { history.replaceState(null, '', location.pathname + (location.hash || '#/')); } catch (e) { /* ignore */ }
    if (next === 'reset-password') {
      if (location.hash !== '#/reset-password') location.hash = '/reset-password';
    }
  };

  C2.boot = async function () {
    var st = C2.state;
    if (st.booted) return;
    st.booted = true;

    // Apply persisted theme/font as early as possible.
    try {
      var th = localStorage.getItem(KEYS.theme);
      var fnt = localStorage.getItem(KEYS.font);
      document.documentElement.dataset.theme = th === 'dark' ? 'dark' : 'light';
      document.documentElement.dataset.font = ['small', 'default', 'large'].indexOf(fnt) >= 0 ? fnt : 'default';
    } catch (e) { /* ignore */ }
    var prefsLocal = C2.readLocalPrefs();
    st.prefs = Object.assign({}, C2.DEFAULT_PREFS, prefsLocal);
    if (window.C2_I18N && window.C2_I18N.setLanguage) window.C2_I18N.setLanguage(st.prefs.language === 'ko' ? 'ko' : 'en');
    C2.updateThemeButton();
    bindEvents();
    if (C2.pwa && C2.pwa.init) { try { C2.pwa.init(); } catch (e) { /* PWA must never break boot */ } }

    st.oauth = await C2.fetchOAuthProviders();

    if (!window.supabase || !window.supabase.createClient || !C2.SUPABASE_URL || !C2.SUPABASE_ANON_KEY) {
      C2.setMain(C2.view_loadError(t('app.notConfigured', 'Crevia 2.0 is not configured: SUPABASE_URL / SUPABASE_ANON_KEY are missing from config.js.')));
      return;
    }
    st.sb = window.supabase.createClient(C2.SUPABASE_URL, C2.SUPABASE_ANON_KEY, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });

    st.sb.auth.onAuthStateChange(function (event, session) {
      if (event === 'PASSWORD_RECOVERY') {
        st.recovery = true;
        st.session = session || st.session;
        st.requestRender();
        return;
      }
      if (event === 'SIGNED_OUT') {
        C2.resetContext();
        C2.requestRender();
        return;
      }
      if (session && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION')) {
        var prev = st.session && st.session.user && st.session.user.id;
        st.session = session;
        st.user = session.user;
        // Only repaint when the signed-in account actually changed. A token
        // refresh (fired whenever the tab becomes visible again after the
        // Android gallery/camera picker or after ~1h) must NOT rebuild the
        // page — doing so wiped in-progress forms and reset a chosen file
        // input back to “No file selected”.
        if (prev !== session.user.id) {
          st.contextUserId = null;
          C2.requestRender();
        }
      }
    });

    try {
      var res = await st.sb.auth.getSession();
      st.session = (res.data && res.data.session) || null;
      st.user = st.session ? st.session.user : null;
      await C2.consumeRedirectParams();
      await C2.refreshGuardianPublic();
      if (st.recovery && st.session) {
        // after PKCE code exchange for a recovery link
        if (location.hash !== '#/reset-password') location.hash = '/reset-password';
      }
      if (st.verifyNotice) setTimeout(function () { C2.toast(st.verifyNotice); }, 300);
      await C2.render();
    } catch (e) {
      console.error(e);
      C2.setMain(C2.view_loadError(t('app.startupFailed', 'Startup failed: {msg}', { msg: (e && e.message ? e.message : e) })));
    }
  };
})();
