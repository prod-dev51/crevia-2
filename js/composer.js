/* =============================================================================
 * Crevia 2.0 — Blog Power Tools · Phase A (composer + pins + polls + comments)
 * -----------------------------------------------------------------------------
 *   · #/write — Post composer:
 *       title · body · blog category · tags (≤10) · language · visibility
 *       optional poll (2–10 options, single/multi, optional deadline)
 *       debounced DB auto-save draft ("Saved draft just now") + Save Draft
 *       Publish Now + Schedule (local date/time + clearly shown timezone)
 *       Drafts & Scheduled tab: resume · edit · publish now · cancel · delete
 *   · #/u/<handle> — My Blog extras:
 *       Pinned Posts section (max 3, Pin/Unpin + ↑↓ reorder, visibility untouched)
 *       interactive Polls (single/multi vote, anonymous % bars, Closed badge)
 *       Comments section (Normal / Private toggle; third parties receive a
 *       masked NULL body over the API and see a neutral "Private comment")
 *   · #/home — home feed cards show attached polls + link posts to their blog card
 *
 * Zero paid APIs ($0). Lucide line icons only — zero color emoji.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }
  function ico(name, size) { return C2.icon(name, size || 18); }

  var api = {};

  /* ------------------------------------------------------------- tiny utils */

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function langTag() { return (window.C2_I18N && window.C2_I18N.current === 'ko') ? 'ko-KR' : 'en-US'; }

  function tzInfo() {
    var tz = 'UTC';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { /* ignore */ }
    var off = -new Date().getTimezoneOffset();
    var sign = off >= 0 ? '+' : '-';
    var abs = Math.abs(off);
    var offset = 'UTC' + sign + pad2(Math.floor(abs / 60)) + ':' + pad2(abs % 60);
    return { name: tz, offset: offset, label: tz + ' (' + offset + ')' };
  }

  function tzText() {
    return t('composer.timezone', 'Your timezone: {tz}', { tz: tzInfo().label });
  }

  function toLocalInput(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function fromLocalInput(v) {
    if (!v) return null;
    var d = new Date(v);
    if (isNaN(d.getTime())) return null;
    return d.toISOString();
  }

  function fmtLocal(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat(langTag(), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
    } catch (e) { return d.toLocaleString(); }
  }

  function errMsg(raw) {
    var s = String(raw || '');
    var map = {
      invalid_poll_question: ['composer.error.pollQuestion', 'Please enter a poll question (1–200 characters).'],
      invalid_poll_options: ['composer.error.pollOptions', 'A poll needs 2–10 options, each filled in (1–100 characters).'],
      invalid_poll_option: ['composer.error.pollOptions', 'A poll needs 2–10 options, each filled in (1–100 characters).'],
      pin_limit_reached: ['pin.error.limit', 'You can pin up to 3 posts.'],
      post_not_published: ['pin.error.notPublished', 'Only published posts can be pinned.'],
      invalid_pin_order: ['pin.error.order', 'The pinned order was invalid — reload and try again.'],
      poll_closed: ['poll.error.closed', 'Voting on this poll has closed.'],
      already_voted: ['poll.error.already', 'You already voted on this poll.'],
      single_choice_only: ['poll.error.single', 'This poll takes a single choice.'],
      no_option_selected: ['poll.error.noSelection', 'Choose an option first.'],
      invalid_option: ['poll.error.invalidOption', 'That option isn’t part of this poll.'],
      poll_not_found: ['poll.error.notFound', 'That poll could not be found.'],
      not_authenticated: ['composer.error.signin', 'Please sign in again.'],
      not_active_member: ['composer.error.signin', 'Please sign in again.'],
      post_not_found: ['composer.error.postNotFound', 'That post could not be found.']
    };
    for (var k in map) {
      if (Object.prototype.hasOwnProperty.call(map, k) && s.indexOf(k) >= 0) return t(map[k][0], map[k][1]);
    }
    if (/permission denied|row-level security|42501/i.test(s)) return t('composer.error.signin', 'Please sign in again.');
    return s || t('composer.error.generic', 'Something went wrong — please try again.');
  }

  function validVisibility(v) { return v === 'public' || v === 'friends' || v === 'private' ? v : 'public'; }
  function validLang(v) {
    var codes = (C2.contentLanguages && C2.contentLanguages.codes) ? C2.contentLanguages.codes() : ['en', 'ko', 'ja', 'zh', 'fr', 'de', 'es'];
    return codes.indexOf(String(v || '').toLowerCase()) >= 0 ? String(v).toLowerCase() : 'en';
  }
  function defaultLang() {
    var cl = (C2.contentLanguages && C2.contentLanguages.current) ? C2.contentLanguages.current() : ['all'];
    if (cl && cl[0] && cl[0] !== 'all') return validLang(cl[0]);
    return (window.C2_I18N && window.C2_I18N.current === 'ko') ? 'ko' : 'en';
  }

  function parseTags(raw) {
    var out = [];
    String(raw || '').split(/[\s,]+/).forEach(function (x) {
      var v = String(x || '').toLowerCase().replace(/^#+/, '').replace(/[^a-z0-9_-]/g, '');
      if (v && v.length <= 24 && out.indexOf(v) < 0) out.push(v);
    });
    return out;
  }

  function amActiveMember() {
    return !!(st.session && st.profile && st.profile.status === 'active' && st.blog);
  }

  /* =========================================================================
   * Poll + comment + pin rendering (used by My Blog and Home cards)
   * ========================================================================= */

  function pollEntryFor(postId, opts) {
    if (opts && opts.context === 'home') return (st.feedPolls && st.feedPolls[postId]) || null;
    return (st.blogPolls && st.blogPolls[postId]) || (st.feedPolls && st.feedPolls[postId]) || null;
  }

  api.pollHtml = function (post, opts) {
    var pid = (post && (post.id || post.post_id)) || '';
    if (!pid) return '';
    var entry = pollEntryFor(pid, opts);
    if (!entry) return '';
    var r = entry.results || entry;
    var poll = entry.poll || r;
    if (!r || !r.options) return '';
    var pollId = r.poll_id || (poll && poll.id) || '';
    var options = r.options || [];
    var isClosed = !!r.is_closed;
    var multiple = !!r.allow_multiple;
    var myIds = r.my_option_ids || [];
    var voted = myIds.length > 0;
    var totalVotes = Number(r.total_votes || 0);
    var totalVoters = Number(r.total_voters || 0);
    var question = r.question || (poll && poll.question) || '';
    var isAnon = r.is_anonymous !== false;
    var deadlineHtml = '';
    if (r.ends_at) {
      deadlineHtml = '<span class="poll-deadline" data-poll-deadline="1">' + ico('clock', 13) + '<span>' +
        esc(isClosed ? t('poll.closed', 'Closed') : t('poll.deadline', 'Ends {when}', { when: fmtLocal(r.ends_at) })) + '</span></span>';
    }

    var rows = options.map(function (opt) {
      var selected = myIds.indexOf(opt.id) >= 0 || !!opt.selected_by_me;
      var pct = Number(opt.percentage || 0);
      if (isNaN(pct)) pct = 0;
      var width = Math.max(0, Math.min(100, pct));
      var pctLabel = (Math.round(pct * 10) / 10);
      var disabled = isClosed || voted;
      return '<label class="poll-option' + (selected ? ' is-selected' : '') + (voted ? ' is-voted' : '') + '" data-poll-option="' + esc(opt.id) + '">' +
        '<span class="poll-option-main">' +
          '<input class="poll-input" type="' + (multiple ? 'checkbox' : 'radio') + '" name="poll-' + esc(pollId) + '" value="' + esc(opt.id) + '" data-poll-input="1"' + (selected ? ' checked' : '') + (disabled ? ' disabled' : '') + ' aria-label="' + esc(opt.label) + '">' +
          '<span class="poll-option-label">' + esc(opt.label) + '</span>' +
          '<span class="poll-option-stats"><strong class="poll-pct">' + esc(pctLabel) + '%</strong> <span class="poll-count">(' + esc(Number(opt.votes || 0)) + ')</span></span>' +
        '</span>' +
        '<span class="poll-bar" role="img" aria-label="' + esc(pctLabel) + '%"><span class="poll-bar-fill" style="width:' + esc(width) + '%"></span></span>' +
      '</label>';
    }).join('');

    var badges = (isAnon ? '<span class="badge badge-neutral poll-badge" data-poll-anon="1">' + ico('eye-off', 12) + '<span>' + esc(t('poll.anonymous', 'Anonymous')) + '</span></span>' : '') +
      (isClosed ? '<span class="badge badge-neutral poll-closed-badge" data-poll-closed="1">' + ico('clock', 12) + '<span>' + esc(t('poll.closed', 'Closed')) + '</span></span>' : '') +
      (voted ? '<span class="badge badge-ok poll-voted-badge" data-poll-voted="1">' + ico('check', 12) + '<span>' + esc(t('poll.youVoted', 'You voted')) + '</span></span>' : '');

    var voteBtn = '';
    if (!isClosed) {
      voteBtn = '<button type="button" class="btn small primary poll-vote-btn" data-action="poll-vote" data-poll-id="' + esc(pollId) + '" data-post-id="' + esc(pid) + '"' + (voted ? ' disabled' : '') + '>' +
        ico(voted ? 'check' : 'bar-chart-3', 15) + '<span>' + esc(voted ? t('poll.voted', 'Voted') : t('poll.vote', 'Vote')) + '</span></button>';
    }

    return '<section class="post-poll" data-poll="1" data-poll-id="' + esc(pollId) + '" data-post-id="' + esc(pid) + '" data-allow-multiple="' + (multiple ? 'true' : 'false') + '" data-closed="' + (isClosed ? 'true' : 'false') + '" data-voted="' + (voted ? 'true' : 'false') + '">' +
      '<header class="poll-head"><span class="poll-kicker">' + ico('bar-chart-3', 16) + '<span>' + esc(t('poll.title', 'Poll')) + '</span></span><span class="poll-badges">' + badges + '</span></header>' +
      '<h4 class="poll-question">' + esc(question) + '</h4>' +
      '<div class="poll-options" role="group" aria-label="' + esc(question) + '">' + rows + '</div>' +
      '<footer class="poll-foot">' +
        '<span class="poll-meta"><span>' + esc(multiple ? t('poll.multiple', 'Multiple choice') : t('poll.single', 'Single choice')) + '</span> · <span>' + esc(t('poll.votes', '{n} votes', { n: totalVotes })) + '</span> · <span>' + esc(t('poll.voters', '{n} voters', { n: totalVoters })) + '</span>' + (deadlineHtml ? ' · ' + deadlineHtml : '') + '</span>' +
        voteBtn +
      '</footer>' +
    '</section>';
  };

  api.commentsForPost = function (postId) {
    return (st.blogComments && st.blogComments[postId]) ? st.blogComments[postId] : [];
  };

  function commentItemHtml(c, postId) {
    var author = {
      id: c.author_id, handle: c.author_handle, display_name: c.author_display_name,
      avatar_url: c.author_avatar_url, default_avatar_key: c.author_default_avatar_key,
      country_code: c.author_country_code, country_status: c.author_country_status
    };
    var masked = !!c.is_masked || (c.is_private && c.body == null);
    var cbadge = (C2.country && C2.country.badge) ? C2.country.badge(author, { size: 'sm' }) : '';
    var privBadge = c.is_private
      ? '<span class="badge badge-neutral comment-private-badge" data-private-badge="1">' + ico('lock', 12) + '<span>' + esc(t('comments.privateBadge', 'Private')) + '</span></span>'
      : '';
    var bodyHtml;
    if (masked) {
      bodyHtml = '<p class="comment-body comment-masked" data-comment-masked="1"><span class="private-placeholder" data-private-placeholder="1">' + ico('lock', 14) + '<span>' + esc(t('comments.privatePlaceholder', 'Private comment')) + '</span></span></p>';
    } else {
      var cSrc = C2.translate ? C2.translate.srcFor('comment', null, c.body || '') : '';
      var cTr = C2.translate ? C2.translate.displayBody('comment', c.comment_id) : null;
      var cShown = (cTr != null) ? cTr : (c.body || '');
      var cOwn = !!(c.can_delete && st.user && String(c.author_id || '') === String(st.user.id));
      bodyHtml = '<p class="comment-body pre-wrap' + (c.is_private ? ' is-private-visible' : '') + '" data-comment-body="1">' + esc(cShown) + '</p>' +
        (C2.translate ? '<div class="comment-tr-row" data-comment-tr="1">' + C2.translate.controlsHtml('comment', c.comment_id, cSrc) +
          (cOwn ? C2.translate.registerLink('comment', c.comment_id, { srcLang: cSrc }) : '') + '</div>' : '');
    }
    var del = c.can_delete
      ? '<button type="button" class="link-btn comment-delete" data-action="comment-delete" data-comment-id="' + esc(c.comment_id) + '" data-post-id="' + esc(postId) + '" aria-label="' + esc(t('comments.delete', 'Delete')) + '">' + ico('trash-2', 13) + '<span>' + esc(t('comments.delete', 'Delete')) + '</span></button>'
      : '';
    return '<article class="comment-item' + (c.is_private ? ' is-private' : '') + (masked ? ' is-masked' : '') + '" data-comment-id="' + esc(c.comment_id) + '" data-private="' + (c.is_private ? 'true' : 'false') + '" data-masked="' + (masked ? 'true' : 'false') + '">' +
      '<header class="comment-head">' + C2.avatarHtml(author, 'avatar-sm') +
        '<span class="comment-who"><strong class="comment-name">' + esc(c.author_display_name || c.author_handle || 'Member') + '</strong>' + cbadge +
        '<span class="muted small comment-handle">»' + esc(c.author_handle || '') + '</span></span>' + privBadge +
        '<time class="comment-time muted small">' + C2.timeHtml(c.created_at) + '</time>' + del +
      '</header>' + bodyHtml +
    '</article>';
  }

  api.commentsHtml = function (post, opts) {
    var pid = (post && (post.id || post.post_id)) || '';
    if (!pid) return '';
    var list = api.commentsForPost(pid);
    var items = list.length
      ? list.map(function (c) { return commentItemHtml(c, pid); }).join('')
      : '<p class="comment-empty muted small">' + esc(t('comments.empty', 'No comments yet — be the first.')) + '</p>';
    var canComment = !!(st.session && st.profile && st.profile.status === 'active');
    var formHtml = canComment
      ? '<form class="comment-form" data-form="add-comment" data-post-id="' + esc(pid) + '" data-private-mode="normal" novalidate>' +
          '<label class="field"><span class="label sr-only">' + esc(t('comments.title', 'Comments')) + '</span>' +
            '<textarea class="input comment-input" name="body" rows="2" maxlength="2000" placeholder="' + esc(t('comments.placeholder', 'Write a comment…')) + '" aria-label="' + esc(t('comments.placeholder', 'Write a comment…')) + '"></textarea></label>' +
          '<div class="comment-form-foot">' +
            '<div class="seg-control comment-mode" role="group" aria-label="' + esc(t('comments.title', 'Comments')) + '">' +
              '<button type="button" class="seg-btn active" data-action="comment-mode" data-mode="normal" aria-pressed="true">' + esc(t('comments.normal', 'Normal')) + '</button>' +
              '<button type="button" class="seg-btn" data-action="comment-mode" data-mode="private" aria-pressed="false">' + ico('lock', 13) + '<span>' + esc(t('comments.private', 'Private')) + '</span></button>' +
            '</div>' +
            '<input type="hidden" name="is_private" value="false" data-comment-private-input="1">' +
            '<button type="submit" class="btn small primary comment-submit">' + ico('send', 14) + '<span>' + esc(t('comments.post', 'Post comment')) + '</span></button>' +
          '</div>' +
        '</form>'
      : '<p class="comment-signin help"><a href="#/signin">' + esc(t('comments.signIn', 'Sign in to comment')) + '</a></p>';
    return '<section class="post-comments" data-comments="1" data-post-id="' + esc(pid) + '" data-comment-count="' + list.length + '">' +
      '<header class="comments-head">' + ico('message-circle', 16) + '<h4>' + esc(t('comments.title', 'Comments')) + ' <span class="count-pill">' + list.length + '</span></h4></header>' +
      '<div class="comment-list" data-comment-list="1">' + items + '</div>' +
      formHtml +
    '</section>';
  };

  api.pinControlsHtml = function (po, opts) {
    if (!opts || !opts.isOwner || !po) return '';
    var pinned = (st.blogData && st.blogData.pinnedPosts) ? st.blogData.pinnedPosts : [];
    var pinnedCount = pinned.length;
    var pid = po.id;
    if (po.is_pinned) {
      var idx = -1;
      for (var i = 0; i < pinned.length; i++) { if (String(pinned[i].id) === String(pid)) { idx = i; break; } }
      var up = '<button type="button" class="icon-btn pin-move-btn" data-action="pin-move-up" data-post-id="' + esc(pid) + '" aria-label="' + esc(t('pin.up', 'Move up')) + '" title="' + esc(t('pin.up', 'Move up')) + '"' + (idx <= 0 ? ' disabled' : '') + '>' + ico('arrow-up', 15) + '</button>';
      var down = '<button type="button" class="icon-btn pin-move-btn" data-action="pin-move-down" data-post-id="' + esc(pid) + '" aria-label="' + esc(t('pin.down', 'Move down')) + '" title="' + esc(t('pin.down', 'Move down')) + '"' + (idx < 0 || idx >= pinned.length - 1 ? ' disabled' : '') + '>' + ico('arrow-down', 15) + '</button>';
      var unpin = '<button type="button" class="btn small pin-btn" data-action="unpin-post" data-post-id="' + esc(pid) + '">' + ico('pin-off', 14) + '<span>' + esc(t('pin.unpin', 'Unpin')) + '</span></button>';
      return '<span class="post-owner-tools" data-post-tools="1">' + up + down + unpin + '</span>';
    }
    if (pinnedCount >= 3) {
      return '<span class="post-owner-tools" data-post-tools="1"><button type="button" class="btn small pin-btn" data-pin-disabled="1" disabled title="' + esc(t('pin.limitHint', 'Up to 3 pinned posts')) + '">' + ico('pin', 14) + '<span>' + esc(t('pin.pin', 'Pin')) + '</span></button></span>';
    }
    return '<span class="post-owner-tools" data-post-tools="1"><button type="button" class="btn small pin-btn" data-action="pin-post" data-post-id="' + esc(pid) + '">' + ico('pin', 14) + '<span>' + esc(t('pin.pin', 'Pin')) + '</span></button></span>';
  };

  api.pinnedSectionHtml = function (pinnedPosts, opts) {
    var list = pinnedPosts || [];
    if (!list.length) return '';
    opts = opts || {};
    var cards = list.map(function (po) {
      return C2.blog && C2.blog.postCardHtml ? C2.blog.postCardHtml(po, Object.assign({}, opts, { pinnedSection: true })) : '';
    }).join('');
    return '<section class="blog-posts-view pinned-posts-view" data-pinned-section="1" data-pinned-count="' + list.length + '" aria-label="' + esc(t('pin.title', 'Pinned Posts')) + '">' +
      '<div class="blog-posts-head pinned-head"><h2><span class="pin-head-ico" aria-hidden="true">' + ico('pin', 18) + '</span>' + esc(t('pin.title', 'Pinned Posts')) + ' <span class="count-pill">' + list.length + '</span></h2>' +
        '<span class="pinned-hint muted small">' + esc(t('pin.hint', 'Up to 3 pinned posts appear at the top of your blog.')) + '</span></div>' +
      '<div class="blog-feed-grid">' + cards + '</div>' +
    '</section>';
  };

  /* =========================================================================
   * Data loaders for My Blog / Home extras
   * ========================================================================= */

  api.publishDue = async function () {
    if (!st.sb || !st.session) return 0;
    try {
      var r = await st.sb.rpc('publish_due_scheduled_posts');
      if (r && r.error) return 0;
      return Number(r && r.data ? r.data : 0) || 0;
    } catch (e) { return 0; }
  };

  api.loadPollsForPosts = async function (postIds) {
    var ids = [];
    (postIds || []).forEach(function (id) { if (id && ids.indexOf(String(id)) < 0) ids.push(String(id)); });
    var out = {};
    if (!ids.length || !st.sb) return out;
    var res = await st.sb.from('polls').select('id,post_id,author_id,question,allow_multiple,ends_at,is_anonymous').in('post_id', ids);
    if (res.error || !Array.isArray(res.data) || !res.data.length) return out;
    var polls = res.data;
    var results = await Promise.all(polls.map(function (p) {
      return st.sb.rpc('get_poll_results', { p_poll_id: p.id }).then(function (r) {
        return { postId: p.post_id, poll: p, results: (!r.error && r.data) ? r.data : null };
      }).catch(function () { return { postId: p.post_id, poll: p, results: null }; });
    }));
    results.forEach(function (x) {
      if (x.results) out[x.postId] = { poll: x.poll, results: x.results };
    });
    return out;
  };

  api.loadPollsForFeed = async function (postIds) {
    return api.loadPollsForPosts(postIds);
  };

  api.loadCommentsForPosts = async function (postIds) {
    var ids = [];
    (postIds || []).forEach(function (id) { if (id && ids.indexOf(String(id)) < 0) ids.push(String(id)); });
    var out = {};
    if (!ids.length || !st.sb) return out;
    await Promise.all(ids.map(function (id) {
      return st.sb.rpc('get_post_comments', { p_post_id: id }).then(function (r) {
        out[id] = (!r.error && Array.isArray(r.data)) ? r.data : [];
      }).catch(function () { out[id] = []; });
    }));
    return out;
  };

  api.loadPostExtras = async function (posts) {
    var ids = (posts || []).map(function (p) { return p.id; }).filter(Boolean);
    st.blogPolls = {};
    st.blogComments = {};
    if (!ids.length) return;
    var both = await Promise.all([api.loadPollsForPosts(ids), api.loadCommentsForPosts(ids)]);
    st.blogPolls = both[0] || {};
    st.blogComments = both[1] || {};
  };

  /* =========================================================================
   * Composer state + draft / scheduled lifecycle
   * ========================================================================= */

  function newState() {
    return {
      tab: 'compose',
      postId: null,
      status: null,
      loadedKey: null,
      fields: { title: '', content: '', category_id: '', tags: '', language: defaultLang(), visibility: 'public' },
      poll: { enabled: false, question: '', options: ['', ''], allow_multiple: false, ends_at: '' },
      translation: { lang: '', title: '', body: '', existing: [] },
      scheduleAt: '',
      categories: [],
      drafts: [],
      scheduled: [],
      pollPostIds: {},
      saveState: 'idle',
      lastSavedAt: null,
      error: null,
      notice: null,
      busy: false,
      dirty: false,
      saving: false,
      pendingSave: null,
      autosaveTimer: null
    };
  }

  api.ensure = function () {
    if (!st.composer) st.composer = newState();
    return st.composer;
  };

  api.reset = function () {
    if (st.composer && st.composer.autosaveTimer) {
      try { clearTimeout(st.composer.autosaveTimer); } catch (e) { /* ignore */ }
    }
    st.composer = null;
    st.blogPolls = {};
    st.blogComments = {};
    st.feedPolls = {};
  };

  async function loadCategories(c) {
    if (!st.blog) { c.categories = []; return; }
    try {
      var r = await st.sb.from('blog_categories').select('id,blog_id,owner_id,name,name_en,name_ko,sort_order,is_default,visibility,rec_topic')
        .eq('blog_id', st.blog.id).order('sort_order', { ascending: true });
      if (r.error && /name_en|name_ko/.test(String(r.error.message || ''))) {
        r = await st.sb.from('blog_categories').select('id,blog_id,owner_id,name,sort_order,is_default,visibility,rec_topic')
          .eq('blog_id', st.blog.id).order('sort_order', { ascending: true });
      }
      if (!r.error && Array.isArray(r.data)) c.categories = r.data;
    } catch (e) { /* keep previous */ }
    if (!c.fields.category_id && c.categories.length) {
      var def = null;
      for (var i = 0; i < c.categories.length; i++) if (c.categories[i].is_default) { def = c.categories[i]; break; }
      c.fields.category_id = (def || c.categories[0]).id;
    }
  }

  async function loadLists(c) {
    if (!st.session || !st.user) return;
    await api.publishDue();
    try {
      var r = await st.sb.from('posts')
        .select('id,title,excerpt,status,scheduled_at,published_at,updated_at,created_at,visibility,category_id,is_pinned,pin_order')
        .eq('author_id', st.user.id).in('status', ['draft', 'scheduled'])
        .order('updated_at', { ascending: false }).limit(50);
      var rows = (!r.error && Array.isArray(r.data)) ? r.data : [];
      c.drafts = rows.filter(function (x) { return x.status === 'draft'; });
      c.scheduled = rows.filter(function (x) { return x.status === 'scheduled'; })
        .sort(function (a, b) { return String(a.scheduled_at || '').localeCompare(String(b.scheduled_at || '')); });
      var ids = rows.map(function (x) { return x.id; });
      c.pollPostIds = {};
      if (ids.length) {
        try {
          var pr = await st.sb.from('polls').select('post_id').in('post_id', ids);
          if (!pr.error && Array.isArray(pr.data)) pr.data.forEach(function (p) { c.pollPostIds[p.post_id] = true; });
        } catch (e2) { /* optional */ }
      }
    } catch (e) {
      c.drafts = c.drafts || [];
      c.scheduled = c.scheduled || [];
    }
  }

  async function loadPostIntoState(c, postId) {
    try {
      var r = await st.sb.from('posts')
        .select('id,blog_id,author_id,title,content,excerpt,category,category_id,tags,language,visibility,status,scheduled_at,published_at,created_at,updated_at')
        .eq('id', postId).maybeSingle();
      if (r.error || !r.data) { c.error = t('composer.error.postNotFound', 'That post could not be found.'); return false; }
      var p = r.data;
      if (st.user && String(p.author_id) !== String(st.user.id)) {
        c.error = t('composer.error.postNotFound', 'That post could not be found.');
        return false;
      }
      if (p.status !== 'draft' && p.status !== 'scheduled') {
        c.error = t('composer.editPublished', 'Only drafts and scheduled posts can be edited here.');
        return false;
      }
      c.postId = p.id;
      c.status = p.status;
      c.fields.title = p.title || '';
      c.fields.content = p.content || '';
      c.fields.category_id = p.category_id || '';
      c.fields.tags = (p.tags || []).join(', ');
      c.fields.language = validLang(p.language || defaultLang());
      c.fields.visibility = validVisibility(p.visibility);
      c.scheduleAt = p.scheduled_at ? toLocalInput(p.scheduled_at) : '';
      c.poll = { enabled: false, question: '', options: ['', ''], allow_multiple: false, ends_at: '' };

      try {
        var pr = await st.sb.from('polls').select('id,question,allow_multiple,ends_at,is_anonymous').eq('post_id', p.id).maybeSingle();
        if (!pr.error && pr.data) {
          var poll = pr.data;
          var orRes = await st.sb.from('poll_options').select('id,label,sort_order').eq('poll_id', poll.id).order('sort_order', { ascending: true });
          var opts = (!orRes.error && Array.isArray(orRes.data)) ? orRes.data.map(function (o) { return o.label; }) : [];
          while (opts.length < 2) opts.push('');
          c.poll = {
            enabled: true,
            question: poll.question || '',
            options: opts,
            allow_multiple: !!poll.allow_multiple,
            ends_at: poll.ends_at ? toLocalInput(poll.ends_at) : ''
          };
        }
      } catch (e2) { /* no poll */ }
      c.translation = { lang: '', title: '', body: '', existing: [] };
      try {
        var trr = await st.sb.rpc('get_content_translations', { p_entity_type: 'post', p_entity_ids: [p.id] });
        var trRows = (!trr.error && Array.isArray(trr.data)) ? trr.data.filter(function (x) { return x && x.entity_id === p.id; }) : [];
        c.translation.existing = trRows;
        if (trRows.length) {
          var trEx = trRows[0];
          var trTarget = C2.translate ? C2.translate.target() : 'en';
          for (var tri = 0; tri < trRows.length; tri++) if (trRows[tri].target_lang === trTarget) { trEx = trRows[tri]; break; }
          c.translation.lang = trEx.target_lang;
          c.translation.title = trEx.translated_title || '';
          c.translation.body = trEx.translated_body || '';
        }
      } catch (e3) { /* optional */ }
      return true;
    } catch (e) {
      c.error = t('composer.error.generic', 'Something went wrong — please try again.');
      return false;
    }
  }

  function syncFromDom(c) {
    function val(id) { var el = document.getElementById(id); return el ? el.value : null; }
    var v;
    if ((v = val('composer-title')) !== null) c.fields.title = v;
    if ((v = val('composer-content')) !== null) c.fields.content = v;
    if ((v = val('composer-tags')) !== null) c.fields.tags = v;
    if ((v = val('composer-category')) !== null) c.fields.category_id = v;
    if ((v = val('composer-language')) !== null) c.fields.language = v;
    if ((v = val('composer-visibility')) !== null) c.fields.visibility = v;
    if ((v = val('composer-schedule-at')) !== null) c.scheduleAt = v;
    if ((v = val('poll-question')) !== null) c.poll.question = v;
    if ((v = val('poll-ends-at')) !== null) c.poll.ends_at = v;
    if (c.translation) {
      if ((v = val('composer-tr-lang')) !== null && v) c.translation.lang = v;
      if ((v = val('composer-tr-title')) !== null) c.translation.title = v;
      if ((v = val('composer-tr-body')) !== null) c.translation.body = v;
    }
    var optInputs = document.querySelectorAll('[data-input="composer-poll-option"]');
    if (optInputs && optInputs.length) {
      var arr = [];
      for (var i = 0; i < optInputs.length; i++) arr.push(optInputs[i].value);
      c.poll.options = arr;
    }
  }

  function validate(c, mode) {
    var title = String(c.fields.title || '').trim();
    if (title.length < 1 || title.length > 200) return t('composer.error.title', 'Please enter a title (1–200 characters).');
    var content = String(c.fields.content || '');
    if ((mode === 'publish' || mode === 'schedule') && content.trim().length < 1) {
      return t('composer.error.content', 'Please write some body text before publishing.');
    }
    var tags = parseTags(c.fields.tags);
    if (tags.length > 10) return t('composer.error.tags', 'Up to 10 tags are allowed.');
    if (c.poll.enabled) {
      var q = String(c.poll.question || '').trim();
      if (q.length < 1 || q.length > 200) return t('composer.error.pollQuestion', 'Please enter a poll question (1–200 characters).');
      var opts = (c.poll.options || []).map(function (o) { return String(o || '').trim(); });
      if (opts.length < 2 || opts.length > 10) return t('composer.error.pollOptions', 'A poll needs 2–10 options, each filled in (1–100 characters).');
      for (var i = 0; i < opts.length; i++) {
        if (opts[i].length < 1 || opts[i].length > 100) {
          return t('composer.error.pollOptions', 'A poll needs 2–10 options, each filled in (1–100 characters).');
        }
      }
    }
    if (mode === 'schedule') {
      var iso = fromLocalInput(c.scheduleAt);
      if (!iso || new Date(iso).getTime() <= Date.now()) {
        return t('composer.error.scheduleFuture', 'Pick a future date and time to schedule.');
      }
    }
    return null;
  }

  function postPayload(c, status, scheduledIso) {
    var title = String(c.fields.title || '').trim();
    var content = String(c.fields.content || '');
    var tags = parseTags(c.fields.tags).slice(0, 10);
    var cat = null;
    if (c.fields.category_id && c.categories) {
      for (var i = 0; i < c.categories.length; i++) if (String(c.categories[i].id) === String(c.fields.category_id)) { cat = c.categories[i]; break; }
    }
    var nowIso = new Date().toISOString();
    var payload = {
      blog_id: st.blog.id,
      author_id: st.user.id,
      title: title,
      content: content,
      excerpt: content.trim().replace(/\s+/g, ' ').slice(0, 200) || null,
      category: (cat && cat.rec_topic) ? cat.rec_topic : 'free_talk',
      category_id: c.fields.category_id || null,
      tags: tags,
      language: validLang(c.fields.language),
      visibility: validVisibility(c.fields.visibility),
      updated_at: nowIso
    };
    if (status) {
      payload.status = status;
      if (status === 'published') {
        payload.published_at = new Date().toISOString();
        payload.scheduled_at = null;
      } else if (status === 'scheduled') {
        payload.scheduled_at = scheduledIso;
        payload.published_at = null;
      } else if (status === 'draft') {
        payload.scheduled_at = null;
        payload.published_at = null;
      }
    }
    return payload;
  }

  async function saveTranslationForPost(c) {
    if (!c.postId || !C2.translate) return;
    var tr = c.translation || {};
    var lang = String(tr.lang || '').trim();
    var title = String(tr.title || '').trim();
    var body = String(tr.body || '');
    if (!lang) lang = C2.translate.defaultLangFor(c.fields.language);
    if (!title && !body.trim()) return;
    var args = { p_entity_type: 'post', p_entity_id: c.postId, p_target_lang: lang, p_translated_body: body };
    if (title) args.p_translated_title = title;
    var r = await st.sb.rpc('upsert_my_translation', args);
    if (r.error) throw r.error;
    var rows = (c.translation.existing || []).slice();
    var found = false;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].target_lang === lang) {
        found = true;
        rows[i] = Object.assign({}, rows[i], { translated_title: title || null, translated_body: body || null, status: 'ready', provider: 'author_manual', is_author_provided: true });
      }
    }
    if (!found) rows.push({ target_lang: lang, translated_title: title || null, translated_body: body || null, status: 'ready', provider: 'author_manual', is_author_provided: true });
    c.translation.existing = rows;
    c.translation.lang = lang; c.translation.title = title; c.translation.body = body;
    if (C2.translate.invalidate) C2.translate.invalidate('post', c.postId);
  }

  async function savePollForPost(c) {
    if (!c.poll.enabled) return;
    var opts = (c.poll.options || []).map(function (o) { return String(o || '').trim(); });
    var q = String(c.poll.question || '').trim();
    if (q.length < 1 || opts.length < 2 || opts.length > 10) return;
    var clean = true;
    for (var i = 0; i < opts.length; i++) if (opts[i].length < 1 || opts[i].length > 100) { clean = false; break; }
    if (!clean) return;
    var endsIso = fromLocalInput(c.poll.ends_at);
    var r = await st.sb.rpc('create_or_update_poll', {
      p_post_id: c.postId,
      p_question: q,
      p_options: opts,
      p_allow_multiple: !!c.poll.allow_multiple,
      p_ends_at: endsIso,
      p_is_anonymous: true
    });
    if (r.error) throw r.error;
  }

  async function savePost(c, mode) {
    // A manual save/publish/schedule supersedes any pending debounced auto-save.
    if (mode !== 'autosave' && c.autosaveTimer) {
      try { clearTimeout(c.autosaveTimer); } catch (e) { /* ignore */ }
      c.autosaveTimer = null;
    }
    if (mode === 'autosave' && c.status === 'published') return { ok: false, skipped: true };
    syncFromDom(c);
    if (mode !== 'autosave') {
      var verr = validate(c, mode);
      if (verr) return { ok: false, error: verr };
    }
    if (mode === 'autosave') {
      if (String(c.fields.title || '').trim().length < 1) return { ok: false, skipped: true };
      // Never auto-save an incomplete poll; manual saves validate it instead.
      if (c.poll.enabled) {
        var pq = String(c.poll.question || '').trim();
        var popts = (c.poll.options || []).map(function (o) { return String(o || '').trim(); });
        if (pq.length < 1 || popts.length < 2 || popts.length > 10 || popts.some(function (x) { return !x || x.length > 100; })) {
          // keep the draft save going, poll waits until it's valid
        }
      }
    }
    if (c.saving) { c.pendingSave = mode; return { ok: false, deferred: true }; }
    c.saving = true;
    c.saveState = 'saving';
    updateAutosaveIndicator(c);
    var err = null;
    try {
      var status = null;
      var schedIso = null;
      if (mode === 'draft') status = 'draft';
      else if (mode === 'publish') status = 'published';
      else if (mode === 'schedule') { status = 'scheduled'; schedIso = fromLocalInput(c.scheduleAt); }
      var payload = postPayload(c, status, schedIso);
      var res;
      if (c.postId) {
        var upd = st.sb.from('posts').update(payload).eq('id', c.postId).eq('author_id', st.user.id)
          .select('id,status,scheduled_at,published_at,updated_at').single();
        res = await upd;
      } else {
        if (!status) payload.status = 'draft';
        res = await st.sb.from('posts').insert(payload)
          .select('id,status,scheduled_at,published_at,updated_at').single();
      }
      if (res.error) throw res.error;
      var row = res.data || {};
      c.postId = row.id || c.postId;
      c.status = row.status || status || c.status || 'draft';
      c.loadedKey = c.postId ? ('post:' + c.postId) : c.loadedKey;
      c.lastSavedAt = row.updated_at || new Date().toISOString();
      c.dirty = false;
      c.saveState = 'saved';
      // Persist the draft id in the URL so a reload / other device resumes it.
      if (c.postId && location.hash.indexOf('/write?post=') < 0) {
        try { history.replaceState(null, '', location.pathname + location.search + '#/write?post=' + encodeURIComponent(c.postId)); } catch (e) { /* ignore */ }
      }
      try { await savePollForPost(c); } catch (pe) { throw pe; }
      try { await saveTranslationForPost(c); } catch (te2) { c.trError = errMsg(te2 && te2.message ? te2.message : te2); }
    } catch (e) {
      err = errMsg(e && e.message ? e.message : e);
      c.saveState = 'error';
      c.error = err;
    }
    c.saving = false;
    updateAutosaveIndicator(c);
    if (c.pendingSave) {
      var next = c.pendingSave;
      c.pendingSave = null;
      if (!err) return savePost(c, next);
    }
    if (!err && c.trError) return { ok: false, error: t('composer.tr.errOwner', 'The translation could not be saved for this post: {msg}', { msg: c.trError }), postId: c.postId, status: c.status };
    return err ? { ok: false, error: err } : { ok: true, postId: c.postId, status: c.status };
  }

  function autosaveText(c) {
    if (c.saveState === 'saving') return t('composer.autosave.saving', 'Saving draft…');
    if (c.saveState === 'saved') return t('composer.autosave.saved', 'Saved draft just now');
    if (c.saveState === 'error') return t('composer.autosave.error', 'Draft not saved — try again');
    return t('composer.autosave.idle', 'Draft auto-save on');
  }

  function updateAutosaveIndicator(c) {
    var el = document.querySelector('[data-autosave-status]');
    if (!el) return;
    el.textContent = autosaveText(c);
    el.setAttribute('data-state', c.saveState || 'idle');
  }

  function markDirty(c) {
    c.dirty = true;
    c.error = null;
    var el = document.querySelector('[data-autosave-status]');
    if (el && c.saveState !== 'saving') {
      el.textContent = t('composer.autosave.saved', 'Saved draft just now') === '' ? '' : t('composer.autosave.saving', 'Saving draft…');
      el.setAttribute('data-state', 'pending');
    }
    if (c.autosaveTimer) clearTimeout(c.autosaveTimer);
    var prefs = st.prefs || {};
    if (prefs.draft_autosave === false) return;
    c.autosaveTimer = setTimeout(function () {
      c.autosaveTimer = null;
      api.autoSave(c).catch(function () { /* indicator shows state */ });
    }, 850);
  }

  api.autoSave = async function (c) {
    if (!c || !amActiveMember()) return;
    var res = await savePost(c, 'autosave');
    if (res && res.error) {
      var errEl = document.getElementById('composer-error');
      if (errEl) { errEl.textContent = res.error; errEl.hidden = false; }
      updateAutosaveIndicator(c);
    }
    return res;
  };

  /* =========================================================================
   * Composer view HTML
   * ========================================================================= */

  function saveStatusHtml(c) {
    var state = c.saveState || 'idle';
    return '<span class="autosave-status" data-autosave-status="1" data-state="' + esc(state) + '" role="status">' + esc(autosaveText(c)) + '</span>';
  }

  function visibilityOptions(sel) {
    var opts = [
      ['public', t('blog.vis.public', 'Public')],
      ['friends', t('blog.vis.friends', 'Friends only')],
      ['private', t('blog.vis.private', 'Private')]
    ];
    return opts.map(function (o) {
      return '<option value="' + o[0] + '"' + (sel === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('');
  }

  function languageOptions(sel) {
    var codes = (C2.contentLanguages && C2.contentLanguages.codes) ? C2.contentLanguages.codes() : ['en', 'ko', 'ja', 'zh', 'fr', 'de', 'es'];
    return codes.map(function (code) {
      var label = (C2.contentLanguages && C2.contentLanguages.chipLabel) ? C2.contentLanguages.chipLabel(code) : code;
      return '<option value="' + esc(code) + '"' + (sel === code ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');
  }

  function pollBuilderHtml(c) {
    var p = c.poll;
    if (!p.enabled) {
      return '<section class="composer-section poll-builder" data-poll-builder="1" data-poll-enabled="false">' +
        '<div class="composer-sec-head"><h3>' + ico('bar-chart-3', 18) + '<span>' + esc(t('composer.poll.title', 'Poll')) + '</span></h3>' +
          '<button type="button" class="btn small" data-action="composer-poll-toggle" id="composer-poll-add">' + ico('plus', 15) + '<span>' + esc(t('composer.poll.add', 'Add poll')) + '</span></button></div>' +
        '<p class="help">' + esc(t('composer.poll.help', 'Ask readers a quick question (2–10 options, single or multiple choice, optional deadline).')) + '</p>' +
      '</section>';
    }
    var optRows = (p.options || []).map(function (v, i) {
      return '<div class="poll-option-row" data-poll-option-row="' + i + '">' +
        '<span class="poll-option-num" aria-hidden="true">' + (i + 1) + '</span>' +
        '<input class="input poll-option-input" type="text" maxlength="100" data-input="composer-poll-option" data-index="' + i + '" value="' + esc(v) + '" placeholder="' + esc(t('composer.poll.optionPh', 'Option {n}', { n: i + 1 })) + '" aria-label="' + esc(t('composer.poll.optionPh', 'Option {n}', { n: i + 1 })) + '">' +
        '<button type="button" class="icon-btn poll-option-remove" data-action="composer-poll-remove-option" data-index="' + i + '" aria-label="' + esc(t('composer.poll.remove', 'Remove poll')) + ' ' + (i + 1) + '"' + (p.options.length <= 2 ? ' disabled' : '') + '>' + ico('x', 15) + '</button>' +
      '</div>';
    }).join('');
    var singleCls = !p.allow_multiple ? ' active' : '';
    var multiCls = p.allow_multiple ? ' active' : '';
    return '<section class="composer-section poll-builder" data-poll-builder="1" data-poll-enabled="true">' +
      '<div class="composer-sec-head"><h3>' + ico('bar-chart-3', 18) + '<span>' + esc(t('composer.poll.title', 'Poll')) + '</span></h3>' +
        '<button type="button" class="btn small ghost" data-action="composer-poll-toggle" id="composer-poll-remove">' + ico('x', 14) + '<span>' + esc(t('composer.poll.remove', 'Remove poll')) + '</span></button></div>' +
      '<label class="field"><span class="label">' + esc(t('composer.poll.question', 'Question')) + '</span>' +
        '<input class="input" id="poll-question" type="text" maxlength="200" data-input="composer-poll-field" data-field="question" value="' + esc(p.question) + '" placeholder="' + esc(t('composer.poll.questionPh', 'Which tea do you reach for first?')) + '"></label>' +
      '<div class="poll-options-builder" data-poll-options="1">' +
        '<div class="poll-options-head"><span class="label">' + esc(t('composer.poll.options', 'Options ({n}/10)', { n: p.options.length })) + '</span>' +
          '<button type="button" class="btn small" data-action="composer-poll-add-option" id="composer-poll-add-option"' + (p.options.length >= 10 ? ' disabled' : '') + '>' + ico('plus', 14) + '<span>' + esc(t('composer.poll.addOption', 'Add option')) + '</span></button></div>' +
        '<div class="poll-option-rows">' + optRows + '</div>' +
      '</div>' +
      '<div class="poll-builder-row">' +
        '<div class="seg-control poll-mode-seg" role="group" aria-label="' + esc(t('composer.poll.title', 'Poll')) + '">' +
          '<button type="button" class="seg-btn' + singleCls + '" data-action="composer-poll-mode" data-multiple="false" aria-pressed="' + (!p.allow_multiple) + '">' + esc(t('composer.poll.single', 'Single choice')) + '</button>' +
          '<button type="button" class="seg-btn' + multiCls + '" data-action="composer-poll-mode" data-multiple="true" aria-pressed="' + (p.allow_multiple) + '">' + esc(t('composer.poll.multiple', 'Multiple choice')) + '</button>' +
        '</div>' +
        '<label class="field poll-deadline-field"><span class="label">' + esc(t('composer.poll.deadline', 'Deadline (optional)')) + '</span>' +
          '<input class="input" id="poll-ends-at" type="datetime-local" data-change="composer-poll-field" data-field="ends_at" value="' + esc(p.ends_at) + '"></label>' +
      '</div>' +
      '<p class="help">' + esc(t('composer.poll.deadlineHelp', 'Leave empty for no deadline. Uses your local timezone.')) + ' <span class="tz-chip" data-tz-label="poll">' + esc(tzText()) + '</span></p>' +
    '</section>';
  }

  function translationBuilderHtml(c) {
    if (!C2.translate) return '';
    var tr = c.translation || { lang: '', title: '', body: '', existing: [] };
    var srcLang = validLang(c.fields.language);
    var lang = tr.lang || C2.translate.defaultLangFor(srcLang);
    var ex = Array.isArray(tr.existing) ? tr.existing : [];
    var exHtml = ex.length
      ? '<p class="help tr-existing-note" data-composer-tr-existing="' + ex.length + '">' + ico('check', 13) + ' ' +
        esc(t('composer.tr.existing', 'Saved translations: {list}', { list: ex.map(function (r) { return C2.translate.label(r.target_lang) + (r.status === 'stale' ? ' (' + t('translate.staleShort', 'stale') + ')' : ''); }).join(', ') })) + '</p>'
      : '';
    return '<details class="composer-section composer-translation" data-composer-translation="1"' + (ex.length ? ' open' : '') + '>' +
      '<summary class="composer-tr-summary"><span class="composer-sec-head"><h3>' + ico('translate', 18) + '<span>' + esc(t('composer.tr.title', 'Author translation (optional)')) + '</span></h3>' +
        '<span class="muted small">' + esc(t('composer.tr.summary', 'Register a translation you wrote yourself')) + '</span></span></summary>' +
      '<p class="help">' + esc(t('composer.tr.help', 'Optional. Saved as an author-provided translation (author_manual) for the language you choose. The translation API is not connected — nothing is machine-translated.')) + '</p>' +
      exHtml +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(t('composer.tr.lang', 'Translation language')) + '</span>' +
          '<select class="input" id="composer-tr-lang" name="tr_lang" data-change="composer-tr-field" data-field="lang">' + C2.translate.langOptionsHtml(lang, srcLang) + '</select></label>' +
      '</div>' +
      '<label class="field"><span class="label">' + esc(t('translate.titleLabel', 'Translated title')) + '</span>' +
        '<input class="input" id="composer-tr-title" name="tr_title" type="text" maxlength="300" value="' + esc(tr.title || '') + '" data-input="composer-tr-field" data-field="title" placeholder="' + esc(t('composer.tr.titlePh', 'Title in the selected language')) + '" autocomplete="off"></label>' +
      '<label class="field"><span class="label">' + esc(t('translate.bodyLabel', 'Translated body')) + '</span>' +
        '<textarea class="input" id="composer-tr-body" name="tr_body" rows="5" maxlength="20000" data-input="composer-tr-field" data-field="body" placeholder="' + esc(t('composer.tr.bodyPh', 'Write the translation in the selected language…')) + '">' + esc(tr.body || '') + '</textarea></label>' +
      '<p class="help tr-inline-note" data-tr-inline-note="not_connected">' + esc(t('translate.targetNote', 'The translation API isn’t connected yet — only translations the author registered themselves are shown. No automatic or fake translations are generated.')) + '</p>' +
    '</details>';
  }

  function composeHtml(c) {
    var f = c.fields;
    var modeBanner = '';
    if (c.postId && c.status === 'draft') modeBanner = '<div class="composer-mode-banner" data-composer-mode="draft">' + ico('file-text', 15) + '<span>' + esc(t('composer.badge.draft', 'Editing draft')) + '</span></div>';
    else if (c.postId && c.status === 'scheduled') modeBanner = '<div class="composer-mode-banner" data-composer-mode="scheduled">' + ico('clock', 15) + '<span>' + esc(t('composer.badge.scheduled', 'Scheduled post')) + (c.scheduleAt ? ' · ' + esc(fmtLocal(fromLocalInput(c.scheduleAt))) : '') + '</span></div>';
    var catOpts = (c.categories || []).map(function (cat) {
      var vlabel = cat.visibility === 'friends' ? ' · ' + t('blog.vis.friends', 'Friends only') : (cat.visibility === 'private' ? ' · ' + t('blog.vis.private', 'Private') : '');
      return '<option value="' + esc(cat.id) + '"' + (String(f.category_id) === String(cat.id) ? ' selected' : '') + '>' + esc((C2.catName ? C2.catName(cat) : cat.name) + vlabel) + '</option>';
    }).join('');
    return modeBanner +
      '<form class="form composer-form" data-form="composer" novalidate>' +
        '<label class="field"><span class="label">' + esc(t('composer.titleLabel', 'Title')) + ' <span class="muted">(200)</span></span>' +
          '<input class="input composer-title" id="composer-title" name="title" type="text" maxlength="200" value="' + esc(f.title) + '" data-input="composer-field" data-field="title" placeholder="' + esc(t('composer.titlePh', 'A title for your post')) + '" autocomplete="off"></label>' +
        '<label class="field"><span class="label">' + esc(t('composer.bodyLabel', 'Body')) + '</span>' +
          '<textarea class="input composer-content" id="composer-content" name="content" rows="10" data-input="composer-field" data-field="content" placeholder="' + esc(t('composer.bodyPh', 'Write your story…')) + '">' + esc(f.content) + '</textarea></label>' +
        '<div class="composer-meta-grid">' +
          '<label class="field"><span class="label">' + esc(t('composer.category', 'Category')) + '</span>' +
            '<select class="input" id="composer-category" name="category_id" data-change="composer-field" data-field="category_id">' + (catOpts || '<option value="">' + esc(t('blog.cat.defaultName', 'All posts')) + '</option>') + '</select></label>' +
          '<label class="field"><span class="label">' + esc(t('composer.language', 'Language')) + '</span>' +
            '<select class="input" id="composer-language" name="language" data-change="composer-field" data-field="language">' + languageOptions(validLang(f.language)) + '</select></label>' +
          '<label class="field"><span class="label">' + esc(t('composer.visibility', 'Visibility')) + '</span>' +
            '<select class="input" id="composer-visibility" name="visibility" data-change="composer-field" data-field="visibility">' + visibilityOptions(validVisibility(f.visibility)) + '</select></label>' +
        '</div>' +
        '<label class="field"><span class="label">' + esc(t('composer.tags', 'Tags')) + '</span>' +
          '<input class="input" id="composer-tags" name="tags" type="text" maxlength="240" value="' + esc(f.tags) + '" data-input="composer-field" data-field="tags" placeholder="' + esc(t('composer.tagsPh', 'tea, morning, calm')) + '" autocomplete="off" autocapitalize="none" spellcheck="false">' +
          '<span class="help">' + esc(t('composer.tagsHelp', 'Up to 10 tags, separated by commas.')) + '</span></label>' +
        pollBuilderHtml(c) +
        translationBuilderHtml(c) +
        '<section class="composer-section schedule-box" data-schedule-box="1">' +
          '<div class="composer-sec-head"><h3>' + ico('clock', 18) + '<span>' + esc(t('composer.schedule.title', 'Schedule')) + '</span></h3>' +
            '<span class="tz-chip" data-tz-label="schedule">' + esc(tzText()) + '</span></div>' +
          '<label class="field"><span class="label">' + esc(t('composer.schedule.label', 'Date & time (your local timezone)')) + '</span>' +
            '<input class="input" id="composer-schedule-at" type="datetime-local" data-change="composer-schedule-at" value="' + esc(c.scheduleAt) + '"></label>' +
          '<p class="help">' + esc(t('composer.schedule.help', 'Choose a local date and time above, then press Schedule. Crevia publishes due posts on the server even if the app is closed.')) + '</p>' +
        '</section>' +
        '<p class="field-error" id="composer-error" role="alert"' + (c.error ? '' : ' hidden') + '>' + esc(c.error || '') + '</p>' +
        '<div class="composer-actions">' +
          '<div class="composer-save-state">' + saveStatusHtml(c) + '</div>' +
          '<div class="btn-row composer-btn-row">' +
            '<button type="button" class="btn" data-action="composer-save-draft" id="composer-save-draft">' + ico('save', 16) + '<span>' + esc(t('composer.saveDraft', 'Save Draft')) + '</span></button>' +
            '<button type="button" class="btn" data-action="composer-schedule" id="composer-schedule-btn">' + ico('calendar', 16) + '<span>' + esc(t('composer.schedule', 'Schedule')) + '</span></button>' +
            '<button type="button" class="btn primary" data-action="composer-publish" id="composer-publish">' + ico('send', 16) + '<span>' + esc(t('composer.publishNow', 'Publish Now')) + '</span></button>' +
          '</div>' +
        '</div>' +
      '</form>';
  }

  function draftRowHtml(x, c) {
    var pollBadge = c.pollPostIds && c.pollPostIds[x.id] ? ' <span class="badge badge-neutral" data-row-poll="1">' + ico('bar-chart-3', 12) + '<span>' + esc(t('composer.list.hasPoll', 'Poll attached')) + '</span></span>' : '';
    var vis = x.visibility === 'friends' ? ' · ' + t('blog.vis.friends', 'Friends only') : (x.visibility === 'private' ? ' · ' + t('blog.vis.private', 'Private') : '');
    return '<article class="card draft-row" data-draft-row="1" data-draft-id="' + esc(x.id) + '" data-post-id="' + esc(x.id) + '">' +
      '<div class="draft-main"><h3 class="draft-title">' + esc(x.title || t('composer.titlePh', 'A title for your post')) + '</h3>' +
        '<p class="post-meta">' + ico('clock', 13) + '<span>' + esc(t('composer.list.edited', 'Edited {when}', { when: fmtLocal(x.updated_at || x.created_at) })) + esc(vis) + '</span>' + pollBadge + '</p>' +
        (x.excerpt ? '<p class="post-excerpt">' + esc(x.excerpt) + '</p>' : '') + '</div>' +
      '<div class="btn-row row-actions">' +
        '<button type="button" class="btn small primary" data-action="draft-resume" data-post-id="' + esc(x.id) + '">' + ico('pencil', 14) + '<span>' + esc(t('composer.list.resume', 'Edit')) + '</span></button>' +
        '<button type="button" class="btn small danger-outline" data-action="draft-delete" data-post-id="' + esc(x.id) + '">' + ico('trash-2', 14) + '<span>' + esc(t('composer.list.delete', 'Delete')) + '</span></button>' +
      '</div>' +
    '</article>';
  }

  function scheduledRowHtml(x, c) {
    var local = fmtLocal(x.scheduled_at);
    return '<article class="card scheduled-row" data-scheduled-row="1" data-scheduled-id="' + esc(x.id) + '" data-post-id="' + esc(x.id) + '">' +
      '<div class="sched-main"><h3 class="sched-title">' + esc(x.title || t('composer.titlePh', 'A title for your post')) + '</h3>' +
        '<p class="post-meta sched-when" data-scheduled-when="1">' + ico('clock', 13) + '<span>' + esc(t('composer.list.scheduledFor', 'Scheduled for {when}', { when: local })) + ' · ' + esc(tzInfo().label) + '</span></p>' +
        (x.excerpt ? '<p class="post-excerpt">' + esc(x.excerpt) + '</p>' : '') + '</div>' +
      '<div class="btn-row row-actions">' +
        '<button type="button" class="btn small" data-action="scheduled-edit" data-post-id="' + esc(x.id) + '">' + ico('pencil', 14) + '<span>' + esc(t('composer.list.resume', 'Edit')) + '</span></button>' +
        '<button type="button" class="btn small primary" data-action="scheduled-publish-now" data-post-id="' + esc(x.id) + '">' + ico('send', 14) + '<span>' + esc(t('composer.list.publishNow', 'Publish now')) + '</span></button>' +
        '<button type="button" class="btn small danger-outline" data-action="scheduled-cancel" data-post-id="' + esc(x.id) + '">' + ico('x', 14) + '<span>' + esc(t('composer.list.cancel', 'Cancel schedule')) + '</span></button>' +
      '</div>' +
    '</article>';
  }

  function listTabHtml(c) {
    var drafts = c.drafts || [];
    var sched = c.scheduled || [];
    var dHtml = drafts.length ? drafts.map(function (x) { return draftRowHtml(x, c); }).join('')
      : '<div class="card empty-card" data-drafts-empty="1"><p class="empty">' + esc(t('composer.list.emptyDrafts', 'No drafts yet. Anything you start in Write is saved here automatically.')) + '</p></div>';
    var sHtml = sched.length ? sched.map(function (x) { return scheduledRowHtml(x, c); }).join('')
      : '<div class="card empty-card" data-scheduled-empty="1"><p class="empty">' + esc(t('composer.list.emptyScheduled', 'No scheduled posts. Pick a date and time in Write to schedule a post.')) + '</p></div>';
    return '<div class="composer-list" data-composer-list="1">' +
      '<section class="composer-list-section" data-drafts-section="1">' +
        '<div class="composer-sec-head"><h2>' + esc(t('composer.list.drafts', 'Drafts')) + ' <span class="count-pill" data-drafts-count="1">' + drafts.length + '</span></h2></div>' +
        '<div class="composer-rows">' + dHtml + '</div>' +
      '</section>' +
      '<section class="composer-list-section" data-scheduled-section="1">' +
        '<div class="composer-sec-head"><h2>' + esc(t('composer.list.scheduled', 'Scheduled')) + ' <span class="count-pill" data-scheduled-count="1">' + sched.length + '</span></h2>' +
          '<span class="tz-chip" data-tz-label="list">' + esc(tzText()) + '</span></div>' +
        '<div class="composer-rows">' + sHtml + '</div>' +
      '</section>' +
    '</div>';
  }

  /* =========================================================================
   * #/write view
   * ========================================================================= */

  C2.views.write = async function () {
    var seq = st.renderSeq;
    if (!st.session) return C2.views.auth('signin');
    if (!amActiveMember()) {
      C2.setMain('<section class="stack narrow"><div class="center-card card coming-card"><div class="big-icon" aria-hidden="true">' + ico('pen-line', 22) + '</div>' +
        '<p class="eyebrow">' + esc(t('composer.eyebrow', 'Write')) + '</p><h1>' + esc(t('composer.title', 'Post composer')) + '</h1>' +
        '<p class="muted">' + esc(t('composer.restricted', 'Writing opens for active members with a blog.')) + '</p>' +
        '<div class="btn-row center"><a class="btn primary" href="#/home">' + esc(t('nav.home', 'Home')) + '</a><a class="btn" href="#/explore">' + esc(t('home.exploreCta', 'Explore blogs')) + '</a></div></div></section>');
      return;
    }
    var route = C2.parseRoute();
    var q = route.query || {};
    var wantedKey = q.post ? ('post:' + q.post) : (q.tab ? ('tab:' + q.tab) : 'new');
    var c = api.ensure();
    if (c.loadedKey !== wantedKey) {
      var prevTimer = c.autosaveTimer;
      if (prevTimer) { try { clearTimeout(prevTimer); } catch (e) { /* ignore */ } }
      c = newState();
      c.loadedKey = wantedKey;
      if (q.tab === 'list' || q.tab === 'scheduled') c.tab = 'list';
      st.composer = c;
      await loadCategories(c);
      await loadLists(c);
      if (seq !== st.renderSeq) return;
      if (q.post) {
        var ok = await loadPostIntoState(c, q.post);
        if (seq !== st.renderSeq) return;
        if (!ok && !c.error) c.error = t('composer.error.postNotFound', 'That post could not be found.');
        await loadCategories(c);
        if (seq !== st.renderSeq) return;
      }
    } else if (!c.categories.length) {
      await loadCategories(c);
      if (seq !== st.renderSeq) return;
    }
    if (c.tab === 'list' && !c.saving) {
      // keep the list fresh whenever the tab is shown
      await loadLists(c);
      if (seq !== st.renderSeq) return;
    }

    var composeTabOn = c.tab !== 'list';
    var count = (c.drafts ? c.drafts.length : 0) + (c.scheduled ? c.scheduled.length : 0);
    var tabs = '<div class="seg-tabs composer-tabs" role="tablist" aria-label="' + esc(t('composer.title', 'Post composer')) + '">' +
      '<button type="button" role="tab" aria-selected="' + composeTabOn + '" class="seg-tab' + (composeTabOn ? ' active' : '') + '" data-action="composer-tab" data-tab="compose">' + ico('pen-line', 15) + '<span>' + esc(t('composer.tab.compose', 'Write')) + '</span></button>' +
      '<button type="button" role="tab" aria-selected="' + (!composeTabOn) + '" class="seg-tab' + (!composeTabOn ? ' active' : '') + '" data-action="composer-tab" data-tab="list" data-composer-list-tab="1">' + ico('file-text', 15) + '<span>' + esc(t('composer.tab.list', 'Drafts & Scheduled')) + '</span>' + (count ? ' <span class="count-pill">' + count + '</span>' : '') + '</button>' +
    '</div>';

    var body = c.tab === 'list' ? listTabHtml(c) : composeHtml(c);
    var html = '<section class="composer-page stack">' +
      '<header class="page-head composer-head"><div><p class="eyebrow">' + esc(t('composer.eyebrow', 'Write')) + '</p>' +
        '<h1>' + esc(t('composer.title', 'Post composer')) + '</h1>' +
        '<p class="muted">' + esc(t('composer.sub', 'Write something worth keeping — drafts save automatically and sync across devices.')) + '</p></div>' +
        '<span class="composer-tz-chip tz-chip" data-tz-label="header">' + ico('globe', 14) + '<span>' + esc(tzText()) + '</span></span></header>' +
      tabs +
      '<div class="composer-body" data-composer-tab="' + esc(c.tab) + '">' + body + '</div>' +
    '</section>';
    C2.setMain(html);
  };

  /* =========================================================================
   * Composer actions
   * ========================================================================= */

  C2.actions['composer-tab'] = async function (el) {
    var c = api.ensure();
    syncFromDom(c);
    c.tab = el.dataset.tab === 'list' ? 'list' : 'compose';
    if (c.tab === 'list') await loadLists(c);
    await C2.rerenderKeepScroll();
  };

  C2.actions['composer-tr-field'] = function (el) {
    var c = api.ensure();
    if (!c.translation) c.translation = { lang: '', title: '', body: '', existing: [] };
    var f = el.dataset.field;
    if (f === 'lang') c.translation.lang = el.value;
    else if (f === 'title') c.translation.title = el.value;
    else if (f === 'body') c.translation.body = el.value;
    markDirty(c);
  };

  C2.actions['composer-field'] = function (el) {
    var c = api.ensure();
    var f = el.dataset.field;
    if (f) c.fields[f] = el.value;
    markDirty(c);
  };

  C2.actions['composer-poll-field'] = function (el) {
    var c = api.ensure();
    var f = el.dataset.field;
    if (f === 'question') c.poll.question = el.value;
    else if (f === 'ends_at') c.poll.ends_at = el.value;
    markDirty(c);
  };

  C2.actions['composer-poll-option'] = function (el) {
    var c = api.ensure();
    var idx = Number(el.dataset.index);
    if (!isNaN(idx)) c.poll.options[idx] = el.value;
    markDirty(c);
  };

  C2.actions['composer-poll-toggle'] = async function () {
    var c = api.ensure();
    syncFromDom(c);
    c.poll.enabled = !c.poll.enabled;
    if (c.poll.enabled) {
      if (!c.poll.options || c.poll.options.length < 2) c.poll.options = ['', ''];
      while (c.poll.options.length < 2) c.poll.options.push('');
    }
    c.error = null;
    await C2.rerenderKeepScroll();
  };

  C2.actions['composer-poll-add-option'] = async function () {
    var c = api.ensure();
    syncFromDom(c);
    if (c.poll.options.length >= 10) {
      c.error = t('composer.error.pollOptions', 'A poll needs 2–10 options, each filled in (1–100 characters).');
    } else {
      c.poll.options.push('');
      c.error = null;
    }
    await C2.rerenderKeepScroll();
    if (c.poll.options.length <= 10) {
      var inputs = document.querySelectorAll('[data-input="composer-poll-option"]');
      if (inputs && inputs.length) { try { inputs[inputs.length - 1].focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }
  };

  C2.actions['composer-poll-remove-option'] = async function (el) {
    var c = api.ensure();
    syncFromDom(c);
    var idx = Number(el.dataset.index);
    if (isNaN(idx) || c.poll.options.length <= 2) return;
    c.poll.options.splice(idx, 1);
    c.error = null;
    await C2.rerenderKeepScroll();
  };

  C2.actions['composer-poll-mode'] = async function (el) {
    var c = api.ensure();
    syncFromDom(c);
    c.poll.allow_multiple = el.dataset.multiple === 'true';
    await C2.rerenderKeepScroll();
  };

  C2.actions['composer-schedule-at'] = function (el) {
    var c = api.ensure();
    c.scheduleAt = el.value;
    c.error = null;
  };

  function showComposerError(c, msg) {
    c.error = msg;
    var el = document.getElementById('composer-error');
    if (el) { el.textContent = msg; el.hidden = !msg; }
    else { C2.toast(msg, 'danger'); }
  }

  C2.actions['composer-save-draft'] = async function (el) {
    var c = api.ensure();
    syncFromDom(c);
    var verr = validate(c, 'draft');
    if (verr) { showComposerError(c, verr); return; }
    if (el) el.disabled = true;
    var res = await savePost(c, 'draft');
    if (el) el.disabled = false;
    if (!res.ok) { showComposerError(c, res.error); return; }
    showComposerError(c, '');
    updateAutosaveIndicator(c);
    // reflect draft status banner + URL id without losing typed values
    await C2.rerenderKeepScroll();
    C2.toast(t('composer.toast.draftSaved', 'Draft saved'));
  };

  C2.actions['composer-publish'] = async function (el) {
    var c = api.ensure();
    syncFromDom(c);
    var verr = validate(c, 'publish');
    if (verr) { showComposerError(c, verr); return; }
    if (el) el.disabled = true;
    var res = await savePost(c, 'publish');
    if (el) el.disabled = false;
    if (!res.ok) { showComposerError(c, res.error); return; }
    C2.toast(t('composer.toast.published', 'Published to your blog'));
    var handle = (st.profile && st.profile.handle) || '';
    C2.go('/u/' + encodeURIComponent(handle));
  };

  C2.actions['composer-schedule'] = async function (el) {
    var c = api.ensure();
    syncFromDom(c);
    var verr = validate(c, 'schedule');
    if (verr) { showComposerError(c, verr); return; }
    if (el) el.disabled = true;
    var res = await savePost(c, 'schedule');
    if (el) el.disabled = false;
    if (!res.ok) { showComposerError(c, res.error); return; }
    C2.toast(t('composer.toast.scheduled', 'Post scheduled'));
    C2.go('/write?tab=scheduled');
  };

  C2.actions['draft-resume'] = function (el) {
    var id = el.dataset.postId;
    if (id) C2.go('/write?post=' + encodeURIComponent(id));
  };
  C2.actions['scheduled-edit'] = C2.actions['draft-resume'];

  C2.actions['draft-delete'] = async function (el) {
    var id = el.dataset.postId;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.from('posts').delete().eq('id', id).eq('author_id', st.user.id);
    if (r.error) { el.disabled = false; C2.toast(errMsg(r.error.message), 'danger'); return; }
    C2.toast(t('composer.toast.deleted', 'Draft deleted'));
    var c = api.ensure();
    await loadLists(c);
    await C2.rerenderKeepScroll();
  };

  C2.actions['scheduled-publish-now'] = async function (el) {
    var id = el.dataset.postId;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('publish_post_now', { p_post_id: id });
    if (r.error) { el.disabled = false; C2.toast(errMsg(r.error.message), 'danger'); return; }
    C2.toast(t('composer.toast.publishedNow', 'Published now'));
    var c = api.ensure();
    await loadLists(c);
    await C2.rerenderKeepScroll();
  };

  C2.actions['scheduled-cancel'] = async function (el) {
    var id = el.dataset.postId;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('cancel_scheduled_post', { p_post_id: id });
    if (r.error) { el.disabled = false; C2.toast(errMsg(r.error.message), 'danger'); return; }
    C2.toast(t('composer.toast.canceled', 'Schedule canceled — moved back to drafts'));
    var c = api.ensure();
    await loadLists(c);
    await C2.rerenderKeepScroll();
  };

  /* =========================================================================
   * Poll voting + comments + pins actions
   * ========================================================================= */

  C2.actions['poll-vote'] = async function (el) {
    var pollEl = el.closest('[data-poll]');
    if (!pollEl) return;
    var pollId = el.dataset.pollId || pollEl.dataset.pollId;
    var inputs = pollEl.querySelectorAll('[data-poll-input]');
    var ids = [];
    for (var i = 0; i < inputs.length; i++) if (inputs[i].checked) ids.push(inputs[i].value);
    if (!ids.length) { C2.toast(t('poll.error.noSelection', 'Choose an option first.'), 'danger'); return; }
    el.disabled = true;
    var r = await st.sb.rpc('cast_poll_vote', { p_poll_id: pollId, p_option_ids: ids });
    if (r.error) {
      el.disabled = false;
      C2.toast(errMsg(r.error.message), 'danger');
      await C2.rerenderKeepScroll();
      return;
    }
    C2.toast(t('poll.toast.voted', 'Vote recorded — results are anonymous'));
    await C2.rerenderKeepScroll();
  };

  C2.actions['comment-mode'] = function (el) {
    var form = el.closest('form[data-form="add-comment"]');
    if (!form) return;
    var mode = el.dataset.mode === 'private' ? 'private' : 'normal';
    form.dataset.privateMode = mode;
    var hidden = form.querySelector('[data-comment-private-input]');
    if (hidden) hidden.value = mode === 'private' ? 'true' : 'false';
    var btns = form.querySelectorAll('[data-action="comment-mode"]');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].dataset.mode === mode;
      btns[i].classList.toggle('active', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    form.classList.toggle('is-private-mode', mode === 'private');
  };

  C2.forms['add-comment'] = async function (form) {
    var postId = form.dataset.postId;
    var bodyEl = form.querySelector('textarea[name="body"]');
    var body = bodyEl ? String(bodyEl.value || '').trim() : '';
    if (body.length < 1) { C2.toast(t('comments.error.empty', 'Please write a comment first.'), 'danger'); return; }
    if (body.length > 2000) { C2.toast(t('comments.error.tooLong', 'Comments can be up to 2,000 characters.'), 'danger'); return; }
    var privEl = form.querySelector('[data-comment-private-input]');
    var isPrivate = !!(privEl && privEl.value === 'true');
    if (!st.session || !st.user) return;
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    var r = await st.sb.from('comments').insert({
      post_id: postId,
      author_id: st.user.id,
      content: body,
      is_private: isPrivate
    }).select('id').single();
    if (r.error) {
      if (btn) btn.disabled = false;
      C2.toast(errMsg(r.error.message), 'danger');
      return;
    }
    C2.toast(isPrivate
      ? t('comments.toast.privatePosted', 'Private comment posted — only you and the blog owner can read it.')
      : t('comments.toast.posted', 'Comment posted'));
    await C2.rerenderKeepScroll();
  };

  C2.actions['comment-delete'] = async function (el) {
    var id = el.dataset.commentId;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.from('comments').delete().eq('id', id);
    if (r.error) { el.disabled = false; C2.toast(errMsg(r.error.message), 'danger'); return; }
    C2.toast(t('comments.toast.deleted', 'Comment deleted'));
    await C2.rerenderKeepScroll();
  };

  C2.actions['pin-post'] = async function (el) {
    var id = el.dataset.postId;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('pin_post', { p_post_id: id });
    if (r.error) { el.disabled = false; C2.toast(errMsg(r.error.message), 'danger'); return; }
    C2.toast(t('pin.toast.pinned', 'Pinned to the top of your blog'));
    await C2.render();
  };

  C2.actions['unpin-post'] = async function (el) {
    var id = el.dataset.postId;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('unpin_post', { p_post_id: id });
    if (r.error) { el.disabled = false; C2.toast(errMsg(r.error.message), 'danger'); return; }
    C2.toast(t('pin.toast.unpinned', 'Unpinned'));
    await C2.render();
  };

  async function movePinned(el, delta) {
    var id = el.dataset.postId;
    var d = st.blogData || {};
    var list = (d.pinnedPosts || []).slice().sort(function (a, b) {
      return ((a.pin_order == null ? 999 : a.pin_order) - (b.pin_order == null ? 999 : b.pin_order));
    });
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) { idx = i; break; }
    var swap = idx + delta;
    if (idx < 0 || swap < 0 || swap >= list.length) return;
    var tmp = list[idx]; list[idx] = list[swap]; list[swap] = tmp;
    var ids = list.map(function (p) { return p.id; });
    el.disabled = true;
    var r = await st.sb.rpc('reorder_pinned_posts', { p_post_ids: ids });
    if (r.error) { el.disabled = false; C2.toast(errMsg(r.error.message), 'danger'); return; }
    C2.toast(t('pin.toast.reordered', 'Pinned order updated'));
    await C2.render();
  }

  C2.actions['pin-move-up'] = function (el) { return movePinned(el, -1); };
  C2.actions['pin-move-down'] = function (el) { return movePinned(el, 1); };

  C2.composer = api;
})();
