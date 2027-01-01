/* =============================================================================
 * Crevia 2.0 — Photo Gallery / 사진첩 (Photos) · #/c/<handle>/photos
 * -----------------------------------------------------------------------------
 * · Separate Photos screen for every blog (personal #/u/<handle> → Photos
 *   #/c/<handle>/photos · official #/c/<handle> → #/c/<handle>/photos). The blog
 *   profile card carries a 글 / 사진첩 (Posts / Photos) sub-menu and the photo area
 *   no longer sits at the bottom of the blog page.
 * · Reuses EXISTING files only: media_uploads image rows of published posts and
 *   an https post cover_url. Nothing is re-uploaded or copied.
 *   crevia2-media is a PRIVATE bucket (028): media rows are shown through
 *   short-lived signed URLs, created by the Storage API for the current viewer
 *   only — the Storage SELECT policy (media_is_readable) decides who may sign.
 * · Visibility follows the post: get_blog_gallery() is gated by
 *   post_is_readable() (public / friends / private + blocks + category
 *   visibility), so private & friends-only photos never appear in the list,
 *   count, or as a directly fetchable URL for anyone who cannot read the post.
 * · Square grid (aspect-ratio 1/1 · object-fit cover): mobile 3 columns,
 *   ≥640px 4, ≥1024px 5, ≥1280px 6.
 * · Filters live ONLY inside the gallery: category · date (all / last 7 days /
 *   last 30 days / month) · sort (newest / oldest).
 * · Tap a photo → lightbox (prev / next / close + View original post).
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  if (!C2) return;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }
  function ico(name, size) { return C2.icon(name, size || 18); }

  var api = {};
  C2.gallery = api;

  var SIGNED_TTL = 3600; // seconds — short-lived signed URLs for private media

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function thisMonth() { var n = new Date(); return n.getFullYear() + '-' + pad2(n.getMonth() + 1); }
  function localToday() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function tzName() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
    catch (e) { return 'UTC'; }
  }
  function monthRange(m) {
    var p = String(m || '').split('-');
    var y = parseInt(p[0], 10), mo = parseInt(p[1], 10);
    if (!y || !mo || mo < 1 || mo > 12) return [null, null];
    return [ymd(new Date(y, mo - 1, 1)), ymd(new Date(y, mo, 0))];
  }
  function dateRangeFor(s) {
    if (s.datePreset === '7d') { var a = localToday(); return [ymd(addDays(a, -6)), ymd(a)]; }
    if (s.datePreset === '30d') { var b = localToday(); return [ymd(addDays(b, -29)), ymd(b)]; }
    if (s.datePreset === 'month') { if (!s.month) s.month = thisMonth(); return monthRange(s.month); }
    return [null, null];
  }

  function fresh(opts) {
    opts = opts || {};
    return {
      blogId: opts.blogId || null, handle: opts.handle || '', isOwner: !!opts.isOwner,
      source: opts.source || 'page', official: !!opts.official,
      categoryId: '', datePreset: 'all', month: thisMonth(), sort: 'newest',
      categories: [], rows: [], total: 0, error: null, loading: true, signed: {}, lightbox: -1
    };
  }
  function g() {
    if (!st.gallery) st.gallery = fresh();
    return st.gallery;
  }

  api.setup = function (opts) {
    closeLightbox();
    st.gallery = fresh(opts);
    return st.gallery;
  };

  /* ------------------------------------------------------------- signed URLs */

  function signedKey(bucket, path) { return String(bucket || '') + '\n' + String(path || ''); }

  async function signRows(s, rows) {
    s.signed = {};
    if (!st.sb || !st.sb.storage) return;
    var byBucket = {};
    rows.forEach(function (row) {
      // Only media ledger rows (private bucket) need signing; cover rows are https URLs.
      if (row.image_url) return;
      if (!row.storage_bucket || !row.storage_path) return;
      (byBucket[row.storage_bucket] = byBucket[row.storage_bucket] || []).push(row.storage_path);
    });
    var buckets = Object.keys(byBucket);
    for (var i = 0; i < buckets.length; i++) {
      var b = buckets[i], paths = byBucket[b];
      try {
        var res = await st.sb.storage.from(b).createSignedUrls(paths, SIGNED_TTL);
        var list = (res && res.data) || [];
        list.forEach(function (item) {
          if (!item) return;
          var url = item.signedUrl || item.signedURL || null;
          var p = item.path || null;
          if (url && p) s.signed[signedKey(b, p)] = url;
        });
        // If the batch response omitted paths, fall back to one-by-one signing.
        var missing = paths.filter(function (p) { return !s.signed[signedKey(b, p)]; });
        for (var j = 0; j < missing.length && j < 24; j++) {
          try {
            var one = await st.sb.storage.from(b).createSignedUrl(missing[j], SIGNED_TTL);
            if (one && one.data && one.data.signedUrl) s.signed[signedKey(b, missing[j])] = one.data.signedUrl;
          } catch (e2) { /* leave missing → the tile shows "unavailable" */ }
        }
      } catch (e) { /* signing failed → rows stay without a URL (placeholder) */ }
    }
  }

  api.photoUrl = function (row) {
    if (!row) return null;
    if (row.image_url) return C2.safeUrl(row.image_url);
    if (row.storage_bucket && row.storage_path) {
      // Private bucket → ONLY a signed URL generated for this viewer. Never getPublicUrl().
      return g().signed[signedKey(row.storage_bucket, row.storage_path)] || null;
    }
    return null;
  };

  /* ------------------------------------------------------------------- data */

  api.load = async function () {
    var s = g();
    s.loading = true; s.error = null; s.signed = {};
    if (!s.blogId || !st.sb) { s.rows = []; s.total = 0; s.loading = false; return; }
    var rng = dateRangeFor(s);
    var base = {
      p_blog_id: s.blogId,
      p_category_id: s.categoryId || null,
      p_date_from: rng[0] || null,
      p_date_to: rng[1] || null,
      p_sort: s.sort === 'oldest' ? 'oldest' : 'newest',
      p_limit: 120,
      p_offset: 0
    };
    try {
      var r = await st.sb.rpc('get_blog_gallery', Object.assign({ p_tz: tzName() }, base));
      if (r.error && /p_tz|function|schema cache|argument/i.test(String(r.error.message || r.error.code || ''))) {
        r = await st.sb.rpc('get_blog_gallery', base); // DB without 028 yet
      }
      if (r.error) { s.rows = []; s.total = 0; s.error = String(r.error.message || r.error); }
      else {
        var rows = Array.isArray(r.data) ? r.data : [];
        s.rows = rows;
        s.total = rows.length ? Number(rows[0].total_count || rows.length) : 0;
        await signRows(s, rows);
      }
    } catch (e) { s.rows = []; s.total = 0; s.error = String(e && e.message ? e.message : e); }
    s.loading = false;
  };

  api.loadCategories = async function () {
    var s = g();
    s.categories = [];
    if (!s.blogId || !st.sb) return;
    try {
      var r = await st.sb.from('blog_categories').select('id,name,name_en,name_ko,sort_order').eq('blog_id', s.blogId).order('sort_order', { ascending: true });
      if (r.error && /name_en|name_ko/.test(String(r.error.message || ''))) {
        r = await st.sb.from('blog_categories').select('id,name,sort_order').eq('blog_id', s.blogId).order('sort_order', { ascending: true });
      }
      if (!r.error && Array.isArray(r.data)) s.categories = r.data;
    } catch (e) { /* optional */ }
    (s.rows || []).forEach(function (row) {
      if (row.category_id && row.category_name && !s.categories.some(function (c) { return String(c.id) === String(row.category_id); })) {
        s.categories.push({ id: row.category_id, name: row.category_name });
      }
    });
  };

  api.countHtml = function () {
    var s = g();
    return String(s.total || s.rows.length || 0);
  };

  function visChip(v) {
    if (v === 'friends') return '<span class="gal-vis-chip gal-vis-friends" aria-hidden="true">' + ico('users', 12) + '</span>';
    if (v === 'private') return '<span class="gal-vis-chip gal-vis-private" aria-hidden="true">' + ico('lock', 12) + '</span>';
    return '';
  }

  api.gridHtml = function () {
    var s = g();
    if (s.loading) return '<div class="gallery-state" role="status"><span class="spinner" aria-hidden="true"></span><span>' + esc(t('common.loading', 'Loading…')) + '</span></div>';
    if (s.error) return '<div class="gallery-state" role="alert">' + C2.alertHtml('danger', t('gallery.error', 'Could not load photos: {msg}', { msg: s.error })) + '</div>';
    if (!s.rows.length) {
      var filtered = !!(s.categoryId || (s.datePreset && s.datePreset !== 'all'));
      return '<div class="gallery-state gallery-empty" data-gallery-empty="1"><span class="empty-ico" aria-hidden="true">' + ico('image', 22) + '</span>' +
        '<p class="empty">' + esc(filtered ? t('gallery.emptyFiltered', 'No photos match these filters.') : t('gallery.empty', 'No photos yet. Photos attached to published posts appear here automatically.')) + '</p>' +
        (filtered ? '<button type="button" class="btn small" data-action="gallery-reset">' + esc(t('gallery.reset', 'Reset filters')) + '</button>' : '') + '</div>';
    }
    return '<div class="gallery-grid" data-gallery-grid="1">' + s.rows.map(function (row, idx) {
      var url = api.photoUrl(row);
      var title = row.title || '';
      if (!url) {
        return '<div class="gallery-tile gallery-tile-missing" data-photo-tile="1" data-photo-missing="1" data-photo-id="' + esc(row.photo_id) + '" data-post-id="' + esc(row.post_id) + '" role="img" aria-label="' + esc(t('gallery.unavailable', 'Photo unavailable')) + '">' +
          '<span class="gallery-thumb"><span class="gallery-missing">' + ico('image', 20) + '</span></span></div>';
      }
      return '<button type="button" class="gallery-tile" data-action="gallery-open" data-index="' + idx + '" data-photo-tile="1" data-photo-id="' + esc(row.photo_id) + '" data-post-id="' + esc(row.post_id) + '" data-source="' + esc(row.source || 'media') + '" data-visibility="' + esc(row.post_visibility || '') + '" data-category-id="' + esc(row.category_id || '') + '" aria-label="' + esc(t('gallery.openPhoto', 'View larger') + (title ? ': ' + title : '')) + '">' +
        '<span class="gallery-thumb"><img src="' + esc(url) + '" alt="' + esc(title) + '" loading="lazy" decoding="async" data-gallery-img="1"></span>' +
        visChip(row.post_visibility) +
      '</button>';
    }).join('') + '</div>';
  };

  api.sectionHtml = function () {
    var s = g();
    var catOpts = '<option value="">' + esc(t('gallery.filter.allCategories', 'All categories')) + '</option>' +
      s.categories.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (String(s.categoryId) === String(c.id) ? ' selected' : '') + '>' + esc(C2.catName ? C2.catName(c) : (c.name || '')) + '</option>';
      }).join('');
    var presets = [
      ['all', t('gallery.date.all', 'All time')],
      ['7d', t('gallery.date.7d', 'Last 7 days')],
      ['30d', t('gallery.date.30d', 'Last 30 days')],
      ['month', t('gallery.date.month', 'Month')]
    ];
    var dateOpts = presets.map(function (p) {
      return '<option value="' + p[0] + '"' + (s.datePreset === p[0] ? ' selected' : '') + '>' + esc(p[1]) + '</option>';
    }).join('');
    var showMonth = s.datePreset === 'month';
    return '<section class="card gallery-card" id="gallery-root" data-gallery="1" data-gallery-source="' + esc(s.source) + '" data-blog-id="' + esc(s.blogId || '') + '" data-handle="' + esc(s.handle || '') + '" data-photo-count="' + esc(api.countHtml()) + '" data-date-preset="' + esc(s.datePreset) + '" aria-label="' + esc(t('gallery.title', 'Photos')) + '">' +
      '<div class="gallery-head">' +
        '<h2>' + ico('image', 18) + ' <span>' + esc(t('gallery.title', 'Photos')) + '</span> <span class="count-pill" data-gallery-count="1">' + esc(api.countHtml()) + '</span></h2>' +
        '<span class="muted small gallery-note">' + esc(t('gallery.reuses', 'Same files as the posts — nothing is re-uploaded.')) + '</span>' +
      '</div>' +
      '<div class="gallery-bar" data-gallery-bar="1">' +
        '<label class="gallery-field"><span class="gallery-field-label">' + esc(t('gallery.filter.category', 'Category')) + '</span>' +
          '<select class="input" data-change="gallery-filter" data-gkey="category" aria-label="' + esc(t('gallery.filter.category', 'Category')) + '">' + catOpts + '</select></label>' +
        '<label class="gallery-field"><span class="gallery-field-label">' + esc(t('gallery.filter.date', 'Date')) + '</span>' +
          '<select class="input" data-change="gallery-filter" data-gkey="datePreset" aria-label="' + esc(t('gallery.filter.date', 'Date')) + '">' + dateOpts + '</select></label>' +
        '<label class="gallery-field gallery-field-month"' + (showMonth ? '' : ' hidden') + '><span class="gallery-field-label">' + esc(t('gallery.filter.month', 'Month')) + '</span>' +
          '<input class="input" type="month" value="' + esc(s.month || thisMonth()) + '" data-change="gallery-filter" data-gkey="month" aria-label="' + esc(t('gallery.filter.month', 'Month')) + '"></label>' +
        '<label class="gallery-field"><span class="gallery-field-label">' + esc(t('gallery.filter.sort', 'Sort')) + '</span>' +
          '<select class="input" data-change="gallery-filter" data-gkey="sort" aria-label="' + esc(t('gallery.filter.sort', 'Sort')) + '">' +
            '<option value="newest"' + (s.sort !== 'oldest' ? ' selected' : '') + '>' + esc(t('gallery.sort.newest', 'Newest first')) + '</option>' +
            '<option value="oldest"' + (s.sort === 'oldest' ? ' selected' : '') + '>' + esc(t('gallery.sort.oldest', 'Oldest first')) + '</option>' +
          '</select></label>' +
        '<button type="button" class="btn small gallery-reset-btn" data-action="gallery-reset">' + esc(t('gallery.reset', 'Reset filters')) + '</button>' +
      '</div>' +
      api.gridHtml() +
      '<p class="help gallery-visibility-note">' + ico('lock', 16) + ' <span>' + esc(t('gallery.note', 'Photos follow each post’s visibility — private and friends-only photos appear only to people who can read the post.')) + '</span></p>' +
    '</section>';
  };

  api.paint = function () {
    var root = document.getElementById('gallery-root');
    if (!root) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = api.sectionHtml();
    if (tmp.firstChild) root.parentNode.replaceChild(tmp.firstChild, root);
  };

  api.refresh = async function () {
    await api.load();
    await api.loadCategories();
    api.paint();
  };

  /* --------------------------------------------------------------- lightbox */

  function lbRoot() {
    var r = document.getElementById('gallery-lightbox-root');
    if (!r) { r = document.createElement('div'); r.id = 'gallery-lightbox-root'; document.body.appendChild(r); }
    return r;
  }

  api.lightboxHtml = function () {
    var s = g();
    var idx = s.lightbox;
    if (idx < 0 || !s.rows[idx]) return '';
    var row = s.rows[idx];
    var url = api.photoUrl(row);
    var total = s.rows.length;
    var title = row.title || t('gallery.untitled', 'Untitled');
    var when = C2.fmtDate(row.published_at || row.sort_at, true);
    var postHref = (s.official ? '#/c/' : '#/u/') + encodeURIComponent(s.handle || '') + '?post=' + encodeURIComponent(row.post_id);
    var visLabel = row.post_visibility === 'private' ? t('feed.visibility.private', 'Private')
      : (row.post_visibility === 'friends' ? t('feed.visibility.friends', 'Friends only') : '');
    return '<div class="gallery-lightbox" data-gallery-lightbox="1" data-lightbox-index="' + idx + '">' +
      '<div class="gallery-lightbox-backdrop" data-action="gallery-close" aria-hidden="true"></div>' +
      '<div class="gallery-lightbox-panel" role="dialog" aria-modal="true" aria-label="' + esc(t('gallery.lightbox.title', 'Photo viewer')) + '">' +
        '<button type="button" class="icon-btn gallery-lb-close" data-action="gallery-close" aria-label="' + esc(t('common.close', 'Close')) + '">' + ico('x', 20) + '</button>' +
        '<div class="gallery-lb-stage">' +
          '<button type="button" class="icon-btn gallery-lb-nav gallery-lb-prev" data-action="gallery-prev" aria-label="' + esc(t('gallery.lightbox.prev', 'Previous photo')) + '"' + (total > 1 ? '' : ' disabled') + '>' + ico('arrow-left', 20) + '</button>' +
          '<figure class="gallery-lb-figure">' +
            (url ? '<img class="gallery-lb-img" src="' + esc(url) + '" alt="' + esc(title) + '" data-gallery-lb-img="1">' : '<div class="gallery-lb-missing">' + ico('image', 28) + '</div>') +
            '<figcaption class="gallery-lb-cap">' +
              '<strong class="gallery-lb-title" data-gallery-lb-title="1">' + esc(title) + '</strong>' +
              '<span class="gallery-lb-meta">' + esc(when) + ' · ' + esc(t('gallery.lightbox.count', '{n} / {total}', { n: idx + 1, total: total })) + (visLabel ? ' · ' + esc(visLabel) : '') + '</span>' +
            '</figcaption>' +
          '</figure>' +
          '<button type="button" class="icon-btn gallery-lb-nav gallery-lb-next" data-action="gallery-next" aria-label="' + esc(t('gallery.lightbox.next', 'Next photo')) + '"' + (total > 1 ? '' : ' disabled') + '>' + ico('arrow-right', 20) + '</button>' +
        '</div>' +
        '<div class="gallery-lb-actions">' +
          '<a class="btn primary small gallery-lb-goto" href="' + postHref + '" data-gallery-goto-post="1" data-post-id="' + esc(row.post_id) + '">' + ico('external-link', 15) + '<span>' + esc(t('gallery.lightbox.gotoPost', 'View original post')) + '</span></a>' +
        '</div>' +
      '</div>' +
    '</div>';
  };

  function renderLightbox() {
    var s = g();
    var root = lbRoot();
    var open = s.lightbox >= 0 && s.rows[s.lightbox];
    root.innerHTML = open ? api.lightboxHtml() : '';
    document.body.classList.toggle('gallery-lightbox-open', !!open);
  }

  function closeLightbox() {
    if (st.gallery && st.gallery.lightbox >= 0) {
      st.gallery.lightbox = -1;
      renderLightbox();
    } else {
      var root = document.getElementById('gallery-lightbox-root');
      if (root && root.innerHTML) root.innerHTML = '';
      document.body.classList.remove('gallery-lightbox-open');
    }
  }
  api.closeLightbox = closeLightbox;

  function moveLightbox(step) {
    var s = g();
    if (s.lightbox < 0 || !s.rows.length) return;
    s.lightbox = (s.lightbox + step + s.rows.length) % s.rows.length;
    renderLightbox();
  }

  C2.actions['gallery-open'] = function (el) {
    var s = g();
    var i = parseInt(el.dataset.index, 10);
    if (isNaN(i) || !s.rows[i]) return;
    s.lightbox = i;
    renderLightbox();
  };
  C2.actions['gallery-close'] = function () { closeLightbox(); };
  C2.actions['gallery-prev'] = function () { moveLightbox(-1); };
  C2.actions['gallery-next'] = function () { moveLightbox(1); };

  /* keyboard: Esc closes · ← / → move (only while the lightbox is open) */
  if (document && document.addEventListener && !C2._galleryKeysBound) {
    C2._galleryKeysBound = true;
    document.addEventListener('keydown', function (e) {
      var s = st.gallery;
      if (!s || s.lightbox < 0) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeLightbox(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); moveLightbox(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); moveLightbox(1); }
    });
  }

  /* ------------------------------------------------------- blog sub-menu tabs */

  /** 글 / 갤러리 tabs shown directly under the blog profile card. */
  api.blogNavHtml = function (handle, active, isOfficial) {
    var h = encodeURIComponent(handle || '');
    // Canonical blog URL is #/c/<handle> for every blog (#/u/<handle> shows the same page).
    var postsHref = '#/c/' + h;
    var photosHref = '#/c/' + h + '/photos';
    var items = [
      ['posts', postsHref, ico('file-text', 16), t('blog.tab.posts', 'Posts')],
      ['photos', photosHref, ico('image', 16), t('blog.tab.photos', 'Photos')]
    ];
    return '<nav class="blog-subnav" data-blog-subnav="1" aria-label="' + esc(t('blog.tabsAria', 'Blog sections')) + '">' +
      items.map(function (it) {
        var on = it[0] === active;
        return '<a class="blog-subtab' + (on ? ' is-active' : '') + '" href="' + it[1] + '" data-blog-tab="' + it[0] + '"' + (on ? ' aria-current="page"' : '') + '>' + it[2] + '<span>' + esc(it[3]) + '</span></a>';
      }).join('') +
    '</nav>';
  };

  /* --------------------------------------------------------- photos screen */

  function validThemeBg(v) { return ['mint', 'cream', 'sky', 'lavender'].indexOf(v) >= 0 ? v : 'mint'; }
  function validThemeAccent(v) { return ['mint', 'teal', 'sage', 'slate'].indexOf(v) >= 0 ? v : 'mint'; }

  C2.views.blogPhotos = async function (handleArg, seq) {
    var h = String(handleArg || '').trim().toLowerCase();
    function notFound(msg) {
      C2.setMain('<section class="center-card card" data-photos-notfound="1"><div class="big-icon" aria-hidden="true">' + ico('search', 22) + '</div><h1>' + esc(t('blog.notFound.title', 'Blog not found')) + '</h1><p class="muted">' + esc(msg) + '</p>' +
        '<div class="btn-row center"><a class="btn primary" href="#/">' + esc(t('blog.notFound.home', 'Go to Crevia 2.0')) + '</a></div></section>');
    }
    if (!/^[a-z0-9_]{3,24}$/.test(h)) return notFound(t('blog.notFound.invalidHandle', '“{handle}” is not a valid Crevia handle.', { handle: (handleArg || '') }));
    try {
      var baseCols = 'id,handle,display_name,avatar_url,bio,created_at,blog_slug,has_public_blog';
      function profSelect() {
        var extra = (st.publicCountrySupported ? ',country_code,country_status' : '') +
          (st.publicAvatarKeySupported !== false ? ',default_avatar_key' : '') +
          (st.publicOfficialRoleSupported !== false ? ',official_role' : '');
        return st.sb.from('public_profiles').select(baseCols + extra).eq('handle', h).maybeSingle();
      }
      var profRes = await profSelect();
      if (profRes.error) {
        var pm = String(profRes.error.message || '');
        var retryProf = false;
        if (st.publicCountrySupported && (profRes.error.code === '42703' || /country_/.test(pm))) { st.publicCountrySupported = false; retryProf = true; }
        if (st.publicAvatarKeySupported !== false && /default_avatar_key/.test(pm)) { st.publicAvatarKeySupported = false; retryProf = true; }
        if (st.publicOfficialRoleSupported !== false && /official_role/.test(pm)) { st.publicOfficialRoleSupported = false; retryProf = true; }
        if (retryProf) profRes = await profSelect();
      }
      if (seq !== st.renderSeq) return;
      if (profRes.error) throw profRes.error;
      var prof = profRes.data;
      if (!prof) return notFound(t('blog.profileNotFound', 'No public profile exists for »{handle}. It may be pending approval or the handle is different.', { handle: h }));
      var isOfficial = prof.official_role === 'crevibot' || prof.official_role === 'guardian';

      // Canonical Photos URL is #/c/<handle>/photos (official and personal blogs alike).
      var route = C2.parseRoute();
      var canonical = '/c/' + encodeURIComponent(prof.handle || h) + '/photos';
      if (route.path !== canonical) { C2.redirectTo(canonical); return; }

      var blog = null;
      if (prof.has_public_blog) {
        function blogSelect() {
          return st.sb.from('blogs').select('id,owner_id,name,slug,tagline,description,cover_url,theme_bg,theme_accent,default_view_mode,created_at')
            .eq('owner_id', prof.id).eq('is_public', true).eq('is_suspended', false).maybeSingle();
        }
        var bRes = await blogSelect();
        if (bRes.error && (bRes.error.code === '42703' || /theme_bg|theme_accent|default_view_mode/.test(String(bRes.error.message || '')))) {
          bRes = await st.sb.from('blogs').select('id,owner_id,name,slug,tagline,description,cover_url,created_at')
            .eq('owner_id', prof.id).eq('is_public', true).eq('is_suspended', false).maybeSingle();
        }
        if (seq !== st.renderSeq) return;
        blog = bRes.error ? null : bRes.data;
      }
      if (!blog) {
        C2.setMain('<section class="stack blog-page photos-page" data-photos-page="1" data-photos-nopublic="1"><div class="card empty-card"><p class="empty">' + esc(t('blog.notPublic', 'This member’s blog is not public yet.')) + '</p></div></section>');
        return;
      }
      var isOwner = !!(st.profile && String(st.profile.id) === String(prof.id));

      api.setup({ blogId: blog.id, handle: prof.handle, isOwner: isOwner, source: 'page', official: isOfficial });
      await api.load();
      if (seq !== st.renderSeq) return;
      await api.loadCategories();
      if (seq !== st.renderSeq) return;

      // Public stats (today/total visitors · friends) — same honest RPC as the blog page.
      var gstats = { today_visitors: 0, total_visitors: 0, friends_count: 0 };
      try {
        var gsr = await st.sb.rpc('get_blog_public_stats', { p_owner_id: prof.id });
        if (!gsr.error && gsr.data && typeof gsr.data === 'object') {
          gstats.today_visitors = Number(gsr.data.today_visitors || 0);
          gstats.total_visitors = Number(gsr.data.total_visitors || 0);
          gstats.friends_count = Number(gsr.data.friends_count || 0);
        }
      } catch (e) { /* honest zeros */ }
      if (seq !== st.renderSeq) return;

      var bg = validThemeBg(blog.theme_bg);
      var accent = validThemeAccent(blog.theme_accent);
      var coverHtml = (C2.blog && C2.blog.coverHtml)
        ? C2.blog.coverHtml(blog.cover_url || '', bg)
        : '<div class="blog-cover public-cover" aria-hidden="true"></div>';
      var officialBadgeHtml = isOfficial ? C2.officialBadge() : '';
      var profileCard = '<div class="card public-card profile-card profile-centered' + (isOfficial ? ' cv-official-card' + (prof.official_role === 'guardian' ? ' gd-official-card' : '') : '') + '" data-profile-card="1" data-profile-layout="centered" data-photos-profile="1">' +
        coverHtml +
        '<div class="public-body profile-body">' +
          '<div class="profile-top profile-center-top" data-profile-top="1">' +
            C2.avatarHtml(prof, 'avatar-xl') +
            '<div class="profile-id profile-center-id">' +
              '<div class="title-row profile-name-row"><div class="profile-name-box"><h1>' + esc(prof.display_name || prof.handle) + '</h1><span class="profile-name-badges">' + officialBadgeHtml + (C2.country ? C2.country.badge(prof) : '') + '</span></div></div>' +
              '<div class="handle-pill profile-handle" data-profile-handle="1">»' + esc(prof.handle) + '</div>' +
              '<h2 class="profile-blog-name" data-profile-blog-name="1">' + esc(blog.name) + '</h2>' +
              (blog.tagline ? '<p class="tagline profile-intro" data-profile-intro="1">' + esc(blog.tagline) + '</p>' : '') +
              (prof.bio ? '<p class="bio-line profile-bio" data-profile-bio="1">' + esc(prof.bio) + '</p>' : '') +
            '</div>' +
          '</div>' +
          '<div class="profile-stats" data-profile-stats="1" aria-label="' + esc(t('blog.stat.label', 'Blog stats')) + '">' +
            '<div class="pstat" data-stat="today-visitors"><strong class="pstat-num">' + esc(gstats.today_visitors) + '</strong><span class="pstat-label">' + esc(t('blog.stat.todayVisitors', "Today's visitors")) + '</span></div>' +
            '<div class="pstat" data-stat="total-visitors"><strong class="pstat-num">' + esc(gstats.total_visitors) + '</strong><span class="pstat-label">' + esc(t('blog.stat.totalVisitors', 'Total visitors')) + '</span></div>' +
            '<div class="pstat" data-stat="friends-count"><strong class="pstat-num">' + esc(gstats.friends_count) + '</strong><span class="pstat-label">' + esc(t('blog.stat.friends', 'Friends')) + '</span></div>' +
          '</div>' +
        '</div>' +
      '</div>';

      var html = '<section class="stack blog-page photos-page blog-bg-' + bg + ' blog-accent-' + accent + (isOfficial ? ' cv-official-page' + (prof.official_role === 'guardian' ? ' gd-page cv-guardian-page' : '') : '') + '" data-photos-page="1" data-photos-handle="' + esc(prof.handle) + '" data-photos-official="' + (isOfficial ? 'true' : 'false') + '" data-photos-owner="' + (isOwner ? 'true' : 'false') + '">' +
        profileCard +
        api.blogNavHtml(prof.handle, 'photos', isOfficial) +
        api.sectionHtml() +
      '</section>';
      C2.setMain(html);
    } catch (e) {
      if (seq !== st.renderSeq) return;
      C2.setMain(C2.view_loadError(t('gallery.loadPageError', 'Could not load the photo gallery: {msg}', { msg: (e && e.message ? e.message : e) })));
    }
  };

  /* ------------------------------------------------ legacy #/photos → my photos */

  C2.views.photos = async function () {
    if (!st.session) return C2.views.auth('signin');
    if (st.profile && st.profile.handle && st.blog) { C2.redirectTo('/c/' + encodeURIComponent(st.profile.handle) + '/photos'); return; }
    C2.setMain('<section class="center-card card" data-photos-gate="1"><div class="big-icon" aria-hidden="true">' + ico('image', 22) + '</div>' +
      '<h1>' + esc(t('gallery.title', 'Photos')) + '</h1>' +
      '<p class="muted">' + esc(t('gallery.gate', 'Photos from your blog posts appear here once your blog is set up.')) + '</p></section>');
  };

  /* --------------------------------------------------------------- actions */

  C2.actions['gallery-filter'] = async function (el) {
    var s = g();
    var key = el.dataset.gkey;
    if (key === 'category') s.categoryId = String(el.value || '');
    else if (key === 'datePreset') {
      s.datePreset = ['all', '7d', '30d', 'month'].indexOf(el.value) >= 0 ? el.value : 'all';
      if (s.datePreset === 'month' && !s.month) s.month = thisMonth();
    }
    else if (key === 'month') s.month = String(el.value || '') || thisMonth();
    else if (key === 'sort') s.sort = el.value === 'oldest' ? 'oldest' : 'newest';
    await api.refresh();
  };

  C2.actions['gallery-reset'] = async function () {
    var s = g();
    s.categoryId = ''; s.datePreset = 'all'; s.month = thisMonth(); s.sort = 'newest';
    await api.refresh();
  };
})();
