/* =============================================================================
 * Crevia 2.0 — Photo Gallery (album view of photos from blog posts)
 * -----------------------------------------------------------------------------
 * · Reuses EXISTING files only: images already attached to a post via the
 *   media ledger (media_uploads, kind=image) plus an https post cover_url.
 *   Nothing is re-uploaded or duplicated — get_blog_gallery() only references
 *   the original storage bucket/path (or cover URL).
 * · Visibility follows the post: get_blog_gallery() is gated by
 *   post_is_readable() (public / friends / private + blocks + category
 *   visibility), so private & friends-only photos appear only to people who
 *   can read the post.
 * · Filter bar: category + date range + Newest/Oldest. Clicking a photo
 *   opens the original post (#/u/<handle>?post=<id>).
 * · Shown inside My Blog (#/u/<handle>) and as #/photos from the ☰ drawer.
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

  function fresh(blogId, handle, isOwner, source) {
    return {
      blogId: blogId || null, handle: handle || '', isOwner: !!isOwner, source: source || 'blog',
      categoryId: '', from: '', to: '', sort: 'newest',
      categories: [], rows: [], total: 0, error: null, loading: true
    };
  }

  function g() {
    if (!st.gallery) st.gallery = fresh(null, '', false, 'blog');
    return st.gallery;
  }

  api.setup = function (opts) {
    opts = opts || {};
    st.gallery = fresh(opts.blogId, opts.handle, opts.isOwner, opts.source);
    return st.gallery;
  };

  api.photoUrl = function (row) {
    if (!row) return null;
    if (row.image_url) return C2.safeUrl(row.image_url);
    if (row.storage_bucket && row.storage_path && st.sb) {
      try {
        var r = st.sb.storage.from(row.storage_bucket).getPublicUrl(row.storage_path);
        return (r && r.data && r.data.publicUrl) || null;
      } catch (e) { return null; }
    }
    return null;
  };

  api.load = async function () {
    var s = g();
    s.loading = true; s.error = null;
    if (!s.blogId || !st.sb) { s.rows = []; s.total = 0; s.loading = false; return; }
    try {
      var r = await st.sb.rpc('get_blog_gallery', {
        p_blog_id: s.blogId,
        p_category_id: s.categoryId || null,
        p_date_from: s.from || null,
        p_date_to: s.to || null,
        p_sort: s.sort === 'oldest' ? 'oldest' : 'newest',
        p_limit: 60,
        p_offset: 0
      });
      if (r.error) { s.rows = []; s.total = 0; s.error = String(r.error.message || r.error); }
      else {
        s.rows = Array.isArray(r.data) ? r.data : [];
        s.total = s.rows.length ? Number(s.rows[0].total_count || s.rows.length) : 0;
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
    // Categories seen on photos but not readable as a list (edge) — add them.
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

  api.gridHtml = function () {
    var s = g();
    if (s.loading) return '<div class="gallery-state" role="status"><span class="spinner" aria-hidden="true"></span><span>' + esc(t('common.loading', 'Loading…')) + '</span></div>';
    if (s.error) return '<div class="gallery-state" role="alert">' + C2.alertHtml('danger', t('gallery.error', 'Could not load photos: {msg}', { msg: s.error })) + '</div>';
    if (!s.rows.length) {
      var filtered = !!(s.categoryId || s.from || s.to);
      return '<div class="gallery-state gallery-empty" data-gallery-empty="1"><span class="empty-ico" aria-hidden="true">' + ico('image', 22) + '</span>' +
        '<p class="empty">' + esc(filtered ? t('gallery.emptyFiltered', 'No photos match these filters.') : t('gallery.empty', 'No photos yet. Photos attached to published posts appear here automatically.')) + '</p>' +
        (filtered ? '<button type="button" class="btn small" data-action="gallery-reset">' + esc(t('gallery.reset', 'Reset filters')) + '</button>' : '') + '</div>';
    }
    return '<div class="gallery-grid" data-gallery-grid="1">' + s.rows.map(function (row) {
      var url = api.photoUrl(row);
      var href = '#/u/' + encodeURIComponent(s.handle || '') + '?post=' + encodeURIComponent(row.post_id);
      var when = C2.fmtDate(row.published_at || row.sort_at, false);
      if (!url) {
        return '<div class="gallery-tile gallery-tile-missing" data-photo-tile="1" data-post-id="' + esc(row.post_id) + '" data-photo-id="' + esc(row.photo_id) + '"><span class="gallery-missing">' + ico('image', 20) + '</span></div>';
      }
      return '<a class="gallery-tile" href="' + href + '" data-photo-tile="1" data-photo-id="' + esc(row.photo_id) + '" data-post-id="' + esc(row.post_id) + '" data-source="' + esc(row.source || 'media') + '" data-category-id="' + esc(row.category_id || '') + '" aria-label="' + esc(t('gallery.open', 'Open post') + ': ' + (row.title || '')) + '">' +
        '<span class="gallery-thumb"><img src="' + esc(url) + '" alt="' + esc(row.title || '') + '" loading="lazy" decoding="async" data-gallery-img="1"></span>' +
        '<span class="gallery-cap"><span class="gallery-title">' + esc(row.title || '') + '</span><span class="gallery-date">' + esc(when) + '</span></span>' +
      '</a>';
    }).join('') + '</div>';
  };

  api.sectionHtml = function () {
    var s = g();
    var catOpts = '<option value="">' + esc(t('gallery.filter.allCategories', 'All categories')) + '</option>' +
      s.categories.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (String(s.categoryId) === String(c.id) ? ' selected' : '') + '>' + esc(C2.catName ? C2.catName(c) : c.name) + '</option>';
      }).join('');
    return '<section class="card gallery-card" id="gallery-root" data-gallery="1" data-gallery-source="' + esc(s.source) + '" data-blog-id="' + esc(s.blogId || '') + '" data-photo-count="' + esc(api.countHtml()) + '" aria-label="' + esc(t('gallery.title', 'Photos')) + '">' +
      '<div class="gallery-head">' +
        '<h2>' + ico('image', 18) + ' <span>' + esc(t('gallery.title', 'Photos')) + '</span> <span class="count-pill" data-gallery-count="1">' + esc(api.countHtml()) + '</span></h2>' +
        '<span class="muted small gallery-note">' + esc(t('gallery.reuses', 'Same files as the posts — nothing is re-uploaded.')) + '</span>' +
      '</div>' +
      '<div class="gallery-bar" data-gallery-bar="1">' +
        '<label class="gallery-field"><span class="gallery-field-label">' + esc(t('gallery.filter.category', 'Category')) + '</span>' +
          '<select class="input" data-change="gallery-filter" data-gkey="category" aria-label="' + esc(t('gallery.filter.category', 'Category')) + '">' + catOpts + '</select></label>' +
        '<label class="gallery-field"><span class="gallery-field-label">' + esc(t('gallery.filter.from', 'From')) + '</span>' +
          '<input class="input" type="date" value="' + esc(s.from) + '" data-change="gallery-filter" data-gkey="from" aria-label="' + esc(t('gallery.filter.from', 'From')) + '"></label>' +
        '<label class="gallery-field"><span class="gallery-field-label">' + esc(t('gallery.filter.to', 'To')) + '</span>' +
          '<input class="input" type="date" value="' + esc(s.to) + '" data-change="gallery-filter" data-gkey="to" aria-label="' + esc(t('gallery.filter.to', 'To')) + '"></label>' +
        '<label class="gallery-field"><span class="gallery-field-label">' + esc(t('gallery.filter.sort', 'Sort')) + '</span>' +
          '<select class="input" data-change="gallery-filter" data-gkey="sort" aria-label="' + esc(t('gallery.filter.sort', 'Sort')) + '">' +
            '<option value="newest"' + (s.sort !== 'oldest' ? ' selected' : '') + '>' + esc(t('gallery.sort.newest', 'Newest first')) + '</option>' +
            '<option value="oldest"' + (s.sort === 'oldest' ? ' selected' : '') + '>' + esc(t('gallery.sort.oldest', 'Oldest first')) + '</option>' +
          '</select></label>' +
        '<button type="button" class="btn small gallery-reset-btn" data-action="gallery-reset">' + esc(t('gallery.reset', 'Reset filters')) + '</button>' +
      '</div>' +
      api.gridHtml() +
      '<p class="help gallery-visibility-note">' + ico('lock', 16) + ' ' + esc(t('gallery.note', 'Photos follow each post’s visibility — private and friends-only photos appear only to people who can read the post.')) + '</p>' +
    '</section>';
  };

  api.paint = function () {
    var root = document.getElementById('gallery-root');
    if (!root) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = api.sectionHtml();
    root.parentNode.replaceChild(tmp.firstChild, root);
  };

  api.refresh = async function () {
    await api.load();
    api.paint();
  };

  /* ------------------------------------------------------------------ view */

  C2.views.photos = async function () {
    if (!st.session) return C2.views.auth('signin');
    if (!st.profile || st.profile.status !== 'active' || !st.blog) {
      C2.setMain('<section class="center-card card" data-photos-gate="1"><div class="big-icon" aria-hidden="true">' + ico('image', 22) + '</div>' +
        '<h1>' + esc(t('gallery.title', 'Photos')) + '</h1>' +
        '<p class="muted">' + esc(t('gallery.gate', 'Photos from your blog posts appear here once your blog is set up.')) + '</p></section>');
      return;
    }
    api.setup({ blogId: st.blog.id, handle: st.profile.handle, isOwner: true, source: 'photos' });
    await api.load();
    await api.loadCategories();
    var s = g();
    C2.setMain('<section class="photos-page" data-photos-page="1">' +
      '<header class="page-head">' +
        '<a class="icon-btn back-btn" href="#/" aria-label="' + esc(t('common.back', 'Back')) + '">' + ico('arrow-left', 18) + '</a>' +
        '<div><h1>' + ico('image', 22) + ' ' + esc(t('gallery.title', 'Photos')) + '</h1>' +
        '<p class="muted">' + esc(t('gallery.subtitle', 'Every photo from your blog posts — same files, no extra storage.')) + '</p></div>' +
      '</header>' +
      api.sectionHtml() +
    '</section>');
  };

  /* --------------------------------------------------------------- actions */

  C2.actions['gallery-filter'] = async function (el) {
    var s = g();
    var key = el.dataset.gkey;
    if (key === 'category') s.categoryId = String(el.value || '');
    else if (key === 'from') s.from = String(el.value || '');
    else if (key === 'to') s.to = String(el.value || '');
    else if (key === 'sort') s.sort = el.value === 'oldest' ? 'oldest' : 'newest';
    await api.refresh();
  };

  C2.actions['gallery-reset'] = async function () {
    var s = g();
    s.categoryId = ''; s.from = ''; s.to = ''; s.sort = 'newest';
    await api.refresh();
  };
})();
