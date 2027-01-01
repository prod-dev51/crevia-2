/* =============================================================================
 * Crevia 2.0 — Messages (메시지 / Messages) — private 1:1 conversations
 * -----------------------------------------------------------------------------
 * · Route: #/messages (conversation list) · #/messages/<threadId> (thread)
 *          #/messages?to=<memberId> (start a new conversation from a blog)
 * · Every read/write goes through the 027 SECURITY DEFINER RPCs:
 *     dm_list_threads · dm_unread_count · dm_get_thread · dm_mark_read ·
 *     dm_send_message
 * · Blocks reuse user_blocks + block_user()/unblock_user(). A blocked pair
 *   (either direction) can never send new messages; the existing conversation
 *   stays visible so either side can unblock.
 * · Read receipts: every own bubble shows 읽음 / Read (read_at) or 안 읽음 / Unread.
 * · No ads on this screen. No raw DB / server error codes are shown — every
 *   error is mapped to a friendly KO/EN sentence.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }
  function ico(name, size) { return C2.icon(name, size || 18); }
  function me() { return (st.session && st.session.user) ? st.session.user.id : null; }

  function blank() {
    return {
      list: [], listLoaded: false, unreadTotal: 0, listError: null,
      thread: null, threadId: null, messages: [], threadError: null,
      composeTo: null, composeError: null,
      sending: false
    };
  }

  var api = {};

  api.reset = function () {
    st.messages = blank();
    st.dmUnread = 0;
  };

  api.ensure = function () {
    if (!st.messages) st.messages = blank();
    return st.messages;
  };

  /** Friendly text for any error thrown by the message RPCs. */
  function friendly(err) {
    var raw = String((err && err.message) || err || '');
    if (!raw) return t('dm.loadError', 'Could not load your messages. Please try again.');
    var mapped = C2.rpcErrMsg ? C2.rpcErrMsg(raw) : raw;
    if (!mapped || mapped === raw) return t('dm.loadError', 'Could not load your messages. Please try again.');
    return mapped;
  }

  /* ------------------------------------------------------------ unread count */

  api.refreshUnread = async function () {
    var uid = me();
    var m = api.ensure();
    if (!st.sb || !uid) { st.dmUnread = 0; return 0; }
    try {
      var r = await st.sb.rpc('dm_unread_count');
      if (!r.error && r.data && r.data.ok) {
        st.dmUnread = Number(r.data.unread || 0);
        m.unreadTotal = st.dmUnread;
      }
    } catch (e) { /* badge is optional — never break the page */ }
    return st.dmUnread || 0;
  };

  /* ------------------------------------------------------------ thread list */

  api.loadList = async function () {
    var m = api.ensure();
    if (!st.sb || !me()) return m;
    try {
      var r = await st.sb.rpc('dm_list_threads');
      if (r.error) {
        m.listError = friendly(r.error);
        m.listLoaded = true;
        return m;
      }
      var d = r.data || {};
      m.list = Array.isArray(d.threads) ? d.threads : [];
      m.unreadTotal = Number(d.unread_total || 0);
      st.dmUnread = m.unreadTotal;
      m.listError = null;
      m.listLoaded = true;
    } catch (e) {
      m.listError = t('dm.loadError', 'Could not load your messages. Please try again.');
      m.listLoaded = true;
    }
    return m;
  };

  api.peerOf = function (thread) {
    return (thread && thread.peer) ? thread.peer : {};
  };

  api.threadExistsWith = function (peerId) {
    var m = api.ensure();
    for (var i = 0; i < m.list.length; i++) {
      var p = api.peerOf(m.list[i]);
      if (String(p.id) === String(peerId)) return m.list[i];
    }
    return null;
  };

  /* --------------------------------------------------------------- rendering */

  function countryOrOfficial(profile) {
    var out = '';
    if (profile && profile.official_role && C2.officialBadge) out += ' ' + C2.officialBadge();
    if (profile && C2.country && C2.country.badge) out += C2.country.badge(profile, { size: 'sm' });
    return out;
  }

  function previewText(thread) {
    var lm = thread.last_message;
    if (!lm) return '';
    var prefix = (lm.sender_id === me()) ? (t('dm.you', 'You') + ': ') : '';
    return prefix + String(lm.body || '').replace(/\s+/g, ' ').slice(0, 140);
  }

  function listRowHtml(thread) {
    var p = api.peerOf(thread);
    var unread = Number(thread.unread_count || 0);
    var blocked = !!(thread.blocked_by_me || thread.blocked_me);
    var name = p.display_name || p.handle || t('friends.unknown', 'Member');
    return '<a class="msg-row' + (unread > 0 ? ' has-unread' : '') + '" href="#/messages/' + encodeURIComponent(thread.id) + '" data-msg-row="1" data-thread-id="' + esc(thread.id) + '" data-unread="' + unread + '">' +
      C2.avatarHtml(p, 'avatar-md') +
      '<span class="msg-row-main">' +
        '<span class="msg-row-top"><strong class="msg-row-name">' + esc(name) + '</strong>' + countryOrOfficial(p) +
          '<span class="msg-row-handle">»' + esc(p.handle || '') + '</span>' +
          '<time class="msg-row-time" datetime="' + esc(thread.last_message_at || '') + '">' + esc(C2.fmtDate(thread.last_message_at, false)) + '</time></span>' +
        '<span class="msg-row-sub"><span class="msg-row-preview">' + esc(previewText(thread)) + '</span>' +
          (blocked ? '<span class="msg-chip msg-chip-blocked" data-msg-blocked-chip="1">' + esc(t('dm.blockedChip', 'Blocked')) + '</span>' : '') +
          (unread > 0 ? '<span class="msg-unread-pill" data-msg-unread-pill="1" aria-label="' + esc(t('dm.unreadBadge', '{n} unread', { n: unread })) + '">' + (unread > 99 ? '99+' : unread) + '</span>' : '') +
        '</span>' +
      '</span>' +
    '</a>';
  }

  function listPaneHtml(m, activeId) {
    var body;
    if (!m.listLoaded) {
      body = '<div class="msg-placeholder"><span class="spinner" aria-hidden="true"></span><span>' + esc(t('dm.loading', 'Loading messages…')) + '</span></div>';
    } else if (m.listError) {
      body = '<div class="msg-placeholder" role="alert"><p>' + esc(m.listError) + '</p><button type="button" class="btn small" data-action="dm-retry">' + esc(t('dm.retry', 'Try again')) + '</button></div>';
    } else if (!m.list.length) {
      body = '<div class="msg-empty" data-msg-empty="1"><div class="big-icon" aria-hidden="true">' + ico('message-square', 22) + '</div>' +
        '<p><strong>' + esc(t('dm.empty', 'No conversations yet.')) + '</strong></p>' +
        '<p class="muted small">' + esc(t('dm.emptySub', 'Say hello to someone from their blog — your conversations will appear here.')) + '</p></div>';
    } else {
      body = m.list.map(function (th) {
        var row = listRowHtml(th);
        if (activeId && String(th.id) === String(activeId)) row = row.replace('class="msg-row', 'class="msg-row is-active');
        return row;
      }).join('');
    }
    return '<aside class="card msg-list-pane" aria-label="' + esc(t('dm.listAria', 'Conversation list')) + '" data-msg-list="1">' +
      '<div class="msg-list-head"><h2 class="h4">' + ico('message-square', 18) + '<span>' + esc(t('dm.title', 'Messages')) + '</span>' +
        ((m.unreadTotal || 0) > 0 ? ' <span class="count-pill count-pill-alert" data-msg-unread-total="1">' + m.unreadTotal + '</span>' : '') +
      '</h2><a class="btn small ghost" href="#/settings?panel=blocked">' + esc(t('dm.manageBlocked', 'Manage blocked members')) + '</a></div>' +
      '<div class="msg-list" data-msg-list-rows="1">' + body + '</div>' +
    '</aside>';
  }

  function bubbleHtml(msg) {
    var mine = msg.sender_id === me();
    var read = !!msg.read_at;
    var receipt = '';
    if (mine) {
      receipt = '<span class="msg-receipt' + (read ? ' is-read' : '') + '" data-msg-receipt="1" data-read="' + (read ? 'true' : 'false') + '">' +
        esc(read ? t('dm.read', 'Read') : t('dm.unread', 'Unread')) + '</span>';
    }
    return '<div class="msg-line' + (mine ? ' is-mine' : ' is-theirs') + '" data-msg-bubble="1" data-msg-id="' + esc(msg.id) + '" data-msg-mine="' + (mine ? '1' : '0') + '">' +
      '<div class="msg-bubble">' + esc(msg.body) + '</div>' +
      '<div class="msg-meta">' + receipt + '<time datetime="' + esc(msg.created_at) + '">' + esc(C2.fmtDate(msg.created_at)) + '</time></div>' +
    '</div>';
  }

  function threadHeadHtml(peer, opts) {
    opts = opts || {};
    var name = peer.display_name || peer.handle || t('friends.unknown', 'Member');
    var actions = '';
    if (opts.canBlock) {
      actions = '<button type="button" class="btn small ghost msg-block-btn" data-action="dm-block" data-uid="' + esc(peer.id) + '" data-handle="' + esc(peer.handle || '') + '">' + esc(t('dm.block', 'Block')) + '</button>';
    } else if (opts.canUnblock) {
      actions = '<button type="button" class="btn small msg-unblock-btn" data-action="dm-unblock" data-uid="' + esc(peer.id) + '" data-handle="' + esc(peer.handle || '') + '">' + esc(t('dm.unblock', 'Unblock')) + '</button>';
    }
    return '<header class="msg-thread-head">' +
      '<a class="icon-btn msg-back" href="#/messages" aria-label="' + esc(t('dm.backToList', 'All messages')) + '" title="' + esc(t('dm.backToList', 'All messages')) + '">' + ico('arrow-left', 18) + '</a>' +
      C2.avatarHtml(peer, 'avatar-md') +
      '<div class="msg-peer"><strong class="msg-peer-name">' + esc(name) + '</strong>' + countryOrOfficial(peer) +
        '<span class="msg-peer-handle">»' + esc(peer.handle || '') + '</span></div>' +
      '<div class="msg-thread-actions">' + actions + '</div>' +
    '</header>';
  }

  function composerHtml(peer, blocked, draft) {
    var disabled = blocked ? ' disabled' : '';
    return '<form class="msg-compose" data-form="dm-compose" novalidate>' +
      '<label class="sr-only" for="dm-body">' + esc(t('dm.placeholder', 'Write a message…')) + '</label>' +
      '<textarea class="input msg-input" id="dm-body" name="body" rows="1" maxlength="2000" placeholder="' + esc(t('dm.placeholder', 'Write a message…')) + '" data-input="dm-body" aria-label="' + esc(t('dm.placeholder', 'Write a message…')) + '"' + disabled + '>' + esc(draft || '') + '</textarea>' +
      '<button type="submit" class="btn primary msg-send"' + disabled + '>' + ico('send', 16) + '<span>' + esc(t('dm.send', 'Send')) + '</span></button>' +
    '</form>';
  }

  function threadPaneHtml(m) {
    if (m.threadError) {
      return '<section class="card msg-thread-pane" data-msg-thread="1" data-thread-error="1">' +
        '<div class="msg-placeholder" role="alert"><div class="big-icon" aria-hidden="true">' + ico('message-square', 22) + '</div><p>' + esc(m.threadError) + '</p>' +
        '<a class="btn small primary" href="#/messages">' + esc(t('dm.backToList', 'All messages')) + '</a></div></section>';
    }

    // New conversation started from a blog (#/messages?to=<id>)
    if (!m.thread && m.composeTo) {
      var cp = m.composeTo;
      return '<section class="card msg-thread-pane" data-msg-thread="1" data-msg-compose="1" data-peer-id="' + esc(cp.id) + '" aria-label="' + esc(t('dm.newChatTitle', 'Message to »{handle}', { handle: cp.handle || '' })) + '">' +
        threadHeadHtml(cp, { canBlock: false, canUnblock: false }) +
        '<div class="msg-messages msg-messages-empty" data-msg-messages="1"><p class="msg-start-hint">' + esc(t('dm.startHint', 'Say hello — the conversation starts with your first message.')) + '</p></div>' +
        composerHtml(cp, false, '') +
      '</section>';
    }

    if (!m.thread) {
      return '<section class="card msg-thread-pane msg-thread-blank" data-msg-thread="1">' +
        '<div class="msg-placeholder">' + '<div class="big-icon" aria-hidden="true">' + ico('message-square', 22) + '</div>' +
        '<p><strong>' + esc(t('dm.new', 'New message')) + '</strong></p>' +
        '<p class="muted small">' + esc(t('dm.newSub', 'Open someone’s blog and press “Send message” to start a conversation.')) + '</p>' +
        '<p class="muted small">' + esc(t('dm.sub', 'Private 1:1 conversations between members.')) + '</p></div></section>';
    }

    var th = m.thread;
    var peer = api.peerOf(th);
    var blockedByMe = !!th.blocked_by_me;
    var blockedMe = !!th.blocked_me;
    var blocked = blockedByMe || blockedMe;
    var banner = '';
    if (blockedByMe) {
      banner = '<div class="msg-banner msg-banner-blocked" data-msg-banner="blocked_by_me" role="status">' + ico('ban', 16) + '<span>' + esc(t('dm.blockedByMe', 'You blocked »{handle}. Unblock them to send messages again.', { handle: peer.handle || '' })) + '</span></div>';
    } else if (blockedMe) {
      banner = '<div class="msg-banner msg-banner-blocked" data-msg-banner="blocked_me" role="status">' + ico('ban', 16) + '<span>' + esc(t('dm.blockedMe', 'Messages to »{handle} are unavailable right now.', { handle: peer.handle || '' })) + '</span></div>';
    }
    var bubbles = (m.messages || []).map(bubbleHtml).join('');
    if (!bubbles) bubbles = '<p class="msg-start-hint">' + esc(t('dm.startHint', 'Say hello — the conversation starts with your first message.')) + '</p>';
    return '<section class="card msg-thread-pane" data-msg-thread="1" data-thread-id="' + esc(th.id) + '" data-peer-id="' + esc(peer.id || '') + '" data-blocked-by-me="' + (blockedByMe ? '1' : '0') + '" data-blocked-me="' + (blockedMe ? '1' : '0') + '" aria-label="' + esc(t('dm.threadAria', 'Conversation with »{handle}', { handle: peer.handle || '' })) + '">' +
      threadHeadHtml(peer, { canBlock: !blocked, canUnblock: blockedByMe }) +
      banner +
      '<div class="msg-messages" data-msg-messages="1" aria-live="polite">' + bubbles + '</div>' +
      (blocked ? '' : composerHtml(peer, false, m.draft || '')) +
      (blocked ? '<p class="msg-blocked-note" data-msg-compose-blocked="1">' + esc(t('dm.composeBlocked', 'Messages are unavailable while either side has blocked the other.')) + '</p>' : '') +
    '</section>';
  }

  function scrollMessagesToBottom() {
    var box = document.querySelector('.msg-messages');
    if (box) box.scrollTop = box.scrollHeight;
  }

  /* ------------------------------------------------------------------- view */

  C2.views.messages = async function (threadId) {
    var seq = st.renderSeq;
    var m = api.ensure();
    var route = C2.parseRoute();
    var toId = (route.query && route.query.to) ? String(route.query.to) : '';
    var uid = me();
    if (!uid || !st.sb) { C2.redirectTo('/signin'); return; }

    m.thread = null; m.threadError = null; m.messages = []; m.composeTo = null; m.composeError = null;
    m.threadId = threadId || null;

    if (threadId) {
      var res = await Promise.all([api.loadList(), st.sb.rpc('dm_get_thread', { p_thread_id: threadId })]);
      if (seq !== st.renderSeq) return;
      var tr = res[1];
      if (tr.error || !tr.data || !tr.data.ok) {
        m.threadError = t('dm.threadLoadError', 'Could not open this conversation. It may have been removed.');
      } else {
        m.thread = tr.data.thread || null;
        m.messages = Array.isArray(tr.data.messages) ? tr.data.messages : [];
        // Read receipt — opening the conversation marks the other side's messages read.
        if (m.thread && m.thread.id) {
          try {
            var mk = await st.sb.rpc('dm_mark_read', { p_thread_id: m.thread.id });
            if (!mk.error && mk.data && mk.data.ok) {
              if (mk.data.marked > 0) {
                for (var i = 0; i < m.list.length; i++) {
                  if (String(m.list[i].id) === String(m.thread.id)) m.list[i].unread_count = 0;
                }
                await api.refreshUnread();
              }
            }
          } catch (e) { /* read receipt is best-effort */ }
        }
      }
    } else if (toId && toId !== uid) {
      await api.loadList();
      if (seq !== st.renderSeq) return;
      var existing = api.threadExistsWith(toId);
      if (existing) { C2.redirectTo('/messages/' + encodeURIComponent(existing.id)); return; }
      try {
        var pq = await st.sb.from('public_profiles').select('id,handle,display_name,avatar_url,bio,country_code,country_status,default_avatar_key,official_role,is_verified,verified_kind').eq('id', toId).maybeSingle();
        if (pq.error && /default_avatar_key|official_role|is_verified|verified_kind/.test(String(pq.error.message || ''))) {
          pq = await st.sb.from('public_profiles').select('id,handle,display_name,avatar_url,bio,country_code,country_status').eq('id', toId).maybeSingle();
        }
        if (seq !== st.renderSeq) return;
        if (!pq.error && pq.data) m.composeTo = pq.data;
        else m.composeError = t('dm.error.recipient_unavailable', 'This member can’t receive messages right now.');
      } catch (e) { m.composeError = t('dm.error.recipient_unavailable', 'This member can’t receive messages right now.'); }
    } else {
      await api.loadList();
      if (seq !== st.renderSeq) return;
    }

    if (m.composeError) m.threadError = m.composeError;

    var view = m.thread ? 'thread' : (m.composeTo ? 'compose' : (m.threadError ? 'thread' : 'list'));
    var html = '<section class="messages-page stack" data-messages-page="1" data-msg-view="' + esc(view) + '"' + (m.thread ? ' data-thread-id="' + esc(m.thread.id) + '"' : '') + '>' +
      '<header class="page-head msg-page-head">' +
        '<a class="icon-btn back-btn" href="#/home" aria-label="' + esc(t('common.back', 'Back')) + '">' + ico('arrow-left', 18) + '</a>' +
        '<div><p class="eyebrow">' + esc(t('dm.eyebrow', 'Private messages')) + '</p><h1>' + esc(t('dm.title', 'Messages')) + '</h1>' +
        '<p class="muted msg-page-sub">' + esc(t('dm.sub', 'Private 1:1 conversations between members. Only you and the other person can read them, and this screen never shows ads.')) + '</p></div>' +
      '</header>' +
      '<div class="msg-layout' + ((m.thread || m.composeTo || m.threadError) ? ' has-thread' : '') + '">' +
        listPaneHtml(m, m.thread ? m.thread.id : '') +
        threadPaneHtml(m) +
      '</div>' +
    '</section>';
    C2.setMain(html);
    C2.actions['dm-focus'] && C2.actions['dm-focus']();
    scrollMessagesToBottom();
    // Put the caret in the composer when a conversation is open (desktop only — avoids mobile keyboard jump).
    try {
      if ((m.thread || m.composeTo) && window.innerWidth >= 900) {
        var ta = document.getElementById('dm-body');
        if (ta && !ta.disabled) ta.focus({ preventScroll: true });
      }
    } catch (e) { /* ignore */ }
    C2.renderTopbar();
  };

  C2.actions['dm-focus'] = function () { scrollMessagesToBottom(); };

  C2.actions['dm-retry'] = async function () {
    await C2.rerenderKeepScroll();
  };

  /* ----------------------------------------------------------- send a message */

  C2.forms['dm-compose'] = async function (form) {
    var m = api.ensure();
    var ta = form.querySelector('textarea[name="body"]');
    var btn = form.querySelector('button[type="submit"]');
    var body = String((ta && ta.value) || '').replace(/\r/g, '').trim();
    m.draft = String((ta && ta.value) || '');
    if (!body) { C2.toast(t('dm.error.empty_message', 'Please write a message.'), 'danger'); if (ta) try { ta.focus(); } catch (e) {} return; }
    if (body.length > 2000) { C2.toast(t('dm.error.message_too_long', 'Messages can be up to 2,000 characters.'), 'danger'); return; }
    var peer = m.thread ? api.peerOf(m.thread) : (m.composeTo || null);
    if (!peer || !peer.id) { C2.toast(t('dm.error.recipient_unavailable', 'This member can’t receive messages right now.'), 'danger'); return; }
    if (m.sending) return;
    m.sending = true;
    if (btn) { btn.disabled = true; }
    if (ta) { ta.disabled = true; }
    var res;
    try {
      res = await st.sb.rpc('dm_send_message', { p_recipient_id: peer.id, p_body: body });
    } catch (e) {
      res = { error: { message: (e && e.message) || 'error' } };
    }
    m.sending = false;
    if (btn) { btn.disabled = false; }
    if (ta) { ta.disabled = false; }
    if (res && res.error) {
      C2.toast(C2.rpcErrMsg(res.error.message || ''), 'danger');
      return;
    }
    m.draft = '';
    var sent = res && res.data ? res.data : null;
    if (!m.thread && sent && sent.thread_id) {
      // First message ever with this member → open the new conversation.
      C2.toast(t('dm.sentToast', 'Message sent.'), 'ok');
      await api.refreshUnread();
      C2.go('/messages/' + encodeURIComponent(sent.thread_id));
      return;
    }
    await C2.render();
    await api.refreshUnread();
    C2.renderTopbar();
  };

  /* ------------------------------------------------------------ block / unblock */

  C2.actions['dm-block'] = async function (el) {
    var uid = el.dataset.uid || '';
    var handle = el.dataset.handle || '';
    if (!uid || el.disabled) return;
    var msg = t('dm.confirmBlock', 'Block »{handle}? They won’t be able to send you messages, and existing messages stay visible here.', { handle: handle || t('friends.someone', 'this member') });
    var ok = false;
    try { ok = window.confirm(msg); } catch (e) { ok = false; }
    if (!ok) return;
    el.disabled = true;
    var res;
    try { res = await st.sb.rpc('block_user', { p_target_id: uid }); }
    catch (e) { res = { error: { message: (e && e.message) || 'error' } }; }
    if (res && res.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(res.error.message || ''), 'danger'); return; }
    if (C2.friends && C2.friends.load) { try { await C2.friends.load(); } catch (e) { /* ignore */ } }
    C2.toast(t('dm.blockDone', 'Blocked »{handle}.', { handle: handle || t('friends.someone', 'this member') }));
    await C2.render();
  };

  C2.actions['dm-unblock'] = async function (el) {
    var uid = el.dataset.uid || '';
    var handle = el.dataset.handle || '';
    if (!uid || el.disabled) return;
    el.disabled = true;
    var res;
    try { res = await st.sb.rpc('unblock_user', { p_target_id: uid }); }
    catch (e) { res = { error: { message: (e && e.message) || 'error' } }; }
    if (res && res.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(res.error.message || ''), 'danger'); return; }
    if (C2.friends && C2.friends.load) { try { await C2.friends.load(); } catch (e) { /* ignore */ } }
    C2.toast(t('dm.unblockDone', 'Unblocked »{handle}. You can message again.', { handle: handle || t('friends.someone', 'this member') }));
    await C2.render();
  };

  C2.messages = api;
  window.C2_MESSAGES = api;
})();
