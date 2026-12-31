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
  function t(key, fallback, vars) { return window.C2_I18N ? window.C2_I18N.t(key, fallback, vars) : (fallback != null ? fallback : key); }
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

  /* Official / verified account badge — shared helper in core.js (C2.officialBadge). */
  function officialBadge(extraClass) {
    if (C2.officialBadge) return C2.officialBadge(extraClass);
    return '<span class="official-badge' + (extraClass ? ' ' + esc(extraClass) : '') + '" data-official-badge="1">' + esc(L('Official', 'Official')) + '</span>';
  }

  /* ===========================================================================
   * 1. CreviBot SHEET (chat + usage gauge + FAQ & guide + contact)
   * ========================================================================= */

  var cv = C2.crevibot = {
    tab: 'chat',
    mode: 'support',     // 'support' (KB-grounded) | 'casual' (friendly honeybee sample)
    messages: [],        // {role:'user'|'bot', text, status, kb_titles, kb_ids, mode, sample, idx, feedback:{rating,reason,saved}}
    usage: null,
    usageLoading: false,
    sending: false,
    error: null,
    loadedFor: null,
    ad: { open: false, loading: false, busy: false, key: null, expiresAt: null, error: null, message: null, outcome: null },
    mem: { loadedFor: null, loading: false, enabled: false, memories: [], editingId: null, error: null },
    art: { loadedFor: null, loading: false, category: 'flower_garden', suggestions: [], error: null }
  };

  var CV_TABS = ['chat', 'memory', 'art', 'usage', 'faq'];
  var MEM_CATS = [['general', 'General', '일반'], ['preference', 'Preference', '취향'], ['profile', 'Profile', '프로필'], ['goal', 'Goal', '목표'], ['other', 'Other', '기타']];
  var ART_CATS = [['flower_garden', 'Flower garden', '꽃밭'], ['beehive', 'Beehive', '벌집'], ['travel', 'Travel', '여행'], ['season', 'Season', '계절'], ['festival', 'Festival', '축제'], ['other', 'Other', '기타']];

  function catLabel(list, key) {
    for (var i = 0; i < list.length; i++) if (list[i][0] === key) return isKo() ? list[i][2] : list[i][1];
    return key || '';
  }

  function resetCv() {
    cv.tab = 'chat'; cv.mode = 'support'; cv.messages = []; cv.usage = null; cv.usageLoading = false;
    cv.sending = false; cv.error = null; cv.loadedFor = null;
    cv.ad = { open: false, loading: false, busy: false, key: null, expiresAt: null, error: null, message: null, outcome: null };
    cv.mem = { loadedFor: null, loading: false, enabled: false, memories: [], editingId: null, error: null };
    cv.art = { loadedFor: null, loading: false, category: 'flower_garden', suggestions: [], error: null };
  }
  C2.crevibotReset = resetCv;

  /* ---- resident data loaders (real DB tables, own-row RLS) ---- */

  async function loadMemory(force) {
    var m = cv.mem;
    if (!st.sb || !st.session || !st.user) { return; }
    if (m.loading) return;
    if (!force && m.loadedFor === st.user.id) return;
    m.loading = true; m.error = null;
    try {
      var pr = await st.sb.from('crevibot_memory_prefs').select('enabled').eq('user_id', st.user.id).maybeSingle();
      if (pr.error) throw pr.error;
      var mr = await st.sb.from('crevibot_member_memories').select('id,memory_text,category,created_at,updated_at').eq('user_id', st.user.id).order('updated_at', { ascending: false });
      if (mr.error) throw mr.error;
      cv.mem.enabled = !!(pr.data && pr.data.enabled);
      cv.mem.memories = Array.isArray(mr.data) ? mr.data : [];
      cv.mem.loadedFor = st.user.id;
      cv.mem.editingId = null;
    } catch (e) {
      cv.mem.error = C2.rpcErrMsg((e && e.message) || '') || L('Could not load your memories. Please try again.', '기억을 불러오지 못했어요. 다시 시도해 주세요.');
    }
    cv.mem.loading = false;
  }

  async function loadArt(force) {
    var a = cv.art;
    if (!st.sb || !st.session || !st.user) { return; }
    if (a.loading) return;
    if (!force && a.loadedFor === st.user.id) return;
    a.loading = true; a.error = null;
    try {
      var r = await st.sb.from('crevibot_image_topic_suggestions').select('id,topic,category,status,created_at').eq('user_id', st.user.id).order('created_at', { ascending: false });
      if (r.error) throw r.error;
      a.suggestions = Array.isArray(r.data) ? r.data : [];
      a.loadedFor = st.user.id;
    } catch (e) {
      a.error = C2.rpcErrMsg((e && e.message) || '') || L('Could not load your art ideas. Please try again.', '그림 주제를 불러오지 못했어요. 다시 시도해 주세요.');
    }
    a.loading = false;
  }

  async function refreshUsage(force) {
    if (!st.sb || !st.session || !st.user) { cv.usage = null; return null; }
    if (cv.usageLoading) return cv.usage;
    cv.usageLoading = true;
    try {
      // Combined CreviBot + Guardian member pool + today's rewarded-ad bonus + grant counters.
      var r = await st.sb.rpc('get_my_ai_usage_with_recovery');
      if (r.error) {
        // Graceful fallback if the 015 migration is not applied on this project yet.
        var r2 = await st.sb.rpc('get_my_ai_usage');
        if (!r2.error && r2.data) cv.usage = r2.data;
      } else if (r.data) cv.usage = r.data;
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
    var bonus = Number(u.bonus_tokens_today || 0);
    var base = Number(u.base_daily_limit != null ? u.base_daily_limit : limit);
    return '<div class="cv-gauge" data-cv-gauge="1" data-cv-used="' + used + '" data-cv-limit="' + limit + '" data-cv-base="' + base + '" data-cv-bonus="' + bonus + '">' +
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
      (bonus > 0 ? '<div class="cv-gauge-bonus" data-cv-gauge-bonus="' + bonus + '">' + ico('circle-check', 13) + '<span>' + esc(t('rewarded.bonusIncluded', L("Includes today's rewarded bonus +{tokens} tokens", '오늘 보상 보너스 +{tokens} 토큰 포함'), { tokens: fmtNum(bonus) })) + ' <span class="muted">(' + esc(L('base', '기본')) + ' ' + esc(fmtNum(base)) + ')</span></span></div>' : '') +
      '<p class="cv-gauge-reset">' + ico('clock', 14) + '<span id="cv-reset" data-reset-utc="' + esc(u.resets_at_utc || '') + '">' +
        esc(L('Resets at ', '초기화: ')) + esc(localReset(u.resets_at_utc)) + ' (' + esc(L('your local time', '내 기기 시간')) + ') · ' + esc(t('rewarded.commonPool', L('CreviBot · Guardian common daily limit', 'CreviBot · Guardian 공통 일일 한도'))) + '</span></p>' +
    '</div>';
  }

  /* ---- Rewarded ad usage recovery (MOCK test mode only — see 015 migration) ----
   * Separate from banner ads (js/ads.js / platform_settings.ads_*). Real ad
   * serving stays OFF until approved; the player is an honest test simulation. */

  function rewardedPct(u) { return Number(u && u.recovery_pct != null ? u.recovery_pct : 50); }
  function rewardedAvailable(u) {
    if (!u) return false;
    if (typeof u.rewarded_ads_available === 'boolean') return u.rewarded_ads_available;
    if (typeof u.rewarded_ads_mock_enabled === 'boolean' || typeof u.rewarded_ads_enabled === 'boolean') {
      return !!(u.rewarded_ads_mock_enabled || (u.rewarded_ads_enabled && u.rewarded_ad_provider === 'gam'));
    }
    return false; // old usage RPC (no recovery fields) → hide the box entirely
  }

  function rewardedBoxHtml(u, big) {
    if (!rewardedAvailable(u)) return '';
    var pct = rewardedPct(u);
    var used = Number(u.grants_used_today || 0), max = Number(u.grants_max_today != null ? u.grants_max_today : 1);
    var remaining = Math.max(0, max - used);
    var can = !!u.can_watch_ad;
    var done = max > 0 && used >= max;
    var next = Number(u.next_grant_tokens != null ? u.next_grant_tokens : Math.floor(Number(u.base_daily_limit || 0) * pct / 100));
    var btn;
    if (done) {
      btn = '<button type="button" class="btn cv-ad-btn is-done" disabled data-cv-ad-btn="done">' + ico('circle-check', 16) + '<span>' + esc(t('rewarded.done', L('Recovered today', '오늘 회복 완료'))) + '</span></button>';
    } else if (can) {
      btn = '<button type="button" class="btn primary cv-ad-btn" data-action="cv-ad-open" data-cv-ad-open="1">' + ico('play', 16) + '<span>' + esc(t('rewarded.watch', L('Watch ad to recover {pct}%', '광고 보고 사용량 {pct}% 회복'), { pct: pct })) + '</span></button>';
    } else {
      var why = u.cost_cap_blocked ? L('Paused — service cost cap reached', '일시 중지 — 서비스 비용 상한 도달')
        : (max <= 0 ? L('Rewarded ad recovery is switched off', '보상형 광고 회복이 꺼져 있어요') : L('Rewarded ad recovery is unavailable right now', '지금은 보상형 광고 회복을 사용할 수 없어요'));
      btn = '<button type="button" class="btn cv-ad-btn" disabled data-cv-ad-btn="off">' + ico('play', 16) + '<span>' + esc(why) + '</span></button>';
    }
    var bonus = Number(u.bonus_tokens_today || 0);
    return '<div class="cv-ad-box' + (big ? ' cv-ad-box-big' : '') + '" data-cv-ad-box="1" data-cv-ad-can="' + (can ? '1' : '0') + '" data-cv-ad-used="' + used + '" data-cv-ad-max="' + max + '" data-cv-ad-pct="' + pct + '">' +
      '<div class="cv-ad-head"><span class="cv-ad-title">' + ico('play', 14) + '<span>' + esc(t('rewarded.title', L('Rewarded ad · usage recovery', '보상형 광고 · 사용량 회복'))) + '</span></span>' +
        '<span class="cv-ad-gain" data-cv-ad-gain="' + next + '">+' + esc(fmtNum(next)) + ' ' + esc(L('tokens', '토큰')) + ' (' + esc(pct) + '%)</span></div>' +
      btn +
      '<div class="cv-ad-meta"><span class="cv-ad-count" data-cv-ad-count="' + remaining + '">' + esc(t('rewarded.watchRemaining', L('{remaining}/{max} left today', '오늘 {remaining}/{max}회 남음'), { remaining: remaining, max: max })) + '</span>' +
        '<span class="cv-ad-honest" data-cv-ad-honest="1">' + ico('info', 12) + '<span>' + esc(t('rewarded.mockNote', L('Test mock ad · $0 real revenue · no real ad is served', '테스트용 모의 광고 · 실제 수익 $0 · 실제 광고 송출 없음'))) + '</span></span></div>' +
      (bonus > 0 ? '<p class="cv-ad-bonus" data-cv-ad-bonus="' + bonus + '">' + esc(t('rewarded.bonusIncluded', L("Includes today's rewarded bonus +{tokens} tokens", '오늘 보상 보너스 +{tokens} 토큰 포함'), { tokens: fmtNum(bonus) })) + '</p>' : '') +
      '</div>';
  }

  function adModalHtml() {
    if (!cv.ad.open) return '';
    var u = cv.usage || {};
    var pct = rewardedPct(u);
    var next = Number(u.next_grant_tokens != null ? u.next_grant_tokens : 0);
    var busy = cv.ad.busy;
    var noFill = cv.ad.outcome === 'no_fill';
    var rewardLine = isKo()
      ? '보상 획득 시: +' + fmtNum(next) + ' 토큰 (기본 일일 한도의 ' + pct + '%). ' + t('rewarded.claimNote', '서버 확인: 1회용 키 · 하루 1회 · DB 유니크 제약 — 새로고침·여러 기기로 같은 보상을 두 번 받을 수 없어요.')
      : 'Reward on Earned: +' + fmtNum(next) + ' tokens (' + pct + '% of the base daily limit). ' + t('rewarded.claimNote', 'Server checks: one-time key, one grant per day, unique DB constraint — refresh or multiple devices cannot double-grant.');
    return '<div class="cv-admodal-backdrop" data-action="cv-ad-close" aria-hidden="true"></div>' +
      '<section class="cv-admodal" role="dialog" aria-modal="true" aria-labelledby="cv-admodal-title" data-cv-ad-modal="1" data-cv-ad-outcome="' + esc(cv.ad.outcome || '') + '" data-cv-ad-busy="' + (busy ? '1' : '0') + '">' +
        '<header class="cv-admodal-head"><div><p class="eyebrow">' + esc(L('Test mode · $0', '테스트 모드 · $0')) + '</p><h3 id="cv-admodal-title">' + esc(t('rewarded.modalTitle', L('Mock Rewarded Ad (test)', '모의 광고 플레이어 (테스트)'))) + '</h3></div>' +
          '<button type="button" class="icon-btn cv-admodal-x" data-action="cv-ad-close" aria-label="' + esc(C2.t('common.close')) + '">' + ico('x', 18) + '</button></header>' +
        '<div class="cv-admodal-body">' +
          '<div class="cv-admodal-honest" data-cv-ad-modal-honest="1">' + ico('info', 16) + '<span>' + esc(t('rewarded.modalHonest', L('This is a test simulation. No real ad is served and real ad revenue is $0. Real rewarded ads (Google Ad Manager) will be switched on only after separate approval.', '테스트용 시뮬레이션이에요. 실제 광고는 송출되지 않고 실제 광고 수익도 $0이에요. 실제 보상형 광고(Google Ad Manager)는 별도 승인 이후에만 켜져요.'))) + '</span></div>' +
          '<div class="cv-admock" aria-hidden="true" data-cv-ad-mock="1">' +
            '<span class="cv-admock-tag">' + esc(L('MOCK AD · TEST ONLY', '모의 광고 · 테스트 전용')) + '</span>' +
            '<div class="cv-admock-art">' + ico('play', 34) + '</div>' +
            '<p class="cv-admock-title">' + esc(L('Mock Rewarded Ad', '모의 보상형 광고')) + '</p>' +
            '<p class="cv-admock-copy">' + esc(L('No network request · no real advertiser · revenue $0.00', '네트워크 요청 없음 · 실제 광고주 없음 · 수익 $0.00')) + '</p>' +
          '</div>' +
          (cv.ad.loading ? '<div class="cv-admodal-msg" data-cv-ad-modal-msg="loading" role="status">' + ico('hourglass', 16) + '<span>' + esc(L('Preparing a one-time ad session…', '1회용 광고 세션을 준비하는 중…')) + '</span></div>' : '') +
          (cv.ad.message ? '<div class="cv-admodal-msg" data-cv-ad-modal-msg="' + esc(cv.ad.outcome || 'info') + '" role="status">' + ico(normalizeMsgIcon(cv.ad.outcome), 16) + '<span>' + esc(cv.ad.message) + '</span></div>' : '') +
          (cv.ad.error ? C2.alertHtml('danger', cv.ad.error) : '') +
          (cv.ad.loading || noFill ? '' :
          '<p class="cv-admodal-q">' + esc(L('Choose the simulated outcome (test buttons):', '광고 결과를 시뮬레이션해 보세요 (테스트 버튼):')) + '</p>' +
          '<div class="cv-admodal-btns">' +
            '<button type="button" class="btn primary cv-ad-outcome-btn" data-action="cv-ad-outcome" data-outcome="earned" data-cv-ad-outcome-btn="earned"' + (busy ? ' disabled' : '') + '>' + ico('circle-check', 16) + '<span>' + esc(t('rewarded.btnEarned', L('Reward earned (Earned)', '보상 획득 완료 (Earned)'))) + '</span></button>' +
            '<button type="button" class="btn cv-ad-outcome-btn" data-action="cv-ad-outcome" data-outcome="closed_early" data-cv-ad-outcome-btn="closed_early"' + (busy ? ' disabled' : '') + '>' + ico('x', 16) + '<span>' + esc(t('rewarded.btnClosed', L('Close early (no reward)', '중도 닫기 (미획득)'))) + '</span></button>' +
            '<button type="button" class="btn cv-ad-outcome-btn" data-action="cv-ad-outcome" data-outcome="no_fill" data-cv-ad-outcome-btn="no_fill"' + (busy ? ' disabled' : '') + '>' + ico('ban', 16) + '<span>' + esc(t('rewarded.btnNoFill', L('No ad available (No-fill)', '광고 없음 (No-fill)'))) + '</span></button>' +
          '</div>') +
          (noFill ? '<div class="btn-row cv-admodal-retry"><button type="button" class="btn small" data-action="cv-ad-open" data-cv-ad-retry="1">' + ico('refresh-cw', 14) + '<span>' + esc(L('Try again', '다시 시도')) + '</span></button><button type="button" class="btn small" data-action="cv-ad-close">' + esc(C2.t('common.close')) + '</button></div>' : '') +
          '<p class="cv-admodal-note">' + esc(rewardLine) + '</p>' +
        '</div>' +
      '</section>';
  }

  function normalizeMsgIcon(outcome) {
    if (outcome === 'granted') return 'circle-check';
    if (outcome === 'closed_early' || outcome === 'aborted') return 'triangle-alert';
    if (outcome === 'no_fill' || outcome === 'limit_reached') return 'ban';
    return 'info';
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

  function modeSegmentHtml() {
    var modes = [
      ['support', 'message-circle', L('Support', '고객센터'), L('Knowledge Base answers', '지식베이스 답변')],
      ['casual', 'heart', L('Casual', '일상 대화'), L('Friendly sample chat', '친근한 샘플 대화')]
    ];
    return '<div class="cv-modes" role="tablist" aria-label="' + esc(L('CreviBot mode', 'CreviBot 모드')) + '" data-cv-modes="1">' +
      modes.map(function (m) {
        var on = cv.mode === m[0];
        return '<button type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" class="cv-mode' + (on ? ' active' : '') + '" id="cv-mode-' + m[0] + '" data-action="cv-mode" data-mode="' + m[0] + '" data-cv-mode="' + m[0] + '">' +
          ico(m[1], 15) + '<span class="cv-mode-txt"><strong>' + esc(m[2]) + '</strong><small>' + esc(m[3]) + '</small></span></button>';
      }).join('') + '</div>';
  }

  function chatPanelHtml() {
    var u = cv.usage || {};
    var signedIn = !!st.session;
    var enabled = !!(u.ai_chat_enabled);
    var testMode = u.is_test_mode !== false;
    var canChat = enabled || testMode;
    var exhausted = enabled && (Number(u.percent || 0) >= 100 || Number(u.used_tokens || 0) >= Number(u.limit_tokens || 1));
    var html = '<div class="cv-panel cv-panel-chat" data-cv-panel="chat" data-cv-chat-mode="' + esc(cv.mode) + '">';
    if (testMode) {
      html += '<div class="cv-test-banner" id="cv-test-banner" role="note">' + ico('info', 16) + '<span>' +
        esc(L('Test mode — no paid AI or image generation API is connected. Support mode answers come only from Crevia’s public Knowledge Base; Casual mode replies are friendly honey-bee sample responses.', '테스트 모드 — 유료 AI·이미지 생성 API는 아직 연결되지 않았어요. 고객센터 모드는 Crevia 공개 지식베이스 내용만으로, 일상 대화 모드는 친근한 꿀벌 샘플 응답으로 답해요.')) + '</span></div>';
    }
    html += modeSegmentHtml();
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
    if (!canChat) {
      html += '<div class="cv-notlaunched" id="cv-notlaunched" role="status">' + ico('hourglass', 18) + '<div><strong>' +
        esc(L('Coming soon — AI chat is not launched yet', '출시 예정 — AI 채팅은 아직 출시되지 않았어요')) + '</strong><p class="muted small">' +
        esc(L('CreviBot is not publicly switched on. The FAQ, Quick Guide and Contact Support below stay available.', 'CreviBot AI 채팅은 아직 공개되지 않았어요. 아래 자주 묻는 질문과 빠른 안내, 고객센터는 계속 이용할 수 있어요.')) + '</p></div></div>';
      html += warningBanner(u.warning || null, false);
      html += usageMiniHtml(u);
      html += rewardedBoxHtml(u, false);
      html += faqPanelHtml() + '</div>';
      return html;
    }
    if (enabled && !testMode) html += warningBanner(u.warning || null, true);
    html += usageMiniHtml(u);
    html += rewardedBoxHtml(u, false);
    html += '<div class="cv-messages" id="cv-messages" aria-live="polite">';
    if (!cv.messages.length) {
      html += '<div class="cv-empty">' + ico('bot', 22) + '<p>' + esc(cv.mode === 'casual'
        ? L('Just say hi! In Casual mode CreviBot replies with friendly honey-bee sample answers (test mode).', '인사해 보세요! 일상 대화 모드에서는 CreviBot이 친근한 꿀벌 샘플 응답으로 답해요 (테스트 모드).')
        : L('Ask about Crevia — features, posts, friends, bookmarks, export, flags, CreviBot’s profile and more. Features that are not live are answered honestly with “Coming soon — not yet available”.', 'Crevia 기능, 글쓰기, 친구, 북마크, 내보내기, 국가 국기, CreviBot 프로필 등을 물어보세요. 아직 없는 기능은 “출시 예정 — 아직 사용할 수 없어요”라고 솔직하게 답해요.')) + '</p></div>';
    }
    cv.messages.forEach(function (m, idx) {
      if (m.role === 'user') {
        html += '<div class="cv-msg cv-msg-user" data-cv-msg="' + idx + '"><div class="cv-bubble user">' + esc(m.text) + '</div></div>';
      } else {
        var modeChip = m.mode === 'casual'
          ? '<span class="cv-msg-chip cv-chip-casual" data-cv-msg-mode="casual">' + ico('heart', 12) + '<span>' + esc(L('Casual sample', '일상 샘플')) + '</span></span>'
          : (m.mode === 'support' ? '<span class="cv-msg-chip cv-chip-support" data-cv-msg-mode="support">' + ico('message-circle', 12) + '<span>' + esc(L('Knowledge Base', '지식베이스')) + '</span></span>' : '');
        if (m.reasoning && m.reasoning.engine) {
          modeChip += '<span class="cv-msg-chip cv-chip-reason" data-cv-reasoning="1">' + ico('shield-check', 12) + '<span>' + esc(L('CreviBot Reasoning Engine', 'CreviBot 추론 엔진')) + '</span></span>';
        }
        html += '<div class="cv-msg cv-msg-bot cv-status-' + esc(m.status || 'answered') + '" data-cv-msg="' + idx + '" data-cv-status="' + esc(m.status || '') + '">' +
          '<div class="cv-bubble bot">' + (modeChip ? '<div class="cv-msg-chips">' + modeChip + '</div>' : '') + '<div class="cv-bot-text pre-wrap">' + esc(m.text || '') + '</div>';
        if (m.reasoning && m.reasoning.engine) {
          var rzm = m.reasoning;
          var tnames = (rzm.tools_used || []).map(function (t) { var lb = CV_TOOL_LABELS[t]; return lb ? L(lb[0], lb[1]) : t; });
          html += '<div class="cv-reason-detail" data-cv-reason-detail="1">' +
            '<span class="cv-reason-tag" data-cv-complexity="' + esc(rzm.complexity || '') + '">' + esc(L('Complexity', '복잡도') + ': ' + (rzm.complexity || '-')) + '</span>' +
            (tnames.length ? '<span class="cv-reason-tag" data-cv-tools="' + esc((rzm.tools_used || []).join(',')) + '">' + esc(L('Tools', '도구') + ': ' + tnames.join(', ')) + '</span>' : '') +
            (rzm.premise_flagged ? '<span class="cv-reason-tag cv-reason-premise" data-cv-premise="1">' + esc(L('Premise check — corrected', '전제 검증 — 정정')) + '</span>' : '') +
            '<span class="cv-reason-tag ' + (rzm.verified ? 'cv-reason-ok' : '') + '" data-cv-verified="' + (rzm.verified ? '1' : '0') + '">' + esc(rzm.verified ? L('Verified', '검증 통과') : L('Uncertain', '불확실')) + '</span>' +
            (rzm.retries ? '<span class="cv-reason-tag" data-cv-retries="' + esc(rzm.retries) + '">' + esc(L('Retry', '재분석') + ' ' + rzm.retries) + '</span>' : '') +
            (rzm.cached ? '<span class="cv-reason-tag" data-cv-cached="1">' + esc(L('Cached', '캐시')) + '</span>' : '') +
            '<span class="cv-reason-cost muted small" data-cv-cost="0">' + esc((rzm.elapsed_ms != null ? rzm.elapsed_ms + 'ms · ' : '') + '$0 · ' + L('test mode', '테스트 모드')) + '</span>' +
            '</div>';
        }
        if (m.reasoning && m.reasoning.sources && m.reasoning.sources.length) {
          html += '<div class="cv-sources cv-sources-dated" data-cv-sources="1">' + ico('bookmark', 13) + m.reasoning.sources.map(function (so) {
            var dt = so.updated_at ? String(so.updated_at).slice(0, 10) : '';
            return '<span class="cv-source-chip" data-cv-source-slug="' + esc(so.slug || '') + '" data-cv-lifecycle="' + esc(so.lifecycle_status || '') + '">' + esc(so.title || '') +
              (dt ? ' <span class="cv-source-date muted">· ' + esc(dt) + '</span>' : '') + '</span>';
          }).join('') + '</div>';
        } else if (m.kb_titles && m.kb_titles.length) {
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
        '<input class="input" id="cv-input" name="message" type="text" maxlength="1000" autocomplete="off" placeholder="' + esc(cv.mode === 'casual'
          ? L('Say hi to CreviBot — casual everyday chat', 'CreviBot에게 인사해 보세요 — 가벼운 일상 대화')
          : L('Ask about Crevia (e.g. How do I schedule a post?)', 'Crevia에 대해 물어보세요 (예: 예약 발행은 어떻게 하나요?)')) + '"' + (cv.sending ? ' disabled' : '') + '>' +
        '<button type="submit" class="btn primary cv-send-btn" id="cv-send"' + (cv.sending ? ' disabled' : '') + ' aria-label="' + esc(L('Send', '보내기')) + '">' + ico('send', 18) + '</button>' +
      '</form>';
    }
    if (cv.error) html += C2.alertHtml('danger', cv.error);
    html += '<p class="cv-chat-note muted small">' + esc(testMode
      ? L('Test mode · $0 · no personal data is sent to any AI. CreviBot is an AI-operated character — it does not have real feelings or self-awareness, and treats everyone fairly regardless of political views or nationality.', '테스트 모드 · $0 · 어떤 AI에도 개인정보를 보내지 않아요. CreviBot은 AI가 운영하는 캐릭터로 실제 감정이나 자아는 없으며, 정치 성향·국적과 관계없이 모두를 공정하게 대해요.')
      : L('Server-side daily limit · resets at midnight UTC · no personal data is sent to any AI. CreviBot treats everyone fairly regardless of political views or nationality.', '서버 기준 일일 한도 · UTC 자정 초기화 · 어떤 AI에도 개인정보를 보내지 않아요. CreviBot은 정치 성향·국적과 관계없이 모두를 공정하게 대해요.')) + '</p>';
    html += '</div>';
    return html;
  }

  function memoryPanelHtml() {
    if (!st.session) {
      return '<div class="cv-panel cv-panel-memory" data-cv-panel="memory"><div class="info-box soft">' + ico('lock', 16) + '<span>' + esc(L('Sign in to manage your CreviBot memories. Memory is opt-in and private to you — view, edit and delete anytime.', '로그인하면 CreviBot 기억을 관리할 수 있어요. 기억은 동의 기반이며 본인만 볼 수 있고 언제든 열람·수정·삭제할 수 있어요.')) + '</span>' +
        '<div class="btn-row"><a class="btn primary small" href="#/signin" data-action="crevibot-close">' + esc(L('Sign in', '로그인')) + '</a></div></div></div>';
    }
    var m = cv.mem;
    if (m.loading && m.loadedFor !== st.user.id) {
      return '<div class="cv-panel cv-panel-memory" data-cv-panel="memory"><p class="muted">' + esc(L('Loading your memory settings…', '기억 설정을 불러오는 중…')) + '</p></div>';
    }
    var html = '<div class="cv-panel cv-panel-memory" data-cv-panel="memory" data-cv-memory="' + (m.enabled ? 'on' : 'off') + '">';
    html += '<div class="cv-consent card-soft">' +
      '<div class="cv-consent-main"><strong>' + ico('heart', 16) + ' ' + esc(L('CreviBot memory', 'CreviBot 기억')) + '</strong>' +
      '<p class="muted small">' + esc(L('OFF by default. When ON, only memories you add here are saved. CreviBot never reads your private posts or messages, and other members or admins cannot read your memories.', '기본값은 꺼짐이에요. 켜면 여기서 직접 추가한 기억만 저장돼요. CreviBot은 비공개 글·메시지를 읽지 않고, 다른 회원이나 관리자도 내 기억을 읽을 수 없어요.')) + '</p></div>' +
      '<div class="cv-consent-side">' + C2.badge(m.enabled ? L('ON', '켜짐') : L('OFF', '꺼짐'), m.enabled ? 'ok' : 'neutral') +
      '<label class="switch-label"><input type="checkbox" class="switch-input" id="cv-memory-enabled" data-change="cv-memory-toggle" name="cv-memory-enabled"' + (m.enabled ? ' checked' : '') + ' aria-label="' + esc(L('Allow CreviBot memory', 'CreviBot 기억 허용')) + '"><span class="switch" aria-hidden="true"><span class="switch-knob"></span></span></label></div>' +
      '</div>';
    if (m.error) html += C2.alertHtml('danger', m.error);
    if (m.enabled) {
      html += '<form class="cv-mem-form" data-form="cv-memory-add" novalidate>' +
        '<label class="field grow"><span class="label">' + esc(L('Add a memory (you can edit or delete it anytime)', '기억 추가 (언제든 수정·삭제할 수 있어요)')) + '</span>' +
        '<input class="input" name="memory_text" type="text" maxlength="500" autocomplete="off" placeholder="' + esc(L('e.g. I like writing mystery web novels', '예: 나는 미스터리 웹소설 쓰는 걸 좋아해')) + '"></label>' +
        '<label class="field cv-mem-cat"><span class="label">' + esc(L('Category', '분류')) + '</span><select class="input" name="category">' +
        MEM_CATS.map(function (c) { return '<option value="' + c[0] + '">' + esc(isKo() ? c[2] : c[1]) + '</option>'; }).join('') + '</select></label>' +
        '<button type="submit" class="btn primary small cv-mem-add-btn">' + ico('plus', 14) + '<span>' + esc(L('Add memory', '기억 추가')) + '</span></button>' +
        '</form>';
    } else {
      html += '<div class="info-box soft cv-mem-off-note">' + ico('info', 16) + '<span>' + esc(L('Memory is OFF — new memories are not saved. Turn it ON to add memories. Existing memories stay until you delete them.', '기억 기능이 꺼져 있어요 — 새 기억은 저장되지 않아요. 기억을 추가하려면 켜 주세요. 이미 저장된 기억은 삭제할 때까지 남아 있어요.')) + '</span></div>';
    }
    if (m.memories.length) {
      html += '<ul class="cv-mem-list" id="cv-mem-list">' + m.memories.map(function (mem) {
        var editing = m.editingId === mem.id;
        if (editing) {
          return '<li class="cv-mem-item editing" data-memory-id="' + esc(mem.id) + '">' +
            '<form class="cv-mem-edit-form" data-form="cv-memory-edit" novalidate>' +
              '<input type="hidden" name="id" value="' + esc(mem.id) + '">' +
              '<input class="input" name="memory_text" type="text" maxlength="500" autocomplete="off" value="' + esc(mem.memory_text) + '">' +
              '<select class="input" name="category">' + MEM_CATS.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === mem.category ? ' selected' : '') + '>' + esc(isKo() ? c[2] : c[1]) + '</option>'; }).join('') + '</select>' +
              '<button type="submit" class="btn primary small">' + ico('save', 14) + '<span>' + esc(L('Save', '저장')) + '</span></button>' +
              '<button type="button" class="btn small" data-action="cv-memory-cancel">' + esc(L('Cancel', '취소')) + '</button>' +
            '</form></li>';
        }
        return '<li class="cv-mem-item" data-memory-id="' + esc(mem.id) + '" data-memory-category="' + esc(mem.category) + '">' +
          '<div class="cv-mem-body"><p class="cv-mem-text">' + esc(mem.memory_text) + '</p>' +
          '<span class="cv-mem-meta">' + C2.badge(catLabel(MEM_CATS, mem.category), 'info') + ' <span class="muted small">' + esc(C2.fmtDate(mem.updated_at || mem.created_at)) + '</span></span></div>' +
          '<div class="cv-mem-actions"><button type="button" class="btn small" data-action="cv-memory-edit" data-id="' + esc(mem.id) + '" aria-label="' + esc(L('Edit memory', '기억 수정')) + '">' + ico('pencil', 13) + '</button>' +
          '<button type="button" class="btn small danger" data-action="cv-memory-delete" data-id="' + esc(mem.id) + '" aria-label="' + esc(L('Delete memory', '기억 삭제')) + '">' + ico('trash-2', 13) + '</button></div></li>';
      }).join('') + '</ul>';
      html += '<div class="btn-row cv-mem-foot"><button type="button" class="btn small danger" data-action="cv-memory-clear" id="cv-memory-clear">' + ico('trash-2', 14) + '<span>' + esc(L('Delete all memories', '기억 전체 삭제')) + '</span></button>' +
        '<span class="muted small">' + esc(L('Total: ' + m.memories.length, '전체 ' + m.memories.length + '개')) + '</span></div>';
    } else {
      html += '<p class="empty cv-mem-empty">' + esc(L('No memories saved yet.', '아직 저장된 기억이 없어요.')) + '</p>';
    }
    html += '<p class="cv-chat-note muted small">' + ico('shield-check', 14) + ' ' + esc(L('Stored only in your own Crevia account (crevibot_member_memories, own-row RLS). Not sent to any external AI in test mode.', '내 Crevia 계정에만 저장돼요(crevibot_member_memories, 본인 행 전용 RLS). 테스트 모드에서는 외부 AI로 전송되지 않아요.')) + '</p>';
    html += '</div>';
    return html;
  }

  function artPanelHtml() {
    if (!st.session) {
      return '<div class="cv-panel cv-panel-art" data-cv-panel="art"><div class="info-box soft">' + ico('lock', 16) + '<span>' + esc(L('Sign in to suggest a drawing topic for CreviBot.', 'CreviBot이 그릴 그림 주제를 추천하려면 로그인하세요.')) + '</span>' +
        '<div class="btn-row"><a class="btn primary small" href="#/signin" data-action="crevibot-close">' + esc(L('Sign in', '로그인')) + '</a></div></div></div>';
    }
    var a = cv.art;
    if (a.loading && a.loadedFor !== st.user.id) {
      return '<div class="cv-panel cv-panel-art" data-cv-panel="art"><p class="muted">' + esc(L('Loading your art ideas…', '그림 주제를 불러오는 중…')) + '</p></div>';
    }
    var html = '<div class="cv-panel cv-panel-art" data-cv-panel="art" data-cv-art="1" data-cv-art-category="' + esc(a.category) + '">';
    html += '<div class="cv-test-banner" role="note">' + ico('info', 16) + '<span>' + esc(L('Test mode — your suggestion is saved, but the image generation API is not connected yet, so no image is created right now. Every AI image will carry an “AI-generated image” badge.', '테스트 모드 — 추천은 저장되지만 이미지 생성 API는 아직 연결되지 않아 지금은 이미지가 만들어지지 않아요. AI 이미지에는 항상 “AI 생성 이미지” 배지가 붙어요.')) + '</span></div>';
    html += '<div class="cv-art-cats" role="group" aria-label="' + esc(L('Art topic category', '그림 주제 분류')) + '">' +
      ART_CATS.map(function (c) {
        var on = a.category === c[0];
        return '<button type="button" class="cv-art-cat' + (on ? ' active' : '') + '" aria-pressed="' + (on ? 'true' : 'false') + '" data-action="cv-art-cat" data-cat="' + c[0] + '">' + esc(isKo() ? c[2] : c[1]) + '</button>';
      }).join('') + '</div>';
    html += '<form class="cv-art-form" data-form="cv-art-submit" novalidate>' +
      '<label class="field grow"><span class="label">' + esc(L('Your drawing idea (max 200 characters)', '그림 주제 (최대 200자)')) + '</span>' +
      '<input class="input" name="topic" id="cv-art-topic" type="text" maxlength="200" autocomplete="off" placeholder="' + esc(L('e.g. CreviBot watering a flower garden at sunrise', '예: 해 뜰 무렵 꽃밭에 물을 주는 CreviBot')) + '"></label>' +
      '<button type="submit" class="btn primary small">' + ico('lightbulb', 14) + '<span>' + esc(L('Suggest topic', '주제 추천')) + '</span></button></form>';
    html += '<p class="muted small">' + esc(L('An admin reviews every idea. Selected ideas may become CreviBot’s drawings later — always with the AI-generated image badge.', '모든 추천은 관리자가 검토해요. 선택된 주제는 나중에 CreviBot의 그림이 될 수 있고, 항상 AI 생성 이미지 배지가 붙어요.')) + '</p>';
    if (a.error) html += C2.alertHtml('danger', a.error);
    html += '<h3 class="crevi-h">' + ico('palette', 16) + '<span>' + esc(L('My art ideas', '내 그림 주제')) + ' <span class="muted small">(' + a.suggestions.length + ')</span></span></h3>';
    if (a.suggestions.length) {
      html += '<ul class="cv-art-list" id="cv-art-list">' + a.suggestions.map(function (s) {
        var kind = s.status === 'selected' ? 'ok' : (s.status === 'rejected' ? 'danger' : 'warn');
        var slabel = s.status === 'selected' ? L('Selected', '선택됨') : (s.status === 'rejected' ? L('Rejected', '반려됨') : L('Pending review', '검토 대기'));
        return '<li class="cv-art-item" data-art-id="' + esc(s.id) + '" data-art-status="' + esc(s.status) + '" data-art-category="' + esc(s.category) + '">' +
          '<div class="cv-art-body"><p class="cv-art-topic">' + esc(s.topic) + '</p>' +
          '<span class="cv-art-meta">' + C2.badge(catLabel(ART_CATS, s.category), 'info') + ' ' + C2.badge(slabel, kind) + ' <span class="muted small">' + esc(C2.fmtDate(s.created_at)) + '</span></span></div>' +
          '<button type="button" class="btn small danger" data-action="cv-art-delete" data-id="' + esc(s.id) + '" aria-label="' + esc(L('Delete suggestion', '추천 삭제')) + '">' + ico('trash-2', 13) + '</button></li>';
      }).join('') + '</ul>';
    } else {
      html += '<p class="empty cv-art-empty">' + esc(L('No art ideas suggested yet.', '아직 추천한 그림 주제가 없어요.')) + '</p>';
    }
    html += '</div>';
    return html;
  }

  function usageMiniHtml(u) {
    var pct = Math.max(0, Math.min(100, Number(u.percent || 0)));
    return '<button type="button" class="cv-usage-mini" data-action="cv-tab" data-cv-tab="usage" data-cv-mini-used="' + Number(u.used_tokens || 0) + '" data-cv-mini-limit="' + Number(u.limit_tokens || 0) + '" data-cv-mini-base="' + Number(u.base_daily_limit != null ? u.base_daily_limit : (u.limit_tokens || 0)) + '" data-cv-mini-bonus="' + Number(u.bonus_tokens_today || 0) + '" aria-label="' + esc(L('Open usage gauge', '사용량 게이지 열기')) + '">' +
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
      rewardedBoxHtml(u, true) +
      warningBanner(u.warning || null, true) +
      '<ul class="cv-usage-list">' +
        '<li><span>' + esc(L('Mode', '모드')) + '</span><strong>' + (u.is_test_mode !== false ? esc(L('Test mode (no AI model connected)', '테스트 모드 (AI 모델 미연결)')) : esc(L('Live', '실서비스'))) + '</strong></li>' +
        '<li><span>' + esc(L('API connected', 'API 연결')) + '</span><strong>' + (u.api_connected ? esc(L('Yes', '예')) : esc(L('No — $0, mock only', '아니요 — $0, 모의 응답만'))) + '</strong></li>' +
        '<li><span>' + esc(L('Model label', '모델 표시')) + '</span><strong>' + esc(u.model || 'test-model') + '</strong></li>' +
        '<li><span>' + esc(L('Requests today', '오늘 요청 수')) + '</span><strong>' + esc(fmtNum(u.requests || 0)) + '</strong></li>' +
        '<li><span>' + esc(L('Base daily limit', '기본 일일 한도')) + '</span><strong>' + esc(fmtNum(u.base_daily_limit != null ? u.base_daily_limit : (u.limit_tokens || 0))) + ' ' + esc(L('tokens', '토큰')) + '</strong></li>' +
        '<li data-cv-usage-bonus-row="1"><span>' + esc(L('Rewarded bonus today', '오늘 보상 보너스')) + '</span><strong data-cv-usage-bonus="' + esc(Number(u.bonus_tokens_today || 0)) + '">+' + esc(fmtNum(u.bonus_tokens_today || 0)) + ' ' + esc(L('tokens', '토큰')) + '</strong></li>' +
        '<li><span>' + esc(L('Effective daily limit', '적용 일일 한도')) + '</span><strong>' + esc(fmtNum(u.effective_daily_limit != null ? u.effective_daily_limit : (u.limit_tokens || 0))) + ' ' + esc(L('tokens', '토큰')) + '</strong></li>' +
        '<li><span>' + esc(L('Rewarded grants today', '오늘 보상 횟수')) + '</span><strong>' + esc(Number(u.grants_used_today || 0) + ' / ' + Number(u.grants_max_today != null ? u.grants_max_today : 0)) + '</strong></li>' +
      '</ul>' +
      '<div class="cv-usage-actions"><button type="button" class="btn small" data-action="cv-usage-refresh">' + ico('refresh-cw', 14) + '<span>' + esc(L('Refresh', '새로고침')) + '</span></button></div>' +
      '<p class="cv-gauge-reset">' + ico('info', 14) + '<span>' + esc(L('Usage is stored on the server per UTC day — signing out, reinstalling, or switching devices does not reset it. ', '사용량은 UTC 날짜 기준으로 서버에 저장돼요 — 로그아웃·재설치·기기 변경으로 초기화되지 않아요. ')) + t('rewarded.carryOver', L('Bonus is valid only for today (UTC) — unused recovery does not carry over.', '보너스는 오늘(UTC) 하루만 유효 — 쓰지 않은 회복분은 다음 날로 이월되지 않아요.')) + '</span></p>' +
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
      ['memory', 'heart', L('My Memory', '내 기억')],
      ['art', 'palette', L('Art Ideas', '그림 주제')],
      ['usage', 'activity', L('Usage', '사용량')],
      ['faq', 'help-circle', L('FAQ & Guide', 'FAQ · 안내')]
    ].map(function (x) {
      return '<button type="button" role="tab" class="cv-tab' + (cv.tab === x[0] ? ' active' : '') + '" id="cv-tab-' + x[0] + '" aria-selected="' + (cv.tab === x[0] ? 'true' : 'false') + '" data-action="cv-tab" data-cv-tab="' + x[0] + '">' +
        ico(x[1], 16) + '<span>' + esc(x[2]) + '</span></button>';
    }).join('');
    var body;
    if (cv.tab === 'usage') body = usagePanelHtml();
    else if (cv.tab === 'faq') body = '<div class="cv-panel" data-cv-panel="faq">' + faqPanelHtml() + '</div>';
    else if (cv.tab === 'memory') body = memoryPanelHtml();
    else if (cv.tab === 'art') body = artPanelHtml();
    else body = chatPanelHtml();
    return '<div class="sheet-backdrop crevi-backdrop" data-action="crevibot-close" aria-hidden="true"></div>' +
      '<section class="sheet crevi-sheet cv-sheet" id="crevibot-modal" role="dialog" aria-modal="true" aria-labelledby="crevibot-title" data-crevibot="1">' +
        '<header class="sheet-head crevi-head">' +
          '<span class="crevi-mark" aria-hidden="true"><img class="crevi-hero" src="assets/mascots/crevibot.svg" width="42" height="42" alt="" draggable="false"></span>' +
          '<div class="crevi-head-text"><h2 id="crevibot-title">' + esc(L('CreviBot', 'CreviBot')) + officialBadge() + '</h2>' +
            '<span class="official-handle" data-crevibot-handle="1">»crevibot</span>' +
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
    root.innerHTML = sheetHtml() + adModalHtml();
    document.documentElement.classList.add('crevibot-open');
    if (st.session && (!cv.usage || cv.loadedFor !== st.user.id) && !cv.usageLoading) {
      refreshUsage().then(function () { if (st.creviBotOpen) repaint(); });
    }
    if (st.session && cv.tab === 'memory' && cv.mem.loadedFor !== st.user.id && !cv.mem.loading) {
      loadMemory().then(function () { if (st.creviBotOpen) repaint(); });
    }
    if (st.session && cv.tab === 'art' && cv.art.loadedFor !== st.user.id && !cv.art.loading) {
      loadArt().then(function () { if (st.creviBotOpen) repaint(); });
    }
  };

  function repaint() {
    if (!st.creviBotOpen) return;
    cv.render();
    var input = document.getElementById('cv-input');
    if (input && cv.tab === 'chat' && !cv.sending) { try { input.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  C2.renderCreviBot = function () { cv.render(); };

  C2.openCreviBot = function (opts) {
    if (C2.closeDrawer) C2.closeDrawer(true);
    if (opts && opts.tab && CV_TABS.indexOf(opts.tab) >= 0) cv.tab = opts.tab;
    st.creviBotOpen = true;
    cv.error = null;
    cv.render();
    if (st.session) refreshUsage().then(function () { if (st.creviBotOpen) cv.render(); });
    if (st.session && cv.tab === 'memory') loadMemory().then(function () { if (st.creviBotOpen) repaint(); });
    if (st.session && cv.tab === 'art') loadArt().then(function () { if (st.creviBotOpen) repaint(); });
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
    if (CV_TABS.indexOf(tab) < 0) tab = 'chat';
    cv.tab = tab;
    cv.render();
    if (tab === 'usage' && st.session) refreshUsage().then(function () { if (st.creviBotOpen) cv.render(); });
    if (tab === 'memory' && st.session) loadMemory().then(function () { if (st.creviBotOpen) cv.render(); });
    if (tab === 'art' && st.session) loadArt().then(function () { if (st.creviBotOpen) cv.render(); });
  };

  C2.actions['cv-mode'] = function (el) {
    cv.mode = el.dataset.mode === 'casual' ? 'casual' : 'support';
    if (st.creviBotOpen) cv.render();
    var inp = document.getElementById('cv-input');
    if (inp) { try { inp.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  };

  C2.actions['crevibot-open'] = function (el) {
    var tab = (el && el.dataset && el.dataset.cvTab) || null;
    if (tab && CV_TABS.indexOf(tab) >= 0) cv.tab = tab;
    C2.openCreviBot();
  };

  C2.actions['cv-usage-refresh'] = async function () {
    await refreshUsage(true);
    if (st.creviBotOpen) cv.render();
    C2.toast(L('Usage refreshed', '사용량을 새로고침했어요'));
  };

  /* ---- Rewarded ad recovery actions (MOCK rewarded ad — test mode, $0) ---- */

  async function openRewardedAd() {
    if (!st.session || !st.sb) { C2.toast(L('Sign in to use rewarded ad recovery.', '보상형 광고 회복을 쓰려면 로그인하세요.'), 'danger'); return; }
    var ad = cv.ad;
    ad.open = true; ad.loading = true; ad.busy = false; ad.key = null; ad.expiresAt = null; ad.error = null; ad.message = null; ad.outcome = null;
    if (st.creviBotOpen) cv.render();
    var r = await st.sb.rpc('start_rewarded_ad_session');
    ad.loading = false;
    if (r.error) {
      ad.error = C2.rpcErrMsg(r.error.message || '') || L('Could not start a rewarded ad session. Please try again.', '보상형 광고 세션을 시작하지 못했어요. 다시 시도해 주세요.');
      if (st.creviBotOpen) cv.render();
      return;
    }
    var d = r.data || {};
    if (d.usage) cv.usage = d.usage;
    if (d.status !== 'ok') {
      ad.outcome = (d.status === 'limit_reached' ? 'limit_reached' : 'no_fill');
      if (d.status === 'limit_reached') ad.message = t('rewarded.limitReached', L("Today's recovery is already complete", '오늘 회복 완료')) + (d.reason === 'too_many_attempts' ? ' — ' + L('too many attempts today, please try again later.', '오늘 시도 횟수가 많아요. 잠시 후 다시 시도해 주세요.') : '');
      else if (d.status === 'cost_cap_reached') ad.message = L('Rewarded ads are paused while the service-wide cost cap is reached.', '서비스 전체 비용 상한에 도달해 보상형 광고가 잠시 멈춰 있어요.');
      else ad.message = L('Rewarded ads are not available right now.', '지금은 보상형 광고를 사용할 수 없어요.');
      if (st.creviBotOpen) cv.render();
      return;
    }
    ad.key = d.idempotency_key || null;
    ad.expiresAt = d.expires_at || null;
    if (st.creviBotOpen) cv.render();
  }

  async function claimRewardedAd(outcome) {
    var ad = cv.ad;
    if (!ad.open || ad.busy) return;
    if (!ad.key) { ad.open = false; if (st.creviBotOpen) cv.render(); return; }
    if (outcome !== 'earned' && outcome !== 'closed_early' && outcome !== 'no_fill') return;
    ad.busy = true; ad.outcome = outcome; ad.error = null; ad.message = null;
    if (st.creviBotOpen) cv.render();
    var provider = (cv.usage && cv.usage.mock_mode === false && cv.usage.rewarded_ad_provider === 'gam') ? 'gam' : 'mock';
    var r = await st.sb.rpc('claim_rewarded_ad_recovery', { p_idempotency_key: ad.key, p_outcome: outcome, p_provider: provider });
    ad.busy = false;
    if (r.error) {
      ad.error = C2.rpcErrMsg(r.error.message || '') || L('Could not record the ad result. Please try again.', '광고 결과를 기록하지 못했어요. 다시 시도해 주세요.');
      if (st.creviBotOpen) cv.render();
      return;
    }
    var d = r.data || {};
    if (d.usage) cv.usage = d.usage; else await refreshUsage(true);
    ad.key = null; // one-time server key is now consumed
    if (d.status === 'granted') {
      var txt = t('rewarded.grantedToast', L("Recovered {pct}% of today's usage · +{tokens} tokens", "오늘 사용량 {pct}% 회복 완료 · +{tokens} 토큰"), { pct: d.recovery_pct != null ? d.recovery_pct : rewardedPct(cv.usage), tokens: fmtNum(d.tokens_granted || 0) });
      ad.open = false; ad.outcome = 'granted';
      C2.toast(txt);
      if (st.creviBotOpen) repaint();
      return;
    }
    if (d.status === 'aborted' || outcome === 'closed_early') {
      ad.open = false; ad.outcome = 'closed_early';
      C2.toast(t('rewarded.closedToast', L("You closed the ad early — no reward was granted (0 tokens). Today's remaining count stays the same.", '광고를 끝까지 보지 않아 보상이 지급되지 않았어요 (0 토큰). 오늘 남은 횟수는 그대로예요.')));
      if (st.creviBotOpen) repaint();
      return;
    }
    if (d.status === 'no_fill') {
      ad.outcome = 'no_fill';
      ad.message = t('rewarded.noFillMsg', L('No ad is available right now. No reward was granted. Please try again later.', '지금은 이용할 수 있는 광고가 없어요. 보상은 지급되지 않았어요. 잠시 후 다시 시도해 주세요.'));
      if (st.creviBotOpen) repaint();
      return;
    }
    if (d.status === 'limit_reached') {
      ad.outcome = 'no_fill';
      ad.message = L("Today's reward limit has been reached — no tokens were granted.", '오늘 보상 횟수 한도에 도달했어요 — 토큰은 지급되지 않았어요.');
      if (st.creviBotOpen) repaint();
      return;
    }
    if (d.status === 'rejected_duplicate') {
      ad.outcome = 'no_fill';
      ad.message = L('This ad session was already processed — duplicate rewards are blocked on the server.', '이미 처리된 광고 세션이에요 — 중복 보상은 서버에서 차단돼요.');
      if (st.creviBotOpen) repaint();
      return;
    }
    ad.outcome = 'no_fill';
    ad.message = L('Rewarded ads are not available right now.', '지금은 보상형 광고를 사용할 수 없어요.');
    if (st.creviBotOpen) repaint();
  }

  C2.actions['cv-ad-open'] = function () { openRewardedAd(); };
  C2.actions['cv-ad-outcome'] = function (el) { claimRewardedAd(el.dataset.outcome || 'closed_early'); };
  C2.actions['cv-ad-close'] = function () {
    var ad = cv.ad;
    if (!ad.open) return;
    if (ad.busy) return;
    // Closing the player voluntarily while a session key is active = "closed early" (0 tokens, audited).
    if (ad.key && ad.outcome !== 'no_fill' && ad.outcome !== 'limit_reached') { claimRewardedAd('closed_early'); return; }
    ad.open = false;
    if (st.creviBotOpen) repaint();
  };

  /* ---- CreviBot Reasoning Engine (test mode, client-side, $0, no paid API) ----
   * When the sheet is in Support mode with the local test-mode responder, the
   * answer is refined by js/crevibot-reasoning.js over the PUBLIC Knowledge Base
   * (get_crevibot_public_kb) with deterministic tools, premise check and
   * verification. The server test-mode answer stays as the safe fallback. */
  var CV_TOOL_LABELS = {
    kb_search_tool: ['KB search', '지식 검색'], math_calc_tool: ['Math', '수학 계산'],
    datetime_tool: ['Date/Time', '날짜·시간'], unit_convert_tool: ['Units', '단위 변환'],
    system_status_tool: ['System status', '시스템 상태'], error_diagnose_tool: ['Error guide', '오류 진단'],
    public_info_tool: ['Web search (stub)', '웹 검색(스텁)']
  };

  async function ensureReasoningEngine() {
    if (!window.CreviBotReasoning || !st.sb) return null;
    try {
      if (!cv.rkb) {
        var rk = await st.sb.rpc('get_crevibot_public_kb');
        if (rk.error || !rk.data || !rk.data.length) return null;
        cv.rkb = rk.data;
      }
      if (cv.rstatus === undefined || cv.rstatus === null) {
        var rs = await st.sb.rpc('get_crevibot_public_status');
        cv.rstatus = (!rs.error && rs.data) ? rs.data : null;
      }
      if (!cv.rengine) cv.rengine = window.CreviBotReasoning.createEngine({ kb: cv.rkb, status: cv.rstatus });
      return cv.rengine;
    } catch (e) { return null; }
  }

  function reasoningHistory() {
    var out = [];
    var from = Math.max(0, cv.messages.length - 8);
    for (var i = from; i < cv.messages.length - 1; i++) {
      var m = cv.messages[i];
      if (!m || !m.text) continue;
      out.push({ role: m.role === 'user' ? 'user' : 'bot', text: String(m.text).slice(0, 500) });
    }
    return out.slice(-6);
  }

  function reasoningMeta(rres) {
    if (!rres || !rres.reasoning) return null;
    var rz = rres.reasoning;
    return {
      engine: rres.engine || 'crevibot-reasoning-v1',
      complexity: rz.complexity, risk: rz.risk,
      premise_flagged: !!(rz.premise_check && rz.premise_check.flagged),
      premise_ids: (rz.premise_check && rz.premise_check.findings || []).map(function (p) { return p.id; }),
      tools_used: rz.tools_used || [],
      verified: !!rz.verified, retries: rz.retries || 0, cached: !!rz.cached,
      confidence: rz.confidence || 'low',
      elapsed_ms: rz.elapsed_ms != null ? Math.round(rz.elapsed_ms * 10) / 10 : null,
      cost_usd: rz.cost_usd || 0,
      sources: (rres.sources || []).map(function (so) {
        return { slug: so.slug, title: so.title, lifecycle_status: so.lifecycle_status || so.status || '', updated_at: so.updated_at || null, source_ref: so.source_ref || null };
      })
    };
  }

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
    // Test mode (or Casual mode) → local test-mode responder (no paid API, $0).
    // Only a live-gated Support chat (ai_chat_enabled = true) uses crevibot_chat.
    var testResponder = cv.mode === 'casual' || !cv.usage || cv.usage.is_test_mode !== false || !cv.usage.ai_chat_enabled;
    var res = testResponder
      ? await st.sb.rpc('crevibot_test_chat', { p_message: q, p_mode: cv.mode })
      : await st.sb.rpc('crevibot_chat', { p_message: q });
    cv.sending = false;
    if (res.error) {
      if (cv.mode === 'casual' && window.CreviBotCore && window.CreviBotCore.casualReply) {
        var local = window.CreviBotCore.casualReply(q, isKo() ? 'ko' : 'en');
        var lidx = cv.messages.length;
        cv.messages.push({ role: 'bot', text: local.answer, status: 'answered', kb_titles: [], kb_ids: [], mode: 'casual', sample: true, question: q, idx: lidx, feedback: null });
        repaint(); scrollMsgs();
        return;
      }
      cv.error = C2.rpcErrMsg(res.error.message || '') || L('CreviBot could not answer right now.', 'CreviBot이 지금 답할 수 없어요.');
      repaint();
      return;
    }
    var d = res.data || {};
    if (d.usage) cv.usage = d.usage;

    // Test-mode Support chat → refine with the local Reasoning Engine (tools + premise check + verification, $0).
    // The server test-mode answer is kept whenever the engine has no verified answer to offer.
    var rmeta = null, rans = null;
    if (testResponder && cv.mode === 'support' && window.CreviBotReasoning) {
      var eng = await ensureReasoningEngine();
      if (eng) {
        try {
          var hist = reasoningHistory();
          rans = eng.handle(q, { conversation_history: hist.length ? hist : null });
          if (rans && rans.reasoning && rans.reasoning.verified && rans.status !== 'no_match' && rans.answer) {
            rmeta = reasoningMeta(rans);
          } else { rmeta = null; rans = null; }
        } catch (e) { rmeta = null; rans = null; }
      }
    }

    var idx = cv.messages.length;
    cv.messages.push({
      role: 'bot',
      text: rmeta ? rans.answer : (d.answer || ''),
      status: rmeta ? rans.status : (d.status || 'answered'),
      kb_titles: rmeta ? (rans.sources || []).map(function (so) { return so.title; }) : (d.kb_titles || []),
      kb_ids: d.kb_ids || [],
      mode: d.mode || cv.mode, sample: !!d.sample,
      reasoning: rmeta,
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

  /* ---- My Memory actions (real DB: crevibot_memory_prefs / crevibot_member_memories) ---- */

  C2.actions['cv-memory-toggle'] = async function (el) {
    if (!st.session || !st.user) return;
    var on = !!el.checked;
    var r = await st.sb.from('crevibot_memory_prefs').upsert({ user_id: st.user.id, enabled: on }, { onConflict: 'user_id' });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); await loadMemory(true); if (st.creviBotOpen) cv.render(); return; }
    C2.toast(on ? L('Memory turned ON — memories you add are saved privately to you.', '기억 기능을 켰어요 — 추가하는 기억은 본인만 비공개로 저장돼요.') : L('Memory turned OFF — no new memories will be saved.', '기억 기능을 껐어요 — 새 기억은 저장되지 않아요.'));
    await loadMemory(true);
    if (st.creviBotOpen) cv.render();
  };

  C2.forms['cv-memory-add'] = async function (form) {
    if (!st.session || !st.user) return;
    var text = String(form.elements.memory_text.value || '').trim();
    var category = String(form.elements.category.value || 'general');
    if (!text) { C2.toast(L('Please type a memory first.', '기억할 내용을 입력해 주세요.'), 'danger'); return; }
    if (text.length > 500) text = text.slice(0, 500);
    if (MEM_CATS.map(function (c) { return c[0]; }).indexOf(category) < 0) category = 'general';
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.from('crevibot_member_memories').insert({ user_id: st.user.id, memory_text: text, category: category });
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Memory saved — visible only to you.', '기억을 저장했어요 — 본인만 볼 수 있어요.'));
    await loadMemory(true);
    if (st.creviBotOpen) cv.render();
  };

  C2.actions['cv-memory-edit'] = function (el) {
    cv.mem.editingId = el.dataset.id || null;
    if (st.creviBotOpen) cv.render();
  };

  C2.actions['cv-memory-cancel'] = function () {
    cv.mem.editingId = null;
    if (st.creviBotOpen) cv.render();
  };

  C2.forms['cv-memory-edit'] = async function (form) {
    if (!st.session || !st.user) return;
    var id = String(form.elements.id.value || '');
    var text = String(form.elements.memory_text.value || '').trim();
    var category = String(form.elements.category.value || 'general');
    if (!id || !text) { C2.toast(L('Please type a memory first.', '기억할 내용을 입력해 주세요.'), 'danger'); return; }
    if (text.length > 500) text = text.slice(0, 500);
    if (MEM_CATS.map(function (c) { return c[0]; }).indexOf(category) < 0) category = 'general';
    var r = await st.sb.from('crevibot_member_memories').update({ memory_text: text, category: category }).eq('id', id).eq('user_id', st.user.id);
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Memory updated.', '기억을 수정했어요.'));
    await loadMemory(true);
    if (st.creviBotOpen) cv.render();
  };

  C2.actions['cv-memory-delete'] = async function (el) {
    if (!st.session || !st.user) return;
    var id = el.dataset.id;
    if (!id) return;
    if (!window.confirm(L('Delete this memory? This cannot be undone.', '이 기억을 삭제할까요? 되돌릴 수 없어요.'))) return;
    var r = await st.sb.from('crevibot_member_memories').delete().eq('id', id).eq('user_id', st.user.id);
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Memory deleted.', '기억을 삭제했어요.'));
    await loadMemory(true);
    if (st.creviBotOpen) cv.render();
  };

  C2.actions['cv-memory-clear'] = async function () {
    if (!st.session || !st.user) return;
    if (!window.confirm(L('Delete ALL your CreviBot memories? This cannot be undone.', '내 CreviBot 기억을 전부 삭제할까요? 되돌릴 수 없어요.'))) return;
    var r = await st.sb.from('crevibot_member_memories').delete().eq('user_id', st.user.id);
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('All memories deleted.', '기억을 전부 삭제했어요.'));
    await loadMemory(true);
    if (st.creviBotOpen) cv.render();
  };

  /* ---- Art Ideas actions (real DB: crevibot_image_topic_suggestions) ---- */

  C2.actions['cv-art-cat'] = function (el) {
    var cat = el.dataset.cat || 'other';
    if (ART_CATS.map(function (c) { return c[0]; }).indexOf(cat) < 0) cat = 'other';
    cv.art.category = cat;
    if (st.creviBotOpen) cv.render();
  };

  C2.forms['cv-art-submit'] = async function (form) {
    if (!st.session || !st.user) return;
    var topic = String(form.elements.topic.value || '').trim();
    if (!topic) { C2.toast(L('Please write your drawing idea first.', '그림 주제를 먼저 적어 주세요.'), 'danger'); return; }
    if (topic.length > 200) topic = topic.slice(0, 200);
    var cat = cv.art.category || 'other';
    if (ART_CATS.map(function (c) { return c[0]; }).indexOf(cat) < 0) cat = 'other';
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.from('crevibot_image_topic_suggestions').insert({ user_id: st.user.id, topic: topic, category: cat, status: 'pending' });
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Art idea received (test mode) — an admin will review it. No image is generated yet because the image API is not connected.', '그림 주제를 접수했어요 (테스트 모드) — 관리자가 검토해요. 이미지 API가 연결되지 않아 아직 이미지는 만들어지지 않아요.'));
    await loadArt(true);
    if (st.creviBotOpen) cv.render();
  };

  C2.actions['cv-art-delete'] = async function (el) {
    if (!st.session || !st.user) return;
    var id = el.dataset.id;
    if (!id) return;
    if (!window.confirm(L('Delete this art idea?', '이 그림 주제를 삭제할까요?'))) return;
    var r = await st.sb.from('crevibot_image_topic_suggestions').delete().eq('id', id).eq('user_id', st.user.id);
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Art idea deleted.', '그림 주제를 삭제했어요.'));
    await loadArt(true);
    if (st.creviBotOpen) cv.render();
  };

  /* ===========================================================================
   * 2. Official blog — #/c/crevibot — "CreviBot's Honeycomb"
   * ========================================================================= */

  /* ---- Official blog: character profile card + creative archive (public-safe RPCs) ---- */

  /* ---- Official blog: simplified public profile (server-side whitelist) ---- */

  C2.views.officialBlog = async function (slugArg, seq) {
    var slug = String(slugArg || 'crevibot').trim().toLowerCase();
    function notFound(msg) {
      C2.setMain('<section class="center-card card"><div class="big-icon" aria-hidden="true">' + ico('search', 22) + '</div><h1>' + esc(L('Official blog not found', '공식 블로그를 찾을 수 없어요')) + '</h1><p class="muted">' + esc(msg) + '</p>' +
        '<div class="btn-row center"><a class="btn primary" href="#/">' + esc(L('Go to Crevia 2.0', 'Crevia 2.0으로 가기')) + '</a></div></section>');
    }
    try {
      // Official profile = the seeded account (handle is fixed: crevibot | guardian).
      var prof = null;
      var pRes = await st.sb.from('public_profiles').select('id,handle,display_name,avatar_url,created_at,blog_slug,has_public_blog,country_code,country_status,default_avatar_key,is_verified,verified_kind,official_role,account_type')
        .eq('handle', slug).maybeSingle();
      if (pRes.error && (pRes.error.code === '42703' || /is_verified|official_role|account_type/.test(String(pRes.error.message || '')))) {
        pRes = await st.sb.from('public_profiles').select('id,handle,display_name,avatar_url,created_at,blog_slug,has_public_blog,country_code,country_status,default_avatar_key').eq('handle', slug).maybeSingle();
      }
      if (seq !== st.renderSeq) return;
      if (pRes.error) throw pRes.error;
      prof = pRes.data;
      if (!prof) return notFound(L('No official account exists for »' + slug + ' yet.', '»' + slug + ' 공식 계정이 아직 없어요.'));
      var role = prof.official_role === 'guardian' ? 'guardian' : (prof.official_role === 'crevibot' ? 'crevibot' : '');
      var isOfficial = !!role;
      var isGuardian = role === 'guardian';
      var roleKey = isGuardian ? 'guardian' : 'crevibot';

      // Slim public profile — server-side whitelist (short bio + categories, ONE language each).
      // The detailed persona / values / preferences never leave the server for members.
      var slim = {};
      if (isOfficial) {
        try {
          var slR = await st.sb.rpc(isGuardian ? 'get_guardian_public_profile' : 'get_crevibot_public_profile');
          if (!slR.error && slR.data && typeof slR.data === 'object') slim = slR.data;
        } catch (e) { /* optional — slim DB fallbacks below */ }
        if (seq !== st.renderSeq) return;
      }

      var bRes = await st.sb.from('blogs').select('id,owner_id,name,slug,tagline,description,cover_url,theme_bg,theme_accent,default_view_mode,created_at')
        .eq('owner_id', prof.id).eq('is_public', true).eq('is_suspended', false).maybeSingle();
      if (bRes.error && (bRes.error.code === '42703' || /theme_bg|theme_accent|default_view_mode/.test(String(bRes.error.message || '')))) {
        bRes = await st.sb.from('blogs').select('id,owner_id,name,slug,tagline,description,cover_url,created_at')
          .eq('owner_id', prof.id).eq('is_public', true).eq('is_suspended', false).maybeSingle();
      }
      if (seq !== st.renderSeq) return;
      var blog = bRes.error ? null : bRes.data;
      if (!blog) return notFound(L('The official blog is not public right now.', '공식 블로그가 지금은 공개되어 있지 않아요.'));

      // posts (published only for viewers; admins see scheduled too via RLS)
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

      // Categories — from the slim public RPC (name_en / name_ko / slug / post_count).
      // Legacy DB fallback only if the RPC was unreachable: localized with C2.catName (one language).
      var cats = [];
      if (Array.isArray(slim.categories) && slim.categories.length) {
        cats = slim.categories.map(function (c) {
          return { slug: c.slug || '', name_en: c.name_en || '', name_ko: c.name_ko || '', post_count: Number(c.post_count || 0) };
        });
      } else {
        try {
          var cRes = await st.sb.from('blog_categories').select('id,blog_id,name,name_en,name_ko,sort_order,is_default,visibility,rec_topic').eq('blog_id', blog.id).order('sort_order', { ascending: true });
          if (cRes.error && /name_en|name_ko/.test(String(cRes.error.message || ''))) {
            cRes = await st.sb.from('blog_categories').select('id,blog_id,name,sort_order,is_default,visibility,rec_topic').eq('blog_id', blog.id).order('sort_order', { ascending: true });
          }
          var countsByCat = {};
          posts.forEach(function (p) { if (p.category_id) countsByCat[p.category_id] = (countsByCat[p.category_id] || 0) + 1; });
          cats = (!cRes.error && cRes.data ? cRes.data : []).map(function (c) {
            return { slug: String(c.id || '').slice(0, 8), name_en: c.name_en || c.name || '', name_ko: c.name_ko || c.name || '', post_count: countsByCat[c.id] || 0, is_default: c.is_default };
          });
        } catch (e) { cats = []; }
        if (seq !== st.renderSeq) return;
      }
      var catChips = cats.map(function (c) {
        var nm = isKo() ? (c.name_ko || c.name_en || '') : (c.name_en || c.name_ko || '');
        return '<span class="cv-cat-chip' + (c.is_default ? ' is-default' : '') + '" data-category-slug="' + esc(c.slug || '') + '">' + ico(isGuardian ? 'shield' : 'folder', 14) +
          '<span>' + esc(nm) + '</span><span class="cv-cat-count">' + esc(c.post_count || 0) + '</span></span>';
      }).join('');

      var displayName = slim.display_name || prof.display_name || prof.handle;
      var handle = slim.handle || prof.handle;
      var blogName = slim.blog_name || blog.name;
      var bio = isKo() ? (slim.short_bio_ko || '') : (slim.short_bio_en || '');
      var avatarHtml = C2.avatarHtml(prof, 'avatar-xl');
      var isVerifiedAccount = isOfficial || !!slim.is_verified || !!prof.is_verified || !!prof.official_role;
      var badgeHtml = isVerifiedAccount ? officialBadge() : '';
      var chipHtml = isOfficial ? '<span class="cv-official-chip" data-official-chip="1">' + ico(isGuardian ? 'shield-check' : 'bot', 14) + '<span>' + esc(t('guardian.officialChip', 'Official AI-operated')) + '</span></span>' : '';

      var cover = isGuardian && !blog.cover_url
        ? '<div class="blog-cover public-cover gd-cover" aria-hidden="true"></div>'
        : ((C2.blog && C2.blog.coverHtml) ? C2.blog.coverHtml(blog.cover_url || '', (blog.theme_bg || 'mint')) : '<div class="blog-cover public-cover" aria-hidden="true"></div>');
      // 021: the AI's own theme (background · accent) and layout apply to the official blog only when changed from the default (mint · feed).
      var spThemeBg = (blog.theme_bg || 'mint');
      var spThemeAc = (blog.theme_accent || 'mint');
      var spThemeClass = (spThemeBg !== 'mint' || spThemeAc !== 'mint') ? (' blog-bg-' + esc(spThemeBg) + ' blog-accent-' + esc(spThemeAc)) : '';
      var spViewMode = (blog.default_view_mode === 'list' || blog.default_view_mode === 'album') ? blog.default_view_mode : 'feed';
      var cardOpts = { handle: handle, ownerId: prof.id, isOwner: false, canBookmark: !!(st.session && st.profile && st.profile.status === 'active') };
      var pinnedSection = (C2.composer && C2.composer.pinnedSectionHtml) ? C2.composer.pinnedSectionHtml(pinned, cardOpts) : '';
      var postsSection = (C2.blog && C2.blog.postsHtml) ? C2.blog.postsHtml(feed, spViewMode, cardOpts) : '';
      if (!feed.length) postsSection = '';

      // 021: optional public history fold — only when public_history_enabled = true; one-language summaries only.
      var pubHist = [];
      if (isOfficial) {
        try {
          var phR = await st.sb.rpc('get_ai_profile_history_public', { p_ai_key: roleKey, p_limit: 5 });
          if (!phR.error && phR.data && phR.data.enabled && Array.isArray(phR.data.entries)) pubHist = phR.data.entries;
        } catch (e) { pubHist = []; }
        if (seq !== st.renderSeq) return;
      }
      var histHtml = '';
      if (pubHist.length) {
        histHtml = '<details class="card cv-official-history cv-sp-history-fold" data-official-history="1"><summary>' + ico('history', 15) + ' ' + esc(L('Recent profile history', '최근 프로필 기록')) + '</summary><ul class="cv-sp-history-list">' + pubHist.map(function (e) {
          return '<li data-history-field="' + esc(e.field) + '"><span>' + esc(isKo() ? (e.summary_ko || e.summary_en || '') : (e.summary_en || e.summary_ko || '')) + '</span> <span class="cv-sp-history-date">' + esc(C2.fmtDate(e.at)) + '</span></li>';
        }).join('') + '</ul></details>';
      }

      var scheduledHtml = '';
      if (st.isAdmin && st.cvOfficial && st.cvOfficial.scheduled.length) {
        scheduledHtml = '<div class="card cv-scheduled-card" data-cv-scheduled="1"><h3>' + ico('clock', 16) + ' ' + esc(L('Scheduled official posts (admin view)', '예약된 공식 글 (관리자 보기)')) + '</h3>' +
          '<ul class="cv-scheduled-list">' + st.cvOfficial.scheduled.map(function (p) {
            return '<li data-post-id="' + esc(p.id) + '"><strong>' + esc(p.title) + '</strong> <span class="muted small">' + esc(C2.fmtDate(p.scheduled_at)) + '</span></li>';
          }).join('') + '</ul></div>';
      }

      var header = '<div class="card public-card profile-card cv-official-card' + (isGuardian ? ' gd-official-card' : '') + '" data-official-blog="1" data-official-handle="' + esc(handle) + '" data-official-role="' + esc(role || 'none') + '">' +
        cover +
        '<div class="public-body profile-body">' +
          '<div class="profile-top">' +
            (isGuardian ? '<span class="gd-avatar-wrap" data-gd-avatar="1">' + avatarHtml + '</span>' : avatarHtml) +
            '<div class="profile-id">' +
              '<div class="title-row cv-official-title"><h1>' + esc(displayName) + '</h1>' + badgeHtml +
                (C2.country ? ' ' + C2.country.badge(prof) : '') + '</div>' +
              '<div class="official-handle" data-official-handle="1">»' + esc(handle) + '</div>' +
              '<div class="cv-official-chips">' + chipHtml + '</div>' +
              '<h2 class="profile-blog-name">' + esc(blogName) + '</h2>' +
              (bio ? '<p class="bio-line profile-bio cv-official-shortbio" data-official-shortbio="1">' + esc(bio) + '</p>' : '') +
            '</div>' +
          '</div>' +
          (cats.length ? '<div class="cv-cat-chips" data-cv-categories="1" aria-label="' + esc(L('Official blog categories', '공식 블로그 카테고리')) + '">' + catChips + '</div>' : '') +
        '</div>' +
      '</div>';

      var empty = (!posts.length)
        ? '<div class="card empty-card"><p class="empty">' + esc(isGuardian
            ? t('guardian.empty', 'No posts on Guardian’s Watchtower yet. Official notices will appear here after admin approval.')
            : L('No posts on CreviBot’s Honeycomb yet. Official announcements will appear here after admin approval.', '아직 CreviBot’s Honeycomb에 글이 없어요. 공식 공지는 관리자 승인 후 여기에 올라와요.')) + '</p></div>' : '';

      var crossLinks = isGuardian
        ? '<div class="card gd-crosslinks" data-gd-crosslinks="1"><div class="gd-crosslinks-text"><p class="eyebrow">' + esc(t('guardian.foot.official', 'Official AI blogs')) + '</p>' +
            '<a class="gd-crosslink-a" href="#/c/crevibot" data-crosslink="crevibot">' + ico('bot', 16) + '<span>' + esc(t('guardian.link.visitCrevibot', 'Visit CreviBot’s Honeycomb')) + '</span>' + officialBadge() + ico('arrow-right', 15) + '</a></div></div>'
        : '<div class="card gd-crosslinks" data-gd-crosslinks="1"><div class="gd-crosslinks-text"><p class="eyebrow">' + esc(t('guardian.foot.official', 'Official AI blogs')) + '</p>' +
            '<a class="gd-crosslink-a" href="#/c/guardian" data-crosslink="guardian">' + ico('shield-check', 16) + '<span>' + esc(t('guardian.link.visitGuardian', 'Visit Guardian’s Watchtower')) + '</span>' + officialBadge() + ico('arrow-right', 15) + '</a></div></div>';

      var footButtons = '<div class="btn-row cv-official-foot"><a class="btn small" href="#/home">' + ico('arrow-left', 15) + '<span>' + esc(L('Back to Home', '홈으로')) + '</span></a>' +
        (isGuardian ? '' : '<a class="btn small primary crv-room-link" href="#/c/crevibot/room" data-crv-room-link="1">' + ico('home', 15) + '<span>' + esc(L("Visit CreviBot's Room", '크레비봇의 벌집 방 놀러 가기')) + '</span></a>') +
        (isGuardian ? '' : '<button type="button" class="btn small" data-action="crevibot-open">' + ico('bot', 15) + '<span>' + esc(L('Ask CreviBot', 'CreviBot에게 묻기')) + '</span></button>') +
        '</div>';

      var html = '<section class="stack blog-page cv-official-page' + (isGuardian ? ' gd-page cv-guardian-page' : '') + spThemeClass + '" data-official-page="1" data-official-role="' + esc(role || 'none') + '" data-sp-theme="' + esc(spThemeBg + '/' + spThemeAc) + '" data-sp-view="' + esc(spViewMode) + '">' +
        header + crossLinks + histHtml + pinnedSection + postsSection + scheduledHtml + empty + footButtons +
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
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'link-btn cv-reply-btn';
            btn.setAttribute('data-action', 'cv-suggest-reply');
            btn.setAttribute('data-comment-id', cid);
            btn.innerHTML = ico('bot', 13) + '<span>' + esc(L('AI reply draft (admin approval)', 'AI 댓글 초안 (관리자 승인)')) + '</span>';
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

  function kindLabelText(kind) {
    var map = {
      daily_diary: [L('Daily diary', '하루 일기'), 'notebook-pen'],
      world_culture: [L('World culture', '세계 문화'), 'globe'],
      question: [L('Question', '질문'), 'help-circle'],
      story: [L('Story', '이야기'), 'bookmark'],
      update_log: [L('Update log', '업데이트 기록'), 'activity'],
      anniversary: [L('Anniversary', '기념일'), 'calendar'],
      ai_image_post: [L('AI image', 'AI 그림'), 'image'],
      blog_post: [t('guardian.kind.blogPost', 'Blog post'), 'file-text'],
      comment_draft: [t('guardian.kind.commentDraft', 'Comment draft'), 'message-circle']
    };
    return map[kind] || [String(kind || ''), 'palette'];
  }

  var SUBS = [
    ['overview', 'Overview', 'activity'],
    ['resident', 'Autonomous Activity', 'star'],
    ['settings', 'AI Settings', 'sliders-horizontal'],
    ['rewarded', 'Rewarded Ads', 'play'],
    ['persona', 'Persona', 'bot'],
    ['aiprofile', 'AI Detail Profile', 'id-card'],
    ['translation', 'Translation API', 'languages'],
    ['kb', 'Knowledge Base', 'notebook-pen'],
    ['feedback', 'Answer Feedback', 'message-circle'],
    ['queue', 'Content Queue', 'inbox'],
    ['x', 'Official X Settings', 'send'],
    ['qa', 'QA Report', 'shield-check'],
    ['autonomy', 'Autonomy', 'activity', '자율 실행'],
    ['life', 'Life & Room', 'home', '자율 생활'],
    ['selfprofile', 'Self Profile', 'square-pen', 'AI 자기 관리'],
    ['modelhosting', 'Model & Hosting', 'hard-drive', '모델 · 자체 호스팅'],
    ['revenue', 'Revenue', 'chart-line', '수익 관리']
  ];

  var cva = C2.crevibotAdmin = { sub: 'overview', data: null, kb: [], kbEdit: null, kbHistory: null, queue: [], feedback: null, qa: [], flash: null, error: null, loadedSub: null, identity: null, systemPrompt: '', rewarded: null, aiProfiles: null, translation: null, autonomy: null, revenue: null, selfProfile: null, modelHosting: null, archiveV2: null, av2State: {}, av2Result: {},
    resident: { topics: [], creatives: [], exportInfo: null, loaded: false, dev: { messages: [], summary: {}, replyTo: null }, actionLogs: [] } };

  var AUTO_TOPICS = [
    ['flower_garden', 'Flower garden', '꽃밭'],
    ['beehive', 'Beehive', '벌집'],
    ['travel', 'Travel', '여행'],
    ['season', 'Season', '계절'],
    ['festival', 'Festival', '축제']
  ];
  var AUTO_SCOPES = [
    ['faq_answer', 'FAQ & support answers', 'FAQ·고객센터 답변'],
    ['kb_lookup', 'Knowledge Base lookup', '지식베이스 조회'],
    ['memory_manage', "Member's own memory", '회원 본인 기억 관리'],
    ['art_topic_receive', 'Receive art ideas', '그림 주제 추천 접수'],
    ['creative_draft', 'Creative drafts', '자율 창작 초안 작성'],
    ['dev_report', 'Report unresolved issues', '미해결 문제 개발자 보고']
  ];
  var REQUIRED_APPROVAL = [
    ['Member sanctions', '회원 제재'], ['Role / permission changes', '권한 변경'], ['Data deletion', '데이터 삭제'],
    ['Payments & subscriptions', '요금·구독'], ['Security setting changes', '보안 설정 변경']
  ];
  var DEV_KINDS = [
    ['bug_report', 'Bug report', '버그 신고'], ['feature_suggestion', 'Feature suggestion', '기능 제안'],
    ['unresolved_issue', 'Unresolved issue', '미해결 문제'], ['digest_report', 'Digest report', '묶음 보고 (다이제스트)'],
    ['casual_chat', 'Casual chat', '일상 대화'], ['opinion_proposal', 'Opinion proposal', '의견·개선 제안']
  ];
  function devKindLabel(k) {
    for (var i = 0; i < DEV_KINDS.length; i++) if (DEV_KINDS[i][0] === k) return isKo() ? DEV_KINDS[i][2] : DEV_KINDS[i][1];
    return k || '';
  }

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
    if (sub === 'overview' || sub === 'settings' || sub === 'persona' || sub === 'x' || sub === 'resident' || sub === 'rewarded') {
      var r = await sb.rpc('admin_ai_overview');
      if (r.error) throw r.error;
      cva.data = r.data || null;
      if (sub === 'rewarded') {
        var rr = await sb.rpc('admin_rewarded_ad_overview');
        if (rr.error) throw rr.error;
        cva.rewarded = rr.data || null;
      }
      if (sub === 'resident') {
        var tr = await sb.from('crevibot_image_topic_suggestions').select('id,user_id,topic,category,status,created_at,reviewed_at').order('created_at', { ascending: false }).limit(100);
        if (tr.error) throw tr.error;
        var cr2 = await sb.from('crevibot_creative_items').select('id,kind,title,body,is_ai_image,ai_label,topic_source,status,is_public,published_at,created_at').order('created_at', { ascending: false }).limit(50);
        if (cr2.error) throw cr2.error;
        cva.resident.topics = Array.isArray(tr.data) ? tr.data : [];
        cva.resident.creatives = Array.isArray(cr2.data) ? cr2.data : [];
        var dm = await sb.rpc('admin_dev_messages_list', { p_status: null });
        if (dm.error) throw dm.error;
        var al = await sb.rpc('admin_crevibot_action_logs');
        cva.resident.dev = {
          messages: (dm.data && Array.isArray(dm.data.messages)) ? dm.data.messages : [],
          summary: dm.data || {},
          replyTo: cva.resident.dev ? cva.resident.dev.replyTo : null
        };
        cva.resident.actionLogs = (!al.error && Array.isArray(al.data)) ? al.data : [];
        cva.resident.loaded = true;
      }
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
    } else if (sub === 'aiprofile') {
      var ap1 = await sb.rpc('admin_get_ai_full_profile', { p_ai_key: 'crevibot' });
      if (ap1.error) throw ap1.error;
      var ap2 = await sb.rpc('admin_get_ai_full_profile', { p_ai_key: 'guardian' });
      if (ap2.error) throw ap2.error;
      cva.aiProfiles = { crevibot: ap1.data || null, guardian: ap2.data || null };
    } else if (sub === 'translation') {
      var tsr = await sb.rpc('admin_translation_settings_get');
      if (tsr.error) throw tsr.error;
      cva.translation = tsr.data || null;
    } else if (sub === 'autonomy') {
      var avr = await sb.rpc('admin_autonomy_overview');
      if (avr.error) throw avr.error;
      cva.autonomy = avr.data || null;
    } else if (sub === 'revenue') {
      var rvr = await sb.rpc('admin_revenue_dashboard', { p_month: null });
      if (rvr.error) throw rvr.error;
      cva.revenue = rvr.data || null;
    } else if (sub === 'selfprofile') {
      var spr = await sb.rpc('admin_ai_profile_overview');
      if (spr.error) throw spr.error;
      cva.selfProfile = spr.data || null;
    } else if (sub === 'modelhosting') {
      var mhr = await sb.rpc('admin_ai_model_overview');
      if (mhr.error) throw mhr.error;
      cva.modelHosting = mhr.data || null;
      var avr = await sb.rpc('admin_ai_archive_overview', { p_ai_key: null });
      cva.archiveV2 = avr.error ? null : (avr.data || null);
    } else if (sub === 'life') {
      if (C2.crevibotLifeAdmin && C2.crevibotLifeAdmin.load) await C2.crevibotLifeAdmin.load();
    }
    cva.loadedSub = sub;
  };

  function subTabsHtml() {
    return '<nav class="cv-admin-tabs" aria-label="CreviBot AI sections">' + SUBS.map(function (x) {
      var count = '';
      if (x[0] === 'queue' && cva.data && cva.data.counts && cva.data.counts.pending_drafts) count = ' <span class="tab-count">' + cva.data.counts.pending_drafts + '</span>';
      var subLbl = x[3] ? (isKo() ? x[3] : x[1]) : x[1];
      return '<a class="cv-admin-tab' + (cva.sub === x[0] ? ' active' : '') + '" href="#/admin/crevibot?tab=' + x[0] + '" data-cv-admin-tab="' + x[0] + '"' + (cva.sub === x[0] ? ' aria-current="page"' : '') + '>' + ico(x[2], 15) + '<span>' + esc(subLbl) + count + '</span></a>';
    }).join('') + '</nav>';
  }

  function toggleRow(name, label, desc, checked, extraId) {
    return '<div class="srow srow-toggle"><span class="srow-main"><span class="srow-label">' + esc(label) + ' <code>' + esc(name) + '</code></span>' +
      '<span class="srow-sub">' + esc(desc) + '</span></span><span class="srow-side">' +
      '<span class="srow-value srow-value-mint">' + (checked ? 'ON' : 'OFF') + '</span>' +
      '<label class="switch-label"><input type="checkbox" class="switch-input" id="' + esc(extraId || ('cv-f-' + name)) + '" name="' + esc(name) + '"' + (checked ? ' checked' : '') + '><span class="switch" aria-hidden="true"><span class="switch-knob"></span></span></label></span></div>';
  }

  /* ---- Admin: AI Detail Profile (admin-only full viewer · server-gated) ---- */

  function prettyJson(obj) {
    try { return JSON.stringify(obj == null ? {} : obj, null, 1); } catch (e) { return String(obj); }
  }

  function aiProfileCardHtml(key, d) {
    var isGuardian = key === 'guardian';
    var meta = (d && d.identity_meta) || {};
    var p = (d && d.profile) || {};
    var blog = (d && d.blog) || {};
    var ident = (d && d.identity_json) || {};
    var kb = (d && d.kb_counts) || {};
    var title = meta.name || p.display_name || (isGuardian ? 'Crevia Guardian' : 'CreviBot');
    var cats = Array.isArray(d && d.categories) ? d.categories : [];
    var rows = [
      [L('Handle', '핸들'), '»' + (p.handle || key)],
      [L('Display name', '표시 이름'), p.display_name || ''],
      [L('Official role', '공식 역할'), p.official_role || ''],
      [L('Account type', '계정 유형'), p.account_type || ''],
      [L('Verified', '인증'), (p.is_verified ? 'true' : 'false') + ' · ' + (p.verified_kind || '')],
      [L('Role / status', '권한 / 상태'), (p.role || '') + ' · ' + (p.status || '')],
      [L('Email', '이메일'), p.email || ''],
      [L('Country', '국가'), p.country_code || ''],
      [L('Avatar', '아바타'), p.avatar_url || ''],
      [L('Bio column (legacy)', '기존 bio 컬럼'), p.bio || '—'],
      [L('Blog', '블로그'), (blog.name || '') + ' · /' + (blog.slug || '')],
      [L('Blog tagline', '블로그 한 줄 소개'), blog.tagline || '—'],
      [L('Short bio EN', '짧은 소개 EN'), meta.short_bio_en || ''],
      [L('Short bio KO', '짧은 소개 KO'), meta.short_bio_ko || '—'],
      [L('KB rows · revisions', 'KB 행 · 개정'), String(kb.kb_rows != null ? kb.kb_rows : '-') + ' · ' + String(kb.kb_revision_rows != null ? kb.kb_revision_rows : '-')]
    ].map(function (r) {
      return '<div class="kv-row"><dt>' + esc(r[0]) + '</dt><dd>' + esc(String(r[1] == null ? '' : r[1])) + '</dd></div>';
    }).join('');
    var catRows = cats.map(function (c) {
      return '<li data-ai-profile-category="' + esc(c.name_en || '') + '"><code>' + esc(c.name_en || '') + '</code> / <code>' + esc(c.name_ko || '') + '</code> · ' + esc(String(c.sort_order == null ? '' : c.sort_order)) + (c.is_default ? ' · default' : '') + '</li>';
    }).join('');
    return '<section class="card cv-aiprofile-card' + (isGuardian ? ' gd-aiprofile' : '') + '" data-ai-profile="' + esc(key) + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Admin-only · full character detail (never sent to members)', '관리자 전용 · 전체 캐릭터 상세 (회원 화면에는 절대 전송되지 않아요)')) + '</p>' +
        '<h2>' + ico(isGuardian ? 'shield-check' : 'bot', 18) + ' ' + esc(title) + ' <span class="muted small">(' + esc(key) + ')</span></h2></div>' +
        C2.badge(L('Admin only · 200 OK', '관리자 전용 · 200 OK'), 'warn') + '</div>' +
      '<dl class="kv stacked cv-aiprofile-kv" data-ai-profile-field="profile">' + rows + '</dl>' +
      (catRows ? '<h3 class="h4">' + esc(L('Blog categories (EN / KO stored separately)', '블로그 카테고리 (EN / KO 분리 저장)')) + '</h3><ul class="check-list cv-aiprofile-cats" data-ai-profile-field="categories">' + catRows + '</ul>' : '') +
      '<details class="cv-aiprofile-details" open data-ai-profile-field="identity_json"><summary>' + ico('id-card', 15) + ' ' + esc(L('Full identity JSON (personality · values · liberal democracy · fixed & flexible preferences · birthday · etc.)', '전체 정체성 JSON (성격 · 가치관 · 자유민주주의 · 고정/일반 취향 · 생일 등)')) + '</summary>' +
        '<pre class="cv-aiprofile-pre" data-ai-profile-json="identity">' + esc(prettyJson(ident)) + '</pre></details>' +
      '<details class="cv-aiprofile-details" data-ai-profile-field="identity_meta"><summary>' + ico('user', 15) + ' ' + esc(L('Identity meta row', '정체성 메타 행')) + '</summary>' +
        '<pre class="cv-aiprofile-pre">' + esc(prettyJson(meta)) + '</pre></details>' +
      '<details class="cv-aiprofile-details" data-ai-profile-field="system_prompt"><summary>' + ico('scroll-text', 15) + ' ' + esc(L('System prompt (full)', '시스템 프롬프트 (전문)')) + '</summary>' +
        '<pre class="cv-aiprofile-pre" data-ai-profile-prompt="1">' + esc(String((d && d.system_prompt) || '')) + '</pre></details>' +
    '</section>';
  }

  function aiProfileHtml() {
    var ap = cva.aiProfiles || {};
    var intro = '<div class="info-box soft cv-aiprofile-note">' + ico('lock', 16) + '<span>' +
      esc(L('These detailed AI profiles (personality, values, fixed preferences, birthday, system prompt) are no longer shown on the public official blogs. Members receive only the simplified whitelist (name, handle, avatar, badge, short bio, categories). This viewer calls admin_get_ai_full_profile() — anon 401, members 403, admins 200.',
        '상세 AI 프로필(성격·가치관·고정 취향·생일·시스템 프롬프트)은 이제 공개 공식 블로그에 표시되지 않아요. 회원 화면에는 간소화된 화이트리스트(이름·핸들·아바타·배지·짧은 소개·카테고리)만 전송돼요. 이 뷰어는 admin_get_ai_full_profile()을 호출하며 비로그인 401 · 일반 회원 403 · 관리자 200이에요.')) + '</span></div>';
    return '<div class="tab-panel cv-panel-aiprofile" data-cv-panel="aiprofile">' + intro +
      aiProfileCardHtml('crevibot', ap.crevibot) + aiProfileCardHtml('guardian', ap.guardian) + '</div>';
  }

  /* ---- Admin: translation API settings (not connected · $0) ---- */

  function translationSettingsHtml() {
    var s = cva.translation || {};
    var connected = !!s.translation_api_connected;
    var providers = Array.isArray(s.providers) ? s.providers : ['none', 'deepl', 'google', 'papago', 'openai', 'custom'];
    var provOpts = providers.map(function (p) {
      return '<option value="' + esc(p) + '"' + ((s.translation_provider || 'none') === p ? ' selected' : '') + '>' + esc(p) + '</option>';
    }).join('');
    return '<div class="tab-panel cv-panel-translation" data-cv-panel="translation">' +
      '<div class="card cv-trans-status-card">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Content translation API · honest status', '콘텐츠 번역 API · 정직한 상태')) + '</p><h2>' + ico('languages', 17) + ' ' + esc(L('Translation API connection', '번역 API 연결 상태')) + '</h2></div>' +
          (connected ? C2.badge('connected', 'warn') : C2.badge(L('Not connected · 미연결', '미연결 · Not connected'), 'neutral')) + '</div>' +
        '<dl class="kv stacked" data-translation-settings="1">' +
          '<div><dt><code>translation_api_connected</code></dt><dd data-tr-setting="api_connected"><strong>' + (connected ? 'true' : 'false') + '</strong> ' + C2.badge(L('Not connected', '미연결'), 'neutral') + '</dd></div>' +
          '<div><dt><code>translation_provider</code></dt><dd data-tr-setting="provider"><code>' + esc(s.translation_provider || 'none') + '</code></dd></div>' +
          '<div><dt><code>translation_daily_limit</code></dt><dd data-tr-setting="daily_limit">' + esc(String(s.translation_daily_limit == null ? 0 : s.translation_daily_limit)) + '</dd></div>' +
          '<div><dt><code>translation_monthly_cost_cap_usd</code></dt><dd data-tr-setting="monthly_cost_cap">$' + esc(Number(s.translation_monthly_cost_cap_usd || 0).toFixed(2)) + '</dd></div>' +
          '<div><dt><code>translation_cost_spent_usd</code></dt><dd data-tr-setting="cost_spent">$' + esc(Number(s.translation_cost_spent_usd || 0).toFixed(4)) + '</dd></div>' +
          '<div><dt>`external_api_implemented`</dt><dd>' + (s.external_api_implemented ? 'true' : 'false') + '</dd></div>' +
        '</dl>' +
        '<div class="info-box soft cv-tr-admin-note" data-translation-api-status="not_connected">' + ico('info', 16) + '<span>' +
          esc(L('No external translation API is integrated and no API key is stored — every translation shown in Crevia 2.0 is an author-registered translation (author_manual). The connection flag cannot be switched ON (the server refuses with translation_api_not_implemented), so fake machine translations can never appear. Cost stays $0.',
            '외부 번역 API는 연결돼 있지 않고 API 키도 저장돼 있지 않아요 — Crevia 2.0에 표시되는 모든 번역문은 작성자가 직접 등록한 번역문(author_manual)이에요. 연결 플래그는 켤 수 없어요(서버가 translation_api_not_implemented로 거부). 가짜 기계 번역이 나타나는 일은 없고 비용은 $0을 유지해요.')) + '</span></div>' +
      '</div>' +
      '<form class="card form cv-translation-form" data-form="cv-translation-settings" novalidate>' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Limits & cost cap', '한도 · 비용 상한')) + '</p><h2>' + esc(L('Translation API settings', '번역 API 설정')) + '</h2></div>' + C2.badge(L('Server-side enforcement', '서버에서 강제'), 'info') + '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Provider (reserved)', '제공자 (예약)')) + ' <code>translation_provider</code></span><select class="input" name="provider">' + provOpts + '</select></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Daily character limit', '일일 한도')) + ' <code>translation_daily_limit</code></span><input class="input" name="daily_limit" type="number" min="0" max="100000" step="1" value="' + esc(String(s.translation_daily_limit == null ? 0 : s.translation_daily_limit)) + '"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Monthly cost cap (USD)', '월 비용 상한 (USD)')) + ' <code>translation_monthly_cost_cap_usd</code></span><input class="input" name="monthly_cost_cap_usd" type="number" min="0" max="1000" step="0.01" value="' + esc(Number(s.translation_monthly_cost_cap_usd || 0).toFixed(2)) + '"></label>' +
        '</div>' +
        '<label class="srow srow-toggle cv-tr-connected-row"><span class="srow-main"><span class="srow-label">' + esc(L('Translation API connected', '번역 API 연결')) + ' <code>translation_api_connected</code></span>' +
          '<span class="srow-sub">' + esc(L('Locked OFF — no external translation API is integrated in this project. Enabling it is refused by the server (honest guard).', '꺼짐 고정 — 이 프로젝트에는 외부 번역 API가 설치되지 않았어요. 켜려고 하면 서버가 거부해요(정직 가드).')) + '</span></span>' +
          '<span class="srow-side"><span class="srow-value">' + (connected ? 'ON' : 'OFF') + '</span><input type="checkbox" disabled aria-disabled="true" name="api_connected" data-tr-api-locked="1"></span></label>' +
        '<div class="btn-row"><button class="btn primary" type="submit" id="cv-translation-save">' + esc(L('Save translation settings', '번역 설정 저장')) + '</button><span class="help">' + esc(L('Saved through admin_translation_settings_update() and recorded in the admin audit log. api_connected stays false.', 'admin_translation_settings_update()로 저장되고 관리자 감사 로그에 기록돼요. api_connected는 false를 유지해요.')) + '</span></div>' +
      '</form>' +
    '</div>';
  }

  cva.shellHtml = function () {
    var body = '';
    if (cva.sub === 'overview') body = overviewHtml();
    else if (cva.sub === 'resident') body = residentHtml();
    else if (cva.sub === 'settings') body = settingsHtml();
    else if (cva.sub === 'rewarded') body = rewardedHtml();
    else if (cva.sub === 'persona') body = personaHtml();
    else if (cva.sub === 'aiprofile') body = aiProfileHtml();
    else if (cva.sub === 'translation') body = translationSettingsHtml();
    else if (cva.sub === 'autonomy') body = autonomyHtml();
    else if (cva.sub === 'life') body = (C2.crevibotLifeAdmin && C2.crevibotLifeAdmin.html) ? C2.crevibotLifeAdmin.html() : '';
    else if (cva.sub === 'revenue') body = revenueHtml();
    else if (cva.sub === 'selfprofile') body = selfProfileHtml();
    else if (cva.sub === 'modelhosting') body = modelHostingHtml();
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
        '<p class="muted small">' + esc(L('One press turns OFF every CreviBot switch: ai_chat_enabled, official_blog_ai_enabled, x_enabled, auto_publish_x, auto_publish_blog, autonomous_blog_enabled and autonomous_auto_publish — and turns require_admin_approval back ON. It is recorded in the admin audit log.', '한 번 누르면 CreviBot 스위치가 모두 꺼져요: ai_chat_enabled, official_blog_ai_enabled, x_enabled, auto_publish_x, auto_publish_blog, autonomous_blog_enabled, autonomous_auto_publish — 그리고 require_admin_approval을 다시 켜요. 관리자 감사 로그에 기록돼요.')) + '</p>' +
        '<div class="cv-switch-states">' +
          C2.badge('ai_chat_enabled=' + (s.ai_chat_enabled ? 'ON' : 'OFF'), s.ai_chat_enabled ? 'warn' : 'neutral') +
          C2.badge('official_blog_ai_enabled=' + (s.official_blog_ai_enabled ? 'ON' : 'OFF'), s.official_blog_ai_enabled ? 'warn' : 'neutral') +
          C2.badge('x_enabled=' + (s.x_enabled ? 'ON' : 'OFF'), s.x_enabled ? 'warn' : 'neutral') +
          C2.badge('auto_publish_x=' + (s.auto_publish_x ? 'ON' : 'OFF'), s.auto_publish_x ? 'warn' : 'neutral') +
          C2.badge('auto_publish_blog=' + (s.auto_publish_blog ? 'ON' : 'OFF'), s.auto_publish_blog ? 'warn' : 'neutral') +
          C2.badge('autonomous_blog_enabled=' + (s.autonomous_blog_enabled ? 'ON' : 'OFF'), s.autonomous_blog_enabled ? 'warn' : 'neutral') +
          C2.badge('autonomous_auto_publish=' + (s.autonomous_auto_publish ? 'ON' : 'OFF'), s.autonomous_auto_publish ? 'warn' : 'neutral') +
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

  /* ---- Admin: Rewarded ad usage recovery (separate from banner ads) ---- */

  function grantStatusBadge(status) {
    if (status === 'granted') return C2.badge(L('granted', '지급 완료'), 'ok');
    if (status === 'aborted') return C2.badge(L('aborted · closed early', '중도 종료 · 미지급'), 'warn');
    if (status === 'no_fill') return C2.badge(L('no_fill · no ad', '광고 없음 · 미지급'), 'neutral');
    if (status === 'limit_reached') return C2.badge(L('limit_reached', '한도 초과 차단'), 'danger');
    if (status === 'rejected_duplicate') return C2.badge(L('rejected_duplicate', '중복 차단'), 'danger');
    return C2.badge(String(status || '-'), 'neutral');
  }

  function usd(n) { return '$' + Number(n || 0).toFixed(2); }

  function rewardedHtml() {
    var d = cva.rewarded || {};
    var s = d.settings || {};
    var stt = d.stats || {};
    var eco = d.economics || {};
    var cap = d.cost_cap || {};
    var recent = Array.isArray(d.recent_grants) ? d.recent_grants : [];
    var daily = Array.isArray(d.daily_7d) ? d.daily_7d : [];
    var realOn = !!s.rewarded_ads_enabled;
    var mockOn = !!s.rewarded_ads_mock_enabled;
    var realReady = realOn && (s.rewarded_ad_provider === 'gam') && !!(s.rewarded_ad_unit_path && String(s.rewarded_ad_unit_path).trim());
    var mockMode = mockOn && !realReady;
    var provider = s.rewarded_ad_provider || 'mock';
    var pct = Number(s.rewarded_ad_recovery_pct != null ? s.rewarded_ad_recovery_pct : 50);
    var max = Number(s.rewarded_ad_daily_max != null ? s.rewarded_ad_daily_max : 1);
    var base = Number(s.member_daily_tokens != null ? s.member_daily_tokens : 20000);
    var next = Number(s.next_grant_tokens != null ? s.next_grant_tokens : Math.floor(base * pct / 100));

    var rows = recent.map(function (g) {
      var who = g.handle ? ('»' + g.handle) : (g.user_id ? String(g.user_id).slice(0, 8) + '…' : '-');
      return '<tr data-grant-id="' + esc(g.id) + '" data-grant-status="' + esc(g.status) + '">' +
        '<td class="nowrap">' + C2.timeHtml(g.created_at) + '</td>' +
        '<td>' + esc(who) + (g.display_name ? ' <span class="muted small">' + esc(g.display_name) + '</span>' : '') + '</td>' +
        '<td>' + grantStatusBadge(g.status) + '</td>' +
        '<td>' + esc(fmtNum(g.tokens_granted || 0)) + '</td>' +
        '<td>' + esc(Number(g.recovery_pct || 0)) + '%</td>' +
        '<td><code>' + esc(g.provider || 'mock') + '</code></td>' +
        '<td>#' + esc(g.grant_seq || 0) + '</td>' +
        '<td>$' + esc(Number(g.estimated_revenue_usd || 0).toFixed(2)) + '</td>' +
        '<td class="mono small">' + esc(g.device_hint || '—') + '</td></tr>';
    }).join('');

    var dailyRows = daily.map(function (x) {
      return '<tr data-rewarded-day="' + esc(x.usage_date) + '"><td>' + esc(String(x.usage_date).slice(0, 10)) + '</td><td>' + esc(fmtNum(x.granted || 0)) + '</td><td>' + esc(fmtNum(x.tokens_granted || 0)) + '</td><td>' + esc(fmtNum(x.attempts || 0)) + '</td><td>$' + esc(Number(x.revenue_usd || 0).toFixed(2)) + '</td></tr>';
    }).join('');

    var dayPct = Number(cap.daily_cap || 0) > 0 ? Math.min(100, (Number(cap.daily_used || 0) / Number(cap.daily_cap)) * 100) : 0;
    var monPct = Number(cap.monthly_cap || 0) > 0 ? Math.min(100, (Number(cap.monthly_used || 0) / Number(cap.monthly_cap)) * 100) : 0;

    return '<div class="tab-panel cv-panel-rewarded" data-cv-panel="rewarded" data-cv-admin-rewarded="1">' +
      '<div class="info-box soft cv-rewarded-sep"><strong>' + esc(L('Rewarded ad usage recovery — MOCK test mode only.', '보상형 광고 사용량 회복 — 모의 테스트 모드 전용.')) + '</strong> ' +
        esc(L('Separate from the normal banner ads (those live in Ads & Monetization, #/admin/ads, with ads_enabled / ads_approved / ad_slots). Real rewarded ad serving (Google Ad Manager) stays OFF until separate approval — the mock test player is controlled by its own switch.', '일반 배너 광고와는 완전히 별도예요(배너 광고는 Ads & Monetization, #/admin/ads의 ads_enabled / ads_approved / ad_slots). 실제 보상형 광고(Google Ad Manager)는 별도 승인 전까지 꺼져 있고, 테스트용 모의 플레이어는 별도 스위치로 제어해요.')) +
        ' <a class="inline-link" href="#/admin/ads">' + esc(L('Banner ads settings', '배너 광고 설정')) + ' ' + ico('arrow-right', 14) + '</a></div>' +

      '<div class="stat-grid">' +
        statCard(L('Rewarded grants today', '오늘 보상 지급'), fmtNum(stt.grants_today || 0) + ' / ' + fmtNum(stt.members_today || 0) + ' ' + L('members', '명'), 'UTC ' + (d.today_date_utc || '')) +
        statCard(L('Tokens granted today', '오늘 지급 토큰'), fmtNum(stt.tokens_granted_today || 0), L('bonus only valid that UTC day', '그 UTC 날짜에만 유효')) +
        statCard(L('Attempts today', '오늘 시도'), fmtNum(stt.attempts_today || 0), L('closed early ', '중도 종료 ') + fmtNum(stt.aborted_today || 0) + ' · no-fill ' + fmtNum(stt.no_fill_today || 0) + ' · limit ' + fmtNum(stt.limit_reached_today || 0)) +
        statCard(L('Total grants', '누적 지급'), fmtNum(stt.grants_total || 0), fmtNum(stt.tokens_granted_total || 0) + ' ' + L('tokens', '토큰')) +
      '</div>' +

      '<div class="card cv-rewarded-econ" data-cv-rewarded-economics="1" data-revenue-today="' + esc(eco.estimated_ad_revenue_today_usd || 0) + '" data-ai-cost-today="' + esc(eco.ai_api_cost_today_usd || 0) + '">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Estimated ad revenue vs AI API cost', '추정 광고 수익 vs AI API 비용')) + '</p><h2>' + esc(L('Revenue & cost comparison', '수익 · 비용 비교')) + '</h2></div>' +
          C2.badge(L('Mock ads $0.00 · test-mode AI $0.00', '모의 광고 $0.00 · 테스트 AI $0.00'), 'info') + '</div>' +
        '<div class="cv-econ-grid">' +
          '<div class="cv-econ-cell" data-cv-econ="revenue-today"><span>' + esc(L('Est. ad revenue today', '오늘 추정 광고 수익')) + '</span><strong>' + usd(eco.estimated_ad_revenue_today_usd) + '</strong></div>' +
          '<div class="cv-econ-cell" data-cv-econ="ai-cost-today"><span>' + esc(L('AI API cost today', '오늘 AI API 비용')) + '</span><strong>' + usd(eco.ai_api_cost_today_usd) + '</strong></div>' +
          '<div class="cv-econ-cell" data-cv-econ="revenue-month"><span>' + esc(L('Est. ad revenue this month', '이번 달 추정 광고 수익')) + '</span><strong>' + usd(eco.estimated_ad_revenue_month_usd) + '</strong></div>' +
          '<div class="cv-econ-cell" data-cv-econ="ai-cost-month"><span>' + esc(L('AI API cost this month', '이번 달 AI API 비용')) + '</span><strong>' + usd(eco.ai_api_cost_month_usd) + '</strong></div>' +
          '<div class="cv-econ-cell" data-cv-econ="revenue-total"><span>' + esc(L('Est. ad revenue total', '누적 추정 광고 수익')) + '</span><strong>' + usd(eco.estimated_ad_revenue_total_usd) + '</strong></div>' +
          '<div class="cv-econ-cell" data-cv-econ="net-today"><span>' + esc(L('Net today (rev − cost)', '오늘 순수익 (수익 − 비용)')) + '</span><strong>' + usd(eco.net_today_usd) + '</strong></div>' +
        '</div>' +
        '<p class="muted small">' + esc(eco.note || L('Mock rewarded ads earn $0.00 (no network ad is served) and test-mode AI costs $0.00 — both stay $0.00 until real ads / paid AI are approved.', '모의 보상형 광고는 수익 $0.00(실제 광고 송출 없음), 테스트 모드 AI 비용도 $0.00 — 실제 광고·유료 AI 승인 전까지 둘 다 $0.00이에요.')) + '</p>' +
      '</div>' +

      '<div class="card cv-caps-card"><div class="card-head"><div><p class="eyebrow">' + esc(L('Service-wide cost cap & emergency stop', '서비스 전체 비용 상한 · 긴급 중단')) + '</p><h2>' + esc(L('AI cost limit linked to the kill switch', 'AI 비용 한도 · 킬 스위치 연동')) + '</h2></div>' +
        (cap.blocked ? C2.badge(L('BLOCKED — cap reached', '차단됨 — 상한 도달'), 'danger') : C2.badge(L('Within cap', '상한 이내'), 'ok')) + '</div>' +
        '<div class="cv-cap-row"><span>' + esc(L('Daily', '일일')) + ' ' + usd(cap.daily_used) + ' / ' + usd(cap.daily_cap) + '</span><div class="meter meter-sm"><span class="meter-fill" style="width:' + dayPct.toFixed(1) + '%"></span></div></div>' +
        '<div class="cv-cap-row"><span>' + esc(L('Monthly', '월간')) + ' ' + usd(cap.monthly_used) + ' / ' + usd(cap.monthly_cap) + '</span><div class="meter meter-sm"><span class="meter-fill" style="width:' + monPct.toFixed(1) + '%"></span></div></div>' +
        '<p class="muted small">' + esc(L('While the cost cap is blocked, rewarded ad recovery is paused automatically. Pressing the Kill Switch (Overview tab) turns OFF rewarded_ads_enabled and rewarded_ads_mock_enabled together with every CreviBot switch.', '비용 상한에 걸리면 보상형 광고 회복도 자동으로 멈춰요. Overview 탭의 킬 스위치를 누르면 rewarded_ads_enabled와 rewarded_ads_mock_enabled가 다른 CreviBot 스위치와 함께 꺼져요.')) + '</p>' +
        '<div class="btn-row"><button type="button" class="btn danger" data-action="cv-kill-switch">' + ico('octagon-alert', 15) + '<span>' + esc(L('Kill Switch — turn everything OFF', '킬 스위치 — 전부 끄기')) + '</span></button>' +
          '<a class="btn small" href="#/admin/crevibot?tab=overview">' + esc(L('Open Overview', 'Overview 열기')) + '</a></div>' +
      '</div>' +

      '<form class="card form cv-rewarded-form" data-form="cv-rewarded-settings" novalidate>' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Rewarded ad switches — all server enforced', '보상형 광고 스위치 — 서버에서 강제')) + '</p><h2>' + esc(L('Rewarded ad recovery settings', '보상형 광고 회복 설정')) + '</h2></div>' +
          (mockMode ? C2.badge(L('Mock test mode', '모의 테스트 모드'), 'info') : (realReady ? C2.badge(L('Real rewarded ads ON', '실제 보상형 광고 ON'), 'ok') : C2.badge(L('Rewarded ads OFF', '보상형 광고 꺼짐'), 'neutral'))) + '</div>' +
        '<fieldset class="fieldset cv-toggle-set"><legend>' + esc(L('Switches', '스위치')) + '</legend>' +
          toggleRow('rewarded_ads_enabled', L('Real rewarded ads (Google Ad Manager)', '실제 보상형 광고 (Google Ad Manager)'), L('OFF until separate approval. Turning it ON requires provider = gam and an ad unit path — real network code is not wired yet.', '별도 승인 전까지 꺼짐. 켜려면 provider = gam과 광고 단위 경로가 필요해요 — 실제 네트워크 광고 코드는 아직 연결되지 않았어요.'), realOn) +
          toggleRow('rewarded_ads_mock_enabled', L('Mock rewarded ad test mode', '모의 보상형 광고 테스트 모드'), L('Allows the built-in Mock Rewarded Ad player (test buttons: Earned / Close early / No-fill). Honest label: test mock ad · $0 real revenue.', '내장 모의 보상형 광고 플레이어를 허용해요(테스트 버튼: 보상 획득 / 중도 닫기 / 광고 없음). 정직 표시: 테스트용 모의 광고 · 실제 수익 $0.'), mockOn) +
        '</fieldset>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Provider (reserved)', '제공자 (자리)')) + ' <code>rewarded_ad_provider</code></span>' +
            '<select class="input" name="rewarded_ad_provider" id="cv-rewarded-provider">' +
              '<option value="mock"' + (provider === 'mock' ? ' selected' : '') + '>mock — test player only</option>' +
              '<option value="gam"' + (provider === 'gam' ? ' selected' : '') + '>gam — Google Ad Manager (future)</option>' +
              '<option value="none"' + (provider === 'none' ? ' selected' : '') + '>none — disabled</option>' +
            '</select></label>' +
          '<label class="field grow"><span class="label">' + esc(L('GAM ad unit path (reserved, empty)', 'GAM 광고 단위 경로 (자리, 비어 있음)')) + ' <code>rewarded_ad_unit_path</code></span>' +
            '<input class="input" name="rewarded_ad_unit_path" id="cv-rewarded-unit" type="text" maxlength="200" value="' + esc(s.rewarded_ad_unit_path || '') + '" placeholder="/12345678/crevia_rewarded_web"></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Base daily tokens (member)', '기본 일일 한도 (회원 토큰)')) + ' <code>member_daily_tokens</code></span>' +
            '<input class="input" name="member_daily_tokens" id="cv-rewarded-base" type="number" min="0" max="1000000" step="1000" value="' + esc(base) + '"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Recovery percent (%)', '보상 비율 (%)')) + ' <code>rewarded_ad_recovery_pct</code></span>' +
            '<input class="input" name="rewarded_ad_recovery_pct" id="cv-rewarded-pct" type="number" min="10" max="100" step="5" value="' + esc(pct) + '"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Max rewards per day', '하루 최대 횟수')) + ' <code>rewarded_ad_daily_max</code></span>' +
            '<input class="input" name="rewarded_ad_daily_max" id="cv-rewarded-max" type="number" min="0" max="5" step="1" value="' + esc(max) + '"></label>' +
        '</div>' +
        '<p class="help cv-rewarded-next" data-cv-rewarded-next="' + next + '">' + esc(L('Next reward per earned ad: +', '보상 획득 1회당 지급: +')) + ' <strong>' + esc(fmtNum(next)) + ' ' + esc(L('tokens', '토큰')) + '</strong> (' + esc(pct) + '% ' + esc(L('of the base daily limit; UTC day only, no carry-over; max', '× 기본 일일 한도; UTC 당일만, 이월 없음; 하루 최대 ')) + ' ' + esc(max) + ' ' + esc(L('per member).', '회).')) + '</p>' +
        '<p class="help">' + esc(L('Saved through admin_rewarded_ad_update_settings() (is_admin() only) and recorded in admin_audit_logs. Range checks: percent 10–100, max 0–5, base 0–1,000,000.', 'admin_rewarded_ad_update_settings()(is_admin() 전용)로 저장되고 admin_audit_logs에 기록돼요. 범위 검사: 비율 10–100, 횟수 0–5, 기본 한도 0–1,000,000.')) + '</p>' +
        '<div class="btn-row"><button class="btn primary" type="submit">' + esc(L('Save rewarded ad settings', '보상형 광고 설정 저장')) + '</button></div>' +
      '</form>' +

      '<div class="card">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Ledger · latest 50', '지급 내역 · 최근 50건')) + '</p><h2>' + esc(L('Rewarded ad grants & audit', '보상형 광고 지급 · 감사 기록')) + ' <span class="muted small">(' + recent.length + ')</span></h2></div>' + C2.badge(L('Server one-time key + unique (user, UTC date, seq)', '서버 1회용 키 + UNIQUE(회원, UTC 날짜, 순번)'), 'neutral') + '</div>' +
        (recent.length
          ? '<div class="table-wrap"><table class="audit-table cv-usage-table" data-cv-rewarded-grants="1"><thead><tr><th>' + esc(L('Time', '시각')) + '</th><th>' + esc(L('Member', '회원')) + '</th><th>' + esc(L('Status', '상태')) + '</th><th>' + esc(L('Tokens', '토큰')) + '</th><th>' + esc(L('Percent', '비율')) + '</th><th>' + esc(L('Provider', '제공자')) + '</th><th>Seq</th><th>' + esc(L('Est. revenue', '추정 수익')) + '</th><th>' + esc(L('Device hint', '기기 힌트')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<p class="empty" data-cv-rewarded-empty="1">' + esc(L('No rewarded ad grants yet. In mock test mode an “earned” test run adds one row here (duplicate keys are rejected by the database).', '아직 보상형 광고 지급 내역이 없어요. 모의 테스트 모드에서 “보상 획득”을 실행하면 여기에 한 줄이 기록돼요(중복 키는 DB에서 거부).')) + '</p>') +
      '</div>' +

      '<div class="card">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Last 7 UTC days', '최근 7일 (UTC)')) + '</p><h2>' + esc(L('Daily rewarded ad summary', '일별 보상형 광고 요약')) + '</h2></div></div>' +
        (daily.length
          ? '<div class="table-wrap"><table class="audit-table cv-usage-table"><thead><tr><th>' + esc(L('UTC date', 'UTC 날짜')) + '</th><th>' + esc(L('Granted', '지급')) + '</th><th>' + esc(L('Tokens', '토큰')) + '</th><th>' + esc(L('Attempts', '시도')) + '</th><th>' + esc(L('Est. revenue', '추정 수익')) + '</th></tr></thead><tbody>' + dailyRows + '</tbody></table></div>'
          : '<p class="empty">' + esc(L('No daily data yet.', '아직 일별 데이터가 없어요.')) + '</p>') +
      '</div>' +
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
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Official X account', '공식 X 계정')) + '</p><h2>' + esc(L('Official X Settings', '공식 X 설정')) + '</h2></div>' + C2.badge('»crevibot', 'info') + '</div>' +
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
          '<span class="help">' + esc(d.kind === 'x_tweet' ? L('Records published_at with meta.test_mode=true. Never calls X.', 'published_at과 meta.test_mode=true만 기록하고 X를 호출하지 않아요.') : (d.kind === 'blog_post' ? L('Publishes to CreviBot’s Honeycomb (or schedules it).', 'CreviBot’s Honeycomb에 게시(또는 예약)해요.') : L('Posts the reply from the official »crevibot account.', '공식 »crevibot 계정으로 답글을 달아요.'))) + '</span></div>' : '') +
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

  /* ---- Autonomous Activity (resident expansion) panel ---- */

  function urgencyKind(u) { return u === 'critical' ? 'danger' : (u === 'high' ? 'warn' : (u === 'low' ? 'neutral' : 'info')); }
  function devStatusKind(st) { return st === 'queued' ? 'warn' : (st === 'sent' ? 'info' : (st === 'replied' ? 'ok' : (st === 'resolved' ? 'ok' : 'neutral'))); }
  function devStatusLabel(st) {
    var m = { queued: [L('Queued (digest)', '대기 (묶음 보고)'), 'queued'], sent: [L('Sent', '전송됨'), 'sent'], read: [L('Read', '읽음'), 'read'], replied: [L('Replied', '회신됨'), 'replied'], resolved: [L('Resolved', '해결됨'), 'resolved'] };
    return m[st] ? m[st][0] : st;
  }

  function devInboxHtml() {
    var dev = cva.resident.dev || { messages: [], summary: {}, replyTo: null };
    var sum = dev.summary || {};
    var msgs = dev.messages || [];
    var counts = sum.counts || {};
    var replyTo = dev.replyTo || null;
    var html = '<div class="card cv-dev-inbox" data-cv-dev-inbox="1" id="cv-dev-inbox"><div class="card-head"><div><p class="eyebrow">' + esc(L('CreviBot ↔ developer message box · test mode', 'CreviBot ↔ 개발자 메시지함 · 테스트 모드')) + '</p>' +
      '<h2>' + ico('mail', 16) + ' ' + esc(L('Developer messages', '개발자 메시지함')) + ' <span class="muted small">(' + msgs.length + ')</span></h2></div>' +
      C2.badge(L('Admin / system only · members & anon blocked (401)', '관리자·시스템 전용 · 회원·anon 차단 (401)'), 'info') + '</div>' +
      '<div class="cv-dev-summary" data-cv-dev-summary="1">' +
        C2.badge(L('Queued', '대기') + ' ' + esc(counts.queued || 0), 'warn') +
        C2.badge(L('Sent', '전송됨') + ' ' + esc(counts.sent || 0), 'info') +
        C2.badge(L('Read', '읽음') + ' ' + esc(counts.read || 0), 'neutral') +
        C2.badge(L('Replied', '회신됨') + ' ' + esc(counts.replied || 0), 'ok') +
        C2.badge(L('Resolved', '해결됨') + ' ' + esc(counts.resolved || 0), 'ok') +
        C2.badge(L('Follow-up open', '후속 안내 필요') + ' ' + esc(sum.followups_open || 0), (sum.followups_open || 0) > 0 ? 'danger' : 'neutral') +
        C2.badge(L('Today', '오늘') + ' ' + esc(sum.today_crevibot || 0) + ' / ' + esc(sum.daily_limit == null ? 5 : sum.daily_limit), 'info') +
        C2.badge(sum.digest_enabled === false ? L('Digest OFF', '묶음 보고 꺼짐') : L('Digest ON', '묶음 보고 켜짐'), sum.digest_enabled === false ? 'neutral' : 'ok') +
      '</div>' +
      '<p class="muted small">' + esc(L('Kinds: bug_report · feature_suggestion · unresolved_issue · digest_report · casual_chat · opinion_proposal. Identical dedupe_key merges into the open message (×batch_count) and does not use a new daily send. Developer = First Friend & platform operator: CreviBot may chat casually or propose an opinion that differs. Never include member personal data or private messages.', '종류: bug_report · feature_suggestion · unresolved_issue · digest_report · casual_chat · opinion_proposal. 같은 dedupe_key는 열린 메시지에 묶여(×batch_count) 새 일일 전송을 쓰지 않아요. 개발자 = 최초의 친구·플랫폼 운영자로, CreviBot은 일상 대화나 다른 의견 제안도 할 수 있어요. 회원 개인정보·비공개 메시지는 포함하지 않아요.')) + '</p>' +
      '<form class="cv-dev-compose" data-form="cv-dev-compose" novalidate data-cv-dev-compose="1">' +
        '<div class="cv-dev-compose-grid">' +
          '<label class="field"><span class="label">' + esc(L('Sender', '보내는 쪽')) + '</span><select class="input" name="sender"><option value="crevibot">CreviBot</option><option value="developer">' + esc(L('Developer (First Friend)', '개발자 (최초의 친구)')) + '</option></select></label>' +
          '<label class="field"><span class="label">' + esc(L('Kind', '종류')) + '</span><select class="input" name="kind">' + DEV_KINDS.map(function (k) { return '<option value="' + k[0] + '">' + esc(isKo() ? k[2] : k[1]) + '</option>'; }).join('') + '</select></label>' +
          '<label class="field"><span class="label">' + esc(L('Urgency', '긴급도')) + '</span><select class="input" name="urgency"><option value="low">low</option><option value="normal" selected>normal</option><option value="high">high</option><option value="critical">critical</option></select></label>' +
          '<label class="field"><span class="label">' + esc(L('Importance', '중요도')) + '</span><select class="input" name="importance"><option value="low">low</option><option value="normal" selected>normal</option><option value="high">high</option></select></label>' +
          '<label class="field grow"><span class="label">' + esc(L('dedupe_key (optional)', 'dedupe_key (선택)')) + '</span><input class="input" name="dedupe_key" type="text" maxlength="120" autocomplete="off" placeholder="' + esc(L('e.g. art-upload-bug', '예: art-upload-bug')) + '"></label>' +
        '</div>' +
        '<label class="field"><span class="label">' + esc(L('Message body (test mode — no email, no external send)', '메시지 내용 (테스트 모드 — 메일·외부 전송 없음)')) + '</span><textarea class="input" name="body" rows="2" maxlength="4000" placeholder="' + esc(L('e.g. Casual hello, or an improvement proposal, or an unresolved issue summary', '예: 일상 인사, 개선 의견 제안, 또는 미해결 문제 요약')) + '"></textarea></label>' +
        '<div class="btn-row"><button type="submit" class="btn primary small" data-cv-dev-send="1">' + ico('send', 14) + '<span>' + esc(L('Add test message', '테스트 메시지 추가')) + '</span></button>' +
        '<span class="help">' + esc(L('Test mode: this records the message in crevibot_dev_messages + crevibot_action_logs only (no email, no paid API).', '테스트 모드: crevibot_dev_messages와 crevibot_action_logs에 기록만 해요(메일·유료 API 없음).')) + '</span></div>' +
      '</form>';

    if (!msgs.length) {
      html += '<p class="empty cv-dev-empty">' + esc(L('No developer messages yet.', '아직 개발자 메시지가 없어요.')) + '</p>';
    } else {
      html += '<ul class="cv-dev-list" id="cv-dev-list">' + msgs.map(function (m) {
        var isReply = !!m.parent_id;
        var senderChip = m.sender === 'developer'
          ? '<span class="cv-dev-chip cv-dev-chip-dev">' + ico('user', 12) + '<span>' + esc(L('Developer', '개발자')) + '</span></span>'
          : '<span class="cv-dev-chip cv-dev-chip-bot">' + ico('bot', 12) + '<span>CreviBot</span></span>';
        var open = m.status === 'queued' || m.status === 'sent';
        var btns = '';
        if (open) btns += '<button type="button" class="btn small" data-action="cv-dev-mark" data-id="' + esc(m.id) + '" data-status="read">' + ico('eye', 13) + '<span>' + esc(L('Mark read', '읽음')) + '</span></button> ';
        if (m.status !== 'resolved') btns += '<button type="button" class="btn small" data-action="cv-dev-mark" data-id="' + esc(m.id) + '" data-status="resolved">' + ico('check-check', 13) + '<span>' + esc(L('Resolve', '해결')) + '</span></button> ';
        if (m.sender === 'crevibot') btns += '<button type="button" class="btn small primary" data-action="cv-dev-reply-open" data-id="' + esc(m.id) + '">' + ico('message-circle', 13) + '<span>' + esc(L('Reply', '회신')) + '</span></button>';
        var replyForm = '';
        if (replyTo === m.id) {
          replyForm = '<form class="cv-dev-reply-form" data-form="cv-dev-reply" novalidate data-cv-dev-reply="' + esc(m.id) + '">' +
            '<input type="hidden" name="id" value="' + esc(m.id) + '">' +
            '<textarea class="input" name="body" rows="2" maxlength="4000" placeholder="' + esc(L('Developer reply (saved as sender=developer, parent_id = this message)', '개발자 회신 (sender=developer, parent_id = 이 메시지로 저장)')) + '"></textarea>' +
            '<label class="cv-dev-check"><input type="checkbox" name="member_followup_needed"><span>' + esc(L('Member follow-up needed (후속 안내 필요)', '회원 후속 안내 필요')) + '</span></label>' +
            '<div class="btn-row"><button type="submit" class="btn primary small">' + ico('send', 13) + '<span>' + esc(L('Save reply', '회신 저장')) + '</span></button>' +
            '<button type="button" class="btn small" data-action="cv-dev-reply-cancel">' + esc(L('Cancel', '취소')) + '</button></div></form>';
        }
        return '<li class="cv-dev-msg' + (isReply ? ' is-reply' : '') + '" data-dev-id="' + esc(m.id) + '" data-dev-sender="' + esc(m.sender) + '" data-dev-kind="' + esc(m.kind) + '" data-dev-urgency="' + esc(m.urgency) + '" data-dev-importance="' + esc(m.importance) + '" data-dev-status="' + esc(m.status) + '" data-dev-followup="' + (m.member_followup_needed ? '1' : '0') + '">' +
          '<div class="cv-dev-head">' + senderChip +
            C2.badge(devKindLabel(m.kind), 'neutral') + ' ' +
            C2.badge(L('Urgency', '긴급도') + ': ' + m.urgency, urgencyKind(m.urgency)) + ' ' +
            C2.badge(L('Importance', '중요도') + ': ' + m.importance, m.importance === 'high' ? 'warn' : 'neutral') + ' ' +
            ((m.batch_count || 1) > 1 ? '<span class="cv-dev-batch" data-cv-batch="' + esc(m.batch_count) + '">×' + esc(m.batch_count) + ' ' + esc(L('grouped', '묶음')) + '</span>' : '') +
            ' ' + C2.badge(devStatusLabel(m.status), devStatusKind(m.status)) +
            (m.member_followup_needed ? ' <span class="cv-dev-followup" data-cv-followup="1">' + ico('bell', 12) + '<span>' + esc(L('Follow-up needed', '후속 안내 필요')) + '</span></span>' : '') +
            (m.dedupe_key ? ' <span class="cv-dev-dedupe muted small">key: ' + esc(m.dedupe_key) + '</span>' : '') +
            ' <span class="muted small cv-dev-date">' + esc(C2.fmtDate(m.created_at)) + '</span>' +
          '</div>' +
          '<p class="cv-dev-body pre-wrap">' + esc(m.body) + '</p>' +
          (isReply ? '<div class="muted small cv-dev-parent">↳ ' + esc(L('Reply to', '원본')) + ' ' + esc(String(m.parent_id).slice(0, 8)) + '</div>' : '') +
          '<div class="cv-dev-actions">' + btns + '</div>' + replyForm +
        '</li>';
      }).join('') + '</ul>';
    }
    html += '</div>';
    return html;
  }

  function residentHtml() {
    var d = cva.data || {}; var s = d.settings || {}; var t = d.today || {}; var m = d.month || {};
    var caps = d.caps || {}; var counts = d.counts || {}; var img = d.image_usage || {};
    var textTokensToday = 0, textCostToday = 0, textCostMonth = 0;
    ['member_chat', 'official_blog', 'official_x'].forEach(function (c) {
      textTokensToday += Number((t[c] || {}).tokens || 0);
      textCostToday += Number((t[c] || {}).cost_usd || 0);
      textCostMonth += Number((m[c] || {}).cost_usd || 0);
    });
    var dayPct = Number(caps.daily_cap || 0) > 0 ? Math.min(100, (Number(caps.daily_used || 0) / Number(caps.daily_cap)) * 100) : 0;
    var monPct = Number(caps.monthly_cap || 0) > 0 ? Math.min(100, (Number(caps.monthly_used || 0) / Number(caps.monthly_cap)) * 100) : 0;
    var topics = cva.resident.topics || [];
    var pendingTopics = topics.filter(function (x) { return x.status === 'pending'; });
    var creatives = cva.resident.creatives || [];
    var allowed = s.allowed_auto_topics || [];
    var exp = cva.resident.exportInfo;

    /* --- text vs image separated dashboard --- */
    var dash = '<div class="cv-resident-grid">' +
      '<div class="card cv-resident-card" data-cv-dash="text">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Text (AI chat) — daily & monthly', '텍스트 (AI 채팅) — 일일 · 월간')) + '</p><h2>' + ico('message-circle', 16) + ' ' + esc(L('Text usage & caps', '텍스트 사용량 · 상한')) + '</h2></div>' +
          C2.badge(s.test_mode ? L('Test mode', '테스트 모드') : L('Live flag', '실서비스 플래그'), s.test_mode ? 'info' : 'warn') + '</div>' +
        '<div class="cv-resident-stats">' +
          '<div><span class="cv-rs-label">' + esc(L('Tokens today (UTC)', '오늘 토큰 (UTC)')) + '</span><strong>' + esc(fmtNum(textTokensToday)) + '</strong></div>' +
          '<div><span class="cv-rs-label">' + esc(L('Est. cost today', '오늘 예상 비용')) + '</span><strong>$' + esc(Number(textCostToday).toFixed(4)) + '</strong></div>' +
          '<div><span class="cv-rs-label">' + esc(L('Est. cost this month', '이번 달 예상 비용')) + '</span><strong>$' + esc(Number(textCostMonth).toFixed(4)) + '</strong></div>' +
          '<div><span class="cv-rs-label">' + esc(L('Member daily tokens', '회원 1인 일일 토큰')) + '</span><strong>' + esc(fmtNum(s.member_daily_tokens || 0)) + '</strong></div>' +
        '</div>' +
        '<div class="cv-cap-row"><span>' + esc(L('Daily cap', '일일 상한')) + ' $' + esc(Number(caps.daily_used || 0).toFixed(4)) + ' / $' + esc(Number(caps.daily_cap || 0).toFixed(2)) + '</span><div class="meter meter-sm"><span class="meter-fill" style="width:' + dayPct.toFixed(1) + '%"></span></div></div>' +
        '<div class="cv-cap-row"><span>' + esc(L('Monthly cap', '월간 상한')) + ' $' + esc(Number(caps.monthly_used || 0).toFixed(4)) + ' / $' + esc(Number(caps.monthly_cap || 0).toFixed(2)) + '</span><div class="meter meter-sm"><span class="meter-fill" style="width:' + monPct.toFixed(1) + '%"></span></div></div>' +
        '<p class="muted small">api_connected = ' + (s.api_connected ? 'true' : 'false') + ' · model = ' + esc(s.model || 'test-model') + '</p>' +
      '</div>' +
      '<div class="card cv-resident-card" data-cv-dash="image">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(L('Image generation — separate caps & counts', '이미지 생성 — 별도 상한 · 횟수')) + '</p><h2>' + ico('image', 16) + ' ' + esc(L('Image usage & caps', '이미지 사용량 · 상한')) + '</h2></div>' +
          (img.api_connected ? C2.badge(L('API connected flag ON', 'API 연결 플래그 켜짐'), 'danger') : C2.badge(L('Image API not connected', '이미지 API 미연결'), 'neutral')) + '</div>' +
        '<div class="cv-resident-stats">' +
          '<div><span class="cv-rs-label">' + esc(L('API calls today', '오늘 API 호출')) + '</span><strong>' + esc(fmtNum(img.api_calls_today || 0)) + '</strong></div>' +
          '<div><span class="cv-rs-label">' + esc(L('Image cost today', '오늘 이미지 비용')) + '</span><strong>$' + esc(Number(img.cost_today_usd || 0).toFixed(4)) + '</strong></div>' +
          '<div><span class="cv-rs-label">' + esc(L('Image cost this month', '이번 달 이미지 비용')) + '</span><strong>$' + esc(Number(img.cost_month_usd || 0).toFixed(4)) + '</strong></div>' +
          '<div><span class="cv-rs-label">' + esc(L('Daily image limit', '일일 이미지 한도')) + '</span><strong>' + esc(fmtNum(s.image_daily_limit || 0)) + '</strong></div>' +
          '<div><span class="cv-rs-label">' + esc(L('Daily image cost cap', '일일 이미지 비용 상한')) + '</span><strong>$' + esc(Number(s.image_daily_cost_cap_usd || 0).toFixed(2)) + '</strong></div>' +
          '<div><span class="cv-rs-label">' + esc(L('Monthly image cost cap', '월간 이미지 비용 상한')) + '</span><strong>$' + esc(Number(s.image_monthly_cost_cap_usd || 0).toFixed(2)) + '</strong></div>' +
          '<div><span class="cv-rs-label">' + esc(L('AI image items (today / total)', 'AI 이미지 항목 (오늘 / 전체)')) + '</span><strong>' + esc(fmtNum(img.ai_image_items_today || 0)) + ' / ' + esc(fmtNum(img.ai_image_items_total || 0)) + '</strong></div>' +
          '<div><span class="cv-rs-label">' + esc(L('image_test_mode', 'image_test_mode')) + '</span><strong>' + (s.image_test_mode ? 'true' : 'false') + ' · image_api_connected = ' + (s.image_api_connected ? 'true' : 'false') + '</strong></div>' +
        '</div>' +
        '<p class="muted small">' + esc(L('No image generation API is connected — $0 estimated spend. AI-generated images always carry the “AI-generated image” badge.', '이미지 생성 API가 연결되지 않았어요 — 예상 지출 $0. AI 이미지에는 항상 “AI 생성 이미지” 배지가 붙어요.')) + '</p>' +
      '</div>' +
    '</div>';

    /* --- settings form --- */
    var settings = '<form class="card form cv-resident-form" data-form="cv-resident-settings" novalidate data-cv-resident-form="1">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Autonomous creative activity', '자율 창작 활동')) + '</p><h2>' + esc(L('Approval, frequency & allowed topics', '승인 · 게시 빈도 · 허용 주제')) + '</h2></div>' +
        C2.badge(L('Server-side · audited', '서버 강제 · 감사 기록'), 'info') + '</div>' +
      '<fieldset class="fieldset cv-toggle-set"><legend>' + esc(L('Switches — safe defaults ON/OFF', '스위치 — 안전 기본값')) + '</legend>' +
        toggleRow('require_admin_approval', L('Require admin approval before publish', '게시 전 관리자 승인 필수'), L('Default ON — no creative item is published without admin approval. Turning it OFF would allow auto-publish scope later.', '기본 켜짐 — 관리자 승인 없이는 어떤 창작 항목도 게시되지 않아요. 끄면 나중에 자동 게시 범위를 허용하게 돼요.'), s.require_admin_approval !== false, 'cv-require-approval') +
        toggleRow('autonomous_blog_enabled', L('Autonomous blog activity', '자율 블로그 활동'), L('Default OFF. Even when ON, items still wait for admin approval while require_admin_approval is ON.', '기본 꺼짐. 켜도 require_admin_approval이 켜져 있으면 관리자 승인을 기다려요.'), !!s.autonomous_blog_enabled, 'cv-auto-blog') +
        toggleRow('autonomous_auto_publish', L('Autonomous auto-publish', '자율 자동 게시'), L('Default OFF — never publishes without explicit admin approval. No paid API is called.', '기본 꺼짐 — 관리자 명시 승인 없이 게시하지 않아요. 유료 API 호출 없음.'), !!s.autonomous_auto_publish, 'cv-auto-publish') +
      '</fieldset>' +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(L('Blog posts per day limit', '하루 게시 빈도 한도')) + ' <code>blog_posts_per_day_limit</code></span><input class="input" name="blog_posts_per_day_limit" type="number" min="0" max="50" value="' + esc(s.blog_posts_per_day_limit == null ? 1 : s.blog_posts_per_day_limit) + '"></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Image daily limit', '이미지 일일 한도')) + ' <code>image_daily_limit</code></span><input class="input" name="image_daily_limit" type="number" min="0" value="' + esc(s.image_daily_limit == null ? 0 : s.image_daily_limit) + '"></label>' +
      '</div>' +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(L('Image daily cost cap (USD)', '이미지 일일 비용 상한 (USD)')) + ' <code>image_daily_cost_cap_usd</code></span><input class="input" name="image_daily_cost_cap_usd" type="number" step="0.01" min="0" value="' + esc(s.image_daily_cost_cap_usd == null ? 0 : s.image_daily_cost_cap_usd) + '"></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Image monthly cost cap (USD)', '이미지 월간 비용 상한 (USD)')) + ' <code>image_monthly_cost_cap_usd</code></span><input class="input" name="image_monthly_cost_cap_usd" type="number" step="0.01" min="0" value="' + esc(s.image_monthly_cost_cap_usd == null ? 0 : s.image_monthly_cost_cap_usd) + '"></label>' +
      '</div>' +
      '<fieldset class="fieldset cv-allowed-topics"><legend>' + esc(L('Allowed auto topics', '허용 자동 주제')) + ' <code>allowed_auto_topics</code></legend><div class="cv-topic-checks">' +
        AUTO_TOPICS.map(function (a) {
          return '<label class="cv-topic-check"><input type="checkbox" name="allowed_auto_topics" value="' + a[0] + '"' + (allowed.indexOf(a[0]) >= 0 ? ' checked' : '') + '><span>' + esc(isKo() ? a[2] : a[1]) + '</span></label>';
        }).join('') +
      '</div></fieldset>' +
      '<fieldset class="fieldset cv-allowed-topics"><legend>' + esc(L('Autonomous handling scopes', '자율 처리 허용 업무 범위')) + ' <code>auto_handle_scopes</code></legend><div class="cv-topic-checks">' +
        AUTO_SCOPES.map(function (a) {
          var on = (s.auto_handle_scopes || []).indexOf(a[0]) >= 0;
          return '<label class="cv-topic-check"><input type="checkbox" name="auto_handle_scopes" value="' + a[0] + '"' + (on ? ' checked' : '') + '><span>' + esc(isKo() ? a[2] : a[1]) + '</span></label>';
        }).join('') +
      '</div></fieldset>' +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(L('Developer messages per day (UTC)', '하루 개발자 메시지 상한 (UTC)')) + ' <code>dev_msg_daily_limit</code></span><input class="input" name="dev_msg_daily_limit" type="number" min="0" max="100" value="' + esc(s.dev_msg_daily_limit == null ? 5 : s.dev_msg_daily_limit) + '"></label>' +
      '</div>' +
      '<fieldset class="fieldset cv-toggle-set"><legend>' + esc(L('Developer message digest', '개발자 메시지 묶음 보고')) + '</legend>' +
        toggleRow('dev_msg_digest_enabled', L('Batch non-urgent messages into a digest', '긴급하지 않은 메시지는 모아서 보고'), L('ON by default — low/normal urgency stays queued (digest_report); high/critical goes out immediately.', '기본 켜짐 — low/normal은 queued로 모아 digest_report로 보고하고, high/critical은 즉시 sent로 보내요.'), s.dev_msg_digest_enabled !== false, 'cv-dev-digest') +
      '</fieldset>' +
      '<div class="cv-approval-note" data-cv-approval-note="1"><strong>' + esc(L('Always requires admin approval (never autonomous):', '반드시 관리자 승인 필요 (자율 처리 금지):')) + '</strong> ' +
        REQUIRED_APPROVAL.map(function (r) { return C2.badge(isKo() ? r[1] : r[0], 'danger'); }).join(' ') + '</div>' +
      '<div class="btn-row"><button type="submit" class="btn primary">' + esc(L('Save autonomous activity settings', '자율 활동 설정 저장')) + '</button>' +
        '<span class="help">' + esc(L('Saved through admin_update_ai_settings() and recorded in admin_audit_logs.', 'admin_update_ai_settings()로 저장되고 admin_audit_logs에 기록돼요.')) + '</span></div>' +
    '</form>';

    /* --- art topic suggestion review queue --- */
    var topicRows = topics.map(function (x) {
      var stx = x.status;
      var badge = stx === 'selected' ? C2.badge(L('Selected', '선택됨'), 'ok') : (stx === 'rejected' ? C2.badge(L('Rejected', '반려됨'), 'danger') : C2.badge(L('Pending review', '검토 대기'), 'warn'));
      var cat = '';
      for (var i = 0; i < ART_CATS.length; i++) if (ART_CATS[i][0] === x.category) cat = isKo() ? ART_CATS[i][2] : ART_CATS[i][1];
      var btns = '';
      if (stx === 'pending') {
        btns = '<button type="button" class="btn small primary" data-action="cv-topic-select" data-id="' + esc(x.id) + '">' + ico('check', 13) + '<span>' + esc(L('Select', '선택')) + '</span></button> ' +
          '<button type="button" class="btn small danger" data-action="cv-topic-reject" data-id="' + esc(x.id) + '">' + ico('x', 13) + '<span>' + esc(L('Reject', '반려')) + '</span></button>';
      }
      return '<li class="cv-topic-item" data-topic-id="' + esc(x.id) + '" data-topic-status="' + esc(stx) + '"><div class="cv-topic-body"><p class="cv-topic-text">' + esc(x.topic) + '</p>' +
        '<span class="cv-topic-meta">' + C2.badge(cat || x.category, 'info') + ' ' + badge + ' <span class="muted small">' + esc(C2.fmtDate(x.created_at)) + '</span></span></div>' +
        '<div class="cv-topic-actions">' + btns + '</div></li>';
    }).join('');
    var topicQueue = '<div class="card cv-topic-queue" data-cv-topic-queue="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Drawing topic suggestions from members', '회원 그림 주제 추천')) + '</p><h2>' + ico('palette', 16) + ' ' + esc(L('Art idea review queue', '그림 주제 추천 검토 큐')) + ' <span class="muted small">(' + pendingTopics.length + ' pending / ' + topics.length + ')</span></h2></div>' +
      C2.badge(L('Test mode — no image API', '테스트 모드 — 이미지 API 없음'), 'info') + '</div>' +
      (topics.length ? '<ul class="cv-topic-list" id="cv-topic-list">' + topicRows + '</ul>' : '<p class="empty">' + esc(L('No drawing topic suggestions yet.', '아직 그림 주제 추천이 없어요.')) + '</p>') + '</div>';

    /* --- creative items queue --- */
    var creativeRows = creatives.map(function (c) {
      var k = kindLabelText(c.kind);
      var badge = c.status === 'published' ? C2.badge(L('Published', '게시됨'), 'ok') : (c.status === 'approved' ? C2.badge(L('Approved', '승인됨'), 'info') : (c.status === 'rejected' ? C2.badge(L('Rejected', '반려됨'), 'danger') : C2.badge(L('Draft / pending', '초안 / 대기'), 'warn')));
      var imgBadge = c.is_ai_image ? ' <span class="cv-ai-img-badge sm" data-ai-image-badge="1">' + ico('image', 12) + '<span>' + esc(isKo() ? 'AI 생성 이미지' : (c.ai_label || 'AI-generated image')) + '</span></span>' : '';
      var btns = '';
      if (c.status === 'draft' || c.status === 'pending_approval') btns += '<button type="button" class="btn small primary" data-action="cv-creative-approve" data-id="' + esc(c.id) + '">' + esc(L('Approve', '승인')) + '</button> ';
      if (c.status === 'approved' || ((c.status === 'draft' || c.status === 'pending_approval') && s.require_admin_approval === false)) btns += '<button type="button" class="btn small primary" data-action="cv-creative-publish" data-id="' + esc(c.id) + '">' + esc(L('Publish (test mode)', '게시 (테스트 모드)')) + '</button> ';
      if (c.status !== 'published' && c.status !== 'rejected') btns += '<button type="button" class="btn small danger" data-action="cv-creative-reject" data-id="' + esc(c.id) + '">' + esc(L('Reject', '반려')) + '</button>';
      return '<li class="cv-creative-row" data-creative-id="' + esc(c.id) + '" data-creative-status="' + esc(c.status) + '"><div class="cv-creative-row-body">' +
        '<strong>' + ico(k[1], 13) + ' ' + esc(c.title || k[0]) + '</strong>' + imgBadge +
        '<div class="cv-topic-meta">' + badge + ' <span class="muted small">' + esc(C2.fmtDate(c.created_at)) + '</span></div></div>' +
        '<div class="cv-topic-actions">' + btns + '</div></li>';
    }).join('');
    var creativeQueue = '<div class="card cv-creative-queue" data-cv-creative-queue="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('CreviBot drafts & archive', 'CreviBot 초안 및 아카이브')) + '</p><h2>' + ico('star', 16) + ' ' + esc(L('Creative items', '창작 항목')) + ' <span class="muted small">(' + esc(counts.creative_published || 0) + ' ' + esc(L('published', '게시됨')) + ' / ' + esc(creatives.length) + ')</span></h2></div>' +
      C2.badge(L('Approval first', '승인 우선'), 'info') + '</div>' +
      (creatives.length ? '<ul class="cv-creative-rows" id="cv-creative-rows">' + creativeRows + '</ul>' : '<p class="empty">' + esc(L('No creative items yet. Drafts will appear here after the autonomous activity creates them (test mode).', '아직 창작 항목이 없어요. 자율 활동이 초안을 만들면 여기에 나타나요 (테스트 모드).')) + '</p>') + '</div>';

    /* --- offline export --- */
    var exportCard = '<div class="card cv-export-card" data-cv-export-card="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Long-term preservation · public records only', '장기 보존 · 공개 기록만')) + '</p><h2>' + ico('download', 16) + ' ' + esc(L('Offline JSON archive', 'Offline JSON 내보내기')) + '</h2></div>' +
      C2.badge(L('Member private data 0 · memories 0', '회원 비공개 데이터 0 · 개인 기억 0'), 'ok') + '</div>' +
      '<p class="muted small">' + esc(L('Exports CreviBot’s public identity/character profile, the public Knowledge Base and published public creative items as JSON (schema crevibot-offline-export-v2). Member private data, personal memories (crevibot_member_memories), emails, messages and unpublished items are never included.', 'CreviBot의 공개 정체성·캐릭터 프로필, 공개 지식베이스, 공개 게시된 창작 항목을 JSON으로 내보내요(스키마 crevibot-offline-export-v2). 회원 비공개 데이터, 개인 기억(crevibot_member_memories), 이메일, 메시지, 미게시 항목은 포함되지 않아요.')) + '</p>' +
      '<div class="btn-row"><button type="button" class="btn primary" id="cv-offline-export" data-action="cv-offline-export">' + ico('download', 15) + '<span>' + esc(L('Export Offline JSON', 'Offline JSON 내보내기')) + '</span></button>' +
      (exp ? '<span class="cv-export-info muted small" data-cv-export-info="1">' + esc(L('Last export: ', '마지막 내보내기: ')) + esc(C2.fmtDate(exp.at)) + ' · ' + esc(fmtNum(exp.items)) + ' ' + esc(L('creative items', '창작 항목')) + ' · ' + esc(L('memories included: ', '포함된 개인 기억: ')) + '0 · ' + esc(L('member private data: ', '회원 비공개 데이터: ')) + '0</span>' : '') + '</div>' +
    '</div>';

    var killNote = '<div class="info-box soft cv-kill-note" data-cv-kill-note="1">' + ico('octagon-alert', 16) + '<span>' + esc(L('Emergency stop: the Kill Switch also turns OFF autonomous_blog_enabled and autonomous_auto_publish, clears auto_handle_scopes (autonomous handling paused) and turns require_admin_approval back ON.', '긴급 정지: 킬 스위치를 누르면 autonomous_blog_enabled·autonomous_auto_publish가 꺼지고, auto_handle_scopes가 비워지며(자율 처리 중지), require_admin_approval이 다시 켜져요.')) + '</span>' +
      '<div class="btn-row"><button type="button" class="btn small danger" data-action="cv-kill-switch">' + ico('octagon-alert', 14) + '<span>' + esc(L('Kill Switch — turn everything OFF', '킬 스위치 — 전부 끄기')) + '</span></button></div></div>';

    var devInbox = devInboxHtml();
    var actionLogsCard = '';
    var logs = cva.resident.actionLogs || [];
    if (logs.length) {
      actionLogsCard = '<div class="card cv-actionlogs-card" data-cv-actionlogs="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Autonomous handling & delivery audit', '자율 처리·전달 감사 기록')) + '</p><h2>' + ico('list', 16) + ' ' + esc(L('Action logs', '처리 기록')) + ' <span class="muted small">(' + logs.length + ')</span></h2></div>' + C2.badge(L('crevibot_action_logs', 'crevibot_action_logs'), 'neutral') + '</div>' +
        '<ul class="cv-actionlog-list">' + logs.slice(0, 12).map(function (l) {
          return '<li class="cv-actionlog-item" data-action-type="' + esc(l.action_type) + '"><span class="cv-al-actor">' + esc(l.actor) + '</span> <code>' + esc(l.action_type) + '</code>' + (l.scope ? ' · ' + esc(l.scope) : '') + (l.result ? ' → ' + esc(l.result) : '') + ' <span class="muted small">' + esc(C2.fmtDate(l.created_at)) + '</span></li>';
        }).join('') + '</ul></div>';
    }

    return '<div class="tab-panel cv-panel-resident" data-cv-panel="resident">' +
      '<div class="info-box soft cv-resident-note">' + ico('info', 16) + '<span>' + esc(L('Independent-AI-resident expansion · test mode only · $0 · no paid AI or image API connected. Every creative item requires admin approval before it is published.', '독립 AI 주민 확장 · 테스트 모드 전용 · $0 · 유료 AI·이미지 API 미연결. 모든 창작 항목은 게시 전에 관리자 승인이 필요해요.')) + '</span></div>' +
      dash + killNote + settings + devInbox + topicQueue + creativeQueue + actionLogsCard + exportCard +
    '</div>';
  }

  /* ===========================================================================
   * 3b. Crevia AI Autonomous Execution Engine + Developer Revenue Management (017)
   *     Admin only · mock test mode only · $0 · EN/KO · light/dark
   * ========================================================================= */

  var AUTONOMY_ACTIONS = [
    ['write_blog_post', 'Write a blog post', '블로그 글 쓰기'],
    ['create_image', 'Create an image', '이미지 만들기'],
    ['write_comment', 'Write a comment (approval required)', '댓글 쓰기 (승인 필요)'],
    ['friend_action', 'Friend action (approval required)', '친구 요청·수락 (승인 필요)'],
    ['send_member_message', 'Send a member a message (approval required)', '회원에게 메시지 보내기 (승인 필요)'],
    ['start_ai_dialogue', 'Start an AI dialogue', 'AI 간 대화 시작'],
    ['contact_developer', 'Contact the developer', '개발자에게 연락'],
    ['explore_interest', 'Explore interests', '관심사 탐색'],
    ['plan_activity', 'Plan an activity', '활동 계획 세우기'],
    ['rest_skip', 'Rest (skip this tick)', '휴식 (이번 턴 건너뛰기)'],
    ['review_profile', 'Review own profile (keep or propose)', '내 프로필 점검 (유지 또는 제안)'],
    ['propose_profile_change', 'Propose a profile change (approval)', '프로필 변경 제안 (승인 필요)'],
    ['keep_design', 'Keep the current design', '기존 디자인 유지']
  ];

  function autonomyActionLabel(k) {
    var raw = String(k || '');
    var base = raw.split(':')[0];
    var arg = raw.indexOf(':') >= 0 ? raw.slice(raw.indexOf(':') + 1) : '';
    for (var i = 0; i < AUTONOMY_ACTIONS.length; i++) if (AUTONOMY_ACTIONS[i][0] === base) return (isKo() ? AUTONOMY_ACTIONS[i][2] : AUTONOMY_ACTIONS[i][1]) + (arg ? ' · ' + arg : '');
    return raw || '—';
  }

  function autonomyTriggerLabel(tr) {
    if (tr === 'cron') return L('Scheduled (cron)', '예약 실행 (cron)');
    if (tr === 'event') return L('Event', '이벤트');
    return L('Manual test', '수동 테스트');
  }

  function autonomyStatusMeta(r) {
    var s = r && r.status;
    if (s === 'queued' && r.approval_status === 'pending') return [L('Waiting approval', '승인 대기'), 'warn'];
    if (s === 'queued' && r.error_code === 'simulated_failure') return [L('Retry queued', '재시도 대기'), 'info'];
    var map = {
      queued: [L('Queued', '대기'), 'info'],
      running: [L('Running', '실행 중'), 'info'],
      succeeded: [L('Succeeded', '성공'), 'ok'],
      skipped_no_need: [(r && r.chosen_action === 'rest_skip') ? L('Rest', '휴식') : L('Skipped — no need', '생략 — 필요 없음'), 'neutral'],
      failed: [L('Failed', '실패'), 'danger'],
      blocked_permission: [L('Permission blocked', '권한 차단'), 'danger'],
      blocked_budget: [L('Budget blocked', '예산 차단'), 'warn'],
      blocked_kill_switch: [L('Kill switch blocked', '킬 스위치 차단'), 'danger'],
      duplicate_ignored: [L('Duplicate ignored', '중복 차단'), 'neutral']
    };
    return map[s] || [String(s || '—'), 'neutral'];
  }

  function autonomyAlertKind(status) {
    if (status === 'failed' || status === 'blocked_permission' || status === 'blocked_kill_switch' || status === 'blocked_budget') return 'danger';
    if (status === 'duplicate_ignored') return 'info';
    return 'ok';
  }

  function cvUsd(n, dp) { return '$' + Number(n || 0).toFixed(dp == null ? 2 : dp); }

  function cvStat(attr, label, value, sub) {
    return '<div class="stat"' + (attr ? ' ' + attr : '') + '><span class="stat-label">' + esc(label) + '</span><strong class="stat-value">' + esc(value) + '</strong>' + (sub ? '<span class="stat-sub">' + esc(sub) + '</span>' : '') + '</div>';
  }

  function autonomyRunTable(list, withAi) {
    if (!list || !list.length) return '<p class="empty">' + esc(L('No execution runs yet.', '아직 실행 기록이 없어요.')) + '</p>';
    var rows = list.map(function (r) {
      var m = autonomyStatusMeta(r);
      var canRetry = r.status === 'queued' && r.error_code === 'simulated_failure' && r.approval_status !== 'pending';
      return '<tr data-run-id="' + esc(r.id) + '" data-run-status="' + esc(r.status) + '" data-run-approval="' + esc(r.approval_status) + '">' +
        '<td class="nowrap" data-label="' + esc(L('Time', '시각')) + '">' + C2.timeHtml(r.created_at) + '</td>' +
        (withAi ? '<td data-label="AI"><code>' + esc(r.ai_key) + '</code></td>' : '') +
        '<td data-label="' + esc(L('Trigger', '트리거')) + '">' + esc(autonomyTriggerLabel(r.trigger_type)) + '</td>' +
        '<td data-label="' + esc(L('Chosen action', '선택 행동')) + '">' + esc(r.chosen_action ? autonomyActionLabel(r.chosen_action) : '—') + '</td>' +
        '<td data-label="' + esc(L('Status', '상태')) + '">' + C2.badge(m[0], m[1]) + '</td>' +
        '<td data-label="' + esc(L('Approval', '승인')) + '">' + esc(r.approval_status) + '</td>' +
        '<td class="nowrap" data-label="' + esc(L('Attempts', '시도')) + '">' + esc(String(r.attempt_count == null ? 0 : r.attempt_count)) + '/' + esc(String(r.max_attempts == null ? 0 : r.max_attempts)) + '</td>' +
        '<td class="nowrap" data-label="' + esc(L('Cost', '비용')) + '">' + esc(cvUsd(r.cost_usd, 4)) + '</td>' +
        '<td class="mono small" data-label="' + esc(L('Rationale', '근거')) + '">' + esc(r.rationale || '—') +
          (canRetry ? ' <button type="button" class="btn small" data-action="cv-autonomy-retry" data-id="' + esc(r.id) + '">' + ico('refresh-cw', 13) + '<span>' + esc(L('Retry (bounded)', '재시도 (제한 횟수)')) + '</span></button>' : '') +
        '</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="audit-table cv-autonomy-table" data-cv-autonomy-table="1"><thead><tr>' +
      '<th>' + esc(L('Time', '시각')) + '</th>' + (withAi ? '<th>AI</th>' : '') +
      '<th>' + esc(L('Trigger', '트리거')) + '</th><th>' + esc(L('Chosen action', '선택 행동')) + '</th>' +
      '<th>' + esc(L('Status', '상태')) + '</th><th>' + esc(L('Approval', '승인')) + '</th>' +
      '<th>' + esc(L('Attempts', '시도')) + '</th><th>' + esc(L('Cost', '비용')) + '</th>' +
      '<th>' + esc(L('Rationale', '근거')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function autonomyAiCardHtml(ai) {
    var c = ai.config || {};
    var t = ai.today || {};
    var m = ai.month || {};
    var aiKey = ai.ai_key;
    var isGd = aiKey === 'guardian';
    var actions = Array.isArray(c.allowed_actions) ? c.allowed_actions : [];

    var actionChecks = AUTONOMY_ACTIONS.map(function (a) {
      var on = actions.indexOf(a[0]) >= 0 ? ' checked' : '';
      return '<label class="cv-autonomy-check"><input type="checkbox" name="allowed_action" value="' + esc(a[0]) + '"' + on + '> <span>' + esc(isKo() ? a[2] : a[1]) + '</span></label>';
    }).join('');
    var actionOpts = AUTONOMY_ACTIONS.map(function (a) {
      var sel = a[0] === 'rest_skip' ? ' selected' : '';
      return '<option value="' + esc(a[0]) + '"' + sel + '>' + esc(isKo() ? a[2] : a[1]) + '</option>';
    }).join('');

    var blockedToday = Number(t.blocked_permission || 0) + Number(t.blocked_budget || 0) + Number(t.blocked_kill_switch || 0) + Number(t.duplicate_ignored || 0);
    var nextTxt = (c.enabled && !c.kill_switch && ai.next_run_estimate) ? C2.fmtDate(ai.next_run_estimate) : L('OFF — no next run', '꺼짐 — 다음 실행 없음');
    var nextSub = c.enabled ? (c.kill_switch ? L('kill switch ON', '킬 스위치 켜짐') : L('Autonomy ON', '자율 실행 켜짐')) : L('Autonomy OFF (default)', '자율 실행 꺼짐 (기본값)');

    var stats = '<div class="stat-grid">' +
      cvStat('data-autonomy-stat="today-runs"', L('Today: runs', '오늘 실행'), fmtNum(t.runs || 0), L('succeeded ', '성공 ') + fmtNum(t.succeeded || 0) + ' · ' + L('rest/skip ', '휴식·생략 ') + fmtNum(t.skipped_no_need || 0)) +
      cvStat('data-autonomy-stat="today-blocked"', L('Today: blocked', '오늘 차단'), fmtNum(blockedToday), L('permission ', '권한 ') + fmtNum(t.blocked_permission || 0) + ' · ' + L('budget ', '예산 ') + fmtNum(t.blocked_budget || 0) + ' · ' + L('kill ', '킬 ') + fmtNum(t.blocked_kill_switch || 0) + ' · ' + L('dupe ', '중복 ') + fmtNum(t.duplicate_ignored || 0)) +
      cvStat('data-autonomy-stat="cost"', L('Cost today / this month', '오늘 · 이번 달 비용'), cvUsd(t.cost_usd, 4) + ' / ' + cvUsd(m.cost_usd, 4), L('mock test · $0 real spend', '모의 테스트 · 실제 지출 $0')) +
      cvStat('data-autonomy-stat="last-run"', L('Last run', '마지막 실행'), c.last_run_at ? C2.fmtDate(c.last_run_at) : '—', L('interval ', '주기 ') + fmtNum(c.interval_minutes) + L(' min', '분')) +
      cvStat('data-autonomy-stat="next-run"', L('Next scheduled run', '다음 실행 예정'), nextTxt, nextSub) +
    '</div>';

    var configForm = '<form class="form cv-autonomy-config" data-form="cv-autonomy-config" data-autonomy-form="' + esc(aiKey) + '" novalidate>' +
      '<input type="hidden" name="ai_key" value="' + esc(aiKey) + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Independent settings — this AI only', '독립 설정 — 이 AI에만 적용')) + '</p><h3>' + esc(L('Autonomy switches & activity budget', '자율 실행 스위치 · 활동 예산')) + '</h3></div></div>' +
      '<div class="cv-autonomy-toggles">' +
        '<label class="checkbox-row"><input type="checkbox" name="enabled"' + (c.enabled ? ' checked' : '') + '> <span><strong>' + esc(L('Autonomy ON', '자율 실행 켜기')) + '</strong> <code>enabled</code> — ' + esc(L('default OFF. 30-minute automatic runs start only after you turn this on.', '기본 꺼짐. 켜면 30분 주기 자동 실행이 시작돼요.')) + '</span></label>' +
        '<label class="checkbox-row cv-autonomy-kill"><input type="checkbox" name="kill_switch"' + (c.kill_switch ? ' checked' : '') + '> <span><strong>' + esc(L('Independent kill switch', '독립 킬 스위치')) + '</strong> <code>kill_switch</code> — ' + esc(L('stops only this AI right away. While ON every tick is blocked_kill_switch.', '이 AI만 즉시 정지해요. 켜져 있는 동안 모든 실행은 blocked_kill_switch로 차단돼요.')) + '</span></label>' +
      '</div>' +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(L('Interval (minutes)', '주기 (분)')) + ' <code>interval_minutes</code></span><input class="input" type="number" name="interval_minutes" min="5" max="1440" step="5" value="' + esc(c.interval_minutes) + '"></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Daily activity budget ($)', '일일 활동 예산 ($)')) + ' <code>daily_activity_budget_usd</code></span><input class="input" type="number" name="daily_activity_budget_usd" min="0" max="1000" step="0.01" value="' + esc(Number(c.daily_activity_budget_usd || 0).toFixed(2)) + '"></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Monthly activity budget ($)', '월간 활동 예산 ($)')) + ' <code>monthly_activity_budget_usd</code></span><input class="input" type="number" name="monthly_activity_budget_usd" min="0" max="1000" step="0.01" value="' + esc(Number(c.monthly_activity_budget_usd || 0).toFixed(2)) + '"></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Daily activity tokens', '일일 활동 토큰')) + ' <code>daily_activity_tokens</code></span><input class="input" type="number" name="daily_activity_tokens" min="0" max="10000000" step="1000" value="' + esc(c.daily_activity_tokens) + '"></label>' +
      '</div>' +
      '<p class="help">' + esc(L('This activity budget is completely separate from the member chat usage limits (member_daily_tokens etc.). Over budget → paid activity stops automatically (blocked_budget).', '이 활동 예산은 회원용 채팅 사용량 한도(member_daily_tokens 등)와 완전히 별개예요. 예산을 넘으면 유료 활동은 자동으로 멈춰요(blocked_budget).')) + '</p>' +
      '<fieldset class="fieldset cv-autonomy-actions"><legend>' + esc(L('Allowed actions (choose from ' + AUTONOMY_ACTIONS.length + ')', '허용 행동 (' + AUTONOMY_ACTIONS.length + '종 중 선택)')) + '</legend>' + actionChecks + '</fieldset>' +
      '<div class="btn-row"><button type="submit" class="btn primary" data-autonomy-save="' + esc(aiKey) + '">' + esc(L('Save settings', '설정 저장')) + '</button>' +
      '<span class="help">' + esc(L('admin_autonomy_update_config() · is_admin() only · audited', 'admin_autonomy_update_config() · is_admin() 전용 · 감사 기록')) + '</span></div>' +
    '</form>';

    var recentCard = '<div class="cv-autonomy-recent" data-cv-autonomy-recent="' + esc(aiKey) + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Latest 15 runs', '최근 15건 실행 기록')) + '</p><h3>' + esc(L('Recent execution log', '최근 실행 기록')) + '</h3></div>' + C2.badge(L('mock · $0', '모의 · $0'), 'info') + '</div>' +
      autonomyRunTable(ai.recent || [], false) + '</div>';

    var mockForm = '<form class="form cv-autonomy-mock" data-form="cv-autonomy-mock" data-autonomy-mock="' + esc(aiKey) + '" novalidate>' +
      '<input type="hidden" name="ai_key" value="' + esc(aiKey) + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Mock execution test · no paid API · $0', '모의 실행 테스트 · 유료 API 없음 · $0')) + '</p><h3>' + esc(L('Run one mock tick', '모의 실행 1회')) + '</h3></div></div>' +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(L('Trigger type', '트리거 유형')) + '</span><select class="input" name="trigger_type">' +
          '<option value="manual_test">' + esc(L('Manual test', '수동 테스트')) + '</option>' +
          '<option value="cron">' + esc(L('Scheduled (cron)', '예약 실행 (cron)')) + '</option>' +
          '<option value="event">' + esc(L('Event', '이벤트')) + '</option></select></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Simulated action', '시뮬레이션 행동')) + '</span><select class="input" name="simulated_action">' +
          '<option value="">' + esc(L('Auto decision (no need → skip, $0)', '자동 판단 (필요 없음 → 생략, $0)')) + '</option>' +
          actionOpts +
          '<option value="simulate_failure">' + esc(L('Simulated failure (bounded retry test)', '모의 실패 (제한 재시도 테스트)')) + '</option>' +
        '</select></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Event key (optional)', '이벤트 키 (선택)')) + '</span><input class="input" type="text" name="dedupe_key" maxlength="200" placeholder="' + esc(L('same key → duplicate ignored', '같은 키 → 중복 차단')) + '"></label>' +
      '</div>' +
      '<div class="btn-row"><button type="submit" class="btn primary" data-autonomy-mock-run="' + esc(aiKey) + '">' + ico('play', 15) + '<span>' + esc(L('Run mock test', '모의 실행 테스트')) + '</span></button>' +
      '<span class="help">' + esc(L('Forbidden actions (code execution, admin grant, private data, bank transfer) are always blocked by exec_allowlist_check.', '금지 행동(코드 실행·관리자 권한 부여·비공개 정보·계좌 이체)은 exec_allowlist_check가 항상 차단해요.')) + '</span></div>' +
    '</form>';

    return '<section class="card cv-autonomy-card' + (isGd ? ' gd-autonomy-card' : '') + '" data-autonomy-ai="' + esc(aiKey) + '" data-autonomy-enabled="' + (c.enabled ? '1' : '0') + '" data-autonomy-kill="' + (c.kill_switch ? '1' : '0') + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Independent AI card · own switch, interval, kill switch & budget', '독립 AI 카드 · 자체 스위치·주기·킬 스위치·예산')) + '</p>' +
        '<h2>' + ico(isGd ? 'shield-check' : 'bot', 18) + ' ' + esc(ai.display_name || aiKey) + ' <span class="muted small">»' + esc(ai.handle || aiKey) + '</span></h2></div>' +
        '<div class="cv-autonomy-badges">' +
          (c.enabled ? C2.badge(L('Autonomy ON', '자율 실행 켜짐'), 'ok') : C2.badge(L('Autonomy OFF', '자율 실행 꺼짐'), 'neutral')) + ' ' +
          (c.kill_switch ? C2.badge(L('Kill switch ON', '킬 스위치 켜짐'), 'danger') : C2.badge(L('Kill switch OFF', '킬 스위치 꺼짐'), 'neutral')) + ' ' +
          C2.badge(L('Mock test · $0', '모의 테스트 · $0'), 'info') +
        '</div></div>' +
      stats + configForm + recentCard + mockForm +
    '</section>';
  }

  function autonomyHtml() {
    var d = cva.autonomy || {};
    var ais = d.ais || [];
    var q = d.approval_queue || [];
    var costs = d.costs_by_action || [];

    var qRows = q.map(function (r) {
      return '<tr data-approval-run-id="' + esc(r.id) + '" data-approval-ai="' + esc(r.ai_key) + '" data-approval-action="' + esc(r.chosen_action || '') + '">' +
        '<td class="nowrap" data-label="' + esc(L('Time', '시각')) + '">' + C2.timeHtml(r.created_at) + '</td>' +
        '<td data-label="AI"><code>' + esc(r.ai_key) + '</code></td>' +
        '<td data-label="' + esc(L('Action', '행동')) + '">' + esc(autonomyActionLabel(r.chosen_action)) + '</td>' +
        '<td data-label="' + esc(L('Trigger', '트리거')) + '">' + esc(autonomyTriggerLabel(r.trigger_type)) + '</td>' +
        '<td class="mono small" data-label="' + esc(L('Rationale', '근거')) + '">' + esc(r.rationale || '—') + '</td>' +
        '<td class="nowrap" data-label="' + esc(L('Decision', '결정')) + '"><button type="button" class="btn small primary" data-action="cv-autonomy-approve" data-id="' + esc(r.id) + '" data-decision="approved" data-approval-btn="approved">' + ico('check', 13) + '<span>' + esc(L('Approve', '승인')) + '</span></button> ' +
          '<button type="button" class="btn small danger" data-action="cv-autonomy-approve" data-id="' + esc(r.id) + '" data-decision="rejected" data-approval-btn="rejected">' + ico('x', 13) + '<span>' + esc(L('Reject', '반려')) + '</span></button></td>' +
      '</tr>';
    }).join('');

    var queueCard = '<div class="cv-autonomy-queue" data-cv-autonomy-approval-queue="1">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Requires admin approval before execution', '실행 전 관리자 승인이 필요해요')) + '</p><h3>' + esc(L('Approval queue', '승인 대기 큐')) + ' <span class="muted small">(' + q.length + ')</span></h3></div>' + C2.badge(L('write_comment · send_member_message · friend_action', 'write_comment · send_member_message · friend_action'), 'neutral') + '</div>' +
      (q.length
        ? '<div class="table-wrap"><table class="audit-table cv-autonomy-table" data-cv-autonomy-queue-table="1"><thead><tr><th>' + esc(L('Time', '시각')) + '</th><th>AI</th><th>' + esc(L('Action', '행동')) + '</th><th>' + esc(L('Trigger', '트리거')) + '</th><th>' + esc(L('Rationale', '근거')) + '</th><th>' + esc(L('Decision', '결정')) + '</th></tr></thead><tbody>' + qRows + '</tbody></table></div>'
        : '<p class="empty" data-cv-autonomy-queue-empty="1">' + esc(L('No runs waiting for approval.', '승인 대기 중인 작업이 없어요.')) + '</p>') +
      '</div>';

    var costRows = costs.map(function (x) {
      return '<tr data-cost-ai="' + esc(x.ai_key) + '" data-cost-action="' + esc(x.chosen_action || '') + '"><td><code>' + esc(x.ai_key) + '</code></td><td>' + esc(x.chosen_action ? autonomyActionLabel(x.chosen_action) : '—') + '</td><td>' + esc(fmtNum(x.runs || 0)) + '</td><td>' + esc(cvUsd(x.cost_usd, 4)) + '</td><td>' + esc(fmtNum(x.tokens_used || 0)) + '</td></tr>';
    }).join('');
    var costCard = '<div class="cv-autonomy-costs" data-cv-autonomy-costs="1">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('This month · by chosen action', '이번 달 · 선택 행동별')) + '</p><h3>' + esc(L('Activity cost by action', '행동별 활동 비용')) + '</h3></div>' + C2.badge(L('all $0 in mock mode', '모의 모드 전부 $0'), 'info') + '</div>' +
      (costs.length
        ? '<div class="table-wrap"><table class="audit-table cv-autonomy-table" data-cv-autonomy-cost-table="1"><thead><tr><th>AI</th><th>' + esc(L('Action', '행동')) + '</th><th>' + esc(L('Runs', '실행')) + '</th><th>' + esc(L('Cost', '비용')) + '</th><th>' + esc(L('Tokens', '토큰')) + '</th></tr></thead><tbody>' + costRows + '</tbody></table></div>'
        : '<p class="empty">' + esc(L('No runs this month yet.', '이번 달 실행 기록이 아직 없어요.')) + '</p>') +
      '</div>';

    var cron = d.cron || {};
    var intro = '<div class="info-box soft cv-autonomy-intro" data-cv-autonomy-intro="1">' + ico('activity', 16) + '<span><strong>' + esc(L('Autonomous Execution Engine — mock test mode only ($0 · no paid AI / image API · no external post).', '자율 실행 엔진 — 모의 테스트 모드 전용 ($0 · 유료 AI·이미지 API 없음 · 외부 게시 없음).')) + '</strong> ' +
      esc(L('AI judgment and execution permission are separated: exec_allowlist_check always blocks arbitrary code execution, admin privilege changes, member private data access and finance / payment actions (blocked_permission). Each AI has its own switch, interval, kill switch, allowed actions and self-standing activity budget (separate from member chat limits). Small budget → paid activity stops automatically (blocked_budget); no need → the AI call is skipped (skipped_no_need).', 'AI 판단과 실행 권한은 분리돼 있어요: exec_allowlist_check가 임의 코드 실행·관리자 권한 변경·회원 비공개 정보 접근·금융/결제 권한을 항상 차단해요(blocked_permission). AI마다 스위치·주기·킬 스위치·허용 행동·자체 활동 예산(회원용 채팅 한도와 분리)이 독립적이에요. 예산이 작으면 유료 활동은 자동으로 멈추고(blocked_budget), 필요가 없으면 AI 호출을 생략해요(skipped_no_need).')) + ' ' +
      esc(L('pg_cron schedule: ', 'pg_cron 스케줄: ')) + esc(cron.registered ? (cron.schedule || '*/30 * * * *') : L('not registered', '미등록')) + ' — ' + esc(L('while enabled=false every automatic tick is a 0-row, $0 no-op.', 'enabled=false인 동안 자동 실행은 0행·$0 무작동이에요.')) + '</span></div>';

    return '<div class="tab-panel cv-panel-autonomy" data-cv-panel="autonomy" data-cv-admin-autonomy="1">' + intro +
      (ais.length ? ais.map(autonomyAiCardHtml).join('') : '<p class="empty">' + esc(L('No autonomy config rows found.', '자율 실행 설정 행이 없어요.')) + '</p>') +
      queueCard + costCard + '</div>';
  }

  function revenueOwnerLabel(k) {
    if (k === 'developer_blog') return L('Developer blog', '개발자 블로그');
    if (k === 'crevibot_blog') return L('CreviBot official blog', 'CreviBot 공식 블로그');
    if (k === 'guardian_blog') return L('Guardian official blog', 'Guardian 공식 블로그');
    return L('Home feed', '홈 피드');
  }
  function revenueSourceLabel(s) { return s === 'banner_ad' ? L('Banner ad', '배너 광고') : L('Rewarded ad', '보상형 광고'); }
  function revenueBasisBadge(isEst) { return isEst ? C2.badge(L('Estimated', '추정치'), 'warn') : C2.badge(L('Measured', '실측'), 'ok'); }

  function revenueHtml() {
    var d = cva.revenue || {};
    var t = d.totals || {};
    var mve = d.measured_vs_estimated || {};
    var meas = mve.measured || {};
    var est = mve.estimated || {};
    var owners = d.by_owner || [];
    var srcs = d.by_source || [];
    var econs = d.ai_economics || [];
    var entries = d.entries || [];
    var reports = d.reports || [];

    var statGrid = '<div class="stat-grid">' +
      cvStat('data-revenue-stat="total"', L('Total ad revenue this month', '이번 달 전체 광고 수익'), cvUsd(t.revenue_usd, 4), '(' + fmtNum(t.entries || 0) + ' ' + L('entries', '건') + ')') +
      cvStat('data-revenue-stat="banner"', L('Banner ads', '배너 광고'), cvUsd(t.banner_usd, 2), 'banner_ad') +
      cvStat('data-revenue-stat="rewarded"', L('Rewarded ads', '보상형 광고'), cvUsd(t.rewarded_usd, 2), 'rewarded_ad') +
      cvStat('data-revenue-stat="views"', L('Page views · ad impressions', '조회수 · 광고 노출'), fmtNum(t.page_views || 0) + ' / ' + fmtNum(t.ad_impressions || 0), L('this month', '이번 달')) +
      cvStat('data-revenue-stat="measured"', L('Measured total', '실측 합계'), cvUsd(meas.revenue_usd, 4), fmtNum(meas.entries || 0) + ' ' + L('measured entries', '실측 기록')) +
      cvStat('data-revenue-stat="estimated"', L('Estimated total', '추정치 합계'), cvUsd(est.revenue_usd, 4), fmtNum(est.entries || 0) + ' ' + L('estimated entries', '추정 기록')) +
    '</div>';

    var ownerRows = owners.map(function (o) {
      return '<tr data-revenue-owner="' + esc(o.blog_owner_type) + '"><td><strong>' + esc(revenueOwnerLabel(o.blog_owner_type)) + '</strong> <code>' + esc(o.blog_owner_type) + '</code></td>' +
        '<td>' + esc(cvUsd(o.revenue_usd, 4)) + '</td><td>' + esc(fmtNum(o.page_views || 0)) + '</td><td>' + esc(fmtNum(o.ad_impressions || 0)) + '</td><td>' + esc(fmtNum(o.entries || 0)) + '</td></tr>';
    }).join('');
    var sourceRows = srcs.map(function (s) {
      return '<tr data-revenue-source="' + esc(s.source_type) + '"><td><strong>' + esc(revenueSourceLabel(s.source_type)) + '</strong> <code>' + esc(s.source_type) + '</code></td>' +
        '<td>' + esc(cvUsd(s.revenue_usd, 4)) + '</td><td>' + esc(fmtNum(s.page_views || 0)) + '</td><td>' + esc(fmtNum(s.ad_impressions || 0)) + '</td><td>' + esc(fmtNum(s.entries || 0)) + '</td></tr>';
    }).join('');

    var ownerCard = '<div class="card cv-revenue-owners" data-cv-revenue-owner="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Developer blog vs AI official blogs vs home feed', '개발자 블로그 vs AI 공식 블로그 vs 홈 피드')) + '</p><h2>' + esc(L('Revenue contribution by blog', '블로그별 수익 기여도')) + '</h2></div>' + C2.badge(L('All → developer', '전부 개발자 귀속'), 'info') + '</div>' +
      '<div class="table-wrap"><table class="audit-table"><thead><tr><th>' + esc(L('Blog', '블로그')) + '</th><th>' + esc(L('Revenue', '수익')) + '</th><th>' + esc(L('Page views', '조회수')) + '</th><th>' + esc(L('Ad impressions', '광고 노출')) + '</th><th>' + esc(L('Entries', '기록')) + '</th></tr></thead><tbody>' + ownerRows + '</tbody></table></div>' +
      '<h3 class="h4">' + esc(L('Banner vs rewarded', '배너 vs 보상형')) + '</h3>' +
      '<div class="table-wrap"><table class="audit-table"><thead><tr><th>' + esc(L('Source', '종류')) + '</th><th>' + esc(L('Revenue', '수익')) + '</th><th>' + esc(L('Page views', '조회수')) + '</th><th>' + esc(L('Ad impressions', '광고 노출')) + '</th><th>' + esc(L('Entries', '기록')) + '</th></tr></thead><tbody>' + sourceRows + '</tbody></table></div>' +
      '</div>';

    var econRows = econs.map(function (e) {
      var basis = e.basis === 'mixed' ? C2.badge(L('Mixed (measured + estimated)', '혼합 (실측 + 추정)'), 'warn')
        : e.basis === 'measured' ? C2.badge(L('Measured', '실측'), 'ok')
        : e.basis === 'estimated' ? C2.badge(L('Estimated', '추정치'), 'warn')
        : C2.badge(L('No entries', '기록 없음'), 'neutral');
      return '<tr data-revenue-ai="' + esc(e.ai_key) + '"><td><strong>' + esc(e.ai_key === 'crevibot' ? 'CreviBot' : 'Guardian') + '</strong> <code>»' + esc(e.ai_key) + '</code></td>' +
        '<td>' + esc(cvUsd(e.attributed_revenue_usd, 4)) + ' ' + basis + '</td>' +
        '<td>' + esc(cvUsd(e.activity_cost_usd, 4)) + '</td>' +
        '<td>' + esc(cvUsd(e.net_contribution_usd, 4)) + '</td>' +
        '<td>' + esc(cvUsd(e.monthly_activity_budget_usd, 2)) + ' <span class="muted small">(' + esc(cvUsd(e.spent_month_usd, 4)) + ')</span></td>' +
        '<td>' + esc(fmtNum(e.page_views || 0)) + '</td><td>' + esc(fmtNum(e.posts_created || 0)) + '</td><td>' + esc(fmtNum(e.runs || 0)) + '</td></tr>';
    }).join('');
    var econCard = '<div class="card cv-revenue-ai" data-cv-revenue-ai="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Attributed revenue − activity cost', '기여 수익 − 활동 비용')) + '</p><h2>' + esc(L('AI operating cost & net contribution', 'AI별 운영 비용 · 순수익')) + '</h2></div>' + C2.badge(L('mock cost $0', '모의 비용 $0'), 'info') + '</div>' +
      '<div class="table-wrap"><table class="audit-table"><thead><tr><th>AI</th><th>' + esc(L('Attributed revenue', '기여 수익')) + '</th><th>' + esc(L('Activity cost', '운영 비용')) + '</th><th>' + esc(L('Net contribution', '순기여')) + '</th><th>' + esc(L('Monthly budget (spent)', '월 예산 (사용액)')) + '</th><th>' + esc(L('Page views', '조회수')) + '</th><th>' + esc(L('Posts', '글')) + '</th><th>' + esc(L('Runs', '실행')) + '</th></tr></thead><tbody>' + econRows + '</tbody></table></div></div>';

    var basisCard = '<div class="card cv-revenue-basis" data-cv-revenue-basis="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Measured vs estimated — always separated', '실측 vs 추정치 — 항상 구분')) + '</p><h2>' + esc(L('Revenue basis', '수익 기준')) + '</h2></div>' + revenueBasisBadge(false) + ' ' + revenueBasisBadge(true) + '</div>' +
      '<div class="cv-econ-grid">' +
        '<div class="cv-econ-cell" data-basis="measured"><span>' + esc(L('Measured (is_estimated=false)', '실측 (is_estimated=false)')) + '</span><strong>' + esc(cvUsd(meas.revenue_usd, 4)) + '</strong><span class="muted small">' + esc(fmtNum(meas.entries || 0)) + ' ' + esc(L('entries', '건')) + ' · ' + esc(fmtNum(meas.page_views || 0)) + ' ' + esc(L('views', '조회')) + '</span></div>' +
        '<div class="cv-econ-cell" data-basis="estimated"><span>' + esc(L('Estimated (is_estimated=true)', '추정치 (is_estimated=true)')) + '</span><strong>' + esc(cvUsd(est.revenue_usd, 4)) + '</strong><span class="muted small">' + esc(fmtNum(est.entries || 0)) + ' ' + esc(L('entries', '건')) + ' · ' + esc(fmtNum(est.page_views || 0)) + ' ' + esc(L('views', '조회')) + '</span></div>' +
      '</div></div>';

    var budgetInputs = ['crevibot', 'guardian'].map(function (k) {
      var e = null;
      for (var i = 0; i < econs.length; i++) if (econs[i].ai_key === k) e = econs[i];
      var nm = e ? e.monthly_activity_budget_usd : 0;
      return '<label class="field grow"><span class="label">' + esc((k === 'crevibot' ? 'CreviBot' : 'Guardian') + ' ' + L('monthly activity budget ($)', '월간 활동 예산 ($)')) + '</span>' +
        '<input class="input" type="number" name="monthly_budget_' + k + '" id="cv-rev-budget-' + k + '" data-revenue-budget="' + k + '" min="0" max="1000" step="0.01" value="' + esc(Number(nm || 0).toFixed(2)) + '"></label>';
    }).join('');
    var budgetForm = '<form class="card form cv-revenue-budgets" data-form="cv-revenue-budgets" novalidate>' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Independent window: monthly_activity_budget_usd', '독립 항목: monthly_activity_budget_usd')) + '</p><h2>' + esc(L('Monthly AI activity budget', '월간 AI 활동 예산 설정')) + '</h2></div>' + C2.badge(L('Separate from member chat limits', '회원 채팅 한도와 분리'), 'info') + '</div>' +
      '<div class="field-row">' + budgetInputs + '</div>' +
      '<p class="help">' + esc(L('Daily budgets, interval and allowed actions are set in the Autonomy tab. Saved through admin_autonomy_update_config() (is_admin() only, audited). Over budget → paid activity stops automatically.', '일일 예산·주기·허용 행동은 자율 실행 탭에서 설정해요. admin_autonomy_update_config()(is_admin() 전용, 감사 기록)로 저장되며 예산을 넘으면 유료 활동이 자동으로 멈춰요.')) + '</p>' +
      '<div class="btn-row"><button type="submit" class="btn primary" id="cv-revenue-budgets-save">' + esc(L('Save monthly budgets', '월간 예산 저장')) + '</button></div></form>';

    var reportBtns = ['crevibot', 'guardian'].map(function (k) {
      return '<button type="button" class="btn small" data-action="cv-autonomy-report" data-ai="' + k + '">' + ico('file-text', 14) + '<span>' + esc((k === 'crevibot' ? 'CreviBot' : 'Guardian') + ' ' + L('monthly report (mock)', '월간 보고서 생성 (모의)')) + '</span></button>';
    }).join(' ');

    var reportRows = reports.map(function (rp) {
      return '<article class="cv-revenue-report" data-report-ai="' + esc(rp.ai_key) + '" data-report-month="' + esc(rp.month) + '">' +
        '<div class="cv-revenue-report-head"><strong>' + esc(rp.ai_key === 'crevibot' ? 'CreviBot' : 'Guardian') + ' · ' + esc(rp.month) + '</strong> ' + revenueBasisBadge(rp.is_estimated) + ' <span class="muted small">' + C2.timeHtml(rp.created_at) + '</span></div>' +
        '<p class="cv-revenue-report-summary">' + esc((isKo() ? (rp.plan_summary_ko || rp.plan_summary) : (rp.plan_summary_en || rp.plan_summary)) || '') + '</p>' +
        '<div class="cv-econ-grid">' +
          '<div class="cv-econ-cell"><span>' + esc(L('Posts created', '작성 글')) + '</span><strong>' + esc(fmtNum(rp.posts_created || 0)) + '</strong></div>' +
          '<div class="cv-econ-cell"><span>' + esc(L('Page views', '조회수')) + '</span><strong>' + esc(fmtNum(rp.page_views || 0)) + '</strong></div>' +
          '<div class="cv-econ-cell"><span>' + esc(L('Attributed revenue', '기여 수익')) + '</span><strong>' + esc(cvUsd(rp.attributed_revenue_usd, 4)) + '</strong></div>' +
          '<div class="cv-econ-cell"><span>' + esc(L('Activity cost', '활동 비용')) + '</span><strong>' + esc(cvUsd(rp.activity_cost_usd, 4)) + '</strong></div>' +
          '<div class="cv-econ-cell"><span>' + esc(L('Net contribution', '순기여')) + '</span><strong>' + esc(cvUsd(rp.net_contribution_usd, 4)) + '</strong></div>' +
          '<div class="cv-econ-cell"><span>' + esc(L('Rest days', '휴식 일수')) + '</span><strong>' + esc(fmtNum(rp.rest_days || 0)) + '</strong></div>' +
        '</div></article>';
    }).join('');
    var reportsCard = '<div class="card cv-revenue-reports" data-cv-revenue-reports="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Monthly activity · revenue · cost · plan (mock)', '월간 활동·수익·비용·계획 (모의)')) + '</p><h2>' + esc(L('AI monthly reports', 'AI 월간 보고서')) + ' <span class="muted small">(' + reports.length + ')</span></h2></div><div class="btn-row">' + reportBtns + '</div></div>' +
      (reports.length ? reportRows : '<p class="empty" data-cv-revenue-reports-empty="1">' + esc(L('No monthly report for this month yet — press a report button above to generate a mock report.', '이번 달 월간 보고서가 아직 없어요 — 위의 보고서 생성 버튼을 눌러 모의 보고서를 만들어 보세요.')) + '</p>') +
      '</div>';

    var entryRows = entries.map(function (x) {
      return '<tr data-revenue-entry="' + esc(x.id) + '" data-entry-source="' + esc(x.source_type) + '" data-entry-owner="' + esc(x.blog_owner_type) + '">' +
        '<td class="nowrap">' + esc(String(x.entry_date || '').slice(0, 10)) + '</td>' +
        '<td>' + esc(revenueSourceLabel(x.source_type)) + '</td>' +
        '<td>' + esc(revenueOwnerLabel(x.blog_owner_type)) + '</td>' +
        '<td>' + esc(x.blog_handle ? '»' + x.blog_handle : '—') + '</td>' +
        '<td>' + esc(fmtNum(x.page_views || 0)) + '</td><td>' + esc(fmtNum(x.ad_impressions || 0)) + '</td>' +
        '<td>' + esc(cvUsd(x.revenue_usd, 4)) + '</td><td>' + revenueBasisBadge(x.is_estimated) + '</td><td class="mono small">' + esc(x.provider || 'none') + '</td></tr>';
    }).join('');
    var entriesCard = '<div class="card cv-revenue-entries" data-cv-revenue-entries="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('platform_revenue_entries · this month', 'platform_revenue_entries · 이번 달')) + '</p><h2>' + esc(L('Revenue entries', '수익 기록 내역')) + ' <span class="muted small">(' + entries.length + ')</span></h2></div>' + C2.badge(L('beneficiary = developer only', '수혜자 = 개발자 전용'), 'info') + '</div>' +
      (entries.length
        ? '<div class="table-wrap"><table class="audit-table"><thead><tr><th>' + esc(L('Date', '날짜')) + '</th><th>' + esc(L('Source', '종류')) + '</th><th>' + esc(L('Blog', '블로그')) + '</th><th>' + esc(L('Handle', '핸들')) + '</th><th>' + esc(L('Views', '조회수')) + '</th><th>' + esc(L('Impressions', '노출')) + '</th><th>' + esc(L('Revenue', '수익')) + '</th><th>' + esc(L('Basis', '구분')) + '</th><th>' + esc(L('Provider', '제공자')) + '</th></tr></thead><tbody>' + entryRows + '</tbody></table></div>'
        : '<p class="empty" data-cv-revenue-entries-empty="1">' + esc(L('No revenue entries for this month yet — ads are off, so real revenue is $0.', '이번 달 수익 기록이 없어요 — 광고 송출이 꺼져 있어 실제 수익은 $0입니다.')) + '</p>') +
      '</div>';

    var note = '<div class="info-box soft cv-revenue-note" data-cv-revenue-attribution="developer">' + ico('lock', 16) + '<span><strong>' + esc(L('All ad revenue belongs to the platform operator (developer).', '모든 광고 수익은 플랫폼 운영자(개발자)에게 귀속됩니다.')) + '</strong> ' +
      esc(L('No member revenue share, no member withdrawals, no subscriptions — members never receive a share of ad revenue (beneficiary check constraint = developer only).', '일반 회원 수익 배분·출금·구독은 없습니다. 회원에게 광고 수익이 배분되지 않아요(수혜자 체크 제약 = 개발자 전용).')) + '</span></div>';

    return '<div class="tab-panel cv-panel-revenue" data-cv-panel="revenue" data-cv-admin-revenue="1">' + note +
      '<div class="card cv-revenue-summary"><div class="card-head"><div><p class="eyebrow">' + esc(L('Revenue month (UTC)', '수익 기준 월 (UTC)')) + '</p><h2>' + esc(L('Developer revenue dashboard', '개발자 수익 대시보드')) + ' · ' + esc(d.month || '') + '</h2></div>' + C2.badge(L('Mock data · $0 ads', '모의 데이터 · 광고 $0'), 'info') + '</div>' + statGrid + '</div>' +
      ownerCard + econCard + basisCard + budgetForm + reportsCard + entriesCard + '</div>';
  }

  /* ===========================================================================
   * 021 · Official AI self-profile management (CreviBot · Guardian) — admin tab
   *   admin_ai_profile_overview / update_permissions / apply_change /
   *   suggest_change / decide_suggestion / revert_change   (all is_admin only)
   *   Mock test mode only: $0 · no paid AI / image API · nothing generated by AI.
   * =========================================================================== */

  var SELF_PROFILE_FIELDS = [
    ['bio', 'Self-introduction (bio)', '자기소개 (bio)'],
    ['blog_name', 'Blog name', '블로그 이름'],
    ['avatar', 'Profile photo', '프로필 사진'],
    ['cover', 'Cover image', '커버 이미지'],
    ['theme', 'Background & theme', '배경 · 테마'],
    ['categories', 'Categories', '카테고리'],
    ['pin_posts', 'Pinned posts', '게시글 고정'],
    ['layout', 'Blog layout', '블로그 레이아웃']
  ];

  var SP_MOCK_VALUES = {
    bio: { en: '(mock proposal) A short, fresh self-introduction.', ko: '(모의 제안) 짧고 새로운 자기소개예요.' },
    blog_name: { name: 'Mock Test Blog' },
    avatar: { default_avatar_key: 'bee-honey' },
    cover: { cover_url: 'preset:honey' },
    theme: { theme_bg: 'cream', theme_accent: 'sage' },
    categories: { add: [{ name_en: 'Mock Notes', name_ko: '모의 메모' }] },
    pin_posts: { pinned: [] },
    layout: { default_view_mode: 'list' }
  };

  function spFieldLabel(f) {
    var k = String(f || '');
    if (k === 'keep_current') return L('Keep current design', '기존 디자인 유지');
    for (var i = 0; i < SELF_PROFILE_FIELDS.length; i++) if (SELF_PROFILE_FIELDS[i][0] === k) return isKo() ? SELF_PROFILE_FIELDS[i][2] : SELF_PROFILE_FIELDS[i][1];
    return k || '—';
  }

  function spStatusMeta(s) {
    var map = {
      applied: [L('Applied', '반영됨'), 'ok'],
      pending_approval: [L('Pending approval', '승인 대기'), 'warn'],
      rejected: [L('Rejected', '반려됨'), 'neutral'],
      reverted: [L('Reverted', '되돌림'), 'neutral'],
      skipped_no_need: [L('Skipped — no change', '생략 — 변경 없음'), 'neutral'],
      duplicate_ignored: [L('Duplicate ignored', '중복 차단'), 'neutral'],
      cooldown_blocked: [L('Cooldown blocked', '쿨다운 차단'), 'warn'],
      blocked_immutable: [L('Immutable — blocked', '불변 필드 — 차단'), 'danger'],
      blocked_budget: [L('Budget blocked', '예산 차단'), 'warn'],
      blocked_kill_switch: [L('Kill switch blocked', '킬 스위치 차단'), 'danger'],
      blocked_disabled: [L('Disabled — blocked', '비활성 — 차단'), 'neutral'],
      blocked_permission: [L('Permission blocked', '권한 차단'), 'danger'],
      blocked_monthly_limit: [L('Monthly limit blocked', '월 한도 차단'), 'warn'],
      invalid_value: [L('Invalid value', '값 오류'), 'danger']
    };
    return map[s] || [String(s || '—'), 'neutral'];
  }

  function spSourceLabel(s) {
    if (s === 'self_ai') return L('AI proposal (mock)', 'AI 제안 (모의)');
    if (s === 'admin_approved_suggestion') return L('Approved AI proposal', 'AI 제안 승인');
    if (s === 'admin_manual') return L('Admin action', '관리자 작업');
    if (s === 'mock_test') return L('Mock test', '모의 테스트');
    return String(s || '—');
  }

  function spValText(v) {
    if (v === null || v === undefined) return '—';
    var s;
    if (typeof v === 'string') s = v;
    else { try { s = JSON.stringify(v); } catch (e) { s = String(v); } }
    return s.length > 120 ? s.slice(0, 117) + '…' : s;
  }

  function spOldNew(oldV, newV) {
    return '<span class="cv-sp-value" data-sp-old="1">' + esc(spValText(oldV)) + '</span>' +
      '<span class="cv-sp-arrow" aria-hidden="true">→</span>' +
      '<span class="cv-sp-value" data-sp-new="1">' + esc(spValText(newV)) + '</span>';
  }

  function spRowActions(h) {
    var f = String(h.field || '');
    if (h.status === 'pending_approval') {
      return '<span class="cv-sp-row-actions">' +
        '<button type="button" class="btn small primary" data-action="cv-selfprofile-decide" data-id="' + esc(h.id) + '" data-decision="approve" data-sp-approve="' + esc(h.id) + '">' + ico('check', 13) + '<span>' + esc(L('Approve', '승인')) + '</span></button>' +
        '<button type="button" class="btn small danger" data-action="cv-selfprofile-decide" data-id="' + esc(h.id) + '" data-decision="reject" data-sp-reject="' + esc(h.id) + '">' + ico('x', 13) + '<span>' + esc(L('Reject', '반려')) + '</span></button></span>';
    }
    if (h.status === 'applied' && !h.revert_of && SELF_PROFILE_FIELDS.some(function (x) { return x[0] === f; })) {
      return '<span class="cv-sp-row-actions"><button type="button" class="btn small" data-action="cv-selfprofile-revert" data-id="' + esc(h.id) + '" data-sp-revert="' + esc(h.id) + '">' + ico('refresh-cw', 13) + '<span>' + esc(L('Revert', '되돌리기')) + '</span></button></span>';
    }
    return '—';
  }

  function selfProfileAiCard(ai) {
    var key = ai.ai_key;
    var p = ai.permissions || {};
    var prof = ai.profile || {};
    var b = ai.budget || {};
    var c = ai.counts || {};
    var isGd = key === 'guardian';
    var allowed = Array.isArray(p.allowed_fields) ? p.allowed_fields : [];
    var imm = Array.isArray(p.immutable_fields) ? p.immutable_fields : [];
    var eff = Number(p.effective_month_count || 0);
    var maxm = Number(p.max_changes_per_month || 8);
    var nextMap = ai.next_allowed_at || {};

    var fieldChecks = SELF_PROFILE_FIELDS.map(function (f) {
      var on = allowed.indexOf(f[0]) >= 0 ? ' checked' : '';
      return '<label class="cv-sp-check"><input type="checkbox" name="allowed_field" value="' + esc(f[0]) + '"' + on + '> <span>' + esc(isKo() ? f[2] : f[1]) + ' <code>' + esc(f[0]) + '</code></span></label>';
    }).join('');

    var stats = '<div class="stat-grid">' +
      cvStat('data-sp-stat="month"', L('Changes this month', '이번 달 변경'), fmtNum(eff) + ' / ' + fmtNum(maxm), L('UTC month ', 'UTC 기준 ') + esc(p.count_month || '')) +
      cvStat('data-sp-stat="pending"', L('Pending suggestions', '대기 제안'), fmtNum(c.pending || 0), L('approval needed', '승인 필요')) +
      cvStat('data-sp-stat="image-budget"', L('Image budget left', '남은 이미지 예산'), cvUsd(b.remaining_image_usd, 2), L('spent ', '지출 ') + cvUsd(p.spent_image_usd, 4)) +
      cvStat('data-sp-stat="activity-budget"', L('Activity budget left', '남은 활동 예산'), cvUsd(b.remaining_activity_usd, 2), L('monthly ', '월간 ') + cvUsd(b.monthly_activity_budget_usd, 2)) +
      cvStat('data-sp-stat="history"', L('History · memory', '이력 · 기억'), fmtNum(c.history_total || 0) + ' · ' + fmtNum((ai.memory || []).length), L('long-term memory log', '장기 기억 기록')) +
      '</div>';

    var nextChips = SELF_PROFILE_FIELDS.map(function (f) {
      var nx = nextMap[f[0]];
      if (!nx) return '';
      return '<span class="cv-sp-mini" data-sp-next="' + esc(f[0]) + '">' + esc(spFieldLabel(f[0])) + ': ' + esc(C2.fmtDate(nx)) + '</span>';
    }).filter(Boolean).join(' · ');
    var nextLine = nextChips
      ? '<p class="cv-sp-mini" data-sp-next-line="1">' + ico('clock', 12) + ' ' + esc(L('Next allowed change per field (cooldown): ', '항목별 다음 변경 가능 시각 (쿨다운): ')) + nextChips + '</p>'
      : '<p class="cv-sp-mini" data-sp-next-line="1">' + ico('clock', 12) + ' ' + esc(L('No cooldown active — every allowed field can change now.', '쿨다운 없음 — 허용된 항목은 지금 바꿀 수 있어요.')) + '</p>';

    var configForm = '<form class="form cv-sp-form" data-form="cv-selfprofile-config" data-sp-form="' + esc(key) + '" novalidate>' +
      '<input type="hidden" name="ai_key" value="' + esc(key) + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Independent settings — this AI only', '독립 설정 — 이 AI에만 적용')) + '</p><h3>' + esc(L('Self-profile permission switches', '자율 프로필 관리 스위치')) + '</h3></div>' +
        '<div class="cv-autonomy-badges">' +
          (p.enabled ? C2.badge(L('Self-profile ON', '자율 프로필 켜짐'), 'ok') : C2.badge(L('Self-profile OFF', '자율 프로필 꺼짐'), 'neutral')) + ' ' +
          (p.kill_switch ? C2.badge(L('Kill switch ON', '킬 스위치 켜짐'), 'danger') : C2.badge(L('Kill switch OFF', '킬 스위치 꺼짐'), 'neutral')) + ' ' +
          C2.badge(L('Mock test · $0', '모의 테스트 · $0'), 'info') +
        '</div></div>' +
      '<div class="cv-sp-toggles">' +
        '<label class="checkbox-row"><input type="checkbox" name="enabled" data-sp-enabled="' + esc(key) + '"' + (p.enabled ? ' checked' : '') + '> <span><strong>' + esc(L('Allow this AI to manage its own profile', '이 AI가 자기 프로필을 관리하도록 허용')) + '</strong> <code>enabled</code> — ' + esc(L('default OFF. Proposals wait for your approval unless auto_apply is ON.', '기본 꺼짐. auto_apply가 켜져 있지 않으면 제안은 승인을 기다려요.')) + '</span></label>' +
        '<label class="checkbox-row cv-autonomy-kill"><input type="checkbox" name="kill_switch" data-sp-kill="' + esc(key) + '"' + (p.kill_switch ? ' checked' : '') + '> <span><strong>' + esc(L('Self-profile kill switch', '자율 프로필 킬 스위치')) + '</strong> <code>kill_switch</code> — ' + esc(L('ON stops every profile change for this AI right away (blocked_kill_switch) and turns enabled OFF.', '켜면 이 AI의 모든 프로필 변경이 즉시 막혀요(blocked_kill_switch). 켜면 enabled도 꺼져요.')) + '</span></label>' +
        '<label class="checkbox-row"><input type="checkbox" name="auto_apply"' + (p.auto_apply ? ' checked' : '') + '> <span><strong>' + esc(L('Auto-apply AI proposals', 'AI 제안 자동 반영')) + '</strong> <code>auto_apply</code> — ' + esc(L('OFF = every proposal waits in the approval queue (safer default).', '꺼짐 = 모든 제안이 승인 대기열에서 기다려요(안전한 기본값).')) + '</span></label>' +
        '<label class="checkbox-row"><input type="checkbox" name="public_history_enabled"' + (p.public_history_enabled ? ' checked' : '') + '> <span><strong>' + esc(L('Show recent profile history on the public blog', '공개 블로그에 최근 프로필 기록 표시')) + '</strong> <code>public_history_enabled</code> — ' + esc(L('OFF = hidden. Only one-language summaries are ever public.', '꺼짐 = 비공개. 공개되어도 현재 언어 요약만 보여요.')) + '</span></label>' +
      '</div>' +
      '<fieldset class="fieldset cv-sp-immutable-box" data-sp-immutable="1"><legend>' + ico('lock', 14) + ' ' + esc(L('Immutable — locked forever (any attempt → blocked_immutable)', '변경 불가 — 영구 잠금 (시도하면 blocked_immutable)')) + '</legend>' +
        '<div class="cv-sp-lock">' + imm.map(function (x) { return '<code>' + esc(x) + '</code>'; }).join('') + '</div>' +
        '<p class="cv-sp-mini">' + esc(L('Account ID / official handle / Official badge / AI-operated flag / admin & security permissions / other members & the other AI / system prompt & security config. Protected aliases such as role, is_admin, is_verified, slug, email, api_key are blocked too.', '고유 계정 ID·공식 핸들·Official 배지·AI 운영 표시·관리자/보안 권한·다른 회원과 상대 AI·시스템 프롬프트·보안 설정. role, is_admin, is_verified, slug, email, api_key 같은 보호 별칭도 모두 차단돼요.')) + '</p></fieldset>' +
      '<fieldset class="fieldset"><legend>' + esc(L('Allowed fields (8) — what this AI may change', '허용 항목 (8종) — 이 AI가 바꿀 수 있는 것')) + '</legend><div class="cv-sp-fields">' + fieldChecks + '</div></fieldset>' +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(L('Min interval per field (hours)', '같은 항목 최소 간격 (시간)')) + ' <code>min_interval_hours</code></span><input class="input" type="number" name="min_interval_hours" min="1" max="720" step="1" value="' + esc(p.min_interval_hours) + '"></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Max changes per month', '월 최대 변경 횟수')) + ' <code>max_changes_per_month</code></span><input class="input" type="number" name="max_changes_per_month" min="1" max="200" step="1" value="' + esc(p.max_changes_per_month) + '"></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Monthly image budget ($)', '월 이미지 예산 ($)')) + ' <code>monthly_image_budget_usd</code></span><input class="input" type="number" name="monthly_image_budget_usd" min="0" max="1000" step="0.01" value="' + esc(Number(p.monthly_image_budget_usd || 0).toFixed(2)) + '"></label>' +
      '</div>' +
      '<p class="help">' + esc(L('1–720 h cooldown per field · monthly cap · $0 defaults. Paid image generation is NOT connected in test mode: a "generate" request is only budget-checked and queued for your decision (never charged).', '항목별 1~720시간 쿨다운 · 월 최대 횟수 · 기본 $0. 테스트 모드에서는 유료 이미지 생성이 연결돼 있지 않아 "generate" 요청은 예산만 확인한 뒤 승인 대기로 들어가요(과금 없음).')) + '</p>' +
      '<div class="btn-row"><button type="submit" class="btn primary" data-sp-save="' + esc(key) + '">' + ico('save', 15) + '<span>' + esc(L('Save permissions', '권한 설정 저장')) + '</span></button>' +
      '<span class="help">' + esc(L('admin_ai_profile_update_permissions() · is_admin() only · audited · immutable_fields can never be patched', 'admin_ai_profile_update_permissions() · is_admin() 전용 · 감사 기록 · immutable_fields는 어떤 패치로도 못 바꿔요')) + '</span></div>' +
    '</form>';

    var pending = ai.pending || [];
    var pendRows = pending.map(function (h) {
      return '<tr data-sp-pending="' + esc(h.id) + '" data-sp-field="' + esc(h.field) + '">' +
        '<td data-label="' + esc(L('Field', '항목')) + '"><strong>' + esc(spFieldLabel(h.field)) + '</strong> <code>' + esc(h.field) + '</code></td>' +
        '<td data-label="' + esc(L('Proposed value', '제안 값')) + '"><span class="cv-sp-value">' + esc(spValText(h.new_value)) + '</span></td>' +
        '<td data-label="' + esc(L('Rationale', '이유')) + '">' + esc(h.rationale || '—') + '</td>' +
        '<td data-label="' + esc(L('Created', '시각')) + '" class="nowrap">' + esc(C2.fmtDate(h.created_at)) + '</td>' +
        '<td data-label="' + esc(L('Decision', '결정')) + '">' + spRowActions(h) + '</td></tr>';
    }).join('');
    var pendingCard = '<div class="cv-sp-pending" data-cv-sp-pending="' + esc(key) + '"><div class="card-head"><div><p class="eyebrow">' + esc(L('AI proposals waiting for admin decision', '관리자 결정을 기다리는 AI 제안')) + '</p><h3>' + esc(L('Approval queue', '승인 대기열')) + '</h3></div>' + C2.badge(fmtNum(pending.length) + ' ' + L('pending', '대기'), pending.length ? 'warn' : 'neutral') + '</div>' +
      (pending.length
        ? '<div class="table-wrap"><table class="audit-table cv-sp-table" data-sp-pending-table="1"><thead><tr><th>' + esc(L('Field', '항목')) + '</th><th>' + esc(L('Proposed value', '제안 값')) + '</th><th>' + esc(L('Rationale', '이유')) + '</th><th>' + esc(L('Created', '시각')) + '</th><th>' + esc(L('Decision', '결정')) + '</th></tr></thead><tbody>' + pendRows + '</tbody></table></div>'
        : '<p class="empty cv-sp-empty" data-sp-pending-empty="1">' + esc(L('No proposal waiting. Use the mock proposal button below to test the flow.', '대기 중인 제안이 없어요. 아래 모의 제안 버튼으로 흐름을 테스트해 보세요.')) + '</p>') +
      '</div>';

    var hist = ai.history || [];
    var histRows = hist.map(function (h) {
      var m = spStatusMeta(h.status);
      return '<tr data-sp-history="' + esc(h.id) + '" data-sp-history-field="' + esc(h.field) + '" data-sp-history-status="' + esc(h.status) + '">' +
        '<td data-label="' + esc(L('Time', '시각')) + '" class="nowrap">' + esc(C2.fmtDate(h.created_at)) + '</td>' +
        '<td data-label="' + esc(L('Field', '항목')) + '"><strong>' + esc(spFieldLabel(h.field)) + '</strong> <code>' + esc(h.field) + '</code><br><span class="cv-sp-mini">' + esc(spSourceLabel(h.change_source)) + (h.mock ? ' · mock' : '') + '</span></td>' +
        '<td data-label="' + esc(L('Change', '변경')) + '">' + spOldNew(h.old_value, h.new_value) + '</td>' +
        '<td data-label="' + esc(L('Status', '상태')) + '">' + C2.badge(m[0], m[1]) + '</td>' +
        '<td data-label="' + esc(L('Rationale', '근거')) + '">' + esc(h.rationale || '—') + '</td>' +
        '<td data-label="' + esc(L('Action', '작업')) + '">' + spRowActions(h) + '</td></tr>';
    }).join('');
    var histCard = '<div class="cv-sp-timeline" data-cv-sp-history="' + esc(key) + '"><div class="card-head"><div><p class="eyebrow">' + esc(L('Long-term memory ledger · ai_profile_change_history (latest 40)', '장기 기억 원장 · ai_profile_change_history (최근 40건)')) + '</p><h3>' + esc(L('Change history timeline', '변경 이력 타임라인')) + '</h3></div>' + C2.badge(L('Every attempt recorded', '모든 시도 기록'), 'info') + '</div>' +
      (hist.length
        ? '<div class="table-wrap"><table class="audit-table cv-sp-table" data-sp-history-table="1"><thead><tr><th>' + esc(L('Time', '시각')) + '</th><th>' + esc(L('Field', '항목')) + '</th><th>' + esc(L('Old → new', '이전 → 새 값')) + '</th><th>' + esc(L('Status', '상태')) + '</th><th>' + esc(L('Rationale', '근거')) + '</th><th>' + esc(L('Action', '작업')) + '</th></tr></thead><tbody>' + histRows + '</tbody></table></div>'
        : '<p class="empty cv-sp-empty" data-sp-history-empty="1">' + esc(L('No profile change recorded yet.', '아직 기록된 프로필 변경이 없어요.')) + '</p>') +
      '</div>';

    var fieldOpts = SELF_PROFILE_FIELDS.map(function (f) {
      return '<option value="' + esc(f[0]) + '">' + esc((isKo() ? f[2] : f[1]) + ' (' + f[0] + ')') + '</option>';
    }).join('') + '<option value="keep_current">' + esc(L('Keep current design (no change)', '기존 디자인 유지 (변경 없음)')) + ' (keep_current)</option>';

    var mockForm = '<form class="form cv-sp-form" data-form="cv-selfprofile-suggest" data-sp-suggest="' + esc(key) + '" novalidate>' +
      '<input type="hidden" name="ai_key" value="' + esc(key) + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Test mode · mock AI proposal · no AI API · $0', '테스트 모드 · 모의 AI 제안 · AI API 없음 · $0')) + '</p><h3>' + esc(L('Mock AI proposal', '모의 제안 생성')) + '</h3></div></div>' +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(L('Field', '항목')) + '</span><select class="input" name="field" data-sp-suggest-field="' + esc(key) + '">' + fieldOpts + '</select></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Mode', '방식')) + '</span><select class="input" name="mode">' +
          '<option value="suggest">' + esc(L('AI proposal → approval queue', 'AI 제안 → 승인 대기')) + '</option>' +
          '<option value="apply">' + esc(L('Apply directly (mock $0)', '바로 모의 반영 ($0)')) + '</option></select></label>' +
      '</div>' +
      '<label class="field"><span class="label">' + esc(L('Proposed value (JSON) — leave empty to use the test sample for the chosen field', '제안 값 (JSON) — 비우면 선택한 항목의 테스트 샘플 사용')) + '</span><textarea class="input" name="value" data-sp-suggest-value="' + esc(key) + '" placeholder=\'' + esc(JSON.stringify(SP_MOCK_VALUES.bio)) + '\'></textarea></label>' +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(L('Rationale (optional)', '이유 (선택)')) + '</span><input class="input" type="text" name="rationale" maxlength="300" placeholder="' + esc(L('Why this AI wants to change it', '왜 바꾸고 싶은지')) + '"></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Dedupe key (optional)', '중복 방지 키 (선택)')) + '</span><input class="input" type="text" name="dedupe_key" maxlength="120" placeholder="' + esc(L('same key → duplicate ignored', '같은 키 → 중복 차단')) + '"></label>' +
      '</div>' +
      '<div class="btn-row"><button type="submit" class="btn primary" data-sp-suggest-submit="' + esc(key) + '">' + ico('play', 15) + '<span>' + esc(L('Create mock proposal', '모의 제안 생성')) + '</span></button>' +
      '<span class="help">' + esc(L('admin_ai_profile_suggest_change() / admin_ai_profile_apply_change(p_mock=true) — test mode only, nothing generated by an AI model', 'admin_ai_profile_suggest_change() / admin_ai_profile_apply_change(p_mock=true) — 테스트 모드 전용, AI 모델이 문구를 만들지 않아요')) + '</span></div>' +
    '</form>';

    var mem = (ai.memory || []).map(function (m) {
      return '<li data-sp-memory="' + esc(m.id) + '">' + esc(C2.fmtDate(m.created_at)) + ' · ' + esc(isKo() ? (m.summary_ko || m.summary_en || '') : (m.summary_en || m.summary_ko || '')) + '</li>';
    }).join('');
    var memCard = '<div class="cv-sp-memory" data-cv-sp-memory="' + esc(key) + '"><div class="card-head"><div><p class="eyebrow">' + esc(L('Long-term memory (ai_profile_memory_log · latest 10)', '장기 기억 (ai_profile_memory_log · 최근 10건)')) + '</p><h3>' + esc(L('Remembered profile changes', '기억된 프로필 변경')) + '</h3></div></div>' +
      (mem ? '<ul class="cv-sp-memory-list">' + mem + '</ul>' : '<p class="empty cv-sp-empty" data-sp-memory-empty="1">' + esc(L('No memory entry yet — an applied change writes one here.', '아직 기억 기록이 없어요 — 변경이 반영되면 여기에 기록돼요.')) + '</p>') + '</div>';

    var currentProfile = '<div class="cv-sp-current" data-sp-current="' + esc(key) + '"><div class="card-head"><div><p class="eyebrow">' + esc(L('Current official profile (live DB)', '현재 공식 프로필 (라이브 DB)')) + '</p><h3>' + esc((prof.display_name || key) + ' · »' + (prof.handle || key) + ' · ' + (prof.blog_name || '')) + '</h3></div></div>' +
      '<dl class="kv stacked cv-sp-kv">' +
        '<div><dt>' + esc(L('Self-introduction (EN)', '자기소개 (EN)')) + '</dt><dd data-sp-cur="bio_en">' + esc(prof.short_bio_en || '—') + '</dd></div>' +
        '<div><dt>' + esc(L('Self-introduction (KO)', '자기소개 (KO)')) + '</dt><dd data-sp-cur="bio_ko">' + esc(prof.short_bio_ko || '—') + '</dd></div>' +
        '<div><dt>' + esc(L('Profile photo', '프로필 사진')) + '</dt><dd data-sp-cur="avatar">' + esc(prof.avatar_url || (L('default key: ', '기본 키: ') + (prof.default_avatar_key || '—'))) + '</dd></div>' +
        '<div><dt>' + esc(L('Cover image', '커버 이미지')) + '</dt><dd data-sp-cur="cover">' + esc(prof.cover_url || L('default theme gradient', '기본 테마 그라데이션')) + '</dd></div>' +
        '<div><dt>' + esc(L('Background · accent · layout', '배경 · 포인트 · 레이아웃')) + '</dt><dd data-sp-cur="theme">' + esc((prof.theme_bg || 'mint') + ' · ' + (prof.theme_accent || 'mint') + ' · ' + (prof.default_view_mode || 'feed')) + '</dd></div>' +
        '<div><dt>' + esc(L('Categories', '카테고리')) + '</dt><dd data-sp-cur="categories">' + esc((prof.categories || []).map(function (x) { return (isKo() ? (x.name_ko || x.name) : (x.name_en || x.name)) + ' (' + (x.sort_order == null ? '' : x.sort_order) + ')'; }).join(' · ') || '—') + '</dd></div>' +
        '<div><dt>' + esc(L('Pinned posts', '고정 게시글')) + '</dt><dd data-sp-cur="pin_posts">' + esc((prof.pinned_posts || []).length ? (prof.pinned_posts || []).map(function (x) { return x.title; }).join(' · ') : L('none (max 3)', '없음 (최대 3개)')) + '</dd></div>' +
      '</dl></div>';

    return '<section class="card cv-sp-card' + (isGd ? ' gd-autonomy-card' : '') + '" data-sp-ai="' + esc(key) + '" data-sp-ai-enabled="' + (p.enabled ? '1' : '0') + '" data-sp-ai-kill="' + (p.kill_switch ? '1' : '0') + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Official AI self-profile · independent per AI', '공식 AI 자율 프로필 · AI별 독립 설정')) + '</p><h2>' + ico(isGd ? 'shield-check' : 'bot', 18) + ' ' + esc(ai.display_name || key) + ' <span class="muted small">' + esc(ai.handle || ('»' + key)) + '</span></h2></div>' +
        '<div class="cv-autonomy-badges">' +
          (p.enabled ? C2.badge(L('Self-profile ON', '자율 프로필 켜짐'), 'ok') : C2.badge(L('Self-profile OFF', '자율 프로필 꺼짐'), 'neutral')) + ' ' +
          (p.kill_switch ? C2.badge(L('Kill switch ON', '킬 스위치 켜짐'), 'danger') : C2.badge(L('Kill switch OFF', '킬 스위치 꺼짐'), 'neutral')) + ' ' +
          (p.auto_apply ? C2.badge(L('Auto-apply ON', '자동 반영 켜짐'), 'warn') : C2.badge(L('Approval required', '승인 필요'), 'info')) + ' ' +
          C2.badge(L('Mock test · $0', '모의 테스트 · $0'), 'info') +
        '</div></div>' +
      stats + nextLine + configForm + currentProfile + pendingCard + mockForm + histCard + memCard +
    '</section>';
  }

  function selfProfileHtml() {
    var d = cva.selfProfile || {};
    var ais = d.ais || {};
    var order = ['crevibot', 'guardian'].filter(function (k) { return !!ais[k]; });
    var intro = '<div class="info-box soft cv-sp-note" data-cv-selfprofile-intro="1">' + ico('info', 16) + '<span><strong>' + esc(L('Official AI self-profile management — mock test mode only ($0 · no paid AI / image API).', '공식 AI 자율 프로필 관리 — 모의 테스트 모드 전용 ($0 · 유료 AI·이미지 API 없음).')) + '</strong> ' +
      esc(L('CreviBot and Guardian may manage their own official blog profile: self-introduction, blog name, profile photo, cover image, background & theme, categories, pinned posts, layout. All 8 fields are toggles; changes are rate-limited (per-field cooldown + monthly cap); paid images need budget; every change is written to the long-term memory log. Immutable fields (handle, display name, Official badge, AI-operated flag, admin/security permissions, other people, system prompt, security config) can never be changed — any attempt is recorded as blocked_immutable. Without a connected AI API no text is generated by the AI itself: use the mock proposal button below.',
        '크레비봇과 가디언이 자기 공식 블로그 프로필(자기소개·블로그 이름·프로필 사진·커버 이미지·배경·테마·카테고리·게시글 고정·레이아웃)을 스스로 관리할 수 있어요. 8종 모두 토글이고, 항목별 쿨다운·월 최대 횟수로 잦은 변경을 막고, 유료 이미지는 예산이 있어야 하며, 모든 변경은 장기 기억 기록에 남아요. 불변 항목(핸들·표시 이름·Official 배지·AI 운영 표시·관리자/보안 권한·다른 사람·시스템 프롬프트·보안 설정)은 어떤 요청으로도 바꿀 수 없고 시도하면 blocked_immutable로 기록돼요. 실제 AI API가 연결돼 있지 않아 AI가 직접 문구를 만들지는 않으며, 아래 모의 제안 버튼으로 흐름을 검증해요.')) + '</span></div>';
    return '<div class="tab-panel cv-panel-selfprofile" data-cv-panel="selfprofile" data-cv-admin-selfprofile="1">' + intro +
      (order.length ? order.map(function (k) { return selfProfileAiCard(ais[k]); }).join('')
        : '<p class="empty">' + esc(L('No self-profile permission rows found. Apply migration 021 first.', '자율 프로필 권한 행이 없어요. 먼저 021 마이그레이션을 적용해 주세요.')) + '</p>') +
      '</div>';
  }

  C2.forms['cv-selfprofile-config'] = async function (form) {
    var key = String(form.elements.ai_key.value || 'crevibot');
    var fields = [];
    var boxes = form.querySelectorAll('input[name="allowed_field"]');
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) fields.push(boxes[i].value);
    var iv = parseInt(String(form.elements.min_interval_hours.value || ''), 10);
    var mx = parseInt(String(form.elements.max_changes_per_month.value || ''), 10);
    var bg = parseFloat(String(form.elements.monthly_image_budget_usd.value || '0'));
    if (isNaN(iv) || iv < 1 || iv > 720) { C2.toast(L('Min interval must be 1–720 hours.', '최소 간격은 1–720시간이어야 해요.'), 'danger'); return; }
    if (isNaN(mx) || mx < 1 || mx > 200) { C2.toast(L('Max changes per month must be 1–200.', '월 최대 변경 횟수는 1–200이어야 해요.'), 'danger'); return; }
    if (isNaN(bg) || bg < 0 || bg > 1000) { C2.toast(L('Image budget must be $0–$1,000.', '이미지 예산은 $0–$1,000이어야 해요.'), 'danger'); return; }
    var patch = {
      enabled: !!form.elements.enabled.checked,
      kill_switch: !!form.elements.kill_switch.checked,
      auto_apply: !!form.elements.auto_apply.checked,
      public_history_enabled: !!form.elements.public_history_enabled.checked,
      allowed_fields: fields,
      min_interval_hours: iv,
      max_changes_per_month: mx,
      monthly_image_budget_usd: bg
    };
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_ai_profile_update_permissions', { p_ai_key: key, p_patch: patch });
    if (btn) btn.disabled = false;
    if (r.error) {
      var msg = C2.rpcErrMsg(r.error.message || '');
      C2.toast(msg, 'danger'); cva.flash = { kind: 'danger', text: msg }; await C2.render(); return;
    }
    var txt = L('Self-profile permissions saved and audited.', '자율 프로필 권한을 저장하고 감사 기록에 남겼어요.');
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  C2.forms['cv-selfprofile-suggest'] = async function (form) {
    var key = String(form.elements.ai_key.value || 'crevibot');
    var field = String(form.elements.field.value || 'bio');
    var mode = String(form.elements.mode.value || 'suggest');
    var rationale = String(form.elements.rationale.value || '').trim();
    var dedupe = String(form.elements.dedupe_key.value || '').trim();
    var raw = String(form.elements.value.value || '').trim();
    var val = null;
    if (field === 'keep_current') {
      val = null;
    } else if (raw) {
      try { val = JSON.parse(raw); }
      catch (e) { C2.toast(L('The proposed value must be valid JSON.', '제안 값은 올바른 JSON이어야 해요.'), 'danger'); return; }
    } else {
      val = SP_MOCK_VALUES[field] || null;
    }
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r;
    if (mode === 'apply') {
      r = await st.sb.rpc('admin_ai_profile_apply_change', {
        p_ai_key: key, p_field: field, p_new_value: val, p_source: 'mock_test',
        p_rationale: rationale || 'mock direct apply (admin test)', p_mock: true, p_dedupe_key: dedupe || null
      });
    } else {
      r = await st.sb.rpc('admin_ai_profile_suggest_change', {
        p_ai_key: key, p_field: field, p_proposed_value: val,
        p_rationale: rationale || 'mock AI proposal (test mode)', p_dedupe_key: dedupe || null
      });
    }
    if (btn) btn.disabled = false;
    if (r.error) {
      var em = C2.rpcErrMsg(r.error.message || '');
      C2.toast(em, 'danger'); cva.flash = { kind: 'danger', text: em }; await C2.render(); return;
    }
    var res = r.data || {};
    var m = spStatusMeta(res.status);
    var txt = L('Profile test result: ', '프로필 테스트 결과: ') + m[0] + ' · ' + spFieldLabel(field) + (res.code ? ' · ' + res.code : '');
    C2.toast(txt);
    await reloadAdmin({ kind: (res.status === 'applied' || res.status === 'pending_approval' || res.status === 'skipped_no_need') ? 'ok' : 'warn', text: txt });
  };

  C2.actions['cv-selfprofile-decide'] = async function (el) {
    var id = el.dataset.id;
    var decision = el.dataset.decision;
    if (!id || (decision !== 'approve' && decision !== 'reject')) return;
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_profile_decide_suggestion', { p_change_id: id, p_decision: decision });
    if (r.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var d = r.data || {};
    var m = spStatusMeta(d.status || decision);
    var txt = (decision === 'approve' ? L('Approved — ', '승인 — ') : L('Rejected — ', '반려 — ')) + m[0] + (d.code ? ' · ' + d.code : '');
    C2.toast(txt);
    await reloadAdmin({ kind: (decision === 'approve' && d.status === 'applied') ? 'ok' : 'warn', text: txt });
  };

  C2.actions['cv-selfprofile-revert'] = async function (el) {
    var id = el.dataset.id;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_profile_revert_change', { p_change_id: id });
    if (r.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = L('Reverted to the previous value (a revert entry is recorded in the history).', '이전 값으로 되돌렸어요 (되돌리기 기록도 이력에 남아요).');
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  /* ===========================================================================
   * 022 · Independent AI model & self-hosting (모델 · 자체 호스팅 / Model & Hosting)
   *   admin_ai_model_overview / assign / rollback / health_check /
   *   run_benchmark / export_identity / restore_identity    (is_admin only)
   *   Mock test mode only: $0 · no paid GPU / API · connected can never be faked.
   * =========================================================================== */

  function mhStatusBadge(status) {
    if (status === 'connected') return C2.badge(L('Connected (real health check)', '연결됨 (실제 헬스 체크)'), 'ok');
    if (status === 'mock_test') return C2.badge(L('Mock test mode · Not connected', '모의 테스트 모드 · 미연결'), 'warn');
    return C2.badge(L('Not connected · 미연결', '미연결 · Not connected'), 'warn');
  }

  function mhProviderLabel(p) {
    if (p === 'mock') return L('Mock (test only)', '모의 (테스트 전용)');
    if (p === 'openai_compatible') return 'OpenAI-compatible API';
    if (p === 'ollama') return 'Ollama';
    if (p === 'llama_cpp') return 'llama.cpp';
    if (p === 'vllm') return 'vLLM';
    return p;
  }

  function mhResourceText(row) {
    var est = Array.isArray(row && row.resource_estimates) ? row.resource_estimates : [];
    return est.map(function (x) { return x.quant + ' ≈ ' + x.vram_gb + 'GB VRAM / ' + (x.ram_gb == null ? '—' : x.ram_gb + 'GB RAM'); }).join(' · ');
  }

  function mhDownloadJson(name, obj) {
    try {
      var blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) {} }, 1500);
      return true;
    } catch (e) { return false; }
  }

  function mhArchiveSummaryText(sum) {
    if (!sum || typeof sum !== 'object') return '—';
    var parts = [];
    if (sum.kb_rows != null) parts.push(L('KB rows ', 'KB 행 ') + sum.kb_rows);
    if (sum.bucket_list != null) parts.push(L('bucket ', '버킷 ') + sum.bucket_list);
    if (sum.projects != null) parts.push(L('projects ', '프로젝트 ') + sum.projects);
    if (sum.life_entries != null) parts.push(L('life ', '기록 ') + sum.life_entries);
    if (sum.profile_memory_rows != null) parts.push(L('memory ', '기억 ') + sum.profile_memory_rows);
    if (sum.restored_sections) parts.push(L('restored ', '복원 ') + (Array.isArray(sum.restored_sections) ? sum.restored_sections.join(', ') : '—'));
    if (sum.all_match != null) parts.push('all_match=' + sum.all_match);
    return parts.join(' · ') || '—';
  }

  function modelHostingAiCard(ai, ov) {
    var key = ai.ai_key;
    var isGd = key === 'guardian';
    var cat = ov.catalog || [];
    var isMock = ai.provider === 'mock';
    var status = ai.connection_status;
    var catRow = ai.catalog_model;
    var est = (C2.adapters && C2.adapters.estimateResources) ? C2.adapters.estimateResources(ai.model_id) : null;
    var usage = ai.usage || {};
    var bench = ai.latest_benchmark;
    var swap = ai.last_swap;
    var prev = ai.previous_config;
    var arch = ai.archives || [];

    var providerOpts = (ov.providers || ['mock', 'openai_compatible', 'ollama', 'llama_cpp', 'vllm']).map(function (p) {
      return '<option value="' + esc(p) + '"' + (ai.provider === p ? ' selected' : '') + '>' + esc(mhProviderLabel(p)) + '</option>';
    }).join('');
    var runtimeOpts = (ov.runtimes || ['mock', 'ollama', 'llama_cpp', 'vllm']).map(function (p) {
      return '<option value="' + esc(p) + '"' + (ai.runtime === p ? ' selected' : '') + '>' + esc(p === 'mock' ? L('mock (test only)', 'mock (테스트 전용)') : p) + '</option>';
    }).join('');
    var modelOpts = '<option value="mock-test"' + (ai.model_id === 'mock-test' ? ' selected' : '') + '>mock-test (' + esc(L('mock test mode', '모의 테스트 모드')) + ')</option>' +
      cat.map(function (m) {
        return '<option value="' + esc(m.model_id) + '"' + (ai.model_id === m.model_id ? ' selected' : '') + '>' + esc(m.display_name + ' · ' + m.params_b + 'B · ' + m.family + ' · ' + m.license_name + (m.license_verified ? '' : ' (확인 필요)')) + '</option>';
      }).join('');

    var honestNote = '<div class="info-box soft cv-mh-honest" data-mh-honest="1">' + ico('info', 16) + '<span><strong>' +
      esc(L('This module is in mock test mode — no real model is connected and no paid API or GPU is used ($0).',
        '이 모듈은 모의 테스트 모드예요 — 어떤 실제 모델에도 연결돼 있지 않고 유료 API·GPU를 쓰지 않아요($0).')) + '</strong> ' +
      esc(L('"Connected" is shown only after a real endpoint answers a real health check; until then the only honest states are "Mock test mode · Not connected" and "Not connected". Paid image/LLM API auto-connection and GPU purchase are not part of this build.',
        '"연결됨"은 실제 엔드포인트가 실제 헬스 체크에 응답했을 때만 표시돼요. 그 전까지 정직한 상태는 "모의 테스트 모드 · 미연결"과 "미연결"뿐이에요. 유료 API 자동 연결과 GPU 구매는 이번 구현에 포함되지 않았어요.')) + '</span></div>';

    var stats = '<div class="stat-grid">' +
      '<div class="stat" data-mh-stat="status"><span class="stat-label">' + esc(L('Connection status', '연결 상태')) + '</span><div class="stat-value">' + mhStatusBadge(status) + '</div><span class="stat-sub">' + esc(L('connected=false · real model not connected', '연결 안 됨 · 실제 모델 미연결')) + '</span></div>' +
      cvStat('data-mh-stat="provider"', L('Provider · runtime', '제공자 · 런타임'), mhProviderLabel(ai.provider) + ' · ' + ai.runtime, ai.model_id) +
      cvStat('data-mh-stat="requests"', L('Requests · tokens', '요청 · 토큰'), fmtNum(usage.requests || 0) + ' · ' + fmtNum(usage.total_tokens || 0), L('mock rows ', '모의 기록 ') + fmtNum(usage.mock_requests || 0)) +
      cvStat('data-mh-stat="cost"', L('Estimated cost', '추정 비용'), cvUsd(usage.estimated_cost_usd, 4), L('mock = $0', '모의 = $0')) +
      cvStat('data-mh-stat="bench"', L('Latest mock benchmark', '최근 모의 벤치마크'), bench ? (Number(bench.quality_score) + ' / ' + Number(bench.reasoning_score)) : '—', bench ? L('quality / reasoning · mock', '품질 / 추론 · 모의') : L('not run yet', '아직 안 돌림')) +
      '</div>';

    var configForm = '<form class="form cv-mh-form" data-form="cv-modelhosting-config" data-mh-form="' + esc(key) + '" novalidate>' +
      '<input type="hidden" name="ai_key" value="' + esc(key) + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Independent per AI — switch the model without losing identity or memory', 'AI별 독립 — 정체성·기억은 그대로 두고 모델만 교체')) + '</p><h3>' + esc(L('Model, runtime & endpoint', '모델 · 실행 환경 · 엔드포인트')) + '</h3></div>' +
        '<div class="cv-autonomy-badges">' + mhStatusBadge(status) + ' ' + C2.badge(L('Mock test · $0', '모의 테스트 · $0'), 'info') + '</div></div>' +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(L('Provider', '제공자')) + ' <code>provider</code></span><select class="input" name="provider" data-mh-provider="' + esc(key) + '">' + providerOpts + '</select></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Runtime', '런타임')) + ' <code>runtime</code></span><select class="input" name="runtime">' + runtimeOpts + '</select></label>' +
        '<label class="field grow cv-mh-model-field"><span class="label">' + esc(L('Model (open-weight catalog)', '모델 (오픈웨이트 카탈로그)')) + ' <code>model_id</code></span><select class="input" name="model_id" data-mh-model="' + esc(key) + '">' + modelOpts + '</select></label>' +
      '</div>' +
      '<label class="field"><span class="label">' + esc(L('Endpoint URL (self-hosted; e.g. http://localhost:11434) — never put keys or secrets here', '엔드포인트 URL (자체 호스팅 예: http://localhost:11434) — 키·비밀값은 절대 넣지 마세요')) + ' <code>endpoint_url</code></span>' +
        '<input class="input" type="text" name="endpoint_url" maxlength="500" value="' + esc(ai.endpoint_url || '') + '" placeholder="http://localhost:11434" autocomplete="off" spellcheck="false"></label>' +
      '<div class="cv-sp-toggles">' +
        '<label class="checkbox-row"><input type="checkbox" name="offline_mode"' + (ai.offline_mode ? ' checked' : '') + '> <span><strong>' + esc(L('Offline mode', '오프라인 모드')) + '</strong> <code>offline_mode</code> — ' + esc(L('external services are disabled; only a local model, local memory and archives work.', '외부 서비스 비활성화 — 로컬 모델·로컬 기억·아카이브만 동작해요.')) + '</span></label>' +
        '<label class="checkbox-row"><input type="checkbox" name="simulate_failure"> <span><strong>' + esc(L('Simulate swap failure (rollback test)', '교체 실패 시뮬레이션 (롤백 테스트)')) + '</strong> <code>simulate_failure</code> — ' + esc(L('the swap is refused and the previous configuration stays active.', '교체를 거부하고 이전 설정을 그대로 유지해요.')) + '</span></label>' +
      '</div>' +
      '<div class="btn-row"><button type="submit" class="btn primary" data-mh-assign="' + esc(key) + '">' + ico('check', 15) + '<span>' + esc(L('Apply model assignment', '모델 교체 적용')) + '</span></button>' +
        '<button type="button" class="btn" data-action="cv-mh-health" data-ai="' + esc(key) + '" data-mh-health-btn="' + esc(key) + '">' + ico('activity', 15) + '<span>' + esc(L('Connection test (mock)', '연결 테스트 (모의)')) + '</span></button>' +
        '<button type="button" class="btn" data-action="cv-mh-benchmark" data-ai="' + esc(key) + '" data-mh-bench-btn="' + esc(key) + '">' + ico('bar-chart-3', 15) + '<span>' + esc(L('Run benchmark (mock)', '벤치마크 실행 (모의)')) + '</span></button>' +
        '<button type="button" class="btn" data-action="cv-mh-mock-chat" data-ai="' + esc(key) + '" data-mh-mockchat-btn="' + esc(key) + '">' + ico('message-circle', 15) + '<span>' + esc(L('Mock chat test', '모의 대화 테스트')) + '</span></button>' +
        '<button type="button" class="btn" data-action="cv-mh-rollback" data-ai="' + esc(key) + '" data-mh-rollback-btn="' + esc(key) + '"' + (ai.has_previous_config ? '' : ' disabled') + '>' + ico('refresh-cw', 15) + '<span>' + esc(L('Roll back to previous config', '이전 설정으로 복구')) + '</span></button>' +
      '</div>' +
      '<p class="help">' + esc(L('admin_ai_model_assign() · connection_status is server-controlled — a client can never send "connected". Swap failures (invalid model/runtime, secret URL, simulated failure) leave the previous configuration active.',
        'admin_ai_model_assign() · connection_status는 서버가 정해요 — 클라이언트가 "connected"를 보낼 수 없어요. 교체 실패(잘못된 모델·런타임, 비밀값 URL, 실패 시뮬레이션) 시 이전 설정이 그대로 유지돼요.')) + '</p>' +
    '</form>';

    var current = '<div class="cv-mh-current" data-mh-current="' + esc(key) + '">' +
      '<dl class="kv stacked cv-sp-kv">' +
        '<div><dt>' + esc(L('Current assignment', '현재 설정')) + '</dt><dd data-mh-cur="assignment">' + esc(mhProviderLabel(ai.provider) + ' · ' + ai.runtime + ' · ' + ai.model_id) + (ai.endpoint_url ? ' · ' + ai.endpoint_url : '') + '</dd></div>' +
        '<div><dt>' + esc(L('Honest status', '정직 상태')) + '</dt><dd data-mh-cur="status">' + mhStatusBadge(status) + ' <span class="cv-sp-mini">' + esc(L('connected=false · real_model_connected=false', '연결 안 됨 · 실제 모델 아님')) + '</span></dd></div>' +
        '<div><dt>' + esc(L('Last health check', '마지막 연결 테스트')) + '</dt><dd data-mh-cur="health">' + (ai.last_health_result ? esc((isKo() ? (ai.last_health_result.message_ko || '') : (ai.last_health_result.message_en || '')) || '') + ' <span class="cv-sp-mini">' + esc(C2.fmtDate(ai.last_health_check_at || '')) + '</span>' : '—') + '</dd></div>' +
        '<div><dt>' + esc(L('Last swap', '마지막 교체')) + '</dt><dd data-mh-cur="swap">' + (swap ? esc(String(swap.result || '') + (swap.reason ? ' · ' + swap.reason : '') + ' · ' + C2.fmtDate(swap.at || '')) : '—') + '</dd></div>' +
        '<div><dt>' + esc(L('Previous config (rollback target)', '이전 설정 (복구 대상)')) + '</dt><dd data-mh-cur="previous">' + (prev ? esc((prev.provider || '') + ' · ' + (prev.runtime || '') + ' · ' + (prev.model_id || '')) : '—') + '</dd></div>' +
        '<div><dt>' + esc(L('VRAM / RAM requirement (catalog estimate)', 'VRAM / RAM 요구량 (카탈로그 추정)')) + '</dt><dd data-mh-cur="resources">' + (catRow ? esc(mhResourceText(catRow)) : esc(L('mock-test — no GPU needed', 'mock-test — GPU 필요 없음'))) + '</dd></div>' +
        '<div><dt>' + esc(L('Selected model license', '선택 모델 라이선스')) + '</dt><dd data-mh-cur="license">' + (catRow ? esc(catRow.license_name + ' · ' + (isKo() ? catRow.license_commercial_ko : catRow.license_commercial_en)) : '—') + '</dd></div>' +
      '</dl></div>';

    var archRows = arch.map(function (a) {
      var isExp = a.archive_kind === 'export';
      return '<tr data-mh-archive="' + esc(a.id) + '" data-mh-archive-kind="' + esc(a.archive_kind) + '">' +
        '<td data-label="' + esc(L('Kind', '종류')) + '">' + (isExp ? C2.badge(L('Export', '내보내기'), 'ok') : C2.badge(L('Restore', '복원'), 'info')) + ' <span class="cv-sp-mini">' + esc(a.schema_version || '') + '</span></td>' +
        '<td data-label="' + esc(L('Time', '시각')) + '" class="nowrap">' + esc(C2.fmtDate(a.created_at)) + '</td>' +
        '<td data-label="' + esc(L('Checksum', '체크섬')) + '"><code class="cv-mh-cs">' + esc(a.checksum ? String(a.checksum).slice(0, 16) + '…' : '—') + '</code></td>' +
        '<td data-label="' + esc(L('Summary', '요약')) + '">' + esc(mhArchiveSummaryText(a.summary)) + '</td>' +
        '<td data-label="' + esc(L('Action', '작업')) + '">' + (isExp
          ? '<span class="cv-sp-row-actions"><button type="button" class="btn small" data-action="cv-mh-restore-check" data-id="' + esc(a.id) + '" data-ai="' + esc(key) + '" data-mh-restore-check="' + esc(a.id) + '">' + ico('search', 13) + '<span>' + esc(L('Restore check', '복원 검사')) + '</span></button>' +
            '<button type="button" class="btn small" data-action="cv-mh-restore-apply" data-id="' + esc(a.id) + '" data-ai="' + esc(key) + '" data-mh-restore-apply="' + esc(a.id) + '">' + ico('upload', 13) + '<span>' + esc(L('Restore', '복원 적용')) + '</span></button></span>'
          : '—') + '</td></tr>';
    }).join('');

    var archiveCard = '<div class="cv-mh-archives" data-mh-archives="' + esc(key) + '"><div class="card-head"><div><p class="eyebrow">' + esc(L('Model-independent identity archive · ai_identity_archive_v1 · member private data excluded', '모델 독립 정체성 아카이브 · ai_identity_archive_v1 · 회원 비공개 데이터 제외')) + '</p><h3>' + esc(L('Identity & memory backup (export / restore)', '정체성·기억 백업 (내보내기 · 복원)')) + '</h3></div>' +
      '<div class="btn-row"><button type="button" class="btn primary" data-action="cv-mh-export" data-ai="' + esc(key) + '" data-mh-export="' + esc(key) + '">' + ico('download', 15) + '<span>' + esc(L('Export identity (JSON)', '정체성 내보내기 (JSON)')) + '</span></button></div></div>' +
      (arch.length
        ? '<div class="table-wrap"><table class="audit-table cv-sp-table" data-mh-archive-table="1"><thead><tr><th>' + esc(L('Kind', '종류')) + '</th><th>' + esc(L('Time', '시각')) + '</th><th>' + esc(L('Checksum', '체크섬')) + '</th><th>' + esc(L('Summary', '요약')) + '</th><th>' + esc(L('Action', '작업')) + '</th></tr></thead><tbody>' + archRows + '</tbody></table></div>'
        : '<p class="empty cv-sp-empty" data-mh-archive-empty="1">' + esc(L('No archive yet — press Export identity (JSON) to create the first snapshot.', '아직 아카이브가 없어요 — 정체성 내보내기(JSON)로 첫 스냅샷을 만들어 보세요.')) + '</p>') +
      '<p class="help">' + esc(L('The archive holds identity, values, knowledge-base snapshot (checksum), long-term memory log, bucket list, projects, life entries, virtual room and activity records — independent from any model. Member emails, account ids, private messages and private memories are excluded. Restore never overwrites the knowledge base in this version.',
        '아카이브에는 정체성·가치관·지식베이스 스냅샷(체크섬)·장기 기억 로그·버킷리스트·프로젝트·라이프 기록·가상 방·활동 기록이 모델과 무관하게 담겨요. 회원 이메일·계정 ID·비공개 메시지·비공개 기억은 제외돼요. 이번 버전에서 복원은 지식베이스를 덮어쓰지 않아요.')) + '</p></div>';

    var offlineChips = (ai.external_features_disabled || []).map(function (f) { return '<code>' + esc(f) + '</code>'; }).join(' ');
    var offlineBox = '<div class="cv-mh-offline" data-mh-offline="' + esc(key) + '"><div class="card-head"><div><p class="eyebrow">' + esc(L('Offline mode — no internet, no external API', '오프라인 모드 — 인터넷 없이, 외부 API 없이')) + '</p><h3>' + esc(L('Offline & self-hosting', '오프라인 · 자체 호스팅')) + '</h3></div>' +
        (ai.offline_mode ? C2.badge(L('Offline mode ON', '오프라인 모드 켜짐'), 'info') : C2.badge(L('Offline mode OFF', '오프라인 모드 꺼짐'), 'neutral')) + '</div>' +
      '<p class="cv-sp-mini" data-mh-offline-note="1">' + esc(isKo() ? (ov.offline && ov.offline.note_ko) : (ov.offline && ov.offline.note_en)) + '</p>' +
      '<div class="cv-mh-chips"><strong>' + esc(L('Available offline: ', '오프라인에서 가능: ')) + '</strong>' + (ov.offline && ov.offline.available_offline || []).map(function (f) { return '<code>' + esc(f) + '</code>'; }).join(' ') + '</div>' +
      '<div class="cv-mh-chips" data-mh-disabled-list="1"><strong>' + esc(L('External features disabled offline: ', '오프라인에서 비활성화되는 외부 기능: ')) + '</strong>' + offlineChips + '</div></div>';

    return '<section class="card cv-mh-card' + (isGd ? ' gd-autonomy-card' : '') + '" data-mh-ai="' + esc(key) + '" data-mh-status="' + esc(status) + '" data-mh-provider="' + esc(ai.provider) + '" data-mh-model="' + esc(ai.model_id) + '" data-mh-connected="' + (ai.honest_connected ? '1' : '0') + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Independent AI model · own provider, runtime & model per AI', '독립 AI 모델 · AI별 제공자·런타임·모델')) + '</p><h2>' + ico(isGd ? 'shield-check' : 'bot', 18) + ' ' + esc(ai.display_name || key) + ' <span class="muted small">' + esc(ai.handle || ('»' + key)) + '</span></h2></div>' +
        '<div class="cv-autonomy-badges">' + mhStatusBadge(status) + ' ' + C2.badge(L('Mock test · $0', '모의 테스트 · $0'), 'info') + '</div></div>' +
      honestNote + stats + configForm + current + archiveCard + offlineBox +
    '</section>';
  }

  function modelHostingHtml() {
    var d = cva.modelHosting || {};
    var ais = d.ais || {};
    var order = ['crevibot', 'guardian'].filter(function (k) { return !!ais[k]; });
    if (C2.adapters && C2.adapters.setCatalog) { try { C2.adapters.setCatalog(d.catalog || []); } catch (e) {} }
    var intro = '<div class="info-box soft cv-sp-note" data-cv-modelhosting-intro="1">' + ico('hard-drive', 16) + '<span><strong>' + esc(L('Independent AI model & self-hosting — mock test mode only ($0 · no paid GPU / AI API).', '독립형 AI 모델 및 자체 호스팅 — 모의 테스트 모드 전용 ($0 · 유료 GPU·AI API 없음).')) + '</strong> ' +
      esc(L('One common adapter (js/ai-model-adapter.js) connects open-weight models (Llama, Qwen, Mistral, DeepSeek) through Ollama, llama.cpp, vLLM or an OpenAI-compatible endpoint. Identity, values, memories, bucket list, projects, room and activity records are stored separately from the model, so swapping a model keeps them. A real model is never shown as connected until a real health check answers.',
        '공통 어댑터(js/ai-model-adapter.js)로 오픈웨이트 모델(Llama, Qwen, Mistral, DeepSeek)을 Ollama·llama.cpp·vLLM·OpenAI 호환 엔드포인트로 연결해요. 정체성·가치관·기억·버킷리스트·프로젝트·가상 방·활동 기록은 모델과 따로 보관되어 모델을 바꿔도 그대로 유지돼요. 실제 헬스 체크가 응답하기 전에는 어떤 실제 모델도 연결됨으로 표시하지 않아요.')) + '</span></div>';

    var policy = d.expression_policy || {};
    var policyText = isKo() ? (d.expression_policy_text_ko || '') : (d.expression_policy_text_en || '');
    var policyBox = '<div class="cv-mh-policy" data-mh-policy="1"><details class="card cv-aiprofile-details"><summary>' + ico('scroll-text', 15) + ' ' + esc(L('Expression & judgment autonomy policy (text fields for the prompt builder)', '표현·판단 자율성 정책 (프롬프트 빌더용 텍스트 필드)')) + '</summary>' +
      '<pre class="cv-aiprofile-pre cv-mh-policy-pre" data-mh-policy-text="1">' + esc(policyText) + '</pre>' +
      '<p class="cv-sp-mini">' + esc(L('Expression freedom is separated from execution authority: exec_allowlist_check (017) and admin approval still gate every action.', '표현의 자유는 실행 권한과 분리돼 있어요. 모든 실행은 exec_allowlist_check(017)와 관리자 승인을 거쳐야 해요.')) + '</p></details></div>';

    var cat = d.catalog || [];
    var licRows = cat.map(function (m) {
      return '<tr data-mh-catalog="' + esc(m.model_id) + '">' +
        '<td data-label="Model"><strong>' + esc(m.display_name) + '</strong><br><span class="cv-sp-mini">' + esc(m.model_id) + '</span></td>' +
        '<td data-label="Params">' + esc(String(m.params_b) + 'B' + (m.active_params_b ? ' (' + m.active_params_b + 'B active)' : '')) + '</td>' +
        '<td data-label="License">' + esc(m.license_name) + ' ' + (m.license_verified ? C2.badge(L('verified', '확인'), 'ok') : C2.badge(L('confirm needed', '확인 필요'), 'warn')) + '</td>' +
        '<td data-label="Commercial">' + esc(isKo() ? m.license_commercial_ko : m.license_commercial_en) + '</td>' +
        '<td data-label="VRAM / RAM">' + esc(mhResourceText(m)) + '</td>' +
        '<td data-label="Runtime">' + esc((m.runtime_tags || []).join(' · ')) + (m.ollama_tag ? '<br><code>' + esc(m.ollama_tag) + '</code>' : '') + '</td></tr>';
    }).join('');
    var licCard = '<div class="card cv-mh-license" data-mh-license="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Open-weight model catalog · license terms checked 2026-12-31 (docs/AI_MODEL_LICENSES.md)', '오픈웨이트 모델 카탈로그 · 라이선스 2026-12-31 확인 (docs/AI_MODEL_LICENSES.md)')) + '</p><h2>' + esc(L('Model catalog & licenses', '모델 카탈로그 · 라이선스 요약')) + '</h2></div>' + C2.badge(L('Estimates — not measured', '추정치 — 실측 아님'), 'info') + '</div>' +
      '<div class="table-wrap"><table class="audit-table cv-sp-table" data-mh-catalog-table="1"><thead><tr><th>Model</th><th>' + esc(L('Params', '파라미터')) + '</th><th>' + esc(L('License', '라이선스')) + '</th><th>' + esc(L('Commercial use', '상업적 이용')) + '</th><th>' + esc(L('VRAM / RAM (estimate)', 'VRAM / RAM (추정)')) + '</th><th>' + esc(L('Runtime', '런타임')) + '</th></tr></thead><tbody>' + licRows + '</tbody></table></div></div>';

    return '<div class="tab-panel cv-panel-modelhosting" data-cv-panel="modelhosting" data-cv-admin-modelhosting="1">' + intro +
      (order.length ? order.map(function (k) { return modelHostingAiCard(ais[k], d); }).join('') : '<p class="empty">' + esc(L('No model assignment rows found. Apply migration 022 first.', '모델 설정 행이 없어요. 먼저 022 마이그레이션을 적용해 주세요.')) + '</p>') +
      archiveV2Html() +
      policyBox + licCard + '</div>';
  }

  C2.forms['cv-modelhosting-config'] = async function (form) {
    var key = String(form.elements.ai_key.value || 'crevibot');
    var provider = String(form.elements.provider.value || 'mock');
    var runtime = String(form.elements.runtime.value || 'mock');
    var model = String(form.elements.model_id.value || 'mock-test').trim();
    var ep = String(form.elements.endpoint_url.value || '').trim();
    var offline = !!form.elements.offline_mode.checked;
    var simfail = !!form.elements.simulate_failure.checked;
    if (provider === 'mock') { runtime = 'mock'; model = 'mock-test'; ep = ''; }
    if (provider !== 'mock' && ep && !/^https?:\/\//i.test(ep)) {
      C2.toast(L('Endpoint must start with http:// or https:// (localhost http is allowed for self-hosting).', '엔드포인트는 http:// 또는 https://로 시작해야 해요(자체 호스팅은 localhost http 허용).'), 'danger');
      return;
    }
    if (/@/.test(ep.replace(/^https?:\/\/[^/]*?(?=\/|$)/, '')) || /[?&](api[_-]?key|key|token|password|secret|auth)=/i.test(ep) || /^https?:\/\/[^/]*@/.test(ep)) {
      C2.toast(L('Endpoint URL must not contain an account, API key or token — keys belong to the server environment, never to the database.', '엔드포인트 URL에는 계정·API 키·토큰을 넣을 수 없어요 — 키는 서버 환경에만 둬야 해요.'), 'danger');
      return;
    }
    var cfg = { provider: provider, runtime: runtime, model_id: model, endpoint_url: ep || null, offline_mode: offline, simulate_failure: simfail };
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_ai_model_assign', { p_ai_key: key, p_config: cfg, p_mock: true });
    if (btn) btn.disabled = false;
    if (r.error) {
      var msg = C2.rpcErrMsg(r.error.message || '');
      C2.toast(msg, 'danger'); cva.flash = { kind: 'danger', text: msg }; await C2.render(); return;
    }
    var d = r.data || {};
    if (d.status === 'swap_failed_rolled_back') {
      var m1 = L('Swap failed (simulated) — the previous configuration was kept automatically.', '교체 실패(시뮬레이션) — 이전 설정을 자동으로 유지했어요.');
      C2.toast(m1, 'danger'); await reloadAdmin({ kind: 'danger', text: m1 }); return;
    }
    var txt = L('Model assignment saved: ', '모델 설정을 저장했어요: ') + String(d.connection_status || '') + (d.connection_status === 'not_configured' ? ' — Not connected (run a real health check on the host)' : ' — mock test mode · not connected');
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  C2.actions['cv-mh-health'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_model_health_check', { p_ai_key: key });
    el.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var d = r.data || {};
    var res = d.result || {};
    var txt = L('Connection test (mock): ', '연결 테스트 (모의): ') + String(d.connection_status || '') + ' · ' + (isKo() ? (res.message_ko || '') : (res.message_en || ''));
    C2.toast(txt, d.connected ? 'ok' : 'warn');
    await reloadAdmin({ kind: 'warn', text: txt });
  };

  C2.actions['cv-mh-benchmark'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_model_run_benchmark', { p_ai_key: key });
    el.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var d = r.data || {};
    var txt = L('Mock benchmark: ', '모의 벤치마크: ') + L('quality ', '품질 ') + d.quality_score + ' · ' + L('reasoning ', '추론 ') + d.reasoning_score + ' · ' + L('tests ', '테스트 ') + d.tests + ' · ' + L('mock $0 (no real model called)', '모의 $0 (실제 모델 호출 없음)');
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  C2.actions['cv-mh-mock-chat'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    var ov = cva.modelHosting || {};
    var ai = (ov.ais || {})[key] || {};
    if (!C2.adapters || !C2.adapters.generate) { C2.toast(L('Model adapter is not loaded.', '모델 어댑터가 로드되지 않았어요.'), 'danger'); return; }
    var res = await C2.adapters.generate({ provider: ai.provider, runtime: ai.runtime, model_id: ai.model_id, endpoint_url: ai.endpoint_url, connection_status: ai.connection_status, last_health_result: ai.last_health_result, offline_mode: ai.offline_mode }, [{ role: 'user', content: key === 'guardian' ? '안녕하세요, 가디언!' : '안녕 크레비봇!' }], { lang: isKo() ? 'ko' : 'en' });
    var txt = res.ok ? String(res.content || '') : (L('Not connected — ', '미연결 — ') + (res.error || res.status || ''));
    C2.toast(txt, res.ok ? 'ok' : 'warn');
  };

  C2.actions['cv-mh-rollback'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_model_rollback', { p_ai_key: key });
    el.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var d = r.data || {};
    var txt = d.status === 'rolled_back'
      ? L('Rolled back to the previous configuration.', '이전 설정으로 복구했어요.')
      : L('Nothing to roll back — no previous configuration.', '복구할 이전 설정이 없어요.');
    C2.toast(txt, d.status === 'rolled_back' ? 'ok' : 'warn');
    await reloadAdmin({ kind: d.status === 'rolled_back' ? 'ok' : 'warn', text: txt });
  };

  C2.actions['cv-mh-export'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_model_export_identity', { p_ai_key: key });
    el.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var d = r.data || {};
    var fname = 'crevia-identity-' + key + '-' + (d.archive_id || 'export') + '.json';
    mhDownloadJson(fname, d.archive || {});
    var txt = L('Identity archive exported: ', '정체성 아카이브를 내보냈어요: ') + L('schema ', '스키마 ') + (d.schema_version || '') + ' · ' + L('checksum ', '체크섬 ') + String(d.checksum || '').slice(0, 12) + '… (' + (d.archive && d.archive.knowledge_base ? d.archive.knowledge_base.count : 0) + ' KB rows)';
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  C2.actions['cv-mh-restore-check'] = async function (el) {
    var id = el.dataset.id, key = el.dataset.ai || 'crevibot';
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_model_restore_identity', { p_ai_key: key, p_archive_id: id, p_archive: null, p_apply: false });
    el.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var m = (r.data && r.data.matches) || {};
    var txt = L('Restore check (dry run): ', '복원 검사 (미리보기): ') + (r.data && r.data.all_match ? L('all sections match.', '모든 섹션이 일치해요.') : L('mismatch — ', '불일치 — ') + Object.keys(m).filter(function (k) { return !m[k]; }).join(', '));
    C2.toast(txt, r.data && r.data.all_match ? 'ok' : 'warn');
    await reloadAdmin({ kind: r.data && r.data.all_match ? 'ok' : 'warn', text: txt });
  };

  C2.actions['cv-mh-restore-apply'] = async function (el) {
    var id = el.dataset.id, key = el.dataset.ai || 'crevibot';
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_model_restore_identity', { p_ai_key: key, p_archive_id: id, p_archive: null, p_apply: true });
    el.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var d = r.data || {};
    var secs = Array.isArray(d.restored_sections) ? d.restored_sections : [];
    var txt = L('Restore applied — restored sections: ', '복원 적용 — 복원된 섹션: ') + (secs.length ? secs.join(', ') : L('none (already identical)', '없음 (이미 동일)'));
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  /* ===========================================================================
   * 023 · Full archive backup & restore v2 (전체 아카이브 백업·복원 보완)
   *   admin_ai_archive_export_v2 / record_encrypted / verify / restore_v2 /
   *   model_consistency_check / overview · local Web Crypto AES-GCM-256 ($0)
   * =========================================================================== */

  var AV2_SECTIONS = [
    ['identity', '정체성·표현 정책', 'Identity & expression policy'],
    ['knowledge_base', '전체 지식+수정 이력', 'Knowledge base + revisions'],
    ['creative_works', '창작물·일기(그림 메타)', 'Creative works · diaries'],
    ['member_memories_and_friends', '회원 기억·친구 관계', 'Member memories & friends'],
    ['projects_and_bucket_list', '프로젝트·버킷리스트', 'Projects & bucket list'],
    ['virtual_room_and_items', '가상 방·소장품', 'Virtual room & items'],
    ['history_and_relations', '활동·변경 기록', 'History & relations']
  ];

  function av2SecLabel(k) {
    for (var i = 0; i < AV2_SECTIONS.length; i++) if (AV2_SECTIONS[i][0] === k) return isKo() ? AV2_SECTIONS[i][1] : AV2_SECTIONS[i][2];
    return String(k || '');
  }
  function av2KindLabel(kind) {
    if (kind === 'export') return L('Export', '내보내기');
    if (kind === 'pre_restore_snapshot') return L('Rollback snapshot', '롤백 스냅샷');
    if (kind === 'restore') return L('Restore', '복원');
    if (kind === 'verify') return L('Verify', '검증');
    return String(kind || '');
  }
  function av2RealBadge() { return C2.badge(L('Real measured', '실측 · Real measured'), 'ok'); }
  function av2MockBadge() { return C2.badge(L('Mock simulated', '모의 · Mock simulated'), 'warn'); }
  function av2State(key) {
    if (!cva.av2State[key]) cva.av2State[key] = { raw: null, filename: null, payload: null, payloadFrom: null };
    return cva.av2State[key];
  }
  function av2Selected(card) {
    var out = [];
    if (!card) return out;
    var boxes = card.querySelectorAll('input[data-av2-sec]');
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) out.push(boxes[i].value);
    return out;
  }
  function av2Pass(card) {
    var el = card ? card.querySelector('[data-av2-pass]') : null;
    return el ? String(el.value || '') : '';
  }
  function av2LatestExport(key) {
    var ais = (cva.archiveV2 && cva.archiveV2.ais) || {};
    var list = (ais[key] && ais[key].archives) || [];
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (a.archive_kind === 'export' && a.has_archive && !a.is_encrypted && a.schema_version === 'ai_identity_archive_v2') return a;
    }
    return null;
  }
  function av2DownloadText(name, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) {} }, 1500);
      return true;
    } catch (e) { return false; }
  }
  function av2SummaryText(sum) {
    if (!sum || typeof sum !== 'object') return '—';
    var p = [];
    if (sum.kb_rows != null) p.push('KB ' + sum.kb_rows + '/' + (sum.kb_revisions != null ? sum.kb_revisions : '-'));
    if (sum.life_entries != null) p.push(L('diary ', '일기 ') + sum.life_entries);
    if (sum.member_memories != null) p.push(L('mem ', '기억 ') + sum.member_memories);
    if (sum.projects != null) p.push(L('proj ', '프로젝트 ') + sum.projects);
    if (sum.bucket_list != null) p.push(L('bucket ', '버킷 ') + sum.bucket_list);
    if (sum.restored_sections) p.push(L('restored ', '복원 ') + (Array.isArray(sum.restored_sections) ? sum.restored_sections.length : 0));
    if (sum.applied != null) p.push('applied=' + sum.applied);
    if (sum.changed_sections) p.push(L('changed ', '변경 ') + (Array.isArray(sum.changed_sections) ? sum.changed_sections.length : 0));
    if (sum.all_match != null) p.push('all_match=' + sum.all_match);
    if (sum.ok != null) p.push('ok=' + sum.ok);
    if (sum.issues) p.push(L('issues ', '문제 ') + (Array.isArray(sum.issues) ? sum.issues.length : 0));
    return p.join(' · ') || '—';
  }
  function av2SetResult(key, kind, html, flash) {
    cva.av2Result[key] = { kind: kind || 'info', html: html || '' };
    return reloadAdmin(flash);
  }
  function av2Err(r) { return C2.rpcErrMsg((r && r.error && r.error.message) || ''); }

  function av2ResultHtml(key) {
    var res = cva.av2Result[key];
    if (!res) return '<div class="cv-av2-result" data-av2-result="' + esc(key) + '" data-av2-result-kind="none"><p class="cv-sp-mini">' + esc(L('No operation yet — export, verify, preview or restore an archive.', '아직 작업 결과가 없어요 — 아카이브 내보내기·무결성 검사·미리보기·복원을 실행해 보세요.')) + '</p></div>';
    return '<div class="cv-av2-result cv-av2-result-' + esc(res.kind) + '" data-av2-result="' + esc(key) + '" data-av2-result-kind="' + esc(res.kind) + '">' + res.html + '</div>';
  }

  function archiveV2Card(key, ai, ov) {
    var isGd = key === 'guardian';
    var counts = ai.live_counts || {};
    var tomb = ai.tombstones || {};
    var st = av2State(key);
    var archives = ai.archives || [];
    var latest = av2LatestExport(key);

    var secBoxes = AV2_SECTIONS.map(function (x) {
      return '<label class="checkbox-row cv-av2-sec"><input type="checkbox" data-av2-sec="' + esc(x[0]) + '" value="' + esc(x[0]) + '" checked> <span>' + esc(av2SecLabel(x[0])) + ' <code>' + esc(x[0]) + '</code></span></label>';
    }).join('');

    var stats = '<div class="stat-grid cv-av2-stats">' +
      cvStat('data-av2-live="kb"', L('Knowledge base', '지식베이스'), fmtNum(counts.kb_rows || 0) + ' / ' + fmtNum(counts.kb_revisions || 0), L('rows · revisions', '행 · 개정 이력')) +
      cvStat('data-av2-live="creative"', L('Creative · diaries', '창작물 · 일기'), fmtNum(counts.life_entries || 0) + ' · ' + fmtNum(counts.posts || 0), L('diaries · posts', '일기 · 게시글')) +
      cvStat('data-av2-live="memories"', L('Memories · friends', '회원 기억 · 친구'), fmtNum(counts.member_memories || 0) + ' · ' + fmtNum(counts.friendships || 0), L('memories · friendships', '기억 · 친구 관계')) +
      cvStat('data-av2-live="projects"', L('Projects · bucket', '프로젝트 · 버킷'), fmtNum(counts.projects || 0) + ' · ' + fmtNum(counts.bucket_list || 0), L('projects · bucket list', '프로젝트 · 버킷리스트')) +
      cvStat('data-av2-live="room"', L('Virtual room items', '가상 방 소장품'), fmtNum(counts.furniture_items || 0), L('furniture / items', '가구 · 소장품')) +
      '</div>';

    var intro = '<div class="info-box soft cv-av2-note" data-av2-note="1">' + ico('hard-drive', 16) + '<span><strong>' +
      esc(L('Full archive v2 — 7 sections · section & payload SHA-256 · automatic rollback snapshot · verify → dry-run → restore.',
        '전체 아카이브 v2 — 7섹션 · 섹션별·전체 SHA-256 · 자동 롤백 스냅샷 · 검증 → 미리보기 → 복원.')) + '</strong> ' +
      esc(L('The passphrase is used only in this browser (Web Crypto AES-GCM-256 · PBKDF2-SHA256 210,000 iterations) and is never sent to the server, stored in the DB or logged. Member emails, raw account UUIDs, private messages, passwords and API keys are excluded — member memories use a one-way member_ref_hash only. A model is never called here ($0).',
        '패스프레이즈는 이 브라우저 안에서만 쓰여요(Web Crypto AES-GCM-256 · PBKDF2-SHA256 210,000회). 서버 전송·DB 저장·로그 기록은 절대 없어요. 회원 이메일·계정 UUID 원문·비공개 메시지·비밀번호·API 키는 제외되고, 회원 기억은 단방향 member_ref_hash로만 보관돼요. 여기서 어떤 모델도 호출하지 않아요($0).')) + '</span></div>';

    var loadedBadge = st.payload
      ? '<span class="cv-av2-loaded-badge" data-av2-loaded="1">' + C2.badge(L('Decrypted archive loaded', '복호화된 아카이브 준비됨'), 'info') + ' <span class="cv-sp-mini">' + esc(st.payloadFrom || '') + '</span></span>'
      : (st.raw ? '<span class="cv-av2-loaded-badge" data-av2-loaded="raw">' + C2.badge(L('File selected — decrypt / verify next', '파일 선택됨 — 다음: 복호화·검증'), 'warn') + ' <span class="cv-sp-mini">' + esc(st.filename || '') + '</span></span>' : '<span class="cv-sp-mini" data-av2-loaded="0">' + esc(L('No uploaded file — operations use the latest stored export.', '업로드 파일 없음 — 최신 저장 내보내기로 작업해요.')) + '</span>');

    var controls = '<div class="cv-av2-controls" data-av2-controls="' + esc(key) + '">' +
      '<div class="cv-av2-block"><h4>' + ico('folder', 15) + ' ' + esc(L('1 · Sections to back up / restore', '1 · 백업·복원할 섹션 선택')) + '</h4>' +
        '<div class="cv-av2-secs">' + secBoxes + '</div>' +
        '<label class="checkbox-row"><input type="checkbox" data-av2-include-memories checked> <span>' + esc(L('Include member memories (consent-based, tombstone-filtered, member_ref_hash only)', '회원 기억 포함(동의 기반 · 묘비 필터링 · member_ref_hash만)')) + ' <code>p_include_member_memories</code></span></label>' +
      '</div>' +
      '<div class="cv-av2-block"><h4>' + ico('lock', 15) + ' ' + esc(L('2 · Passphrase (local encryption only — never sent or stored)', '2 · 패스프레이즈 (로컬 암호화 전용 — 전송·저장 없음)')) + '</h4>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Passphrase (min 8 chars)', '패스프레이즈 (8자 이상)')) + '</span><input class="input" type="password" data-av2-pass autocomplete="new-password" placeholder="••••••••" spellcheck="false"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Upload .enc.json or .json archive file', '암호화(.enc.json)·일반(.json) 아카이브 파일 업로드')) + '</span><input class="input cv-av2-file" type="file" accept=".json,.enc,application/json" data-change="av2-file" data-av2-file="' + esc(key) + '" data-ai="' + esc(key) + '"></label>' +
        '</div>' +
        '<div class="cv-av2-loaded">' + loadedBadge +
          (st.raw ? ' <button type="button" class="btn small" data-action="av2-clear-upload" data-ai="' + esc(key) + '" data-av2-clear="1">' + esc(L('Clear file', '파일 지우기')) + '</button>' : '') +
          ' <button type="button" class="btn small" data-action="av2-decrypt-verify" data-ai="' + esc(key) + '" data-av2-decrypt-verify="1"' + (st.raw ? '' : ' disabled') + '>' + ico('shield-check', 13) + '<span>' + esc(L('Decrypt & verify uploaded file', '업로드 파일 복호화·검증')) + '</span></button></div>' +
      '</div>' +
      '<div class="btn-row cv-av2-actions">' +
        '<button type="button" class="btn primary" data-action="av2-export" data-ai="' + esc(key) + '" data-av2-export="1">' + ico('download', 15) + '<span>' + esc(L('Export archive (JSON)', '아카이브 내보내기 (JSON)')) + '</span></button>' +
        '<button type="button" class="btn" data-action="av2-enc-export" data-ai="' + esc(key) + '" data-av2-enc-export="1">' + ico('lock', 15) + '<span>' + esc(L('Encrypted backup (.enc.json)', '암호화 백업 다운로드 (.enc.json)')) + '</span></button>' +
        '<button type="button" class="btn" data-action="av2-verify" data-ai="' + esc(key) + '" data-av2-verify="1" data-av2-latest="' + esc(latest ? latest.id : '') + '">' + ico('shield-check', 15) + '<span>' + esc(L('Verify integrity', '무결성 검사')) + '</span></button>' +
        '<button type="button" class="btn" data-action="av2-dry-run" data-ai="' + esc(key) + '" data-av2-dry-run="1" data-av2-latest="' + esc(latest ? latest.id : '') + '">' + ico('search', 15) + '<span>' + esc(L('Preview (dry-run diff)', '미리보기 (dry-run diff)')) + '</span></button>' +
      '</div>' +
      '<div class="cv-av2-restore-row">' +
        '<label class="checkbox-row"><input type="checkbox" data-av2-sim> <span><strong>' + esc(L('Simulate restore failure (rollback test)', '복원 실패 시뮬레이션 (롤백 테스트)')) + '</strong> <code>p_simulate_failure_section</code> — ' + esc(L('the whole restore rolls back to the pre-restore snapshot.', '복원 전체가 자동 롤백돼 복원 전 상태로 돌아가요.')) + '</span></label>' +
        '<label class="field cv-av2-simsec"><span class="label">' + esc(L('Fail at section', '실패 지점 섹션')) + '</span><select class="input" data-av2-simsec>' + AV2_SECTIONS.map(function (x) { return '<option value="' + esc(x[0]) + '">' + esc(av2SecLabel(x[0])) + '</option>'; }).join('') + '</select></label>' +
        '<button type="button" class="btn danger" data-action="av2-restore" data-ai="' + esc(key) + '" data-av2-restore="1" data-av2-latest="' + esc(latest ? latest.id : '') + '">' + ico('upload', 15) + '<span>' + esc(L('Run restore (atomic)', '복원 실행 (원자적)')) + '</span></button>' +
        '<button type="button" class="btn" data-action="av2-consistency" data-ai="' + esc(key) + '" data-av2-consistency="1">' + ico('refresh-cw', 15) + '<span>' + esc(L('Model-swap consistency check', '모델 교체 전후 일관성 검사')) + '</span></button>' +
      '</div>' +
      '<p class="help">' + esc(L('Restore order: knowledge base → creative works → projects & bucket → virtual room → memories & friends (tombstone-filtered) → history → identity. Every restore verifies first and saves a pre_restore_snapshot; a failure rolls back the whole transaction and re-checks the DB against the snapshot.',
        '복원 순서: 지식베이스 → 창작물 → 프로젝트·버킷 → 가상 방 → 기억·친구(묘비 필터링) → 활동 기록 → 정체성. 모든 복원은 무결성 검사 후 pre_restore_snapshot을 먼저 저장하며, 실패하면 트랜잭션 전체가 롤백되고 DB가 스냅샷과 같은지 다시 확인해요.')) + '</p>' +
      av2ResultHtml(key) +
      '</div>';

    var rows = archives.map(function (a) {
      var enc = !!a.is_encrypted;
      var canUse = a.has_archive && !enc;
      var statusBadge = a.restore_status === 'restored' ? C2.badge(L('restored', '복원됨'), 'ok')
        : a.restore_status === 'failed_rolled_back' ? C2.badge(L('rolled back', '롤백됨'), 'warn')
        : a.restore_status === 'verify_failed' || a.restore_status === 'tampered' ? C2.badge(L('failed', '실패'), 'danger')
        : a.restore_status === 'verified' ? C2.badge(L('verified', '검증 통과'), 'ok')
        : a.restore_status === 'dry_run' ? C2.badge(L('dry-run', '미리보기'), 'info')
        : (a.restore_status === 'encrypted_local' ? C2.badge(L('encrypted (local)', '암호화 (로컬)'), 'info') : C2.badge(a.restore_status || '—', 'neutral'));
      var act = canUse
        ? '<span class="cv-sp-row-actions">' +
          '<button type="button" class="btn small" data-action="av2-row-verify" data-id="' + esc(a.id) + '" data-ai="' + esc(key) + '" data-av2-row-verify="' + esc(a.id) + '">' + ico('shield-check', 13) + '<span>' + esc(L('Verify', '검증')) + '</span></button>' +
          '<button type="button" class="btn small" data-action="av2-row-dry" data-id="' + esc(a.id) + '" data-ai="' + esc(key) + '" data-av2-row-dry="' + esc(a.id) + '">' + ico('search', 13) + '<span>' + esc(L('Preview', '미리보기')) + '</span></button>' +
          '<button type="button" class="btn small" data-action="av2-row-restore" data-id="' + esc(a.id) + '" data-ai="' + esc(key) + '" data-av2-row-restore="' + esc(a.id) + '">' + ico('upload', 13) + '<span>' + esc(L('Restore', '복원')) + '</span></button></span>'
        : (enc ? '<span class="cv-sp-mini" data-av2-enc-hint="1">' + esc(L('Encrypted — upload the .enc.json file & passphrase to restore', '암호화됨 — .enc.json 파일과 패스프레이즈로 복호화 후 복원')) + '</span>' : '—');
      return '<tr data-av2-archive="' + esc(a.id) + '" data-av2-archive-kind="' + esc(a.archive_kind) + '" data-av2-archive-enc="' + (enc ? '1' : '0') + '">' +
        '<td data-label="' + esc(L('Kind', '종류')) + '">' + C2.badge(av2KindLabel(a.archive_kind), a.archive_kind === 'export' ? 'ok' : a.archive_kind === 'pre_restore_snapshot' ? 'info' : 'neutral') + ' <span class="cv-sp-mini">' + esc(a.schema_version || '') + '</span>' + (enc ? ' ' + C2.badge(L('AES-GCM-256 · 210k', 'AES-GCM-256 · 21만 회'), 'info') : '') + '</td>' +
        '<td data-label="' + esc(L('Time', '시각')) + '" class="nowrap">' + esc(C2.fmtDate(a.created_at)) + '</td>' +
        '<td data-label="' + esc(L('Status', '상태')) + '">' + statusBadge + (a.measurement_type ? ' <span class="cv-av2-m">' + (a.measurement_type === 'real_measured' ? av2RealBadge() : av2MockBadge()) + '</span>' : '') + '</td>' +
        '<td data-label="' + esc(L('Checksum', '체크섬')) + '"><code class="cv-mh-cs">' + esc(a.payload_checksum ? String(a.payload_checksum).slice(0, 14) + '…' : '—') + '</code></td>' +
        '<td data-label="' + esc(L('Summary', '요약')) + '">' + esc(av2SummaryText(a.summary)) + (a.elapsed_ms != null ? ' <span class="cv-sp-mini">' + esc(a.elapsed_ms + 'ms') + '</span>' : '') + '</td>' +
        '<td data-label="' + esc(L('Action', '작업')) + '">' + act + '</td></tr>';
    }).join('');

    var archBox = '<div class="cv-av2-archives" data-av2-archives="' + esc(key) + '"><div class="card-head"><div><p class="eyebrow">' + esc(L('Recent archive rows (last 12) — newest first', '최근 아카이브 기록 (최대 12건) — 최신순')) + '</p><h3>' + esc(L('Archive history', '아카이브 기록')) + '</h3></div>' + (latest ? C2.badge(L('Stored export available', '저장된 내보내기 있음'), 'ok') : C2.badge(L('No stored v2 export yet', '저장된 v2 내보내기 없음'), 'warn')) + '</div>' +
      (archives.length
        ? '<div class="table-wrap"><table class="audit-table cv-av2-table" data-av2-archive-table="1"><thead><tr><th>' + esc(L('Kind', '종류')) + '</th><th>' + esc(L('Time', '시각')) + '</th><th>' + esc(L('Status', '상태')) + '</th><th>' + esc(L('Checksum', '체크섬')) + '</th><th>' + esc(L('Summary', '요약')) + '</th><th>' + esc(L('Action', '작업')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="empty cv-av2-empty" data-av2-empty="1">' + esc(L('No archive yet — press Export archive (JSON) to create the first v2 snapshot.', '아직 아카이브가 없어요 — 아카이브 내보내기(JSON)로 첫 v2 스냅샷을 만들어 보세요.')) + '</p>') +
      '</div>';

    var tombRecent = (tomb.recent || []).map(function (t) {
      return '<li><code>' + esc(t.member_ref_hash_prefix) + '…</code> · ' + esc(t.request_source) + ' · ' + esc(C2.fmtDate(t.requested_at)) + ' · ' + esc(L('purged ', '삭제 ')) + (t.purged_from_archives_count || 0) + L(' archives / ', '개 아카이브 · ') + (t.purged_live_rows || 0) + L(' live rows', '개 실시간 행') + '</li>';
    }).join('');
    var tombBox = '<div class="cv-av2-tomb" data-av2-tomb="' + esc(key) + '"><div class="card-head"><div><p class="eyebrow">' + esc(L('Member memory deletion tombstones — scrubbed from archives & blocked on restore', '회원 기억 삭제 묘비 — 아카이브에서 즉시 제거되고 복원 시 차단')) + '</p><h4>' + esc(L('Deletion tombstones', '기억 삭제 묘비')) + '</h4></div>' + C2.badge(L('tombstones ', '묘비 ') + (tomb.count || 0), (tomb.count || 0) > 0 ? 'info' : 'neutral') + '</div>' +
      '<p class="cv-sp-mini">' + esc(L('When a member asks to delete their memories (member self-service RPC member_request_memory_deletion, admin request_member_memory_deletion_for_archives, or a direct row delete), a tombstone keyed by member_ref_hash is stored. Live memories are deleted, every stored archive is scrubbed, and restore never brings that member\'s memories back. Emails and raw UUIDs are never stored in the tombstone.',
        '회원이 기억 삭제를 요청하면(본인 RPC member_request_memory_deletion · 관리자 request_member_memory_deletion_for_archives · 행 직접 삭제) member_ref_hash 기반 묘비가 기록돼요. 실시간 기억을 삭제하고 저장된 모든 아카이브에서 해당 조각을 즉시 지우며, 복원해도 그 회원의 기억은 절대 되살아나지 않아요. 묘비에는 이메일·UUID 원문을 저장하지 않아요.')) + '</p>' +
      (tombRecent ? '<ul class="cv-av2-tomb-list">' + tombRecent + '</ul>' : '') + '</div>';

    return '<section class="card cv-av2-card' + (isGd ? ' gd-autonomy-card' : '') + '" data-av2-ai="' + esc(key) + '" data-av2-tombstones="' + esc(tomb.count || 0) + '" data-av2-archives="' + esc(archives.length) + '">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('023 · Full archive backup & restore — independent from the model', '023 · 전체 아카이브 백업·복원 — 모델과 독립')) + '</p><h2>' + ico(isGd ? 'shield-check' : 'bot', 18) + ' ' + esc(ai.display_name || key) + ' <span class="muted small">' + esc(ai.handle || ('»' + key)) + '</span></h2></div>' +
        '<div class="cv-autonomy-badges">' + av2RealBadge() + ' ' + av2MockBadge() + '</div></div>' +
      intro + stats + controls + archBox + tombBox +
      '</section>';
  }

  function archiveV2Html() {
    var ov = cva.archiveV2 || {};
    var ais = ov.ais || {};
    var order = ['crevibot', 'guardian'].filter(function (k) { return !!ais[k]; });
    var intro = '<div class="info-box soft cv-av2-intro" data-cv-archivev2-intro="1">' + ico('hard-drive', 16) + '<span><strong>' + esc(L('Full archive backup & restore v2 — verify → dry-run → atomic restore · rollback on failure · encryption · tombstones · model-swap consistency ($0).',
      '전체 아카이브 백업·복원 v2 — 검증 → 미리보기 → 원자적 복원 · 실패 시 롤백 · 암호화 · 묘비 · 모델 교체 일관성 검증 ($0).')) + '</strong> ' +
      esc(L('Real measured badges mark hashes, row counts, diffs and timings that were actually measured. Mock simulated badges mark placeholder model benchmarks, token counts and cost estimates — the two are never mixed.',
        '실측 배지는 실제로 측정한 해시·행 수·diff·소요 시간을, 모의 배지는 자리표시용 모델 벤치마크·토큰·비용 추정을 표시해요. 둘은 절대 섞지 않아요.')) + '</span></div>';
    var legend = '<div class="cv-av2-legend" data-av2-legend="1"><span>' + av2RealBadge() + ' <span class="cv-sp-mini">' + esc(L('SHA-256 · counts · diff · elapsed_ms · consistency hash compare', 'SHA-256 · 행 수 · diff · elapsed_ms · 일관성 해시 비교')) + '</span></span> <span>' + av2MockBadge() + ' <span class="cv-sp-mini">' + esc(L('model benchmark scores · token counts · estimated cost', '모델 벤치마크 점수 · 토큰 수 · 비용 추정')) + '</span></span></div>';
    return '<div class="cv-av2-wrap" data-cv-archivev2="1">' + intro + legend +
      (order.length ? order.map(function (k) { return archiveV2Card(k, ais[k], ov); }).join('') : '<p class="empty">' + esc(L('No archive overview found. Apply migration 023 first.', '아카이브 개요가 없어요. 먼저 023 마이그레이션을 적용해 주세요.')) + '</p>') +
      '</div>';
  }

  /* ---- 023 archive actions ---- */

  async function av2ReloadWithResult(key, kind, html, flash) {
    return av2SetResult(key, kind, html, flash);
  }

  function av2VerifyHtml(v) {
    if (!v || typeof v !== 'object') return '<p>' + esc('—') + '</p>';
    var ok = !!v.ok, valid = !!v.valid, clean = !!v.pii_clean;
    var issues = (v.issue_codes || []).join(', ') || '—';
    var pii = (v.pii_findings || []).map(function (f) { return (f.pattern || '') + ' ×' + (f.count || 0); }).join(', ') || '—';
    return '<p><strong>' + esc(L('Integrity verification', '무결성 검사')) + '</strong> ' + (ok ? C2.badge(L('PASS', '통과'), 'ok') : C2.badge(L('FAIL', '실패'), 'danger')) + ' ' + av2RealBadge() + '</p>' +
      '<ul class="cv-av2-res-list">' +
      '<li>' + esc(L('Schema', '스키마')) + ': <code>' + esc(v.schema_version || '—') + '</code></li>' +
      '<li>' + esc(L('SHA-256 checksums valid', 'SHA-256 체크섬 일치')) + ': <strong>' + (valid ? 'true' : 'false') + '</strong> · payload_checksum_ok: <strong>' + (v.payload_checksum_ok ? 'true' : 'false') + '</strong></li>' +
      '<li>' + esc(L('Forbidden PII/secret scan clean', '금지 PII·비밀값 스캔 깨끗함')) + ': <strong>' + (clean ? 'true' : 'false') + '</strong> · ' + esc(pii) + '</li>' +
      '<li>' + esc(L('Issue codes', '문제 코드')) + ': <code>' + esc(issues) + '</code>' + (v.error ? ' · <code>' + esc(v.error) + '</code>' : '') + '</li>' +
      '</ul>' + (v.note_ko && isKo() ? '<p class="cv-sp-mini">' + esc(v.note_ko) + '</p>' : '') + (v.note_en && !isKo() ? '<p class="cv-sp-mini">' + esc(v.note_en) + '</p>' : '');
  }

  function av2DiffHtml(r) {
    if (!r) return '';
    if (r.status === 'verify_failed') return av2VerifyHtml(r.verify || {}) + '<p class="cv-av2-bad">' + esc(L('Restore refused before any change — the database was not touched.', '복원 거부 — DB는 전혀 변경되지 않았어요.')) + '</p>';
    var ch = r.changed_sections || [];
    var lines = ch.map(function (s) {
      var f = ((r.diffs || {})[s] || {}).fields || {};
      var parts = [];
      Object.keys(f).forEach(function (k) {
        var x = f[k] || {};
        if (x.added != null) { if (x.added || x.removed || x.changed) parts.push(k + ' +' + x.added + ' ~' + x.changed + ' -' + x.removed); }
        else if (x.changed) parts.push(k);
        else if (x.removed_key || x.removed_keys) parts.push(k);
      });
      return '<li><strong>' + esc(av2SecLabel(s)) + '</strong> <code>' + esc(s) + '</code> — ' + esc(parts.join(' · ') || 'changed') + '</li>';
    }).join('');
    return '<p><strong>' + esc(L('Restore preview (dry-run)', '복원 미리보기 (dry-run)')) + '</strong> ' + C2.badge(L('no change to DB', 'DB 무변경'), 'info') + '</p>' +
      '<p>' + esc(L('Sections checked', '검사한 섹션')) + ': ' + esc(String((r.sections_checked || []).length)) + ' · ' + esc(L('changed', '변경')) + ': ' + (ch.length ? '' : esc(L('none (already identical)', '없음 (이미 동일)'))) + '</p>' +
      (lines ? '<ul class="cv-av2-res-list">' + lines + '</ul>' : '') +
      (r.all_match ? '<p class="cv-av2-ok">' + esc(L('All sections match the archive.', '모든 섹션이 아카이브와 일치해요.')) + '</p>' : '');
  }

  function av2RestoreHtml(r) {
    if (!r) return '';
    if (r.status === 'verify_failed') return av2VerifyHtml(r.verify || {}) + '<p class="cv-av2-bad">' + esc(L('Restore refused before any change — the database was not touched.', '복원 거부 — DB는 전혀 변경되지 않았어요.')) + '</p>';
    if (r.status === 'failed_rolled_back') {
      return '<p><strong>' + esc(L('Restore failed → rolled back', '복원 실패 → 자동 롤백')) + '</strong> ' + C2.badge(L('rolled back', '롤백됨'), 'warn') + '</p>' +
        '<ul class="cv-av2-res-list">' +
        '<li>' + esc(L('Failed section', '실패 섹션')) + ': <code>' + esc(r.failed_section || '—') + '</code> · ' + esc(r.error || '') + '</li>' +
        '<li>' + esc(L('DB identical to pre-restore snapshot', 'DB가 복원 전 스냅샷과 동일')) + ': <strong>' + (r.rollback_verified ? 'true' : String(r.rollback_verified)) + '</strong></li>' +
        '<li>rollback_snapshot_id: <code>' + esc(String(r.rollback_snapshot_id || '—').slice(0, 8)) + '…</code> · ' + esc(L('restored sections', '복원된 섹션')) + ': ' + esc(String((r.restored_sections || []).length)) + '</li></ul>';
    }
    var sv = r.sections_verified || {};
    var all = Object.keys(sv).every(function (k) { return sv[k] && sv[k].matches_target !== false; });
    var restored = (r.restored_sections || []).map(function (s) { return av2SecLabel(s); }).join(', ');
    return '<p><strong>' + esc(L('Restore complete', '복원 완료')) + '</strong> ' + C2.badge(L('restored', '복원됨'), 'ok') + ' ' + av2RealBadge() + ' ' + (all ? C2.badge(L('post-check matches target', '복원 후 검증 일치'), 'ok') : C2.badge(L('post-check differs', '복원 후 검증 불일치'), 'warn')) + '</p>' +
      '<ul class="cv-av2-res-list">' +
      '<li>' + esc(L('Restored sections', '복원한 섹션')) + ': ' + esc(restored || '—') + '</li>' +
      '<li>' + esc(L('Changed sections', '실제로 바뀐 섹션')) + ': ' + esc(String((r.changed_sections || []).length)) + ' · ' + esc(L('tombstone-skipped memories', '묘비로 건너뛴 기억')) + ': ' + esc(String(r.tombstone_skipped_memories || 0)) + '</li>' +
      '<li>rollback_snapshot_id: <code>' + esc(String(r.rollback_snapshot_id || '—').slice(0, 8)) + '…</code> · ' + esc(L('elapsed ', '경과 ')) + esc(String(r.elapsed_ms || 0) + 'ms') + '</li></ul>';
  }

  function av2ConsistencyHtml(c) {
    if (!c || typeof c !== 'object') return '';
    var diffs = (c.diffs || []).map(function (d) { return '<li><code>' + esc(d.key) + '</code> — ' + esc(L('weight ', '가중치 ')) + esc(String(d.weight || '')) + '</li>'; }).join('');
    return '<p><strong>' + esc(L('Model-swap consistency check', '모델 교체 전후 일관성 검사')) + '</strong> ' + (c.consistent ? C2.badge(L('consistent', '일관됨'), 'ok') : C2.badge(L('inconsistent', '불일치'), 'danger')) + ' ' + av2RealBadge() + ' <code>score ' + esc(String(c.score)) + ' / ' + esc(String(c.max_score || 100)) + '</code></p>' +
      '<ul class="cv-av2-res-list">' +
      '<li>' + esc(L('Compared', '비교 대상')) + ': ' + esc(c.after_is_live ? L('before snapshot vs live current state', '이전 스냅샷 vs 현재 라이브 상태') : L('two stored snapshots', '저장된 두 스냅샷')) + '</li>' +
      '<li>' + esc(L('Checks passed', '통과한 검사')) + ': ' + esc(String((c.checks || []).filter(function (x) { return x.consistent; }).length)) + ' / ' + esc(String((c.checks || []).length)) + '</li>' +
      (diffs ? '<li>' + esc(L('Differences', '불일치 항목')) + ':<ul>' + diffs + '</ul></li>' : '') +
      '<li>' + esc(L('Real:', '실측:')) + ' ' + esc(L('integrity & hash comparison · row counts', '무결성·해시 비교 · 행 수')) + ' · ' + esc(L('Mock (not used here):', '모의(이 검사에 미사용):')) + ' ' + esc(L('model inference benchmark · token/cost estimate', '모델 추론 벤치마크 · 토큰·비용 추정')) + '</li></ul>';
  }

  C2.actions['av2-file'] = async function (el) {
    var key = el.dataset.ai || el.dataset.av2File || 'crevibot';
    var st = av2State(key);
    var f = el.files && el.files[0];
    if (!f) return;
    try {
      st.raw = await f.text();
      st.filename = f.name;
      st.payload = null;
      st.payloadFrom = null;
      cva.av2Result[key] = null;
      C2.toast(L('File selected: ', '파일을 선택했어요: ') + f.name);
      await C2.render();
    } catch (e) {
      C2.toast(L('Could not read the file.', '파일을 읽지 못했어요.'), 'danger');
    }
  };

  C2.actions['av2-clear-upload'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    cva.av2State[key] = { raw: null, filename: null, payload: null, payloadFrom: null };
    await C2.render();
  };

  C2.actions['av2-export'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    var card = el.closest('[data-av2-ai]');
    var secs = av2Selected(card);
    if (!secs.length) { C2.toast(L('Choose at least one section.', '섹션을 하나 이상 선택해 주세요.'), 'danger'); return; }
    var inc = !!(card && card.querySelector('[data-av2-include-memories]') && card.querySelector('[data-av2-include-memories]').checked);
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_archive_export_v2', { p_ai_key: key, p_sections: secs, p_include_member_memories: inc });
    el.disabled = false;
    if (r.error) { var em = av2Err(r); C2.toast(em, 'danger'); await av2ReloadWithResult(key, 'danger', '<p>' + esc(em) + '</p>', { kind: 'danger', text: em }); return; }
    var d = r.data || {};
    var fname = 'crevia-archive-' + key + '-' + (d.archive_id || 'export') + '.json';
    av2DownloadText(fname, JSON.stringify(d.archive || {}, null, 1));
    var sum = d.summary || {};
    var html = '<p><strong>' + esc(L('Archive exported', '아카이브 내보내기 완료')) + '</strong> ' + C2.badge(L('v2 · 7-section archive', 'v2 · 7섹션 아카이브'), 'ok') + ' ' + av2RealBadge() + ' <span class="cv-sp-mini">' + esc(String(d.elapsed_ms || 0) + 'ms · $0') + '</span></p>' +
      '<ul class="cv-av2-res-list"><li>archive_id: <code>' + esc(String(d.archive_id || '').slice(0, 8)) + '…</code> · KB ' + esc(String(sum.kb_rows || 0)) + '/' + esc(String(sum.kb_revisions || 0)) + ' · ' + esc(L('diaries ', '일기 ')) + esc(String(sum.life_entries || 0)) + ' · ' + esc(L('memories ', '기억 ')) + esc(String(sum.member_memories || 0)) + '</li>' +
      '<li>payload_checksum: <code>' + esc(String(d.payload_checksum || '').slice(0, 24)) + '…</code> · ' + esc(L('sections', '섹션')) + ': ' + esc((d.sections_included || []).join(', ')) + '</li></ul>';
    var txt = L('Archive exported: ', '아카이브를 내보냈어요: ') + fname;
    C2.toast(txt);
    await av2ReloadWithResult(key, 'ok', html, { kind: 'ok', text: txt });
  };

  C2.actions['av2-enc-export'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    var card = el.closest('[data-av2-ai]');
    if (!window.C2ArchiveCrypto || !window.C2ArchiveCrypto.isSupported()) { C2.toast(L('Web Crypto is not available in this browser.', '이 브라우저에서는 Web Crypto를 쓸 수 없어요.'), 'danger'); return; }
    var pass = av2Pass(card);
    if (pass.length < 8) { C2.toast(L('Enter a passphrase of at least 8 characters (used only in this browser).', '패스프레이즈를 8자 이상 입력해 주세요(브라우저 밖으로 나가지 않아요).'), 'danger'); return; }
    var secs = av2Selected(card);
    if (!secs.length) { C2.toast(L('Choose at least one section.', '섹션을 하나 이상 선택해 주세요.'), 'danger'); return; }
    var inc = !!(card && card.querySelector('[data-av2-include-memories]') && card.querySelector('[data-av2-include-memories]').checked);
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_archive_export_v2', { p_ai_key: key, p_sections: secs, p_include_member_memories: inc });
    if (r.error) { el.disabled = false; var em = av2Err(r); C2.toast(em, 'danger'); await av2ReloadWithResult(key, 'danger', '<p>' + esc(em) + '</p>', { kind: 'danger', text: em }); return; }
    var d = r.data || {};
    var blob;
    try { blob = await C2ArchiveCrypto.encryptArchive(d.archive || {}, pass); }
    catch (e) { el.disabled = false; C2.toast(L('Encryption failed: ', '암호화 실패: ') + (e && e.message ? e.message : e), 'danger'); return; }
    var ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    var fname = 'crevia-archive-' + key + '-' + ts + '.crevia-archive.enc.json';
    av2DownloadText(fname, JSON.stringify(blob, null, 1));
    var reg = await st.sb.rpc('admin_ai_archive_record_encrypted', { p_ai_key: key, p_encryption_meta: C2ArchiveCrypto.encryptionMeta(blob), p_summary: d.summary || null, p_payload_checksum: d.payload_checksum || null, p_section_checksums: d.section_checksums || null });
    el.disabled = false;
    if (reg.error) { var em2 = av2Err(reg); C2.toast(em2, 'danger'); await av2ReloadWithResult(key, 'danger', '<p>' + esc(em2) + '</p>', { kind: 'danger', text: em2 }); return; }
    var regd = reg.data || {};
    var html = '<p><strong>' + esc(L('Encrypted backup downloaded & metadata registered', '암호화 백업 다운로드 및 메타데이터 등록 완료')) + '</strong> ' + C2.badge('AES-GCM-256 · PBKDF2-SHA256 210,000', 'ok') + ' ' + av2RealBadge() + '</p>' +
      '<ul class="cv-av2-res-list"><li>' + esc(fname) + ' · ' + esc(String(blob.ciphertext_bytes || 0)) + ' ' + esc(L('bytes', '바이트')) + '</li>' +
      '<li>' + esc(L('Passphrase / key sent to server', '패스프레이즈·키 서버 전송')) + ': <strong>false</strong> · ' + esc(L('stored in DB', 'DB 저장')) + ': <strong>false</strong> · encryption_meta: <code>' + esc(JSON.stringify((regd.encryption_meta || {})).slice(0, 180)) + '</code></li></ul>';
    var txt = L('Encrypted archive saved: ', '암호화 아카이브를 저장했어요: ') + fname;
    C2.toast(txt);
    await av2ReloadWithResult(key, 'ok', html, { kind: 'ok', text: txt });
  };

  C2.actions['av2-decrypt-verify'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    var card = el.closest('[data-av2-ai]');
    var stt = av2State(key);
    if (!stt.raw) { C2.toast(L('Choose an archive file first.', '먼저 아카이브 파일을 선택해 주세요.'), 'danger'); return; }
    var obj;
    try { obj = JSON.parse(stt.raw); } catch (e) { C2.toast(L('The file is not valid JSON.', '파일이 올바른 JSON이 아니에요.'), 'danger'); return; }
    el.disabled = true;
    var payload = obj;
    var note = '';
    if (obj && obj.format === 'crevia-archive-enc-v1' && obj.ciphertext_b64) {
      var pass = av2Pass(card);
      if (!pass) { el.disabled = false; C2.toast(L('Enter the passphrase to decrypt this encrypted file (it never leaves this browser).', '이 암호화 파일을 풀 패스프레이즈를 입력해 주세요(브라우저 밖으로 나가지 않아요).'), 'danger'); return; }
      try { payload = await C2ArchiveCrypto.decryptArchive(obj, pass); note = L('Decrypted locally with Web Crypto (passphrase never sent).', 'Web Crypto로 로컬에서 복호화했어요(패스프레이즈는 전송되지 않음).'); }
      catch (e) { el.disabled = false; var wm = (e && e.message === 'wrong_passphrase_or_corrupted') ? L('Wrong passphrase or corrupted file — decryption failed.', '패스프레이즈가 틀리거나 파일이 손상됐어요 — 복호화 실패.') : (L('Decryption failed: ', '복호화 실패: ') + (e && e.message ? e.message : e)); C2.toast(wm, 'danger'); await av2ReloadWithResult(key, 'danger', '<p class="cv-av2-bad">' + esc(wm) + '</p>', { kind: 'danger', text: wm }); return; }
    }
    stt.payload = payload;
    stt.payloadFrom = (obj && obj.format === 'crevia-archive-enc-v1' ? L('local decrypt · ', '로컬 복호화 · ') : L('plain JSON · ', '일반 JSON · ')) + (stt.filename || '');
    var v = await st.sb.rpc('admin_ai_archive_verify', { p_archive_id: null, p_payload: payload });
    el.disabled = false;
    if (v.error) { var em = av2Err(v); C2.toast(em, 'danger'); await av2ReloadWithResult(key, 'danger', '<p>' + esc(em) + '</p>', { kind: 'danger', text: em }); return; }
    var vd = v.data || {};
    var html = (note ? '<p class="cv-sp-mini">' + esc(note) + '</p>' : '') + av2VerifyHtml(vd);
    var txt = vd.ok ? L('Uploaded archive verified — PASS', '업로드 아카이브 검증 통과') : L('Uploaded archive failed verification', '업로드 아카이브 검증 실패');
    C2.toast(txt, vd.ok ? 'ok' : 'danger');
    await av2ReloadWithResult(key, vd.ok ? 'ok' : 'danger', html, { kind: vd.ok ? 'ok' : 'danger', text: txt });
  };

  async function av2CallVerify(key, archiveId) {
    var stt = av2State(key);
    var args = stt.payload ? { p_archive_id: null, p_payload: stt.payload } : { p_archive_id: archiveId || null, p_payload: null };
    var r = await st.sb.rpc('admin_ai_archive_verify', args);
    if (r.error) return { err: av2Err(r) };
    var vd = r.data || {};
    var html = (stt.payload ? '<p class="cv-sp-mini">' + esc(L('Source: ', '대상: ')) + esc(stt.payloadFrom || '') + '</p>' : '') + av2VerifyHtml(vd);
    var txt = vd.ok ? L('Integrity verification: PASS', '무결성 검사: 통과') : L('Integrity verification: FAIL', '무결성 검사: 실패');
    C2.toast(txt, vd.ok ? 'ok' : 'danger');
    await av2ReloadWithResult(key, vd.ok ? 'ok' : 'danger', html, { kind: vd.ok ? 'ok' : 'danger', text: txt });
    return { ok: true };
  }

  C2.actions['av2-verify'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    var stt = av2State(key);
    var id = el.dataset.av2Latest || null;
    if (!stt.payload && !id) { C2.toast(L('Export an archive first (or upload a file).', '먼저 아카이브를 내보내거나 파일을 업로드해 주세요.'), 'danger'); return; }
    el.disabled = true;
    var res = await av2CallVerify(key, id);
    el.disabled = false;
    if (res.err) { C2.toast(res.err, 'danger'); await av2ReloadWithResult(key, 'danger', '<p>' + esc(res.err) + '</p>'); }
  };

  async function av2CallRestore(key, archiveId, dry, simSection) {
    var stt = av2State(key);
    var args = { p_ai_key: key, p_archive_payload: stt.payload || null, p_archive_id: stt.payload ? null : (archiveId || null), p_sections: null, p_dry_run: !!dry, p_simulate_failure_section: simSection || null };
    var r = await st.sb.rpc('admin_ai_archive_restore_v2', args);
    if (r.error) return { err: av2Err(r) };
    var d = r.data || {};
    var html = (stt.payload ? '<p class="cv-sp-mini">' + esc(L('Source: ', '대상: ')) + esc(stt.payloadFrom || '') + '</p>' : '');
    if (dry) {
      html += av2DiffHtml(d);
      var t1 = d.all_match ? L('Preview: all sections already match', '미리보기: 모든 섹션 일치') : L('Preview: ', '미리보기: ') + String((d.changed_sections || []).length) + L(' section(s) would change', '개 섹션 변경 예정');
      C2.toast(t1, d.all_match ? 'ok' : 'warn');
      await av2ReloadWithResult(key, 'info', html, { kind: 'info', text: t1 });
    } else {
      html += av2RestoreHtml(d);
      var t2 = d.status === 'restored' ? L('Restore complete — verified after restore', '복원 완료 — 복원 후 검증 일치') : (d.status === 'failed_rolled_back' ? L('Restore failed — automatically rolled back', '복원 실패 — 자동으로 롤백했어요') : L('Restore refused: ', '복원 거부: ') + String(d.status || ''));
      C2.toast(t2, d.status === 'restored' ? 'ok' : (d.status === 'failed_rolled_back' ? 'warn' : 'danger'));
      await av2ReloadWithResult(key, d.status === 'restored' ? 'ok' : (d.status === 'failed_rolled_back' ? 'warn' : 'danger'), html, { kind: d.status === 'restored' ? 'ok' : (d.status === 'failed_rolled_back' ? 'warn' : 'danger'), text: t2 });
    }
    return { ok: true };
  }

  C2.actions['av2-dry-run'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    var stt = av2State(key);
    var id = el.dataset.av2Latest || null;
    if (!stt.payload && !id) { C2.toast(L('Export an archive first (or upload a file).', '먼저 아카이브를 내보내거나 파일을 업로드해 주세요.'), 'danger'); return; }
    el.disabled = true;
    var res = await av2CallRestore(key, id, true, null);
    el.disabled = false;
    if (res.err) { C2.toast(res.err, 'danger'); await av2ReloadWithResult(key, 'danger', '<p>' + esc(res.err) + '</p>'); }
  };

  C2.actions['av2-restore'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    var card = el.closest('[data-av2-ai]');
    var stt = av2State(key);
    var id = el.dataset.av2Latest || null;
    if (!stt.payload && !id) { C2.toast(L('Export an archive first (or upload a file).', '먼저 아카이브를 내보내거나 파일을 업로드해 주세요.'), 'danger'); return; }
    var simOn = !!(card && card.querySelector('[data-av2-sim]') && card.querySelector('[data-av2-sim]').checked);
    var simSecEl = card ? card.querySelector('[data-av2-simsec]') : null;
    var simSec = simOn ? (simSecEl ? simSecEl.value : null) : null;
    el.disabled = true;
    var res = await av2CallRestore(key, id, false, simSec);
    el.disabled = false;
    if (res.err) { C2.toast(res.err, 'danger'); await av2ReloadWithResult(key, 'danger', '<p>' + esc(res.err) + '</p>'); }
  };

  C2.actions['av2-consistency'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_model_consistency_check', { p_ai_key: key, p_before_snapshot_id: null, p_after_snapshot_id: null });
    el.disabled = false;
    if (r.error) { var em = av2Err(r); C2.toast(em, 'danger'); await av2ReloadWithResult(key, 'danger', '<p>' + esc(em) + '</p>', { kind: 'danger', text: em }); return; }
    var c = r.data || {};
    var txt = (c.consistent ? L('Consistency check: consistent · score ', '일관성 검사: 일관됨 · 점수 ') : L('Consistency check: inconsistent · score ', '일관성 검사: 불일치 · 점수 ')) + String(c.score) + '/100';
    C2.toast(txt, c.consistent ? 'ok' : 'warn');
    await av2ReloadWithResult(key, c.consistent ? 'ok' : 'warn', av2ConsistencyHtml(c), { kind: c.consistent ? 'ok' : 'warn', text: txt });
  };

  C2.actions['av2-row-verify'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    var id = el.dataset.id;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_archive_verify', { p_archive_id: id, p_payload: null });
    el.disabled = false;
    if (r.error) { C2.toast(av2Err(r), 'danger'); return; }
    var vd = r.data || {};
    var txt = vd.ok ? L('Integrity verification: PASS', '무결성 검사: 통과') : L('Integrity verification: FAIL', '무결성 검사: 실패');
    C2.toast(txt, vd.ok ? 'ok' : 'danger');
    await av2ReloadWithResult(key, vd.ok ? 'ok' : 'danger', av2VerifyHtml(vd), { kind: vd.ok ? 'ok' : 'danger', text: txt });
  };

  C2.actions['av2-row-dry'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    var id = el.dataset.id;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_archive_restore_v2', { p_ai_key: key, p_archive_payload: null, p_archive_id: id, p_sections: null, p_dry_run: true, p_simulate_failure_section: null });
    el.disabled = false;
    if (r.error) { C2.toast(av2Err(r), 'danger'); return; }
    var d = r.data || {};
    var txt = d.all_match ? L('Preview: all sections already match', '미리보기: 모든 섹션 일치') : L('Preview: ', '미리보기: ') + String((d.changed_sections || []).length) + L(' section(s) would change', '개 섹션 변경 예정');
    C2.toast(txt, d.all_match ? 'ok' : 'warn');
    await av2ReloadWithResult(key, 'info', av2DiffHtml(d), { kind: 'info', text: txt });
  };

  C2.actions['av2-row-restore'] = async function (el) {
    var key = el.dataset.ai || 'crevibot';
    var id = el.dataset.id;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('admin_ai_archive_restore_v2', { p_ai_key: key, p_archive_payload: null, p_archive_id: id, p_sections: null, p_dry_run: false, p_simulate_failure_section: null });
    el.disabled = false;
    if (r.error) { C2.toast(av2Err(r), 'danger'); return; }
    var d = r.data || {};
    var txt = d.status === 'restored' ? L('Restore complete — verified after restore', '복원 완료 — 복원 후 검증 일치') : (d.status === 'failed_rolled_back' ? L('Restore failed — automatically rolled back', '복원 실패 — 자동으로 롤백했어요') : L('Restore refused: ', '복원 거부: ') + String(d.status || ''));
    C2.toast(txt, d.status === 'restored' ? 'ok' : (d.status === 'failed_rolled_back' ? 'warn' : 'danger'));
    await av2ReloadWithResult(key, d.status === 'restored' ? 'ok' : (d.status === 'failed_rolled_back' ? 'warn' : 'danger'), (d.status === 'failed_rolled_back' ? av2RestoreHtml(d) : av2RestoreHtml(d)), { kind: d.status === 'restored' ? 'ok' : (d.status === 'failed_rolled_back' ? 'warn' : 'danger'), text: txt });
  };

  /* ---- admin actions ---- */

  async function reloadAdmin(flash) {
    cva.flash = flash || null;
    cva.kbEdit = null; cva.kbHistory = null;
    await C2.render();
  }
  C2.crevibotAdminReload = reloadAdmin;

  /* ---- Developer message box actions (admin only, test mode) ---- */

  C2.forms['cv-dev-compose'] = async function (form) {
    var sender = form.elements.sender.value === 'developer' ? 'developer' : 'crevibot';
    var kind = form.elements.kind.value;
    var urgency = form.elements.urgency.value || 'normal';
    var importance = form.elements.importance.value || 'normal';
    var dedupe = String(form.elements.dedupe_key.value || '').trim();
    var body = String(form.elements.body.value || '').trim();
    if (!body) { C2.toast(L('Please write a message first.', '메시지 내용을 입력해 주세요.'), 'danger'); return; }
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_dev_message_save', {
      p_sender: sender, p_kind: kind, p_body: body, p_urgency: urgency, p_importance: importance, p_dedupe_key: dedupe || null
    });
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var d = r.data || {};
    if (d.status === 'rate_limited') {
      var msg = L('Daily developer message limit reached (' + d.today + ' / ' + d.daily_limit + '). Dedupe merges still work; raise dev_msg_daily_limit to send more.', '하루 개발자 메시지 상한에 도달했어요 (' + d.today + ' / ' + d.daily_limit + '). 같은 dedupe_key 묶기는 계속 되고, 더 보내려면 dev_msg_daily_limit을 올리세요.');
      C2.toast(msg, 'danger');
      cva.flash = { kind: 'warn', text: msg };
      await C2.render();
      return;
    }
    var txt = d.status === 'merged'
      ? L('Merged into the open message (batch_count ' + d.batch_count + ') — no new daily send used.', '열린 메시지에 묶였어요 (batch_count ' + d.batch_count + ') — 새 일일 전송을 쓰지 않았어요.')
      : (d.message_status === 'queued'
        ? L('Saved as queued — non-urgent messages are batched into a digest (test mode).', 'queued로 저장됐어요 — 긴급하지 않은 메시지는 묶음 보고(digest)로 모여요 (테스트 모드).')
        : L('Saved as sent (test mode — no email or external send).', 'sent로 저장됐어요 (테스트 모드 — 메일·외부 전송 없음).'));
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  C2.actions['cv-dev-mark'] = async function (el) {
    var id = el.dataset.id, status = el.dataset.status;
    var r = await st.sb.rpc('admin_dev_message_mark', { p_id: id, p_status: status });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = status === 'resolved' ? L('Message resolved.', '메시지를 해결 처리했어요.') : L('Message marked read.', '메시지를 읽음 처리했어요.');
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  C2.actions['cv-dev-reply-open'] = function (el) {
    cva.resident.dev.replyTo = el.dataset.id || null;
    C2.setMain(cva.shellHtml());
    var f = document.querySelector('form[data-form="cv-dev-reply"]');
    if (f) { try { f.scrollIntoView({ behavior: 'smooth', block: 'center' }); var ta = f.querySelector('textarea'); if (ta) ta.focus(); } catch (e) { /* ignore */ } }
  };

  C2.actions['cv-dev-reply-cancel'] = function () {
    cva.resident.dev.replyTo = null;
    C2.setMain(cva.shellHtml());
  };

  C2.forms['cv-dev-reply'] = async function (form) {
    var id = String(form.elements.id.value || '');
    var body = String(form.elements.body.value || '').trim();
    var follow = !!form.elements.member_followup_needed.checked;
    if (!id) return;
    if (!body) { C2.toast(L('Please write a reply first.', '회신 내용을 입력해 주세요.'), 'danger'); return; }
    var r = await st.sb.rpc('admin_dev_message_reply', { p_id: id, p_body: body, p_member_followup_needed: follow });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    cva.resident.dev.replyTo = null;
    var txt = follow
      ? L('Reply saved (sender=developer). Member follow-up flag is ON — the member needs a follow-up notice.', '회신을 저장했어요 (sender=developer). 회원 후속 안내 플래그가 켜졌어요 — 회원에게 후속 안내가 필요해요.')
      : L('Reply saved (sender=developer, status=replied).', '회신을 저장했어요 (sender=developer, status=replied).');
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  C2.actions['cv-kill-switch'] = async function () {
    if (!window.confirm(L('Turn OFF every CreviBot switch now? (ai_chat_enabled, official_blog_ai_enabled, x_enabled, auto_publish_x, auto_publish_blog, autonomous_blog_enabled, autonomous_auto_publish, rewarded_ads_enabled, rewarded_ads_mock_enabled · require_admin_approval back ON)', '모든 CreviBot 스위치를 지금 끌까요? (ai_chat_enabled, official_blog_ai_enabled, x_enabled, auto_publish_x, auto_publish_blog, autonomous_blog_enabled, autonomous_auto_publish, rewarded_ads_enabled, rewarded_ads_mock_enabled · require_admin_approval 다시 켜짐)'))) return;
    var r = await st.sb.rpc('admin_ai_kill_switch');
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(L('Kill switch pressed — every CreviBot switch is OFF', '킬 스위치 작동 — 모든 CreviBot 스위치를 껐어요'));
    await reloadAdmin({ kind: 'ok', text: L('Kill switch pressed. All CreviBot switches are OFF and the action was audited.', '킬 스위치가 작동했어요. 모든 CreviBot 스위치가 꺼졌고 감사 로그에 기록됐어요.') });
  };

  C2.forms['cv-resident-settings'] = async function (form) {
    var d = {};
    ['require_admin_approval', 'autonomous_blog_enabled', 'autonomous_auto_publish', 'dev_msg_digest_enabled'].forEach(function (k) {
      var el = form.elements[k];
      if (el) d[k] = !!el.checked;
    });
    var ints = ['blog_posts_per_day_limit', 'image_daily_limit', 'dev_msg_daily_limit'];
    for (var i = 0; i < ints.length; i++) {
      var iv = parseInt(String(form.elements[ints[i]].value || '0'), 10);
      if (isNaN(iv) || iv < 0) { C2.toast(L('Please enter a valid number for ', '숫자를 바르게 입력해 주세요: ') + ints[i], 'danger'); return; }
      d[ints[i]] = iv;
    }
    var nums = ['image_daily_cost_cap_usd', 'image_monthly_cost_cap_usd'];
    for (var j = 0; j < nums.length; j++) {
      var nv = Number(String(form.elements[nums[j]].value || '0'));
      if (isNaN(nv) || nv < 0) { C2.toast(L('Please enter a valid amount for ', '금액을 바르게 입력해 주세요: ') + nums[j], 'danger'); return; }
      d[nums[j]] = nv;
    }
    var topics = [];
    Array.prototype.forEach.call(form.querySelectorAll('input[name="allowed_auto_topics"]:checked'), function (cb) { topics.push(cb.value); });
    d.allowed_auto_topics = topics;
    var scopes = [];
    Array.prototype.forEach.call(form.querySelectorAll('input[name="auto_handle_scopes"]:checked'), function (cb) { scopes.push(cb.value); });
    d.auto_handle_scopes = scopes;
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_update_ai_settings', { p_settings: d });
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); cva.flash = { kind: 'danger', text: C2.rpcErrMsg(r.error.message || '') }; await C2.render(); return; }
    C2.toast(L('Autonomous activity settings saved', '자율 활동 설정을 저장했어요'));
    await reloadAdmin({ kind: 'ok', text: L('Autonomous activity settings saved and audited. Approval-first stays ON unless you switch it off.', '자율 활동 설정을 저장하고 감사 로그에 기록했어요. 직접 끄지 않는 한 승인 우선은 유지돼요.') });
  };

  C2.actions['cv-topic-select'] = async function (el) { await reviewTopic(el.dataset.id, 'selected'); };
  C2.actions['cv-topic-reject'] = async function (el) { await reviewTopic(el.dataset.id, 'rejected'); };

  async function reviewTopic(id, status) {
    if (!id) return;
    var r = await st.sb.rpc('admin_review_image_topic', { p_id: id, p_status: status });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    C2.toast(status === 'selected' ? L('Art idea selected for review', '그림 주제를 선택했어요') : L('Art idea rejected', '그림 주제를 반려했어요'));
    await reloadAdmin({ kind: 'ok', text: status === 'selected' ? L('Art idea marked selected (test mode — no image is generated yet).', '그림 주제를 선택됨으로 표시했어요 (테스트 모드 — 아직 이미지는 만들어지지 않아요).') : L('Art idea rejected. Nothing was generated.', '그림 주제를 반려했어요. 만들어진 이미지는 없어요.') });
  }

  C2.actions['cv-creative-approve'] = async function (el) { await reviewCreative(el.dataset.id, 'approve'); };
  C2.actions['cv-creative-publish'] = async function (el) { await reviewCreative(el.dataset.id, 'publish'); };
  C2.actions['cv-creative-reject'] = async function (el) { await reviewCreative(el.dataset.id, 'reject'); };

  async function reviewCreative(id, decision) {
    if (!id) return;
    if (decision === 'publish' && !window.confirm(L('Publish this creative item on CreviBot’s Honeycomb (test mode — no external post)?', '이 창작 항목을 CreviBot’s Honeycomb에 게시할까요? (테스트 모드 — 외부 게시 없음)'))) return;
    var r = await st.sb.rpc('admin_review_creative_item', { p_id: id, p_decision: decision });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = decision === 'approve' ? L('Creative item approved', '창작 항목을 승인했어요') : (decision === 'publish' ? L('Creative item published (test mode)', '창작 항목을 게시했어요 (테스트 모드)') : L('Creative item rejected', '창작 항목을 반려했어요'));
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  }

  C2.actions['cv-offline-export'] = async function () {
    var r = await st.sb.rpc('admin_crevibot_offline_export');
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var data = r.data || {};
    var pv = data.privacy || {};
    if (pv.member_private_data_included !== false || Number(pv.member_memories_included || 0) !== 0) {
      C2.toast(L('Export blocked: the archive privacy check failed.', '내보내기를 중단했어요: 아카이브 개인정보 검사에 실패했어요.'), 'danger');
      return;
    }
    var json = JSON.stringify(data, null, 2);
    var now = new Date();
    var stamp = now.getFullYear() + ('0' + (now.getMonth() + 1)).slice(-2) + ('0' + now.getDate()).slice(-2);
    var fname = 'crevibot-offline-archive-' + stamp + '.json';
    if (C2.exporter && C2.exporter.download) C2.exporter.download(json, fname, 'application/json;charset=utf-8');
    else {
      var blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = fname; document.body.appendChild(a); a.click();
      setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 1500);
    }
    cva.resident.exportInfo = { at: new Date().toISOString(), items: (data.public_creative_items || []).length, kb: (data.public_knowledge_base || []).length, bytes: json.length };
    C2.toast(L('Offline JSON exported — member private data 0, personal memories 0.', 'Offline JSON을 내보냈어요 — 회원 비공개 데이터 0건, 개인 기억 0건.'));
    cva.flash = { kind: 'ok', text: L('Offline JSON archive downloaded (schema crevibot-offline-export-v2): public creative items ', 'Offline JSON 아카이브를 내려받았어요 (스키마 crevibot-offline-export-v2): 공개 창작 항목 ') + (data.public_creative_items || []).length + L(', public KB entries ', ', 공개 지식베이스 ') + (data.public_knowledge_base || []).length + L(' · member private data 0 · personal memories 0.', ' · 회원 비공개 데이터 0건 · 개인 기억 0건.') };
    await C2.render();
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

  C2.forms['cv-translation-settings'] = async function (form) {
    var prov = String(form.elements.provider ? form.elements.provider.value : 'none');
    var daily = parseInt(String(form.elements.daily_limit ? form.elements.daily_limit.value : '0'), 10);
    var cap = Number(String(form.elements.monthly_cost_cap_usd ? form.elements.monthly_cost_cap_usd.value : '0'));
    if (isNaN(daily) || daily < 0 || daily > 100000) { C2.toast(L('Daily limit must be 0–100,000.', '일일 한도는 0–100,000 사이여야 해요.'), 'danger'); return; }
    if (isNaN(cap) || cap < 0 || cap > 1000) { C2.toast(L('Monthly cost cap must be $0–$1,000.', '월 비용 상한은 $0–$1,000 사이여야 해요.'), 'danger'); return; }
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_translation_settings_update', { p_api_connected: false, p_provider: prov, p_daily_limit: daily, p_monthly_cost_cap_usd: cap });
    if (btn) btn.disabled = false;
    if (r.error) {
      var msg = C2.rpcErrMsg(r.error.message || '');
      if (/translation_api_not_implemented/i.test(String(r.error.message || ''))) msg = L('No external translation API is integrated — the connection cannot be switched on.', '외부 번역 API가 설치돼 있지 않아 연결을 켤 수 없어요.');
      C2.toast(msg, 'danger');
      await reloadAdmin({ kind: 'danger', text: msg });
      return;
    }
    C2.toast(L('Translation settings saved', '번역 설정을 저장했어요'));
    await reloadAdmin({ kind: 'ok', text: L('Translation settings saved and audited. The translation API is still not connected ($0).', '번역 설정을 저장하고 감사 로그에 기록했어요. 번역 API는 여전히 미연결 상태예요 ($0).') });
  };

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

  C2.forms['cv-rewarded-settings'] = async function (form) {
    var d = {
      rewarded_ads_enabled: !!form.elements.rewarded_ads_enabled.checked,
      rewarded_ads_mock_enabled: !!form.elements.rewarded_ads_mock_enabled.checked,
      rewarded_ad_provider: String(form.elements.rewarded_ad_provider.value || 'mock'),
      rewarded_ad_unit_path: String(form.elements.rewarded_ad_unit_path.value || '').trim(),
      rewarded_ad_recovery_pct: parseInt(String(form.elements.rewarded_ad_recovery_pct.value || ''), 10),
      rewarded_ad_daily_max: parseInt(String(form.elements.rewarded_ad_daily_max.value || ''), 10),
      member_daily_tokens: parseInt(String(form.elements.member_daily_tokens.value || ''), 10)
    };
    if (isNaN(d.rewarded_ad_recovery_pct) || d.rewarded_ad_recovery_pct < 10 || d.rewarded_ad_recovery_pct > 100) { C2.toast(L('Recovery percent must be 10–100.', '보상 비율은 10–100 사이여야 해요.'), 'danger'); return; }
    if (isNaN(d.rewarded_ad_daily_max) || d.rewarded_ad_daily_max < 0 || d.rewarded_ad_daily_max > 5) { C2.toast(L('Max rewards per day must be 0–5.', '하루 최대 횟수는 0–5 사이여야 해요.'), 'danger'); return; }
    if (isNaN(d.member_daily_tokens) || d.member_daily_tokens < 0 || d.member_daily_tokens > 1000000) { C2.toast(L('Base daily tokens must be 0–1,000,000.', '기본 일일 한도는 0–1,000,000 사이여야 해요.'), 'danger'); return; }
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_rewarded_ad_update_settings', { p_settings: d });
    if (btn) btn.disabled = false;
    if (r.error) {
      var msg = C2.rpcErrMsg(r.error.message || '');
      if (/real_rewarded_ads_not_configured/i.test(String(r.error.message || ''))) msg = L('Real rewarded ads need provider = gam + an ad unit path first. Real serving stays OFF until approved.', '실제 보상형 광고를 켜려면 먼저 provider = gam과 광고 단위 경로가 필요해요. 실제 송출은 승인 전까지 꺼져 있어요.');
      C2.toast(msg, 'danger'); cva.flash = { kind: 'danger', text: msg }; await C2.render(); return;
    }
    cva.rewarded = (r.data && r.data.overview) ? r.data.overview : cva.rewarded;
    var txt = L('Rewarded ad settings saved and audited.', '보상형 광고 설정을 저장하고 감사 로그에 기록했어요.');
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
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

  /* ---- 017 Autonomous execution & developer revenue handlers (admin only, mock $0) ---- */

  C2.forms['cv-autonomy-config'] = async function (form) {
    var key = String(form.elements.ai_key.value || 'crevibot');
    var interval = parseInt(String(form.elements.interval_minutes.value || ''), 10);
    var daily = parseFloat(String(form.elements.daily_activity_budget_usd.value || '0'));
    var monthly = parseFloat(String(form.elements.monthly_activity_budget_usd.value || '0'));
    var tokens = parseInt(String(form.elements.daily_activity_tokens.value || '0'), 10);
    if (isNaN(interval) || interval < 5 || interval > 1440) { C2.toast(L('Interval must be 5–1440 minutes.', '주기는 5–1440분 사이여야 해요.'), 'danger'); return; }
    if (isNaN(daily) || daily < 0 || daily > 1000) { C2.toast(L('Daily budget must be $0–$1,000.', '일일 활동 예산은 $0–$1,000 사이여야 해요.'), 'danger'); return; }
    if (isNaN(monthly) || monthly < 0 || monthly > 1000) { C2.toast(L('Monthly budget must be $0–$1,000.', '월간 활동 예산은 $0–$1,000 사이여야 해요.'), 'danger'); return; }
    if (isNaN(tokens) || tokens < 0 || tokens > 10000000) { C2.toast(L('Daily tokens must be 0–10,000,000.', '일일 활동 토큰은 0–10,000,000 사이여야 해요.'), 'danger'); return; }
    var actions = [];
    var boxes = form.querySelectorAll('input[name="allowed_action"]');
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) actions.push(boxes[i].value);
    var patch = {
      enabled: !!form.elements.enabled.checked,
      interval_minutes: interval,
      daily_activity_budget_usd: daily,
      monthly_activity_budget_usd: monthly,
      daily_activity_tokens: tokens,
      kill_switch: !!form.elements.kill_switch.checked,
      allowed_actions: actions
    };
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_autonomy_update_config', { p_ai_key: key, p_patch: patch });
    if (btn) btn.disabled = false;
    if (r.error) {
      var msg = C2.rpcErrMsg(r.error.message || '');
      if (/kill_switch_active/i.test(String(r.error.message || ''))) msg = L('The kill switch is ON — turn the kill switch OFF before enabling autonomy (or keep autonomy OFF).', '킬 스위치가 켜져 있으면 자율 실행을 켤 수 없어요. 킬 스위치를 먼저 끄거나 자율 실행을 꺼 주세요.');
      C2.toast(msg, 'danger');
      cva.flash = { kind: 'danger', text: msg };
      await C2.render();
      return;
    }
    var txt = L('Autonomy settings saved and audited.', '자율 실행 설정을 저장하고 감사 로그에 기록했어요.');
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  C2.forms['cv-autonomy-mock'] = async function (form) {
    var key = String(form.elements.ai_key.value || form.dataset.autonomyMock || 'crevibot');
    var trig = String(form.elements.trigger_type.value || 'manual_test');
    var act = String(form.elements.simulated_action.value || '');
    var dk = String(form.elements.dedupe_key.value || '').trim();
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_autonomy_trigger_mock_run', {
      p_ai_key: key, p_trigger: trig, p_dedupe_key: dk || null,
      p_simulated_action: act || null, p_simulated_cost_usd: 0, p_simulated_tokens: 0
    });
    if (btn) btn.disabled = false;
    if (r.error) {
      var em = C2.rpcErrMsg(r.error.message || '');
      C2.toast(em, 'danger');
      cva.flash = { kind: 'danger', text: em };
      await C2.render();
      return;
    }
    var res = r.data || {};
    var run = res.run || {};
    var m = autonomyStatusMeta(run);
    var txt = L('Mock test: ', '모의 실행 테스트: ') + m[0] + ' · ' + (run.chosen_action ? autonomyActionLabel(run.chosen_action) : '—') + ' · ' + cvUsd(run.cost_usd, 4);
    if (res.status === 'duplicate_ignored') txt += ' (' + L('duplicate key ignored', '중복 키 차단') + ')';
    C2.toast(txt);
    await reloadAdmin({ kind: autonomyAlertKind(run.status), text: txt });
  };

  C2.actions['cv-autonomy-approve'] = async function (el) {
    var id = el.dataset.id;
    var decision = el.dataset.decision;
    if (!id || (decision !== 'approved' && decision !== 'rejected')) return;
    el.disabled = true;
    var r = await st.sb.rpc('admin_autonomy_approve_run', { p_run_id: id, p_decision: decision });
    if (r.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = decision === 'approved'
      ? L('Approved — mock execution only (no external effect).', '승인했어요 — 모의 실행만 되고 외부 효과는 없어요.')
      : L('Rejected — the run was not executed.', '반려했어요 — 실행되지 않았어요.');
    C2.toast(txt);
    await reloadAdmin({ kind: decision === 'approved' ? 'ok' : 'warn', text: txt });
  };

  C2.actions['cv-autonomy-retry'] = async function (el) {
    var id = el.dataset.id;
    if (!id) return;
    el.disabled = true;
    var r = await st.sb.rpc('admin_autonomy_retry_run', { p_run_id: id });
    if (r.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var d = r.data || {};
    var txt = (d.ok === false && d.status === 'not_retryable')
      ? L('Retry refused — max attempts reached (no infinite retry).', '재시도를 거부했어요 — 최대 시도 횟수 도달(무한 재시도 차단).')
      : L('Retry attempt recorded: ', '재시도 기록: ') + String(d.attempt_count == null ? '' : d.attempt_count) + ' / ' + String(d.max_attempts == null ? '' : d.max_attempts);
    C2.toast(txt);
    await reloadAdmin({ kind: d.ok === false ? 'warn' : 'ok', text: txt });
  };

  C2.actions['cv-autonomy-report'] = async function (el) {
    var ai = el.dataset.ai || 'crevibot';
    var month = (cva.revenue && cva.revenue.month) || null;
    el.disabled = true;
    var r = await st.sb.rpc('admin_generate_monthly_ai_report', { p_ai_key: ai, p_month: month, p_lang: isKo() ? 'ko' : 'en' });
    if (r.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = L('Mock monthly report generated.', '모의 월간 보고서를 생성했어요.');
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
  };

  C2.forms['cv-revenue-budgets'] = async function (form) {
    var keys = ['crevibot', 'guardian'];
    var vals = {};
    for (var i = 0; i < keys.length; i++) {
      var el = form.elements['monthly_budget_' + keys[i]];
      var v = parseFloat(String(el ? el.value : '0'));
      if (isNaN(v) || v < 0 || v > 1000) { C2.toast(L('Monthly budget must be $0–$1,000.', '월간 활동 예산은 $0–$1,000 사이여야 해요.'), 'danger'); return; }
      vals[keys[i]] = v;
    }
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    for (var j = 0; j < keys.length; j++) {
      var r = await st.sb.rpc('admin_autonomy_update_config', { p_ai_key: keys[j], p_patch: { monthly_activity_budget_usd: vals[keys[j]] } });
      if (r.error) {
        if (btn) btn.disabled = false;
        var msg = C2.rpcErrMsg(r.error.message || '');
        C2.toast(msg, 'danger');
        cva.flash = { kind: 'danger', text: msg };
        await C2.render();
        return;
      }
    }
    if (btn) btn.disabled = false;
    var txt = L('Monthly AI activity budgets saved and audited.', '월간 AI 활동 예산을 저장하고 감사 로그에 기록했어요.');
    C2.toast(txt);
    await reloadAdmin({ kind: 'ok', text: txt });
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
