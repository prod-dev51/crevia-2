/* =============================================================================
 * Crevia 2.0 — Data Export (backup): JSON · HTML · TXT · ZIP (with own media)
 * -----------------------------------------------------------------------------
 * The server RPC get_my_export_data(format) returns ONLY the caller's own data
 * (profile, blog, categories, own posts, non-private comments on own posts
 * with author handle only + own private comments, own media ledger) and is
 * rate-limited (3 successful exports / 24h) and size-guarded (500 posts /
 * 100 MB media). This module turns that payload into a download:
 *   · JSON  — the structured payload, pretty-printed
 *   · HTML  — a clean, self-contained archive page (inline CSS, zero external)
 *   · TXT   — a plain-text archive
 *   · ZIP   — pure-JS store-mode archive (js/zip.js): profile.json, posts.json,
 *             categories.json, archive.html, archive.txt + media/ files
 *             (own uploads fetched from storage where permitted, size-capped)
 * Zero libraries, zero CDN, zero paid APIs ($0).
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  if (!C2) return;
  var esc = C2.esc;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }
  function ico(name, size) { return C2.icon(name, size || 18); }

  var FORMATS = ['json', 'html', 'txt', 'zip'];
  var MAX_ZIP_MEDIA_BYTES = 100 * 1024 * 1024; // 100 MB cap for bundled media

  var api = {};
  C2.exporter = api;

  function st() { return C2.state; }

  function expState() {
    var s = st();
    if (!s.exp) s.exp = { busy: null, msg: null, msgKind: 'ok', history: [], historyLoaded: false };
    return s.exp;
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  api.fileName = function (format, data) {
    var handle = (data && data.profile && data.profile.handle) || (st().profile && st().profile.handle) || 'member';
    var d = new Date();
    var stamp = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes());
    return 'crevia2-backup-' + String(handle).replace(/[^a-z0-9_-]/gi, '') + '-' + stamp + '.' + format;
  };

  /* ------------------------------------------------------------ payloads */

  api.buildJson = function (data) {
    return JSON.stringify(data || {}, null, 2);
  };

  function paragraphs(text) {
    var s = String(text || '').replace(/\r\n/g, '\n');
    if (!s.trim()) return '';
    return s.split(/\n{2,}/).map(function (p) {
      return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }

  function fmtWhen(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    try { return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric' }).format(d); }
    catch (e) { return d.toISOString().slice(0, 10); }
  }

  api.buildHtml = function (data) {
    data = data || {};
    var p = data.profile || {};
    var b = data.blog || null;
    var cats = data.categories || [];
    var posts = data.posts || [];
    var comments = data.comments_on_my_posts || [];
    var media = data.media_urls || [];
    var byId = {};
    posts.forEach(function (po) { byId[po.id] = po; });

    var catRows = cats.map(function (c) {
      return '<li>' + esc(c.name) + (c.is_default ? ' <span class="muted">(default)</span>' : '') + ' — <span class="muted">' + esc(c.visibility || 'public') + '</span></li>';
    }).join('');

    var postHtml = posts.map(function (po) {
      var tags = (po.tags || []).map(function (x) { return '<span class="tag">#' + esc(x) + '</span>'; }).join(' ');
      var imgs = (po.images || []).map(function (im) { return '<li><code>' + esc(im.storage_path || '') + '</code> <span class="muted">' + esc(im.mime_type || '') + '</span></li>'; }).join('');
      var poll = po.poll ? ('<div class="poll"><strong>' + esc(t('poll.title', 'Poll')) + ':</strong> ' + esc(po.poll.question || '') +
        ' <ul>' + (po.poll.options || []).map(function (o) { return '<li>' + esc(o.label) + '</li>'; }).join('') + '</ul></div>') : '';
      return '<article class="post" id="post-' + esc(po.id) + '">' +
        '<h2>' + esc(po.title || '') + '</h2>' +
        '<p class="meta">' + esc(fmtWhen(po.published_at || po.created_at)) + ' · ' + esc(po.category_name || po.category || '') +
          ' · ' + esc(po.visibility || 'public') + ' · ' + esc(po.status || '') +
          (po.is_pinned ? ' · ' + esc(t('pin.pinned', 'Pinned')) : '') + '</p>' +
        (tags ? '<p class="tags">' + tags + '</p>' : '') +
        '<div class="content">' + paragraphs(po.content) + '</div>' +
        poll +
        (imgs ? '<details><summary>' + esc(t('gallery.title', 'Photos')) + ' (' + (po.images || []).length + ')</summary><ul>' + imgs + '</ul></details>' : '') +
        '</article>';
    }).join('\n');

    var commentHtml = comments.length ? comments.map(function (c) {
      return '<li><strong>»' + esc(c.author_handle || 'member') + '</strong>' +
        (c.is_private ? ' <em>(' + esc(t('comments.privateBadge', 'Private')) + ')</em>' : '') +
        ' <span class="muted">on ' + esc(c.post_title || '') + ' · ' + esc(fmtWhen(c.created_at)) + '</span><br>' + esc(c.content || '') + '</li>';
    }).join('') : '<li class="muted">' + esc(t('comments.empty', 'No comments yet — be the first.')) + '</li>';

    var mediaHtml = media.map(function (m) {
      return '<li><code>' + esc(m.bucket + '/' + m.storage_path) + '</code> <span class="muted">' + esc(m.kind || '') + ' · ' + esc(C2.fmtBytes ? C2.fmtBytes(m.size_bytes || 0) : (m.size_bytes || 0)) + '</span></li>';
    }).join('');

    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta name="robots" content="noindex,nofollow">' +
      '<title>' + esc(b ? b.name : (p.handle || 'Crevia')) + ' — Crevia 2.0 backup</title>' +
      '<style>' +
      'body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans KR",sans-serif;line-height:1.6;color:#111827;background:#f8faf9;margin:0;padding:24px}' +
      'main{max-width:820px;margin:0 auto}' +
      'header.hero{background:#1f8f6d;color:#fff;border-radius:14px;padding:24px;margin-bottom:20px}' +
      'header.hero h1{margin:0 0 4px;font-size:1.5rem}' +
      '.card{background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:18px 20px;margin-bottom:16px}' +
      'h2{font-size:1.15rem;margin:0 0 6px}' +
      '.meta{color:#6b7280;font-size:.85rem;margin:0 0 10px}' +
      '.tags{margin:0 0 10px}.tag{display:inline-block;background:#f3f4f6;border-radius:999px;padding:1px 8px;font-size:.8rem;margin-right:4px}' +
      '.content p{margin:0 0 10px;white-space:pre-wrap}' +
      '.muted{color:#6b7280}' +
      '.poll{background:#f8faf9;border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px;margin:10px 0}' +
      'ul,ol{padding-left:20px}' +
      'code{background:#f3f4f6;border-radius:6px;padding:1px 5px;font-size:.85em}' +
      'footer{color:#6b7280;font-size:.8rem;text-align:center;margin-top:20px}' +
      '</style></head><body><main>' +
      '<header class="hero"><h1>' + esc(b ? b.name : ('»' + (p.handle || 'member'))) + '</h1>' +
        '<div>' + esc(p.display_name || p.handle || 'Member') + (p.handle ? ' · »' + esc(p.handle) : '') + '</div>' +
        (b && b.tagline ? '<div>' + esc(b.tagline) + '</div>' : '') +
        '<div style="font-size:.8rem;opacity:.85">' + esc(t('export.title', 'Export my data')) + ' · ' + esc(data.generated_at || '') + '</div></header>' +
      '<section class="card"><h2>' + esc(t('settings.group.account', 'Account')) + '</h2>' +
        '<p>' + esc(p.display_name || '') + ' · »' + esc(p.handle || '') + ' · ' + esc(p.email || '') + '</p>' +
        (p.bio ? '<p class="muted">' + esc(p.bio) + '</p>' : '') + '</section>' +
      '<section class="card"><h2>' + esc(t('blog.manage.title', 'Blog management')) + '</h2>' +
        '<p>' + esc(b ? b.name : '') + (b && b.slug ? ' · <code>' + esc(b.slug) + '</code>' : '') + '</p>' +
        (cats.length ? '<ul>' + catRows + '</ul>' : '') + '</section>' +
      '<section class="card"><h2>' + esc(t('blog.posts.title', 'Posts')) + ' <span class="muted">(' + posts.length + ')</span></h2>' + postHtml + '</section>' +
      '<section class="card"><h2>' + esc(t('comments.title', 'Comments')) + ' <span class="muted">(' + comments.length + ')</span></h2><ul>' + commentHtml + '</ul></section>' +
      '<section class="card"><h2>' + esc(t('drawer.storage', 'Storage Usage')) + ' <span class="muted">(' + media.length + ')</span></h2><ul>' + mediaHtml + '</ul></section>' +
      '<footer>Crevia 2.0 · ' + esc(t('export.neverRepostsNote', 'Your own backup — never shared with anyone.')) + '</footer>' +
      '</main></body></html>';
  };

  api.buildTxt = function (data) {
    data = data || {};
    var p = data.profile || {};
    var b = data.blog || {};
    var lines = [];
    var rule = '============================================================';
    lines.push(rule);
    lines.push('CREVIA 2.0 BACKUP — ' + (b.name || ('»' + (p.handle || 'member'))));
    lines.push('Generated: ' + (data.generated_at || ''));
    lines.push(rule);
    lines.push('');
    lines.push('[PROFILE]');
    lines.push('Display name: ' + (p.display_name || ''));
    lines.push('Handle: »' + (p.handle || ''));
    lines.push('Email: ' + (p.email || ''));
    lines.push('Bio: ' + (p.bio || ''));
    lines.push('Country: ' + (p.country_code || '—') + ' (' + (p.country_status || '—') + ')');
    lines.push('');
    lines.push('[BLOG]');
    lines.push('Name: ' + (b.name || '—'));
    lines.push('Slug: ' + (b.slug || '—'));
    lines.push('Tagline: ' + (b.tagline || ''));
    lines.push('');
    lines.push('[CATEGORIES] (' + ((data.categories || []).length) + ')');
    (data.categories || []).forEach(function (c) {
      lines.push('- ' + c.name + (c.is_default ? ' (default)' : '') + ' [' + (c.visibility || 'public') + ']');
    });
    lines.push('');
    lines.push('[POSTS] (' + ((data.posts || []).length) + ')');
    (data.posts || []).forEach(function (po, i) {
      lines.push('');
      lines.push('------------------------------------------------------------');
      lines.push((i + 1) + '. ' + (po.title || '(untitled)'));
      lines.push('Date: ' + fmtWhen(po.published_at || po.created_at) + ' · Category: ' + (po.category_name || po.category || '') +
        ' · Visibility: ' + (po.visibility || '') + ' · Status: ' + (po.status || ''));
      if ((po.tags || []).length) lines.push('Tags: ' + po.tags.map(function (x) { return '#' + x; }).join(' '));
      if (po.poll) lines.push('Poll: ' + po.poll.question + ' -> ' + (po.poll.options || []).map(function (o) { return o.label; }).join(' | '));
      lines.push('');
      lines.push(po.content || '');
    });
    lines.push('');
    lines.push('[COMMENTS ON MY POSTS / OWN PRIVATE COMMENTS] (' + ((data.comments_on_my_posts || []).length) + ')');
    (data.comments_on_my_posts || []).forEach(function (c) {
      lines.push('- »' + (c.author_handle || 'member') + (c.is_private ? ' (private, own)' : '') + ' on "' + (c.post_title || '') + '" · ' + fmtWhen(c.created_at) + ': ' + (c.content || ''));
    });
    lines.push('');
    lines.push('[MEDIA FILES] (' + ((data.media_urls || []).length) + ')');
    (data.media_urls || []).forEach(function (m) {
      lines.push('- ' + m.bucket + '/' + m.storage_path + ' (' + (m.kind || '') + ', ' + (m.size_bytes || 0) + ' bytes)');
    });
    lines.push('');
    lines.push(rule);
    return lines.join('\n') + '\n';
  };

  function sanitizeZipName(path) {
    return String(path || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.\./g, '_');
  }

  api.mediaUrl = function (m) {
    if (!m || !m.bucket || !m.storage_path) return null;
    try {
      var r = st().sb.storage.from(m.bucket).getPublicUrl(m.storage_path);
      return (r && r.data && r.data.publicUrl) || null;
    } catch (e) { return null; }
  };

  /* ZIP: JSON + HTML + TXT + media/ (own uploads only, fetched where permitted). */
  api.buildZip = async function (data) {
    data = data || {};
    var files = [
      { name: 'profile.json', data: JSON.stringify(data.profile || {}, null, 2) },
      { name: 'blog.json', data: JSON.stringify(data.blog || null, null, 2) },
      { name: 'categories.json', data: JSON.stringify(data.categories || [], null, 2) },
      { name: 'posts.json', data: JSON.stringify(data.posts || [], null, 2) },
      { name: 'comments.json', data: JSON.stringify(data.comments_on_my_posts || [], null, 2) },
      { name: 'media_urls.json', data: JSON.stringify(data.media_urls || [], null, 2) },
      { name: 'archive.html', data: api.buildHtml(data) },
      { name: 'archive.txt', data: api.buildTxt(data) },
      { name: 'README.txt', data: 'Crevia 2.0 backup for »' + ((data.profile && data.profile.handle) || 'member') + '\n' +
          'Generated: ' + (data.generated_at || '') + '\n' +
          'Files: profile.json, blog.json, categories.json, posts.json, comments.json, media_urls.json, archive.html, archive.txt, media/*\n' }
    ];
    var included = [], skipped = [];
    var totalBytes = 0;
    var media = data.media_urls || [];
    for (var i = 0; i < media.length; i++) {
      var m = media[i];
      // crevia2-media is a private bucket (028) → sign a short-lived URL as the owner.
      var url = null;
      try {
        if (st().sb && m.bucket && m.storage_path) {
          var sg = await st().sb.storage.from(m.bucket).createSignedUrl(m.storage_path, 300);
          if (sg && sg.data && sg.data.signedUrl) url = sg.data.signedUrl;
        }
      } catch (e0) { url = null; }
      if (!url) url = api.mediaUrl(m);
      if (!url) { skipped.push(m.storage_path || ('media-' + i)); continue; }
      try {
        var res = await fetch(url, { credentials: 'omit' });
        if (!res || !res.ok) { skipped.push(m.storage_path || ('media-' + i)); continue; }
        var buf = await res.arrayBuffer();
        if (totalBytes + buf.byteLength > MAX_ZIP_MEDIA_BYTES) { skipped.push(m.storage_path || ('media-' + i)); continue; }
        totalBytes += buf.byteLength;
        files.push({ name: 'media/' + sanitizeZipName(m.storage_path), data: new Uint8Array(buf) });
        included.push(m.storage_path);
      } catch (e) { skipped.push(m.storage_path || ('media-' + i)); }
    }
    return { bytes: C2.zip.build(files), included: included, skipped: skipped, fileCount: files.length };
  };

  /* ------------------------------------------------------------- download */

  api.download = function (content, filename, mime) {
    var blob = (content instanceof Blob) ? content : new Blob([content], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
    }, 2000);
  };

  /* ------------------------------------------------------------- history */

  api.loadHistory = async function () {
    var s = st();
    var e = expState();
    if (!s.sb || !s.session) return [];
    try {
      var r = await s.sb.from('export_requests')
        .select('id,format,status,post_count,comment_count,media_count,total_bytes,created_at')
        .eq('user_id', s.user.id).eq('status', 'ok')
        .order('created_at', { ascending: false }).limit(10);
      e.history = (!r.error && Array.isArray(r.data)) ? r.data : [];
      e.historyLoaded = true;
    } catch (err) { e.history = []; e.historyLoaded = true; }
    return e.history;
  };

  api.usedLast24h = function () {
    var e = expState();
    var cutoff = Date.now() - 24 * 3600 * 1000;
    var n = 0;
    (e.history || []).forEach(function (h) {
      var ts = h && h.created_at ? new Date(h.created_at).getTime() : 0;
      if (ts >= cutoff && h.status === 'ok') n++;
    });
    return n;
  };

  /* ----------------------------------------------------------- UI helpers */

  function errText(raw) {
    var m = String(raw || '');
    if (m.indexOf('export_rate_limited') >= 0) return t('export.rateLimited', 'Export limit reached — you can export up to 3 times per 24 hours. Please try again later.');
    if (m.indexOf('export_too_large') >= 0) return t('export.tooLarge', 'This backup is too large to export here (limit: 500 posts or 100 MB of media).');
    if (m.indexOf('not_authenticated') >= 0) return t('export.signin', 'Please sign in again.');
    return t('export.error', 'Export failed: {msg}', { msg: m || 'unknown error' });
  }
  api.errText = errText;

  api.run = async function (format) {
    var s = st();
    var e = expState();
    if (!s.sb || !s.session) return;
    format = FORMATS.indexOf(format) >= 0 ? format : 'json';
    if (e.busy) return;
    e.busy = format; e.msg = null; e.msgKind = 'ok'; e.extra = null;
    api.paint();
    try {
      var r = await s.sb.rpc('get_my_export_data', { p_format: format });
      if (r.error) {
        e.msg = errText(r.error.message || r.error);
        e.msgKind = 'danger';
        C2.toast(e.msg, 'danger');
        return;
      }
      var data = r.data || {};
      var name = api.fileName(format, data);
      var extra = '';
      if (format === 'json') {
        api.download(api.buildJson(data), name, 'application/json;charset=utf-8');
      } else if (format === 'html') {
        api.download(api.buildHtml(data), name, 'text/html;charset=utf-8');
      } else if (format === 'txt') {
        api.download(api.buildTxt(data), name, 'text/plain;charset=utf-8');
      } else {
        var z = await api.buildZip(data);
        api.download(z.bytes, name, 'application/zip');
        if (z.skipped.length) extra = ' ' + t('export.mediaSkipped', 'Some media files could not be fetched and were skipped ({n}).', { n: z.skipped.length });
      }
      e.msg = t('export.done', 'Backup downloaded: {name}', { name: name }) + extra;
      e.msgKind = 'ok';
      C2.toast(t('export.done', 'Backup downloaded: {name}', { name: name }));
    } catch (err) {
      e.msg = errText(err && err.message ? err.message : err);
      e.msgKind = 'danger';
      C2.toast(e.msg, 'danger');
    } finally {
      e.busy = null;
      try { await api.loadHistory(); } catch (e2) { /* ignore */ }
      api.paint();
    }
  };

  api.paint = function () {
    var el = document.getElementById('export-panel');
    if (!el) return;
    el.innerHTML = api.panelHtml();
  };

  api.panelHtml = function () {
    var e = expState();
    var used = api.usedLast24h();
    var left = Math.max(0, 3 - used);
    var fmtBtn = function (fmt, label, sub, iconName) {
      var busy = e.busy === fmt;
      return '<button type="button" class="export-btn" data-action="export-run" data-format="' + fmt + '" data-export-format="' + fmt + '"' +
        (e.busy ? ' disabled' : '') + '>' +
        '<span class="export-btn-ico" aria-hidden="true">' + ico(iconName, 20) + '</span>' +
        '<span class="export-btn-text"><strong>' + esc(label) + '</strong><span class="muted small">' + esc(sub) + '</span></span>' +
        (busy ? '<span class="spinner spinner-sm" aria-hidden="true"></span>' : '') + '</button>';
    };
    var msgHtml = e.msg ? '<div class="alert alert-' + (e.msgKind === 'danger' ? 'danger' : 'ok') + ' export-msg" id="export-msg" role="status">' + esc(e.msg) + '</div>' : '<div id="export-msg"></div>';
    var hist = (e.history || []).slice(0, 5).map(function (h) {
      return '<li><span class="badge badge-neutral">' + esc(String(h.format || '').toUpperCase()) + '</span> ' +
        '<span class="muted small">' + esc(C2.fmtDate(h.created_at, true)) + ' · ' + esc(t('export.postsCount', '{n} posts', { n: h.post_count || 0 })) +
        ' · ' + esc(C2.fmtBytes(h.total_bytes || 0)) + '</span></li>';
    }).join('');
    return '<div class="export-panel" data-export-panel="1">' +
      '<p class="help">' + esc(t('export.panelIntro', 'Download a personal backup of your blog. Only your own data is included — nothing is sent to anyone else.')) + '</p>' +
      '<div class="export-grid">' +
        fmtBtn('json', t('export.btn.json', 'Download JSON'), t('export.btn.jsonSub', 'Structured data for developers'), 'file-text') +
        fmtBtn('html', t('export.btn.html', 'Download HTML archive'), t('export.btn.htmlSub', 'Readable page you can open in any browser'), 'layers') +
        fmtBtn('txt', t('export.btn.txt', 'Download TXT'), t('export.btn.txtSub', 'Plain text of every post'), 'type') +
        fmtBtn('zip', t('export.btn.zip', 'Download ZIP (with media)'), t('export.btn.zipSub', 'JSON + HTML + TXT + your photo/video files'), 'download') +
      '</div>' +
      (e.busy ? '<p class="export-busy muted small" role="status"><span class="spinner spinner-sm" aria-hidden="true"></span> ' + esc(t('export.preparing', 'Preparing your backup…')) + '</p>' : '') +
      msgHtml +
      '<div class="export-limit" data-export-remaining="' + left + '"><span class="badge ' + (left > 0 ? 'badge-ok' : 'badge-warn') + '">' + esc(t('export.remaining', '{left} of 3 exports left in the last 24 hours', { left: left })) + '</span></div>' +
      '<div class="export-lists">' +
        '<div><h3 class="h4">' + ico('check', 16) + ' ' + esc(t('export.include.title', 'What is included')) + '</h3><ul class="check-list">' +
          '<li>' + esc(t('export.include.profile', 'Your profile, preferences, default avatar key and blog settings')) + '</li>' +
          '<li>' + esc(t('export.include.posts', 'Every post you wrote — title, body, tags, visibility, polls, image references')) + '</li>' +
          '<li>' + esc(t('export.include.comments', 'Comments on your posts (author handle only) and your own private comments')) + '</li>' +
          '<li>' + esc(t('export.include.media', 'Your uploaded photos and videos (the ZIP bundles the original files)')) + '</li>' +
        '</ul></div>' +
        '<div><h3 class="h4">' + ico('lock', 16) + ' ' + esc(t('export.exclude.title', 'Never included')) + '</h3><ul class="check-list">' +
          '<li>' + esc(t('export.exclude.private', 'Other members’ private comments — never exported, not even on your posts')) + '</li>' +
          '<li>' + esc(t('export.exclude.pii', 'Other members’ emails, IP addresses or account secrets')) + '</li>' +
          '<li>' + esc(t('export.exclude.others', 'Other people’s posts and private data')) + '</li>' +
        '</ul></div>' +
      '</div>' +
      (hist ? '<h3 class="h4">' + esc(t('export.history', 'Recent exports')) + '</h3><ul class="export-history">' + hist + '</ul>' : '') +
      '<p class="help">' + esc(t('export.rateNote', 'Up to 3 exports per 24 hours · max 500 posts or 100 MB of media per export.')) + '</p>' +
    '</div>';
  };

  C2.actions['export-run'] = async function (el) {
    await api.run(el.dataset.format || 'json');
  };
})();
