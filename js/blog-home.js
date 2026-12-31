/* =============================================================================
 * Crevia 2.0 — My Blog home: profile card helpers + 3 management panels
 * -----------------------------------------------------------------------------
 * Panels opened from the Blog Management card (directly below the Profile Card):
 *   · Edit Home        (owner only) — blog name · intro · bio · 3 default bee
 *                        avatars / custom upload / delete → default bee · cover ·
 *                        theme background + accent · default view mode (list /
 *                        feed / album) · live preview · Save (persists to DB).
 *   · Manage Categories (owner only) — add · rename · delete (posts move to the
 *                        default category) · reorder (up/down) · post counts ·
 *                        visibility (public | friends | private) · rec_topic.
 *   · Share Blog        (owner AND visitors) — unique URL · copy link ·
 *                        native share (navigator.share) · pure-JS SVG QR code.
 *
 * Zero paid APIs, zero external QR calls — everything runs client-side ($0).
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }
  function ico(name, size) { return C2.icon(name, size || 18); }

  var BG_PRESETS = ['mint', 'cream', 'sky', 'lavender'];
  var ACCENT_PRESETS = ['mint', 'teal', 'sage', 'slate'];
  var COVER_PRESETS = ['auto', 'mint', 'honey', 'sky', 'lavender', 'dusk'];
  var VIEW_MODES = ['list', 'feed', 'album'];
  var VISIBILITIES = ['public', 'friends', 'private'];

  function bgLabel(v) { return t('blog.bg.' + v, v.charAt(0).toUpperCase() + v.slice(1)); }
  function accentLabel(v) { return t('blog.accent.' + v, v.charAt(0).toUpperCase() + v.slice(1)); }
  function viewLabel(v) { return t('blog.view.' + v, v === 'list' ? 'List' : (v === 'album' ? 'Album' : 'Feed')); }
  function visLabel(v) {
    return v === 'friends' ? t('blog.vis.friends', 'Friends only')
      : v === 'private' ? t('blog.vis.private', 'Private')
      : t('blog.vis.public', 'Public');
  }
  function visKind(v) { return v === 'friends' ? 'warn' : (v === 'private' ? 'neutral' : 'ok'); }
  function viewIcon(v) { return v === 'list' ? 'list' : (v === 'album' ? 'layout-grid' : 'rows-3'); }

  function topicCodes() {
    return (C2.friends && C2.friends.CATEGORIES) ? C2.friends.CATEGORIES : ['daily_life', 'development', 'novel', 'art', 'game', 'free_talk', 'other'];
  }
  function topicLabel(code) {
    return (C2.friends && C2.friends.categoryLabel) ? C2.friends.categoryLabel(code) : String(code || '');
  }

  var api = {};

  /* ------------------------------------------------------------ shared html */

  api.coverGradientClass = function (coverUrl, bg) {
    var m = /^preset:(mint|honey|sky|lavender|dusk)$/.exec(String(coverUrl || ''));
    if (m) return 'cover-preset-' + m[1];
    return 'cover-theme-' + (BG_PRESETS.indexOf(bg) >= 0 ? bg : 'mint');
  };

  api.coverHtml = function (coverUrl, bg) {
    var u = coverUrl ? C2.safeUrl(coverUrl) : null;
    if (u) {
      return '<div class="blog-cover public-cover cover-img-wrap" data-cover-wrap="1">' +
        '<img class="cover-img" src="' + esc(u) + '" alt="" data-cover-img="1" data-cover-bg="' + esc(BG_PRESETS.indexOf(bg) >= 0 ? bg : 'mint') + '"></div>';
    }
    return '<div class="blog-cover public-cover ' + api.coverGradientClass(coverUrl, bg) + '" aria-hidden="true"></div>';
  };

  function postParts(po) {
    var cat = po.category ? '<span class="topic-chip topic-category" data-category="' + esc(po.category) + '">' + esc(topicLabel(po.category)) + '</span>' : '';
    var tags = (po.tags || []).slice(0, 4).map(function (tg) { return '<span class="topic-chip topic-tag" data-tag="' + esc(tg) + '">#' + esc(tg) + '</span>'; }).join(' ');
    var vis = po.visibility === 'friends' ? '<span class="vis-chip" data-visibility-chip="friends">' + ico('users', 16) + '<span>' + esc(t('feed.visibility.friends', 'Friends only')) + '</span></span>' : '';
    return { cat: cat, tags: tags, vis: vis };
  }

  function trSrcForPost(po) {
    if (!C2.translate) return '';
    return C2.translate.srcFor('post', po.language, (po.title || '') + ' ' + (po.excerpt || ''));
  }
  function trTitleFor(po, fallback) {
    var tr = C2.translate ? C2.translate.displayTitle('post', po.id) : null;
    return tr != null ? tr : (fallback != null ? fallback : (po.title || ''));
  }
  api.postCardHtml = function (po, opts) {
    opts = opts || {};
    var p = postParts(po);
    var when = esc(C2.fmtDate(po.published_at || po.created_at, false));
    var handle = opts.handle || '';
    var href = '#/u/' + encodeURIComponent(handle) + (po.id ? ('?post=' + encodeURIComponent(po.id)) : '');
    var pinnedBadge = po.is_pinned
      ? '<span class="pin-chip" data-pin-chip="1">' + ico('pin', 16) + '<span>' + esc(t('pin.pinned', 'Pinned')) + '</span></span>'
      : '';
    var ownerTools = (C2.composer && C2.composer.pinControlsHtml) ? C2.composer.pinControlsHtml(po, opts) : '';
    var pollHtml = (C2.composer && C2.composer.pollHtml) ? C2.composer.pollHtml(po, opts) : '';
    var commentsHtml = (C2.composer && C2.composer.commentsHtml) ? C2.composer.commentsHtml(po, opts) : '';
    var bookmarkBtn = '';
    if (opts.canBookmark && po.id) {
      var saved = !!(C2.state.bookmarkMap && C2.state.bookmarkMap[po.id]);
      bookmarkBtn = '<button type="button" class="btn small bookmark-btn' + (saved ? ' is-saved' : '') + '" data-action="bookmark-toggle" data-post-id="' + esc(po.id) + '" data-saved="' + (saved ? 'true' : 'false') + '" aria-pressed="' + saved + '" aria-label="' + esc(t('bookmarks.btn.save', 'Save')) + '">' + ico('bookmark', 16) + '<span>' + esc(saved ? t('bookmarks.btn.saved', 'Saved') : t('bookmarks.btn.save', 'Save')) + '</span></button>';
    }
    // Content translation: see translation / see original / honest not-connected notice.
    var trSrc = trSrcForPost(po);
    var trTitle = trTitleFor(po, po.title || '');
    var trBody = C2.translate ? C2.translate.displayBody('post', po.id) : null;
    var shownExcerpt = po.excerpt ? (trBody != null ? String(trBody).slice(0, 240) : po.excerpt) : '';
    var trControls = C2.translate ? C2.translate.controlsHtml('post', po.id, trSrc) : '';
    var trRegister = (C2.translate && opts.isOwner) ? C2.translate.registerLink('post', po.id, { srcLang: trSrc, title: po.title || '' }) : '';
    var trRow = (trControls || trRegister) ? '<div class="post-tr-row">' + trControls + trRegister + '</div>' : '';
    return '<article class="card blog-feed-card' + (po.is_pinned ? ' is-pinned' : '') + '" data-post-card="1" data-post-id="' + esc(po.id) + '" data-category-id="' + esc(po.category_id || '') + '" data-pinned="' + (po.is_pinned ? 'true' : 'false') + '" data-visibility="' + esc(po.visibility || 'public') + '">' +
      '<div class="blog-feed-head"><h3><a class="post-title-link" href="' + href + '">' + esc(trTitle) + '</a></h3>' + pinnedBadge + p.vis + bookmarkBtn + ownerTools + '</div>' +
      (shownExcerpt ? '<p class="post-excerpt">' + esc(shownExcerpt) + '</p>' : '') +
      '<div class="post-tax">' + p.cat + (p.tags ? ' ' + p.tags : '') + '</div>' +
      trRow +
      '<p class="post-meta">' + when + '</p>' +
      pollHtml + commentsHtml +
      '</article>';
  };

  api.postsHtml = function (posts, mode, opts) {
    opts = opts || {};
    var m = VIEW_MODES.indexOf(mode) >= 0 ? mode : 'feed';
    var list = posts || [];
    if (!list.length) {
      return '<section class="card blog-posts-empty" data-blog-posts="1" data-view-mode="' + m + '">' +
        '<div class="empty-ico" aria-hidden="true">' + ico('file-text', 20) + '</div>' +
        '<p class="empty">' + esc(t('blog.posts.empty', 'No posts published yet.')) + '</p></section>';
    }
    var rows = list.map(function (po, idx) {
      var p = postParts(po);
      var when = esc(C2.fmtDate(po.published_at || po.created_at, false));
      if (m === 'list') {
        return '<article class="post-row" data-post-row="1" data-post-id="' + esc(po.id) + '" data-category-id="' + esc(po.category_id || '') + '">' +
          '<div class="post-row-main"><h3 class="post-row-title">' + esc(trTitleFor(po, po.title || '')) + '</h3>' +
            '<p class="post-row-meta">' + when + ' · ' + p.cat + ' ' + p.vis + '</p></div>' +
          '<span class="post-row-chev" aria-hidden="true">' + ico('chevron-right', 16) + '</span></article>';
      }
      if (m === 'album') {
        var g = ['a', 'b', 'c', 'd'][idx % 4];
        return '<article class="album-cell album-grad-' + g + '" data-post-card="1" data-post-id="' + esc(po.id) + '" data-category-id="' + esc(po.category_id || '') + '">' +
          '<span class="album-ico" aria-hidden="true">' + ico('file-text', 18) + '</span>' +
          '<span class="album-title">' + esc(trTitleFor(po, po.title || '')) + '</span>' +
          '<span class="album-date">' + when + '</span></article>';
      }
      return api.postCardHtml(po, opts);
    }).join('');
    var inner = m === 'list' ? '<div class="card post-list-card">' + rows + '</div>'
      : (m === 'album' ? '<div class="blog-album-grid">' + rows + '</div>' : '<div class="blog-feed-grid">' + rows + '</div>');
    return '<section class="blog-posts-view view-' + m + '" data-blog-posts="1" data-view-mode="' + m + '" aria-label="' + esc(t('blog.posts.title', 'Posts')) + '">' +
      '<div class="blog-posts-head"><h2>' + esc(t('blog.posts.title', 'Posts')) + ' <span class="count-pill">' + list.length + '</span></h2>' +
      '<span class="view-mode-chip" data-view-mode-chip="1">' + ico(viewIcon(m), 14) + '<span>' + esc(viewLabel(m)) + '</span></span></div>' +
      inner + '</section>';
  };

  /* --------------------------------------------------------------- state */

  api.shareUrl = function (handle) {
    var h = handle != null ? handle : (C2.parseRoute().parts[1] || '');
    return C2.appBase() + '#/u/' + encodeURIComponent(String(h || '').trim().toLowerCase());
  };

  function initialDraft() {
    var p = st.profile || {};
    var b = st.blog || {};
    return {
      blog_name: b.name || '',
      intro: b.tagline || '',
      bio: p.bio || '',
      default_avatar_key: C2.avatars ? C2.avatars.normalize(p.default_avatar_key) : 'bee-mint',
      avatar_url: p.avatar_url || '',
      avatar_preview: '',
      cover_url: b.cover_url || '',
      theme_bg: BG_PRESETS.indexOf(b.theme_bg) >= 0 ? b.theme_bg : 'mint',
      theme_accent: ACCENT_PRESETS.indexOf(b.theme_accent) >= 0 ? b.theme_accent : 'mint',
      default_view_mode: VIEW_MODES.indexOf(b.default_view_mode) >= 0 ? b.default_view_mode : 'feed'
    };
  }

  api.open = function (kind) {
    var d = st.blogData || {};
    if (kind !== 'edit-home' && kind !== 'categories' && kind !== 'share') return false;
    if ((kind === 'edit-home' || kind === 'categories') && !d.isOwner) return false;
    if (kind === 'edit-home') {
      st.blogPanel = { kind: 'edit-home', blogId: d.blogId || null, draft: initialDraft(), error: null, busy: false };
    } else if (kind === 'categories') {
      st.blogPanel = { kind: 'categories', blogId: d.blogId || null, editingId: null, confirmDeleteId: null, error: null, notice: null, busy: false };
    } else {
      st.blogPanel = { kind: 'share', blogId: d.blogId || null, notice: null };
    }
    api.paint();
    var sheet = document.querySelector('.blog-sheet');
    if (sheet) { try { sheet.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    return true;
  };

  api.closePanel = function () {
    st.blogPanel = null;
    api.paint();
  };

  api.paint = function () {
    var root = document.getElementById('blog-panel-root');
    if (!root) return;
    root.innerHTML = api.panelHtml();
  };

  /* ------------------------------------------------------------ panel html */

  api.panelHtml = function () {
    var panel = st.blogPanel;
    if (!panel) return '';
    var d = st.blogData || {};
    if ((panel.kind === 'edit-home' || panel.kind === 'categories') && !d.isOwner) return '';
    if (panel.blogId && d.blogId && panel.blogId !== d.blogId) return '';
    var body = '', title = '';
    if (panel.kind === 'edit-home') { title = t('blog.manage.editHome', 'Edit Home'); body = editHomeBody(panel); }
    else if (panel.kind === 'categories') { title = t('blog.manage.categories', 'Manage Categories'); body = categoriesBody(panel); }
    else if (panel.kind === 'share') { title = t('blog.manage.share', 'Share Blog'); body = shareBody(panel); }
    return '<div class="sheet-backdrop blog-sheet-backdrop" data-action="blog-panel-close" aria-hidden="true"></div>' +
      '<section class="sheet blog-sheet blog-sheet-' + esc(panel.kind) + '" role="dialog" aria-modal="true" aria-labelledby="blog-sheet-title" tabindex="-1" data-blog-panel="' + esc(panel.kind) + '">' +
        '<header class="sheet-head"><h2 id="blog-sheet-title">' + esc(title) + '</h2>' +
          '<button type="button" class="icon-btn sheet-x" data-action="blog-panel-close" aria-label="' + esc(t('common.close', 'Close')) + '">' + ico('x', 18) + '</button></header>' +
        '<div class="sheet-body">' + body + '</div>' +
      '</section>';
  };

  /* ------------------------------------------------------------ Edit Home */

  function editHomeBody(panel) {
    var d = panel.draft;
    var avatarChoices = C2.avatars ? C2.avatars.pickerHtml(d.default_avatar_key, { label: t('blog.avatar.label', 'Default avatar') }) : '';
    function coverPresetLabel(p) {
      if (p === 'auto') return t('blog.cover.auto', 'Auto');
      var fallback = p.charAt(0).toUpperCase() + p.slice(1);
      return t('blog.cover.' + p, fallback);
    }
    var coverBtns = COVER_PRESETS.map(function (p) {
      var val = p === 'auto' ? '' : ('preset:' + p);
      var on = (d.cover_url || '') === val;
      return '<button type="button" class="cover-swatch cover-swatch-' + esc(p) + (on ? ' is-selected' : '') + '" role="radio" aria-checked="' + on + '" data-action="blog-pick-cover" data-cover-preset="' + esc(p) + '" title="' + esc(coverPresetLabel(p)) + '">' +
        '<span class="cover-swatch-dot" aria-hidden="true"></span><span class="cover-swatch-label">' + esc(coverPresetLabel(p)) + '</span></button>';
    }).join('');
    var bgBtns = BG_PRESETS.map(function (b) {
      var on = d.theme_bg === b;
      return '<button type="button" class="theme-swatch theme-swatch-' + esc(b) + (on ? ' is-selected' : '') + '" role="radio" aria-checked="' + on + '" data-action="blog-pick-bg" data-bg="' + esc(b) + '">' +
        '<span class="theme-swatch-dot" aria-hidden="true"></span><span class="theme-swatch-label">' + esc(bgLabel(b)) + '</span></button>';
    }).join('');
    var accentBtns = ACCENT_PRESETS.map(function (a) {
      var on = d.theme_accent === a;
      return '<button type="button" class="accent-swatch accent-swatch-' + esc(a) + (on ? ' is-selected' : '') + '" role="radio" aria-checked="' + on + '" data-action="blog-pick-accent" data-accent="' + esc(a) + '">' +
        '<span class="accent-swatch-dot" aria-hidden="true"></span><span class="accent-swatch-label">' + esc(accentLabel(a)) + '</span></button>';
    }).join('');
    var modeBtns = VIEW_MODES.map(function (m) {
      var on = d.default_view_mode === m;
      return '<button type="button" class="seg-btn' + (on ? ' active' : '') + '" role="radio" aria-checked="' + on + '" data-action="blog-pick-view" data-view-mode="' + esc(m) + '" data-view-choice="' + esc(m) + '">' +
        ico(viewIcon(m), 16) + '<span>' + esc(viewLabel(m)) + '</span></button>';
    }).join('');
    var hasCustom = !!(d.avatar_url || d.avatar_preview);
    var avatarStateText = d.avatar_preview && !d.avatar_url
      ? t('blog.avatar.previewUploading', 'Preview ready — uploading…')
      : (hasCustom ? t('blog.avatar.currentCustom', 'Custom avatar in use') : t('blog.avatar.currentDefault', 'Using a default honeybee'));

    return '<form class="form blog-edit-form" data-form="blog-edit-home" novalidate>' +
      '<div class="edit-home-grid">' +
        '<div class="edit-home-fields">' +
          '<label class="field"><span class="label">' + esc(t('blog.edit.blogName', 'Blog name')) + '</span>' +
            '<input class="input" id="edit-blog-name" name="blog_name" type="text" maxlength="80" required value="' + esc(d.blog_name) + '" data-input="blog-edit-input" data-field="blog_name"></label>' +
          '<label class="field"><span class="label">' + esc(t('blog.edit.intro', 'Intro / tagline')) + ' <span class="muted">(160)</span></span>' +
            '<input class="input" id="edit-intro" name="intro" type="text" maxlength="160" value="' + esc(d.intro) + '" data-input="blog-edit-input" data-field="intro" placeholder="' + esc(t('blog.edit.introPh', 'A short line under your blog name')) + '"></label>' +
          '<label class="field"><span class="label">' + esc(t('blog.edit.bio', 'Bio')) + ' <span class="muted">(500)</span></span>' +
            '<textarea class="input" id="edit-bio" name="bio" rows="2" maxlength="500" data-input="blog-edit-input" data-field="bio" placeholder="' + esc(t('blog.edit.bioPh', 'A sentence about you')) + '">' + esc(d.bio) + '</textarea></label>' +

          '<fieldset class="blog-edit-section"><legend>' + esc(t('blog.edit.avatarSection', 'Avatar')) + '</legend>' +
            avatarChoices +
            '<div class="avatar-custom-row">' +
              '<label class="btn small upload-btn file-btn-wrap" for="blog-avatar-file">' + ico('upload', 16) + '<span>' + esc(t('blog.avatar.chooseFile', 'Choose image')) + '</span>' +
                '<input class="file-input-overlay" id="blog-avatar-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-change="blog-avatar-file" aria-label="' + esc(t('blog.avatar.chooseFile', 'Choose image')) + '"></label>' +
              '<span class="avatar-file-name' + (hasCustom ? ' has-file' : '') + '" id="edit-avatar-file-name" data-edit-file-name="1" data-edit-file-state="' + (hasCustom ? 'file' : 'none') + '">' + esc(hasCustom ? t('blog.avatar.currentCustom', 'Custom avatar in use') : t('blog.avatar.fileNone', 'No file selected')) + '</span>' +
              '<span class="avatar-custom-state" data-custom-avatar-state="' + (hasCustom ? 'custom' : 'default') + '">' + esc(avatarStateText) + '</span>' +
              (hasCustom ? '<button type="button" class="btn small danger-outline" data-action="blog-remove-avatar" id="blog-remove-avatar-btn">' + ico('trash-2', 16) + '<span>' + esc(t('blog.avatar.remove', 'Delete custom avatar')) + '</span></button>' : '') +
            '</div>' +
            '<label class="field"><span class="label">' + esc(t('blog.avatar.urlLabel', 'Avatar image URL (https://…)')) + '</span>' +
              '<input class="input" id="edit-avatar-url" name="avatar_url" type="url" maxlength="500" value="' + esc(d.avatar_url) + '" data-input="blog-edit-input" data-field="avatar_url" placeholder="' + esc(t('blog.avatar.urlPh', 'Paste an https:// image URL')) + '" autocomplete="off" inputmode="url"></label>' +
            '<p class="help">' + esc(t('blog.avatar.fileOrUrl', 'Choosing a file uploads it and replaces the URL; typing a URL replaces the file.')) + '</p>' +
            '<p class="help">' + esc(t('blog.avatar.help', 'The 3 honeybee avatars are built in and use 0 bytes of storage. A custom upload wins; deleting it — or a broken image — restores your honeybee.')) + '</p>' +
            '<p class="help" id="edit-home-msg" role="status"></p>' +
          '</fieldset>' +

          '<fieldset class="blog-edit-section"><legend>' + esc(t('blog.edit.coverSection', 'Cover')) + '</legend>' +
            '<div class="cover-swatch-row" role="radiogroup" aria-label="' + esc(t('blog.edit.coverSection', 'Cover')) + '">' + coverBtns + '</div>' +
            '<label class="field"><span class="label">' + esc(t('blog.edit.coverUrl', 'Cover image URL (https://…)')) + '</span>' +
              '<input class="input" id="edit-cover-url" name="cover_url" type="url" maxlength="500" value="' + esc(d.cover_url) + '" data-input="blog-edit-input" data-field="cover_url" placeholder="' + esc(t('blog.edit.coverUrlPh', 'Leave empty for the theme gradient')) + '"></label>' +
          '</fieldset>' +

          '<fieldset class="blog-edit-section"><legend>' + esc(t('blog.edit.bgSection', 'Background')) + '</legend>' +
            '<div class="theme-swatch-row" role="radiogroup" aria-label="' + esc(t('blog.edit.bgSection', 'Background')) + '">' + bgBtns + '</div></fieldset>' +

          '<fieldset class="blog-edit-section"><legend>' + esc(t('blog.edit.accentSection', 'Accent')) + '</legend>' +
            '<div class="theme-swatch-row" role="radiogroup" aria-label="' + esc(t('blog.edit.accentSection', 'Accent')) + '">' + accentBtns + '</div></fieldset>' +

          '<fieldset class="blog-edit-section"><legend>' + esc(t('blog.edit.viewSection', 'Default post view')) + '</legend>' +
            '<div class="seg-control view-mode-seg" role="radiogroup" aria-label="' + esc(t('blog.edit.viewSection', 'Default post view')) + '">' + modeBtns + '</div></fieldset>' +
        '</div>' +
        '<aside class="edit-home-preview" aria-label="' + esc(t('blog.edit.preview', 'Live preview')) + '">' +
          '<p class="eyebrow">' + esc(t('blog.edit.preview', 'Live preview')) + '</p>' +
          '<div id="edit-home-live" data-edit-live="1">' + previewHtml(d) + '</div>' +
        '</aside>' +
      '</div>' +
      '<p class="field-error" id="edit-home-error" role="alert" hidden></p>' +
      '<div class="btn-row"><button class="btn primary" type="submit" id="edit-home-save">' + esc(t('common.save', 'Save')) + '</button>' +
      '<button class="btn" type="button" data-action="blog-panel-close">' + esc(t('common.cancel', 'Cancel')) + '</button>' +
      '<span class="help">' + esc(t('blog.edit.saveNote', 'Saved to your blog immediately — reload to confirm.')) + '</span></div>' +
    '</form>';
  }

  function previewHtml(d) {
    var p = st.profile || {};
    var stats = (st.blogData && st.blogData.stats) || {};
    var posts = (st.blogData && st.blogData.posts) || [];
    var profPreview = {
      display_name: p.display_name, handle: p.handle, country_code: p.country_code, country_status: p.country_status,
      avatar_url: C2.strictHttpUrl(d.avatar_url) || null, default_avatar_key: d.default_avatar_key
    };
    var previewAvatarHtml;
    if (d.avatar_preview) {
      previewAvatarHtml = '<span class="avatar avatar-resolved avatar-custom avatar-lg" data-avatar-kind="custom" data-avatar-key="' + esc(d.default_avatar_key || 'bee-mint') + '"><img src="' + esc(d.avatar_preview) + '" alt="" data-edit-preview-img="file"></span>';
    } else {
      previewAvatarHtml = C2.avatarHtml(profPreview, 'avatar-lg');
      if (d.avatar_url && C2.strictHttpUrl(d.avatar_url)) {
        var beeFb = (C2.avatars && C2.avatars.urlFor) ? C2.avatars.urlFor(d.default_avatar_key) : 'assets/avatars/bee-mint.svg';
        previewAvatarHtml = previewAvatarHtml.replace('data-avatar-img="1"', 'data-avatar-img="1" data-edit-url-img="1" data-edit-bee="' + esc(beeFb) + '"');
      }
    }
    var bg = BG_PRESETS.indexOf(d.theme_bg) >= 0 ? d.theme_bg : 'mint';
    var accent = ACCENT_PRESETS.indexOf(d.theme_accent) >= 0 ? d.theme_accent : 'mint';
    var mode = VIEW_MODES.indexOf(d.default_view_mode) >= 0 ? d.default_view_mode : 'feed';
    var mini = posts.slice(0, 2);
    var miniHtml;
    if (!mini.length) {
      miniHtml = '<p class="empty preview-empty">' + esc(t('blog.posts.empty', 'No posts published yet.')) + '</p>';
    } else if (mode === 'album') {
      miniHtml = '<div class="blog-album-grid">' + mini.map(function (po, i) {
        return '<div class="album-cell album-grad-' + ['a', 'b'][i % 2] + '"><span class="album-title">' + esc(po.title || '') + '</span></div>';
      }).join('') + '</div>';
    } else if (mode === 'list') {
      miniHtml = '<div class="card post-list-card">' + mini.map(function (po) {
        return '<div class="post-row"><div class="post-row-main"><h3 class="post-row-title">' + esc(po.title || '') + '</h3>' +
          '<p class="post-row-meta">' + esc(C2.fmtDate(po.published_at || po.created_at, false)) + '</p></div><span class="post-row-chev">' + ico('chevron-right', 16) + '</span></div>';
      }).join('') + '</div>';
    } else {
      miniHtml = '<div class="blog-feed-grid">' + mini.map(function (po) {
        return '<div class="card blog-feed-card"><h3>' + esc(po.title || '') + '</h3>' + (po.excerpt ? '<p class="post-excerpt">' + esc(po.excerpt) + '</p>' : '') + '</div>';
      }).join('') + '</div>';
    }
    var coverSrc = d.cover_url ? C2.strictHttpUrl(d.cover_url) : null;
    var cover = coverSrc
      ? '<div class="blog-cover public-cover cover-img-wrap"><img class="cover-img" src="' + esc(coverSrc) + '" alt="" data-cover-img="1" data-cover-bg="' + esc(bg) + '"></div>'
      : '<div class="blog-cover public-cover ' + api.coverGradientClass(d.cover_url, bg) + '" aria-hidden="true"></div>';
    return '<div class="edit-preview-frame blog-page blog-bg-' + bg + ' blog-accent-' + accent + '" data-edit-preview-frame="1" data-preview-bg="' + bg + '" data-preview-accent="' + accent + '" data-preview-view="' + mode + '">' +
      '<div class="card public-card profile-card preview-card">' +
        cover +
        '<div class="public-body profile-body">' +
          '<div class="profile-top">' + previewAvatarHtml +
            '<div class="profile-id">' +
              '<div class="title-row"><h1 class="preview-h1">' + esc(p.display_name || p.handle || '') + '</h1>' + (C2.country ? ' ' + C2.country.badge(p, { size: 'sm' }) : '') + '<span class="handle-pill">»' + esc(p.handle || '') + '</span></div>' +
              '<h2 class="profile-blog-name" data-preview-blog-name="1">' + esc(d.blog_name || t('blog.edit.untitled', 'Your blog')) + '</h2>' +
              (d.intro ? '<p class="tagline profile-intro" data-preview-intro="1">' + esc(d.intro) + '</p>' : '') +
              (d.bio ? '<p class="bio-line profile-bio" data-preview-bio="1">' + esc(d.bio) + '</p>' : '') +
            '</div></div>' +
          '<div class="profile-stats">' +
            '<div class="pstat"><strong class="pstat-num">' + esc(stats.today_visitors || 0) + '</strong><span class="pstat-label">' + esc(t('blog.stat.todayVisitors', "Today's visitors")) + '</span></div>' +
            '<div class="pstat"><strong class="pstat-num">' + esc(stats.total_visitors || 0) + '</strong><span class="pstat-label">' + esc(t('blog.stat.totalVisitors', 'Total visitors')) + '</span></div>' +
            '<div class="pstat"><strong class="pstat-num">' + esc(stats.friends_count || 0) + '</strong><span class="pstat-label">' + esc(t('blog.stat.friends', 'Friends')) + '</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="card blog-manage-card preview-manage"><div class="mng-list">' +
        '<div class="mng-row mng-row-static"><span class="mng-ico" aria-hidden="true">' + ico('pen-line', 16) + '</span><span class="mng-text"><span class="mng-label">' + esc(t('blog.manage.editHome', 'Edit Home')) + '</span></span><span class="mng-chev">' + ico('chevron-right', 16) + '</span></div>' +
        '<div class="mng-row mng-row-static"><span class="mng-ico" aria-hidden="true">' + ico('folder', 16) + '</span><span class="mng-text"><span class="mng-label">' + esc(t('blog.manage.categories', 'Manage Categories')) + '</span></span><span class="mng-chev">' + ico('chevron-right', 16) + '</span></div>' +
        '<div class="mng-row mng-row-static"><span class="mng-ico" aria-hidden="true">' + ico('share-2', 16) + '</span><span class="mng-text"><span class="mng-label">' + esc(t('blog.manage.share', 'Share Blog')) + '</span></span><span class="mng-chev">' + ico('chevron-right', 16) + '</span></div>' +
      '</div></div>' +
      '<div class="blog-posts-view view-' + mode + ' preview-posts" data-preview-posts="' + mode + '">' +
        '<div class="blog-posts-head"><h2>' + esc(t('blog.posts.title', 'Posts')) + '</h2><span class="view-mode-chip">' + ico(viewIcon(mode), 13) + '<span>' + esc(viewLabel(mode)) + '</span></span></div>' +
        miniHtml +
      '</div>' +
    '</div>';
  }

  api.refreshEditPreview = function () {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'edit-home') return;
    var box = document.getElementById('edit-home-live');
    if (box) box.innerHTML = previewHtml(panel.draft);
  };

  /* --------------------------------------------------------- Categories */

  function recTopicOptions(selected) {
    var sel = selected || '';
    var opts = ['<option value=""' + (sel === '' ? ' selected' : '') + '>' + esc(t('blog.cat.recNone', 'None')) + '</option>'];
    topicCodes().forEach(function (code) {
      opts.push('<option value="' + esc(code) + '"' + (sel === code ? ' selected' : '') + '>' + esc(topicLabel(code)) + ' (' + esc(code) + ')</option>');
    });
    return opts.join('');
  }

  function visOptions(selected) {
    return VISIBILITIES.map(function (v) {
      return '<option value="' + v + '"' + (selected === v ? ' selected' : '') + '>' + esc(visLabel(v)) + '</option>';
    }).join('');
  }

  function categoriesBody(panel) {
    var d = st.blogData || {};
    var cats = d.categories || [];
    var counts = (d.postCounts && d.postCounts.byCat) || {};
    var totalPosts = (d.postCounts && d.postCounts.all) || 0;
    var rows = cats.map(function (c, i) {
      var cnt = counts[c.id] || 0;
      var editing = panel.editingId === c.id;
      var confirming = panel.confirmDeleteId === c.id;
      var head = editing
        ? '<form class="form cat-edit-form" data-form="blog-cat-edit" novalidate>' +
            '<input type="hidden" name="category_id" value="' + esc(c.id) + '">' +
            '<div class="field-row cat-edit-row">' +
              '<label class="field grow"><span class="label">' + esc(t('blog.cat.name', 'Name')) + '</span>' +
                '<input class="input" name="name" type="text" maxlength="40" required value="' + esc(C2.catName ? C2.catName(c) : c.name) + '"></label>' +
              '<label class="field"><span class="label">' + esc(t('blog.cat.visibility', 'Visibility')) + '</span>' +
                '<select class="input" name="visibility">' + visOptions(c.visibility) + '</select></label>' +
              '<label class="field"><span class="label">' + esc(t('blog.cat.recTopic', 'Rec topic')) + '</span>' +
                '<select class="input" name="rec_topic">' + recTopicOptions(c.rec_topic || '') + '</select></label>' +
            '</div>' +
            '<div class="btn-row"><button class="btn small primary" type="submit">' + esc(t('common.save', 'Save')) + '</button>' +
            '<button class="btn small" type="button" data-action="blog-cat-edit-cancel">' + esc(t('common.cancel', 'Cancel')) + '</button></div>' +
          '</form>'
        : '<div class="cat-row-main">' +
            '<span class="cat-order" aria-hidden="true">' + (i + 1) + '</span>' +
            '<div class="cat-info">' +
              '<span class="cat-name-row"><strong class="cat-name">' + esc(C2.catName ? C2.catName(c) : c.name) + '</strong>' +
              (c.is_default ? ' ' + C2.badge(t('blog.cat.default', 'Default'), 'info') : '') + ' ' +
              C2.badge(visLabel(c.visibility), visKind(c.visibility)) +
              (c.rec_topic ? ' <span class="topic-chip topic-category" data-rec-topic="' + esc(c.rec_topic) + '">' + esc(t('blog.cat.recTopicShort', 'Topic')) + ': ' + esc(topicLabel(c.rec_topic)) + '</span>' : '') +
              '</span>' +
              '<span class="cat-meta muted small" data-cat-count="' + cnt + '">' + esc(t('blog.cat.postCount', '{n} posts', { n: cnt })) + '</span>' +
            '</div>' +
            '<div class="cat-actions">' +
              '<button type="button" class="icon-btn cat-btn" data-action="blog-cat-move" data-dir="up" data-id="' + esc(c.id) + '" aria-label="' + esc(t('blog.cat.moveUp', 'Move up')) + '" title="' + esc(t('blog.cat.moveUp', 'Move up')) + '"' + (i === 0 ? ' disabled' : '') + '>' + ico('chevron-up', 16) + '</button>' +
              '<button type="button" class="icon-btn cat-btn" data-action="blog-cat-move" data-dir="down" data-id="' + esc(c.id) + '" aria-label="' + esc(t('blog.cat.moveDown', 'Move down')) + '" title="' + esc(t('blog.cat.moveDown', 'Move down')) + '"' + (i === cats.length - 1 ? ' disabled' : '') + '>' + ico('chevron-down', 16) + '</button>' +
              '<button type="button" class="icon-btn cat-btn" data-action="blog-cat-edit" data-id="' + esc(c.id) + '" aria-label="' + esc(t('blog.cat.edit', 'Edit')) + '" title="' + esc(t('blog.cat.edit', 'Edit')) + '">' + ico('pencil', 16) + '</button>' +
              (c.is_default ? '' : '<button type="button" class="icon-btn cat-btn cat-btn-danger" data-action="blog-cat-delete" data-id="' + esc(c.id) + '" aria-label="' + esc(t('blog.cat.delete', 'Delete')) + '" title="' + esc(t('blog.cat.delete', 'Delete')) + '">' + ico('trash-2', 16) + '</button>') +
            '</div>' +
          '</div>';
      var confirmBox = confirming
        ? '<div class="cat-confirm" role="alertdialog" aria-label="' + esc(t('blog.cat.deleteConfirmTitle', 'Delete category')) + '">' +
            '<p>' + esc(t('blog.cat.deleteConfirmBody', 'Delete “{name}”? {n} posts will move to the default category “All posts”.', { name: C2.catName ? C2.catName(c) : c.name, n: cnt })) + '</p>' +
            '<div class="btn-row"><button type="button" class="btn small danger" data-action="blog-cat-delete-confirm" data-id="' + esc(c.id) + '" data-cat-name="' + esc(c.name) + '">' + esc(t('blog.cat.deleteConfirmBtn', 'Delete & move posts')) + '</button>' +
            '<button type="button" class="btn small" data-action="blog-cat-delete-cancel">' + esc(t('common.cancel', 'Cancel')) + '</button></div>' +
          '</div>' : '';
      return '<div class="cat-row' + (c.is_default ? ' is-default' : '') + (editing ? ' is-editing' : '') + '" data-cat-row="1" data-category-id="' + esc(c.id) + '" data-category-name="' + esc(c.name) + '" data-category-visibility="' + esc(c.visibility) + '" data-category-topic="' + esc(c.rec_topic || '') + '" data-is-default="' + (c.is_default ? 'true' : 'false') + '" data-sort-order="' + esc(c.sort_order) + '">' +
        head + confirmBox + '</div>';
    }).join('');

    var msg = '';
    if (panel.error) msg = C2.alertHtml('danger', panel.error);
    else if (panel.notice) msg = C2.alertHtml('ok', panel.notice);

    return '<p class="help">' + esc(t('blog.cat.intro', 'Categories organize your posts. Visibility decides who can read them — Friends only and Private categories are hidden from Search and from public recommendations. A shared topic feeds content-based recommendations.')) + '</p>' +
      msg +
      '<div class="cat-list" data-cat-list="1">' + (rows || '<p class="empty">' + esc(t('blog.cat.empty', 'No categories yet.')) + '</p>') + '</div>' +
      '<p class="help cat-total">' + esc(t('blog.cat.total', '{n} posts across {m} categories', { n: totalPosts, m: cats.length })) + '</p>' +
      '<form class="form cat-add-form" data-form="blog-cat-add" novalidate>' +
        '<h3 class="h4">' + esc(t('blog.cat.addTitle', 'Add category')) + '</h3>' +
        '<div class="field-row cat-add-row">' +
          '<label class="field grow"><span class="label">' + esc(t('blog.cat.name', 'Name')) + '</span>' +
            '<input class="input" id="cat-add-name" name="name" type="text" maxlength="40" required placeholder="' + esc(t('blog.cat.namePh', 'e.g. Coffee notes')) + '"></label>' +
          '<label class="field"><span class="label">' + esc(t('blog.cat.visibility', 'Visibility')) + '</span>' +
            '<select class="input" id="cat-add-visibility" name="visibility">' + visOptions('public') + '</select></label>' +
          '<label class="field"><span class="label">' + esc(t('blog.cat.recTopic', 'Rec topic')) + '</span>' +
            '<select class="input" id="cat-add-topic" name="rec_topic">' + recTopicOptions('') + '</select></label>' +
        '</div>' +
        '<div class="btn-row"><button class="btn primary" type="submit" id="cat-add-submit">' + ico('plus', 16) + '<span>' + esc(t('blog.cat.addBtn', 'Add category')) + '</span></button>' +
        '<span class="help">' + esc(t('blog.cat.addHelp', 'Rec topic is optional — pick the shared topic this category belongs to for recommendations.')) + '</span></div>' +
      '</form>';
  }

  /* -------------------------------------------------------------- Share */

  function shareBody(panel) {
    var d = st.blogData || {};
    var handle = d.handle || (C2.parseRoute().parts[1] || '');
    var url = api.shareUrl(handle);
    var title = (st.profile && st.profile.display_name) ? st.profile.display_name + ' · Crevia' : 'Crevia';
    var canShare = (typeof navigator !== 'undefined' && typeof navigator.share === 'function');
    var qr = '';
    try { qr = window.C2QR ? window.C2QR.svg(url, { px: 200, label: t('blog.share.qrLabel', 'QR code for this blog'), cls: 'blog-qr-svg' }) : ''; }
    catch (e) { qr = '<p class="help">' + esc(t('blog.share.qrError', 'QR code could not be generated for this length.')) + '</p>'; }
    return '<p class="help">' + esc(t('blog.share.intro', 'Share your blog with anyone — the link opens your public page. The QR code is generated on your device, works offline and never calls an external service.')) + '</p>' +
      '<div class="share-url-row">' +
        '<label class="field grow"><span class="label">' + esc(t('blog.share.urlLabel', 'Blog URL')) + '</span>' +
          '<input class="input share-url-input" id="share-url-input" type="text" readonly value="' + esc(url) + '" aria-label="' + esc(t('blog.share.urlLabel', 'Blog URL')) + '" data-share-url="' + esc(url) + '"></label>' +
        '<button type="button" class="btn primary share-copy-btn" id="share-copy-btn" data-action="blog-share-copy">' + ico('copy', 16) + '<span>' + esc(t('blog.share.copy', 'Copy link')) + '</span></button>' +
      '</div>' +
      '<p class="share-copy-msg help" id="share-copy-msg" role="status" aria-live="polite"></p>' +
      '<div class="share-grid">' +
        '<div class="qr-card" data-qr-card="1" data-share-qr="1">' + qr +
          '<p class="qr-caption">' + ico('qr-code', 16) + '<span>' + esc(t('blog.share.qrCaption', 'Scan to open »{handle}’s blog', { handle: handle })) + '</span></p></div>' +
        '<div class="share-side">' +
          '<button type="button" class="btn share-native-btn" id="share-native-btn" data-action="blog-share-native" data-share-supported="' + (canShare ? 'true' : 'false') + '"' + (canShare ? '' : ' disabled aria-disabled="true"') + '>' + ico('share-2', 16) + '<span>' + esc(t('blog.share.native', 'Share…')) + '</span></button>' +
          '<p class="help" data-share-hint="1">' + esc(canShare ? t('blog.share.nativeReady', 'Opens your device’s share sheet (navigator.share).') : t('blog.share.nativeUnavailable', 'Native share isn’t available in this browser — copy the link instead.')) + '</p>' +
          '<div class="share-meta">' +
            '<span class="share-meta-row">' + ico('link', 16) + '<span>#' + esc('/u/' + handle) + '</span></span>' +
            '<span class="share-meta-row">' + ico('share-2', 16) + '<span>' + esc(title) + '</span></span>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  api.copyText = async function (text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* fall through to legacy copy */ }
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e2) { return false; }
  };

  /* ------------------------------------------------------------- actions */

  C2.actions['blog-panel-open'] = function (el) {
    var kind = el.dataset.panel || '';
    api.open(kind);
  };

  C2.actions['blog-panel-close'] = function () {
    api.closePanel();
  };

  C2.actions['blog-edit-input'] = function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'edit-home') return;
    var field = el.dataset.field || el.name;
    if (!field) return;
    panel.draft[field] = el.value;
    if (field === 'avatar_url') {
      var v = String(el.value || '').trim();
      if (v) { panel.draft.avatar_preview = ''; panel.draft.avatar_file_name = ''; }
      var msgEl = document.getElementById('edit-home-msg');
      if (msgEl) {
        if (v && !C2.strictHttpUrl(v)) { msgEl.textContent = t('blog.avatar.urlInvalid', 'Avatar URL must start with https://'); msgEl.className = 'help field-error-strong'; }
        else { msgEl.textContent = ''; msgEl.className = 'help'; }
      }
    }
    api.refreshEditPreview();
  };

  C2.actions['blog-pick-avatar'] = function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'edit-home') return;
    var key = C2.avatars ? C2.avatars.validateKey(el.dataset.avatarChoice) : null;
    if (!key) return;
    panel.draft.default_avatar_key = key;
    panel.draft.avatar_url = ''; // choosing a honeybee replaces any custom upload
    panel.draft.avatar_preview = '';
    panel.draft.avatar_file_name = '';
    api.paint();
  };

  C2.actions['blog-remove-avatar'] = function () {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'edit-home') return;
    panel.draft.avatar_url = '';
    panel.draft.avatar_preview = '';
    panel.draft.avatar_file_name = '';
    C2.toast(t('blog.avatar.removed', 'Custom avatar removed — your honeybee will be restored when you save.'));
    api.paint();
  };

  function editMsg(txt, bad) {
    var msgEl = document.getElementById('edit-home-msg');
    if (msgEl) { msgEl.textContent = txt; msgEl.className = 'help' + (bad ? ' field-error-strong' : ''); }
  }

  C2.actions['blog-avatar-file'] = async function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'edit-home') return;
    var file = el.files && el.files[0];
    if (!file) return;
    var d = panel.draft;
    var maxAvatar = C2.avatarFileMax();
    var kind = C2.imageFileKind(file);
    if (!kind) {
      el.value = '';
      return editMsg(t('blog.avatar.badType', 'Unsupported image format — use PNG, JPG, JPEG, WebP or GIF.'), true);
    }
    if (file.size > maxAvatar) {
      el.value = '';
      return editMsg(t('blog.avatar.tooLarge', 'That image is {size} — avatars can be at most {max}.', { size: C2.fmtBytes(file.size), max: C2.fmtBytes(maxAvatar) }), true);
    }
    // 1) Instant local preview (before any network round-trip)
    var prevPreview = d.avatar_preview;
    var prevUrl = d.avatar_url;
    try {
      var dataUrl = await C2.readImagePreview(file);
      d.avatar_preview = dataUrl;
      d.avatar_file_name = file.name;
      d.avatar_url = ''; // the upload replaces any pasted URL
      api.paint();
      editMsg(t('blog.avatar.previewUploading', 'Preview ready — uploading…'), false);
    } catch (e) {
      return editMsg(t('blog.avatar.readFailed', 'Could not read this image. Please try another file.'), true);
    }
    // 2) Upload to the owner-folder bucket with a canonical MIME
    try {
      var chk = await st.sb.rpc('check_upload_allowed', { p_user_id: st.user.id, p_bytes: file.size, p_is_video: false });
      if (!chk.error && chk.data && chk.data.allowed === false) {
        d.avatar_preview = prevPreview || ''; d.avatar_url = prevUrl || '';
        api.paint();
        return editMsg(t('blog.avatar.blocked', 'Upload blocked: {reason}', { reason: chk.data.reason || 'not allowed' }), true);
      }
      var path = st.user.id + '/avatar-' + Date.now() + '.' + kind.ext;
      var up = await st.sb.storage.from('crevia2-avatars').upload(path, file, { upsert: true, contentType: kind.mime, cacheControl: '3600' });
      if (up.error) {
        d.avatar_preview = prevPreview || ''; d.avatar_url = prevUrl || '';
        api.paint();
        return editMsg(t('blog.avatar.uploadFailed', 'Avatar upload failed: {msg}', { msg: (up.error && up.error.message) || 'storage unavailable' }), true);
      }
      var pub = st.sb.storage.from('crevia2-avatars').getPublicUrl(path);
      var url = (pub && pub.data && pub.data.publicUrl) || '';
      if (!url) {
        d.avatar_preview = prevPreview || ''; d.avatar_url = prevUrl || '';
        api.paint();
        return editMsg(t('blog.avatar.uploadFailed', 'Avatar upload failed: {msg}', { msg: 'no public URL' }), true);
      }
      d.avatar_url = url;
      C2.toast(t('blog.avatar.uploaded', 'Custom avatar ready — press Save to keep it.'));
      api.paint();
      editMsg(t('blog.avatar.uploaded', 'Custom avatar ready — press Save to keep it.'), false);
    } catch (e) {
      d.avatar_preview = prevPreview || ''; d.avatar_url = prevUrl || '';
      api.paint();
      editMsg(t('blog.avatar.uploadFailed', 'Avatar upload failed: {msg}', { msg: (e && e.message) || String(e) }), true);
    }
  };

  C2.actions['blog-pick-cover'] = function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'edit-home') return;
    var p = el.dataset.coverPreset || 'auto';
    panel.draft.cover_url = p === 'auto' ? '' : ('preset:' + p);
    api.paint();
  };

  C2.actions['blog-pick-bg'] = function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'edit-home') return;
    var b = el.dataset.bg || 'mint';
    if (BG_PRESETS.indexOf(b) < 0) return;
    panel.draft.theme_bg = b;
    api.paint();
  };

  C2.actions['blog-pick-accent'] = function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'edit-home') return;
    var a = el.dataset.accent || 'mint';
    if (ACCENT_PRESETS.indexOf(a) < 0) return;
    panel.draft.theme_accent = a;
    api.paint();
  };

  C2.actions['blog-pick-view'] = function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'edit-home') return;
    var m = el.dataset.viewMode || 'feed';
    if (VIEW_MODES.indexOf(m) < 0) return;
    panel.draft.default_view_mode = m;
    api.paint();
  };

  C2.forms['blog-edit-home'] = async function (form) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'edit-home') return;
    var d = panel.draft;
    d.blog_name = String(form.elements.blog_name.value || '').trim();
    d.intro = String(form.elements.intro.value || '').trim();
    d.bio = String(form.elements.bio.value || '').trim();
    d.cover_url = String(form.elements.cover_url.value || '').trim();
    var errEl = document.getElementById('edit-home-error');
    function fail(msg) {
      if (errEl) { errEl.textContent = msg; errEl.hidden = false; }
      C2.toast(msg, 'danger');
    }
    if (errEl) errEl.hidden = true;
    if (d.avatar_preview && !d.avatar_url) return fail(t('blog.avatar.uploading', 'Uploading…'));
    if (!d.blog_name) return fail(t('blog.error.invalid_blog_name', 'Please enter a blog name (1–80 characters).'));
    if (d.intro.length > 160) return fail(t('blog.error.invalid_intro', 'Intro must be 160 characters or fewer.'));
    if (d.bio.length > 500) return fail(t('blog.error.invalid_bio', 'Bio must be 500 characters or fewer.'));
    if (d.cover_url && !/^preset:(mint|honey|sky|lavender|dusk)$/.test(d.cover_url) && !C2.strictHttpUrl(d.cover_url)) {
      return fail(t('blog.error.invalid_cover_url', 'Cover must be a preset or an https:// image URL.'));
    }
    if (d.avatar_url && !C2.strictHttpUrl(d.avatar_url)) {
      return fail(t('blog.error.invalid_avatar_url', 'Avatar URL must start with https://'));
    }
    var btn = form.querySelector('button[type=submit]');
    if (btn) { btn.disabled = true; btn.textContent = t('common.saving', 'Saving…'); }
    var payload = {
      p_blog_name: d.blog_name,
      p_intro: d.intro || null,
      p_bio: d.bio || null,
      p_default_avatar_key: C2.avatars ? C2.avatars.normalize(d.default_avatar_key) : 'bee-mint',
      p_cover_url: d.cover_url || null,
      p_theme_bg: d.theme_bg,
      p_theme_accent: d.theme_accent,
      p_default_view_mode: d.default_view_mode,
      p_avatar_url: d.avatar_url || null,
      p_clear_avatar: !d.avatar_url
    };
    var res;
    try { res = await st.sb.rpc('update_blog_home', payload); }
    catch (e) { res = { error: { message: (e && e.message) || 'error' } }; }
    if (btn) { btn.disabled = false; btn.textContent = t('common.save', 'Save'); }
    if (res.error) return fail(C2.rpcErrMsg(res.error.message || ''));
    st.blogPanel = null;
    C2.toast(t('blog.toast.saved', 'Blog home updated'));
    await C2.loadContext();
    await C2.render();
  };

  /* ----------------------------------------------------- category actions */

  async function reloadPage() {
    await C2.render();
  }

  C2.actions['blog-cat-edit'] = function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'categories') return;
    panel.editingId = el.dataset.id || null;
    panel.confirmDeleteId = null;
    panel.error = null; panel.notice = null;
    api.paint();
    var f = document.querySelector('.cat-edit-form input[name="name"]');
    if (f) { try { f.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  };

  C2.actions['blog-cat-edit-cancel'] = function () {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'categories') return;
    panel.editingId = null;
    api.paint();
  };

  C2.actions['blog-cat-delete'] = function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'categories') return;
    panel.confirmDeleteId = el.dataset.id || null;
    panel.editingId = null;
    api.paint();
  };

  C2.actions['blog-cat-delete-cancel'] = function () {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'categories') return;
    panel.confirmDeleteId = null;
    api.paint();
  };

  C2.actions['blog-cat-delete-confirm'] = async function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'categories' || panel.busy) return;
    var id = el.dataset.id;
    if (!id) return;
    panel.busy = true;
    el.disabled = true;
    var res;
    try { res = await st.sb.rpc('delete_blog_category', { p_category_id: id }); }
    catch (e) { res = { error: { message: (e && e.message) || 'error' } }; }
    panel.busy = false;
    if (res.error) { panel.notice = null; panel.error = C2.rpcErrMsg(res.error.message || ''); panel.confirmDeleteId = null; return api.paint(); }
    var moved = (res.data && res.data.moved_posts != null) ? Number(res.data.moved_posts) : 0;
    panel.confirmDeleteId = null;
    C2.toast(t('blog.cat.deletedToast', 'Category deleted · {n} posts moved to the default category', { n: moved }));
    panel.notice = t('blog.cat.deletedNotice', '“{name}” was deleted and {n} posts moved to the default category.', { name: el.dataset.catName || '', n: moved });
    await reloadPage();
  };

  C2.actions['blog-cat-move'] = async function (el) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'categories' || panel.busy) return;
    var id = el.dataset.id;
    var dir = el.dataset.dir === 'up' ? -1 : 1;
    var d = st.blogData || {};
    var cats = (d.categories || []).slice().sort(function (a, b) { return (a.sort_order - b.sort_order) || String(a.created_at).localeCompare(String(b.created_at)); });
    var idx = -1;
    for (var i = 0; i < cats.length; i++) if (cats[i].id === id) idx = i;
    var j = idx + dir;
    if (idx < 0 || j < 0 || j >= cats.length) return;
    var tmp = cats[idx]; cats[idx] = cats[j]; cats[j] = tmp;
    panel.busy = true;
    var res;
    try { res = await st.sb.rpc('reorder_blog_categories', { p_category_ids: cats.map(function (c) { return c.id; }) }); }
    catch (e) { res = { error: { message: (e && e.message) || 'error' } }; }
    panel.busy = false;
    if (res.error) { panel.notice = null; panel.error = C2.rpcErrMsg(res.error.message || ''); return api.paint(); }
    panel.error = null; panel.notice = null;
    C2.toast(t('blog.cat.reordered', 'Category order saved'));
    await reloadPage();
  };

  C2.forms['blog-cat-add'] = async function (form) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'categories' || panel.busy) return;
    var name = String(form.elements.name.value || '').trim();
    var vis = form.elements.visibility.value || 'public';
    var rec = String(form.elements.rec_topic.value || '');
    if (!name) { panel.notice = null; panel.error = t('blog.error.invalid_category_name', 'Please enter a category name (1–40 characters).'); return api.paint(); }
    panel.busy = true;
    var btn = form.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
    var res;
    try { res = await st.sb.rpc('create_blog_category', { p_name: name, p_visibility: vis, p_rec_topic: rec || null }); }
    catch (e) { res = { error: { message: (e && e.message) || 'error' } }; }
    panel.busy = false;
    if (btn) btn.disabled = false;
    if (res.error) { panel.notice = null; panel.error = C2.rpcErrMsg(res.error.message || ''); return api.paint(); }
    panel.error = null;
    panel.notice = t('blog.cat.created', 'Category “{name}” added.', { name: name });
    C2.toast(t('blog.cat.created', 'Category “{name}” added.', { name: name }));
    await reloadPage();
  };

  C2.forms['blog-cat-edit'] = async function (form) {
    var panel = st.blogPanel;
    if (!panel || panel.kind !== 'categories' || panel.busy) return;
    var id = String(form.elements.category_id.value || '');
    var name = String(form.elements.name.value || '').trim();
    var vis = form.elements.visibility.value || 'public';
    var rec = String(form.elements.rec_topic.value || '');
    if (!name) { panel.notice = null; panel.error = t('blog.error.invalid_category_name', 'Please enter a category name (1–40 characters).'); return api.paint(); }
    panel.busy = true;
    var res;
    try { res = await st.sb.rpc('update_blog_category', { p_category_id: id, p_name: name, p_visibility: vis, p_rec_topic: rec || null }); }
    catch (e) { res = { error: { message: (e && e.message) || 'error' } }; }
    panel.busy = false;
    if (res.error) { panel.notice = null; panel.error = C2.rpcErrMsg(res.error.message || ''); return api.paint(); }
    panel.error = null;
    panel.editingId = null;
    panel.notice = t('blog.cat.updated', 'Category updated.');
    C2.toast(t('blog.cat.updated', 'Category updated.'));
    await reloadPage();
  };

  /* --------------------------------------------------------- share actions */

  C2.actions['blog-share-copy'] = async function () {
    var url = api.shareUrl();
    var ok = await api.copyText(url);
    var m = document.getElementById('share-copy-msg');
    var txt = ok ? t('blog.share.copied', 'Link copied!') : t('blog.share.copyFailed', 'Copy failed — select the link and copy it manually.');
    if (m) { m.textContent = txt; m.setAttribute('data-copy-state', ok ? 'copied' : 'failed'); }
    C2.toast(txt, ok ? 'ok' : 'danger');
  };

  C2.actions['blog-share-native'] = async function () {
    var url = api.shareUrl();
    var m = document.getElementById('share-copy-msg');
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      if (m) m.textContent = t('blog.share.nativeUnavailable', 'Native share isn’t available in this browser — copy the link instead.');
      return;
    }
    var name = (st.blog && st.blog.name) || (st.profile && st.profile.display_name) || 'Crevia';
    try {
      await navigator.share({ title: name + ' · Crevia', text: t('blog.share.nativeText', 'Visit {name} on Crevia', { name: name }), url: url });
      if (m) { m.textContent = t('blog.share.shared', 'Shared!'); m.setAttribute('data-copy-state', 'shared'); }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      if (m) m.textContent = t('blog.share.nativeUnavailable', 'Native share isn’t available in this browser — copy the link instead.');
    }
  };

  /* Broken cover image → fall back to the theme gradient (never a broken icon). */
  document.addEventListener('error', function (e) {
    var img = e.target;
    if (!img || img.tagName !== 'IMG' || !img.hasAttribute('data-cover-img')) return;
    var wrap = img.parentNode;
    if (!wrap) return;
    var bg = img.getAttribute('data-cover-bg') || 'mint';
    wrap.className = 'blog-cover public-cover cover-theme-' + (BG_PRESETS.indexOf(bg) >= 0 ? bg : 'mint') + ' cover-fallback';
    wrap.removeAttribute('data-cover-wrap');
    wrap.innerHTML = '';
  }, true);

  C2.blog = api;
  window.C2_BLOG = api;
})();
