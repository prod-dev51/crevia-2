/* =============================================================================
 * Crevia 2.0 — Mutual Two-Way Friends (client module)
 * -----------------------------------------------------------------------------
 * · Friends are MUTUAL: a friendship exists only after the recipient accepts
 *   the request (RPCs: send_friend_request / respond_friend_request /
 *   cancel_friend_request / remove_friend). There is NO one-way follow.
 * · Blocking works both ways (block_user / unblock_user) — blocked members can
 *   never send requests, appear in friend actions, or show up in the feed.
 * · Muting hides an author's posts from your feed without blocking them
 *   (mute_author / unmute_author).
 * · Content topics: categories + tags (no people suggestions anywhere!).
 * · Every member row shows renderCountryBadge(profile).
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }
  function ico(name, size) { return C2.icon(name, size || 18); }
  function lang() { return (window.C2_I18N && window.C2_I18N.current === 'ko') ? 'ko' : 'en'; }

  var api = {};

  /* ---------------------------------------------------------- taxonomy */

  var CATEGORIES = [
    'daily_life', 'development', 'novel', 'art', 'game', 'free_talk', 'other',
    'photography', 'travel', 'food', 'music', 'books', 'study',
    'health', 'lifestyle', 'business', 'science', 'movie', 'sports', 'fashion'
  ];
  var CATEGORY_LABELS = {
    daily_life: ['Daily Life', '일상'], development: ['Development', '개발'], novel: ['Web Novel', '웹소설'],
    art: ['Art', '그림·예술'], game: ['Games', '게임'], free_talk: ['Free Talk', '자유'], other: ['Other', '기타'],
    photography: ['Photography', '사진'], travel: ['Travel', '여행'], food: ['Food', '음식'], music: ['Music', '음악'],
    books: ['Books', '책'], study: ['Study', '공부'], health: ['Health', '건강'], lifestyle: ['Lifestyle', '라이프'],
    business: ['Business', '비즈니스'], science: ['Science', '과학'], movie: ['Movie', '영화'], sports: ['Sports', '스포츠'],
    fashion: ['Fashion', '패션']
  };
  /* Calm starter tags per category for the cold-start interests sheet. */
  var TAG_SUGGESTIONS = {
    photography: ['photography', 'streetphoto', 'film'],
    travel: ['travel', 'roadtrip', 'citywalk'],
    food: ['recipe', 'cooking', 'cafe'],
    music: ['music', 'piano', 'playlist'],
    books: ['books', 'novel', 'review'],
    study: ['study', 'language', 'notes'],
    lifestyle: ['lifestyle', 'minimal', 'morning'],
    development: ['coding', 'webdev', 'devlog'],
    game: ['game', 'indie', 'review'],
    art: ['art', 'drawing', 'sketch'],
    novel: ['webnovel', 'writing', 'plot']
  };

  api.CATEGORIES = CATEGORIES;
  api.categoryLabel = function (v) {
    var l = CATEGORY_LABELS[String(v || '')];
    if (!l) return String(v || '');
    return lang() === 'ko' ? l[1] : l[0];
  };
  api.tagSuggestionsHtml = function () {
    var out = [];
    Object.keys(TAG_SUGGESTIONS).forEach(function (c) {
      TAG_SUGGESTIONS[c].forEach(function (tg) { if (out.indexOf(tg) < 0) out.push(tg); });
    });
    return out;
  };

  /* ---------------------------------------------------------- state */

  function blank(supported) {
    return { supported: supported !== false, loaded: false, friends: [], received: [], sent: [], blocked: [], muted: [], interests: [], profiles: {} };
  }
  api.ensureState = function () {
    if (!st.friends) st.friends = blank(true);
    return st.friends;
  };
  api.reset = function () {
    var was = st.friends ? st.friends.supported : true;
    st.friends = blank(was);
  };

  api.load = async function () {
    var f = api.ensureState();
    var sb = st.sb;
    if (!sb || !st.session || !st.session.user) { f.loaded = true; return f; }
    var me = st.session.user.id;
    if (!f.supported) { f.loaded = true; return f; }
    try {
      var res = await Promise.all([
        sb.from('friend_requests').select('id,sender_id,recipient_id,status,message,created_at,responded_at').eq('status', 'pending').order('created_at', { ascending: false }).limit(100),
        sb.from('friendships').select('user_a_id,user_b_id,created_at').order('created_at', { ascending: false }).limit(200),
        sb.from('user_blocks').select('blocked_id,created_at').order('created_at', { ascending: false }).limit(200),
        sb.from('muted_authors').select('muted_user_id,created_at').order('created_at', { ascending: false }).limit(200),
        sb.from('user_interests').select('kind,value,source,weight,updated_at').order('kind', { ascending: true }).limit(100)
      ]);
      var err = res[0].error || res[1].error || res[2].error || res[3].error || res[4].error;
      if (err) {
        var msg = String(err.message || '');
        if (err.code === '42P01' || err.code === 'PGRST205' || err.code === 'PGRST202' || /does not exist/i.test(msg) || /could not find the table/i.test(msg)) {
          f.supported = false;
        }
        f.loaded = true;
        return f;
      }
      var reqs = res[0].data || [];
      var reqReceived = [], reqSent = [];
      reqs.forEach(function (r) {
        if (r.recipient_id === me) reqReceived.push(r);
        else if (r.sender_id === me) reqSent.push(r);
      });
      var friendRows = (res[1].data || []).filter(function (x) { return x.user_a_id === me || x.user_b_id === me; });
      var blockRows = res[2].data || [];
      var muteRows = res[3].data || [];

      var ids = [];
      function addId(u) { if (u && ids.indexOf(u) < 0) ids.push(u); }
      reqReceived.forEach(function (r) { addId(r.sender_id); });
      reqSent.forEach(function (r) { addId(r.recipient_id); });
      friendRows.forEach(function (x) { addId(x.user_a_id === me ? x.user_b_id : x.user_a_id); });
      blockRows.forEach(function (x) { addId(x.blocked_id); });
      muteRows.forEach(function (x) { addId(x.muted_user_id); });

      var profMap = {};
      if (ids.length) {
        var pr = await sb.from('public_profiles').select('id,handle,display_name,avatar_url,bio,country_code,country_status,has_public_blog,blog_slug,default_avatar_key').in('id', ids).limit(200);
        if (pr.error && /default_avatar_key/.test(String(pr.error.message || ''))) {
          pr = await sb.from('public_profiles').select('id,handle,display_name,avatar_url,bio,country_code,country_status,has_public_blog,blog_slug').in('id', ids).limit(200);
        }
        if (!pr.error) (pr.data || []).forEach(function (p) { profMap[p.id] = p; });
      }
      function prof(id) { return profMap[id] || { id: id, handle: '', display_name: '', country_status: 'unverified', country_code: null }; }

      f.profiles = profMap;
      f.friends = friendRows.map(function (x) {
        var id = x.user_a_id === me ? x.user_b_id : x.user_a_id;
        return { id: id, since: x.created_at, profile: prof(id) };
      });
      f.received = reqReceived.map(function (r) { return { id: r.id, sender_id: r.sender_id, message: r.message, created_at: r.created_at, profile: prof(r.sender_id) }; });
      f.sent = reqSent.map(function (r) { return { id: r.id, recipient_id: r.recipient_id, message: r.message, created_at: r.created_at, profile: prof(r.recipient_id) }; });
      f.blocked = blockRows.map(function (x) { return { id: x.blocked_id, created_at: x.created_at, profile: prof(x.blocked_id) }; });
      f.muted = muteRows.map(function (x) { return { id: x.muted_user_id, created_at: x.created_at, profile: prof(x.muted_user_id) }; });
      f.interests = (res[4].data || []).map(function (i) { return { kind: i.kind, value: i.value, source: i.source, weight: Number(i.weight || 1) }; });
      f.loaded = true;
    } catch (e) {
      f.loaded = true;
    }
    return f;
  };

  api.counts = function () {
    var f = api.ensureState();
    return { friends: f.friends.length, received: f.received.length, sent: f.sent.length, blocked: f.blocked.length, muted: f.muted.length };
  };

  /** Relationship of the signed-in member to `uid`:
   *  guest | self | friends | pending_out | pending_in | blocked | none */
  api.relation = function (uid) {
    var f = api.ensureState();
    var me = (st.session && st.session.user) ? st.session.user.id : null;
    if (!me) return { state: 'guest' };
    if (!uid) return { state: 'none' };
    if (String(uid) === String(me)) return { state: 'self' };
    var i;
    for (i = 0; i < f.blocked.length; i++) if (f.blocked[i].id === uid) return { state: 'blocked' };
    for (i = 0; i < f.friends.length; i++) if (f.friends[i].id === uid) return { state: 'friends', since: f.friends[i].since };
    for (i = 0; i < f.received.length; i++) if (f.received[i].sender_id === uid) return { state: 'pending_in', requestId: f.received[i].id, message: f.received[i].message };
    for (i = 0; i < f.sent.length; i++) if (f.sent[i].recipient_id === uid) return { state: 'pending_out', requestId: f.sent[i].id, message: f.sent[i].message };
    return { state: 'none' };
  };

  api.isMuted = function (uid) {
    var f = api.ensureState();
    for (var i = 0; i < f.muted.length; i++) if (f.muted[i].id === uid) return true;
    return false;
  };

  /* ---------------------------------------------------------- buttons */

  /** Mutual friend button: Add friend / Pending (Cancel) / Accept request / Friends (Remove) / Blocked.
   *  NEVER a "Follow" button. */
  api.friendButtonHtml = function (profile, opts) {
    opts = opts || {};
    var rel = api.relation(profile && profile.id);
    var uid = esc((profile && profile.id) || '');
    var handle = esc((profile && profile.handle) || '');
    var cls = 'btn friend-btn' + (opts.size === 'sm' ? ' small' : '');
    var stt = rel.state;
    if (stt === 'self' || stt === 'guest') return '';
    if (stt === 'blocked') {
      return '<button type="button" class="' + cls + ' friend-btn-blocked" data-action="friend" data-verb="unblock" data-uid="' + uid + '" data-handle="' + handle + '" data-friend-state="blocked">' + esc(t('friends.btn.blocked', 'Blocked · Unblock')) + '</button>';
    }
    if (stt === 'friends') {
      return '<button type="button" class="' + cls + '" data-action="friend" data-verb="remove" data-uid="' + uid + '" data-handle="' + handle + '" data-friend-state="friends">' + esc(t('friends.btn.friends', 'Friends · Remove')) + '</button>';
    }
    if (stt === 'pending_out') {
      return '<button type="button" class="' + cls + '" data-action="friend" data-verb="cancel" data-req="' + esc(rel.requestId) + '" data-uid="' + uid + '" data-handle="' + handle + '" data-friend-state="pending_out">' + esc(t('friends.btn.pending', 'Pending · Cancel')) + '</button>';
    }
    if (stt === 'pending_in') {
      return '<button type="button" class="' + cls + ' primary" data-action="friend" data-verb="accept" data-req="' + esc(rel.requestId) + '" data-uid="' + uid + '" data-handle="' + handle + '" data-friend-state="pending_in">' + esc(t('friends.btn.accept', 'Accept request')) + '</button>';
    }
    return '<button type="button" class="' + cls + ' primary friend-btn-add" data-action="friend" data-verb="add" data-uid="' + uid + '" data-handle="' + handle + '" data-friend-state="none">' + esc(t('friends.btn.add', 'Add friend')) + '</button>';
  };

  /** Calm block/unblock toggle shown next to the friend button on a profile. */
  api.blockButtonHtml = function (profile, opts) {
    opts = opts || {};
    var rel = api.relation(profile && profile.id);
    if (rel.state === 'self' || rel.state === 'guest' || rel.state === 'blocked') return '';
    var uid = esc((profile && profile.id) || '');
    var handle = esc((profile && profile.handle) || '');
    return '<button type="button" class="btn small ghost friend-block-btn" data-action="friend" data-verb="block" data-uid="' + uid + '" data-handle="' + handle + '" data-friend-state="block-action">' + esc(t('friends.btn.block', 'Block')) + '</button>';
  };

  /* ---------------------------------------------------------- views: #/friends */

  function badge(profile) {
    return (C2.country && C2.country.badge) ? C2.country.badge(profile, { size: 'sm' }) : (window.renderCountryBadge ? window.renderCountryBadge(profile) : '');
  }

  function whoHtml(profile, sub) {
    var p = profile || {};
    var name = esc(p.display_name || p.handle || t('friends.unknown', 'Member'));
    var handleLine = p.handle ? '<span class="muted small">»' + esc(p.handle) + '</span>' : '';
    return C2.avatarHtml(p, 'avatar-md') +
      '<div class="friend-who-text"><div class="friend-name"><strong>' + name + '</strong>' + badge(p) + ' ' + handleLine + '</div>' + (sub || '') + '</div>';
  }

  function rowActions(html) {
    return '<div class="friend-row-actions">' + html + '</div>';
  }

  function profileLink(p) {
    if (!p || !p.handle) return '';
    return '<a class="btn small ghost" href="#/u/' + encodeURIComponent(p.handle) + '">' + esc(t('friends.viewBlog', 'Blog')) + '</a>';
  }

  function friendsTabHtml(f) {
    if (!f.friends.length) {
      return '<div class="card empty-card friend-empty" data-friends-empty="friends"><p class="empty">' + esc(t('friends.empty.friends', 'No friends yet. Open someone’s post or blog and press “Add friend” — a friendship starts when they accept.')) + '</p>' +
        '<div class="btn-row center"><a class="btn primary" href="#/home">' + esc(t('friends.empty.cta', 'Browse posts in Home')) + '</a></div></div>';
    }
    return f.friends.map(function (row) {
      var p = row.profile;
      var sub = '<p class="friend-meta">' + esc(t('friends.since', 'Friends since {date}', { date: C2.fmtDate(row.since, false) })) + '</p>';
      return '<article class="card friend-row" data-friend-row data-uid="' + esc(row.id) + '" data-friend-state="friends">' +
        whoHtml(p, sub) +
        rowActions(profileLink(p) +
          '<a class="btn small ghost friend-msg-btn" href="#/messages?to=' + encodeURIComponent(row.id) + '" data-friend-message="1">' + ico('message-square', 15) + '<span>' + esc(t('dm.sendMessage', 'Send message')) + '</span></a>' +
          '<button type="button" class="btn small" data-action="friend" data-verb="remove" data-uid="' + esc(row.id) + '" data-handle="' + esc(p.handle || '') + '">' + esc(t('friends.btn.remove', 'Remove friend')) + '</button>') +
      '</article>';
    }).join('');
  }

  function receivedTabHtml(f) {
    if (!f.received.length) {
      return '<div class="card empty-card friend-empty" data-friends-empty="received"><p class="empty">' + esc(t('friends.empty.received', 'No incoming friend requests right now.')) + '</p></div>';
    }
    return f.received.map(function (row) {
      var p = row.profile;
      var msg = row.message ? '<blockquote class="quote friend-message"><p class="pre-wrap">' + esc(row.message) + '</p></blockquote>' : '';
      var sub = msg + '<p class="friend-meta">' + esc(t('friends.requestedOn', 'Requested {date}', { date: C2.fmtDate(row.created_at) })) + '</p>';
      return '<article class="card friend-row friend-request-row" data-friend-row data-request-id="' + esc(row.id) + '" data-uid="' + esc(row.sender_id) + '" data-friend-state="pending_in">' +
        whoHtml(p, sub) +
        rowActions(profileLink(p) +
          '<button type="button" class="btn small primary" data-action="friend" data-verb="accept" data-req="' + esc(row.id) + '" data-uid="' + esc(row.sender_id) + '" data-handle="' + esc(p.handle || '') + '">' + esc(t('friends.btn.accept', 'Accept request')) + '</button>' +
          '<button type="button" class="btn small" data-action="friend" data-verb="reject" data-req="' + esc(row.id) + '" data-uid="' + esc(row.sender_id) + '" data-handle="' + esc(p.handle || '') + '">' + esc(t('friends.btn.reject', 'Reject')) + '</button>') +
      '</article>';
    }).join('');
  }

  function sentTabHtml(f) {
    if (!f.sent.length) {
      return '<div class="card empty-card friend-empty" data-friends-empty="sent"><p class="empty">' + esc(t('friends.empty.sent', 'You have no pending sent requests.')) + '</p></div>';
    }
    return f.sent.map(function (row) {
      var p = row.profile;
      var msg = row.message ? '<blockquote class="quote friend-message"><p class="pre-wrap">' + esc(row.message) + '</p></blockquote>' : '';
      var sub = msg + '<p class="friend-meta">' + esc(t('friends.sentOn', 'Sent {date} · waiting for a reply', { date: C2.fmtDate(row.created_at) })) + '</p>';
      return '<article class="card friend-row friend-request-row" data-friend-row data-request-id="' + esc(row.id) + '" data-uid="' + esc(row.recipient_id) + '" data-friend-state="pending_out">' +
        whoHtml(p, sub) +
        rowActions(profileLink(p) +
          '<button type="button" class="btn small" data-action="friend" data-verb="cancel" data-req="' + esc(row.id) + '" data-uid="' + esc(row.recipient_id) + '" data-handle="' + esc(p.handle || '') + '">' + esc(t('friends.btn.cancel', 'Cancel request')) + '</button>') +
      '</article>';
    }).join('');
  }

  function blockedTabHtml(f) {
    var html = '<div class="friend-blocked-section" data-friends-section="blocked">' +
      '<h2 class="h4">' + esc(t('friends.blocked.title', 'Blocked members')) + ' <span class="count-pill">' + f.blocked.length + '</span></h2>' +
      '<p class="help">' + esc(t('friends.blocked.help', 'Blocked members can’t send you friend requests, see your friends-only posts, or appear in your feed. Blocking also removes an existing friendship.')) + '</p>';
    if (!f.blocked.length) {
      html += '<div class="card empty-card" data-friends-empty="blocked"><p class="empty">' + esc(t('friends.blocked.empty', 'You haven’t blocked anyone.')) + '</p></div>';
    } else {
      html += f.blocked.map(function (row) {
        var p = row.profile;
        var sub = '<p class="friend-meta">' + esc(t('friends.blocked.since', 'Blocked {date}', { date: C2.fmtDate(row.created_at, false) })) + '</p>';
        return '<article class="card friend-row" data-friend-row data-uid="' + esc(row.id) + '" data-friend-state="blocked">' +
          whoHtml(p, sub) +
          rowActions('<button type="button" class="btn small" data-action="friend" data-verb="unblock" data-uid="' + esc(row.id) + '" data-handle="' + esc(p.handle || '') + '">' + esc(t('friends.btn.unblock', 'Unblock')) + '</button>') +
        '</article>';
      }).join('');
    }
    html += '</div>' +
      '<div class="friend-muted-section" data-friends-section="muted">' +
      '<h2 class="h4">' + esc(t('friends.muted.title', 'Muted authors')) + ' <span class="count-pill">' + f.muted.length + '</span></h2>' +
      '<p class="help">' + esc(t('friends.muted.help', 'Muted authors are not blocked — their posts are just hidden from your Home feed and recommendations.')) + '</p>';
    if (!f.muted.length) {
      html += '<div class="card empty-card" data-friends-empty="muted"><p class="empty">' + esc(t('friends.muted.empty', 'You haven’t muted anyone. Use “Hide author’s posts” on a post in Home.')) + '</p></div>';
    } else {
      html += f.muted.map(function (row) {
        var p = row.profile;
        var sub = '<p class="friend-meta">' + esc(t('friends.muted.since', 'Muted {date}', { date: C2.fmtDate(row.created_at, false) })) + '</p>';
        return '<article class="card friend-row" data-friend-row data-uid="' + esc(row.id) + '" data-friend-state="muted">' +
          whoHtml(p, sub) +
          rowActions('<button type="button" class="btn small" data-action="friend" data-verb="unmute" data-uid="' + esc(row.id) + '" data-handle="' + esc(p.handle || '') + '">' + esc(t('friends.btn.unmute', 'Unmute')) + '</button>') +
        '</article>';
      }).join('');
    }
    html += '</div>';
    return html;
  }

  C2.views.friends = async function () {
    var seq = st.renderSeq;
    // Always refresh: a request may have been accepted in another session since the last load.
    await api.load();
    if (seq !== st.renderSeq) return;
    var route = C2.parseRoute();
    var tab = (route.query && route.query.tab) || st.friendsTab || 'friends';
    if (['friends', 'received', 'sent', 'blocked'].indexOf(tab) < 0) tab = 'friends';
    st.friendsTab = tab;
    var f = api.ensureState();

    var tabs = [
      ['friends', t('friends.tab.friends', 'Friends List'), f.friends.length],
      ['received', t('friends.tab.received', 'Received Requests'), f.received.length],
      ['sent', t('friends.tab.sent', 'Sent Requests'), f.sent.length],
      ['blocked', t('friends.tab.blocked', 'Blocked'), f.blocked.length]
    ];
    var tabBtns = tabs.map(function (x) {
      var on = x[0] === tab;
      var pill = '<span class="count-pill' + (x[0] === 'received' && x[2] > 0 ? ' count-pill-alert' : '') + '">' + x[2] + '</span>';
      return '<button type="button" role="tab" aria-selected="' + on + '" class="seg-tab' + (on ? ' active' : '') + '" data-action="friends-tab" data-tab="' + x[0] + '">' + esc(x[1]) + ' ' + pill + '</button>';
    }).join('');

    var body = tab === 'received' ? receivedTabHtml(f)
      : tab === 'sent' ? sentTabHtml(f)
      : tab === 'blocked' ? blockedTabHtml(f)
      : friendsTabHtml(f);

    var html = '<section class="friends-page stack narrow">' +
      '<header class="page-head"><div><p class="eyebrow">' + esc(t('friends.eyebrow', 'Friends · two-way')) + '</p><h1>' + esc(t('friends.title', 'Friends')) + '</h1>' +
        '<p class="muted">' + esc(t('friends.sub', 'Friends on Crevia are mutual — a friendship starts only when the other member accepts. Meet people through their posts, not from a people list.')) + '</p></div>' +
        (f.received.length ? C2.badge(t('friends.pendingBadge', '{n} waiting for your reply', { n: f.received.length }), 'warn') : C2.badge(t('friends.mutualBadge', 'Mutual only'), 'info')) +
      '</header>' +
      '<div class="seg-tabs friends-tabs" role="tablist" aria-label="' + esc(t('friends.title', 'Friends')) + '" data-friends-tabs="1">' + tabBtns + '</div>' +
      '<div class="friends-panel" data-friends-tab="' + esc(tab) + '">' + body + '</div>' +
    '</section>';
    C2.setMain(html);
  };

  C2.actions['friends-tab'] = function (el) {
    var tab = el.dataset.tab || 'friends';
    st.friendsTab = tab;
    C2.go('/friends?tab=' + encodeURIComponent(tab));
  };

  /* ---------------------------------------------------------- actions */

  function afterFriendChange() {
    return C2.parseRoute().parts[0] === 'settings' ? C2.rerenderKeepScroll() : C2.render();
  }

  C2.actions['friend'] = async function (el) {
    var verb = el.dataset.verb || '';
    var uid = el.dataset.uid || '';
    var req = el.dataset.req || '';
    var handle = el.dataset.handle ? '»' + el.dataset.handle : '';
    var sb = st.sb;
    if (!st.session) { C2.toast(t('friend.error.not_authenticated', 'Please sign in first.'), 'danger'); return; }
    if (el.disabled) return;
    el.disabled = true;
    var res = null, okMsg = null;
    try {
      if (verb === 'add') {
        res = await sb.rpc('send_friend_request', { p_recipient_id: uid, p_message: '' });
        okMsg = t('friends.toast.sent', 'Friend request sent to {who}. It becomes a friendship only when they accept.', { who: handle || t('friends.someone', 'this member') });
      } else if (verb === 'cancel') {
        res = await sb.rpc('cancel_friend_request', { p_request_id: req });
        okMsg = t('friends.toast.canceled', 'Friend request canceled.');
      } else if (verb === 'accept') {
        res = await sb.rpc('respond_friend_request', { p_request_id: req, p_decision: 'accept' });
        okMsg = t('friends.toast.accepted', 'You are now friends with {who}.', { who: handle || t('friends.someone', 'this member') });
      } else if (verb === 'reject') {
        res = await sb.rpc('respond_friend_request', { p_request_id: req, p_decision: 'reject' });
        okMsg = t('friends.toast.rejected', 'Friend request rejected.');
      } else if (verb === 'remove') {
        res = await sb.rpc('remove_friend', { p_friend_id: uid });
        okMsg = t('friends.toast.removed', 'Friend removed.');
      } else if (verb === 'block') {
        res = await sb.rpc('block_user', { p_target_id: uid });
        okMsg = t('friends.toast.blocked', 'Blocked {who}. Their posts and requests are hidden.', { who: handle || t('friends.someone', 'this member') });
      } else if (verb === 'unblock') {
        res = await sb.rpc('unblock_user', { p_target_id: uid });
        okMsg = t('friends.toast.unblocked', 'Unblocked {who}.', { who: handle || t('friends.someone', 'this member') });
      } else if (verb === 'mute') {
        res = await sb.rpc('mute_author', { p_target_id: uid });
        okMsg = t('friends.toast.muted', 'Hid {who}’s posts from your feed. Manage in Friends → Blocked.', { who: handle || t('friends.someone', 'this member') });
      } else if (verb === 'unmute') {
        res = await sb.rpc('unmute_author', { p_target_id: uid });
        okMsg = t('friends.toast.unmuted', 'Unmuted {who} — their posts can appear in your feed again.', { who: handle || t('friends.someone', 'this member') });
      } else {
        el.disabled = false;
        return;
      }
    } catch (e) {
      res = { error: { message: (e && e.message) || 'error' } };
    }
    if (res && res.error) {
      el.disabled = false;
      C2.toast(C2.rpcErrMsg(res.error.message || ''), 'danger');
      return;
    }
    await api.load();
    if (C2.refreshUnread) { try { await C2.refreshUnread(); } catch (e) { /* ignore */ } }
    C2.toast(okMsg || t('friends.toast.done', 'Done'));
    await afterFriendChange();
  };

  /* ------------------------------------------------ settings → Blocked panel */

  api.blockedPanelHtml = function () {
    var f = api.ensureState();
    var html = '<div class="settings-blocked-panel" data-settings-blocked="1">' +
      '<p class="help">' + esc(t('friends.settings.help', 'Blocking is mutual protection: blocked members can’t send you friend requests, see your friends-only posts, or appear in your Home feed. Muted authors are only hidden from your feed.')) + '</p>' +
      '<h3 class="h4">' + esc(t('friends.blocked.title', 'Blocked members')) + ' <span class="count-pill">' + f.blocked.length + '</span></h3>';
    if (!f.blocked.length) {
      html += '<div class="empty-state friend-empty" data-friends-empty="blocked"><div class="big-icon" aria-hidden="true">' + ico('ban', 22) + '</div><p><strong>' + esc(t('friends.blocked.empty', 'You haven’t blocked anyone.')) + '</strong></p></div>';
    } else {
      html += '<div class="settings-blocked-list">' + f.blocked.map(function (row) {
        var p = row.profile;
        return '<div class="card friend-row" data-friend-row data-uid="' + esc(row.id) + '" data-friend-state="blocked">' + whoHtml(p, '') +
          rowActions('<button type="button" class="btn small" data-action="friend" data-verb="unblock" data-uid="' + esc(row.id) + '" data-handle="' + esc(p.handle || '') + '">' + esc(t('friends.btn.unblock', 'Unblock')) + '</button>') + '</div>';
      }).join('') + '</div>';
    }
    html += '<h3 class="h4">' + esc(t('friends.muted.title', 'Muted authors')) + ' <span class="count-pill">' + f.muted.length + '</span></h3>';
    if (!f.muted.length) {
      html += '<p class="empty">' + esc(t('friends.muted.empty', 'You haven’t muted anyone. Use “Hide author’s posts” on a post in Home.')) + '</p>';
    } else {
      html += '<div class="settings-blocked-list">' + f.muted.map(function (row) {
        var p = row.profile;
        return '<div class="card friend-row" data-friend-row data-uid="' + esc(row.id) + '" data-friend-state="muted">' + whoHtml(p, '') +
          rowActions('<button type="button" class="btn small" data-action="friend" data-verb="unmute" data-uid="' + esc(row.id) + '" data-handle="' + esc(p.handle || '') + '">' + esc(t('friends.btn.unmute', 'Unmute')) + '</button>') + '</div>';
      }).join('') + '</div>';
    }
    html += '<div class="btn-row"><a class="btn" href="#/friends?tab=blocked" data-action="sheet-close">' + esc(t('friends.settings.open', 'Open Friends → Blocked')) + '</a></div>' +
    '</div>';
    return html;
  };

  api.renderCountryBadge = badge;
  window.C2.friends = api;
  window.C2_FRIENDS = api;
})();
