/* =============================================================================
 * Crevia 2.0 — Content-based Post Recommendations (Home feed, client module)
 * -----------------------------------------------------------------------------
 * Strict principle: connect through POSTS & shared interests — NEVER through
 * people suggestions. There is no "Suggested people" / "People you may know" /
 * "Friend recommendations" anywhere in this app.
 *
 * Zero cost ($0, no AI API): the whole ranking runs in SQL (get_home_feed) as
 * pure category + tag overlap scoring across every country and language.
 *
 * Tabs: Recommended · Friends · Popular · Latest
 * · Recommended — public posts matching your interest categories/tags, then
 *   "Popular in beta" fill for cold start. Never friends-only or private posts.
 * · Friends     — public + friends-only posts from MUTUAL friends only.
 * · Popular     — public posts ranked by likes / comments / views.
 * · Latest      — public posts, newest first.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }
  function ico(name, size) { return C2.icon(name, size || 18); }

  var api = {};
  var ALL_TABS = ['recommended', 'friends', 'popular', 'latest'];

  api.ensure = function () {
    if (!st.feed) st.feed = { tab: 'recommended', rows: [], error: null, sheetOpen: false, writeSheetOpen: false, loading: false };
    return st.feed;
  };
  api.reset = function () {
    st.feed = { tab: 'recommended', rows: [], error: null, sheetOpen: false, writeSheetOpen: false, loading: false };
  };
  api.tabs = function () {
    return st.session ? ALL_TABS.slice() : ['recommended', 'popular', 'latest'];
  };

  api.load = async function (tab) {
    var f = api.ensure();
    f.tab = tab;
    f.error = null;
    try {
      var r = await st.sb.rpc('get_home_feed', { p_tab: tab, p_limit: 30 });
      if (r.error) {
        f.rows = [];
        f.error = C2.rpcErrMsg(r.error.message || '');
        return f;
      }
      f.rows = Array.isArray(r.data) ? r.data : [];
    } catch (e) {
      f.rows = [];
      f.error = (e && e.message) || t('feed.loadError', 'Could not load the feed');
    }
    return f;
  };

  /* ---------------------------------------------------------- labels */

  api.TAB_LABELS = {
    recommended: ['feed.tab.recommended', 'Recommended'],
    friends: ['feed.tab.friends', 'Friends'],
    popular: ['feed.tab.popular', 'Popular'],
    latest: ['feed.tab.latest', 'Latest']
  };

  api.reasonHtml = function (row) {
    var kind = row.reason_kind || 'popular';
    var val = row.reason_value || '';
    var label;
    var icon = 'trending-up';
    if (kind === 'interest_tag') {
      label = t('feed.reason.tag', 'Matches #{tag}', { tag: val });
      icon = 'tag';
    } else if (kind === 'interest_category') {
      label = t('feed.reason.category', 'Matches {name}', { name: C2.friends.categoryLabel(val) });
      icon = 'tag';
    } else if (kind === 'friends') {
      label = t('feed.reason.friends', 'From your friends');
      icon = 'users';
    } else if (kind === 'latest') {
      label = t('feed.reason.latest', 'Latest');
      icon = 'clock';
    } else if (kind === 'language_match') {
      label = t('feed.reason.language', 'Matches your language');
      icon = 'languages';
    } else {
      label = t('feed.reason.popular', 'Popular in beta');
      icon = 'trending-up';
    }
    return '<span class="reason-badge reason-' + esc(kind) + '" data-reason-kind="' + esc(kind) + '" data-reason-value="' + esc(val) + '">' + ico(icon, 14) + '<span>' + esc(label) + '</span></span>';
  };

  function visibilityChip(row) {
    if (row.visibility === 'friends') {
      return '<span class="vis-chip" data-visibility-chip="friends">' + ico('users', 13) + '<span>' + esc(t('feed.visibility.friends', 'Friends only')) + '</span></span>';
    }
    return '';
  }

  function postCardHtml(row, tab) {
    var author = {
      id: row.author_id, handle: row.author_handle, display_name: row.author_display_name,
      avatar_url: row.author_avatar_url, default_avatar_key: row.author_default_avatar_key,
      country_code: row.author_country_code, country_status: row.author_country_status
    };
    var href = '#/u/' + encodeURIComponent(row.author_handle || '');
    var postHref = href + (row.post_id ? ('?post=' + encodeURIComponent(row.post_id)) : '');
    var cbadge = (C2.country && C2.country.badge) ? C2.country.badge(author, { size: 'sm' }) : '';
    var tags = (row.tags || []).map(function (tg) {
      return '<span class="topic-chip topic-tag" data-tag="' + esc(tg) + '">#' + esc(tg) + '</span>';
    }).join('');
    var cat = row.category
      ? '<span class="topic-chip topic-category" data-category="' + esc(row.category) + '">' + esc(C2.friends.categoryLabel(row.category)) + '</span>'
      : '';
    var excerpt = row.excerpt || row.content_preview || '';
    var trSrc = C2.translate ? C2.translate.srcFor('post', row.language, (row.title || '') + ' ' + excerpt) : '';
    var trTitle = C2.translate ? C2.translate.displayTitle('post', row.post_id) : null;
    var trBody = C2.translate ? C2.translate.displayBody('post', row.post_id) : null;
    if (trBody != null) excerpt = String(trBody).slice(0, 240);
    var trRow = C2.translate ? C2.translate.controlsHtml('post', row.post_id, trSrc) : '';
    var shownTitle = trTitle != null ? trTitle : (row.title || '');
    var reason = tab === 'recommended' ? api.reasonHtml(row) : '';
    var vis = visibilityChip(row);
    var actions = '';
    if (st.session) {
      actions = '<div class="post-actions" data-post-actions="1">' +
        '<button type="button" class="link-btn post-action" data-action="feed-not-interested" data-post-id="' + esc(row.post_id) + '" data-kind="' + esc(row.reason_kind || '') + '">' + ico('eye-off', 15) + '<span>' + esc(t('feed.action.notInterested', 'Not interested')) + '</span></button>' +
        '<button type="button" class="link-btn post-action" data-action="feed-hide-author" data-uid="' + esc(row.author_id) + '" data-handle="' + esc(row.author_handle || '') + '">' + ico('eye-off', 15) + '<span>' + esc(t('feed.action.hideAuthor', 'Hide author’s posts')) + '</span></button>' +
        '<button type="button" class="link-btn post-action post-action-danger" data-action="feed-block-author" data-uid="' + esc(row.author_id) + '" data-handle="' + esc(row.author_handle || '') + '">' + ico('ban', 15) + '<span>' + esc(t('feed.action.block', 'Block')) + '</span></button>' +
      '</div>';
    }
    return '<article class="card post-card" data-post-card="1" data-post-id="' + esc(row.post_id) + '" data-author-id="' + esc(row.author_id) + '" data-author-handle="' + esc(row.author_handle || '') + '" data-reason-kind="' + esc(row.reason_kind || '') + '" data-visibility="' + esc(row.visibility || 'public') + '" data-category="' + esc(row.category || '') + '">' +
      '<header class="post-head">' +
        '<a class="post-author" href="' + href + '">' + C2.avatarHtml(author, 'avatar-sm') +
          '<span class="post-author-text"><span class="post-author-name"><strong>' + esc(row.author_display_name || row.author_handle || 'Member') + '</strong>' + cbadge + '</span>' +
          '<span class="muted small">»' + esc(row.author_handle || '') + (row.blog_name ? ' · ' + esc(row.blog_name) : '') + '</span></span></a>' +
        '<span class="post-chips">' + reason + vis + '</span>' +
      '</header>' +
      '<h2 class="post-title"><a href="' + postHref + '">' + esc(shownTitle) + '</a></h2>' +
      (excerpt ? '<p class="post-excerpt">' + esc(excerpt) + '</p>' : '') +
      '<div class="post-tax">' + cat + tags + '</div>' +
      (trRow ? '<div class="post-tr-row">' + trRow + '</div>' : '') +
      ((C2.composer && C2.composer.pollHtml) ? C2.composer.pollHtml(row, { context: 'home' }) : '') +
      '<footer class="post-foot">' +
        '<span class="post-meta">' + C2.timeHtml(row.published_at || row.created_at) + ' · ' + esc(t('feed.meta.views', '{n} views', { n: row.view_count || 0 })) + ' · ' + esc(t('feed.meta.likes', '{n} likes', { n: row.like_count || 0 })) + '</span>' +
        actions +
      '</footer>' +
    '</article>';
  }

  function interestsSummaryHtml() {
    var fr = C2.friends.ensureState();
    var list = fr.interests || [];
    if (fr.supported === false) return '';
    if (!list.length) {
      return '<p class="feed-interests-empty help" data-interests-summary="empty">' + esc(t('feed.interests.none', 'No interests yet — showing popular posts in beta. Pick a few categories or tags to tune your feed.')) + '</p>';
    }
    var chips = list.map(function (i) {
      var label = i.kind === 'category' ? C2.friends.categoryLabel(i.value) : '#' + i.value;
      return '<span class="interest-chip" data-interest-kind="' + esc(i.kind) + '" data-interest-value="' + esc(i.value) + '" data-interest-source="' + esc(i.source) + '">' + esc(label) + '</span>';
    }).join('');
    return '<div class="feed-interests" data-interests-summary="list"><span class="feed-interests-label">' + esc(t('feed.interests.yours', 'Your interests')) + '</span>' + chips + '</div>';
  }

  function interestsSheetHtml() {
    var f = api.ensure();
    if (!f.sheetOpen) return '';
    var fr = C2.friends.ensureState();
    var list = fr.interests || [];
    function has(kind, value) {
      return list.some(function (i) { return i.kind === kind && i.value === value; });
    }
    var mine = list.map(function (i) {
      var label = i.kind === 'category' ? C2.friends.categoryLabel(i.value) : '#' + i.value;
      return '<span class="interest-chip is-selected" data-interest-kind="' + esc(i.kind) + '" data-interest-value="' + esc(i.value) + '">' + esc(label) +
        '<button type="button" class="interest-chip-x" data-action="interest-remove" data-kind="' + esc(i.kind) + '" data-value="' + esc(i.value) + '" aria-label="' + esc(t('feed.interests.remove', 'Remove {name}', { name: label })) + '">' + ico('x', 13) + '</button></span>';
    }).join('');
    var catBtns = C2.friends.CATEGORIES.map(function (c) {
      var on = has('category', c);
      return '<button type="button" class="topic-chip topic-pick' + (on ? ' is-active' : '') + '" data-action="interest-toggle" data-kind="category" data-value="' + esc(c) + '" aria-pressed="' + on + '">' + esc(C2.friends.categoryLabel(c)) + '</button>';
    }).join('');
    var sugg = C2.friends.tagSuggestionsHtml().map(function (tg) {
      var on = has('tag', tg);
      return '<button type="button" class="topic-chip topic-pick topic-tag' + (on ? ' is-active' : '') + '" data-action="interest-toggle" data-kind="tag" data-value="' + esc(tg) + '" aria-pressed="' + on + '">#' + esc(tg) + '</button>';
    }).join('');
    return '<div class="sheet-backdrop" data-action="interests-close" aria-hidden="true"></div>' +
      '<section class="sheet interests-sheet" role="dialog" aria-modal="true" aria-labelledby="interests-title" data-sheet="interests">' +
        '<header class="sheet-head"><h2 id="interests-title">' + esc(t('feed.interests.title', 'Manage interests')) + '</h2>' +
          '<button type="button" class="icon-btn sheet-x" data-action="interests-close" aria-label="' + esc(t('common.close', 'Close')) + '">' + ico('x', 18) + '</button></header>' +
        '<div class="sheet-body">' +
          '<p class="help">' + esc(t('feed.interests.sub', 'Recommendations use only the categories and tags of posts — across every country and language. There are no people suggestions.')) + '</p>' +
          '<h3 class="h4">' + esc(t('feed.interests.yours', 'Your interests')) + ' <span class="count-pill">' + list.length + '</span></h3>' +
          '<div class="interest-chips" data-interest-list="1">' + (mine || '<p class="empty">' + esc(t('feed.interests.emptyList', 'No interests yet — pick a category or add a tag below.')) + '</p>') + '</div>' +
          '<h3 class="h4">' + esc(t('feed.interests.pickCategories', 'Pick categories')) + '</h3>' +
          '<div class="interest-pick-grid" data-interest-categories="1">' + catBtns + '</div>' +
          '<h3 class="h4">' + esc(t('feed.interests.pickTags', 'Add tags')) + '</h3>' +
          '<div class="interest-pick-grid" data-interest-tags="1">' + sugg + '</div>' +
          '<form class="interest-tag-form" data-form="interest-tag" novalidate>' +
            '<label class="field grow"><span class="label sr-only">' + esc(t('feed.interests.tagInput', 'Tag')) + '</span>' +
            '<input class="input" id="interest-tag-input" name="tag" type="text" maxlength="24" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="' + esc(t('feed.interests.tagPlaceholder', 'Add your own tag, e.g. filmphoto')) + '"></label>' +
            '<button class="btn primary" type="submit">' + esc(t('feed.interests.addTag', 'Add tag')) + '</button>' +
          '</form>' +
          '<div class="interest-reset-block">' +
            '<h3 class="h4">' + esc(t('feed.interests.resetTitle', 'Reset recommendations')) + '</h3>' +
            '<p class="help">' + esc(t('feed.interests.resetSub', 'Clears your “Not interested” feedback and learned weights. The interests you picked stay.')) + '</p>' +
            '<button type="button" class="btn danger-outline" data-action="interest-reset" id="interest-reset-btn">' + ico('refresh-cw', 16) + '<span>' + esc(t('feed.interests.resetBtn', 'Reset recommendations')) + '</span></button>' +
          '</div>' +
        '</div>' +
      '</section>';
  }

  /* ------------------------------------------------- Home · My Blog shortcut strip
   * Placed below the top header + collapsed home_feed ad slot, and ABOVE the
   * Recommended · Friends · Popular · Latest feed. No people suggestions. */

  function homeShortcutHtml() {
    var p = st.profile || {};
    if (st.session && p && p.handle) {
      var href = '#/u/' + encodeURIComponent(p.handle);
      var badge = (C2.country && C2.country.badge) ? C2.country.badge(p, { size: 'sm' }) : '';
      var name = p.display_name || p.handle;
      return '<section class="card home-shortcut" data-home-shortcut="member" aria-label="' + esc(t('home.hs.aria', 'My Blog shortcut')) + '">' +
        '<a class="hs-profile" href="' + href + '" data-hs-profile-link="1">' +
          C2.avatarHtml(p, 'avatar-md hs-avatar') +
          '<span class="hs-id"><span class="hs-name" data-hs-name="1"><strong>' + esc(name) + '</strong>' + badge + '</span>' +
          '<span class="hs-sub">»' + esc(p.handle) + ' · ' + esc(t('home.hs.sub', 'My Blog')) + '</span></span>' +
        '</a>' +
        '<div class="hs-actions">' +
          '<a class="btn small hs-btn hs-write" href="#/write" data-hs-write="1">' + ico('pen-line', 16) + '<span>' + esc(t('home.hs.write', 'Write')) + '</span></a>' +
          '<button type="button" class="btn small hs-btn hs-dm" data-action="home-dm" data-hs-dm="1">' + ico('message-square', 16) + '<span>' + esc(t('home.hs.dm', 'Messages')) + '</span>' + ((st.dmUnread || 0) > 0 ? '<span class="hs-badge" data-hs-dm-badge="1" aria-label="' + esc(t('dm.unreadBadge', '{n} unread', { n: st.dmUnread })) + '">' + (st.dmUnread > 9 ? '9+' : st.dmUnread) + '</span>' : '') + '</button>' +
          '<a class="icon-btn hs-chev" href="' + href + '" data-hs-chevron="1" aria-label="' + esc(t('home.hs.open', 'Open My Blog')) + '" title="' + esc(t('home.hs.open', 'Open My Blog')) + '">' + ico('chevron-right', 18) + '</a>' +
        '</div>' +
      '</section>';
    }
    return '<section class="card home-shortcut home-shortcut-guest" data-home-shortcut="guest" aria-label="' + esc(t('home.hs.aria', 'My Blog shortcut')) + '">' +
      '<div class="hs-guest-text"><strong>' + esc(t('home.hs.guestTitle', 'Your own little world starts here')) + '</strong>' +
      '<span class="hs-sub">' + esc(t('home.hs.guestSub', 'Sign in or create an account to open your own blog on Crevia.')) + '</span></div>' +
      '<div class="hs-guest-actions">' +
        '<a class="btn small primary" href="#/signin" data-hs-guest-signin="1">' + esc(t('home.hs.guestSignin', 'Sign in')) + '</a>' +
        '<a class="btn small" href="#/signup" data-hs-guest-signup="1">' + esc(t('home.hs.guestSignup', 'Sign up')) + '</a>' +
      '</div>' +
    '</section>';
  }

  function homeWriteSheetHtml() {
    var f = api.ensure();
    if (!f.writeSheetOpen) return '';
    return '<div class="sheet-backdrop" data-action="home-write-close" aria-hidden="true"></div>' +
      '<section class="sheet home-write-sheet" role="dialog" aria-modal="true" aria-labelledby="home-write-title" data-sheet="home-write">' +
        '<header class="sheet-head"><h2 id="home-write-title">' + esc(t('home.write.title', 'Write · Coming soon')) + '</h2>' +
          '<button type="button" class="icon-btn sheet-x" data-action="home-write-close" aria-label="' + esc(t('common.close', 'Close')) + '">' + ico('x', 18) + '</button></header>' +
        '<div class="sheet-body">' +
          '<p class="eyebrow">' + esc(t('home.write.phase', 'Coming soon')) + '</p>' +
          '<p class="muted">' + esc(t('home.write.body', 'Writing posts, photos and videos is coming soon. Your blog, handle and storage are already ready for it.')) + '</p>' +
          '<div class="btn-row"><button type="button" class="btn primary" data-action="home-write-close">' + esc(t('common.close', 'Close')) + '</button></div>' +
        '</div>' +
      '</section>';
  }

  /* ---------------------------------------------------------- view */

  api.view = async function (seq) {
    var f = api.ensure();
    var tabs = api.tabs();
    if (tabs.indexOf(f.tab) < 0) f.tab = 'recommended';
    if (st.session && C2.friends && C2.friends.load && !(st.friends && st.friends.loaded)) { try { await C2.friends.load(); } catch (e) { /* ignore */ } }
    await api.load(f.tab);
    if (seq !== st.renderSeq) return;
    if (f.rows.length && C2.composer && C2.composer.loadPollsForFeed) {
      try { st.feedPolls = await C2.composer.loadPollsForFeed(f.rows.map(function (r) { return r.post_id; })); }
      catch (e) { st.feedPolls = {}; }
      if (seq !== st.renderSeq) return;
    } else {
      st.feedPolls = {};
    }

    var tabsHtml = tabs.map(function (tb) {
      var on = tb === f.tab;
      var lab = api.TAB_LABELS[tb];
      return '<button type="button" role="tab" aria-selected="' + on + '" class="seg-tab' + (on ? ' active' : '') + '" data-action="feed-tab" data-tab="' + tb + '">' + esc(t(lab[0], lab[1])) + '</button>';
    }).join('');

    var cards = '';
    if (f.error) {
      cards = '<div class="card empty-card" data-feed-error="1"><p class="empty">' + esc(f.error) + '</p></div>';
    } else if (!f.rows.length) {
      var emptyMsg = f.tab === 'friends'
        ? t('feed.empty.friends', 'No posts from your friends yet. When you and another member accept a friend request, their public and friends-only posts show up here.')
        : t('feed.empty.general', 'No public posts to show yet. New posts from across Crevia will appear here as they are published.');
      cards = '<div class="card empty-card" data-feed-empty="' + esc(f.tab) + '"><p class="empty">' + esc(emptyMsg) + '</p>' +
        (f.tab === 'friends' ? '<div class="btn-row center"><a class="btn primary" href="#/explore">' + esc(t('feed.empty.exploreCta', 'Find blogs in Explore')) + '</a></div>' : '') + '</div>';
    } else {
      cards = f.rows.map(function (row) { return postCardHtml(row, f.tab); }).join('');
    }

    var tools = '';
    if (st.session && !(st.friends && st.friends.supported === false)) {
      tools = '<div class="feed-tools">' +
        '<button type="button" class="btn small" data-action="interests-open" id="interests-open-btn">' + ico('sliders-horizontal', 16) + '<span>' + esc(t('feed.interests.manage', 'Manage interests')) + '</span></button>' +
        interestsSummaryHtml() +
      '</div>';
    }

    var guestCta = !st.session
      ? '<div class="btn-row"><a class="btn primary" href="#/signup">' + esc(t('nav.signup', 'Sign up')) + '</a><a class="btn" href="#/signin">' + esc(t('nav.signin', 'Sign in')) + '</a><a class="btn ghost" href="#/explore">' + esc(t('home.exploreCta', 'Explore blogs')) + '</a></div>'
      : '';

    // Order on #/home: top header → home_feed ad slot (collapses to nothing —
    // no element, 0px gap — while ads are disabled/unapproved) → My Blog
    // shortcut strip → optional Install Crevia banner → feed (tabs + cards).
    var adSlot = C2.ads ? C2.ads.renderSlot('home_feed') : '';
    var shortcut = homeShortcutHtml();
    var installBanner = (C2.pwa && C2.pwa.homeBannerHtml) ? C2.pwa.homeBannerHtml() : '';

    var html = '<section class="home-page stack">' +
      adSlot +
      shortcut +
      installBanner +
      '<div class="card feed-head">' +
        '<p class="eyebrow">' + esc(t('feed.eyebrow', 'Home · Content-based feed')) + '</p>' +
        '<h1>' + esc(t('feed.title', 'Posts picked for you')) + '</h1>' +
        '<p class="lede">' + esc(t('feed.lede', 'Recommendations come from post categories and tags — across every country and language. Read something you like, then visit the author’s blog if you’d like to be friends.')) + '</p>' +
        '<div class="seg-tabs feed-tabs" role="tablist" aria-label="' + esc(t('feed.title', 'Posts picked for you')) + '" data-feed-tabs="1">' + tabsHtml + '</div>' +
        tools +
        guestCta +
      '</div>' +
      '<div id="feed-list" class="post-feed" data-feed-tab="' + esc(f.tab) + '">' + cards + '</div>' +
      interestsSheetHtml() +
      homeWriteSheetHtml() +
    '</section>';
    C2.setMain(html);
  };

  /* ---------------------------------------------------------- actions */

  async function reloadAll() {
    try { await C2.friends.load(); } catch (e) { /* ignore */ }
    await C2.render();
  }

  C2.actions['feed-tab'] = async function (el) {
    var f = api.ensure();
    f.tab = el.dataset.tab || 'recommended';
    await C2.render();
  };

  /* My Blog shortcut strip actions */
  C2.actions['home-write-open'] = async function () {
    C2.go('/write');
  };
  C2.actions['home-write-close'] = async function () {
    var f = api.ensure();
    if (!f.writeSheetOpen) return;
    f.writeSheetOpen = false;
    await C2.rerenderKeepScroll();
  };
  C2.actions['home-dm'] = function () {
    C2.go('/messages');
  };
  C2.actions['home-coming-soon'] = function () {
    C2.toast(t('common.comingSoon', 'Coming soon'));
  };

  C2.actions['interests-open'] = async function () {
    var f = api.ensure();
    f.sheetOpen = true;
    await C2.rerenderKeepScroll();
  };
  C2.actions['interests-close'] = async function () {
    var f = api.ensure();
    if (!f.sheetOpen) return;
    f.sheetOpen = false;
    await C2.rerenderKeepScroll();
  };

  C2.actions['interest-toggle'] = async function (el) {
    var kind = el.dataset.kind === 'category' ? 'category' : 'tag';
    var value = el.dataset.value || '';
    if (!value) return;
    var fr = C2.friends.ensureState();
    var exists = (fr.interests || []).some(function (i) { return i.kind === kind && i.value === value; });
    el.disabled = true;
    var r = exists
      ? await st.sb.rpc('remove_user_interest', { p_kind: kind, p_value: value })
      : await st.sb.rpc('add_user_interest', { p_kind: kind, p_value: value });
    if (r.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(exists ? t('feed.toast.interestRemoved', 'Interest removed') : t('feed.toast.interestAdded', 'Interest added — your feed is updating'));
    await reloadAll();
  };

  C2.actions['interest-remove'] = async function (el) {
    var kind = el.dataset.kind === 'category' ? 'category' : 'tag';
    var value = el.dataset.value || '';
    if (!value) return;
    el.disabled = true;
    var r = await st.sb.rpc('remove_user_interest', { p_kind: kind, p_value: value });
    if (r.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(t('feed.toast.interestRemoved', 'Interest removed'));
    await reloadAll();
  };

  C2.forms['interest-tag'] = async function (form) {
    var raw = String(form.elements.tag.value || '').trim().toLowerCase().replace(/^#+/, '');
    if (!/^[a-z0-9][a-z0-9_-]{0,23}$/.test(raw)) {
      C2.toast(t('friend.error.invalid_interest_value', 'Tags are 1–24 lowercase letters, numbers, - or _.'), 'danger');
      return;
    }
    var r = await st.sb.rpc('add_user_interest', { p_kind: 'tag', p_value: raw });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(t('feed.toast.interestAdded', 'Interest added — your feed is updating'));
    await reloadAll();
  };

  C2.actions['interest-reset'] = async function (el) {
    if (el && el.disabled) return;
    if (el) el.disabled = true;
    var r = await st.sb.rpc('reset_recommendations', {});
    if (r.error) { if (el) el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(t('feed.toast.reset', 'Recommendations reset — feedback and learned weights cleared'));
    await reloadAll();
  };

  C2.actions['feed-not-interested'] = async function (el) {
    var pid = el.dataset.postId;
    if (!pid) return;
    el.disabled = true;
    var r = await st.sb.rpc('mark_post_not_interested', { p_post_id: pid });
    if (r.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(t('feed.toast.notInterested', 'Got it — this post won’t be recommended again'));
    await C2.friends.load();
    await C2.render();
  };

  C2.actions['feed-hide-author'] = async function (el) {
    var uid = el.dataset.uid;
    var handle = el.dataset.handle ? '»' + el.dataset.handle : '';
    if (!uid) return;
    el.disabled = true;
    var r = await st.sb.rpc('mute_author', { p_target_id: uid });
    if (r.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(t('friends.toast.muted', 'Hid {who}’s posts from your feed. Manage in Friends → Blocked.', { who: handle || t('friends.someone', 'this member') }));
    await reloadAll();
  };

  C2.actions['feed-block-author'] = async function (el) {
    var uid = el.dataset.uid;
    var handle = el.dataset.handle ? '»' + el.dataset.handle : '';
    if (!uid) return;
    el.disabled = true;
    var r = await st.sb.rpc('block_user', { p_target_id: uid });
    if (r.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(t('friends.toast.blocked', 'Blocked {who}. Their posts and requests are hidden.', { who: handle || t('friends.someone', 'this member') }));
    await reloadAll();
  };

  C2.feed = api;
  window.C2_FEED = api;
})();
