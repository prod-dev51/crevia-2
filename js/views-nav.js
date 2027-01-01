/* =============================================================================
 * Crevia 2.0 — navigation views + Hamburger menu personal dashboard drawer
 * Bottom tabs: Home · Explore · Write · Friends · Alerts
 * Drawer: profile + real visitor stats (free for all) · quick actions · blog
 *         stats (7-day chart) · content · service menu · language/theme
 * Home is the content-based post feed (js/feed.js); Explore & Search filter by
 * Country AND Interest Category / Tag. No people suggestions anywhere.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }

  /* ------------------------------------------------------------- tiny helpers */

  function dayLabel(dateStr) {
    try {
      var d = new Date(dateStr + 'T00:00:00');
      var loc = window.C2_I18N.current === 'ko' ? 'ko-KR' : 'en-US';
      return new Intl.DateTimeFormat(loc, { weekday: 'short' }).format(d);
    } catch (e) { return String(dateStr || '').slice(5); }
  }
  function shortDate(dateStr) {
    var s = String(dateStr || '');
    return s.length >= 10 ? s.slice(5).replace('-', '/') : s;
  }

  C2.fetchPublicBlogs = async function () {
    var sb = C2.state.sb;
    if (!sb) return [];
    try {
      var baseCols = 'id,handle,display_name,avatar_url,bio,created_at,has_public_blog';
      function selectProfs() {
        var extra = (C2.state.publicCountrySupported ? ',country_code,country_status' : '') +
          (C2.state.publicAvatarKeySupported !== false ? ',default_avatar_key' : '') +
          (C2.state.publicOfficialRoleSupported !== false ? ',official_role' : '');
        return sb.from('public_profiles').select(baseCols + extra).eq('has_public_blog', true).limit(60);
      }
      var profRes = await selectProfs();
      if (profRes.error) {
        var pmsg = String(profRes.error.message || '');
        var retry = false;
        if (C2.state.publicCountrySupported && (profRes.error.code === '42703' || /country_/.test(pmsg))) { C2.state.publicCountrySupported = false; retry = true; }
        if (C2.state.publicAvatarKeySupported !== false && /default_avatar_key/.test(pmsg)) { C2.state.publicAvatarKeySupported = false; retry = true; }
        if (C2.state.publicOfficialRoleSupported !== false && /official_role/.test(pmsg)) { C2.state.publicOfficialRoleSupported = false; retry = true; }
        if (retry) profRes = await selectProfs();
      }

      // Official AI accounts (»crevibot · »guardian): one-language short bio from
      // the public whitelist RPC — never the old legacy tagline/bio text.
      var officialBios = {};
      try {
        var offRoles = (profRes.data || []).filter(function (p) { return p.official_role === 'crevibot' || p.official_role === 'guardian'; });
        for (var oi = 0; oi < offRoles.length; oi++) {
          var ofRole = offRoles[oi].official_role;
          var oRes = await sb.rpc(ofRole === 'guardian' ? 'get_guardian_public_profile' : 'get_crevibot_public_profile');
          if (!oRes.error && oRes.data && typeof oRes.data === 'object') officialBios[ofRole] = { en: oRes.data.short_bio_en || '', ko: oRes.data.short_bio_ko || '' };
        }
      } catch (eOff) { /* official bio is optional */ }
      var blogsRes = await sb.from('blogs').select('id,owner_id,name,slug,tagline,description,is_public,is_suspended,created_at').eq('is_public', true).eq('is_suspended', false).limit(60);
      var blogs = blogsRes.data || [];
      var byOwner = {};
      blogs.forEach(function (b) { byOwner[b.owner_id] = b; });
      // Content topics per blog (from published PUBLIC posts) — used only for the
      // Interest Category / Tag filters, never for people suggestions.
      var topics = {};
      try {
        var postsRes = await sb.from('posts').select('author_id,category,tags').eq('status', 'published').eq('visibility', 'public').limit(500);
        if (!postsRes.error) {
          (postsRes.data || []).forEach(function (po) {
            var tp = topics[po.author_id] || (topics[po.author_id] = { categories: [], tags: [] });
            if (po.category && tp.categories.indexOf(po.category) < 0) tp.categories.push(po.category);
            (po.tags || []).forEach(function (tg) { if (tp.tags.indexOf(tg) < 0) tp.tags.push(tg); });
          });
        }
      } catch (e2) { /* topics are optional */ }
      return (profRes.data || []).map(function (p) {
        var tp = topics[p.id] || { categories: [], tags: [] };
        return { profile: p, blog: byOwner[p.id] || null, categories: tp.categories, tags: tp.tags, officialBio: officialBios[p.official_role] || null };
      }).filter(function (x) { return !!x.blog; });
    } catch (e) { return []; }
  };

  function blogCardHtml(item) {
    var p = item.profile; var b = item.blog;
    var verified = C2.country && C2.country.isVerified(p);
    var badge = C2.country ? C2.country.badge(p) : '';
    var topicChips = '';
    if (item.categories && item.categories.length) {
      var firstCat = item.categories[0];
      topicChips = '<span class="topic-chip topic-category" data-category="' + esc(firstCat) + '">' + esc(C2.friends ? C2.friends.categoryLabel(firstCat) : firstCat) + '</span>';
      (item.tags || []).slice(0, 2).forEach(function (tg) {
        topicChips += ' <span class="topic-chip topic-tag" data-tag="' + esc(tg) + '">#' + esc(tg) + '</span>';
      });
    }
    var card = (function () {
      var isOfficial = (p.official_role === 'crevibot' || p.official_role === 'guardian');
      var ko = !!(window.C2_I18N && window.C2_I18N.current === 'ko');
      var intro = isOfficial
        ? ((item.officialBio && (ko ? item.officialBio.ko : item.officialBio.en)) || '')
        : (b.tagline || '');
      var href = isOfficial ? ('#/c/' + encodeURIComponent(p.handle)) : ('#/u/' + encodeURIComponent(p.handle));
      return '<a class="blog-card card' + (isOfficial ? ' blog-card-official' : '') + '" href="' + href + '" data-country-card="1" data-country-code="' + esc(verified ? String(p.country_code).toUpperCase() : '') + '" data-country-verified="' + (verified ? 'true' : 'false') + '"' + (isOfficial ? ' data-official-card="' + esc(p.official_role) + '"' : '') + '>' +
        '<div class="blog-card-top">' + C2.avatarHtml(p, 'avatar-md') +
          '<div class="blog-card-who"><span class="blog-card-name"><strong>' + esc(p.display_name || p.handle) + '</strong>' + (isOfficial ? ' ' + C2.officialBadge() : '') + badge + '</span><span class="muted small">»' + esc(p.handle) + '</span></div>' +
        '</div>' +
        '<h3>' + esc(b.name) + '</h3>' +
        (intro ? '<p class="tagline">' + esc(intro) + '</p>' : '') +
        (topicChips ? '<p class="blog-card-topics">' + topicChips + '</p>' : '') +
        (!isOfficial && p.bio ? '<p class="muted small clamp-2">' + esc(p.bio) + '</p>' : '') +
      '</a>';
    })();
    // Mutual friend button on blog cards (signed-in members only — never on your own card)
    var friendBtn = (C2.friends && st.session) ? C2.friends.friendButtonHtml(p, { size: 'sm' }) : '';
    if (!friendBtn) return card;
    var rel = C2.friends.relation(p.id);
    return '<div class="blog-card-wrap" data-author-id="' + esc(p.id) + '" data-friend-state="' + esc(rel.state) + '">' + card +
      '<div class="blog-card-action" data-card-action="friend">' + friendBtn + '</div></div>';
  }

  function countryFilterOf(scope) {
    var f = (st.countryFilter && st.countryFilter[scope]) || 'all';
    return f;
  }
  function topicFilterOf(scope) {
    var f = (st.topicFilter && st.topicFilter[scope]) || 'all';
    return f;
  }

  function presentCountryCodes(list) {
    var codes = [];
    (list || []).forEach(function (item) {
      var p = item.profile || {};
      if (C2.country && C2.country.isVerified(p)) {
        var c = String(p.country_code).toUpperCase();
        if (codes.indexOf(c) < 0) codes.push(c);
      }
    });
    return codes;
  }

  function presentTopics(list) {
    var cats = [], tags = [];
    (list || []).forEach(function (it) {
      (it.categories || []).forEach(function (c) { if (cats.indexOf(c) < 0) cats.push(c); });
      (it.tags || []).forEach(function (tg) { if (tags.indexOf(tg) < 0) tags.push(tg); });
    });
    var order = (C2.friends && C2.friends.CATEGORIES) ? C2.friends.CATEGORIES : [];
    cats.sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia < 0) ia = 999; if (ib < 0) ib = 999;
      return ia - ib || String(a).localeCompare(String(b));
    });
    tags.sort();
    return { categories: cats, tags: tags };
  }

  function matchesTopic(it, topic) {
    if (!topic || topic === 'all') return true;
    var i = topic.indexOf(':');
    var kind = i > 0 ? topic.slice(0, i) : 'category';
    var val = i > 0 ? topic.slice(i + 1) : topic;
    if (kind === 'tag') return (it.tags || []).indexOf(val) >= 0;
    return (it.categories || []).indexOf(val) >= 0;
  }

  function topicSelectHtml(scope, selected, list) {
    var pt = presentTopics(list);
    var opts = ['<option value="all"' + (selected === 'all' ? ' selected' : '') + '>' + esc(t('topic.filter.all', 'All topics')) + '</option>'];
    if (pt.categories.length) {
      opts.push('<optgroup label="' + esc(t('topic.filter.categories', 'Categories')) + '">');
      pt.categories.forEach(function (c) {
        var v = 'category:' + c;
        opts.push('<option value="' + esc(v) + '"' + (selected === v ? ' selected' : '') + '>' + esc(C2.friends ? C2.friends.categoryLabel(c) : c) + '</option>');
      });
      opts.push('</optgroup>');
    }
    if (pt.tags.length) {
      opts.push('<optgroup label="' + esc(t('topic.filter.tags', 'Tags')) + '">');
      pt.tags.forEach(function (tg) {
        var v = 'tag:' + tg;
        opts.push('<option value="' + esc(v) + '"' + (selected === v ? ' selected' : '') + '>#' + esc(tg) + '</option>');
      });
      opts.push('</optgroup>');
    }
    return '<select class="input topic-filter-select" id="' + esc(scope) + '-topic-filter" data-change="topic-filter" data-scope="' + esc(scope) + '" aria-label="' + esc(t('topic.filter.label', 'Filter by interest category or tag')) + '">' + opts.join('') + '</select>';
  }

  function filterExplore(list) {
    var cf = countryFilterOf('explore'); var tf = topicFilterOf('explore');
    return (list || []).filter(function (it) { return C2.country.matches(it.profile, cf) && matchesTopic(it, tf); });
  }

  function exploreCardsHtml(list) {
    var cf = countryFilterOf('explore'); var tf = topicFilterOf('explore');
    var filtered = filterExplore(list);
    if (!filtered.length) {
      var msg = tf !== 'all' ? t('explore.emptyFiltered', 'No public blogs match these interest filters yet.')
        : (cf === 'all' ? t('explore.empty') : t('country.filter.empty'));
      return '<div class="card empty-card"><p class="empty">' + esc(msg) + '</p></div>';
    }
    return filtered.map(blogCardHtml).join('');
  }

  function renderExploreList() {
    var list = st._exploreList || [];
    var box = document.getElementById('explore-list');
    if (box) box.innerHTML = exploreCardsHtml(list);
    var cnt = document.getElementById('explore-count');
    if (cnt) cnt.innerHTML = C2.badge(t('country.filter.count', '{n} of {total} blogs', { n: filterExplore(list).length, total: list.length }), 'info');
  }

  function applySearch(qRaw) {
    var box = document.getElementById('search-results');
    if (!box) return;
    var q = String(qRaw || '').trim().toLowerCase();
    var cf = countryFilterOf('search');
    var tf = topicFilterOf('search');
    // Crevia handle prefix is » — accept »handle (and legacy @handle) searches too.
    var qn = q.replace(/^[»@]+\s*/, '');
    if (!q && !qn && cf === 'all' && tf === 'all') { box.innerHTML = '<p class="help">' + esc(t('search.hint')) + '</p>'; return; }
    q = qn;
    var list = (st._searchList || []).filter(function (item) {
      var p = item.profile; var b = item.blog;
      if (C2.country && !C2.country.matches(p, cf)) return false;
      if (!matchesTopic(item, tf)) return false;
      if (!q) return true;
      return String(p.handle || '').toLowerCase().indexOf(q) >= 0 ||
        String(p.display_name || '').toLowerCase().indexOf(q) >= 0 ||
        String(b.name || '').toLowerCase().indexOf(q) >= 0 ||
        String(b.tagline || '').toLowerCase().indexOf(q) >= 0 ||
        (item.categories || []).join(' ').toLowerCase().indexOf(q) >= 0 ||
        (item.tags || []).join(' ').toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) { box.innerHTML = '<p class="empty">' + esc(q ? t('search.empty', null, { q: String(qRaw || '').trim() }) : t('search.emptyFiltered', 'No public blogs match these filters yet.')) + '</p>'; return; }
    box.innerHTML = '<p class="help">' + esc(t('search.count', null, { n: list.length })) + '</p><div class="blog-grid">' + list.map(blogCardHtml).join('') + '</div>';
  }

  function ensureAdConfig() {
    if (!st.adConfig && C2.ads && C2.ads.load) return C2.ads.load();
    return Promise.resolve();
  }

  /* ================================================================ views */

  function ico(name, size) { return C2.icon(name, size || 20); }

  /* Home = content-based Post Recommendation feed (js/feed.js).
   * 4 tabs: Recommended · Friends · Popular · Latest — zero people suggestions. */
  C2.views.home = async function () {
    var seq = st.renderSeq;
    // Keep the home shortcut unread badge fresh on every visit to Home.
    if (C2.messages && C2.messages.refreshUnread) { try { await C2.messages.refreshUnread(); } catch (e) { /* ignore */ } }
    await ensureAdConfig();
    if (C2.feed && C2.feed.view) { await C2.feed.view(seq); return; }
    C2.setMain('<section class="home-page stack"><div class="card empty-card"><p class="empty">Feed unavailable.</p></div></section>');
  };

  C2.views.explore = async function () {
    var seq = st.renderSeq;
    await ensureAdConfig();
    var list = await C2.fetchPublicBlogs();
    if (seq !== st.renderSeq) return;
    var route = C2.parseRoute();
    if (route.query && route.query.country) {
      var qc = String(route.query.country).trim();
      if (st.countryFilter) st.countryFilter.explore = qc.toLowerCase() === 'unverified' ? 'unverified' : qc.toUpperCase();
    }
    if (!st.topicFilter) st.topicFilter = { explore: 'all', search: 'all' };
    st._exploreList = list;
    var filter = countryFilterOf('explore');
    var topic = topicFilterOf('explore');
    var cards = exploreCardsHtml(list);
    var filteredCount = filterExplore(list).length;
    // No banner ads on Explore/Search — allowed banner surfaces are ONLY the
    // home feed and the public blog/post view (see js/ads.js isSurfaceAllowed).
    var countLabel = t('country.filter.count', '{n} of {total} blogs', { n: filteredCount, total: list.length });
    var html = '<section class="explore-page stack">' +
      '<header class="page-head"><div><p class="eyebrow">' + esc(t('explore.eyebrow')) + '</p><h1>' + esc(t('explore.title')) + '</h1><p class="muted">' + esc(t('explore.sub')) + '</p></div><span id="explore-count">' + C2.badge(countLabel, 'info') + '</span></header>' +
      '<div class="card country-filter-bar" data-country-filter-bar="explore">' +
        '<label class="field country-filter-field"><span class="label">' + esc(t('country.filter.label')) + '</span>' + C2.country.filterSelectHtml('explore', filter, presentCountryCodes(list)) + '</label>' +
        '<label class="field country-filter-field topic-filter-field"><span class="label">' + esc(t('topic.filter.label')) + '</span>' + topicSelectHtml('explore', topic, list) + '</label>' +
        '<p class="help">' + esc(t('country.disclosure.scope')) + '</p>' +
      '</div>' +
      '<div id="explore-list" class="blog-grid">' + cards + '</div>' +
    '</section>';
    C2.setMain(html);
  };

  C2.actions['country-filter'] = function (el) {
    var scope = el.dataset.scope === 'search' ? 'search' : 'explore';
    var val = el.value || 'all';
    if (!st.countryFilter) st.countryFilter = { explore: 'all', search: 'all' };
    st.countryFilter[scope] = val;
    if (scope === 'explore') {
      renderExploreList();
    } else {
      var input = document.getElementById('search-input');
      applySearch(input ? input.value : '');
    }
  };

  C2.actions['topic-filter'] = function (el) {
    var scope = el.dataset.scope === 'search' ? 'search' : 'explore';
    var val = el.value || 'all';
    if (!st.topicFilter) st.topicFilter = { explore: 'all', search: 'all' };
    st.topicFilter[scope] = val;
    if (scope === 'explore') {
      renderExploreList();
    } else {
      var input = document.getElementById('search-input');
      applySearch(input ? input.value : '');
    }
  };

  C2.views.write = function () {
    C2.setMain('<section class="stack narrow">' +
      '<div class="center-card card coming-card"><div class="big-icon" aria-hidden="true">' + ico('pen-line', 22) + '</div>' +
      '<p class="eyebrow">' + esc(t('write.eyebrow')) + '</p><h1>' + esc(t('write.title')) + ' · ' + C2.badge(t('common.comingSoon'), 'neutral') + '</h1>' +
      '<p class="muted">' + esc(t('write.body')) + '</p>' +
      '<div class="btn-row center"><a class="btn primary" href="#/explore">' + esc(t('home.exploreCta')) + '</a><a class="btn" href="#/home">' + esc(t('nav.home')) + '</a></div></div>' +
    '</section>');
  };

  /* The one-way Following feed is gone — /following redirects to the mutual Friends view. */
  C2.views.following = function () { C2.redirectTo('/friends'); };

  C2.views.alerts = async function () {
    var seq = st.renderSeq;
    var sb = st.sb;
    var res = await sb.from('notifications').select('id,type,title,body,link,is_read,read_at,created_at,payload_json').eq('recipient_id', st.user.id).order('created_at', { ascending: false }).limit(50);
    if (seq !== st.renderSeq) return;
    var rows = res.error ? [] : (res.data || []);
    st.unreadCount = rows.filter(function (n) { return !n.is_read; }).length;
    var unread = st.unreadCount;
    // Actor avatars (C2.avatars.resolve) for friend notifications — never people suggestions.
    var actorIds = [];
    rows.forEach(function (n) {
      var pl = n.payload_json || {};
      var aid = pl.sender_id || pl.user_id;
      if (aid && actorIds.indexOf(aid) < 0) actorIds.push(aid);
    });
    var profMap = {};
    if (actorIds.length) {
      try {
        var pr = await sb.from('public_profiles').select('id,handle,display_name,avatar_url,country_code,country_status,default_avatar_key').in('id', actorIds).limit(100);
        if (pr.error && /default_avatar_key/.test(String(pr.error.message || ''))) {
          pr = await sb.from('public_profiles').select('id,handle,display_name,avatar_url,country_code,country_status').in('id', actorIds).limit(100);
        }
        if (!pr.error) (pr.data || []).forEach(function (p) { profMap[p.id] = p; });
      } catch (e) { /* avatars are optional */ }
    }
    if (seq !== st.renderSeq) return;
    var list = rows.map(function (n) {
      var href = (n.link && /^\//.test(n.link)) ? ('#' + n.link) : null;
      var typeLabel = n.type === 'friend_request' ? t('alerts.type.friendRequest', 'Friend request')
        : n.type === 'friend_accepted' ? t('alerts.type.friendAccepted', 'New friend')
        : n.type === 'message' ? t('alerts.type.message', 'Message') : n.type;
      var typeKind = n.type === 'support_ticket' ? 'warn' : n.type === 'signup_request' ? 'info'
        : n.type === 'friend_request' ? 'warn' : n.type === 'friend_accepted' ? 'ok' : n.type === 'message' ? 'info' : 'neutral';
      var pl = n.payload_json || {};
      var actor = profMap[pl.sender_id || pl.user_id];
      var actorAvatar = actor ? '<div class="notif-avatar" data-notif-avatar="1">' + C2.avatarHtml(actor, 'avatar-sm') + '</div>' : '';
      return '<article class="card notif-card' + (n.is_read ? ' is-read' : '') + (actorAvatar ? ' has-actor' : '') + '" data-notif-id="' + esc(n.id) + '" data-notif-type="' + esc(n.type) + '">' + actorAvatar +
        '<div class="notif-main">' +
        '<header class="ticket-head"><h3>' + esc(n.title) + '</h3><span class="ticket-badges">' + C2.badge(typeLabel, typeKind) +
        (n.is_read ? ' ' + C2.badge(t('alerts.read'), 'neutral') : ' ' + C2.badge(t('alerts.unread'), 'ok')) + '</span></header>' +
        (n.body ? '<p class="pre-wrap notif-body">' + esc(n.body) + '</p>' : '') +
        '<p class="ticket-meta">' + C2.timeHtml(n.created_at) + '</p>' +
        '<div class="btn-row">' + (href ? '<a class="btn small" href="' + href + '">' + esc(t('alerts.open', 'Open')) + '</a>' : '') +
        (!n.is_read ? '<button type="button" class="btn small" data-action="alert-read" data-id="' + esc(n.id) + '">' + esc(t('alerts.markRead')) + '</button>' : '') +
        '</div></div></article>';
    }).join('');
    C2.setMain('<section class="alerts-page stack narrow">' +
      '<header class="page-head"><div><p class="eyebrow">' + esc(t('alerts.eyebrow')) + '</p><h1>' + esc(t('alerts.title')) + '</h1><p class="muted">' + esc(t('alerts.sub')) + '</p></div>' +
      (unread > 0 ? C2.badge(unread + ' ' + t('alerts.unread').toLowerCase(), 'ok') : C2.badge('0', 'neutral')) + '</header>' +
      (list ? '<div class="notif-list">' + list + '</div>' : '<div class="card empty-card"><p class="empty">' + esc(t('alerts.empty')) + '</p></div>') +
    '</section>');
    C2.renderTopbar(); // refresh unread badge on the bottom nav
  };

  C2.actions['alert-read'] = async function (el) {
    var id = el.dataset.id;
    el.disabled = true;
    var res = await st.sb.from('notifications').update({ is_read: true, read_at: new Date().toISOString() }).eq('id', id).select('id,is_read').single();
    if (res.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(res.error.message), 'danger'); return; }
    C2.toast(t('alerts.markedRead', 'Marked as read'));
    await C2.views.alerts();
  };

  C2.views.search = async function () {
    var seq = st.renderSeq;
    var list = await C2.fetchPublicBlogs();
    if (seq !== st.renderSeq) return;
    st._searchList = list;
    C2.setMain('<section class="search-page stack narrow">' +
      '<header class="page-head"><div><p class="eyebrow">' + esc(t('search.eyebrow')) + '</p><h1>' + esc(t('search.title')) + '</h1></div></header>' +
      '<div class="card search-card">' +
        '<label class="field"><span class="label sr-only">' + esc(t('nav.search')) + '</span>' +
        '<span class="input-prefix"><span class="prefix" aria-hidden="true">' + ico('search', 18) + '</span><input class="input" id="search-input" type="search" autocomplete="off" placeholder="' + esc(t('search.placeholder')) + '" data-input="search-input" aria-label="' + esc(t('search.placeholder')) + '"></span></label>' +
        '<div class="search-filter-row" data-country-filter-bar="search" data-topic-filter-bar="search">' +
          '<label class="field country-filter-field"><span class="label">' + esc(t('country.filter.label')) + '</span>' + C2.country.filterSelectHtml('search', countryFilterOf('search'), presentCountryCodes(list)) + '</label>' +
          '<label class="field country-filter-field topic-filter-field"><span class="label">' + esc(t('topic.filter.label')) + '</span>' + topicSelectHtml('search', topicFilterOf('search'), list) + '</label>' +
        '</div>' +
        '<div id="search-results" class="search-results" aria-live="polite"><p class="help">' + esc(t('search.hint')) + '</p></div>' +
      '</div>' +
    '</section>');
    var input = document.getElementById('search-input');
    if (input) { try { input.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  };

  C2.actions['search-input'] = function (el) { applySearch(el.value); };

  /* =============================================================== drawer */

  function lineChartSvg(days, tab) {
    var list = days || [];
    var vals = list.map(function (d) { return Number(d[tab] || 0); });
    var n = list.length;
    var sum = vals.reduce(function (a, b) { return a + b; }, 0);
    var max = Math.max.apply(null, vals.concat([0]));
    var W = 320, H = 148;
    var left = 30, right = 14, top = 22, bottom = 26;
    var plotW = W - left - right;
    var plotH = H - top - bottom;
    var base = top + plotH;
    var scaleMax = max > 0 ? max : 1;
    var stepX = n > 1 ? plotW / (n - 1) : 0;
    function px(i) { return n > 1 ? left + stepX * i : left + plotW / 2; }
    function py(v) { return base - (v / scaleMax) * plotH; }

    /* subtle horizontal hairline grid (0 → max) */
    var grid = '';
    for (var g = 0; g <= 3; g++) {
      var gy = top + (plotH * g) / 3;
      grid += '<line class="chart-grid-line' + (g === 3 ? ' is-base' : '') + '" x1="' + left + '" x2="' + (W - right) + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '"/>';
    }
    var axis = '';
    if (max > 0) {
      axis += '<text class="chart-axis-val" x="' + (left - 7) + '" y="' + (top + 3) + '" text-anchor="end">' + max + '</text>';
      axis += '<text class="chart-axis-val" x="' + (left - 7) + '" y="' + (base + 3) + '" text-anchor="end">0</text>';
    }

    var pts = vals.map(function (v, i) { return [px(i), py(v)]; });
    var lineD = '';
    if (n > 1) {
      lineD = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
      for (var i = 0; i < n - 1; i++) {
        var p0 = pts[i - 1] || pts[i];
        var p1 = pts[i];
        var p2 = pts[i + 1];
        var p3 = pts[i + 2] || p2;
        var c1x = p1[0] + (p2[0] - p0[0]) / 6;
        var c1y = Math.max(top, Math.min(base, p1[1] + (p2[1] - p0[1]) / 6));
        var c2x = p2[0] - (p3[0] - p1[0]) / 6;
        var c2y = Math.max(top, Math.min(base, p2[1] - (p3[1] - p1[1]) / 6));
        lineD += ' C' + c1x.toFixed(1) + ' ' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ' ' + c2y.toFixed(1) + ' ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
      }
    }
    var isEmpty = sum <= 0;
    var area = '';
    if (!isEmpty && n > 1) {
      var areaD = lineD + ' L' + pts[n - 1][0].toFixed(1) + ' ' + base.toFixed(1) + ' L' + pts[0][0].toFixed(1) + ' ' + base.toFixed(1) + ' Z';
      area = '<defs><linearGradient id="c2StatsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" class="chart-area-stop-a"/><stop offset="100%" class="chart-area-stop-b"/></linearGradient></defs>' +
        '<path class="chart-area" d="' + areaD + '" fill="url(#c2StatsFill)"/>';
    }
    var peakIdx = -1;
    if (!isEmpty) { for (var k = 0; k < n; k++) { if (vals[k] === max) { peakIdx = k; break; } } }
    var dots = '', labels = '';
    for (var j = 0; j < n; j++) {
      var v = vals[j];
      var cx = pts[j][0], cy = pts[j][1];
      var isPeak = j === peakIdx;
      dots += '<circle class="chart-dot' + (v === 0 ? ' is-zero' : '') + (isPeak ? ' is-peak' : '') + '" data-date="' + esc(list[j].date || '') + '" data-value="' + v + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (isPeak ? 4 : 3) + '"><title>' + esc((list[j].date || '') + ': ' + v) + '</title></circle>';
      if (v > 0) labels += '<text class="chart-val' + (isPeak ? ' is-peak' : '') + '" x="' + cx.toFixed(1) + '" y="' + Math.max(11, cy - 9).toFixed(1) + '" text-anchor="middle">' + v + '</text>';
      labels += '<text class="chart-day" x="' + cx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(dayLabel(list[j].date)) + '</text>';
    }
    var label = t('drawer.chartLabel', '7-day {tab} chart', { tab: tab === 'visitors' ? t('drawer.tabVisitors') : t('drawer.tabViews') });
    var svg = '<svg class="stats-chart' + (isEmpty ? ' is-empty' : '') + '" data-empty="' + (isEmpty ? 'true' : 'false') + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label) + '" preserveAspectRatio="xMidYMid meet">' +
      grid + axis + area + '<path class="chart-line' + (isEmpty ? ' is-zero' : '') + '" d="' + lineD + '"/>' + dots + labels + '</svg>';
    return svg + (isEmpty ? '<p class="chart-caption" role="status">' + esc(t('drawer.chartEmpty')) + '</p>' : '');
  }

  function drawerFootHtml() {
    var lang = window.C2_I18N.current === 'ko' ? 'ko' : 'en';
    var dark = C2.currentTheme() === 'dark';
    return '<footer class="drawer-foot">' +
      '<div class="drawer-lang" role="group" aria-label="' + esc(t('drawer.language')) + '">' +
        '<span class="drawer-foot-label">' + esc(t('drawer.language')) + '</span>' +
        '<button type="button" class="lang-btn' + (lang === 'en' ? ' active' : '') + '" data-action="drawer-lang" data-lang="en" aria-pressed="' + (lang === 'en') + '">EN</button>' +
        '<button type="button" class="lang-btn' + (lang === 'ko' ? ' active' : '') + '" data-action="drawer-lang" data-lang="ko" aria-pressed="' + (lang === 'ko') + '">KO</button>' +
      '</div>' +
      '<button type="button" class="btn small drawer-theme" id="drawer-theme-toggle" data-action="theme-toggle">' + C2.icon(dark ? 'sun' : 'moon', 18) + '<span>' + esc(dark ? t('drawer.lightMode') : t('drawer.darkMode')) + '</span></button>' +
      (st.session ? '<button type="button" class="link-btn drawer-logout" data-action="signout">' + esc(t('settings.row.logout.label')) + '</button>' : '') +
      '<span class="beta-bar drawer-beta">' + esc(t('app.betaBar')) + '</span>' +
    '</footer>';
  }

  function memberDrawer() {
    var p = st.profile || {};
    var g = C2.gate();
    var stats = st.myStats || {};
    var tab = st.drawerStatsTab === 'visitors' ? 'visitors' : 'views';
    var days = Array.isArray(stats.days) ? stats.days : [];
    var chart = days.length
      ? lineChartSvg(days, tab)
      : '<div class="chart-empty" role="status"><span class="chart-empty-ico" aria-hidden="true">' + ico('chart-line', 20) + '</span><p>' + esc(t('drawer.chartEmpty')) + '</p></div>';
    var todayViews = stats.today_views != null ? stats.today_views : 0;
    var todayVisitors = stats.today_visitors != null ? stats.today_visitors : 0;
    var totalViews = stats.total_views != null ? stats.total_views : 0;
    var totalVisitors = stats.total_visitors != null ? stats.total_visitors : 0;

    var blogHref = '#/home';
    if (g.kind === 'active' && p.handle) blogHref = '#/c/' + encodeURIComponent(p.handle);
    else if (g.kind === 'active-noblog' || g.kind === 'admin-noblog') blogHref = '#/create-blog';
    else if (g.kind === 'pending') blogHref = '#/pending';
    else if (g.kind === 'rejected') blogHref = '#/rejected';
    else if (g.kind === 'suspended') blogHref = '#/suspended';
    else if (g.kind === 'request') blogHref = '#/request';

    var quota = (st.usage && st.usage.quota_bytes) || 52428800;
    var used = (st.usage && st.usage.used_bytes) || 0;
    var remaining = Math.max(quota - used, 0);
    var pct = quota ? Math.min(100, Math.round((used / quota) * 1000) / 10) : 0;
    var excludeOwn = C2.excludeOwnVisits();
    var soon = function () { return '<span class="badge badge-neutral">' + esc(t('common.comingSoon')) + '</span>'; };
    var chev = '<span class="chev" aria-hidden="true">' + ico('chevron-right', 16) + '</span>';

    var statusBadge = (p.status && p.status !== 'active') ? ' ' + C2.statusBadge(p.status) : '';

    // Quick actions (5 items): soft gray circle + centered Lucide line icon + label
    var friendReq = (st.friends && st.friends.received) ? st.friends.received.length : 0;
    var friendCount = (st.friends && st.friends.friends) ? st.friends.friends.length : 0;
    var dmUnread = st.dmUnread || 0;
    var dmBadge = dmUnread > 0 ? '<span class="qact-badge" data-drawer-dm-badge="1">' + (dmUnread > 9 ? '9+' : dmUnread) + '</span>' : '';
    var quick = '<nav class="drawer-quick" aria-label="' + esc(t('drawer.quickActions')) + '">' +
      '<a class="qact" href="#/alerts"><span class="qact-ico" aria-hidden="true">' + ico('bell', 20) + (st.unreadCount > 0 ? '<span class="qact-badge">' + st.unreadCount + '</span>' : '') + '</span><span class="qact-label">' + esc(t('drawer.qa.alerts')) + '</span></a>' +
      '<a class="qact" href="#/messages" data-drawer-messages="1"><span class="qact-ico" aria-hidden="true">' + ico('message-square', 20) + dmBadge + '</span><span class="qact-label">' + esc(t('dm.title', 'Messages')) + '</span></a>' +
      '<a class="qact" href="#/friends" data-drawer-friends="1"><span class="qact-ico" aria-hidden="true">' + ico('users', 20) + (friendReq > 0 ? '<span class="qact-badge" data-friend-request-badge="1">' + friendReq + '</span>' : '') + '</span><span class="qact-label">' + esc(t('drawer.qa.friends')) + '</span>' + (friendCount > 0 ? '<span class="qact-sub">' + friendCount + '</span>' : '') + '</a>' +
      '<button type="button" class="qact" data-action="drawer-scroll-stats"><span class="qact-ico" aria-hidden="true">' + ico('chart-line', 20) + '</span><span class="qact-label">' + esc(t('drawer.qa.stats')) + '</span></button>' +
      '<a class="qact" href="' + blogHref + '"><span class="qact-ico" aria-hidden="true">' + ico('notebook-pen', 20) + '</span><span class="qact-label">' + esc(t('drawer.qa.myBlog')) + '</span></a>' +
      '<a class="qact" href="#/write" data-drawer-write="1"><span class="qact-ico" aria-hidden="true">' + ico('pen-line', 20) + '</span><span class="qact-label">' + esc(t('drawer.qa.write')) + '</span></a>' +
    '</nav>';

    // Blog stats section — smooth SVG line chart with honest flat zero state
    var statsSec = '<section class="drawer-section" id="drawer-stats" aria-labelledby="drawer-stats-title">' +
      '<div class="drawer-sec-head"><h3 id="drawer-stats-title">' + esc(t('drawer.blogStats')) + '</h3></div>' +
      '<div class="seg-tabs seg-tabs-sm" role="tablist" aria-label="Blog stats">' +
        '<button type="button" role="tab" aria-selected="' + (tab === 'views') + '" class="seg-tab' + (tab === 'views' ? ' active' : '') + '" data-action="drawer-stat-tab" data-tab="views">' + esc(t('drawer.tabViews')) + '</button>' +
        '<button type="button" role="tab" aria-selected="' + (tab === 'visitors') + '" class="seg-tab' + (tab === 'visitors' ? ' active' : '') + '" data-action="drawer-stat-tab" data-tab="visitors">' + esc(t('drawer.tabVisitors')) + '</button>' +
      '</div>' +
      '<div class="chart-wrap" data-chart-tab="' + tab + '">' + chart + '</div>' +
      '<div class="stat-mini">' +
        '<div class="stat-mini-item"><span class="stat-mini-label">' + esc(t('drawer.today')) + '</span><strong>' + esc(todayViews) + '</strong> <span class="muted small">' + esc(t('drawer.views')) + ' · ' + esc(todayVisitors) + ' ' + esc(t('drawer.visitors')) + '</span></div>' +
        '<div class="stat-mini-item"><span class="stat-mini-label">' + esc(t('drawer.total')) + '</span><strong>' + esc(totalViews) + '</strong> <span class="muted small">' + esc(t('drawer.views')) + ' · ' + esc(totalVisitors) + ' ' + esc(t('drawer.visitors')) + '</span></div>' +
      '</div>' +
      '<div class="srow srow-toggle drawer-switch-row">' +
        '<span class="srow-main"><span class="srow-label">' + esc(t('drawer.excludeOwn')) + '</span><span class="srow-sub">' + esc(t('drawer.excludeOwnSub')) + '</span></span>' +
        '<span class="srow-side"><button type="button" role="switch" class="switch" id="exclude-own-toggle" aria-checked="' + (excludeOwn ? 'true' : 'false') + '" data-action="drawer-exclude-toggle" aria-label="' + esc(t('drawer.excludeOwn')) + '"><span class="switch-knob" aria-hidden="true"></span></button></span>' +
      '</div>' +
    '</section>';

    // Personal content management — calm icon + text rows on hairline dividers
    function drow(href, iconHtml, label, right, soonBadge) {
      var inner = '<span class="drow-ico" aria-hidden="true">' + iconHtml + '</span><span class="drow-label">' + esc(label) + '</span>' +
        (soonBadge ? soon() : '') + '<span class="drow-right">' + (right || '') + chev + '</span>';
      if (href) return '<a class="drow" href="' + href + '">' + inner + '</a>';
      return '<div class="drow drow-static">' + inner + '</div>';
    }
    var counts = stats || {};
    var contentSec = '<section class="drawer-section" aria-labelledby="drawer-content-title">' +
      '<div class="drawer-sec-head"><h3 id="drawer-content-title">' + esc(t('drawer.content')) + '</h3></div>' +
      '<div class="drow-list">' +
        drow(null, ico('file-text', 18), t('drawer.myPosts'), '<span class="drow-val">' + esc(counts.posts_count != null ? counts.posts_count : 0) + '</span>', true) +
        drow((p.handle ? '#/c/' + encodeURIComponent(p.handle) + '/photos' : '#/photos'), ico('image', 18), t('drawer.myPhotos'), '<span class="drow-val">' + esc(counts.photos_count != null ? counts.photos_count : 0) + '</span>', false) +
        drow(null, ico('film', 18), t('drawer.myVideos'), '<span class="drow-val">' + esc(counts.videos_count != null ? counts.videos_count : 0) + '</span>', true) +
        drow('#/bookmarks', ico('bookmark', 18), t('drawer.bookmarks'), '<span class="drow-val">' + esc(counts.bookmarks_count != null ? counts.bookmarks_count : 0) + '</span>', false) +
        drow(null, ico('heart', 18), t('drawer.likedPosts'), '<span class="drow-val">' + esc(counts.likes_count != null ? counts.likes_count : 0) + '</span>', true) +
        '<button type="button" class="drow" data-action="drawer-scroll-memory" data-drawer-memory-row="1"><span class="drow-ico" aria-hidden="true">' + ico('history', 18) + '</span><span class="drow-label">' + esc(t('drawer.onThisDay')) + '</span><span class="drow-right">' + chev + '</span></button>' +
        '<div class="drow drow-storage" data-storage-row><div class="drow-main"><div class="drow-storage-top"><span class="drow-ico" aria-hidden="true">' + ico('hard-drive', 18) + '</span><span class="drow-label">' + esc(t('drawer.storage')) + '</span><span class="drow-right"><span class="drow-val">' + esc(C2.fmtMb(used)) + ' / ' + esc(C2.fmtMb(quota)) + '</span></span></div>' +
          '<div class="meter meter-sm" role="img" aria-label="Storage ' + esc(pct) + '%"><span class="meter-fill" style="width:' + pct + '%"></span></div>' +
          '<span class="srow-sub">' + esc(t('drawer.storageRemaining', null, { used: C2.fmtMb(used), remaining: C2.fmtMb(remaining), quota: C2.fmtMb(quota) })) + '</span></div></div>' +
      '</div>' +
    '</section>';

    // On This Day (memories) — read-only, never auto-reposted
    var memorySec = (C2.memory && C2.memory.drawerSectionHtml) ? C2.memory.drawerSectionHtml() : '';

    // Service menu
    var serviceSec = '<section class="drawer-section" aria-labelledby="drawer-service-title">' +
      '<div class="drawer-sec-head"><h3 id="drawer-service-title">' + esc(t('drawer.service')) + '</h3></div>' +
      '<div class="drow-list">' +
        '<button type="button" class="drow" data-action="drawer-coming-soon" data-label="' + esc(t('drawer.globalTrends')) + '"><span class="drow-ico" aria-hidden="true">' + ico('globe', 18) + '</span><span class="drow-label">' + esc(t('drawer.globalTrends')) + '</span>' + soon() + '<span class="drow-right">' + chev + '</span></button>' +
        '<a class="drow" href="#/explore"><span class="drow-ico" aria-hidden="true">' + ico('star', 18) + '</span><span class="drow-label">' + esc(t('drawer.featuredBlogs')) + '</span><span class="drow-right">' + chev + '</span></a>' +
        '<a class="drow" href="#/settings?panel=announcements"><span class="drow-ico" aria-hidden="true">' + ico('megaphone', 18) + '</span><span class="drow-label">' + esc(t('drawer.announcements')) + '</span><span class="drow-right">' + chev + '</span></a>' +
        '<a class="drow" href="#/settings?panel=export" data-drawer-export="1"><span class="drow-ico" aria-hidden="true">' + ico('download', 18) + '</span><span class="drow-label">' + esc(t('drawer.exportData', 'Export my data')) + '</span><span class="drow-right">' + chev + '</span></a>' +
        '<a class="drow drow-honeycomb" href="#/c/crevibot" data-drawer-honeycomb="1"><span class="drow-ico" aria-hidden="true">' + ico('bot', 18) + '</span><span class="drow-label">' + esc(t('drawer.honeycomb', "CreviBot's Honeycomb")) + '</span>' + (C2.officialBadge ? C2.officialBadge('drawer-official') : '') + '<span class="drow-right">' + chev + '</span></a>' +
        '<a class="drow drow-watchtower" href="#/c/guardian" data-drawer-watchtower="1"><span class="drow-ico" aria-hidden="true">' + ico('shield-check', 18) + '</span><span class="drow-label">' + esc(t('drawer.guardianWatchtower', "Guardian's Watchtower")) + '</span>' + (C2.officialBadge ? C2.officialBadge('drawer-official') : '') + '<span class="drow-right">' + chev + '</span></a>' +
        '<button type="button" class="drow" data-action="drawer-coming-soon" data-label="' + esc(t('drawer.aiSupport')) + '"><span class="drow-ico" aria-hidden="true">' + ico('bot', 18) + '</span><span class="drow-label">' + esc(t('drawer.aiSupport')) + '</span>' + soon() + '<span class="drow-right">' + chev + '</span></button>' +
        '<a class="drow" href="#/settings"><span class="drow-ico" aria-hidden="true">' + ico('settings', 18) + '</span><span class="drow-label">' + esc(t('drawer.settings')) + '</span><span class="drow-right">' + chev + '</span></a>' +
        '<button type="button" class="drow" data-action="open-support"><span class="drow-ico" aria-hidden="true">' + ico('message-circle', 18) + '</span><span class="drow-label">' + esc(t('drawer.contact')) + '</span><span class="drow-right">' + chev + '</span></button>' +
      '</div>' +
    '</section>';

    // Admin-only section (never rendered for normal members or guests)
    var adminSec = '';
    if (st.isAdmin === true) {
      adminSec = '<section class="drawer-section drawer-admin-section" aria-labelledby="drawer-admin-title">' +
        '<div class="drawer-sec-head"><h3 id="drawer-admin-title">' + esc(t('drawer.adminSection')) + '</h3>' + C2.badge('Admin', 'info') + '</div>' +
        '<div class="drow-list">' +
          '<a class="drow drow-admin" href="#/admin/queue"><span class="drow-ico" aria-hidden="true">' + ico('shield', 18) + '</span><span class="drow-label">' + esc(t('drawer.admin')) + '</span>' + C2.badge('Admin', 'info') + '<span class="drow-right">' + chev + '</span></a>' +
          '<a class="drow drow-guardian" href="#/admin/guardian" data-guardian="1"><span class="drow-ico" aria-hidden="true">' + ico('shield-check', 18) + '</span><span class="drow-label">' + esc(t('drawer.guardian')) + '</span>' + C2.badge(t('common.comingSoon'), 'warn') + '<span class="drow-right">' + chev + '</span></a>' +
        '</div>' +
      '</section>';
    }

    return '<header class="drawer-head">' +
        '<div class="drawer-profile">' + C2.avatarHtml(p, 'avatar-lg') +
          '<div class="drawer-id"><p class="drawer-name" id="drawer-title"><span class="drawer-name-text">' + esc(p.display_name || p.handle || 'Member') + '</span>' + (C2.country ? C2.country.badge(p, { size: 'sm' }) : '') + statusBadge + '</p>' +
          '<p class="drawer-handle">»' + esc(p.handle || 'member') + ' · ' + esc(p.email || '') + '</p></div>' +
        '</div>' +
        '<button type="button" class="icon-btn drawer-x" data-action="drawer-close" aria-label="' + esc(t('nav.menuClose')) + '">' + ico('x', 18) + '</button>' +
      '</header>' +
      '<div class="drawer-profile-bar">' +
        '<div class="visitor-stat" data-stat="today-visitors"><span class="visitor-num">' + esc(todayVisitors) + '</span><span class="visitor-label">' + esc(t('drawer.todayVisitors')) + '</span></div>' +
        '<div class="visitor-stat" data-stat="total-visitors"><span class="visitor-num">' + esc(totalVisitors) + '</span><span class="visitor-label">' + esc(t('drawer.totalVisitors')) + '</span></div>' +
        '<a class="btn small" href="#/settings?panel=edit-profile">' + esc(t('drawer.editProfile')) + '</a>' +
      '</div>' +
      '<div class="drawer-scroll">' + quick + memorySec + statsSec + contentSec + serviceSec + adminSec + '</div>' +
      drawerFootHtml();
  }

  function guestDrawer() {
    var chev = '<span class="chev" aria-hidden="true">' + ico('chevron-right', 16) + '</span>';
    return '<header class="drawer-head">' +
        '<div class="drawer-profile"><span class="avatar avatar-lg avatar-initials" aria-hidden="true">C</span>' +
          '<div class="drawer-id"><p class="drawer-name" id="drawer-title">' + esc(t('drawer.loggedOutTitle')) + '</p><p class="drawer-handle">' + esc(t('app.betaBar')) + '</p></div></div>' +
        '<button type="button" class="icon-btn drawer-x" data-action="drawer-close" aria-label="' + esc(t('nav.menuClose')) + '">' + ico('x', 18) + '</button>' +
      '</header>' +
      '<div class="drawer-scroll">' +
        '<div class="drawer-guest">' +
          '<p class="muted">' + esc(t('drawer.loggedOutSub')) + '</p>' +
          '<div class="drawer-cta"><a class="btn primary block" href="#/signin">' + esc(t('nav.signin')) + '</a><a class="btn block" href="#/signup">' + esc(t('nav.signup')) + '</a></div>' +
          '<h3 class="drawer-mini-title">' + esc(t('drawer.publicInfo')) + '</h3>' +
          '<div class="drow-list">' +
            '<a class="drow" href="#/home"><span class="drow-ico" aria-hidden="true">' + ico('home', 18) + '</span><span class="drow-label">' + esc(t('nav.home')) + '</span><span class="drow-right">' + chev + '</span></a>' +
            '<a class="drow" href="#/explore"><span class="drow-ico" aria-hidden="true">' + ico('compass', 18) + '</span><span class="drow-label">' + esc(t('nav.explore')) + '</span><span class="drow-right">' + chev + '</span></a>' +
            '<a class="drow" href="#/search"><span class="drow-ico" aria-hidden="true">' + ico('search', 18) + '</span><span class="drow-label">' + esc(t('nav.search')) + '</span><span class="drow-right">' + chev + '</span></a>' +
          '</div>' +
        '</div>' +
      '</div>' + drawerFootHtml();
  }

  function renderDrawer() {
    var root = document.getElementById('drawer-root');
    if (!root) return;
    if (!st.drawerOpen) {
      if (!root.innerHTML) return;
      var dr0 = root.querySelector('.drawer'); var bd0 = root.querySelector('.drawer-backdrop');
      if (dr0) dr0.classList.remove('open');
      if (bd0) bd0.classList.remove('show');
      clearTimeout(C2._drawerTimer);
      C2._drawerTimer = setTimeout(function () { if (!st.drawerOpen) root.innerHTML = ''; }, 260);
      return;
    }
    var wasShown = st._drawerShown;
    var cls = 'drawer' + (wasShown ? ' open' : '');
    var content = (st.session && st.profile) ? memberDrawer() : guestDrawer();
    root.innerHTML = '<div class="drawer-backdrop' + (wasShown ? ' show' : '') + '" data-action="drawer-close" aria-hidden="true"></div>' +
      '<aside class="' + cls + '" id="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" tabindex="-1">' + content + '</aside>';
    var dr = root.querySelector('.drawer'); var bd = root.querySelector('.drawer-backdrop');
    if (!wasShown) {
      st._drawerShown = true;
      requestAnimationFrame(function () {
        if (dr) dr.classList.add('open');
        if (bd) bd.classList.add('show');
      });
      setTimeout(function () {
        if (!st.drawerOpen) return;
        var closeBtn = root.querySelector('.drawer-x');
        if (closeBtn) { try { closeBtn.focus({ preventScroll: true }); } catch (e) { closeBtn.focus(); } }
      }, 80);
    }
    var mb = document.getElementById('menu-btn');
    if (mb) mb.setAttribute('aria-expanded', 'true');
  }
  C2.renderDrawer = renderDrawer;

  C2.clearDrawer = function () {
    clearTimeout(C2._drawerTimer);
    var root = document.getElementById('drawer-root');
    if (root) root.innerHTML = '';
  };

  C2.openDrawer = async function (scrollTarget) {
    if (C2.closeCreviBot) C2.closeCreviBot(false);
    if (st.session && st.profile && st.myStats == null) {
      try { await C2.loadMyStats(); } catch (e) { /* ignore */ }
    }
    if (st.session && st.profile && st.profile.status === 'active' && C2.memory && C2.memory.load) {
      try { await C2.memory.load(); } catch (e) { /* ignore */ }
    }
    st.drawerOpen = true;
    st._drawerShown = false;
    renderDrawer();
    if (scrollTarget) {
      setTimeout(function () {
        var el = document.getElementById(scrollTarget);
        if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }, 120);
    }
  };

  C2.closeDrawer = function (immediate) {
    var root = document.getElementById('drawer-root');
    if (!root) return;
    var wasOpen = st.drawerOpen;
    st.drawerOpen = false;
    st._drawerShown = false;
    clearTimeout(C2._drawerTimer);
    if (immediate) {
      if (root.innerHTML) root.innerHTML = '';
      var mb0 = document.getElementById('menu-btn');
      if (mb0) mb0.setAttribute('aria-expanded', 'false');
      return;
    }
    if (!wasOpen && !root.innerHTML) return;
    var dr = root.querySelector('.drawer'); var bd = root.querySelector('.drawer-backdrop');
    if (dr) dr.classList.remove('open');
    if (bd) bd.classList.remove('show');
    C2._drawerTimer = setTimeout(function () { if (!st.drawerOpen) root.innerHTML = ''; }, 260);
    var mb = document.getElementById('menu-btn');
    if (mb) { mb.setAttribute('aria-expanded', 'false'); try { mb.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  };

  /* ---------------------------------------------------------- drawer actions */

  C2.actions['drawer-open'] = async function (el) {
    await C2.openDrawer(el && el.dataset ? el.dataset.scroll : null);
  };
  C2.actions['drawer-close'] = function () { C2.closeDrawer(); };
  C2.actions['drawer-scroll-stats'] = function () {
    var el = document.getElementById('drawer-stats');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  C2.actions['drawer-scroll-memory'] = function () {
    var el = document.getElementById('drawer-memory');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  C2.actions['drawer-stat-tab'] = function (el) {
    st.drawerStatsTab = el.dataset.tab === 'visitors' ? 'visitors' : 'views';
    renderDrawer();
    var s = document.getElementById('drawer-stats');
    if (s) s.scrollIntoView({ block: 'nearest' });
  };
  C2.actions['drawer-exclude-toggle'] = function () {
    var next = !C2.excludeOwnVisits();
    C2.setExcludeOwnVisits(next);
    C2.toast(next ? 'Exclude my own visits: ON' : 'Exclude my own visits: OFF');
    renderDrawer();
    var s = document.getElementById('drawer-stats');
    if (s) s.scrollIntoView({ block: 'nearest' });
  };
  C2.actions['drawer-coming-soon'] = function (el) {
    C2.toast((el.dataset.label || 'This feature') + ' · ' + t('common.comingSoon'), 'ok');
  };
  C2.actions['drawer-goto'] = function (el) {
    C2.closeDrawer(true);
    C2.go(el.dataset.path || '/home');
  };
  C2.actions['drawer-lang'] = async function (el) {
    var lang = el.dataset.lang === 'ko' ? 'ko' : 'en';
    if (st.prefs.language === lang) return;
    C2.setPref('language', lang);
    await C2.render();
  };
})();
