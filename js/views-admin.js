/* =============================================================================
 * Crevia 2.0 — Admin Console (server-gated: is_admin() + RLS on every query)
 * Tabs: Signup Queue · Members · Beta Settings · Inbox & Tickets · Ads &
 *       Monetization · Audit Log
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;

  var TABS = [
    ['queue', 'Signup Queue'],
    ['members', 'Members'],
    ['country', 'Country Review'],
    ['settings', 'Beta Settings'],
    ['inbox', 'Inbox & Tickets'],
    ['ads', 'Ads & Monetization'],
    ['audit', 'Audit Log'],
    ['crevibot', 'CreviBot AI'],
    ['guardian', 'Crevia Guardian']
  ];

  function tr(key, fallback) {
    return (window.C2_I18N && window.C2_I18N.t) ? window.C2_I18N.t(key, fallback) : (fallback || key);
  }
  function ico(name, size) { return C2.icon(name, size || 18); }

  /* Admin-only Crevia Guardian blueprint (separate future phase — nothing deployed). */
  var GUARDIAN_COPY = {
    en: {
      eyebrow: 'Admin only · server-gated by is_admin()',
      title: 'Crevia Guardian',
      status: 'Coming soon · Separate Future Phase',
      lead: 'Crevia Guardian is a planned security layer for a separate future phase. Nothing is deployed today: no decoys exist, no paid AI APIs are connected, and no real member data is read or changed by any part of this plan.',
      principlesSub: 'Planned blueprint',
      principlesTitle: 'Five operating principles',
      adminOnly: 'Admin-only view',
      p1t: 'Maintain 10 rotating decoy honeypots / honeytokens at all times',
      p1d: 'The decoy pool always holds ten fresh, clearly fake entries. None of them is a real credential, a real account or a real member record.',
      p2t: 'When a decoy is exposed: preserve · retire · rotate',
      p2d: 'Keep the detection log first, retire the exposed decoy cleanly, then safely rotate in a fresh decoy so the pool stays at ten.',
      p3t: 'Hard guardrails',
      p3d: 'Auto-generation rate limit, false-positive suppression, and 100% isolation from real member data.',
      p4t: 'Planned features',
      p4d: 'Security log analysis, vulnerability reporting, and admin alerts.',
      p5t: 'Strict AI safety rule',
      p5d: 'No unlimited database write/delete privileges for AI. Any AI assistance stays read-only and suggestion-only.',
      statusTitle: 'Current phase status',
      kPhase: 'Phase', vPhase: 'Coming soon · Separate future phase',
      kDecoys: 'Decoys deployed', vDecoys: '0 — none',
      kAI: 'Paid AI APIs', vAI: 'None',
      kData: 'Real member data touched', vData: 'None',
      kDoc: 'Architecture note', vDoc: 'docs/CREVIA_GUARDIAN_PLAN.md',
      guardTitle: 'Hard guardrails',
      guardrailsSub: 'Non-negotiable limits',
      chip1: 'Auto-generation rate limit',
      chip2: 'False-positive suppression',
      chip3: '100% isolated from real member data',
      note: 'This view only documents the plan. There is no live honeypot deployment, no honeypot strings in the codebase, and no write path to real member data.',
      captchaSub: 'CAPTCHA verification stats',
      captchaTitle: 'CAPTCHA events — last 30 days',
      captchaPassed: 'Success',
      captchaFailed: 'Failure',
      captchaLocked: 'Lockout',
      captchaPassedSub: 'Server-verified · token accepted',
      captchaFailedSub: 'Rejected or replayed token',
      captchaLockedSub: 'Temporary lockout (15 min window)',
      captchaEmpty: 'No CAPTCHA events recorded yet — real values stay 0 until the provider keys are configured and the verify-captcha function is deployed.',
      captcha24h: '{n} event(s) in the last 24 hours',
      captchaHoneypot: 'Integrates with the future 10 rotating honeypots / honeytokens: high-risk CAPTCHA events (3+ failures in 15 min, or any lockout) raise a security_alert in the admin inbox, which the Guardian phase will correlate with decoy-exposure detection logs.'
    },
    ko: {
      eyebrow: '관리자 전용 · is_admin() 서버 검증',
      title: 'Crevia Guardian',
      status: '준비 중 · 향후 별도 단계',
      lead: 'Crevia Guardian은 향후 별도 단계로 예정된 보안 레이어예요. 지금은 아무것도 배포되지 않았어요 — 디코이도 없고, 유료 AI API도 연결돼 있지 않으며, 이 계획의 어떤 부분도 실제 회원 데이터를 읽거나 바꾸지 않아요.',
      principlesSub: '예정 설계안',
      principlesTitle: '다섯 가지 운영 원칙',
      adminOnly: '관리자 전용 화면',
      p1t: '항상 10개의 순환 디코이 허니팟·허니토큰 유지',
      p1d: '디코이 풀에는 항상 새롭고 명백히 가짜인 항목 10개를 둬요. 실제 자격 증명, 실제 계정, 실제 회원 기록은 하나도 포함하지 않아요.',
      p2t: '디코이가 노출되면: 보존 · 폐기 · 교체',
      p2d: '먼저 탐지 로그를 남기고, 노출된 디코이를 깔끔하게 폐기한 뒤, 새 디코이로 안전하게 교체해 풀을 10개로 유지해요.',
      p3t: '단단한 안전장치',
      p3d: '자동 생성 속도 제한, 오탐 억제, 실제 회원 데이터와의 100% 격리.',
      p4t: '예정 기능',
      p4d: '보안 로그 분석, 취약점 보고, 관리자 알림.',
      p5t: '엄격한 AI 안전 규칙',
      p5d: 'AI에게 무제한 DB 쓰기·삭제 권한을 주지 않아요. AI 보조는 읽기 전용 제안에만 머물러요.',
      statusTitle: '현재 단계 상태',
      kPhase: '단계', vPhase: '준비 중 · 향후 별도 단계',
      kDecoys: '배포된 디코이', vDecoys: '0 — 없음',
      kAI: '유료 AI API', vAI: '없음',
      kData: '접촉하는 실제 회원 데이터', vData: '없음',
      kDoc: '설계 메모', vDoc: 'docs/CREVIA_GUARDIAN_PLAN.md',
      guardTitle: '단단한 안전장치',
      guardrailsSub: '타협 없는 제한',
      chip1: '자동 생성 속도 제한',
      chip2: '오탐 억제',
      chip3: '실제 회원 데이터와 100% 격리',
      note: '이 화면은 계획만 정리한 문서예요. 실제 허니팟 배포, 코드 안의 허니팟 문자열, 실제 회원 데이터 쓰기 경로는 어디에도 없어요.',
      captchaSub: 'CAPTCHA 검증 통계',
      captchaTitle: 'CAPTCHA 이벤트 — 최근 30일',
      captchaPassed: '성공',
      captchaFailed: '실패',
      captchaLocked: '잠금',
      captchaPassedSub: '서버 검증 · 토큰 수락',
      captchaFailedSub: '거부되었거나 재사용된 토큰',
      captchaLockedSub: '임시 잠금(15분 창)',
      captchaEmpty: '아직 기록된 CAPTCHA 이벤트가 없어요 — 공급자 키를 설정하고 verify-captcha 함수를 배포하기 전까지 실제 값은 0으로 유지돼요.',
      captcha24h: '최근 24시간 이벤트 {n}건',
      captchaHoneypot: '향후 10개의 순환 허니팟·허니토큰과 연동돼요: 고위험 CAPTCHA 이벤트(15분 내 3회 이상 실패 또는 잠금 발생)는 관리자 수신함에 security_alert를 만들고, Guardian 단계에서 디코이 노출 탐지 로그와 함께 대조해요.'
    }
  };

  function guardianHtml() {
    var lang = (window.C2_I18N && window.C2_I18N.current === 'ko') ? 'ko' : 'en';
    var g = GUARDIAN_COPY[lang];
    function principle(n, iconName, title, desc) {
      return '<li class="g-row"><span class="g-num" aria-hidden="true">' + n + '</span><span class="g-ico" aria-hidden="true">' + ico(iconName, 18) + '</span>' +
        '<div class="g-text"><strong>' + esc(title) + '</strong><span>' + esc(desc) + '</span></div></li>';
    }
    function statusRow(k, v) { return '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>'; }
    var cap = (st.admin.tabData && st.admin.tabData.captcha) || null;
    var cp = { passed: Number((cap && cap.passed) || 0), failed: Number((cap && cap.failed) || 0), locked: Number((cap && cap.locked_out) || 0) };
    var hasEv = !!(cap && cap.has_events);
    return '<div class="tab-panel guardian-panel" data-guardian-page="1">' +
      '<div class="card guardian-hero">' +
        '<div class="guardian-hero-main">' +
          '<img class="guardian-mascot" src="assets/mascots/crevia-guardian.svg" width="84" height="84" alt="" aria-hidden="true" draggable="false">' +
          '<div class="guardian-hero-body">' +
            '<div class="card-head"><div><p class="eyebrow">' + esc(g.eyebrow) + '</p><h2 class="guardian-title">' + ico('shield-check', 20) + '<span>' + esc(g.title) + '</span></h2></div>' +
            '<span class="badge badge-warn guardian-status" data-guardian-status="1">' + esc(g.status) + '</span></div>' +
            '<p class="muted guardian-lead">' + esc(g.lead) + '</p>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(g.principlesSub) + '</p><h2>' + esc(g.principlesTitle) + '</h2></div>' + C2.badge(g.adminOnly, 'info') + '</div>' +
        '<ol class="g-list">' +
          principle(1, 'layers', g.p1t, g.p1d) +
          principle(2, 'refresh-cw', g.p2t, g.p2d) +
          principle(3, 'shield-alert', g.p3t, g.p3d) +
          principle(4, 'activity', g.p4t, g.p4d) +
          principle(5, 'lock', g.p5t, g.p5d) +
        '</ol>' +
      '</div>' +
      '<div class="g-grid">' +
        '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(g.eyebrow) + '</p><h3>' + esc(g.statusTitle) + '</h3></div></div>' +
          '<dl class="kv stacked g-kv">' +
            statusRow(g.kPhase, g.vPhase) + statusRow(g.kDecoys, g.vDecoys) + statusRow(g.kAI, g.vAI) + statusRow(g.kData, g.vData) + statusRow(g.kDoc, g.vDoc) +
          '</dl></div>' +
        '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(g.guardrailsSub) + '</p><h3>' + esc(g.guardTitle) + '</h3></div></div>' +
          '<ul class="g-chips">' +
            '<li class="g-chip">' + ico('shield-check', 16) + '<span>' + esc(g.chip1) + '</span></li>' +
            '<li class="g-chip">' + ico('shield-check', 16) + '<span>' + esc(g.chip2) + '</span></li>' +
            '<li class="g-chip">' + ico('shield-check', 16) + '<span>' + esc(g.chip3) + '</span></li>' +
          '</ul>' +
          '<p class="help">' + esc(g.note) + '</p></div>' +
      '</div>' +
      '<div class="card" data-captcha-stats-card="1">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(g.captchaSub) + '</p><h3>' + esc(g.captchaTitle) + '</h3></div>' + C2.badge(hasEv ? String(cap.last_24h || 0) + ' · 24h' : '0', 'neutral') + '</div>' +
        '<div class="captcha-stats">' +
          '<div class="captcha-stat" data-captcha-stat="passed"><span class="captcha-stat-label">' + ico('circle-check', 16) + '<span>' + esc(g.captchaPassed) + '</span></span><strong class="captcha-stat-value">' + cp.passed + '</strong><span class="captcha-stat-sub">' + esc(g.captchaPassedSub) + '</span></div>' +
          '<div class="captcha-stat" data-captcha-stat="failed"><span class="captcha-stat-label">' + ico('circle-alert', 16) + '<span>' + esc(g.captchaFailed) + '</span></span><strong class="captcha-stat-value">' + cp.failed + '</strong><span class="captcha-stat-sub">' + esc(g.captchaFailedSub) + '</span></div>' +
          '<div class="captcha-stat" data-captcha-stat="locked_out"><span class="captcha-stat-label">' + ico('lock', 16) + '<span>' + esc(g.captchaLocked) + '</span></span><strong class="captcha-stat-value">' + cp.locked + '</strong><span class="captcha-stat-sub">' + esc(g.captchaLockedSub) + '</span></div>' +
        '</div>' +
        (hasEv ? '<p class="help">' + esc(g.captcha24h.replace('{n}', String(cap.last_24h || 0))) + '</p>' : '<p class="help captcha-empty" data-captcha-empty="1">' + esc(g.captchaEmpty) + '</p>') +
        '<p class="help">' + esc(g.captchaHoneypot) + '</p>' +
      '</div>' +
    '</div>';
  }
  var AFF_CATS = [['fashion', 'Fashion'], ['beauty', 'Beauty'], ['goods', 'Goods'], ['digital_services', 'Digital services']];

  /* --------------------------------------------------------------- loading */

  C2.views.admin = async function (tab, seq) {
    if (TABS.map(function (t) { return t[0]; }).indexOf(tab) < 0) tab = 'queue';
    st.admin.tab = tab;
    if (tab === 'crevibot' && C2.crevibotAdmin) return C2.crevibotAdmin.view(seq);
    var sb = st.sb;
    C2.setMain('<div class="loading-card card" role="status"><span class="spinner" aria-hidden="true"></span><span>Loading admin console…</span></div>');

    try {
      var usageRes = await sb.from('platform_usage_summary').select('*').maybeSingle();
      if (seq !== st.renderSeq) return;
      if (usageRes.error) throw usageRes.error;
      if (!usageRes.data) { C2.views.accessDenied(); return; }

      var tabData = null;
      var settingsRow = null;
      if (tab === 'settings' || tab === 'ads') {
        var sRes = await sb.from('platform_settings').select('*').eq('id', 1).maybeSingle();
        if (sRes.error) throw sRes.error;
        settingsRow = sRes.data;
      }
      if (tab === 'queue') {
        var q = await sb.from('signup_requests').select('id,user_id,email,requested_handle,display_name,reason,status,ip_duplicate_flag,ip_related_request_count,ip_over_account_limit,ip_exception_approved,ip_exception_note,admin_note,reviewed_by,reviewed_at,created_at').order('created_at', { ascending: false }).limit(200);
        if (q.error) throw q.error;
        tabData = q.data || [];
      } else if (tab === 'members') {
        var m = await Promise.all([
          sb.from('profiles').select('id,email,handle,display_name,avatar_url,role,status,created_at,country_code,country_status,country_updated_at').order('created_at', { ascending: true }).limit(500),
          sb.from('blogs').select('id,owner_id,name,slug,is_public,is_suspended,created_at').limit(500)
        ]);
        if (m[0].error) throw m[0].error;
        tabData = { profiles: m[0].data || [], blogs: m[1].data || [] };
      } else if (tab === 'country') {
        var cc = await Promise.all([
          sb.from('country_change_requests').select('id,user_id,current_country_code,requested_country_code,reason,status,admin_note,reviewed_by,reviewed_at,created_at').order('created_at', { ascending: false }).limit(200),
          sb.from('profiles').select('id,email,handle,display_name,avatar_url,role,status,country_code,country_status,country_updated_at,created_at').order('created_at', { ascending: true }).limit(500)
        ]);
        if (cc[0].error) throw cc[0].error;
        if (cc[1].error) throw cc[1].error;
        tabData = { requests: cc[0].data || [], profiles: cc[1].data || [] };
      } else if (tab === 'ads') {
        var a = await sb.from('ad_slots').select('key,label,description,is_enabled,sort_order,updated_at').order('sort_order', { ascending: true });
        if (a.error) throw a.error;
        tabData = { slots: a.data || [] };
      } else if (tab === 'inbox') {
        var i = await Promise.all([
          sb.from('support_tickets').select('id,user_id,email,subject,category,message,status,admin_reply,replied_by,replied_at,created_at').order('created_at', { ascending: false }).limit(200),
          sb.from('notifications').select('id,type,title,body,link,payload_json,is_read,read_at,created_at').eq('recipient_role', 'admin').order('created_at', { ascending: false }).limit(100),
          sb.from('profiles').select('id,email,handle,status').limit(500),
          sb.from('signup_requests').select('user_id,status,created_at').order('created_at', { ascending: false }).limit(500)
        ]);
        if (i[0].error) throw i[0].error;
        tabData = { tickets: i[0].data || [], notifications: i[1].data || [], profiles: i[2].data || [], requests: i[3].data || [] };
      } else if (tab === 'audit') {
        var au = await sb.from('admin_audit_logs').select('id,admin_id,action,target_type,target_id,details,created_at').order('created_at', { ascending: false }).limit(200);
        if (au.error) throw au.error;
        tabData = au.data || [];
      } else if (tab === 'guardian') {
        // Admin-only RPC (also checks is_admin() server-side). Honest zeros when empty.
        var gs = await sb.rpc('get_captcha_stats', { p_days: 30 });
        if (gs.error) throw gs.error;
        tabData = { captcha: gs.data || null };
      }
      if (seq !== st.renderSeq) return;

      st.admin.usage = usageRes.data;
      st.admin.settingsRow = settingsRow;
      st.admin.tabData = tabData;
      st.admin.loadedTab = tab;
      C2.setMain(adminShellHtml(tab));
    } catch (e) {
      if (seq !== st.renderSeq) return;
      C2.setMain(C2.view_loadError('Admin console could not load: ' + (e && e.message ? e.message : e)));
    }
  };

  /* ------------------------------------------------------------------ shell */

  function meterHtml(ratio, warnAt, blockAt, label) {
    var pct = Math.max(0, Math.min(1, Number(ratio) || 0)) * 100;
    return '<div class="meter" role="img" aria-label="' + esc(label) + '"><span class="meter-fill" style="width:' + Math.min(100, pct).toFixed(1) + '%"></span>' +
      '<span class="meter-mark warn" style="left:' + (warnAt * 100) + '%" title="80% warning"></span>' +
      '<span class="meter-mark block" style="left:' + (blockAt * 100) + '%" title="90% lock"></span></div>';
  }

  function statsHtml() {
    var u = st.admin.usage || {};
    var seatsPct = u.max_beta_members ? Math.round((u.active_beta_members / u.max_beta_members) * 1000) / 10 : 0;
    var gRatio = Number(u.global_used_ratio) || 0;
    var gPct = Math.round(gRatio * 1000) / 10;
    return '<div class="stat-grid">' +
      '<div class="stat"><span class="stat-label">Active beta members</span><strong class="stat-value">' + esc(u.active_beta_members) + ' / ' + esc(u.max_beta_members) + '</strong>' +
        '<div class="meter meter-sm"><span class="meter-fill" style="width:' + Math.min(100, seatsPct) + '%"></span></div></div>' +
      '<div class="stat"><span class="stat-label">Pending signup requests</span><strong class="stat-value">' + esc(u.pending_signup_requests) + '</strong><span class="stat-sub">profiles pending: ' + esc(u.pending_profiles) + '</span></div>' +
      '<div class="stat"><span class="stat-label">Open support tickets</span><strong class="stat-value">' + esc(u.open_support_tickets) + '</strong><span class="stat-sub">open reports: ' + esc(u.open_reports) + '</span></div>' +
      '<div class="stat stat-wide"><span class="stat-label">Global free-tier storage</span><strong class="stat-value">' + esc(C2.fmtBytes(u.global_used_bytes)) + ' / ' + esc(C2.fmtBytes(u.global_limit_bytes)) + ' <span class="stat-pct">' + esc(gPct) + '%</span></strong>' +
        meterHtml(gRatio, 0.8, 0.9, 'Global storage ' + gPct + '%') +
        '<span class="stat-sub">80% warn (' + esc(C2.fmtBytes(u.global_warn_threshold_bytes)) + ') · 90% upload lock (' + esc(C2.fmtBytes(u.global_block_threshold_bytes)) + ') · ' + (u.uploads_locked ? C2.badge('Uploads LOCKED', 'danger') : C2.badge('Uploads open', 'ok')) + '</span></div>' +
      '<div class="stat"><span class="stat-label">Billing</span><strong class="stat-value stat-lock">' + ico('lock', 16) + ' ' + (u.billing_enabled ? 'Enabled' : 'Disabled') + '</strong><span class="stat-sub">' + (u.billing_enabled ? 'Review billing settings' : 'Locked in Phase 1 · free for everyone') + '</span></div>' +
      '<div class="stat"><span class="stat-label">Plan model</span><strong class="stat-value">100% Free</strong><span class="stat-sub">No paid tiers · ads off until approved</span></div>' +
      '</div>';
  }

  function adminShellHtml(tab) {
    var counts = {};
    if (tab === 'queue' && Array.isArray(st.admin.tabData)) {
      st.admin.tabData.forEach(function (r) { counts[r.status] = (counts[r.status] || 0) + 1; });
    }
    var tabs = TABS.map(function (x) {
      var n = '';
      if (x[0] === 'queue' && counts.pending) n = ' <span class="tab-count">' + counts.pending + '</span>';
      var soon = x[0] === 'guardian' ? ' <span class="tab-soon">' + esc(tr('common.comingSoon', 'Coming soon')) + '</span>' : '';
      var label = x[0] === 'country' ? tr('country.admin.tab', x[1]) : x[1];
      return '<a class="admin-tab' + (x[0] === tab ? ' active' : '') + (x[0] === 'guardian' ? ' admin-tab-guardian' : '') + '" href="#/admin/' + x[0] + '"' + (x[0] === tab ? ' aria-current="page"' : '') + ' data-admin-tab="' + x[0] + '">' + (x[0] === 'guardian' ? ico('shield-check', 16) : '') + (x[0] === 'country' ? ico('globe', 16) : '') + '<span>' + esc(label) + n + soon + '</span></a>';
    }).join('');

    var body = '';
    if (tab === 'queue') body = queueHtml();
    else if (tab === 'members') body = membersHtml();
    else if (tab === 'country') body = countryTabHtml();
    else if (tab === 'settings') body = settingsTabHtml();
    else if (tab === 'ads') body = adsTabHtml();
    else if (tab === 'inbox') body = inboxHtml();
    else if (tab === 'audit') body = auditHtml();
    else if (tab === 'guardian') body = guardianHtml();

    return '<section class="admin-page">' +
      '<header class="page-head admin-head"><div><p class="eyebrow">Admin console · server-gated by is_admin() + RLS</p><h1>Crevia 2.0 Admin</h1></div>' + C2.badge('Every action is audited', 'info') + '</header>' +
      statsHtml() +
      '<nav class="admin-tabs" aria-label="Admin sections">' + tabs + '</nav>' +
      (st.admin.flash ? '<div class="alert alert-danger" role="alert">' + esc(st.admin.flash.text) + '</div>' : '') +
      body +
    '</section>';
  }

  /* ------------------------------------------------------------ queue tab */

  function ipSignalHtml(r) {
    var out = '';
    if (r.ip_duplicate_flag) {
      out += '<div class="ip-warning"><span class="ip-warn-icon" aria-hidden="true">' + ico('triangle-alert', 18) + '</span><div><strong>Shared IP signal — review context; not proof of same person</strong>' +
        '<span class="small">Same hashed-IP signal as ' + esc(r.ip_related_request_count || 0) + ' other account(s). Only an HMAC hash is stored — never the raw IP.</span></div></div>';
    }
    if (r.ip_over_account_limit) {
      out += '<div class="ip-warning strong"><span class="ip-warn-icon" aria-hidden="true">' + ico('octagon-alert', 18) + '</span><div><strong>Over the per-person account limit</strong>' +
        '<span class="small">Approving this request requires the shared / family network exception below.</span></div></div>';
    }
    if (!out) out = '<p class="muted small ip-clear">IP signal: no matching hashed-IP requests · 0 related accounts.</p>';
    return out;
  }

  function queueCardHtml(r) {
    var id = esc(r.id);
    var isPending = r.status === 'pending';
    var controls = '';
    if (isPending) {
      controls = '<div class="queue-controls">' +
        '<label class="checkbox-row" for="queue-allow-' + id + '"><input type="checkbox" id="queue-allow-' + id + '"> <span>Allow shared / family network exception <code>p_allow_shared_ip</code></span></label>' +
        '<p class="help">Tick only when the context supports a shared network (e.g., family or a shared office). It records an exception — not proof of identity.</p>' +
        '<label class="field"><span class="label">Admin note / reason <span class="muted">(optional · shown to the member on rejection)</span></span>' +
        '<input class="input" id="queue-note-' + id + '" type="text" maxlength="500" placeholder="Welcome note or rejection reason"></label>' +
        '<div class="btn-row"><button type="button" class="btn primary" data-action="queue-approve" data-id="' + id + '">Approve</button>' +
        '<button type="button" class="btn danger-outline" data-action="queue-reject" data-id="' + id + '">Reject</button></div></div>';
    } else {
      controls = '<div class="queue-reviewed">' +
        (r.admin_note ? '<blockquote class="quote"><span class="quote-label">Admin note</span><p class="pre-wrap">' + esc(r.admin_note) + '</p></blockquote>' : '') +
        (r.ip_exception_approved ? '<p class="small">' + C2.badge('Shared-network exception approved', 'info') + (r.ip_exception_note ? ' <span class="muted">' + esc(r.ip_exception_note) + '</span>' : '') + '</p>' : '') +
        '</div>';
    }
    return '<article class="card queue-card" data-request-id="' + id + '">' +
      '<header class="queue-head"><div><h3>' + (r.requested_handle ? '»' + esc(r.requested_handle) : '(no handle)') + ' <span class="muted">·</span> ' + esc(r.display_name || '—') + '</h3>' +
      '<p class="muted small">' + esc(r.email || '') + '</p></div><div class="queue-badges">' + C2.statusBadge(r.status) + '</div></header>' +
      (r.reason ? '<p class="pre-wrap queue-reason">' + esc(r.reason) + '</p>' : '<p class="muted small">No intro provided.</p>') +
      '<p class="ticket-meta">Submitted ' + C2.timeHtml(r.created_at) + (r.reviewed_at ? ' · reviewed ' + C2.timeHtml(r.reviewed_at) : '') + '</p>' +
      ipSignalHtml(r) + controls +
    '</article>';
  }

  function queueHtml() {
    var data = Array.isArray(st.admin.tabData) ? st.admin.tabData : [];
    var filter = st.admin.queueFilter || 'pending';
    var counts = { pending: 0, approved: 0, rejected: 0, all: data.length };
    data.forEach(function (r) { if (counts[r.status] != null) counts[r.status]++; });
    var list = filter === 'all' ? data : data.filter(function (r) { return r.status === filter; });
    var chips = ['pending', 'approved', 'rejected', 'all'].map(function (f) {
      var label = f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1);
      return '<button type="button" class="chip' + (filter === f ? ' active' : '') + '" data-action="queue-filter" data-filter="' + f + '" aria-pressed="' + (filter === f) + '">' + label + ' <span class="chip-count">' + counts[f] + '</span></button>';
    }).join('');
    return '<div class="tab-panel">' +
      '<div class="info-box soft"><strong>IP fairness:</strong> the database stores only an HMAC-SHA256 hash of the signup IP. A shared-IP badge is a <em>warning signal</em> to help you review context — it never asserts that accounts belong to the same person. Up to <strong>' + esc((st.admin.settingsRow && st.admin.settingsRow.max_accounts_per_person) || 3) + '</strong> accounts per person are allowed; beyond that an explicit shared-network exception is required.</div>' +
      '<div class="chip-row" role="group" aria-label="Filter signup requests">' + chips + '</div>' +
      (list.length ? list.map(queueCardHtml).join('') : '<div class="card empty-card"><p class="empty">No ' + esc(filter === 'all' ? '' : filter) + ' signup requests.</p></div>') +
    '</div>';
  }

  C2.actions['queue-filter'] = async function (el) {
    st.admin.queueFilter = el.dataset.filter || 'pending';
    st.admin.flash = null;
    await C2.rerenderKeepScroll();
  };

  C2.actions['queue-approve'] = async function (el) {
    var id = el.dataset.id;
    var noteEl = document.getElementById('queue-note-' + id);
    var allowEl = document.getElementById('queue-allow-' + id);
    var note = noteEl ? (noteEl.value || '').trim() : '';
    var allow = !!(allowEl && allowEl.checked);
    el.disabled = true;
    var res = await st.sb.rpc('approve_signup_request', { p_request_id: id, p_allow_shared_ip: allow, p_admin_note: note || null });
    if (res.error) {
      st.admin.flash = { text: C2.rpcErrMsg(res.error.message) };
      await C2.rerenderKeepScroll();
      return;
    }
    st.admin.flash = null;
    C2.toast('Approved — the member and their blog are now active');
    await C2.render();
  };

  C2.actions['queue-reject'] = async function (el) {
    var id = el.dataset.id;
    var noteEl = document.getElementById('queue-note-' + id);
    var note = noteEl ? (noteEl.value || '').trim() : '';
    el.disabled = true;
    var res = await st.sb.rpc('reject_signup_request', { p_request_id: id, p_admin_note: note || null });
    if (res.error) {
      st.admin.flash = { text: C2.rpcErrMsg(res.error.message) };
      await C2.rerenderKeepScroll();
      return;
    }
    st.admin.flash = null;
    C2.toast('Request rejected — the member was notified');
    await C2.render();
  };

  /* ---------------------------------------------------------- members tab */

  function membersHtml() {
    var d = st.admin.tabData || { profiles: [], blogs: [] };
    var blogByOwner = {};
    (d.blogs || []).forEach(function (b) { blogByOwner[b.owner_id] = b; });
    var me = st.user.id;
    var panel = st.admin.memberPanel;

    var rows = (d.profiles || []).map(function (p) {
      var b = blogByOwner[p.id];
      var isSelf = p.id === me;
      var isAdmin = p.role === 'admin';
      var action = '';
      if (p.status === 'active') {
        var disabled = isSelf || isAdmin;
        action = '<button type="button" class="btn small danger-outline" data-action="member-panel-open" data-uid="' + esc(p.id) + '" data-mode="suspend"' + (disabled ? ' disabled title="' + (isSelf ? 'You cannot suspend yourself' : 'Admin accounts cannot be suspended here') + '"' : '') + '>Suspend</button>';
      } else if (p.status === 'suspended') {
        action = '<button type="button" class="btn small" data-action="member-panel-open" data-uid="' + esc(p.id) + '" data-mode="unsuspend">Unsuspend</button>';
      } else if (p.status === 'pending') {
        action = '<button type="button" class="btn small danger-outline" data-action="member-panel-open" data-uid="' + esc(p.id) + '" data-mode="suspend">Suspend</button>';
      }
      var panelHtml = '';
      if (panel && panel.uid === p.id) {
        var mode = panel.mode;
        panelHtml = '<div class="member-panel">' +
          '<label class="field"><span class="label">' + (mode === 'suspend' ? 'Reason for suspension' : 'Note for reinstating') + ' <span class="muted">(optional · shown to the member &amp; stored in the audit log)</span></span>' +
          '<input class="input" id="member-reason-' + esc(p.id) + '" type="text" maxlength="500" placeholder="' + (mode === 'suspend' ? 'e.g. Spam links in comments' : 'e.g. Appeal accepted') + '"></label>' +
          '<div class="btn-row"><button type="button" class="btn ' + (mode === 'suspend' ? 'danger' : 'primary') + '" data-action="member-confirm" data-uid="' + esc(p.id) + '" data-mode="' + mode + '">' + (mode === 'suspend' ? 'Confirm suspension' : 'Confirm unsuspend') + '</button>' +
          '<button type="button" class="btn" data-action="member-cancel">Cancel</button></div></div>';
      }
      return '<article class="member-row card" data-user-id="' + esc(p.id) + '">' +
        C2.avatarHtml(p, 'avatar-md') +
        '<div class="member-main">' +
          '<div class="member-title"><strong>' + esc(p.display_name || p.handle || '—') + '</strong>' + (C2.country ? ' ' + C2.country.badge(p, { size: 'sm' }) : '') + ' <span class="muted">»' + esc(p.handle || '—') + '</span>' +
          ' <span class="badge badge-neutral">' + (isAdmin ? 'Admin' : 'Member') + '</span> ' + C2.statusBadge(p.status) + '</div>' +
          '<p class="muted small">' + esc(p.email || '') + ' · joined ' + C2.timeHtml(p.created_at, false) + '</p>' +
          (b ? '<p class="small">Blog: <strong>' + esc(b.name) + '</strong> <code>' + esc(b.slug) + '</code> ' + (b.is_suspended ? C2.badge('Blog hidden (suspended)', 'danger') : C2.badge('Blog live', 'ok')) + '</p>'
             : '<p class="muted small">No blog yet</p>') +
          panelHtml +
        '</div>' +
        '<div class="member-actions">' + action + '</div>' +
      '</article>';
    }).join('');

    return '<div class="tab-panel">' +
      '<div class="info-box soft"><strong>Members &amp; blogs:</strong> every member gets the same free baseline (50 MB storage, 20 MB max video, themes, basic analytics). Crevia 2.0 has no paid tiers. Suspending hides the member’s blog and is recorded in <code>admin_audit_logs</code>.</div>' +
      '<div class="member-list">' + (rows || '<div class="card empty-card"><p class="empty">No members yet.</p></div>') + '</div>' +
    '</div>';
  }

  C2.actions['member-panel-open'] = async function (el) {
    st.admin.memberPanel = { uid: el.dataset.uid, mode: el.dataset.mode };
    await C2.rerenderKeepScroll();
    var input = document.getElementById('member-reason-' + el.dataset.uid);
    if (input) input.focus();
  };
  C2.actions['member-cancel'] = async function () {
    st.admin.memberPanel = null;
    await C2.rerenderKeepScroll();
  };
  C2.actions['member-confirm'] = async function (el) {
    var uid = el.dataset.uid;
    var mode = el.dataset.mode;
    var input = document.getElementById('member-reason-' + uid);
    var reason = input ? (input.value || '').trim() : '';
    el.disabled = true;
    var rpc = mode === 'suspend' ? 'admin_suspend_user' : 'admin_unsuspend_user';
    var res = await st.sb.rpc(rpc, { p_user_id: uid, p_reason: reason || null });
    if (res.error) {
      st.admin.flash = { text: C2.rpcErrMsg(res.error.message) };
      st.admin.memberPanel = null;
      await C2.rerenderKeepScroll();
      return;
    }
    st.admin.flash = null;
    st.admin.memberPanel = null;
    C2.toast(mode === 'suspend' ? 'Member suspended — blog hidden' : 'Member reinstated');
    await C2.render();
  };

  /* ---------------------------------------------------------- country tab */

  function countryTabHtml() {
    var C = C2.country;
    var d = st.admin.tabData || { requests: [], profiles: [] };
    var profiles = d.profiles || [];
    var byId = {};
    profiles.forEach(function (p) { byId[p.id] = p; });
    var requests = d.requests || [];
    var pending = requests.filter(function (r) { return r.status === 'pending'; });
    var reviewed = requests.filter(function (r) { return r.status !== 'pending'; });
    var verifiedN = 0, unverifiedN = 0, vpnN = 0;
    profiles.forEach(function (p) {
      if (C.isVerified(p)) verifiedN++;
      else if (p.country_status === 'vpn_flagged') vpnN++;
      else unverifiedN++;
    });

    function userLine(p, fallback) {
      if (!p) return '<strong>' + esc(fallback || '—') + '</strong>';
      return '<strong>' + esc(p.display_name || p.handle || '—') + '</strong>' + C.badge(p, { size: 'sm' }) +
        ' <span class="muted small">»' + esc(p.handle || '—') + ' · ' + esc(p.email || '') + '</span>';
    }

    function flagName(code) {
      if (!code) return ico('globe', 14) + ' <span>' + esc(tr('country.badge.unverified', 'Unverified')) + '</span>';
      return C.flag(code) + ' <span>' + esc(C.name(code) + ' (' + code + ')') + '</span>';
    }

    function codeOptions(selected) {
      var o = '<option value="">' + esc(tr('country.admin.setNone', 'No country')) + '</option>';
      C.options([selected], {}).forEach(function (x) {
        o += '<option value="' + esc(x.code) + '"' + (selected === x.code ? ' selected' : '') + '>' + esc(x.label) + '</option>';
      });
      return o;
    }
    function statusOptions(selected) {
      return ['verified', 'unverified', 'vpn_flagged'].map(function (s) {
        return '<option value="' + s + '"' + (selected === s ? ' selected' : '') + '>' + esc(tr('country.status.' + s, s)) + '</option>';
      }).join('');
    }

    var pendingCards = pending.map(function (r) {
      var u = byId[r.user_id] || null;
      var id = esc(r.id);
      return '<article class="card country-review-card" data-country-request-card="' + id + '">' +
        '<header class="queue-head"><div><h3>' + userLine(u, r.user_id) + '</h3>' +
          '<p class="muted small">' + esc(tr('country.requests.sent', 'Sent')) + ' ' + C2.timeHtml(r.created_at) + '</p></div>' +
          '<div class="queue-badges">' + C2.badge(tr('country.status.pending', 'Pending review'), 'warn') + '</div></header>' +
        '<div class="country-review-move"><span class="country-review-col"><span class="label">' + esc(tr('country.admin.current', 'Current')) + '</span><span class="country-review-val">' + flagName(r.current_country_code) + '</span></span>' +
          '<span class="country-arrow" aria-hidden="true">' + ico('arrow-right', 16) + '</span>' +
          '<span class="country-review-col"><span class="label">' + esc(tr('country.admin.requested', 'Requested')) + '</span><span class="country-review-val">' + flagName(r.requested_country_code) + '</span></span></div>' +
        (r.reason ? '<p class="pre-wrap queue-reason">' + esc(r.reason) + '</p>' : '') +
        '<label class="field"><span class="label">' + esc(tr('country.admin.noteLabel', 'Admin note (optional · shown to the member)')) + '</span>' +
          '<input class="input" id="country-note-' + id + '" type="text" maxlength="500" placeholder="' + esc(tr('country.admin.notePlaceholder', 'Approval note or rejection reason')) + '"></label>' +
        '<div class="btn-row"><button type="button" class="btn primary" data-action="country-approve" data-id="' + id + '">' + esc(tr('country.admin.approve', 'Approve & set verified')) + '</button>' +
        '<button type="button" class="btn danger-outline" data-action="country-reject" data-id="' + id + '">' + esc(tr('country.admin.reject', 'Reject')) + '</button></div>' +
      '</article>';
    }).join('');

    var reviewedRows = reviewed.map(function (r) {
      var u = byId[r.user_id] || null;
      var approved = r.status === 'approved';
      return '<article class="card country-history-card" data-country-history-id="' + esc(r.id) + '" data-country-history-status="' + esc(r.status) + '">' +
        '<header class="ticket-head"><h3>' + userLine(u, r.user_id) + '</h3><span class="ticket-badges">' + C2.badge(approved ? tr('country.status.approved', 'Approved') : tr('country.status.rejected', 'Rejected'), approved ? 'ok' : 'danger') + '</span></header>' +
        '<p class="small">' + flagName(r.current_country_code) + ' <span class="country-arrow" aria-hidden="true">' + ico('arrow-right', 14) + '</span> ' + flagName(r.requested_country_code) + '</p>' +
        (r.reason ? '<p class="small muted">' + esc(r.reason) + '</p>' : '') +
        (r.admin_note ? '<blockquote class="quote"><span class="quote-label">' + esc(tr('country.requests.adminNote', 'Note from the admin')) + '</span><p class="pre-wrap">' + esc(r.admin_note) + '</p></blockquote>' : '') +
        '<p class="ticket-meta">' + esc(tr('country.requests.reviewed', 'Reviewed')) + ' ' + C2.timeHtml(r.reviewed_at) + '</p>' +
      '</article>';
    }).join('');

    var attention = profiles.filter(function (p) { return !C.isVerified(p); });
    var attentionRows = attention.map(function (p) {
      var id = esc(p.id);
      return '<article class="member-row card country-account-card" data-country-account="' + id + '" data-country-status="' + esc(p.country_status || 'unverified') + '">' +
        C2.avatarHtml(p, 'avatar-md') +
        '<div class="member-main">' +
          '<div class="member-title"><strong>' + esc(p.display_name || p.handle || '—') + '</strong>' + C.badge(p, { size: 'sm' }) + ' <span class="muted">»' + esc(p.handle || '—') + '</span> ' + C2.statusBadge(p.status) + ' ' + C.statusChip(p) + '</div>' +
          '<p class="muted small">' + esc(p.email || '') + ' · ' + esc(tr('country.settings.updated', 'Last updated')) + ' ' + (p.country_updated_at ? C2.timeHtml(p.country_updated_at, false) : '—') + '</p>' +
          '<p class="help country-neutral-note">' + ico('shield-check', 14) + ' ' + esc(tr('country.admin.accountsSub', 'VPN-flagged and unverified accounts — inspected neutrally. No auto-ban: VPN use alone is not a policy violation.')) + '</p>' +
          '<div class="country-set-row">' +
            '<label class="field"><span class="label">' + esc(tr('country.admin.setTitle', 'Set country (audited)')) + '</span><select class="input" id="country-set-code-' + id + '">' + codeOptions(p.country_code || '') + '</select></label>' +
            '<label class="field"><span class="label">' + esc(tr('country.settings.current', 'Current public country')) + '</span><select class="input" id="country-set-status-' + id + '">' + statusOptions(p.country_status || 'unverified') + '</select></label>' +
            '<label class="field grow"><span class="label">' + esc(tr('country.admin.setReason', 'Reason (audit log)')) + '</span><input class="input" id="country-set-reason-' + id + '" type="text" maxlength="500"></label>' +
            '<button type="button" class="btn small" data-action="country-set" data-uid="' + id + '">' + esc(tr('country.admin.setSave', 'Save & audit')) + '</button>' +
          '</div>' +
        '</div>' +
      '</article>';
    }).join('');

    return '<div class="tab-panel country-admin-panel" data-admin-country="1">' +
      '<div class="info-box soft"><strong>' + esc(tr('country.admin.title', 'Country & flag review')) + ':</strong> ' + esc(tr('country.admin.info', '')) + '</div>' +
      '<div class="stat-grid country-stats">' +
        '<div class="stat"><span class="stat-label">' + esc(tr('country.admin.statPending', 'Pending requests')) + '</span><strong class="stat-value" data-country-stat="pending">' + pending.length + '</strong></div>' +
        '<div class="stat"><span class="stat-label">' + esc(tr('country.admin.statVerified', 'Verified accounts')) + '</span><strong class="stat-value" data-country-stat="verified">' + verifiedN + '</strong></div>' +
        '<div class="stat"><span class="stat-label">' + esc(tr('country.admin.statUnverified', 'Unverified accounts')) + '</span><strong class="stat-value" data-country-stat="unverified">' + unverifiedN + '</strong></div>' +
        '<div class="stat"><span class="stat-label">' + esc(tr('country.admin.statVpn', 'VPN-flagged accounts')) + '</span><strong class="stat-value" data-country-stat="vpn_flagged">' + vpnN + '</strong></div>' +
      '</div>' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(tr('country.admin.pendingTitle', 'Pending country change requests')) + '</p><h2>' + esc(tr('country.admin.pendingTitle', 'Pending country change requests')) + ' <span class="muted small">(' + pending.length + ')</span></h2></div>' + C2.badge('is_admin() only', 'info') + '</div>' +
        (pendingCards || '<p class="empty">' + esc(tr('country.admin.pendingEmpty', 'No pending country change requests.')) + '</p>') + '</div>' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(tr('country.admin.historyTitle', 'Reviewed requests')) + '</p><h2>' + esc(tr('country.admin.historyTitle', 'Reviewed requests')) + ' <span class="muted small">(' + reviewed.length + ')</span></h2></div></div>' +
        (reviewedRows || '<p class="empty">' + esc(tr('country.admin.historyEmpty', 'No reviewed requests yet.')) + '</p>') + '</div>' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">' + esc(tr('country.admin.accountsSub', '')) + '</p><h2>' + esc(tr('country.admin.accountsTitle', 'Accounts that need attention')) + ' <span class="muted small">(' + attention.length + ')</span></h2></div>' + C2.badge(tr('country.admin.noAutoBan', 'No auto-ban'), 'ok') + '</div>' +
        (attentionRows || '<p class="empty">' + esc(tr('country.admin.accountsEmpty', 'No VPN-flagged or unverified accounts.')) + '</p>') + '</div>' +
    '</div>';
  }

  async function reviewCountryRequest(el, decision) {
    var id = el.dataset.id;
    var noteEl = document.getElementById('country-note-' + id);
    var note = noteEl ? (noteEl.value || '').trim() : '';
    el.disabled = true;
    var res = await st.sb.rpc('admin_review_country_request', { p_request_id: id, p_decision: decision, p_admin_note: note || null });
    if (res.error) {
      el.disabled = false;
      st.admin.flash = { text: C2.rpcErrMsg(res.error.message) };
      await C2.rerenderKeepScroll();
      return;
    }
    st.admin.flash = null;
    C2.toast(tr('country.admin.reviewed', 'Request reviewed — member notified'));
    await C2.render();
  }
  C2.actions['country-approve'] = async function (el) { await reviewCountryRequest(el, 'approved'); };
  C2.actions['country-reject'] = async function (el) { await reviewCountryRequest(el, 'rejected'); };

  C2.actions['country-set'] = async function (el) {
    var uid = el.dataset.uid;
    var codeEl = document.getElementById('country-set-code-' + uid);
    var statusEl = document.getElementById('country-set-status-' + uid);
    var reasonEl = document.getElementById('country-set-reason-' + uid);
    var code = codeEl ? (codeEl.value || '') : '';
    var status = statusEl ? (statusEl.value || 'unverified') : 'unverified';
    var reason = reasonEl ? (reasonEl.value || '').trim() : '';
    el.disabled = true;
    var res = await st.sb.rpc('admin_set_user_country', { p_user_id: uid, p_country_code: code || null, p_status: status, p_reason: reason || null });
    if (res.error) {
      el.disabled = false;
      st.admin.flash = { text: C2.rpcErrMsg(res.error.message) };
      await C2.rerenderKeepScroll();
      return;
    }
    st.admin.flash = null;
    C2.toast(tr('country.admin.saved', 'Country updated — member notified and audit log written'));
    await C2.render();
  };

  /* --------------------------------------------------------- settings tab */

  function settingsTabHtml() {
    var s = st.admin.settingsRow || {};
    var mb = Math.round(((s.per_account_quota_bytes || 0) / 1048576) * 10) / 10;
    return '<div class="tab-panel">' +
      '<form class="card form" data-form="admin-settings" novalidate>' +
        '<div class="card-head"><div><p class="eyebrow">Beta settings</p><h2>Platform limits</h2></div>' + C2.badge('Audited automatically', 'info') + '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">Max beta members <code>max_beta_members</code></span>' +
            '<input class="input" type="number" name="max_beta_members" id="set-max-members" min="0" max="1000" step="1" required value="' + esc(s.max_beta_members) + '">' +
            '<span class="help">Active beta members allowed at once (default 10). Current: ' + esc(st.admin.usage.active_beta_members) + ' active.</span></label>' +
          '<label class="field grow"><span class="label">Per-account quota (MB) <code>per_account_quota_bytes</code></span>' +
            '<input class="input" type="number" name="per_account_quota_mb" id="set-quota-mb" min="1" max="4096" step="1" required value="' + esc(mb) + '">' +
            '<span class="help">Fallback default in platform_settings. The Free plan row in <code>plans</code> stays authoritative (50 MB).</span></label>' +
        '</div>' +
        '<label class="checkbox-row" for="set-uploads-locked"><input type="checkbox" id="set-uploads-locked" name="uploads_locked"' + (s.uploads_locked ? ' checked' : '') + '> <span><strong>Lock all new uploads</strong> <code>uploads_locked</code> — kill switch for every attachment upload.</span></label>' +
        '<hr class="rule">' +
        '<dl class="kv wide">' +
          '<div><dt>Billing <code>billing_enabled</code></dt><dd>' + ico('lock', 16) + ' ' + C2.badge('Disabled — locked in Phase 1', 'neutral') + '<span class="help">No payments, checkouts or upgrades. Crevia 2.0 is 100% free for everyone.</span></dd></div>' +
          '<div><dt>Global free-tier budget <code>global_free_storage_bytes</code></dt><dd>' + esc(C2.fmtBytes(s.global_free_storage_bytes)) + ' <span class="muted small">(read-only)</span></dd></div>' +
          '<div><dt>Storage thresholds</dt><dd>' + esc(Math.round((s.storage_warn_ratio || 0.8) * 100)) + '% warn / ' + esc(Math.round((s.storage_block_ratio || 0.9) * 100)) + '% upload lock <span class="muted small">(read-only)</span>' +
            meterHtml(st.admin.usage.global_used_ratio, 0.8, 0.9, 'Global storage usage') + '</dd></div>' +
          '<div><dt>Max accounts per person <code>max_accounts_per_person</code></dt><dd>' + esc(s.max_accounts_per_person) + ' <span class="muted small">(shared-IP warning threshold)</span></dd></div>' +
          '<div><dt>Signup open <code>signup_open</code></dt><dd>' + (s.signup_open ? C2.badge('Open', 'ok') : C2.badge('Closed', 'warn')) + '</dd></div>' +
          '<div><dt>Email notifications <code>email_notifications_enabled</code></dt><dd>' + (s.email_notifications_enabled ? C2.badge('On', 'ok') : C2.badge('Off — in-app admin inbox only', 'neutral')) + '</dd></div>' +
          '<div><dt>Ads</dt><dd>' + (s.ads_enabled ? C2.badge('Master ON', 'warn') : C2.badge('Master OFF', 'neutral')) + ' ' + (s.ads_approved ? C2.badge('Review approved', 'ok') : C2.badge('Review pending', 'neutral')) + ' <a class="inline-link" href="#/admin/ads">Manage in Ads &amp; Monetization ' + ico('arrow-right', 16) + '</a></dd></div>' +
        '</dl>' +
        '<div class="btn-row"><button class="btn primary" type="submit">Save beta settings</button><span class="help">Updates are RLS-protected (admins only) and logged to <code>admin_audit_logs</code> by a trigger.</span></div>' +
      '</form>' +
    '</div>';
  }

  C2.forms['admin-settings'] = async function (form) {
    var maxMembers = parseInt(form.elements.max_beta_members.value, 10);
    var quotaMb = parseFloat(form.elements.per_account_quota_mb.value);
    var locked = !!form.elements.uploads_locked.checked;
    if (!isFinite(maxMembers) || maxMembers < 0 || maxMembers > 1000) { C2.toast('Max beta members must be 0–1000.', 'danger'); return; }
    if (!isFinite(quotaMb) || quotaMb < 1 || quotaMb > 4096) { C2.toast('Quota must be between 1 and 4096 MB.', 'danger'); return; }
    var bytes = Math.round(quotaMb * 1048576);
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Saving…';
    var res = await st.sb.from('platform_settings').update({
      max_beta_members: maxMembers,
      per_account_quota_bytes: bytes,
      uploads_locked: locked
    }).eq('id', 1).select('id,max_beta_members,per_account_quota_bytes,uploads_locked');
    btn.disabled = false; btn.textContent = 'Save beta settings';
    if (res.error) { C2.toast(C2.rpcErrMsg(res.error.message), 'danger'); return; }
    if (!res.data || !res.data.length) { C2.toast('Only admins can change beta settings (RLS blocked the update).', 'danger'); return; }
    C2.toast('Beta settings saved');
    await C2.loadContext();
    await C2.render();
  };

  /* -------------------------------------------------------------- ads tab */

  function adsTabHtml() {
    var s = st.admin.settingsRow || {};
    var slots = (st.admin.tabData && st.admin.tabData.slots) || [];
    var live = !!(s.ads_enabled && s.ads_approved && s.ad_provider && s.ad_provider !== 'none');
    var cats = Array.isArray(s.ad_affiliate_categories) ? s.ad_affiliate_categories : [];
    var provider = s.ad_provider || 'none';

    var slotRows = slots.map(function (slot) {
      var retired = (C2.ads.RETIRED_SLOTS || []).indexOf(slot.key) >= 0;
      return '<div class="ad-slot-row card' + (retired ? ' is-retired' : '') + '" data-slot-key="' + esc(slot.key) + '" data-slot-retired="' + (retired ? 'true' : 'false') + '">' +
        '<div class="srow-main"><span class="srow-label">' + esc(slot.label) + ' <code>' + esc(slot.key) + '</code> ' + (retired ? C2.badge('Retired · not rendered anywhere', 'neutral') : '') + '</span><span class="srow-sub">' + esc(slot.description || '') + '</span></div>' +
        '<span class="srow-side"><span class="srow-value srow-value-mint">' + (slot.is_enabled ? 'ON' : 'OFF') + '</span>' +
        '<button type="button" role="switch" class="switch" aria-checked="' + (slot.is_enabled ? 'true' : 'false') + '" data-action="ad-slot-toggle" data-key="' + esc(slot.key) + '" aria-label="Ad slot ' + esc(slot.key) + '">' +
        '<span class="switch-knob" aria-hidden="true"></span></button></span></div>';
    }).join('');

    var previews = C2.ads.SLOTS.map(function (m, i) {
      var en = false;
      slots.forEach(function (slot) { if (slot.key === m.key) en = !!slot.is_enabled; });
      return C2.ads.previewCard(m.key, en, i);
    }).join('');

    return '<div class="tab-panel">' +
      '<div class="info-box soft"><strong>Ads &amp; Monetization — free, ad-supported platform.</strong> No forced video ads · No interstitials · Future revenue modules pluggable. ' +
      '<strong>Real ads render only when Ads Master = ON <em>and</em> Ad Review Approved = ON</strong> (plus a provider selected and the slot switched ON). Until then normal members see nothing at all. ' +
      '<br><strong>Banner ads appear ONLY on the Home feed and the public blog/post view</strong> (300×600 desktop sticky rail ≥1200px + responsive mobile bottom banner). They are never placed on Messages, AI chat sheets (CreviBot / Guardian), Write (#/write) or Admin pages (#/admin/*), and there is at most one fixed ad per screen. ' +
      'Rewarded ads for AI usage recovery are a separate system — <a class="inline-link" href="#/admin/crevibot?tab=rewarded">Rewarded Ads</a>.</div>' +
      '<form class="card form" data-form="admin-ads" novalidate>' +
        '<div class="card-head"><div><p class="eyebrow">Safety gate</p><h2>Global ad switches &amp; provider</h2></div>' + (live ? C2.badge('ADS LIVE', 'ok') : C2.badge('Ads blocked', 'warn')) + '</div>' +
        '<div class="srow srow-toggle">' +
          '<span class="srow-main"><span class="srow-label">Ads Master <code>ads_enabled</code></span><span class="srow-sub">Global ON/OFF switch for every ad slot</span></span>' +
          '<span class="srow-side"><span class="srow-value srow-value-mint">' + (s.ads_enabled ? 'ON' : 'OFF') + '</span>' +
          '<button type="button" role="switch" class="switch" id="ads-enabled-switch" aria-checked="' + (s.ads_enabled ? 'true' : 'false') + '" data-action="ad-switch" data-field="ads_enabled" aria-label="Ads master"><span class="switch-knob" aria-hidden="true"></span></button>' +
          '<input type="checkbox" id="ads-enabled" name="ads_enabled" hidden' + (s.ads_enabled ? ' checked' : '') + '></span></div>' +
        '<div class="srow srow-toggle">' +
          '<span class="srow-main"><span class="srow-label">Ad Review Approved <code>ads_approved</code></span><span class="srow-sub">' + (s.ads_approved ? 'Review approved — real ads may render when the master switch is ON' : tr('admin.adsBlockedLocked', 'Real ads blocked until review approved')) + '</span></span>' +
          '<span class="srow-side"><span class="srow-value srow-value-mint">' + (s.ads_approved ? 'APPROVED' : 'PENDING') + '</span>' +
          '<button type="button" role="switch" class="switch" id="ads-approved-switch" aria-checked="' + (s.ads_approved ? 'true' : 'false') + '" data-action="ad-switch" data-field="ads_approved" aria-label="Ad review approved"><span class="switch-knob" aria-hidden="true"></span></button>' +
          '<input type="checkbox" id="ads-approved" name="ads_approved" hidden' + (s.ads_approved ? ' checked' : '') + '></span></div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">Provider readiness <code>ad_provider</code></span>' +
            '<select class="input" name="ad_provider" id="ad-provider">' +
              '<option value="none"' + (provider === 'none' ? ' selected' : '') + '>None — no provider selected</option>' +
              '<option value="google_adsense"' + (provider === 'google_adsense' ? ' selected' : '') + '>Google AdSense (placeholder)</option>' +
              '<option value="affiliate"' + (provider === 'affiliate' ? ' selected' : '') + '>Affiliate (placeholder)</option>' +
            '</select><span class="help">Adapters are registered in <code>js/ads.js</code> — new providers plug in without touching pages.</span></label>' +
        '</div>' +
        '<fieldset class="fieldset ad-aff-cats"><legend>Affiliate categories <span class="muted">(used when provider = affiliate)</span></legend>' +
          AFF_CATS.map(function (c) {
            return '<label class="checkbox-row inline"><input type="checkbox" name="aff_cat" value="' + c[0] + '"' + (cats.indexOf(c[0]) >= 0 ? ' checked' : '') + '> <span>' + esc(c[1]) + '</span></label>';
          }).join('') +
        '</fieldset>' +
        '<div class="btn-row"><button class="btn primary" type="submit">Save ads settings</button><span class="help">Saved to <code>platform_settings</code> (admin-only RLS) and recorded in <code>admin_audit_logs</code>.</span></div>' +
      '</form>' +

      '<div class="card">' +
        '<div class="card-head"><div><p class="eyebrow">Non-intrusive slots only</p><h2>Ad slots <span class="muted small">(toggle each placement)</span></h2></div>' + C2.badge('Allowed surfaces: Home feed + public post only', 'info') + '</div>' +
        '<div class="ad-slot-list">' + (slotRows || '<p class="muted">Slots table unavailable — apply 001_phase1_patch.sql.</p>') + '</div>' +
        '<label class="checkbox-row" for="ad-preview-toggle"><input type="checkbox" id="ad-preview-toggle" data-change="ad-preview-toggle"' + (C2.ads.isPreview() ? ' checked' : '') + '> <span><strong>Preview slots on pages (admin only)</strong> — on the Home feed and the public blog/post view, show dashed admin-only placeholders: 300×600 sticky rail on PC (≥1200px & ≥700px tall) and the bottom banner on mobile/tablet. Normal members and visitors never see previews.</span></label>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-head"><div><p class="eyebrow">Admin-only preview</p><h2>Slot placement preview</h2></div>' + C2.badge('Not live · preview', 'neutral') + '</div>' +
        '<p class="muted small">Dashed boxes show where ads will sit once the safety gate opens. Reading this preview never enables real ads. Retired slots (blog_list, desktop_sidebar) are kept in the table for history but are no longer rendered.</p>' +
        '<div class="ad-preview-grid">' + previews + '</div>' +
      '</div>' +
    '</div>';
  }

  C2.actions['ad-switch'] = async function (el) {
    var field = el.dataset.field;
    var input = document.getElementById(field === 'ads_enabled' ? 'ads-enabled' : 'ads-approved');
    if (input) input.checked = !input.checked;
    var now = el.getAttribute('aria-checked') !== 'true';
    el.setAttribute('aria-checked', now ? 'true' : 'false');
    var row = el.closest('.srow');
    if (row) { var v = row.querySelector('.srow-value'); if (v) v.textContent = field === 'ads_approved' ? (now ? 'APPROVED' : 'PENDING') : (now ? 'ON' : 'OFF'); }
  };

  C2.actions['ad-preview-toggle'] = async function (el) {
    C2.ads.setPreview(!!el.checked);
    C2.toast(el.checked ? 'Admin slot preview ON (yours only)' : 'Admin slot preview OFF');
    await C2.rerenderKeepScroll();
  };

  C2.forms['admin-ads'] = async function (form) {
    var adsEnabled = !!form.elements.ads_enabled.checked;
    var adsApproved = !!form.elements.ads_approved.checked;
    var provider = form.elements.ad_provider.value || 'none';
    var cats = Array.prototype.slice.call(form.querySelectorAll('input[name="aff_cat"]:checked')).map(function (x) { return x.value; });
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Saving…';
    var res = await st.sb.from('platform_settings').update({
      ads_enabled: adsEnabled, ads_approved: adsApproved, ad_provider: provider, ad_affiliate_categories: cats
    }).eq('id', 1).select('id,ads_enabled,ads_approved,ad_provider');
    btn.disabled = false; btn.textContent = 'Save ads settings';
    if (res.error) { C2.toast(C2.rpcErrMsg(res.error.message), 'danger'); return; }
    if (!res.data || !res.data.length) { C2.toast('Only admins can change ad settings (RLS blocked the update).', 'danger'); return; }
    st.admin.flash = null;
    C2.toast(adsEnabled && adsApproved && provider !== 'none' ? 'Ads gate OPEN — ads are now live' : 'Ads settings saved — ads remain blocked until enabled AND approved');
    await C2.ads.load();
    await C2.loadContext();
    await C2.render();
  };

  C2.actions['ad-slot-toggle'] = async function (el) {
    var key = el.dataset.key;
    var on = el.getAttribute('aria-checked') !== 'true';
    el.disabled = true;
    var res = await st.sb.from('ad_slots').update({ is_enabled: on, updated_by: st.user.id }).eq('key', key).select('key,is_enabled').single();
    el.disabled = false;
    if (res.error) { C2.toast(C2.rpcErrMsg(res.error.message), 'danger'); return; }
    C2.toast('Slot ' + key + ' switched ' + (on ? 'ON' : 'OFF'));
    await C2.ads.load();
    await C2.render();
  };

  /* ------------------------------------------------------------ inbox tab */

  function inboxHtml() {
    var d = st.admin.tabData || { tickets: [], notifications: [], profiles: [] };
    var statusByUser = {};
    (d.profiles || []).forEach(function (p) { statusByUser[p.id] = p.status; });
    // A rejected applicant keeps profiles.status = 'pending' (approval gate) — show 'rejected' for clarity.
    var reqStatusByUser = {};
    (d.requests || []).forEach(function (r) { if (!(r.user_id in reqStatusByUser)) reqStatusByUser[r.user_id] = r.status; });

    var tickets = (d.tickets || []).map(function (tk) {
      var uStatus = statusByUser[tk.user_id];
      if (uStatus === 'pending' && reqStatusByUser[tk.user_id] === 'rejected') uStatus = 'rejected';
      var open = tk.status === 'open' || tk.status === 'in_progress';
      return '<article class="card ticket-card" data-ticket-id="' + esc(tk.id) + '">' +
        '<header class="ticket-head"><h3>' + esc(tk.subject) + '</h3><span class="ticket-badges">' + C2.statusBadge(tk.status) + ' ' + C2.badge(tk.category, 'neutral') + (uStatus ? ' ' + C2.statusBadge(uStatus) : '') + '</span></header>' +
        '<p class="ticket-meta">' + esc(tk.email || '') + ' · sent ' + C2.timeHtml(tk.created_at) + '</p>' +
        '<p class="pre-wrap ticket-msg">' + esc(tk.message) + '</p>' +
        (tk.admin_reply ? '<div class="ticket-reply"><p class="ticket-reply-label">Admin reply · ' + C2.timeHtml(tk.replied_at) + '</p><p class="pre-wrap">' + esc(tk.admin_reply) + '</p></div>' : '') +
        (open
          ? '<div class="ticket-reply-box"><label class="field"><span class="label">Reply <span class="muted">(optional · saved with the ticket and sent to the member)</span></span><textarea class="input" id="ticket-reply-' + esc(tk.id) + '" rows="2" maxlength="2000" placeholder="Write a short reply…"></textarea></label>' +
            '<div class="btn-row"><button type="button" class="btn primary small" data-action="ticket-resolve" data-id="' + esc(tk.id) + '">Mark resolved</button></div></div>'
          : '') +
      '</article>';
    }).join('');

    var notes = (d.notifications || []).map(function (n) {
      return '<article class="card notif-card' + (n.is_read ? ' is-read' : '') + '" data-notif-id="' + esc(n.id) + '">' +
        '<header class="ticket-head"><h3>' + esc(n.title) + '</h3><span class="ticket-badges">' + C2.badge(n.type, n.type === 'support_ticket' ? 'warn' : n.type === 'signup_request' ? 'info' : 'neutral') + (n.is_read ? ' ' + C2.badge('Read', 'neutral') : ' ' + C2.badge('Unread', 'ok')) + '</span></header>' +
        (n.body ? '<p class="pre-wrap notif-body">' + esc(n.body) + '</p>' : '') +
        '<p class="ticket-meta">' + C2.timeHtml(n.created_at) + (n.link ? ' · <code>' + esc(n.link) + '</code>' : '') + '</p>' +
        (!n.is_read ? '<div class="btn-row"><button type="button" class="btn small" data-action="notif-read" data-id="' + esc(n.id) + '">Mark read</button></div>' : '') +
      '</article>';
    }).join('');

    return '<div class="tab-panel">' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">Support tickets</p><h2>Contact Support inbox <span class="muted small">(' + (d.tickets || []).length + ')</span></h2></div>' + C2.badge('Includes pending / rejected / suspended members', 'info') + '</div>' +
        '<div class="ticket-list">' + (tickets || '<p class="empty">No support tickets yet.</p>') + '</div></div>' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">Admin notifications</p><h2>Admin inbox <span class="muted small">(' + (d.notifications || []).length + ')</span></h2></div>' + C2.badge('recipient_role = admin', 'info') + '</div>' +
        '<div class="notif-list">' + (notes || '<p class="empty">No admin notifications yet.</p>') + '</div></div>' +
    '</div>';
  }

  C2.actions['ticket-resolve'] = async function (el) {
    var id = el.dataset.id;
    var replyEl = document.getElementById('ticket-reply-' + id);
    var reply = replyEl ? (replyEl.value || '').trim() : '';
    el.disabled = true;
    var nowIso = new Date().toISOString();
    var res = await st.sb.from('support_tickets').update({
      status: 'resolved', admin_reply: reply || null, replied_by: st.user.id, replied_at: nowIso
    }).eq('id', id).select('id,status,user_id,subject').single();
    if (res.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(res.error.message), 'danger'); return; }
    try {
      await st.sb.from('notifications').insert({
        recipient_id: res.data.user_id, recipient_role: 'user', type: 'system',
        title: 'Support ticket resolved: ' + res.data.subject,
        body: reply || 'Your support ticket was marked as resolved by the admin.',
        link: '/settings', payload_json: { ticket_id: id }
      });
    } catch (e) { /* notification is best-effort */ }
    C2.toast('Ticket resolved');
    await C2.render();
  };

  C2.actions['notif-read'] = async function (el) {
    var id = el.dataset.id;
    el.disabled = true;
    var res = await st.sb.from('notifications').update({ is_read: true, read_at: new Date().toISOString() }).eq('id', id).select('id,is_read').single();
    if (res.error) { el.disabled = false; C2.toast(C2.rpcErrMsg(res.error.message), 'danger'); return; }
    await C2.render();
  };

  /* ------------------------------------------------------------ audit tab */

  function auditHtml() {
    var rows = Array.isArray(st.admin.tabData) ? st.admin.tabData : [];
    var body = rows.map(function (a) {
      var admin = a.admin_id ? String(a.admin_id).slice(0, 8) + '…' : 'system';
      var details = a.details ? JSON.stringify(a.details) : '';
      if (details.length > 180) details = details.slice(0, 177) + '…';
      return '<tr><td class="nowrap">' + C2.timeHtml(a.created_at) + '</td>' +
        '<td><code class="audit-action">' + esc(a.action) + '</code></td>' +
        '<td>' + esc(a.target_type || '—') + (a.target_id ? '<br><span class="muted small mono">' + esc(String(a.target_id).slice(0, 18)) + (String(a.target_id).length > 18 ? '…' : '') + '</span>' : '') + '</td>' +
        '<td class="mono small">' + esc(admin) + '</td>' +
        '<td class="mono small details-cell">' + esc(details) + '</td></tr>';
    }).join('');
    return '<div class="tab-panel">' +
      '<div class="card"><div class="card-head"><div><p class="eyebrow">Append-only</p><h2>Admin audit log <span class="muted small">(' + rows.length + ' latest)</span></h2></div>' + C2.badge('Read-only', 'neutral') + '</div>' +
      (rows.length
        ? '<div class="table-wrap"><table class="audit-table"><thead><tr><th>Time</th><th>Action</th><th>Target</th><th>Admin</th><th>Details</th></tr></thead><tbody>' + body + '</tbody></table></div>'
        : '<p class="empty">No audit entries yet.</p>') +
      '</div></div>';
  }
})();
