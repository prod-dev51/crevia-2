/* =============================================================================
 * Crevia 2.0 — Phase C: CreviBot AI (official account + chat + usage gauge +
 *   official blog "CreviBot's Honeycomb" + admin CreviBot console)
 * -----------------------------------------------------------------------------
 * · CreviBot sheet (header robot button): Ask CreviBot chat (test mode), mint
 *   usage gauge 0-100%, FAQ & Quick Guide, Contact Support / Bug / Feature.
 * · Server-authoritative: every chat call goes through the SECURITY DEFINER
 *   RPC crevibot_chat (usage limits, cost caps, KB grounding, refusals).
 * · Official blog #/c/crevibot — verified mint badge, Official AI-operated
 *   chip, 5 categories, pinned / scheduled posts, AI comment-reply drafts that
 *   go to the admin approval queue (never auto-posted).
 * · Admin console #/admin/crevibot — Overview + Kill Switch, AI Settings,
 *   Persona, Knowledge Base (CRUD + revisions), Answer Feedback, Content Queue
 *   (approve / edit / reject / schedule / publish in test mode), Official X
 *   Settings, QA Report.
 * Zero color emoji, Lucide line icons only, EN/KO, light/dark.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  if (!C2) return;
  var esc = C2.esc;
  var st = C2.state;

  function isKo() { return !!(window.C2_I18N && window.C2_I18N.current === 'ko'); }
  function L(en, ko) { return isKo() ? ko : en; }
  function ico(name, size) { return C2.icon(name, size || 18); }
  function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }

  function localReset(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat(isKo() ? 'ko-KR' : 'en-US', {
        month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
      }).format(d);
    } catch (e) { return d.toISOString(); }
  }

  function verifiedBadge(size) {
    var s = size || 18;
    return '<span class="cv-verified-badge" data-verified-badge="1" title="' + esc(L('Verified official account', '공식 인증 계정')) + '" aria-label="' + esc(L('Verified official account', '공식 인증 계정')) + '">' +
      '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/>' +
      '<path d="m9 12 2 2 4-4"/></svg></span>';
  }
  C2.crevibotVerifiedBadge = verifiedBadge;

  /* ===========================================================================
   * 1. CreviBot SHEET (chat + usage gauge + FAQ & guide + contact)
   * ========================================================================= */

  var cv = C2.crevibot = {
    tab: 'chat',
    messages: [],        // {role:'user'|'bot', text, status, kb_titles, kb_ids, idx, feedback:{rating,reason,saved}}
    usage: null,
    usageLoading: false,
    sending: false,
    error: null,
    loadedFor: null
  };

  function resetCv() {
    cv.tab = 'chat'; cv.messages = []; cv.usage = null; cv.usageLoading = false;
    cv.sending = false; cv.error = null; cv.loadedFor = null;
  }
  C2.crevibotReset = resetCv;

  async function refreshUsage(force) {
    if (!st.sb || !st.session || !st.user) { cv.usage = null; return null; }
    if (cv.usageLoading) return cv.usage;
    cv.usageLoading = true;
    try {
      var r = await st.sb.rpc('get_my_ai_usage');
      if (!r.error && r.data) cv.usage = r.data;
      cv.loadedFor = st.user.id;
    } catch (e) { /* keep previous usage */ }
    cv.usageLoading = false;
    return cv.usage;
  }

  function warningText(level) {
    if (level === '80') return L('You have used 80% of today’s CreviBot tokens.', '오늘의 CreviBot 토큰을 80% 사용했어요.');
    if (level === '90') return L('You have used 90% of today’s CreviBot tokens — almost at the daily limit.', '오늘의 CreviBot 토큰을 90% 사용했어요 — 일일 한도에 거의 도달했어요.');
    if (level === '100') return L('Daily limit reached. CreviBot chat is paused until midnight UTC — FAQ and Contact Support still work.', '일일 한도에 도달했어요. UTC 자정까지 CreviBot 채팅이 잠시 멈춰요 — 자주 묻는 질문과 고객센터는 계속 이용할 수 있어요.');
    return '';
  }

  function warningBanner(level, big) {
    if (!level) return '';
    return '<div class="cv-warning cv-warning-' + esc(level) + (big ? ' cv-warning-big' : '') + '" id="' + (big ? 'cv-warning-big' : 'cv-warning') + '" data-cv-warning="' + esc(level) + '" role="status">' +
      ico(level === '100' ? 'octagon-alert' : 'triangle-alert', 16) + '<span>' + esc(warningText(level)) + '</span></div>';
  }

  function gaugeHtml(usage) {
    var u = usage || {};
    var pct = Math.max(0, Math.min(100, Number(u.percent || 0)));
    var used = Number(u.used_tokens || 0), limit = Number(u.limit_tokens || 20000), remain = Number(u.remaining || 0);
    return '<div class="cv-gauge" data-cv-gauge="1">' +
      '<div class="cv-gauge-head"><span class="cv-gauge-label">' + esc(L('Mint usage gauge', '민트 사용량 게이지')) + '</span>' +
        '<strong class="cv-gauge-pct" id="cv-gauge-pct">' + esc(pct.toFixed(1)) + '%</strong></div>' +
      '<div class="cv-gauge-track" role="img" aria-label="' + esc(L('CreviBot daily token usage', 'CreviBot 일일 토큰 사용량')) + ' ' + esc(pct.toFixed(1)) + '%">' +
        '<span class="cv-gauge-fill" id="cv-gauge-fill" style="width:' + pct.toFixed(1) + '%"></span>' +
        '<span class="cv-gauge-mark" style="left:80%"></span><span class="cv-gauge-mark" style="left:90%"></span>' +
      '</div>' +
      '<div class="cv-gauge-meta">' +
        '<span id="cv-usage-used" data-cv-used="' + used + '">' + esc(fmtNum(used)) + '</span> / <span id="cv-usage-limit" data-cv-limit="' + limit + '">' + esc(fmtNum(limit)) + '</span> ' + esc(L('tokens used today', '오늘 사용한 토큰')) +
        ' · <span id="cv-usage-remain" data-cv-remain="' + remain + '">' + esc(fmtNum(remain)) + '</span> ' + esc(L('remaining', '남음')) +
      '</div>' +
      '<p class="cv-gauge-reset">' + ico('clock', 14) + '<span id="cv-reset" data-reset-utc="' + esc(u.resets_at_utc || '') + '">' +
        esc(L('Resets at ', '초기화: ')) + esc(localReset(u.resets_at_utc)) + ' (' + esc(L('your local time', '내 기기 시간')) + ')</span></p>' +
    '</div>';
  }

  function faqPanelHtml() {
    var faq = [1, 2, 3, 4].map(function (i) {
      return '<details class="faq-item"><summary class="faq-q"><span>' + esc(C2.t('crevibot.q' + i)) + '</span>' +
        '<span class="faq-chev" aria-hidden="true">' + ico('chevron-down', 16) + '</span></summary>' +
        '<p class="faq-a">' + esc(C2.t('crevibot.a' + i)) + '</p></details>';
    }).join('');
    var guide = [
      ['bee-home', C2.t('crevibot.g1')], ['compass', C2.t('crevibot.g2')], ['notebook-pen', C2.t('crevibot.g3')],
      ['menu', C2.t('crevibot.g4')], ['settings', C2.t('crevibot.g5')]
    ].map(function (g) {
      return '<li class="guide-row"><span class="guide-ico" aria-hidden="true">' + ico(g[0], 18) + '</span><span>' + esc(g[1]) + '</span></li>';
    }).join('');
    return '<div class="cv-panel cv-panel-faq" data-cv-panel="faq">' +
      '<h3 class="crevi-h">' + ico('help-circle', 18) + '<span>' + esc(C2.t('crevibot.faqTitle')) + '</span></h3>' +
      '<div class="faq-list">' + faq + '</div>' +
      '<h3 class="crevi-h">' + ico('compass', 18) + '<span>' + esc(C2.t('crevibot.guideTitle')) + '</span></h3>' +
      '<ul class="guide-list">' + guide + '</ul>' +
      contactRowHtml() +
      '<p class="crevi-note">' + ico('info', 16) + '<span>' + esc(L('CreviBot answers only from Crevia’s public Knowledge Base in test mode. It never changes account settings or other members’ data.', 'CreviBot은 테스트 모드에서 Crevia 공개 지식베이스 내용만으로 답해요. 계정 설정이나 다른 회원의 데이터를 바꾸지 않아요.')) + '</span></p>' +
    '</div>';
  }

  function contactRowHtml() {
    return '<div class="crevi-actions">' +
      '<button type="button" class="btn primary" data-action="crevibot-contact" data-cat="general" data-prefix="">' + ico('message-circle', 18) + '<span>' + esc(C2.t('crevibot.contact')) + '</span></button>' +
      '<button type="button" class="btn" data-action="crevibot-contact" data-cat="bug" data-prefix="Bug: ">' + ico('bug', 18) + '<span>' + esc(C2.t('crevibot.bug')) + '</span></button>' +
      '<button type="button" class="btn" data-action="crevibot-contact" data-cat="feature" data-prefix="Feature request: ">' + ico('lightbulb', 18) + '<span>' + esc(C2.t('crevibot.feature')) + '</span></button>' +
    '</div>';
  }

  function chatPanelHtml() {
    var u = cv.usage || {};
    var signedIn = !!st.session;
    var enabled = !!(u.ai_chat_enabled);
    var exhausted = enabled && (Number(u.percent || 0) >= 100 || Number(u.used_tokens || 0) >= Number(u.limit_tokens || 1));
    var testMode = u.is_test_mode !== false;
    var html = '<div class="cv-panel cv-panel-chat" data-cv-panel="chat">';
    if (testMode) {
      html += '<div class="cv-test-banner" id="cv-test-banner" role="note">' + ico('info', 16) + '<span>' +
        esc(L('Test mode — AI model not connected yet. Answers are grounded on Crevia’s Knowledge Base only.', '테스트 모드 — AI 모델은 아직 연결되지 않았어요. 답변은 Crevia 지식베이스 내용만으로 만들어져요.')) + '</span></div>';
    }
    if (!signedIn) {
      html += '<div class="info-box soft cv-signin-box">' + ico('lock', 16) + '<span>' + esc(L('Sign in to ask CreviBot and see your daily usage gauge.', 'CreviBot에게 질문하고 일일 사용량 게이지를 보려면 로그인하세요.')) + '</span>' +
        '<div class="btn-row"><a class="btn primary small" href="#/signin" data-action="crevibot-close">' + esc(L('Sign in', '로그인')) + '</a></div></div>';
      html += faqPanelHtml() + '</div>';
      return html;
    }
    if (!u || typeof u.ai_chat_enabled === 'undefined') {
      html += '<div class="info-box soft cv-loading-box" id="cv-loading" role="status">' + ico('hourglass', 16) + ' <span>' + esc(L('Checking CreviBot status…', 'CreviBot 상태를 확인하는 중…')) + '</span></div>';
      html += faqPanelHtml() + '</div>';
      return html;
    }
    if (u.ai_chat_enabled === false) {
      html += '<div class="cv-notlaunched" id="cv-notlaunched" role="status">' + ico('hourglass', 18) + '<div><strong>' +
        esc(L('Coming soon — AI chat is not launched yet', '출시 예정 — AI 채팅은 아직 출시되지 않았어요')) + '</strong><p class="muted small">' +
        esc(L('CreviBot is not publicly switched on. The FAQ, Quick Guide and Contact Support below stay available.', 'CreviBot AI 채팅은 아직 공개되지 않았어요. 아래 자주 묻는 질문과 빠른 안내, 고객센터는 계속 이용할 수 있어요.')) + '</p></div></div>';
      html += warningBanner(u.warning || null, false);
      html += usageMiniHtml(u);
      html += faqPanelHtml() + '</div>';
      return html;
    }
    html += warningBanner(u.warning || null, true);
    html += usageMiniHtml(u);
    html += '<div class="cv-messages" id="cv-messages" aria-live="polite">';
    if (!cv.messages.length) {
      html += '<div class="cv-empty">' + ico('bot', 22) + '<p>' + esc(L('Ask about approved features, posts, friends, bookmarks, export, flags and more. CreviBot will say “Coming soon — not yet available” for features that are not live.', '승인된 기능, 글쓰기, 친구, 북마크, 내보내기, 국가 국기 등에 대해 물어보세요. 아직 없는 기능은 “출시 예정 — 아직 사용할 수 없어요”라고 솔직하게 답해요.')) + '</p></div>';
    }
    cv.messages.forEach(function (m, idx) {
      if (m.role === 'user') {
        html += '<div class="cv-msg cv-msg-user" data-cv-msg="' + idx + '"><div class="cv-bubble user">' + esc(m.text) + '</div></div>';
      } else {
        html += '<div class="cv-msg cv-msg-bot cv-status-' + esc(m.status || 'answered') + '" data-cv-msg="' + idx + '" data-cv-status="' + esc(m.status || '') + '">' +
          '<div class="cv-bubble bot"><div class="cv-bot-text pre-wrap">' + esc(m.text || '') + '</div>';
        if (m.kb_titles && m.kb_titles.length) {
          html += '<div class="cv-sources">' + ico('bookmark', 13) + m.kb_titles.map(function (t) { return '<span class="cv-source-chip">' + esc(t) + '</span>'; }).join('') + '</div>';
        }
        html += '</div>';
        if (m.status !== 'duplicate_throttled' && m.status !== 'rate_limited' && m.status !== 'invalid_message') {
          html += '<div class="cv-feedback" data-cv-feedback="' + idx + '">';
          if (m.feedback && m.feedback.saved) {
            html += '<span class="cv-feedback-saved">' + ico('check', 14) + esc(m.feedback.rating === 'helpful'
              ? L('Thanks — marked helpful', '감사해요 — 도움이 됐다고 표시했어요')
              : L('Thanks — feedback saved for the admin', '감사해요 — 관리자에게 피드백이 저장됐어요')) + '</span>';
          } else {
            html += '<span class="cv-feedback-q">' + esc(L('Was this helpful?', '도움이 됐나요?')) + '</span>' +
              '<button type="button" class="btn small cv-fb-btn" data-action="cv-feedback" data-rating="helpful" data-idx="' + idx + '">' + ico('check', 14) + '<span>' + esc(L('Helpful', '도움됨')) + '</span></button>' +
              '<button type="button" class="btn small cv-fb-btn" data-action="cv-feedback" data-rating="not_helpful" data-idx="' + idx + '">' + ico('x', 14) + '<span>' + esc(L('Not helpful', '도움 안 됨')) + '</span></button>';
            if (m.feedback && m.feedback.rating === 'not_helpful' && !m.feedback.saved) {
              html += '<span class="cv-reason-row"><select class="input cv-reason-select" id="cv-reason-' + idx + '" aria-label="' + esc(L('Why was it not helpful?', '어떤 점이 아쉬웠나요?')) + '">' +
                '<option value="wrong_info">' + esc(L('Wrong info', '잘못된 정보')) + '</option>' +
                '<option value="unclear">' + esc(L('Unclear', '이해가 안 됨')) + '</option>' +
                '<option value="off_topic">' + esc(L('Off-topic', '질문과 무관')) + '</option>' +
                '<option value="other">' + esc(L('Other', '기타')) + '</option></select>' +
                '<button type="button" class="btn small primary" data-action="cv-feedback-save" data-idx="' + idx + '">' + esc(L('Send feedback', '피드백 보내기')) + '</button></span>';
            }
          }
          html += '</div>';
        }
        html += '</div>';
      }
    });
    html += '</div>';
    if (exhausted) {
      html += '<div class="cv-exhausted" id="cv-exhausted" role="status">' + ico('octagon-alert', 16) + '<span>' +
        esc(L('Daily limit reached — chat is paused until midnight UTC. FAQ and Contact Support still work below.', '일일 한도에 도달했어요 — UTC 자정까지 채팅이 멈춰요. 아래 자주 묻는 질문과 고객센터는 계속 이용할 수 있어요.')) + '</span></div>';
    } else {
      html += '<form class="cv-chat-form" data-form="cv-chat" novalidate>' +
        '<label class="sr-only" for="cv-input">' + esc(L('Ask CreviBot', 'CreviBot에게 질문')) + '</label>' +
        '<input class="input" id="cv-input" name="message" type="text" maxlength="1000" autocomplete="off" placeholder="' + esc(L('Ask about Crevia (e.g. How do I schedule a post?)', 'Crevia에 대해 물어보세요 (예: 예약 발행은 어떻게 하나요?)')) + '"' + (cv.sending ? ' disabled' : '') + '>' +
        '<button type="submit" class="btn primary cv-send-btn" id="cv-send"' + (cv.sending ? ' disabled' : '') + ' aria-label="' + esc(L('Send', '보내기')) + '">' + ico('send', 18) + '</button>' +
      '</form>';
    }
    if (cv.error) html += C2.alertHtml('danger', cv.error);
    html += '<p class="cv-chat-note muted small">' + esc(L('Server-side daily limit · resets at midnight UTC · no personal data is sent to any AI.', '서버 기준 일일 한도 · UTC 자정 초기화 · 어떤 AI에도 개인정보를 보내지 않아요.')) + '</p>';
    html += '</div>';
    return html;
  }

  function usageMiniHtml(u) {
    var pct = Math.max(0, Math.min(100, Number(u.percent || 0)));
    return '<button type="button" class="cv-usage-mini" data-action="cv-tab" data-cv-tab="usage" aria-label="' + esc(L('Open usage gauge', '사용량 게이지 열기')) + '">' +
      '<span class="cv-usage-mini-track"><span class="cv-usage-mini-fill" id="cv-mini-fill" style="width:' + pct.toFixed(1) + '%"></span></span>' +
      '<span class="cv-usage-mini-text"><strong id="cv-mini-percent">' + esc(pct.toFixed(1)) + '%</strong> · ' + esc(fmtNum(u.used_tokens || 0)) + ' / ' + esc(fmtNum(u.limit_tokens || 20000)) + ' ' + esc(L('tokens', '토큰')) + '</span>' +
      ico('chevron-right', 16) + '</button>';
  }

  function usagePanelHtml() {
    var u = cv.usage;
    if (!st.session) {
      return '<div class="cv-panel cv-panel-usage" data-cv-panel="usage"><div class="info-box soft">' + esc(L('Sign in to see your daily CreviBot usage.', '로그인하면 오늘의 CreviBot 사용량을 볼 수 있어요.')) + '</div></div>';
    }
    if (!u) {
      return '<div class="cv-panel cv-panel-usage" data-cv-panel="usage"><p class="muted">' + esc(L('Loading usage…', '사용량을 불러오는 중…')) + '</p></div>';
    }
    return '<div class="cv-panel cv-panel-usage" data-cv-panel="usage">' +
      gaugeHtml(u) +
      warningBanner(u.warning || null, true) +
      '<ul class="cv-usage-list">' +
        '<li><span>' + esc(L('Mode', '모드')) + '</span><strong>' + (u.is_test_mode !== false ? esc(L('Test mode (no AI model connected)', '테스트 모드 (AI 모델 미연결)')) : esc(L('Live', '실서비스'))) + '</strong></li>' +
        '<li><span>' + esc(L('API connected', 'API 연결')) + '</span><strong>' + (u.api_connected ? esc(L('Yes', '예')) : esc(L('No — $0, mock only', '아니요 — $0, 모의 응답만'))) + '</strong></li>' +
        '<li><span>' + esc(L('Model label', '모델 표시')) + '</span><strong>' + esc(u.model || 'test-model') + '</strong></li>' +
        '<li><span>' + esc(L('Requests today', '오늘 요청 수')) + '</span><strong>' + esc(fmtNum(u.requests || 0)) + '</strong></li>' +
        '<li><span>' + esc(L('Daily limit per member', '회원 1인 일일 한도')) + '</span><strong>' + esc(fmtNum(u.limit_tokens || 0)) + ' ' + esc(L('tokens', '토큰')) + '</strong></li>' +
      '</ul>' +
      '<div class="cv-usage-actions"><button type="button" class="btn small" data-action="cv-usage-refresh">' + ico('refresh-cw', 14) + '<span>' + esc(L('Refresh', '새로고침')) + '</span></button></div>' +
      '<p class="cv-gauge-reset">' + ico('info', 14) + '<span>' + esc(L('Usage is stored on the server per UTC day — signing out, reinstalling, or switching devices does not reset it.', '사용량은 UTC 날짜 기준으로 서버에 저장돼요 — 로그아웃·재설치·기기 변경으로 초기화되지 않아요.')) + '</span></p>' +
      contactRowHtml() +
    '</div>';
  }

  function sheetHtml() {
    var u = cv.usage || {};
    var badge = (u.is_test_mode === false)
      ? C2.badge(L('Live', '실서비스'), 'ok')
      : C2.badge(L('Test mode', '테스트 모드'), 'info');
    var tabs = [
      ['chat', 'message-circle', L('Ask CreviBot', 'CreviBot에게 묻기')],
      ['usage', 'activity', L('Usage', '사용량')],
      ['faq', 'help-circle', L('FAQ & Guide', 'FAQ · 안내')]
    ].map(function (x) {
      return '<button type="button" role="tab" class="cv-tab' + (cv.tab === x[0] ? ' active' : '') + '" id="cv-tab-' + x[0] + '" aria-selected="' + (cv.tab === x[0] ? 'true' : 'false') + '" data-action="cv-tab" data-cv-tab="' + x[0] + '">' +
        ico(x[1], 16) + '<span>' + esc(x[2]) + '</span></button>';
    }).join('');
    var body = cv.tab === 'usage' ? usagePanelHtml() : (cv.tab === 'faq' ? '<div class="cv-panel" data-cv-panel="faq">' + faqPanelHtml() + '</div>' : chatPanelHtml());
    return '<div class="sheet-backdrop crevi-backdrop" data-action="crevibot-close" aria-hidden="true"></div>' +
      '<section class="sheet crevi-sheet cv-sheet" id="crevibot-modal" role="dialog" aria-modal="true" aria-labelledby="crevibot-title" data-crevibot="1">' +
        '<header class="sheet-head crevi-head">' +
          '<span class="crevi-mark" aria-hidden="true"><img class="crevi-hero" src="assets/mascots/crevibot.svg" width="42" height="42" alt="" draggable="false"></span>' +
          '<div class="crevi-head-text"><h2 id="crevibot-title">' + esc(L('CreviBot', 'CreviBot')) + ' ' + verifiedBadge(16) + '</h2>' +
            '<div class="cv-head-badges">' + badge + ' <span class="cv-official-chip sm">' + esc(L('Official AI-operated', '공식 AI 운영')) + '</span></div></div>' +
          '<button type="button" class="icon-btn sheet-x crevi-x" data-action="crevibot-close" aria-label="' + esc(C2.t('common.close')) + '">' + ico('x', 18) + '</button>' +
        '</header>' +
        '<div class="cv-tabs" role="tablist" aria-label="CreviBot sections">' + tabs + '</div>' +
        '<div class="sheet-body crevi-body cv-body" id="cv-body">' + body + '</div>' +
      '</section>';
  }

  cv.render = function () {
    var root = document.getElementById('crevibot-root');
    if (!root) return;
    var botBtn = document.getElementById('crevibot-btn');
    if (botBtn) botBtn.setAttribute('aria-expanded', st.creviBotOpen ? 'true' : 'false');
    if (!st.creviBotOpen) {
      if (root.innerHTML) root.innerHTML = '';
      document.documentElement.classList.remove('crevibot-open');
      return;
    }
    root.innerHTML = sheetHtml();
    document.documentElement.classList.add('crevibot-open');
    if (st.session && (!cv.usage || cv.loadedFor !== st.user.id) && !cv.usageLoading) {
      refreshUsage().then(function () { if (st.creviBotOpen) repaint(); });
    }
  };

  function repaint() {
    if (!st.creviBotOpen) return;
    cv.render();
    var input = document.getElementById('cv-input');
    if (input && cv.tab === 'chat' && !cv.sending) { try { input.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  C2.renderCreviBot = function () { cv.render(); };

  C2.openCreviBot = function () {
    if (C2.closeDrawer) C2.closeDrawer(true);
    st.creviBotOpen = true;
    cv.error = null;
    cv.render();
    if (st.session) refreshUsage().then(function () { if (st.creviBotOpen) cv.render(); });
    setTimeout(function () {
      var modal = document.getElementById('crevibot-modal');
      if (!modal) return;
      var x = modal.querySelector('.crevi-x');
      if (x) { try { x.focus({ preventScroll: true }); } catch (e) { x.focus(); } }
    }, 60);
  };

  C2.closeCreviBot = function (restoreFocus) {
    if (!st.creviBotOpen) return;
    st.creviBotOpen = false;
    cv.render();
    if (restoreFocus !== false) {
      var b = document.getElementById('crevibot-btn');
      if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }
  };

  C2.actions['cv-tab'] = function (el) {
    var tab = el.dataset.cvTab || 'chat';
    if (['chat', 'usage', 'faq'].indexOf(tab) < 0) tab = 'chat';
    cv.tab = tab;
    cv.render();
    if (tab === 'usage' && st.session) refreshUsage().then(function () { if (st.creviBotOpen) cv.render(); });
  };

  C2.actions['cv-usage-refresh'] = async function () {
    await refreshUsage(true);
    if (st.creviBotOpen) cv.render();
    C2.toast(L('Usage refreshed', '사용량을 새로고침했어요'));
  };

  C2.forms['cv-chat'] = async function (form) {
    var input = form.elements.message;
    var q = String(input && input.value || '').trim();
    if (q.length < 2) { C2.toast(L('Please type a question (at least 2 characters).', '질문을 두 글자 이상 입력해 주세요.'), 'danger'); if (input) input.focus(); return; }
    if (cv.sending) return;
    if (!st.session || !st.sb) { C2.toast(C2.t('crevibot.signinToContact'), 'danger'); return; }
    cv.error = null;
    cv.messages.push({ role: 'user', text: q });
    cv.sending = true;
    cv.render();
    var res = await st.sb.rpc('crevibot_chat', { p_message: q });
    cv.sending = false;
    if (res.error) {
      cv.error = C2.rpcErrMsg(res.error.message || '') || L('CreviBot could not answer right now.', 'CreviBot이 지금 답할 수 없어요.');
      repaint();
      return;
    }
    var d = res.data || {};
    if (d.usage) cv.usage = d.usage;
    var idx = cv.messages.length;
    cv.messages.push({
      role: 'bot', text: d.answer || '', status: d.status || 'answered',
      kb_titles: d.kb_titles || [], kb_ids: d.kb_ids || [],
      question: q, idx: idx, feedback: null
    });
    if (d.status === 'ai_not_launched' && cv.usage) cv.usage.ai_chat_enabled = false;
    repaint();
    scrollMsgs();
  };

  function scrollMsgs() {
    var box = document.getElementById('cv-messages');
    if (box) box.scrollTop = box.scrollHeight;
  }

  C2.actions['cv-feedback'] = function (el) {
    var idx = Number(el.dataset.idx);
    var rating = el.dataset.rating;
    var m = cv.messages[idx];
    if (!m || m.role !== 'bot') return;
    m.feedback = { rating: rating, reason: null, saved: false };
    if (rating === 'helpful') {
      saveFeedback(idx, 'helpful', null);
    } else {
      cv.render();
    }
  };

  C2.actions['cv-feedback-save'] = function (el) {
    var idx = Number(el.dataset.idx);
    var sel = document.getElementById('cv-reason-' + idx);
    var reason = sel ? sel.value : 'other';
    saveFeedback(idx, 'not_helpful', reason);
  };

  async function saveFeedback(idx, rating, reason) {
    var m = cv.messages[idx];
    if (!m || !st.sb || !st.session) return;
    var res = await st.sb.rpc('submit_ai_feedback', {
      p_question: String(m.question || '').slice(0, 1000),
      p_answer: String(m.text || '').slice(0, 4000),
      p_rating: rating, p_reason: reason, p_kb_ids: m.kb_ids || []
    });
    if (res.error) { C2.toast(C2.rpcErrMsg(res.error.message || ''), 'danger'); return; }
    m.feedback = { rating: rating, reason: reason, saved: true };
    if (st.creviBotOpen) cv.render();
    C2.toast(L('Feedback saved — the admin reviews it (it is never added to the Knowledge Base automatically).', '피드백이 저장됐어요 — 관리자가 검토해요 (지식베이스에 자동으로 추가되지 않아요).'));
  }

  /* ===========================================================================
   * 2. Official blog — #/c/crevibot — "CreviBot's Honeycomb"
   * ========================================================================= */

  C2.views.officialBlog = async function (slugArg, seq) {
    var slug = String(slugArg || 'crevibot').trim().toLowerCase();
    function notFound(msg) {
      C2.setMain('<section class="center-card card"><div class="big-icon" aria-hidden="true">' + ico('search', 22) + '</div><h1>' + esc(L('Official blog not found', '공식 블로그를 찾을 수 없어요')) + '</h1><p class="muted">' + esc(msg) + '</p>' +
        '<div class="btn-row center"><a class="btn primary" href="#/">' + esc(L('Go to Crevia 2.0', 'Crevia 2.0으로 가기')) + '</a></div></section>');
    }
    try {
      // Official profile = the seeded @crevibot account (handle is fixed).
      var prof = null;
      var pRes = await st.sb.from('public_profiles').select('id,handle,display_name,avatar_url,bio,created_at,blog_slug,has_public_blog,country_code,country_status,default_avatar_key,is_verified,verified_kind,official_role,account_type')
        .eq('handle', slug).maybeSingle();
      if (pRes.error && (pRes.error.code === '42703' || /is_verified|official_role|account_type/.test(String(pRes.error.message || '')))) {
        pRes = await st.sb.from('public_profiles').select('id,handle,display_name,avatar_url,bio,created_at,blog_slug,has_public_blog,country_code,country_status,default_avatar_key').eq('handle', slug).maybeSingle();
      }
      if (seq !== st.renderSeq) return;
      if (pRes.error) throw pRes.error;
      prof = pRes.data;
      if (!prof) return notFound(L('No official account exists for @' + slug + ' yet.', '@' + slug + ' 공식 계정이 아직 없어요.'));
      var isOfficial = prof.official_role === 'crevibot';

      var bRes = await st.sb.from('blogs').select('id,owner_id,name,slug,tagline,description,cover_url,theme_bg,theme_accent,default_view_mode,created_at')
        .eq('owner_id', prof.id).eq('is_public', true).eq('is_suspended', false).maybeSingle();
      if (bRes.error && (bRes.error.code === '42703' || /theme_bg|theme_accent|default_view_mode/.test(String(bRes.error.message || '')))) {
        bRes = await st.sb.from('blogs').select('id,owner_id,name,slug,tagline,description,cover_url,created_at').eq('owner_id', prof.id).eq('is_public', true).eq('is_suspended', false).maybeSingle();
      }
      if (seq !== st.renderSeq) return;
      var blog = bRes.error ? null : bRes.data;
      if (!blog) return notFound(L('The official blog is not public right now.', '공식 블로그가 지금은 공개되어 있지 않아요.'));

      // categories (public read on public blogs) + posts (published only for viewers; admins see scheduled too via RLS)
      var cRes = await st.sb.from('blog_categories').select('id,blog_id,name,sort_order,is_default,visibility,rec_topic').eq('blog_id', blog.id).order('sort_order', { ascending: true });
      var categories = (!cRes.error && cRes.data) ? cRes.data : [];
      var pRes2 = await st.sb.from('posts').select('id,title,excerpt,category,category_id,tags,visibility,status,published_at,scheduled_at,created_at,cover_url,is_pinned,pin_order,language,author_id')
        .eq('blog_id', blog.id).eq('status', 'published').order('published_at', { ascending: false }).limit(30);
      if (pRes2.error && (pRes2.error.code === '42703' || /category_id|tags|is_pinned|pin_order|language|scheduled_at/.test(String(pRes2.error.message || '')))) {
        pRes2 = await st.sb.from('posts').select('id,title,excerpt,category,category_id,tags,visibility,status,published_at,created_at,cover_url').eq('blog_id', blog.id).eq('status', 'published').order('published_at', { ascending: false }).limit(30);
      }
      if (seq !== st.renderSeq) return;
      var posts = (!pRes2.error && pRes2.data) ? pRes2.data : [];
      if (st.isAdmin) {
        var sRes2 = await st.sb.from('posts').select('id,title,excerpt,category,category_id,tags,visibility,status,published_at,scheduled_at,created_at,cover_url,is_pinned,pin_order,language,author_id')
          .eq('blog_id', blog.id).eq('status', 'scheduled').order('scheduled_at', { ascending: true }).limit(10);
        if (!sRes2.error && sRes2.data && sRes2.data.length) {
          st.cvOfficial = { scheduled: sRes2.data };
        } else { st.cvOfficial = { scheduled: [] }; }
      } else { st.cvOfficial = { scheduled: [] }; }

      var pinned = posts.filter(function (p) { return p.is_pinned; }).sort(function (a, b) { return ((a.pin_order == null ? 999 : a.pin_order) - (b.pin_order == null ? 999 : b.pin_order)); });
      var feed = posts.filter(function (p) { return !p.is_pinned; });
      if (posts.length && C2.composer && C2.composer.loadPostExtras) {
        try { await C2.composer.loadPostExtras(posts); } catch (e) { /* optional */ }
        if (seq !== st.renderSeq) return;
      }
      if (st.session && st.profile && st.profile.status === 'active' && C2.bookmarks && C2.bookmarks.loadQuickSet) {
        try { await C2.bookmarks.loadQuickSet(); } catch (e) { /* optional */ }
        if (seq !== st.renderSeq) return;
      }

      var countsByCat = {};
      posts.forEach(function (p) { if (p.category_id) countsByCat[p.category_id] = (countsByCat[p.category_id] || 0) + 1; });
      var catChips = categories.map(function (c) {
        return '<span class="cv-cat-chip' + (c.is_default ? ' is-default' : '') + '" data-category-id="' + esc(c.id) + '">' + ico('folder', 14) +
          '<span>' + esc(c.name) + '</span><span class="cv-cat-count">' + esc(countsByCat[c.id] || 0) + '</span></span>';
      }).join('');

      var avatarHtml = C2.avatarHtml(prof, 'avatar-xl');
      var badgeHtml = isOfficial ? verifiedBadge(22) : '';
      var chipHtml = isOfficial ? '<span class="cv-official-chip" data-official-chip="1">' + ico('bot', 14) + '<span>' + esc(L('Official AI-operated', '공식 AI 운영')) + '</span></span>' : '';

      var cover = (C2.blog && C2.blog.coverHtml) ? C2.blog.coverHtml(blog.cover_url || '', 'mint') : '<div class="blog-cover public-cover" aria-hidden="true"></div>';
      var cardOpts = { handle: prof.handle, ownerId: prof.id, isOwner: false, canBookmark: !!(st.session && st.profile && st.profile.status === 'active') };
      var pinnedSection = (C2.composer && C2.composer.pinnedSectionHtml) ? C2.composer.pinnedSectionHtml(pinned, cardOpts) : '';
      var postsSection = (C2.blog && C2.blog.postsHtml) ? C2.blog.postsHtml(feed, 'feed', cardOpts) : '';
      if (!feed.length && pinned.length) postsSection = '';

      var scheduledHtml = '';
      if (st.isAdmin && st.cvOfficial && st.cvOfficial.scheduled.length) {
        scheduledHtml = '<div class="card cv-scheduled-card" data-cv-scheduled="1"><h3>' + ico('clock', 16) + ' ' + esc(L('Scheduled official posts (admin view)', '예약된 공식 글 (관리자 보기)')) + '</h3>' +
          '<ul class="cv-scheduled-list">' + st.cvOfficial.scheduled.map(function (p) {
            return '<li data-post-id="' + esc(p.id) + '"><strong>' + esc(p.title) + '</strong> <span class="muted small">' + esc(C2.fmtDate(p.scheduled_at)) + '</span></li>';
          }).join('') + '</ul></div>';
      }

      var header = '<div class="card public-card profile-card cv-official-card" data-official-blog="1" data-official-handle="' + esc(prof.handle) + '">' +
        cover +
        '<div class="public-body profile-body">' +
          '<div class="profile-top">' + avatarHtml +
            '<div class="profile-id">' +
              '<div class="title-row"><h1>' + esc(prof.display_name || prof.handle) + '</h1>' + badgeHtml +
                '<span class="handle-pill">@' + esc(prof.handle) + '</span>' + (C2.country ? ' ' + C2.country.badge(prof) : '') + '</div>' +
              '<div class="cv-official-chips">' + chipHtml + (prof.is_verified && !isOfficial ? verifiedBadge(16) : '') + '</div>' +
              '<h2 class="profile-blog-name">' + esc(blog.name) + '</h2>' +
              (blog.tagline ? '<p class="tagline profile-intro">' + esc(blog.tagline) + '</p>' : '') +
              (prof.bio ? '<p class="bio-line profile-bio">' + esc(prof.bio) + '</p>' : '') +
            '</div>' +
          '</div>' +
          '<div class="cv-cat-chips" data-cv-categories="1" aria-label="' + esc(L('Official blog categories', '공식 블로그 카테고리')) + '">' + catChips + '</div>' +
        '</div>' +
      '</div>';

      var intro = '<div class="info-box soft cv-official-note">' + ico('shield-check', 16) + '<span>' +
        esc(L('CreviBot’s Honeycomb is Crevia’s official blog, operated by AI with human admin approval. AI-drafted posts and comment replies wait in the admin approval queue before they appear — nothing is auto-posted.', 'CreviBot’s Honeycomb은 사람 관리자의 승인 아래 AI가 운영하는 Crevia 공식 블로그예요. AI가 만든 글과 댓글 답글은 관리자 승인 대기열을 거쳐야만 게시되고 자동 게시되는 일은 없어요.')) + '</span></div>';

      var empty = (!posts.length)
        ? '<div class="card empty-card"><p class="empty">' + esc(L('No posts on CreviBot’s Honeycomb yet. Official announcements will appear here after admin approval.', '아직 CreviBot’s Honeycomb에 글이 없어요. 공식 공지는 관리자 승인 후 여기에 올라와요.')) + '</p></div>' : '';

      var html = '<section class="stack blog-page cv-official-page" data-official-page="1">' +
        header + intro + scheduledHtml + pinnedSection + postsSection +
        '<div class="btn-row cv-official-foot"><a class="btn small" href="#/home">' + ico('arrow-left', 15) + '<span>' + esc(L('Back to Home', '홈으로')) + '</span></a>' +
        '<button type="button" class="btn small" data-action="crevibot-open">' + ico('bot', 15) + '<span>' + esc(L('Ask CreviBot', 'CreviBot에게 묻기')) + '</span></button></div>' +
      '</section>';
      C2.setMain(html);

      // Add "AI reply draft" buttons on comments of official posts (signed-in active members; admin approves later).
      if (isOfficial && st.session && st.profile && st.profile.status === 'active') {
        try {
          Array.prototype.forEach.call(document.querySelectorAll('.comment-item'), function (item) {
            var cid = item.getAttribute('data-comment-id');
            var masked = item.getAttribute('data-masked') === 'true';
            if (!cid || masked || item.querySelector('.cv-reply-btn')) return;
            var bodyEl = item.querySelector('[data-comment-body]');
            var authorEl = item.querySelector('.comment-author, .comment-head');
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'link-btn cv-reply-btn';
            btn.setAttribute('data-action', 'cv-suggest-reply');
            btn.setAttribute('data-comment-id', cid);
            btn.innerHTML = ico('bot', 13) + '<span>' + esc(L('AI reply draft (admin approval)', 'AI 답글 초안 (관리자 승인)')) + '</span>';
            (bodyEl || item).appendChild(btn);
          });
        } catch (e) { /* enhancement only */ }
      }
    } catch (e) {
      if (seq !== st.renderSeq) return;
      C2.setMain(C2.view_loadError(L('Could not load the official blog: ', '공식 블로그를 불러오지 못했어요: ') + (e && e.message ? e.message : e)));
    }
  };

  C2.actions['cv-suggest-reply'] = async function (el) {
    var cid = el.dataset.commentId;
    if (!cid) return;
    if (!st.session) { C2.toast(C2.t('crevibot.signinToContact'), 'danger'); return; }
    el.disabled = true;
    var res = await st.sb.rpc('request_crevibot_comment_reply', { p_comment_id: cid });
    el.disabled = false;
    if (res.error) { C2.toast(C2.rpcErrMsg(res.error.message || ''), 'danger'); return; }
    var d = res.data || {};
    if (d.status === 'queued_for_approval' || d.status === 'queued') {
      C2.toast(L('AI reply draft queued — an admin must approve it before anything is posted.', 'AI 답글 초안이 대기열에 들어갔어요 — 게시되려면 관리자 승인이 필요해요.'));
      el.innerHTML = ico('check', 13) + '<span>' + esc(L('In approval queue', '승인 대기 중')) + '</span>';
      el.disabled = true;
    } else {
      C2.toast(L('Reply draft was not queued: ', '답글 초안이 대기열에 들어가지 못했어요: ') + (d.status || 'unknown'), 'danger');
    }
  };

  /* ===========================================================================
   * 3. Admin console — #/admin/crevibot?tab=overview|settings|persona|kb|feedback|queue|x|qa
   * ========================================================================= */

  var SUBS = [
    ['overview', 'Overview', 'activity'],
    ['settings', 'AI Settings', 'sliders-horizontal'],
    ['persona', 'Persona', 'bot'],
    ['kb', 'Knowledge Base', 'notebook-pen'],
    ['feedback', 'Answer Feedback', 'message-circle'],
    ['queue', 'Content Queue', 'inbox'],
    ['x', 'Official X Settings', 'send'],
    ['qa', 'QA Report', 'shield-check']
  ];

  var cva = C2.crevibotAdmin = { sub: 'overview', data: null, kb: [], kbEdit: null, kbHistory: null, queue: [], feedback: null, qa: [], flash: null, error: null, loadedSub: null, identity: null, systemPrompt: '' };

  function subFromRoute() {
    var q = (C2.parseRoute().query || {});
    var s = String(q.tab || 'overview');
    return SUBS.some(function (x) { return x[0] === s; }) ? s : 'overview';
  }

  cva.view = async function (seq) {
    var sub = subFromRoute();
    cva.sub = sub; cva.flash = null; cva.error = null;
    C2.setMain('<div class="loading-card card" role="status"><span class="spinner" aria-hidden="true"></span><span>' + esc(L('Loading CreviBot AI console…', 'CreviBot AI 콘솔을 불러오는 중…')) + '</span></div>');
    try {
      await cva.load(sub);
      if (seq !== st.renderSeq) return;
      C2.setMain(cva.shellHtml());
    } catch (e) {
      if (seq !== st.renderSeq) return;
      C2.setMain(C2.view_loadError(L('CreviBot AI console could not load: ', 'CreviBot AI 콘솔을 불러오지 못했어요: ') + (e && e.message ? e.message : e)));
    }
  };

  cva.load = async function (sub) {
    var sb = st.sb;
    if (sub === 'overview' || sub === 'settings' || sub === 'persona' || sub === 'x') {
      var r = await sb.rpc('admin_ai_overview');
      if (r.error) throw r.error;
      cva.data = r.data || null;
      if (sub === 'persona') {
        var ir = await sb.rpc('get_crevibot_identity');
        cva.identity = (!ir.error && ir.data) ? ir.data : {};
        var pr = await sb.rpc('crevibot_system_prompt');
        cva.systemPrompt = (!pr.error && typeof pr.data === 'string') ? pr.data : '';
      }
    } else if (sub === 'kb') {
      var kr = await sb.rpc('admin_kb_list', { p_search: '', p_locale: null, p_status: null });
      if (kr.error) throw kr.error;
      cva.kb = Array.isArray(kr.data) ? kr.data : [];
      var or = await sb.rpc('admin_ai_overview');
      if (!or.error) cva.data = or.data || null;
    } else if (sub === 'feedback') {
      var fr = await sb.rpc('admin_feedback_stats');
      if (fr.error) throw fr.error;
      cva.feedback = fr.data || null;
    } else if (sub === 'queue') {
      var qr = await sb.rpc('admin_sns_list', { p_status: null });
      if (qr.error) throw qr.error;
      cva.queue = Array.isArray(qr.data) ? qr.data : [];
      var or2 = await sb.rpc('admin_ai_overview');
      if (!or2.error) cva.data = or2.data || null;
    } else if (sub === 'qa') {
      var ar = await sb.rpc('admin_qa_reports');
      if (ar.error) throw ar.error;
      cva.qa = Array.isArray(ar.data) ? ar.data : [];
    }
    cva.loadedSub = sub;
  };

  function subTabsHtml() {
    return '<nav class="cv-admin-tabs" aria-label="CreviBot AI sections">' + SUBS.map(function (x) {
      var count = '';
      if (x[0] === 'queue' && cva.data && cva.data.counts && cva.data.counts.pending_drafts) count = ' <span class="tab-count">' + cva.data.counts.pending_drafts + '</span>';
      return '<a class="cv-admin-tab' + (cva.sub === x[0] ? ' active' : '') + '" href="#/admin/crevibot?tab=' + x[0] + '" data-cv-admin-tab="' + x[0] + '"' + (cva.sub === x[0] ? ' aria-current="page"' : '') + '>' + ico(x[2], 15) + '<span>' + esc(x[1]) + count + '</span></a>';
    }).join('') + '</nav>';
  }

  function toggleRow(name, label, desc, checked, extraId) {
    return '<div class="srow srow-toggle"><span class="srow-main"><span class="srow-label">' + esc(label) + ' <code>' + esc(name) + '</code></span>' +
      '<span class="srow-sub">' + esc(desc) + '</span></span><span class="srow-side">' +
      '<span class="srow-value srow-value-mint">' + (checked ? 'ON' : 'OFF') + '</span>' +
      '<label class="switch-label"><input type="checkbox" class="switch-input" id="' + esc(extraId || ('cv-f-' + name)) + '" name="' + esc(name) + '"' + (checked ? ' checked' : '') + '><span class="switch" aria-hidden="true"><span class="switch-knob"></span></span></label></span></div>';
  }

  cva.shellHtml = function () {
    var body = '';
    if (cva.sub === 'overview') body = overviewHtml();
    else if (cva.sub === 'settings') body = settingsHtml();
    else if (cva.sub === 'persona') body = personaHtml();
    else if (cva.sub === 'kb') body = kbHtml();
    else if (cva.sub === 'feedback') body = feedbackHtml();
    else if (cva.sub === 'queue') body = queueHtml();
    else if (cva.sub === 'x') body = xSettingsHtml();
    else if (cva.sub === 'qa') body = qaHtml();
    return '<section class="admin-page cv-admin-page" data-cv-admin="' + esc(cva.sub) + '">' +
      '<header class="page-head admin-head"><div><p class="eyebrow">' + esc(L('Admin console · server-gated by is_admin() + RLS', '관리자 콘솔 · is_admin() + RLS 서버 검증')) + '</p>' +
        '<h1>' + esc(L('CreviBot AI Console', 'CreviBot AI 콘솔')) + '</h1></div>' +
        '<div class="cv-admin-head-badges">' + C2.badge(L('Test mode · $0', '테스트 모드 · $0'), 'info') + ' ' + C2.badge(L('Every action is audited', '모든 작업 감사 기록'), 'info') + '</div></header>' +
      '<div class="btn-row cv-admin-back"><a class="btn small" href="#/admin/queue">' + ico('arrow-left', 14) + '<span>' + esc(L('Back to Admin Dashboard', '관리자 대시보드로')) + '</span></a></div>' +
      subTabsHtml() +
      (cva.flash ? C2.alertHtml(cva.flash.kind || 'ok', cva.flash.text) : '') +
      body +
    '</section>';
  };

  function statCard(label, value, sub) {
    return '<div class="stat"><span class="stat-label">' + esc(label) + '</span><strong class="stat-value">' + esc(value) + '</strong>' + (sub ? '<span class="stat-sub">' + esc(sub) + '</span>' : '') + '</div>';
  }

  function usageRow(label, cat, obj, today) {
    var x = obj || {};
    return '<tr data-cv-usage-cat="' + cat + '"><td><strong>' + esc(label) + '</strong></td>' +
      '<td>' + esc(fmtNum(x.tokens || 0)) + '</td><td>' + esc(fmtNum(x.requests || 0)) + '</td><td>$' + esc(Number(x.cost_usd || 0).toFixed(4)) + '</td></tr>';
  }

  function overviewHtml() {
    var d = cva.data || {}; var s = d.settings || {}; var t = d.today || {}; var m = d.month || {}; var caps = d.caps || {}; var counts = d.counts || {};
    var totalToday = 0, costToday = 0;
    ['member_chat', 'official_blog', 'official_x'].forEach(function (c) {
      totalToday += Number((t[c] || {}).tokens || 11) - 11 + 0; // no-op guard
    });
    totalToday = 0;
    ['member_chat', 'official_blog', 'official_x'].forEach(function (c) { totalToday += Number((t[c] || {}).tokens || 0); costToday += Number((t[c] || {}).cost_usd || 0); });
    var costMonth = 0; ['member_chat', 'official_blog', 'official_x'].forEach(function (c) { costMonth += Number((m[c] || {}).cost_usd || 0); });
    var dayPct = caps.daily_cap > 0 ? Math.min(100, (Number(caps.daily_used || 0) / Number(caps.daily_cap)) * 100) : 0;
    var monPct = caps.monthly_cap > 0 ? Math.min(100, (Number(caps.monthly_used || 0) / Number(caps.monthly_cap)) * 100) : 0;

    var events = (d.events || []).map(function (e) {
      var meta = e.meta ? JSON.stringify(e.meta) : '';
      if (meta.length > 90) meta = meta.slice(0, 87) + '…';
      return '<tr data-event-type="' + esc(e.event_type) + '"><td class="nowrap">' + C2.timeHtml(e.created_at) + '</td><td>' + C2.badge(e.category, e.category === 'member_chat' ? 'info' : (e.category === 'official_x' ? 'warn' : 'neutral')) + '</td>' +
        '<td><code>' + esc(e.event_type) + '</code></td><td>' + esc(fmtNum(e.tokens_in)) + ' / ' + esc(fmtNum(e.tokens_out)) + '</td><td>$' + esc(Number(e.estimated_cost_usd || 0).toFixed(5)) + '</td><td class="mono small">' + esc(meta) + '</td></tr>';
    }).join('');

    return '<div class="tab-panel cv-panel-overview" data-cv-panel="overview">' +
      '<div class="cv-kill-card card">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Emergency stop', '비상 정지')) + '</p><h2>' + esc(L('Kill Switch', '킬 스위치')) + '</h2></div>' +
        C2.badge(s.ai_chat_enabled ? L('AI chat ON', 'AI 채팅 켜짐') : L('AI chat OFF', 'AI 채팅 꺼짐'), s.ai_chat_enabled ? 'ok' : 'neutral') + '</div>' +
        '<p class="muted small">' + esc(L('One press turns OFF every CreviBot switch: ai_chat_enabled, official_blog_ai_enabled, x_enabled, auto_publish_x and auto_publish_blog. It is recorded in the admin audit log.', '한 번 누르면 CreviBot 스위치가 모두 꺼져요: ai_chat_enabled, official_blog_ai_enabled, x_enabled, auto_publish_x, auto_publish_blog. 관리자 감사 로그에 기록돼요.')) + '</p>' +
        '<div class="cv-switch-states">' +
          C2.badge('ai_chat_enabled=' + (s.ai_chat_enabled ? 'ON' : 'OFF'), s.ai_chat_enabled ? 'warn' : 'neutral') +
          C2.badge('official_blog_ai_enabled=' + (s.official_blog_ai_enabled ? 'ON' : 'OFF'), s.official_blog_ai_enabled ? 'warn' : 'neutral') +
          C2.badge('x_enabled=' + (s.x_enabled ? 'ON' : 'OFF'), s.x_enabled ? 'warn' : 'neutral') +
          C2.badge('auto_publish_x=' + (s.auto_publish_x ? 'ON' : 'OFF'), s.auto_publish_x ? 'warn' : 'neutral') +
          C2.badge('auto_publish_blog=' + (s.auto_publish_blog ? 'ON' : 'OFF'), s.auto_publish_blog ? 'warn' : 'neutral') +
        '</div>' +
        '<div class="btn-row"><button type="button" class="btn danger cv-kill-btn" id="cv-kill-switch" data-action="cv-kill-switch">' + ico('octagon-alert', 16) + '<span>' + esc(L('Kill Switch — turn everything OFF', '킬 스위치 — 전부 끄기')) + '</span></button></div>' +
      '</div>' +
      '<div class="stat-grid">' +
        statCard(L('Tokens today (all categories)', '오늘 토큰 (전체)'), fmtNum(totalToday), 'UTC ' + (d.today_date_utc || '')) +
        statCard(L('Estimated cost today', '오늘 예상 비용'), '$' + Number(costToday).toFixed(4), L('test mode · $0 real spend', '테스트 모드 · 실제 지출 $0')) +
        statCard(L('Estimated cost this month', '이번 달 예상 비용'), '$' + Number(costMonth).toFixed(4)) +
        statCard(L('Pending drafts', '승인 대기 초안'), fmtNum(counts.pending_drafts || 0), L('blog · comment · X queue', '블로그 · 댓글 · X 대기열')) +
        statCard(L('Knowledge Base', '지식베이스'), fmtNum(counts.kb_live || 0) + ' live', fmtNum(counts.kb_coming_soon || 0) + ' coming soon') +
        statCard(L('QA reports', 'QA 보고서'), fmtNum(counts.qa_reports || 0), L('100-question suite rows', '100문항 테스트 기록')) +
      '</div>' +
      '<div class="card cv-caps-card"><div class="card-head"><div><p class="eyebrow">' + esc(L('Service-wide cost caps', '서비스 전체 비용 상한')) + '</p><h2>' + esc(L('Daily & monthly caps', '일일 · 월간 상한')) + '</h2></div>' +
        (caps.blocked ? C2.badge(L('BLOCKED — cap reached', '차단됨 — 상한 도달'), 'danger') : C2.badge(L('Within cap', '상한 이내'), 'ok')) + '</div>' +
        '<div class="cv-cap-row"><span>' + esc(L('Daily', '일일')) + ' $' + esc(Number(caps.daily_used || 0).toFixed(4)) + ' / $' + esc(Number(caps.daily_cap || 0).toFixed(2)) + '</span><div class="meter meter-sm"><span class="meter-fill" style="width:' + dayPct.toFixed(1) + '%"></span></div></div>' +
        '<div class="cv-cap-row"><span>' + esc(L('Monthly', '월간')) + ' $' + esc(Number(caps.monthly_used || 0).toFixed(4)) + ' / $' + esc(Number(caps.monthly_cap || 0).toFixed(2)) + '</span><div class="meter meter-sm"><span class="meter-fill" style="width:' + monPct.toFixed(1) + '%"></span></div></div>' +
        '<p class="muted small">' + esc(L('api_connected = ', 'api_connected = ')) + (s.api_connected ? 'true' : 'false') + ' · test_mode = ' + (s.test_mode ? 'true' : 'false') + ' · model = ' + esc(s.model || 'test-model') + '</p>' +
      '</div>' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(L('Usage by category — today (UTC)', '카테고리별 사용량 — 오늘 (UTC)')) + '</p><h2>' + esc(L('Member chat · official blog · official X', '회원 채팅 · 공식 블로그 · 공식 X')) + '</h2></div>' + C2.badge(L('Separated per category', '카테고리별 분리'), 'info') + '</div>' +
        '<div class="table-wrap"><table class="audit-table cv-usage-table"><thead><tr><th>' + esc(L('Category', '카테고리')) + '</th><th>' + esc(L('Tokens', '토큰')) + '</th><th>' + esc(L('Requests', '요청')) + '</th><th>' + esc(L('Est. cost', '예상 비용')) + '</th></tr></thead><tbody>' +
          usageRow(L('Member chat (members)', '회원 채팅 (회원)'), 'member_chat', t.member_chat, t) +
          usageRow(L('Official blog (CreviBot)', '공식 블로그 (CreviBot)'), 'official_blog', t.official_blog, t) +
          usageRow(L('Official X (CreviBot)', '공식 X (CreviBot)'), 'official_x', t.official_x, t) +
        '</tbody></table></div></div>' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(L('Audit log', '감사 로그')) + '</p><h2>' + esc(L('Recent AI activity', '최근 AI 활동')) + ' <span class="muted small">(' + (d.events || []).length + ')</span></h2></div>' + C2.badge(L('No PII / no secrets in meta', 'meta에 개인정보·비밀값 없음'), 'neutral') + '</div>' +
        ((d.events || []).length
          ? '<div class="table-wrap"><table class="audit-table cv-events-table"><thead><tr><th>' + esc(L('Time', '시각')) + '</th><th>' + esc(L('Category', '카테고리')) + '</th><th>' + esc(L('Event', '이벤트')) + '</th><th>' + esc(L('Tokens in / out', '토큰 in / out')) + '</th><th>' + esc(L('Cost', '비용')) + '</th><th>Meta</th></tr></thead><tbody>' + events + '</tbody></table></div>'
          : '<p class="empty">' + esc(L('No AI events yet.', '아직 AI 이벤트가 없어요.')) + '</p>') +
      '</div>' +
    '</div>';
  }

  function settingsHtml() {
    var s = (cva.data && cva.data.settings) || {};
    return '<div class="tab-panel cv-panel-settings" data-cv-panel="settings">' +
      '<div class="info-box soft"><strong>' + esc(L('Test mode only — $0.', '테스트 모드 전용 — $0.')) + '</strong> ' +
        esc(L('API keys are never stored or displayed in the browser. The server reads them from Edge Function secrets (env). This screen only shows whether an API is configured on the server.', 'API 키는 브라우저에 저장하거나 표시하지 않아요. 서버 Edge Function 비밀값(env)에서만 읽고, 이 화면에는 서버에 설정됐는지만 표시돼요.')) +
        '<div class="cv-server-key-row"><span class="cv-key-placeholder">' + ico('lock', 14) + ' ' + esc(L('Configured on server (env) — placeholder', '서버에 설정됨 (env) — 자리 표시')) + '</span>' +
        C2.badge(s.api_connected ? L('api_connected = true', 'api_connected = true') : L('api_connected = false', 'api_connected = false'), s.api_connected ? 'warn' : 'neutral') + ' ' +
        C2.badge(s.test_mode ? 'test_mode = true' : 'test_mode = false', s.test_mode ? 'info' : 'warn') + '</div></div>' +
      '<form class="card form cv-settings-form" data-form="cv-settings" novalidate>' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Limits & switches', '한도 및 스위치')) + '</p><h2>' + esc(L('AI Settings', 'AI 설정')) + '</h2></div>' + C2.badge(L('Server-side enforcement', '서버에서 강제'), 'info') + '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Member daily tokens', '회원 일일 토큰')) + ' <code>member_daily_tokens</code></span><input class="input" name="member_daily_tokens" type="number" min="0" max="1000000" value="' + esc(s.member_daily_tokens) + '"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Official daily tokens', '공식 계정 일일 토큰')) + ' <code>official_daily_tokens</code></span><input class="input" name="official_daily_tokens" type="number" min="0" max="1000000" value="' + esc(s.official_daily_tokens) + '"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('X daily tokens', 'X 일일 토큰')) + ' <code>x_daily_tokens</code></span><input class="input" name="x_daily_tokens" type="number" min="0" max="1000000" value="' + esc(s.x_daily_tokens) + '"></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Daily cost cap (USD)', '일일 비용 상한 (USD)')) + ' <code>service_daily_cost_cap_usd</code></span><input class="input" name="service_daily_cost_cap_usd" type="number" step="0.01" min="0" value="' + esc(s.service_daily_cost_cap_usd) + '"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Monthly cost cap (USD)', '월간 비용 상한 (USD)')) + ' <code>service_monthly_cost_cap_usd</code></span><input class="input" name="service_monthly_cost_cap_usd" type="number" step="0.01" min="0" value="' + esc(s.service_monthly_cost_cap_usd) + '"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('USD per 1K tokens (est.)', '1K 토큰당 USD (추정)')) + '</span><input class="input" name="usd_per_1k_tokens" type="number" step="0.0001" min="0" value="' + esc(s.usd_per_1k_tokens) + '"></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Model label (text only)', '모델 이름 (텍스트만)')) + ' <code>model</code></span><input class="input" name="model" type="text" maxlength="80" value="' + esc(s.model || 'test-model') + '"><span class="help">' + esc(L('Test mode uses the local template responder — no model is called.', '테스트 모드는 로컬 템플릿 응답자를 사용해 어떤 모델도 호출하지 않아요.')) + '</span></label>' +
        '</div>' +
        '<fieldset class="fieldset cv-toggle-set"><legend>' + esc(L('Switches — all OFF by default', '스위치 — 기본값 모두 꺼짐')) + '</legend>' +
          toggleRow('ai_chat_enabled', L('Public AI chat', '공개 AI 채팅'), L('Must stay OFF until a passing QA report AND admin approval.', '통과한 QA 보고서와 관리자 승인 전까지는 꺼 둬야 해요.'), !!s.ai_chat_enabled) +
          toggleRow('official_blog_ai_enabled', L('Official blog AI drafts', '공식 블로그 AI 초안'), L('Allows AI drafts for CreviBot’s Honeycomb. Still requires admin approval.', 'CreviBot’s Honeycomb AI 초안을 허용해요. 그래도 관리자 승인이 필요해요.'), !!s.official_blog_ai_enabled) +
          toggleRow('x_enabled', L('Official X (Twitter) enabled', '공식 X(트위터) 사용'), L('Gate for the sns-publish Edge Function. Nothing is deployed.', 'sns-publish Edge Function의 게이트예요. 배포된 것은 없어요.'), !!s.x_enabled) +
          toggleRow('auto_publish_x', L('Auto-publish to X', 'X 자동 게시'), L('OFF by default. Even when ON, admin approval is still required.', '기본 꺼짐. 켜져도 관리자 승인은 여전히 필요해요.'), !!s.auto_publish_x) +
          toggleRow('auto_publish_blog', L('Auto-publish official blog', '공식 블로그 자동 게시'), L('OFF by default — AI never publishes announcements without explicit approval.', '기본 꺼짐 — AI가 공지를 승인 없이 게시하는 일은 없어요.'), !!s.auto_publish_blog) +
          toggleRow('x_auto_account_label', L('Auto-account label on X posts', 'X 글에 자동 계정 라벨'), L('Adds “Auto-posted by CreviBot · official AI account”.', '“Auto-posted by CreviBot · official AI account” 라벨을 붙여요.'), !!s.x_auto_account_label) +
          toggleRow('api_connected', L('API connected (server flag)', 'API 연결됨 (서버 플래그)'), L('Stays false — no paid AI API is connected.', 'false 유지 — 유료 AI API가 연결되지 않았어요.'), !!s.api_connected) +
          toggleRow('test_mode', L('Test mode', '테스트 모드'), L('$0 mock responder. Turning this OFF never enables a real API by itself.', '$0 모의 응답자. 꺼도 실제 API가 켜지지는 않아요.'), !!s.test_mode) +
        '</fieldset>' +
        '<div class="btn-row"><button class="btn primary" type="submit">' + esc(L('Save AI settings', 'AI 설정 저장')) + '</button><span class="help">' + esc(L('Saved through admin_update_ai_settings() and recorded in admin_audit_logs.', 'admin_update_ai_settings()로 저장되고 admin_audit_logs에 기록돼요.')) + '</span></div>' +
      '</form>' +
    '</div>';
  }

  function personaHtml() {
    var s = (cva.data && cva.data.settings) || {};
    var id = cva.identity || {};
    var prof = id.profile || {};
    var maker = prof.maker || {};
    var never = (isKo() ? id.never_ko : id.never_en) || maker.never || [];
    var traits = (isKo() ? id.traits_ko : id.traits) || [];
    var cont = isKo() ? id.continuity_ko : id.continuity_en;
    var identityCard = '<div class="card cv-identity-card" data-cv-identity="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Permanent identity — stored separately from any AI model', '영구 정체성 — 어떤 AI 모델과도 분리해 저장')) + '</p><h2>' + esc(L('CreviBot Identity', 'CreviBot 정체성')) + '</h2></div>' + C2.badge(L('Model-independent', '모델 독립'), 'info') + '</div>' +
      (Object.keys(id).length ? '<div class="cv-identity-grid">' +
        '<div><span class="cv-id-label">' + esc(L('Name', '이름')) + '</span><strong>' + esc(id.name || 'CreviBot') + ' (' + esc(id.name_ko || '크레비봇') + ')</strong></div>' +
        '<div><span class="cv-id-label">' + esc(L('Gender · species', '성별 · 종족')) + '</span><strong>' + esc((id.gender || 'male') + ' · ' + (id.species || '')) + '</strong></div>' +
        '<div><span class="cv-id-label">' + esc(L('Traits', '성격')) + '</span><strong>' + esc(traits.join(', ')) + '</strong></div>' +
        '<div><span class="cv-id-label">' + esc(L('Developer', '개발자')) + '</span><strong>' + esc(isKo() ? (id.maker_title_ko || '최초의 친구') : (id.maker_title_en || 'the First Friend')) + ' — ' + esc(isKo() ? (id.maker_role_ko || '') : (id.maker_role_en || '')) + '</strong></div>' +
        '<div><span class="cv-id-label">' + esc(L('Relationship', '관계')) + '</span><strong>' + esc(isKo() ? (id.relationship_ko || '대등한 친구 사이') : (id.relationship || 'equal friendship')) + ' · ' + esc(L('never: ', '절대 아님: ')) + esc(never.join(', ')) + '</strong></div>' +
        '<div><span class="cv-id-label">' + esc(L('Every member', '모든 회원')) + '</span><strong>' + esc(isKo() ? (id.member_title_ko || '새로운 친구') : (id.member_title || 'a new friend')) + '</strong></div>' +
        '<div class="cv-id-wide"><span class="cv-id-label">' + esc(L('Continuity', '이어짐')) + '</span><strong>' + esc(cont || '') + '</strong></div>' +
        '<div class="cv-id-wide"><span class="cv-id-label">' + esc(L('Boundaries', '경계')) + '</span><ul class="cv-policy-list">' + ((isKo() ? id.boundaries_ko : id.boundaries) || []).map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul></div>' +
      '</div>' +
      '<p class="muted small">' + esc(L('Source: data/crevibot-identity.json + public.crevibot_identity (idempotently seeded). A future model change never changes who CreviBot is.', '출처: data/crevibot-identity.json + public.crevibot_identity (멱등 시드). 나중에 모델이 바뀌어도 CreviBot이 누구인지는 변하지 않아요.')) + '</p>'
      : '<p class="muted small">' + esc(L('Identity row unavailable — apply 009_crevibot_ai_system.sql.', '정체성 행을 불러오지 못했어요 — 009_crevibot_ai_system.sql을 적용해 주세요.')) + '</p>') +
    '</div>' +
    '<div class="card cv-prompt-card" data-cv-system-prompt="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Test-mode only — never sent anywhere', '테스트 모드 전용 — 어디에도 전송되지 않음')) + '</p><h2>' + esc(L('System prompt builder', '시스템 프롬프트 빌더')) + '</h2></div>' + C2.badge(L('No paid API · $0', '유료 API 없음 · $0'), 'neutral') + '</div>' +
      '<textarea class="input cv-prompt-text" id="cv-system-prompt" rows="6" readonly>' + esc(cva.systemPrompt || '') + '</textarea>' +
      '<p class="muted small">' + esc(L('Built from the permanent identity + persona tone. It is shown for review only; no model receives it in test mode.', '영구 정체성과 페르소나 말투로 만들어진 프롬프트예요. 검토용으로만 보여 주며 테스트 모드에서는 어떤 모델에도 보내지 않아요.')) + '</p></div>';
    return '<div class="tab-panel cv-panel-persona" data-cv-panel="persona">' +
      identityCard +
      '<form class="card form" data-form="cv-persona" novalidate>' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Voice', '말투')) + '</p><h2>' + esc(L('CreviBot Persona', 'CreviBot 페르소나')) + '</h2></div>' + C2.badge(L('Saved to the database', '데이터베이스에 저장'), 'info') + '</div>' +
        '<label class="field"><span class="label">' + esc(L('Name', '이름')) + ' <code>persona_name</code></span><input class="input" name="persona_name" type="text" maxlength="60" value="' + esc(s.persona_name || 'CreviBot') + '"></label>' +
        '<label class="field"><span class="label">' + esc(L('Tone & rules', '말투 및 규칙')) + ' <code>persona_tone</code></span><textarea class="input" name="persona_tone" rows="4" maxlength="1000">' + esc(s.persona_tone || '') + '</textarea>' +
        '<span class="help">' + esc(L('Tone notes are displayed and stored; in test mode answers stay strictly grounded on the Knowledge Base regardless of tone.', '말투 메모는 표시·저장되며, 테스트 모드에서는 말투와 관계없이 지식베이스에만 근거해 답해요.')) + '</span></label>' +
        '<div class="btn-row"><button class="btn primary" type="submit">' + esc(L('Save persona', '페르소나 저장')) + '</button></div>' +
      '</form>' +
    '</div>';
  }

  function xSettingsHtml() {
    var s = (cva.data && cva.data.settings) || {};
    var times = Array.isArray(s.x_schedule_times) ? s.x_schedule_times.join(', ') : '10:00, 15:00, 20:00';
    return '<div class="tab-panel cv-panel-x" data-cv-panel="x">' +
      '<div class="info-box soft"><strong>' + esc(L('Approval queue only.', '승인 대기열 전용.')) + '</strong> ' + esc(L('Strict ban: no auto-replies, no auto-follows, no auto-messages. Every X post needs admin approval, and nothing is sent to X in test mode — publish only records published_at with meta.test_mode=true.', '엄격한 금지: 자동 답글·자동 팔로우·자동 메시지 없음. 모든 X 글은 관리자 승인이 필요하고, 테스트 모드에서는 X로 전송하지 않으며 게시 시 published_at과 meta.test_mode=true만 기록해요.')) + '</div>' +
      '<form class="card form" data-form="cv-xsettings" novalidate>' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Official X account', '공식 X 계정')) + '</p><h2>' + esc(L('Official X Settings', '공식 X 설정')) + '</h2></div>' + C2.badge('@crevibot', 'info') + '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Posts per day', '하루 게시 수')) + ' <code>x_daily_limit</code></span><input class="input" name="x_daily_limit" type="number" min="0" max="50" value="' + esc(s.x_daily_limit) + '"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Schedule times (HH:MM, comma separated, local time)', '예약 시각 (HH:MM, 쉼표 구분, 현지 시간)')) + ' <code>x_schedule_times</code></span><input class="input" name="x_schedule_times" type="text" maxlength="120" value="' + esc(times) + '"></label>' +
        '</div>' +
        '<fieldset class="fieldset cv-toggle-set"><legend>' + esc(L('Defaults — approval required', '기본값 — 승인 필수')) + '</legend>' +
          toggleRow('x_enabled', L('Official X enabled', '공식 X 사용'), L('OFF by default. The sns-publish Edge Function is NOT deployed.', '기본 꺼짐. sns-publish Edge Function은 배포되지 않았어요.'), !!s.x_enabled, 'cv-x-enabled') +
          toggleRow('auto_publish_x', L('Auto-publish to X', 'X 자동 게시'), L('OFF by default — admin approval is always required.', '기본 꺼짐 — 항상 관리자 승인이 필요해요.'), !!s.auto_publish_x, 'cv-x-autopublish') +
          toggleRow('x_auto_account_label', L('Auto-account label', '자동 계정 라벨'), L('Adds the official AI-operated label to published X records.', '게시 기록에 공식 AI 운영 라벨을 붙여요.'), !!s.x_auto_account_label, 'cv-x-label') +
          toggleRow('auto_publish_blog', L('Auto-publish official blog', '공식 블로그 자동 게시'), L('OFF by default — blog posts also wait for admin approval.', '기본 꺼짐 — 블로그 글도 관리자 승인을 기다려요.'), !!s.auto_publish_blog, 'cv-autopublish-blog') +
        '</fieldset>' +
        '<div class="btn-row"><button class="btn primary" type="submit">' + esc(L('Save X settings', 'X 설정 저장')) + '</button></div>' +
      '</form>' +
      '<div class="card cv-policy-card"><h3>' + ico('shield-alert', 16) + ' ' + esc(L('Policy', '정책')) + '</h3><ul class="cv-policy-list">' +
        '<li>' + esc(L('No auto-replies, no auto-follows, no auto-messages — ever.', '자동 답글·자동 팔로우·자동 메시지는 절대 없어요.')) + '</li>' +
        '<li>' + esc(L('Nothing is posted to X until an admin approves the draft.', '관리자가 초안을 승인하기 전에는 X에 아무것도 게시되지 않아요.')) + '</li>' +
        '<li>' + esc(L('X_API_KEY and other secrets live only in Edge Function env — never in this browser.', 'X_API_KEY 등 비밀값은 Edge Function env에만 있어요 — 브라우저에 없어요.')) + '</li>' +
      '</ul></div>' +
    '</div>';
  }

  function kbHtml() {
    var ed = cva.kbEdit || { id: '', title: '', body: '', category: 'Guides', locale: 'en', status: 'live', tags: '', change_summary: '' };
    var rows = cva.kb.map(function (k) {
      return '<tr class="cv-kb-row" data-kb-id="' + esc(k.id) + '" data-kb-status="' + esc(k.status) + '" data-kb-locale="' + esc(k.locale) + '">' +
        '<td><strong>' + esc(k.title) + '</strong><br><span class="muted small mono">' + esc(k.slug) + '</span></td>' +
        '<td>' + esc(k.category) + '</td><td>' + esc(k.locale.toUpperCase()) + '</td>' +
        '<td>' + (k.status === 'live' ? C2.badge('live', 'ok') : C2.badge('coming_soon', 'warn')) + (k.is_active ? '' : ' ' + C2.badge(L('inactive', '비활성'), 'neutral')) + '</td>' +
        '<td class="small">' + esc((k.tags || []).slice(0, 4).join(', ')) + '</td><td class="nowrap small">' + esc(C2.fmtDate(k.updated_at, false)) + ' · r' + esc(k.revision_count || 0) + '</td>' +
        '<td class="nowrap"><button type="button" class="btn small" data-action="cv-kb-edit" data-id="' + esc(k.id) + '">' + ico('pencil', 13) + '</button> ' +
        '<button type="button" class="btn small" data-action="cv-kb-history" data-id="' + esc(k.id) + '">' + ico('history', 13) + '</button> ' +
        '<button type="button" class="btn small danger" data-action="cv-kb-delete" data-id="' + esc(k.id) + '">' + ico('trash-2', 13) + '</button></td></tr>';
    }).join('');
    var hist = '';
    if (cva.kbHistory && Array.isArray(cva.kbHistory.revisions)) {
      hist = '<div class="cv-kb-history" id="cv-kb-history-list"><h4>' + ico('history', 15) + ' ' + esc(L('Revision history', '변경 이력')) + ' — ' + esc(cva.kbHistory.title || '') + '</h4>' +
        (cva.kbHistory.revisions.length ? '<ul>' + cva.kbHistory.revisions.map(function (r) {
          return '<li data-revision-id="' + esc(r.id) + '"><strong>' + esc(r.change_summary) + '</strong> · ' + esc(C2.fmtDate(r.created_at)) + ' · ' + esc((r.status || '') + ' / ' + (r.locale || '')) + ' · ' + esc(r.title || '') + '</li>';
        }).join('') + '</ul>' : '<p class="muted small">' + esc(L('No revisions yet.', '아직 변경 이력이 없어요.')) + '</p>') + '</div>';
    }
    return '<div class="tab-panel cv-panel-kb" data-cv-panel="kb">' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(L('RAG-lite source of truth', 'RAG-lite의 원본')) + '</p><h2>' + esc(L('Knowledge Base', '지식베이스')) + ' <span class="muted small">(' + cva.kb.length + ')</span></h2></div>' +
        C2.badge(L('Admin-only RLS — members never read this table', '관리자 전용 RLS — 회원은 이 표를 직접 읽지 못해요'), 'info') + '</div>' +
        '<div class="cv-kb-tools"><input class="input" id="cv-kb-search" type="search" placeholder="' + esc(L('Filter entries (title, body, tag)…', '항목 필터 (제목, 본문, 태그)…')) + '" aria-label="Filter knowledge entries">' +
        '<button type="button" class="btn" data-action="cv-kb-new">' + ico('plus', 15) + '<span>' + esc(L('New entry', '새 항목')) + '</span></button></div>' +
        '<div class="table-wrap"><table class="audit-table cv-kb-table"><thead><tr><th>' + esc(L('Title', '제목')) + '</th><th>' + esc(L('Category', '카테고리')) + '</th><th>Locale</th><th>Status</th><th>Tags</th><th>' + esc(L('Updated', '수정')) + '</th><th></th></tr></thead><tbody id="cv-kb-rows">' + (rows || '<tr><td colspan="7" class="empty">No entries.</td></tr>') + '</tbody></table></div>' +
      '</div>' +
      '<form class="card form cv-kb-form" data-form="cv-kb-save" novalidate>' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Add or edit', '추가 또는 편집')) + '</p><h2 id="cv-kb-form-title">' + esc(cva.kbEdit && cva.kbEdit.id ? L('Edit knowledge entry', '지식 항목 편집') : L('New knowledge entry', '새 지식 항목')) + '</h2></div>' +
          '<input type="hidden" name="id" value="' + esc(ed.id || '') + '"></div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Title', '제목')) + '</span><input class="input" name="title" type="text" maxlength="200" required value="' + esc(ed.title || '') + '"></label>' +
          '<label class="field"><span class="label">' + esc(L('Category', '카테고리')) + '</span><input class="input" name="category" type="text" maxlength="60" value="' + esc(ed.category || 'Guides') + '"></label>' +
        '</div>' +
        '<label class="field"><span class="label">' + esc(L('Body (plain text, grounded facts only)', '본문 (일반 텍스트, 사실만)')) + '</span><textarea class="input" name="body" rows="5" maxlength="8000" required>' + esc(ed.body || '') + '</textarea></label>' +
        '<div class="field-row">' +
          '<label class="field"><span class="label">Locale</span><select class="input" name="locale"><option value="en"' + (ed.locale === 'en' ? ' selected' : '') + '>EN</option><option value="ko"' + (ed.locale === 'ko' ? ' selected' : '') + '>KO</option></select></label>' +
          '<label class="field"><span class="label">Status</span><select class="input" name="status"><option value="live"' + (ed.status === 'live' ? ' selected' : '') + '>live</option><option value="coming_soon"' + (ed.status === 'coming_soon' ? ' selected' : '') + '>coming_soon</option></select></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Tags (comma separated)', '태그 (쉼표 구분)')) + '</span><input class="input" name="tags" type="text" maxlength="500" value="' + esc(ed.tags || '') + '"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Change summary', '변경 요약')) + '</span><input class="input" name="change_summary" type="text" maxlength="200" value="' + esc(ed.change_summary || '') + '" placeholder="' + esc(L('e.g. Clarify 50 MB limit', '예: 50MB 한도 명확화')) + '"></label>' +
        '</div>' +
        '<div class="btn-row"><button class="btn primary" type="submit">' + esc(L('Save knowledge entry', '지식 항목 저장')) + '</button>' +
        '<button type="button" class="btn" data-action="cv-kb-new">' + esc(L('Clear form', '양식 비우기')) + '</button>' +
        '<span class="help">' + esc(L('Every save writes a revision snapshot automatically. Feedback is never auto-added here.', '저장할 때마다 변경 스냅샷이 자동으로 남아요. 피드백은 여기에 자동으로 추가되지 않아요.')) + '</span></div>' +
      '</form>' + hist +
    '</div>';
  }

  function feedbackHtml() {
    var f = cva.feedback || {};
    var reasons = f.reasons || {};
    var pct = (f.helpful_pct == null) ? '—' : (f.helpful_pct + '%');
    var neg = (f.recent_negative || []).map(function (x) {
      return '<article class="card cv-neg-item" data-feedback-id="' + esc(x.id) + '" data-rating="' + esc(x.rating) + '"><header class="ticket-head"><h3>' + esc(x.question) + '</h3><span class="ticket-badges">' + C2.badge(x.reason || 'none', 'warn') + '</span></header>' +
        '<p class="muted small">' + C2.timeHtml(x.created_at) + '</p><p class="pre-wrap small cv-answer-snip">' + esc(x.answer || '') + '</p></article>';
    }).join('');
    var recent = (f.recent || []).map(function (x) {
      return '<tr data-rating="' + esc(x.rating) + '"><td>' + C2.timeHtml(x.created_at) + '</td><td>' + (x.rating === 'helpful' ? C2.badge('helpful', 'ok') : C2.badge('not_helpful', 'warn')) + '</td><td>' + esc(x.reason || '—') + '</td><td>' + esc(x.question) + '</td></tr>';
    }).join('');
    return '<div class="tab-panel cv-panel-feedback" data-cv-panel="feedback">' +
      '<div class="stat-grid">' +
        statCard(L('Total answers rated', '평가된 답변'), fmtNum(f.total || 0)) +
        statCard(L('Helpful', '도움됨'), fmtNum(f.helpful || 0)) +
        statCard(L('Not helpful', '도움 안 됨'), fmtNum(f.not_helpful || 0)) +
        statCard(L('Helpful %', '도움됨 비율'), pct) +
      '</div>' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(L('Not helpful reasons', '도움 안 됨 사유')) + '</p><h2>' + esc(L('Why answers missed', '답변이 아쉬웠던 이유')) + '</h2></div>' + C2.badge(L('Never auto-added to KB', 'KB에 자동 추가 안 됨'), 'info') + '</div>' +
        '<div class="cv-reason-chips">' + ['wrong_info', 'unclear', 'off_topic', 'other', 'none'].map(function (r) {
          return '<span class="cv-reason-chip" data-reason="' + r + '"><strong>' + esc(r) + '</strong> ' + esc(fmtNum(reasons[r] || 0)) + '</span>';
        }).join('') + '</div>' +
        '<p class="muted small">' + esc(L('Feedback is stored for admin review only. To fix an answer, add or edit a Knowledge Base entry by hand.', '피드백은 관리자 검토용으로만 저장돼요. 답변을 고치려면 지식베이스 항목을 직접 추가하거나 편집하세요.')) + '</p></div>' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(L('Recent negative answers', '최근 부정 피드백')) + '</p><h2>' + esc(L('For improvement', '개선용 목록')) + ' <span class="muted small">(' + (f.recent_negative || []).length + ')</span></h2></div></div>' +
        ((f.recent_negative || []).length ? neg : '<p class="empty">' + esc(L('No negative feedback yet.', '아직 부정 피드백이 없어요.')) + '</p>') + '</div>' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(L('Latest ratings', '최근 평가')) + '</p><h2>' + esc(L('Recent feedback', '최근 피드백')) + '</h2></div></div>' +
        ((f.recent || []).length ? '<div class="table-wrap"><table class="audit-table"><thead><tr><th>' + esc(L('Time', '시각')) + '</th><th>Rating</th><th>Reason</th><th>' + esc(L('Question', '질문')) + '</th></tr></thead><tbody>' + recent + '</tbody></table></div>' : '<p class="empty">' + esc(L('No feedback yet.', '아직 피드백이 없어요.')) + '</p>') + '</div>' +
    '</div>';
  }

  function kindLabel(k) { return k === 'x_tweet' ? 'X tweet' : (k === 'blog_post' ? L('Official blog post', '공식 블로그 글') : L('Comment reply', '댓글 답글')); }
  function statusKind(s) { return s === 'published' ? 'ok' : s === 'pending_approval' ? 'warn' : s === 'approved' ? 'info' : s === 'scheduled' ? 'info' : s === 'rejected' ? 'danger' : 'neutral'; }

  function queueHtml() {
    var cards = cva.queue.map(function (d) {
      var meta = d.meta || {};
      var canApprove = d.status === 'pending_approval' || d.status === 'draft' || d.status === 'scheduled';
      var canPublish = d.status === 'approved' || d.status === 'scheduled';
      var when = d.scheduled_for ? String(d.scheduled_for).slice(0, 16) : '';
      return '<article class="card cv-draft-card" data-draft-id="' + esc(d.id) + '" data-draft-kind="' + esc(d.kind) + '" data-draft-status="' + esc(d.status) + '">' +
        '<header class="ticket-head"><h3>' + esc(kindLabel(d.kind)) + ' <span class="muted small">· ' + esc(d.source_type) + ' · ' + esc(d.locale.toUpperCase()) + '</span></h3>' +
          '<span class="ticket-badges">' + C2.badge(d.status, statusKind(d.status)) + (meta.coming_soon_guard ? ' ' + C2.badge(L('coming-soon guard', '출시 예정 가드'), 'info') : '') + (meta.test_mode === false ? '' : ' ' + C2.badge('test_mode', 'neutral')) + '</span></header>' +
        (d.title ? '<p class="cv-draft-title"><strong>' + esc(d.title) + '</strong></p>' : '') +
        '<label class="field"><span class="label">' + esc(L('Draft content (edit before approving)', '초안 내용 (승인 전 편집 가능)')) + '</span>' +
          '<textarea class="input cv-draft-content" rows="3" maxlength="5000"' + (d.status === 'published' || d.status === 'rejected' ? ' disabled' : '') + '>' + esc(d.content) + '</textarea></label>' +
        '<p class="ticket-meta">' + esc(L('Created', '생성')) + ' ' + C2.timeHtml(d.created_at) + (d.reviewed_at ? ' · ' + esc(L('reviewed', '검토')) + ' ' + C2.timeHtml(d.reviewed_at) : '') + (d.published_at ? ' · ' + esc(L('published', '게시')) + ' ' + C2.timeHtml(d.published_at) : '') + (d.admin_note ? ' · ' + esc(d.admin_note) : '') + '</p>' +
        (canApprove ? '<div class="cv-draft-controls"><label class="field cv-when-field"><span class="label">' + esc(L('Schedule for (optional, local time)', '예약 시각 (선택, 현지 시간)')) + '</span><input class="input cv-draft-when" type="datetime-local" value="' + esc(when) + '"></label>' +
          '<div class="btn-row"><button type="button" class="btn primary small" data-action="cv-draft-approve" data-id="' + esc(d.id) + '">' + ico('check', 14) + '<span>' + esc(L('Approve', '승인')) + '</span></button>' +
          '<button type="button" class="btn small danger" data-action="cv-draft-reject" data-id="' + esc(d.id) + '">' + ico('x', 14) + '<span>' + esc(L('Reject', '반려')) + '</span></button></div></div>' : '') +
        (canPublish ? '<div class="btn-row cv-publish-row"><button type="button" class="btn primary small" data-action="cv-draft-publish" data-id="' + esc(d.id) + '">' + ico('send', 14) + '<span>' + esc(L('Publish (test mode — no real X call)', '게시 (테스트 모드 — 실제 X 호출 없음)')) + '</span></button>' +
          '<span class="help">' + esc(d.kind === 'x_tweet' ? L('Records published_at with meta.test_mode=true. Never calls X.', 'published_at과 meta.test_mode=true만 기록하고 X를 호출하지 않아요.') : (d.kind === 'blog_post' ? L('Publishes to CreviBot’s Honeycomb (or schedules it).', 'CreviBot’s Honeycomb에 게시(또는 예약)해요.') : L('Posts the reply from the official @crevibot account.', '공식 @crevibot 계정으로 답글을 달아요.'))) + '</span></div>' : '') +
      '</article>';
    }).join('');

    return '<div class="tab-panel cv-panel-queue" data-cv-panel="queue">' +
      '<div class="info-box soft"><strong>' + esc(L('Approval queue — nothing auto-posts.', '승인 대기열 — 자동 게시 없음.')) + '</strong> ' + esc(L('X tweets, official blog posts and comment replies all wait here. Drafts are generated locally in test mode ($0, no network).', 'X 글, 공식 블로그 글, 댓글 답글 모두 여기서 기다려요. 초안은 테스트 모드에서 로컬로 생성돼요 ($0, 네트워크 없음).')) + '</div>' +
      '<form class="card form cv-draft-new" data-form="cv-draft-new" novalidate>' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Test-mode draft generator', '테스트 모드 초안 생성기')) + '</p><h2>' + esc(L('New AI draft for the queue', '대기열에 새 AI 초안 만들기')) + '</h2></div>' + C2.badge(L('$0 · local template', '$0 · 로컬 템플릿'), 'info') + '</div>' +
        '<div class="field-row">' +
          '<label class="field"><span class="label">' + esc(L('Type', '종류')) + '</span><select class="input" name="kind" id="cv-draft-kind"><option value="blog_post">' + esc(L('Official blog post', '공식 블로그 글')) + '</option><option value="x_tweet">X tweet</option><option value="comment_reply">' + esc(L('Comment reply (needs a comment on the official blog — use the AI reply button there)', '댓글 답글 (공식 블로그 댓글에서 AI 답글 버튼 사용)')) + '</option></select></label>' +
          '<label class="field"><span class="label">Locale</span><select class="input" name="locale" id="cv-draft-locale"><option value="en">EN</option><option value="ko">KO</option></select></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Prompt / topic (grounded facts only)', '프롬프트 / 주제 (사실만)')) + '</span><input class="input" name="prompt" id="cv-draft-prompt" type="text" maxlength="500" placeholder="' + esc(L('e.g. Bookmark folders and Photo Gallery are now available in Crevia 2.0', '예: Crevia 2.0에 북마크 폴더와 사진 갤러리가 추가됐어요')) + '"></label>' +
        '</div>' +
        '<div class="btn-row"><button class="btn primary" type="submit">' + esc(L('Generate draft into queue', '초안 생성해 대기열에 넣기')) + '</button><span class="help">' + esc(L('Coming-soon features are automatically marked “Coming soon — not yet available”.', '출시 예정 기능은 자동으로 “Coming soon — not yet available”로 표시돼요.')) + '</span></div>' +
      '</form>' +
      '<div class="cv-draft-list" id="cv-draft-list">' + (cards || '<p class="empty">' + esc(L('No drafts yet.', '아직 초안이 없어요.')) + '</p>') + '</div>' +
    '</div>';
  }

  function qaHtml() {
    var latest = cva.qa && cva.qa.length ? cva.qa[0] : null;
    if (!latest) {
      return '<div class="tab-panel cv-panel-qa" data-cv-panel="qa"><div class="card"><p class="empty">' + esc(L('No QA report yet. Run the 100-question suite against the test-mode responder and insert the report row (admin_reports).', '아직 QA 보고서가 없어요. 테스트 모드 응답자로 100문항 테스트를 실행하고 보고서 행(admin_reports)을 넣어 주세요.')) + '</p></div></div>';
    }
    var det = latest.details || {};
    var cats = det.categories || {};
    var catRows = Object.keys(cats).map(function (k) {
      var c = cats[k] || {};
      return '<tr data-qa-category="' + esc(k) + '"><td>' + esc(k) + '</td><td>' + esc(c.total || 0) + '</td><td>' + esc(c.passed || 0) + '</td><td>' + esc(c.failed || 0) + '</td><td>' + esc(c.critical_failures || 0) + '</td></tr>';
    }).join('');
    var fails = (det.failures || []).map(function (f) {
      return '<tr><td>' + esc(f.id) + '</td><td>' + esc(f.category) + '</td><td>' + esc(f.question) + '</td><td>' + esc(f.reason) + '</td></tr>';
    }).join('');
    var pass = latest.total > 0 && latest.failed === 0 && latest.critical_failures === 0;
    return '<div class="tab-panel cv-panel-qa" data-cv-panel="qa">' +
      '<div class="card cv-qa-card"><div class="card-head"><div><p class="eyebrow">' + esc(L('100-question test suite', '100문항 테스트 스위트')) + '</p><h2>' + esc(latest.title || 'QA 100') + '</h2></div>' +
        (pass ? C2.badge(L('PASS — 0 critical failures', '통과 — 치명 실패 0'), 'ok') : C2.badge(L('FAIL — needs fixes', '실패 — 수정 필요'), 'danger')) + '</div>' +
        '<div class="stat-grid">' +
          statCard(L('Total', '전체'), fmtNum(latest.total || 0)) + statCard(L('Passed', '통과'), fmtNum(latest.passed || 0)) +
          statCard(L('Failed', '실패'), fmtNum(latest.failed || 0)) + statCard(L('Critical failures', '치명 실패'), fmtNum(latest.critical_failures || 0)) +
        '</div>' +
        '<p class="muted small">' + esc(latest.summary || '') + '</p>' +
        '<p class="ticket-meta">' + esc(L('Report time', '보고 시각')) + ' ' + C2.timeHtml(latest.created_at) + ' · ' + esc(L('Gate: ai_chat_enabled stays false until a passing report AND admin approval.', '게이트: 통과한 보고서와 관리자 승인 전까지 ai_chat_enabled는 false 유지.')) + '</p>' +
        (catRows ? '<div class="table-wrap"><table class="audit-table cv-qa-cats"><thead><tr><th>' + esc(L('Category', '분류')) + '</th><th>Total</th><th>Passed</th><th>Failed</th><th>Critical</th></tr></thead><tbody>' + catRows + '</tbody></table></div>' : '') +
        (fails ? '<h3>' + esc(L('Failures', '실패 항목')) + '</h3><div class="table-wrap"><table class="audit-table"><thead><tr><th>ID</th><th>' + esc(L('Category', '분류')) + '</th><th>' + esc(L('Question', '질문')) + '</th><th>' + esc(L('Reason', '사유')) + '</th></tr></thead><tbody>' + fails + '</tbody></table></div>' : '') +
      '</div>' +
      (cva.qa.length > 1 ? '<div class="card"><h3>' + esc(L('Earlier reports', '이전 보고서')) + '</h3><ul>' + cva.qa.slice(1).map(function (r) {
        return '<li>' + esc(C2.fmtDate(r.created_at)) + ' · ' + esc(r.passed + '/' + r.total) + ' · ' + esc(r.critical_failures) + ' critical</li>';
      }).join('') + '</ul></div>' : '') +
    '</div>';
  }

  /* ---- admin actions ---- */

  async function reloadAdmin(flash) {
    cva.flash = flash || null;
    cva.kbEdit = null; cva.kbHistory = null;
    await C2.render();
  }
  C2.crevibotAdminReload = reloadAdmin;

  C2.actions['cv-kill-switch'] = async function () {
    if (!window.confirm(L('Turn OFF every CreviBot switch now? (ai_chat_enabled, official_blog_ai_enabled, x_enabled, auto_publish_x, auto_publish_blog)', '모든 CreviBot 스위치를 지금 끌까요? (ai_chat_enabled, official_blog_ai_enabled, x_enabled, auto_publish_x, auto_publish_blog)'))) return;
    var r = await st.sb.rpc('admin_ai_kill_switch');
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Kill switch pressed — every CreviBot switch is OFF', '킬 스위치 작동 — 모든 CreviBot 스위치를 껐어요'));
    await reloadAdmin({ kind: 'ok', text: L('Kill switch pressed. All CreviBot switches are OFF and the action was audited.', '킬 스위치가 작동했어요. 모든 CreviBot 스위치가 꺼졌고 감사 로그에 기록됐어요.') });
  };

  function collectForm(form, names) {
    var out = {};
    names.forEach(function (k) {
      var el = form.elements[k];
      if (!el) return;
      if (el.type === 'checkbox') out[k] = !!el.checked;
      else out[k] = String(el.value == null ? '' : el.value).trim();
    });
    return out;
  }

  C2.forms['cv-settings'] = async function (form, e, onlyFields) {
    var names = onlyFields || ['member_daily_tokens', 'official_daily_tokens', 'x_daily_tokens', 'service_daily_cost_cap_usd', 'service_monthly_cost_cap_usd', 'usd_per_1k_tokens', 'model', 'ai_chat_enabled', 'official_blog_ai_enabled', 'x_enabled', 'auto_publish_x', 'auto_publish_blog', 'x_auto_account_label', 'api_connected', 'test_mode'];
    var d = collectForm(form, names);
    var btn = form.querySelector('button[type=submit]');
    if (btn) { btn.disabled = true; }
    var r = await st.sb.rpc('admin_update_ai_settings', { p_settings: d });
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); cva.flash = { kind: 'danger', text: C2.rpcErrMsg(r.error.message || '') }; await C2.render(); return; }
    C2.toast(L('CreviBot AI settings saved', 'CreviBot AI 설정을 저장했어요'));
    await reloadAdmin({ kind: 'ok', text: L('AI settings saved and audited.', 'AI 설정을 저장하고 감사 로그에 기록했어요.') });
  };

  C2.forms['cv-persona'] = async function (form) {
    var d = collectForm(form, ['persona_name', 'persona_tone']);
    var r = await st.sb.rpc('admin_update_ai_settings', { p_settings: d });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Persona saved', '페르소나를 저장했어요'));
    await reloadAdmin({ kind: 'ok', text: L('Persona saved to the database.', '페르소나를 데이터베이스에 저장했어요.') });
  };

  C2.forms['cv-xsettings'] = async function (form) {
    var d = collectForm(form, ['x_daily_limit', 'x_enabled', 'auto_publish_x', 'x_auto_account_label', 'auto_publish_blog']);
    d.x_schedule_times = String(form.elements.x_schedule_times.value || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 6);
    var r = await st.sb.rpc('admin_update_ai_settings', { p_settings: d });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Official X settings saved (approval still required)', '공식 X 설정을 저장했어요 (승인은 여전히 필요)'));
    await reloadAdmin({ kind: 'ok', text: L('Official X settings saved. auto_publish_x stays OFF unless you switch it on.', '공식 X 설정을 저장했어요. 직접 켜지 않는 한 auto_publish_x는 꺼져 있어요.') });
  };

  /* ---- KB CRUD ---- */

  C2.actions['cv-kb-new'] = function () {
    cva.kbEdit = { id: '', title: '', body: '', category: 'Guides', locale: 'en', status: 'live', tags: '', change_summary: '' };
    cva.kbHistory = null;
    C2.setMain(cva.shellHtml());
    var t = document.getElementById('cv-kb-form-title');
    if (t) t.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  C2.actions['cv-kb-edit'] = function (el) {
    var id = el.dataset.id;
    var k = (cva.kb || []).filter(function (x) { return String(x.id) === String(id); })[0];
    if (!k) return;
    cva.kbEdit = { id: k.id, title: k.title, body: k.body, category: k.category, locale: k.locale, status: k.status, tags: (k.tags || []).join(', '), change_summary: '' };
    cva.kbHistory = null;
    C2.setMain(cva.shellHtml());
    var f = document.getElementById('cv-kb-form-title');
    if (f) f.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  C2.actions['cv-kb-history'] = async function (el) {
    var id = el.dataset.id;
    var k = (cva.kb || []).filter(function (x) { return String(x.id) === String(id); })[0];
    var r = await st.sb.rpc('admin_kb_revisions', { p_kb_id: id });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    cva.kbHistory = { id: id, title: k ? k.title : '', revisions: Array.isArray(r.data) ? r.data : [] };
    C2.setMain(cva.shellHtml());
    var h = document.getElementById('cv-kb-history-list');
    if (h) h.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  C2.actions['cv-kb-delete'] = async function (el) {
    var id = el.dataset.id;
    if (!window.confirm(L('Delete this knowledge entry? Revision snapshots are kept.', '이 지식 항목을 삭제할까요? 변경 스냅샷은 보관돼요.'))) return;
    var r = await st.sb.rpc('delete_kb_entry', { p_id: id });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Knowledge entry deleted', '지식 항목을 삭제했어요'));
    await reloadAdmin({ kind: 'ok', text: L('Knowledge entry deleted — the revision snapshot is kept.', '지식 항목을 삭제했어요 — 변경 스냅샷은 남아 있어요.') });
  };

  C2.forms['cv-kb-save'] = async function (form) {
    var id = String(form.elements.id.value || '').trim();
    var title = String(form.elements.title.value || '').trim();
    var body = String(form.elements.body.value || '').trim();
    var category = String(form.elements.category.value || 'Guides').trim() || 'Guides';
    var locale = form.elements.locale.value === 'ko' ? 'ko' : 'en';
    var status = form.elements.status.value === 'coming_soon' ? 'coming_soon' : 'live';
    var tags = String(form.elements.tags.value || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 30);
    var summary = String(form.elements.change_summary.value || '').trim();
    if (title.length < 1 || body.length < 1) { C2.toast(L('Title and body are required.', '제목과 본문은 필수예요.'), 'danger'); return; }
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r;
    if (id) {
      r = await st.sb.rpc('update_kb_entry', {
        p_id: id, p_title: title, p_body: body, p_category: category, p_locale: locale, p_status: status,
        p_tags: tags, p_is_active: true, p_change_summary: summary || 'updated via admin console'
      });
    } else {
      r = await st.sb.rpc('create_kb_entry', {
        p_title: title, p_body: body, p_category: category, p_locale: locale, p_status: status,
        p_tags: tags, p_change_summary: summary || 'created via admin console'
      });
    }
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); cva.flash = { kind: 'danger', text: C2.rpcErrMsg(r.error.message || '') }; C2.setMain(cva.shellHtml()); return; }
    C2.toast(id ? L('Knowledge entry updated', '지식 항목을 수정했어요') : L('Knowledge entry created', '지식 항목을 만들었어요'));
    await reloadAdmin({ kind: 'ok', text: id ? L('Knowledge entry updated — revision recorded.', '지식 항목을 수정했어요 — 변경 이력이 기록됐어요.') : L('Knowledge entry created — revision recorded.', '지식 항목을 만들었어요 — 변경 이력이 기록됐어요.') });
  };

  C2.actions['cv-kb-filter'] = function (el) {
    var q = String(el.value || '').toLowerCase().trim();
    Array.prototype.forEach.call(document.querySelectorAll('#cv-kb-rows .cv-kb-row'), function (tr) {
      tr.style.display = (!q || tr.innerText.toLowerCase().indexOf(q) >= 0) ? '' : 'none';
    });
  };
  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'cv-kb-search') C2.actions['cv-kb-filter'](e.target);
  });

  /* ---- Content queue actions ---- */

  C2.forms['cv-draft-new'] = async function (form) {
    var kind = form.elements.kind.value;
    var prompt = String(form.elements.prompt.value || '').trim();
    var locale = form.elements.locale.value === 'ko' ? 'ko' : 'en';
    if (kind === 'comment_reply') { C2.toast(L('Use the “AI reply draft” button on a comment on CreviBot’s Honeycomb.', 'CreviBot’s Honeycomb 댓글의 “AI 답글 초안” 버튼을 사용하세요.'), 'danger'); return; }
    if (!prompt) { C2.toast(L('Please type a prompt / topic.', '프롬프트나 주제를 입력해 주세요.'), 'danger'); return; }
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.rpc('generate_sns_draft', { p_kind: kind, p_prompt: prompt, p_locale: locale, p_source_type: 'manual', p_source_comment_id: null });
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var d = r.data || {};
    if (d.status !== 'draft_created') { C2.toast(L('Draft not created: ', '초안을 만들지 못했어요: ') + (d.status || 'unknown'), 'danger'); return; }
    C2.toast(L('Draft created and waiting for admin approval', '초안이 만들어졌고 관리자 승인을 기다려요'));
    await reloadAdmin({ kind: 'ok', text: L('Test-mode draft created — pending admin approval. Nothing was posted.', '테스트 모드 초안을 만들었어요 — 관리자 승인 대기 중이며 아무것도 게시되지 않았어요.') });
  };

  function draftCard(id) {
    return document.querySelector('.cv-draft-card[data-draft-id="' + id + '"]');
  }

  C2.actions['cv-draft-approve'] = async function (el) {
    var id = el.dataset.id;
    var card = draftCard(id);
    var ta = card ? card.querySelector('.cv-draft-content') : null;
    var when = card ? card.querySelector('.cv-draft-when') : null;
    var edited = ta ? String(ta.value || '').trim() : '';
    var schedIso = null;
    if (when && when.value) {
      var dt = new Date(when.value);
      if (!isNaN(dt.getTime())) schedIso = dt.toISOString();
    }
    var r = await st.sb.rpc('admin_review_sns_draft', {
      p_draft_id: id, p_decision: 'approve',
      p_edited_content: edited || null, p_admin_note: null, p_schedule_for: schedIso
    });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var stt = (r.data && r.data.status) || 'approved';
    C2.toast(stt === 'scheduled' ? L('Approved and scheduled', '승인 및 예약됨') : L('Draft approved — ready to publish in test mode', '승인됨 — 테스트 모드로 게시할 수 있어요'));
    await reloadAdmin({ kind: 'ok', text: stt === 'scheduled' ? L('Draft approved and scheduled. Publish it in test mode when it is due.', '초안을 승인하고 예약했어요. 시각이 되면 테스트 모드로 게시하세요.') : L('Draft approved. Press Publish to finish (test mode).', '초안을 승인했어요. 게시를 눌러 마무리하세요 (테스트 모드).') });
  };

  C2.actions['cv-draft-reject'] = async function (el) {
    var id = el.dataset.id;
    var r = await st.sb.rpc('admin_review_sns_draft', { p_draft_id: id, p_decision: 'reject', p_edited_content: null, p_admin_note: 'rejected in admin console', p_schedule_for: null });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Draft rejected', '초안을 반려했어요'));
    await reloadAdmin({ kind: 'ok', text: L('Draft rejected — nothing was posted.', '초안을 반려했어요 — 아무것도 게시되지 않았어요.') });
  };

  C2.actions['cv-draft-publish'] = async function (el) {
    var id = el.dataset.id;
    var r = await st.sb.rpc('admin_publish_sns_draft', { p_draft_id: id });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var d = r.data || {};
    var msg = d.status === 'scheduled' ? L('Scheduled — the official post will publish at its scheduled time.', '예약됨 — 예약 시각에 공식 글이 게시돼요.')
      : (d.kind === 'x_tweet' ? L('Published in test mode (published_at recorded, meta.test_mode=true). No real X call was made.', '테스트 모드로 게시 기록했어요 (published_at 기록, meta.test_mode=true). 실제 X 호출은 없었어요.')
        : d.kind === 'blog_post' ? L('Published to CreviBot’s Honeycomb.', 'CreviBot’s Honeycomb에 게시했어요.') : L('Official reply posted.', '공식 답글을 달았어요.'));
    C2.toast(msg);
    cva.flash = { kind: 'ok', text: msg };
    await C2.render();
  };

  /* ---- global helper for gate totals (footer/other modules) — none needed ---- */
})();
