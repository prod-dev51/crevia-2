/* =============================================================================
 * Crevia 2.0 — On This Day (memories)
 * -----------------------------------------------------------------------------
 * · Shows the member's OWN published posts from the same calendar date 1–5
 *   years ago (timezone-aware, get_on_this_day(tz)).
 * · Rendered in the ☰ Dashboard drawer and on My Blog (#/u/<handle>, owner).
 * · Each memory can be excluded from memories (posts.include_in_memories, via
 *   set_post_include_in_memories) — the post itself is never changed or hidden.
 * · Settings switch On This Day memories (profiles.on_this_day_enabled, via
 *   set_on_this_day_enabled).
 * · READ-ONLY: Crevia NEVER auto-reposts and NEVER notifies anyone — sharing
 *   is always a deliberate, user-initiated action on the post itself.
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
  C2.memory = api;

  function mem() {
    if (!st.memory) st.memory = { items: [], loaded: false, loading: false, error: null };
    return st.memory;
  }

  api.tz = function () {
    try {
      var z = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return z || 'UTC';
    } catch (e) { return 'UTC'; }
  };

  api.enabled = function () {
    if (!st.profile) return true;
    return st.profile.on_this_day_enabled !== false;
  };

  api.load = async function () {
    var m = mem();
    if (!st.sb || !st.session || !st.profile) { m.items = []; m.loaded = true; return m.items; }
    if (!api.enabled()) { m.items = []; m.loaded = true; return m.items; }
    m.loading = true;
    try {
      var r = await st.sb.rpc('get_on_this_day', { p_tz: api.tz() });
      m.items = (!r.error && Array.isArray(r.data)) ? r.data : [];
      m.error = r.error ? String(r.error.message || r.error) : null;
    } catch (e) { m.items = []; m.error = String(e && e.message ? e.message : e); }
    m.loading = false; m.loaded = true;
    return m.items;
  };

  function yearLabel(n) {
    n = Number(n) || 1;
    return n === 1 ? t('memory.yearsAgo1', '1 year ago') : t('memory.yearsAgo', '{n} years ago', { n: n });
  }

  function visibilityNote(v) {
    if (v === 'friends') return ' · ' + t('feed.visibility.friends', 'Friends only');
    if (v === 'private') return ' · ' + t('blog.vis.private', 'Private');
    return '';
  }

  function itemHtml(it) {
    var years = Number(it.years_ago || 1);
    var href = '#/u/' + encodeURIComponent((st.profile && st.profile.handle) || '') + '?post=' + encodeURIComponent(it.post_id);
    return '<article class="memory-item" data-memory-item="1" data-post-id="' + esc(it.post_id) + '" data-years-ago="' + esc(years) + '">' +
      '<span class="memory-year" data-memory-year="' + esc(years) + '">' + ico('history', 16) + '<span>' + esc(yearLabel(years)) + '</span></span>' +
      '<div class="memory-main">' +
        '<a class="memory-title" href="' + href + '">' + esc(it.title || '') + '</a>' +
        (it.excerpt ? '<p class="memory-excerpt muted small">' + esc(it.excerpt) + '</p>' : '') +
        '<p class="memory-meta muted small">' + esc(C2.fmtDate(it.published_at, false)) + esc(visibilityNote(it.visibility)) + '</p>' +
      '</div>' +
      '<button type="button" class="btn small memory-exclude-btn" data-action="memory-exclude" data-post-id="' + esc(it.post_id) + '">' + ico('eye-off', 16) + '<span>' + esc(t('memory.exclude', 'Exclude from memories')) + '</span></button>' +
    '</article>';
  }

  api.itemHtml = itemHtml;

  /* My Blog (owner) card — only when memories exist and the setting is on. */
  api.blogCardHtml = function () {
    if (!api.enabled()) return '';
    var items = (mem().items || []);
    if (!items.length) return '';
    return '<section class="card memory-card" id="memory-card" data-memory-card="1" data-memory-count="' + items.length + '" aria-label="' + esc(t('memory.title', 'On This Day')) + '">' +
      '<div class="memory-head"><h2>' + ico('history', 18) + '<span>' + esc(t('memory.title', 'On This Day')) + '</span> <span class="count-pill" data-memory-count-pill="1">' + items.length + '</span></h2>' +
      '<span class="muted small">' + esc(t('memory.subtitle', 'Posts you published on this date in previous years.')) + '</span></div>' +
      '<div class="memory-list" data-memory-list="1">' + items.map(itemHtml).join('') + '</div>' +
      '<p class="help memory-note" data-memory-note="1">' + ico('lock', 16) + ' ' + esc(t('memory.neverReposts', 'Memories are private to you. Crevia never reposts or notifies anyone automatically.')) + '</p>' +
    '</section>';
  };

  /* ☰ Dashboard drawer section. */
  api.drawerSectionHtml = function () {
    var items = (mem().items || []);
    var head = '<div class="drawer-sec-head"><h3 id="drawer-memory-title">' + esc(t('memory.title', 'On This Day')) + '</h3>' +
      (api.enabled() && items.length ? '<span class="count-pill" data-memory-count-pill="1">' + items.length + '</span>' : '') + '</div>';
    if (!api.enabled()) {
      return '<section class="drawer-section memory-drawer" id="drawer-memory" data-drawer-memory="1" data-memory-enabled="false" aria-labelledby="drawer-memory-title">' + head +
        '<p class="help memory-off-note" data-memory-off-note="1">' + esc(t('memory.settingsOff', 'On This Day memories are turned off in Settings.')) +
        ' <a class="link-btn" href="#/settings">' + esc(t('memory.openSettings', 'Open Settings')) + '</a></p></section>';
    }
    var body = items.length
      ? '<div class="memory-list memory-list-drawer" data-memory-list="1">' + items.map(itemHtml).join('') + '</div>' +
        '<p class="help memory-note" data-memory-note="1">' + ico('lock', 16) + ' ' + esc(t('memory.neverReposts', 'Memories are private to you. Crevia never reposts or notifies anyone automatically.')) + '</p>'
      : '<p class="help memory-empty-note" data-memory-empty-note="1">' + esc(t('memory.empty', 'No memories from this date yet — your older posts will appear here on their anniversary.')) + '</p>';
    return '<section class="drawer-section memory-drawer" id="drawer-memory" data-drawer-memory="1" data-memory-enabled="true" aria-labelledby="drawer-memory-title">' + head + body + '</section>';
  };

  /* After an exclude: drop the rows in place (drawer + My Blog card). */
  function afterExclude(postId) {
    var m = mem();
    m.items = (m.items || []).filter(function (x) { return String(x.post_id) !== String(postId); });
    var sel = '[data-memory-item][data-post-id="' + String(postId).replace(/"/g, '\\"') + '"]';
    var nodes = document.querySelectorAll(sel);
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var list = node.parentNode;
      if (node.parentNode) node.parentNode.removeChild(node);
      if (list && list.classList.contains('memory-list') && !list.children.length) {
        var holder = list.closest('[data-memory-card], [data-drawer-memory]');
        var emptyP = document.createElement('p');
        emptyP.className = 'help memory-empty-note';
        emptyP.setAttribute('data-memory-empty-note', '1');
        emptyP.textContent = t('memory.empty', 'No memories from this date yet — your older posts will appear here on their anniversary.');
        list.parentNode.replaceChild(emptyP, list);
        if (holder) holder.setAttribute('data-memory-count', '0');
      }
    }
    document.querySelectorAll('[data-memory-count-pill]').forEach(function (el) { el.textContent = String(m.items.length); });
    document.querySelectorAll('[data-memory-card]').forEach(function (el) { el.setAttribute('data-memory-count', String(m.items.length)); });
  }

  C2.actions['memory-exclude'] = async function (el) {
    var pid = el.dataset.postId;
    if (!pid) return;
    el.disabled = true;
    var r = await st.sb.rpc('set_post_include_in_memories', { p_post_id: pid, p_include: false });
    if (r.error) {
      el.disabled = false;
      C2.toast(t('memory.toast.error', 'Could not update that memory — please try again.'), 'danger');
      return;
    }
    afterExclude(pid);
    C2.toast(t('memory.toast.excluded', 'Excluded from memories — the post itself is unchanged.'));
  };

  /* Settings switch (server-side profiles.on_this_day_enabled). */
  C2.actions['memory-toggle'] = async function (el) {
    if (!st.profile) return;
    var next = !(st.profile.on_this_day_enabled !== false);
    el.disabled = true;
    var r = await st.sb.rpc('set_on_this_day_enabled', { p_enabled: next });
    el.disabled = false;
    if (r.error) { C2.toast(t('memory.toast.error', 'Could not update that memory — please try again.'), 'danger'); return; }
    st.profile.on_this_day_enabled = next;
    st.memory = { items: [], loaded: false, loading: false, error: null };
    if (next) { try { await api.load(); } catch (e) { /* ignore */ } }
    C2.toast(next ? t('memory.toast.settingOn', 'On This Day memories: ON') : t('memory.toast.settingOff', 'On This Day memories: OFF'));
    if (C2.parseRoute().parts[0] === 'settings') await C2.rerenderKeepScroll();
  };
})();
