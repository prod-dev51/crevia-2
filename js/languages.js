/* =============================================================================
 * Crevia 2.0 — Display Language vs Content Languages + Auto-Translate hook
 * -----------------------------------------------------------------------------
 * Two completely separate ideas:
 *   · Display Language (UI locale)  — pref key `language` (en | ko, more later)
 *       Persists in localStorage (crevia2_prefs) AND profiles.user_preferences.
 *   · Content Languages             — pref key `content_languages`
 *       A multi-select array of reading / recommendation languages stored in
 *       profiles.user_preferences.content_languages:
 *         ['all']            → default: every language equal (Recommended)
 *         ['ko', 'ja', ...]  → Recommended prioritizes posts written in these
 *                              languages (posts.language). Latest / Search /
 *                              Friends / Popular stay unfiltered.
 *       Supported codes: en, ko, ja, zh, fr, de, es (+ All Languages).
 *       This is also separate from the author's public country flag — a post's
 *       language and its author's country never have to match.
 *
 * Auto-Translation is a FUTURE HOOK only: honest "Coming soon" metadata,
 * nothing wired, no AI / translation API call of any kind.
 *
 * API: C2.contentLanguages
 *   .list()               → [{ code, en, ko, native }]  (includes 'all' first)
 *   .codes()              → ['en','ko','ja','zh','fr','de','es']
 *   .label(code)          → localized label for the current Display Language
 *   .native(code)         → native name (e.g. 한국어, 日本語)
 *   .normalize(value)     → ['all'] or a clean unique array of valid codes
 *   .current()            → normalized value from C2.state.prefs
 *   .isAll() / .isFilterActive()
 *   .set(value)           → saves to prefs (local + profiles.user_preferences)
 *   .toggle(code) / .selectAll()  → multi-select helpers
 *   .match(postLang)      → true when no filter or postLang is selected
 *   .autoTranslate        → { ready:false, status:'coming_soon', ... } stub
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = (window.C2 = window.C2 || {});
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }

  /* All Languages first (default), then the 7 supported content languages. */
  var LANGS = [
    { code: 'all', en: 'All Languages', ko: '전체 언어', native: '' },
    { code: 'en', en: 'English',  ko: '영어',    native: 'English'  },
    { code: 'ko', en: 'Korean',   ko: '한국어',  native: '한국어'   },
    { code: 'ja', en: 'Japanese', ko: '일본어',  native: '日本語'   },
    { code: 'zh', en: 'Chinese',  ko: '중국어',  native: '中文'     },
    { code: 'fr', en: 'French',   ko: '프랑스어', native: 'Français' },
    { code: 'de', en: 'German',   ko: '독일어',  native: 'Deutsch'  },
    { code: 'es', en: 'Spanish',  ko: '스페인어', native: 'Español'  }
  ];

  var CODES = [];
  LANGS.forEach(function (l) { if (l.code !== 'all') CODES.push(l.code); });

  function lang() { return (window.C2_I18N && window.C2_I18N.current === 'ko') ? 'ko' : 'en'; }

  function find(code) {
    var c = String(code == null ? '' : code).toLowerCase().trim();
    for (var i = 0; i < LANGS.length; i++) if (LANGS[i].code === c) return LANGS[i];
    return null;
  }

  var api = {
    ALL: 'all',
    LANGS: LANGS,
    CODES: CODES,

    list: function () {
      return LANGS.map(function (l) {
        return { code: l.code, en: l.en, ko: l.ko, native: l.native };
      });
    },
    codes: function () { return CODES.slice(); },
    has: function (code) { return !!find(code) && String(code).toLowerCase() !== 'all'; },
    label: function (code) {
      var l = find(code);
      if (!l) return '';
      return lang() === 'ko' ? l.ko : l.en;
    },
    native: function (code) {
      var l = find(code);
      return l ? (l.native || '') : '';
    },
    /** "Korean (한국어)" in EN — "한국어 (Korean)" in KO; All Languages stays clean. */
    chipLabel: function (code) {
      var l = find(code);
      if (!l) return '';
      if (l.code === 'all') return t('settings.lang.all', l.en);
      if (lang() === 'ko') return l.ko + (l.en && l.en !== l.ko ? ' (' + l.en + ')' : '');
      return l.en + (l.native && l.native !== l.en ? ' (' + l.native + ')' : '');
    },

    /** Always returns either ['all'] or a clean unique array of valid content codes. */
    normalize: function (value) {
      var arr = Array.isArray(value) ? value : (typeof value === 'string' ? [value] : []);
      var out = [];
      for (var i = 0; i < arr.length; i++) {
        var c = String(arr[i] == null ? '' : arr[i]).toLowerCase().trim();
        if (c === 'all') return ['all'];
        if (CODES.indexOf(c) >= 0 && out.indexOf(c) < 0) out.push(c);
      }
      return out.length ? out : ['all'];
    },

    current: function () {
      var prefs = (C2.state && C2.state.prefs) || {};
      return api.normalize(prefs.content_languages);
    },
    isAll: function () { return api.current()[0] === 'all'; },
    isFilterActive: function () { return api.current()[0] !== 'all'; },
    match: function (postLang) {
      var cur = api.current();
      if (cur[0] === 'all') return true;
      var pl = String(postLang || 'en').toLowerCase().split('-')[0];
      return cur.indexOf(pl) >= 0;
    },

    set: function (value) {
      var norm = api.normalize(value);
      C2.setPref('content_languages', norm);
      return norm;
    },
    toggle: function (code) {
      var c = String(code || '').toLowerCase();
      if (CODES.indexOf(c) < 0) return api.current();
      var cur = api.current();
      if (cur[0] === 'all') return api.set([c]);
      var idx = cur.indexOf(c);
      if (idx >= 0) {
        cur.splice(idx, 1);
        return api.set(cur.length ? cur : ['all']);
      }
      cur.push(c);
      return api.set(cur);
    },
    selectAll: function () { return api.set(['all']); },

    /* FUTURE HOOK ONLY — honest, unwired, zero AI / translation API. */
    autoTranslate: {
      ready: false,
      status: 'coming_soon',
      enabled: false,
      targetDefault: 'display_language',
      surfaces: ['posts', 'comments', 'images', 'dm'],
      toggleModes: ['original', 'translated'],
      apiConnected: false,
      provider: null
    }
  };

  C2.contentLanguages = api;
  window.C2_LANGUAGES = api;
  window.C2_CONTENT_LANGS = api;
})();
