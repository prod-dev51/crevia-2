/* =============================================================================
 * Crevia 2.0 — Content translation (7 languages, API NOT connected, $0)
 * -----------------------------------------------------------------------------
 * · Target Translation Language is a member preference (user_translation_prefs)
 *   stored SEPARATELY from the UI Display Language (prefs.language).
 *     7 languages: ko · en · ja · zh · fr · de · es
 * · When a post / comment / blog intro / AI public post is written in another
 *   language than the target, a  See translation / 번역 보기  button appears.
 *   Pressing it reads content_translations for that entity + target language:
 *     - an author-registered translation (provider = author_manual) is shown
 *       with a  Translated / 번역됨  badge and a  See original / 원문 보기  toggle.
 *     - if there is none, NO fake translation is ever produced. The UI says
 *       honestly: the translation API is not connected yet — only translations
 *       the author registered are shown.
 *     - stale translations (source edited after registration) are shown with a
 *       stale note and can be re-registered by the author.
 * · Authors register their own translations (author_manual):
 *     - #/write  composer accordion (post)  ·  post card "Register translation"
 *     - own comment / own blog intro editor sheet (openEditor)
 *   No external translation API is called anywhere in this file.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  if (!C2) return;
  var esc = C2.esc;
  var st = C2.state;
  function isKo() { return !!(window.C2_I18N && window.C2_I18N.current === 'ko'); }
  function t(key, fallback, vars) { return window.C2_I18N ? window.C2_I18N.t(key, fallback, vars) : (fallback != null ? fallback : key); }
  function ico(name, size) { return C2.icon(name, size || 14); }

  var LANGS = [
    { code: 'ko', en: 'Korean', ko: '한국어', native: '한국어' },
    { code: 'en', en: 'English', ko: '영어', native: 'English' },
    { code: 'ja', en: 'Japanese', ko: '일본어', native: '日本語' },
    { code: 'zh', en: 'Chinese', ko: '중국어', native: '中文' },
    { code: 'fr', en: 'French', ko: '프랑스어', native: 'Français' },
    { code: 'de', en: 'German', ko: '독일어', native: 'Deutsch' },
    { code: 'es', en: 'Spanish', ko: '스페인어', native: 'Español' }
  ];
  var CODES = LANGS.map(function (l) { return l.code; });

  function norm(code) {
    var c = String(code == null ? '' : code).toLowerCase().trim().split('-')[0];
    return CODES.indexOf(c) >= 0 ? c : '';
  }
  function find(code) {
    var c = norm(code);
    for (var i = 0; i < LANGS.length; i++) if (LANGS[i].code === c) return LANGS[i];
    return null;
  }

  function trState() {
    if (!st.tr || typeof st.tr !== 'object') st.tr = { views: {}, all: {}, status: null, editor: null };
    if (!st.tr.views) st.tr.views = {};
    if (!st.tr.all) st.tr.all = {};
    return st.tr;
  }

  var api = { LANGS: LANGS, codes: CODES };

  /* ------------------------------------------------------------- labels */

  api.norm = norm;
  api.has = function (code) { return !!norm(code); };
  api.label = function (code) {
    var l = find(code);
    if (!l) return '';
    return isKo() ? l.ko : l.en;
  };
  api.native = function (code) {
    var l = find(code);
    return l ? l.native : '';
  };
  /** "한국어 (Korean)" in KO UI · "Korean (한국어)" in EN UI */
  api.optLabel = function (code) {
    var l = find(code);
    if (!l) return '';
    if (isKo()) return l.ko + (l.en && l.en !== l.ko ? ' (' + l.en + ')' : '');
    return l.en + (l.native && l.native !== l.en ? ' (' + l.native + ')' : '');
  };

  /* ------------------------------------------------------------- target pref */

  api.target = function () {
    var p = (st.prefs && st.prefs.translation_lang) || 'en';
    return norm(p) || 'en';
  };

  api.loadMyPrefs = async function () {
    if (!st.sb || !st.session) return null;
    try {
      var r = await st.sb.rpc('get_my_translation_prefs');
      if (!r.error && r.data && r.data.target_translation_lang) {
        var lang = norm(r.data.target_translation_lang);
        if (lang) {
          st.prefs.translation_lang = lang;
          C2.writeLocalPrefs();
          return lang;
        }
      }
    } catch (e) { /* ignore — local pref stands */ }
    return null;
  };

  api.setTarget = async function (code) {
    var lang = norm(code);
    if (!lang) return api.target();
    st.prefs.translation_lang = lang;
    C2.writeLocalPrefs();
    if (st.sb && st.session) {
      try {
        var r = await st.sb.rpc('set_my_translation_lang', { p_lang: lang });
        if (r.error) C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger');
      } catch (e) { /* local pref stands; server sync can retry next time */ }
    }
    return lang;
  };

  /* ------------------------------------------------------------- language detect */

  api.detect = function (text) {
    var s = String(text || '');
    if (!s.trim()) return '';
    if (/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(s)) return 'ko';
    if (/[\u3040-\u30ff]/.test(s)) return 'ja';
    if (/[\u4e00-\u9fff]/.test(s)) return 'zh';
    if (/[äöüß]/i.test(s) && /\b(der|die|das|und|nicht|ist|ich|mit|für|auf|ein|eine)\b/i.test(s)) return 'de';
    if (/[àâçéèêëîïôûùœ]/i.test(s) && /\b(le|la|les|un|une|est|dans|pour|avec|vous|nous|pas|des)\b/i.test(s)) return 'fr';
    if (/[ñáéíóú¿¡]/i.test(s) && /\b(el|la|los|las|que|por|para|con|una|es|del|pero)\b/i.test(s)) return 'es';
    return 'en';
  };

  /** Source language for an entity: posts carry an explicit language column,
   *  comments / blog intros / AI creatives are detected from their text. */
  api.srcFor = function (entityType, langHint, text) {
    if (entityType === 'post') {
      var h = norm(langHint);
      if (h) return h;
    }
    return api.detect(text) || norm(langHint) || 'en';
  };

  api.langOptionsHtml = function (selected, sourceLang) {
    var src = norm(sourceLang);
    var sel = norm(selected);
    if (!sel) sel = api.defaultLangFor(src);
    return CODES.map(function (code) {
      var l = find(code);
      var dis = src && code === src;
      return '<option value="' + esc(code) + '"' + (code === sel ? ' selected' : '') + (dis ? ' data-same-as-source="1"' : '') + '>' +
        esc(api.optLabel(code)) + '</option>';
    }).join('');
  };

  api.defaultLangFor = function (sourceLang) {
    var src = norm(sourceLang);
    var target = api.target();
    if (target && target !== src) return target;
    for (var i = 0; i < CODES.length; i++) if (CODES[i] !== src) return CODES[i];
    return 'en';
  };

  /* ------------------------------------------------------------- view state */

  api.entry = function (key) {
    return trState().views[key] || null;
  };

  api.displayTitle = function (entityType, id) {
    if (!id) return null;
    var e = trState().views[entityType + ':' + id];
    if (e && e.row && e.show && e.row.translated_title) return e.row.translated_title;
    return null;
  };

  api.displayBody = function (entityType, id) {
    if (!id) return null;
    var e = trState().views[entityType + ':' + id];
    if (e && e.row && e.show && e.row.translated_body) return e.row.translated_body;
    return null;
  };

  api.invalidate = function (entityType, id) {
    var trs = trState();
    delete trs.views[entityType + ':' + id];
    delete trs.all[entityType + ':' + id];
  };

  api.controlsHtml = function (entityType, id, srcLang, opts) {
    if (!id) return '';
    var src = norm(srcLang);
    var target = api.target();
    if (!src || src === target) return '';
    opts = opts || {};
    var key = entityType + ':' + id;
    var e = trState().views[key] || {};
    var attrs = ' data-action="translate-toggle" data-tt="' + esc(entityType) + '" data-tid="' + esc(id) + '" data-src="' + esc(src) + '"';
    var parts = [];
    var badge = '<span class="tr-badge" data-tr-badge="1">' + ico('check', 12) + '<span>' + esc(t('translate.translated', 'Translated')) + '</span></span>';
    if (e.row && e.show) {
      parts.push(badge);
      parts.push('<button type="button" class="tr-btn"' + attrs + '>' + ico('languages', 13) + '<span>' + esc(t('translate.seeOriginal', 'See original')) + '</span></button>');
      if (e.row.is_author_provided) parts.push('<span class="tr-src" data-tr-provider="author_manual">' + esc(t('translate.byAuthor', 'Author translation')) + '</span>');
      if (e.row.status === 'stale') {
        parts.push('<span class="tr-stale" data-tr-stale="1">' + ico('circle-alert', 12) + '<span>' + esc(t('translate.staleNote', 'The original was edited after this translation was registered. It updates when the author registers it again.')) + '</span></span>');
      }
    } else if (e.row && !e.show) {
      parts.push(badge);
      parts.push('<button type="button" class="tr-btn"' + attrs + '>' + ico('translate', 13) + '<span>' + esc(t('translate.seeTranslation', 'See translation')) + '</span></button>');
    } else if (e.notice) {
      parts.push('<button type="button" class="tr-btn"' + attrs + '>' + ico('translate', 13) + '<span>' + esc(t('translate.seeTranslation', 'See translation')) + '</span></button>');
      parts.push('<span class="tr-notice" data-tr-notice="' + esc(e.notice) + '" role="status">' + ico('info', 13) + '<span>' +
        esc(t('translate.notConnected', 'The translation API isn’t connected yet. Only translations registered by the author are shown.')) + '</span></span>');
    } else if (e.loading) {
      parts.push('<span class="tr-loading muted small" data-tr-loading="1">' + ico('hourglass', 13) + '<span>' + esc(t('common.loading', 'Loading…')) + '</span></span>');
    } else {
      parts.push('<button type="button" class="tr-btn"' + attrs + '>' + ico('translate', 13) + '<span>' + esc(t('translate.seeTranslation', 'See translation')) + '</span></button>');
    }
    return '<div class="tr-controls" data-tr-controls="' + esc(entityType) + '" data-tr-entity="' + esc(id) + '">' + parts.join('') + '</div>';
  };

  /** Owner-only link that opens the author translation editor sheet. */
  api.registerLink = function (entityType, id, opts) {
    if (!id) return '';
    opts = opts || {};
    var all = trState().all[entityType + ':' + id];
    var has = (opts.hasExisting != null) ? opts.hasExisting : (Array.isArray(all) && all.length > 0);
    var label = has ? t('translate.edit', 'Edit translation') : t('translate.register', 'Register translation');
    return '<button type="button" class="link-btn tr-register" data-action="tr-open-editor" data-tt="' + esc(entityType) + '" data-tid="' + esc(id) + '"' +
      ' data-src-lang="' + esc(opts.srcLang || '') + '"' + (opts.title ? ' data-src-title="' + esc(opts.title) + '"' : '') + ' data-tr-register="' + esc(entityType) + '">' +
      ico('translate', 13) + '<span>' + esc(label) + '</span></button>';
  };

  /* ------------------------------------------------------------- toggle action */

  api.toggle = async function (entityType, id, srcLang) {
    var trs = trState();
    var key = entityType + ':' + id;
    var e = trs.views[key] = trs.views[key] || {};
    if (e.loading) return;
    if (e.row) { e.show = !e.show; return; }
    e.loading = true; e.notice = null;
    try {
      var r = await st.sb.rpc('get_content_translations', { p_entity_type: entityType, p_entity_ids: [id] });
      if (r.error) throw r.error;
      var rows = (Array.isArray(r.data) ? r.data : []).filter(function (x) { return x && x.entity_id === id; });
      trs.all[key] = rows;
      var target = api.target();
      var hit = null;
      for (var i = 0; i < rows.length; i++) if (rows[i].target_lang === target) { hit = rows[i]; break; }
      if (hit) { e.row = hit; e.show = true; e.notice = null; }
      else { e.row = null; e.show = false; e.notice = 'not_connected'; }
    } catch (err) {
      e.row = null; e.show = false; e.notice = 'error';
    }
    e.loading = false;
  };

  C2.actions['translate-toggle'] = async function (el) {
    var tt = el.dataset.tt || '';
    var id = el.dataset.tid || '';
    if (!tt || !id) return;
    await api.toggle(tt, id, el.dataset.src || '');
    await C2.rerenderKeepScroll();
  };

  /* ------------------------------------------------------------- editor sheet */

  function editorEl() {
    var root = document.getElementById('translate-editor-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'translate-editor-root';
      document.body.appendChild(root);
    }
    return root;
  }

  function errText(raw) {
    var s = String(raw || '');
    var l = s.toLowerCase();
    if (l.indexOf('not_owner') >= 0) return t('translate.err.notOwner', 'You can only register a translation for your own content.');
    if (l.indexOf('empty_translation') >= 0) return t('translate.err.empty', 'Please write a translated title or body first.');
    if (l.indexOf('translation_too_long') >= 0) return t('translate.err.tooLong', 'The translation is too long (title 300 / body 20,000 characters max).');
    if (l.indexOf('invalid_target_lang') >= 0) return t('translate.err.lang', 'Please choose one of the 7 supported languages.');
    if (l.indexOf('not_authenticated') >= 0) return t('translate.err.signin', 'Please sign in again.');
    if (l.indexOf('translation_entity_not_found') >= 0) return t('translate.err.notFound', 'The original content could not be found.');
    return s || t('translate.err.generic', 'Could not save the translation — please try again.');
  }

  api.editorHtml = function () {
    var ed = trState().editor;
    if (!ed) return '';
    var isComment = ed.tt === 'comment';
    var rows = ed.rows || [];
    var rowsHtml = rows.length
      ? '<div class="tr-editor-existing" data-tr-existing="' + rows.length + '"><span class="label">' + esc(t('translate.existing', 'Registered translations')) + '</span> ' +
        rows.map(function (r) {
          return '<span class="tr-lang-chip" data-tr-existing-lang="' + esc(r.target_lang) + '">' + esc(api.label(r.target_lang)) + (r.status === 'stale' ? ' · ' + esc(t('translate.staleShort', 'stale')) : '') + '</span>';
        }).join(' ') + '</div>'
      : '';
    var langSel = '<label class="field"><span class="label">' + esc(t('translate.langLabel', 'Translation language')) + '</span>' +
      '<select class="input" id="tr-editor-lang" name="tr_lang" data-change="tr-editor-lang">' + api.langOptionsHtml(ed.lang, ed.srcLang) + '</select>' +
      '<span class="help">' + esc(t('translate.langHelp', 'Choose the language this translation is written in. It is shown to readers whose target translation language is the same.')) + '</span></label>';
    var titleField = isComment ? '' : '<label class="field"><span class="label">' + esc(t('translate.titleLabel', 'Translated title')) + '</span>' +
      '<input class="input" id="tr-editor-title" name="tr_title" type="text" maxlength="300" value="' + esc(ed.title || '') + '" placeholder="' + esc(t('translate.titlePh', 'Title in the selected language')) + '" autocomplete="off"></label>';
    var bodyField = '<label class="field"><span class="label">' + (isComment ? t('translate.commentLabel', 'Translated comment') : t('translate.bodyLabel', 'Translated body')) + '</span>' +
      '<textarea class="input" id="tr-editor-body" name="tr_body" rows="6" maxlength="20000" placeholder="' + esc(isComment ? t('translate.commentPh', 'Write the comment in the selected language…') : t('translate.bodyPh', 'Write the translation in the selected language…')) + '">' + esc(ed.body || '') + '</textarea></label>';
    return '<div class="sheet-backdrop tr-editor-backdrop" data-action="tr-editor-close" aria-hidden="true"></div>' +
      '<section class="sheet tr-editor-sheet" role="dialog" aria-modal="true" aria-labelledby="tr-editor-title-h" data-tr-editor="' + esc(ed.tt) + '" data-tr-editor-id="' + esc(ed.id) + '">' +
        '<header class="sheet-head"><h2 id="tr-editor-title-h">' + ico('translate', 18) + ' ' + esc(t('translate.editorTitle', 'Register author translation')) + '</h2>' +
          '<button type="button" class="icon-btn sheet-x" data-action="tr-editor-close" aria-label="' + esc(t('common.close', 'Close')) + '">' + ico('x', 18) + '</button></header>' +
        '<div class="sheet-body tr-editor-body">' +
          '<div class="info-box soft tr-editor-note" data-tr-editor-note="1">' + ico('info', 15) + '<span>' +
            esc(t('translate.editorNote', 'Only translations you write yourself are saved (author_manual). The translation API is not connected, so no automatic or fake translation is generated.')) + '</span></div>' +
          rowsHtml +
          (ed.loading ? '<p class="muted small">' + esc(t('common.loading', 'Loading…')) + '</p>' :
            '<form class="form tr-editor-form" data-form="tr-editor" novalidate>' + langSel + titleField + bodyField +
            '<p class="field-error" id="tr-editor-error" role="alert"' + (ed.error ? '' : ' hidden') + '>' + esc(ed.error || '') + '</p>' +
            '<div class="btn-row tr-editor-actions">' +
              '<button type="button" class="btn primary" data-action="tr-editor-save" id="tr-editor-save">' + ico('save', 15) + '<span>' + esc(t('common.save', 'Save')) + '</span></button>' +
              '<button type="button" class="btn danger-outline" data-action="tr-editor-delete" id="tr-editor-delete">' + ico('trash-2', 15) + '<span>' + esc(t('translate.delete', 'Delete translation')) + '</span></button>' +
              '<button type="button" class="btn" data-action="tr-editor-close">' + esc(t('common.cancel', 'Cancel')) + '</button>' +
            '</div></form>') +
        '</div>' +
      '</section>';
  };

  function paintEditor() {
    var root = editorEl();
    var html = api.editorHtml();
    root.innerHTML = html;
    if (html) {
      var sheet = root.querySelector('.tr-editor-sheet');
      if (sheet) { try { sheet.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }
  }

  api.openEditor = async function (opts) {
    opts = opts || {};
    if (!opts.tt || !opts.id) return;
    if (!st.session) { C2.toast(t('translate.err.signin', 'Please sign in again.'), 'danger'); return; }
    var trs = trState();
    trs.editor = {
      tt: opts.tt, id: opts.id, srcLang: norm(opts.srcLang) || '', title: '', body: '',
      lang: api.defaultLangFor(opts.srcLang), rows: [], error: null, loading: true, busy: false
    };
    paintEditor();
    try {
      var r = await st.sb.rpc('get_content_translations', { p_entity_type: opts.tt, p_entity_ids: [opts.id] });
      var rows = (!r.error && Array.isArray(r.data)) ? r.data.filter(function (x) { return x && x.entity_id === opts.id; }) : [];
      if (trs.editor && trs.editor.id === opts.id) {
        trs.editor.rows = rows;
        trState().all[opts.tt + ':' + opts.id] = rows;
        if (rows.length) {
          var target = api.target();
          var ex = null;
          for (var i = 0; i < rows.length; i++) if (rows[i].target_lang === target) { ex = rows[i]; break; }
          if (!ex) ex = rows[0];
          trs.editor.lang = ex.target_lang;
          trs.editor.title = ex.translated_title || '';
          trs.editor.body = ex.translated_body || '';
        }
        trs.editor.loading = false;
        paintEditor();
      }
    } catch (e) {
      if (trs.editor && trs.editor.id === opts.id) { trs.editor.loading = false; paintEditor(); }
    }
  };

  C2.actions['tr-open-editor'] = async function (el) {
    await api.openEditor({
      tt: el.dataset.tt, id: el.dataset.tid, srcLang: el.dataset.srcLang || '', title: el.dataset.srcTitle || ''
    });
  };

  C2.actions['tr-editor-close'] = function () {
    var trs = trState();
    trs.editor = null;
    paintEditor();
  };

  C2.actions['tr-editor-lang'] = function (el) {
    var trs = trState();
    if (trs.editor) trs.editor.lang = norm(el.value);
    // Prefill from an existing translation in the chosen language, if any.
    if (trs.editor && Array.isArray(trs.editor.rows)) {
      for (var i = 0; i < trs.editor.rows.length; i++) {
        if (trs.editor.rows[i].target_lang === trs.editor.lang) {
          var tEl = document.getElementById('tr-editor-title');
          var bEl = document.getElementById('tr-editor-body');
          if (tEl) tEl.value = trs.editor.rows[i].translated_title || '';
          if (bEl) bEl.value = trs.editor.rows[i].translated_body || '';
          break;
        }
      }
    }
  };

  C2.actions['tr-editor-save'] = async function (el) {
    var trs = trState();
    var ed = trs.editor;
    if (!ed || ed.busy) return;
    var langEl = document.getElementById('tr-editor-lang');
    var titleEl = document.getElementById('tr-editor-title');
    var bodyEl = document.getElementById('tr-editor-body');
    var errEl = document.getElementById('tr-editor-error');
    var lang = norm(langEl ? langEl.value : ed.lang);
    var title = titleEl ? String(titleEl.value || '').trim() : '';
    var body = bodyEl ? String(bodyEl.value || '') : '';
    e_error('');
    if (!lang) { e_error(t('translate.err.lang', 'Please choose one of the 7 supported languages.')); return; }
    if (!title && !body.trim()) { e_error(t('translate.err.empty', 'Please write a translated title or body first.')); return; }
    ed.busy = true;
    if (el) el.disabled = true;
    try {
      var args = { p_entity_type: ed.tt, p_entity_id: ed.id, p_target_lang: lang };
      if (ed.tt !== 'comment') args.p_translated_title = title;
      args.p_translated_body = body;
      var r = await st.sb.rpc('upsert_my_translation', args);
      if (r.error) throw r.error;
      ed.busy = false;
      api.invalidate(ed.tt, ed.id);
      trs.editor = null;
      paintEditor();
      C2.toast(t('translate.savedToast', 'Translation saved — readers can now use “See translation”.'));
      await C2.rerenderKeepScroll();
    } catch (err) {
      ed.busy = false;
      if (el) el.disabled = false;
      e_error(errText(err && err.message ? err.message : err));
    }
    function e_error(msg) {
      if (errEl) { errEl.textContent = msg; errEl.hidden = !msg; }
      if (trs.editor) trs.editor.error = msg;
      if (msg) C2.toast(msg, 'danger');
    }
  };

  C2.actions['tr-editor-delete'] = async function (el) {
    var trs = trState();
    var ed = trs.editor;
    if (!ed || ed.busy) return;
    var langEl = document.getElementById('tr-editor-lang');
    var lang = norm(langEl ? langEl.value : ed.lang);
    var errEl = document.getElementById('tr-editor-error');
    ed.busy = true;
    try {
      var r = await st.sb.rpc('delete_my_translation', { p_entity_type: ed.tt, p_entity_id: ed.id, p_target_lang: lang });
      if (r.error) throw r.error;
      var d = r.data || {};
      ed.busy = false;
      api.invalidate(ed.tt, ed.id);
      trs.editor = null;
      paintEditor();
      C2.toast(d.deleted ? t('translate.deletedToast', 'Translation deleted.') : t('translate.noneToDelete', 'There was no translation in that language to delete.'));
      await C2.rerenderKeepScroll();
    } catch (err) {
      ed.busy = false;
      var msg = errText(err && err.message ? err.message : err);
      if (errEl) { errEl.textContent = msg; errEl.hidden = false; }
      C2.toast(msg, 'danger');
    }
  };

  /* ------------------------------------------------------------- settings panel */

  api.targetPanelHtml = function () {
    var target = api.target();
    var rows = CODES.map(function (code) {
      var on = code === target;
      var l = find(code);
      return '<div class="sheet-row tr-lang-row" data-translation-lang-row="' + esc(code) + '">' +
        '<span class="tr-lang-name"><strong>' + esc(isKo() ? l.ko : l.en) + '</strong> <span class="muted small">' + esc(l.native) + '</span></span>' +
        '<span class="lang-row-actions">' + (on ? C2.badge(t('common.active', 'Active'), 'ok') : '') +
          '<button type="button" class="btn small' + (on ? '' : ' primary') + '" data-action="set-translation-lang" data-lang="' + esc(code) + '" aria-pressed="' + on + '">' +
            esc(on ? t('translate.selected', 'Selected') : t('translate.use', 'Use {lang}', { lang: api.label(code) })) + '</button></span></div>';
    }).join('');
    return '<div class="tr-target-panel" data-tr-target-panel="1">' +
      '<p class="help">' + esc(t('translate.targetSub', 'Language to translate other-language posts, comments, blog intros and AI public posts into. It is separate from the display language.')) + '</p>' +
      '<div class="sheet-list tr-lang-list" role="radiogroup" aria-label="' + esc(t('translate.targetTitle', 'Target Translation Language')) + '" data-translation-lang-list="1">' + rows + '</div>' +
      '<div class="info-box soft tr-api-note" data-translation-api-status="not_connected">' + ico('info', 16) + '<span>' +
        esc(t('translate.targetNote', 'The translation API isn’t connected yet — only translations the author registered themselves are shown. No automatic or fake translations are generated.')) + '</span></div>' +
    '</div>';
  };

  C2.actions['set-translation-lang'] = async function (el) {
    var code = norm(el.dataset.lang);
    if (!code) return;
    await api.setTarget(code);
    C2.toast(t('translate.targetSaved', 'Translation language saved: {lang}', { lang: api.label(code) }));
    await C2.rerenderKeepScroll();
  };

  C2.translate = api;
})();
