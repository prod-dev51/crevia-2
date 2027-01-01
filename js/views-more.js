/* =============================================================================
 * Crevia 2.0 — More hub (#/more)  ·  bottom-nav 5th tab (···)
 * -----------------------------------------------------------------------------
 * Fixed bottom navigation everywhere: Home · Explore · Write · Friends · More.
 * More replaces the old Alerts tab — unread notifications / messages show as a
 * badge on the More icon; the inbox itself is the "Notifications" row below.
 *
 * Sections
 *   1. Manage my blog (owner only — links/tools for MY blog only)
 *       My blog · Edit home · Manage categories · Gallery · Blog stats · Share blog
 *   2. Activity & settings
 *       Notifications · Messages · Saved posts · Settings · Support
 *
 * Owner-only gates: every tool checks st.blogData.isOwner + the server RPCs
 * (update_my_blog_home / create_blog_category / …) only ever touch the
 * caller's own blog (auth.uid()), so another member cannot manage your blog.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  if (!C2) return;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }
  function ico(name, size) { return C2.icon(name, size || 18); }

  function rowWrap(href, attrs, inner) {
    if (href) return '<a class="more-row" href="' + href + '"' + (attrs || '') + '>' + inner + '</a>';
    return '<button type="button" class="more-row"' + (attrs || '') + '>' + inner + '</button>';
  }

  function rowInner(iconName, label, sub, right) {
    return '<span class="more-ico" aria-hidden="true">' + ico(iconName, 19) + '</span>' +
      '<span class="more-text"><span class="more-label">' + esc(label) + '</span>' +
        (sub ? '<span class="more-sub">' + esc(sub) + '</span>' : '') + '</span>' +
      '<span class="more-right">' + (right || '<span class="more-chev" aria-hidden="true">' + ico('chevron-right', 16) + '</span>') + '</span>';
  }

  function disabledRow(iconName, label, sub) {
    return '<div class="more-row is-disabled" aria-disabled="true" data-more-disabled="1">' +
      rowInner(iconName, label, sub, '<span class="more-chev" aria-hidden="true">' + ico('lock', 14) + '</span>') + '</div>';
  }

  function badgeHtml(n, attr) {
    if (!n) return '';
    return '<span class="more-badge" ' + (attr || '') + ' aria-label="' + esc(t('more.unread', '{n} unread', { n: n })) + '">' + (n > 99 ? '99+' : n) + '</span>';
  }

  C2.views.more = async function () {
    var seq = st.renderSeq;
    if (C2.refreshUnread) { try { await C2.refreshUnread(); } catch (e) { /* optional */ } }
    if (seq !== st.renderSeq) return;

    var p = st.profile || {};
    var isActive = p.status === 'active';
    var hasBlog = !!(isActive && st.blog && st.blog.id && p.handle);
    var q = C2.parseRoute().query || {};

    // Owner-only blog tooling state for the Edit home / Categories / Share sheets.
    var cats = [];
    if (hasBlog) {
      try {
        var cRes = await st.sb.from('blog_categories')
          .select('id,blog_id,owner_id,name,name_en,name_ko,sort_order,is_default,visibility,rec_topic,created_at,updated_at')
          .eq('blog_id', st.blog.id).order('sort_order', { ascending: true });
        if (cRes.error && /name_en|name_ko/.test(String(cRes.error.message || ''))) {
          cRes = await st.sb.from('blog_categories').select('id,blog_id,owner_id,name,sort_order,is_default,visibility,rec_topic,created_at,updated_at')
            .eq('blog_id', st.blog.id).order('sort_order', { ascending: true });
        }
        if (!cRes.error && cRes.data) cats = cRes.data;
      } catch (e) { cats = []; }
      if (seq !== st.renderSeq) return;
      st.blogData = { isOwner: true, handle: p.handle, ownerId: p.id, blogId: st.blog.id, categories: cats, posts: [], postCounts: { all: 0, byCat: {} }, stats: st.myStats || {} };
    } else {
      st.blogData = null;
      if (st.blogPanel) st.blogPanel = null;
    }

    if (q.view === 'stats' && hasBlog) return renderStats(seq);

    var handle = hasBlog ? encodeURIComponent(p.handle) : '';
    var unread = Number(st.unreadCount) || 0;
    var dmUnread = Number(st.dmUnread) || 0;

    // ---- Section 1 · Manage my blog (owner only) ----
    var manageRows = '';
    if (hasBlog) {
      manageRows =
        '<a class="more-row" href="#/c/' + handle + '" data-more-item="my-blog">' + rowInner('notebook-pen', t('more.mng.myBlog', 'My blog'), t('more.mng.myBlogSub', 'Open my public blog')) + '</a>' +
        '<button type="button" class="more-row" data-action="more-open-panel" data-panel="edit-home" data-more-item="edit-home">' + rowInner('pen-line', t('more.mng.editHome', 'Edit home'), t('more.mng.editHomeSub', 'Name, intro, avatar, cover, theme, view')) + '</button>' +
        '<button type="button" class="more-row" data-action="more-open-panel" data-panel="categories" data-more-item="categories">' + rowInner('folder', t('more.mng.categories', 'Manage categories'), t('more.mng.categoriesSub', 'Add, edit, reorder, visibility')) + '</button>' +
        '<a class="more-row" href="#/c/' + handle + '/photos" data-more-item="gallery">' + rowInner('image', t('more.mng.gallery', 'Gallery'), t('more.mng.gallerySub', 'Photos from my posts')) + '</a>' +
        '<a class="more-row" href="#/more?view=stats" data-more-item="stats">' + rowInner('chart-line', t('more.mng.stats', 'Blog stats'), t('more.mng.statsSub', 'Visitors and activity')) + '</a>' +
        '<button type="button" class="more-row" data-action="more-open-panel" data-panel="share" data-more-item="share">' + rowInner('share-2', t('more.mng.share', 'Share blog'), t('more.mng.shareSub', 'Copy link, native share, QR code')) + '</button>';
    } else {
      manageRows =
        disabledRow('notebook-pen', t('more.mng.myBlog', 'My blog'), t('more.needBlog', 'Create your blog first to use these tools.')) +
        disabledRow('pen-line', t('more.mng.editHome', 'Edit home'), '') +
        disabledRow('folder', t('more.mng.categories', 'Manage categories'), '') +
        disabledRow('image', t('more.mng.gallery', 'Gallery'), '') +
        disabledRow('chart-line', t('more.mng.stats', 'Blog stats'), '') +
        disabledRow('share-2', t('more.mng.share', 'Share blog'), '');
    }

    // ---- Section 2 · Activity & settings ----
    var activityRows =
      '<a class="more-row" href="#/alerts" data-more-item="alerts">' + rowInner('bell', t('more.act.alerts', 'Notifications'), t('more.act.alertsSub', 'Your latest activity'), badgeHtml(unread, 'data-more-alert-badge="1"')) + '</a>' +
      '<a class="more-row" href="#/messages" data-more-item="messages">' + rowInner('message-square', t('more.act.messages', 'Messages'), t('more.act.messagesSub', 'Direct messages with friends'), badgeHtml(dmUnread, 'data-more-dm-badge="1"')) + '</a>' +
      '<a class="more-row" href="#/bookmarks" data-more-item="bookmarks">' + rowInner('bookmark', t('more.act.bookmarks', 'Saved posts'), t('more.act.bookmarksSub', 'Posts and folders you saved')) + '</a>' +
      '<a class="more-row" href="#/settings" data-more-item="settings">' + rowInner('settings', t('more.act.settings', 'Settings'), t('more.act.settingsSub', 'Profile, language, theme and more')) + '</a>' +
      '<button type="button" class="more-row" data-action="open-support" data-more-item="support">' + rowInner('life-buoy', t('more.act.support', 'Support'), t('more.act.supportSub', 'Contact the admin or ask CreviBot')) + '</button>';

    var html = '<section class="stack more-page narrow" data-more-page="1" data-more-has-blog="' + (hasBlog ? 'true' : 'false') + '">' +
      '<header class="page-head more-head"><div><p class="eyebrow">' + esc(t('more.eyebrow', 'More')) + '</p><h1>' + ico('ellipsis', 22) + ' <span>' + esc(t('more.title', 'More')) + '</span></h1>' +
        '<p class="muted">' + esc(t('more.sub', 'Manage your blog and account in one place.')) + '</p></div></header>' +
      '<section class="card more-section" data-more-section="manage" aria-labelledby="more-manage-title">' +
        '<div class="more-sec-head"><div><p class="eyebrow">' + esc(t('more.manageEyebrow', 'Owner tools')) + '</p><h2 id="more-manage-title">' + esc(t('more.manageTitle', 'Manage my blog')) + '</h2></div>' + C2.badge(t('more.ownerOnlyShort', 'Owner only'), 'info') + '</div>' +
        '<div class="more-list">' + manageRows + '</div>' +
      '</section>' +
      '<section class="card more-section" data-more-section="activity" aria-labelledby="more-activity-title">' +
        '<div class="more-sec-head"><div><p class="eyebrow">' + esc(t('more.activityEyebrow', 'My account')) + '</p><h2 id="more-activity-title">' + esc(t('more.activityTitle', 'Activity & settings')) + '</h2></div></div>' +
        '<div class="more-list">' + activityRows + '</div>' +
      '</section>' +
      '<div id="blog-panel-root">' + ((C2.blog && C2.blog.panelHtml) ? C2.blog.panelHtml() : '') + '</div>' +
    '</section>';
    C2.setMain(html);
    C2.renderTopbar();
  };

  /* ----------------------------------------------------------- blog stats view */

  async function renderStats(seq) {
    if (!st.myStats && C2.loadMyStats) { try { await C2.loadMyStats(); } catch (e) { /* optional */ } }
    if (seq !== st.renderSeq) return;
    var s = st.myStats || {};
    var days = Array.isArray(s.days) ? s.days : [];
    var maxV = 1;
    days.forEach(function (d) { maxV = Math.max(maxV, Number(d.visitors) || 0, Number(d.views) || 0); });
    var bars = days.length ? days.map(function (d) {
      var vis = Number(d.visitors) || 0, vw = Number(d.views) || 0;
      return '<div class="more-day" data-more-day="' + esc(d.date) + '">' +
        '<span class="more-day-label">' + esc(String(d.date || '').slice(5)) + '</span>' +
        '<span class="more-day-bars" aria-hidden="true">' +
          '<span class="more-bar more-bar-views" style="height:' + Math.max(4, Math.round(vw / maxV * 100)) + '%"></span>' +
          '<span class="more-bar more-bar-visitors" style="height:' + Math.max(4, Math.round(vis / maxV * 100)) + '%"></span>' +
        '</span>' +
        '<span class="more-day-num">' + esc(vw) + ' / ' + esc(vis) + '</span>' +
      '</div>';
    }).join('') : '<p class="empty">' + esc(t('more.stats.empty', 'No visitor data yet.')) + '</p>';

    var html = '<section class="stack more-page narrow" data-more-page="stats" data-more-stats-page="1">' +
      '<header class="page-head more-head">' +
        '<a class="icon-btn back-btn" href="#/more" data-more-back="1" aria-label="' + esc(t('more.stats.back', 'Back to More')) + '">' + ico('arrow-left', 18) + '</a>' +
        '<div><p class="eyebrow">' + esc(t('more.stats.eyebrow', 'My blog')) + '</p><h1>' + ico('chart-line', 22) + ' <span>' + esc(t('more.stats.title', 'Blog stats')) + '</span></h1>' +
        '<p class="muted">' + esc(t('more.stats.sub', "Your blog's visitors and activity at a glance.")) + '</p></div>' +
      '</header>' +
      '<div class="stat-grid more-stats-grid" data-more-stats="1">' +
        '<div class="stat" data-more-stat="today-visitors"><span class="stat-label">' + esc(t('more.stats.todayVisitors', "Today's visitors")) + '</span><strong class="stat-value">' + esc(s.today_visitors != null ? s.today_visitors : 0) + '</strong></div>' +
        '<div class="stat" data-more-stat="total-visitors"><span class="stat-label">' + esc(t('more.stats.totalVisitors', 'Total visitors')) + '</span><strong class="stat-value">' + esc(s.total_visitors != null ? s.total_visitors : 0) + '</strong></div>' +
        '<div class="stat" data-more-stat="posts"><span class="stat-label">' + esc(t('more.stats.posts', 'Published posts')) + '</span><strong class="stat-value">' + esc(s.posts_count != null ? s.posts_count : 0) + '</strong></div>' +
        '<div class="stat" data-more-stat="photos"><span class="stat-label">' + esc(t('more.stats.photos', 'Gallery photos')) + '</span><strong class="stat-value">' + esc(s.photos_count != null ? s.photos_count : 0) + '</strong></div>' +
      '</div>' +
      '<div class="card more-chart-card"><div class="more-sec-head"><div><p class="eyebrow">' + esc(t('more.stats.week', 'Last 7 days')) + '</p><h2>' + esc(t('more.stats.weekTitle', 'Views / visitors per day')) + '</h2></div>' +
        '<span class="more-legend small"><span class="more-legend-dot more-bar-views"></span>' + esc(t('more.stats.views', 'Views')) + ' <span class="more-legend-dot more-bar-visitors"></span>' + esc(t('more.stats.visitors', 'Visitors')) + '</span></div>' +
        '<div class="more-days" data-more-days="1">' + bars + '</div>' +
      '</div>' +
    '</section>';
    C2.setMain(html);
  }

  /* ----------------------------------------------------------------- actions */

  C2.actions['more-open-panel'] = function (el) {
    var kind = el.dataset.panel || '';
    // Owner-only check — visitors/other members can never open another blog's tools.
    if (!st.blogData || !st.blogData.isOwner || !st.blog) {
      C2.toast(t('more.ownerOnly', 'Only the blog owner can open this.'), 'danger');
      return;
    }
    var ok = (C2.blog && C2.blog.open) ? C2.blog.open(kind) : false;
    if (!ok) C2.toast(t('more.ownerOnly', 'Only the blog owner can open this.'), 'danger');
  };
})();
