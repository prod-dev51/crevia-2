/* =============================================================================
 * Crevia 2.0 — Default member honeybee avatars (client module)
 * -----------------------------------------------------------------------------
 * · 3 original, cute, circular-friendly SVG avatars shipped as static files
 *   under assets/avatars/ — they cost **0 bytes** of the member storage quota:
 *     bee-mint      (soft mint circle)      ← automatic default for new signups
 *     bee-honey     (warm honey-yellow)     ← optional
 *     bee-bluegray  (calm blue-gray)        ← optional
 * · NEVER includes CreviBot or Crevia Guardian — those are mascots, not member
 *   avatars, and never appear in the member avatar picker.
 * · Custom uploaded avatars (profiles.avatar_url) always take precedence.
 *   Deleting the custom avatar — or a broken <img> (onerror) — restores the
 *   member's default honeybee (bee-mint.svg unless another key was chosen).
 * · API:  C2.avatars.list()            → [{ key, file, url, label }]
 *         C2.avatars.resolve(profile)  → { kind:'custom'|'bee', src, key, fallbackSrc, url }
 *         C2.avatars.avatarHtml(profile, sizeClass, alt)
 *         C2.avatars.pickerHtml(selectedKey, opts)
 *         C2.avatars.validateKey(key)  → registered key or null
 *   Every avatar in the app renders through C2.avatarHtml → C2.avatars so the
 *   My Blog / profile, posts, Friends, Explore/Search and the hamburger drawer agree.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;

  var DEFAULT_KEY = 'bee-mint';
  var BASE = 'assets/avatars/';

  var REGISTRY = [
    { key: 'bee-mint',     file: 'bee-mint.svg',     en: 'Mint Bee',      ko: '민트 꿀벌',      tone: '#D6F3E6' },
    { key: 'bee-honey',    file: 'bee-honey.svg',    en: 'Honey Bee',     ko: '허니 꿀벌',      tone: '#FCE9BE' },
    { key: 'bee-bluegray', file: 'bee-bluegray.svg', en: 'Blue-gray Bee', ko: '블루그레이 꿀벌', tone: '#DCE4EE' }
  ];

  function lang() { return (window.C2_I18N && window.C2_I18N.current === 'ko') ? 'ko' : 'en'; }

  function list() {
    return REGISTRY.map(function (a) {
      return { key: a.key, file: a.file, url: BASE + a.file, label: lang() === 'ko' ? a.ko : a.en, en: a.en, ko: a.ko, tone: a.tone };
    });
  }

  function validateKey(key) {
    var k = String(key == null ? '' : key);
    for (var i = 0; i < REGISTRY.length; i++) if (REGISTRY[i].key === k) return k;
    return null;
  }

  function normalize(key) {
    return validateKey(key) || DEFAULT_KEY;
  }

  function urlFor(key) {
    var k = normalize(key);
    for (var i = 0; i < REGISTRY.length; i++) if (REGISTRY[i].key === k) return BASE + REGISTRY[i].file;
    return BASE + 'bee-mint.svg';
  }

  function defaultUrl() { return urlFor(DEFAULT_KEY); }

  /** Resolve how a member's avatar should be displayed.
   *  Custom uploaded avatar (avatar_url) wins; otherwise the chosen honeybee key
   *  (default bee-mint). `fallbackSrc` is the honeybee to restore on error / delete. */
  function resolve(profile) {
    var p = profile || {};
    var key = normalize(p.default_avatar_key);
    var beeUrl = urlFor(key);
    var custom = p.avatar_url ? C2.safeUrl(p.avatar_url) : null;
    if (custom) {
      return {
        kind: 'custom', src: custom, key: key,
        fallbackKey: key, fallbackSrc: beeUrl, defaultSrc: defaultUrl(),
        url: custom, isDefault: false
      };
    }
    return {
      kind: 'bee', src: beeUrl, key: key,
      fallbackKey: DEFAULT_KEY, fallbackSrc: defaultUrl(), defaultSrc: defaultUrl(),
      url: beeUrl, isDefault: true
    };
  }

  /** Single avatar renderer used by C2.avatarHtml everywhere. */
  function avatarHtml(profile, sizeClass, alt) {
    var r = resolve(profile);
    var name = (profile && (profile.display_name || profile.handle)) || '';
    return '<span class="avatar avatar-resolved avatar-' + r.kind + ' ' + (sizeClass || '') + '" data-avatar-kind="' + r.kind + '" data-avatar-key="' + esc(r.key) + '">' +
      '<img src="' + esc(r.src) + '" alt="' + esc(alt != null ? alt : name) + '" loading="lazy"' +
      ' data-avatar-img="1" data-avatar-kind="' + r.kind + '" data-avatar-key="' + esc(r.key) + '"' +
      ' data-fallback-src="' + esc(r.fallbackSrc) + '" data-default-src="' + esc(r.defaultSrc) + '"></span>';
  }

  /** Member avatar picker (3 honeybees only — never CreviBot / Crevia Guardian). */
  function pickerHtml(selectedKey, opts) {
    opts = opts || {};
    var sel = normalize(selectedKey);
    var name = opts.name || 'default_avatar_key';
    var items = REGISTRY.map(function (a) {
      var on = a.key === sel;
      return '<button type="button" class="avatar-choice' + (on ? ' is-selected' : '') + '" role="radio" aria-checked="' + on + '"' +
        ' data-action="blog-pick-avatar" data-avatar-choice="' + esc(a.key) + '" data-avatar-name="' + esc(name) + '">' +
        '<span class="avatar-choice-img" style="--bee-tone:' + esc(a.tone) + '"><img src="' + esc(BASE + a.file) + '" alt="" width="64" height="64" draggable="false"></span>' +
        '<span class="avatar-choice-label">' + esc(lang() === 'ko' ? a.ko : a.en) + '</span>' +
        (on ? '<span class="avatar-choice-check" aria-hidden="true">' + (C2.icon ? C2.icon('check', 14) : '') + '</span>' : '') +
      '</button>';
    }).join('');
    return '<div class="avatar-choice-grid" role="radiogroup" aria-label="' + esc(opts.label || 'Default avatar') + '">' + items + '</div>';
  }

  /* Broken custom avatar → restore the default honeybee (once), then bee-mint. */
  function onImgError(e) {
    var img = e.target;
    if (!img || img.tagName !== 'IMG' || !img.hasAttribute('data-avatar-img')) return;
    var step = img.getAttribute('data-fallback-step');
    if (step === '2') return;
    var wrap = img.closest ? img.closest('.avatar') : null;
    if (step === '1') {
      var d = img.getAttribute('data-default-src');
      if (d && img.getAttribute('src') !== d) {
        img.setAttribute('data-fallback-step', '2');
        img.setAttribute('data-avatar-kind', 'bee');
        img.src = d;
        if (wrap) { wrap.setAttribute('data-avatar-fallback', 'default'); wrap.setAttribute('data-avatar-kind', 'bee'); wrap.setAttribute('data-avatar-key', DEFAULT_KEY); }
      }
      return;
    }
    var fb = img.getAttribute('data-fallback-src') || img.getAttribute('data-default-src');
    if (!fb) return;
    img.setAttribute('data-fallback-step', '1');
    img.setAttribute('data-avatar-fallback', '1');
    img.setAttribute('data-avatar-kind', 'bee');
    img.src = fb;
    if (wrap) {
      wrap.setAttribute('data-avatar-fallback', '1');
      wrap.setAttribute('data-avatar-kind', 'bee');
      wrap.setAttribute('data-avatar-key', img.getAttribute('data-avatar-key') || DEFAULT_KEY);
    }
  }

  if (document && document.addEventListener) document.addEventListener('error', onImgError, true);

  var api = {
    DEFAULT_KEY: DEFAULT_KEY,
    BASE: BASE,
    list: list,
    keys: function () { return REGISTRY.map(function (a) { return a.key; }); },
    has: function (key) { return !!validateKey(key); },
    validateKey: validateKey,
    normalize: normalize,
    urlFor: urlFor,
    defaultUrl: defaultUrl,
    resolve: resolve,
    avatarHtml: avatarHtml,
    pickerHtml: pickerHtml,
    label: function (key) {
      var k = normalize(key);
      for (var i = 0; i < REGISTRY.length; i++) if (REGISTRY[i].key === k) return lang() === 'ko' ? REGISTRY[i].ko : REGISTRY[i].en;
      return '';
    }
  };

  C2.avatars = api;
  window.C2_AVATARS = api;
  window.renderMemberAvatar = function (profile, sizeClass, alt) { return avatarHtml(profile, sizeClass, alt); };
})();
