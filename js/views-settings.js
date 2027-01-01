/* =============================================================================
 * Crevia 2.0 — Settings (Naver Cafe–inspired grouped list, mint palette)
 * 5 groups: Account · Notifications · Preferences · Support · Account actions
 * Free for everyone — NO subscription/paid-tier UI anywhere.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var t = window.C2_I18N.t;
  var esc = C2.esc;
  var st = C2.state;

  function isKo() { return !!(window.C2_I18N && window.C2_I18N.current === 'ko'); }
  function L(en, ko) { return isKo() ? ko : en; }

  function ico(name, size) { return C2.icon(name, size || 18); }
  var CHEV = '<span class="chev" aria-hidden="true">' + ico('chevron-right', 16) + '</span>';

  var ANNOUNCEMENTS = [
    { date: 'Dec 30, 2026', dateKo: '2026년 12월 30일', title: 'Crevia 2.0 beta is live', titleKo: 'Crevia 2.0 베타 오픈', body: 'Email, Google and GitHub sign-in, approval-gated access requests, personal blog setup, the admin console and Contact Support are open.', bodyKo: '이메일·Google·GitHub 로그인, 승인제 이용 신청, 내 블로그 만들기, 관리자 콘솔, 고객센터를 이용할 수 있어요.' },
    { date: 'Dec 30, 2026', dateKo: '2026년 12월 30일', title: 'Free for everyone', titleKo: '모든 회원 무료', body: 'Crevia 2.0 gives every member the same features for free. Ads stay off until review approval, and never as forced video or full-screen ads.', bodyKo: 'Crevia 2.0은 모든 회원이 같은 기능을 무료로 이용할 수 있어요. 광고는 검토 승인 전까지 꺼져 있고, 강제 동영상 광고나 전면 광고는 없어요.' },
    { date: 'Coming next', dateNext: true, title: 'Posts & the unified home feed', titleKo: '다음 소식', body: 'Writing, photos, videos, comments, likes and the shared home feed are coming soon.', bodyKo: '글·사진·동영상 쓰기, 댓글, 좋아요, 통합 홈 피드가 곧 제공될 예정이에요.' }
  ];

  /* --------------------------------------------------------------- helpers */

  function rowIcon(name) {
    return '<span class="srow-ico" aria-hidden="true">' + ico(name, 18) + '</span>';
  }

  function rowLink(panel, label, sub, value, icon) {
    return '<button type="button" class="srow" data-action="settings-open" data-panel="' + panel + '">' +
      (icon ? rowIcon(icon) : '') +
      '<span class="srow-main"><span class="srow-label">' + esc(label) + '</span>' +
      (sub ? '<span class="srow-sub">' + esc(sub) + '</span>' : '') + '</span>' +
      '<span class="srow-side">' + (value ? '<span class="srow-value">' + value + '</span>' : '') + CHEV + '</span></button>';
  }

  function switchBtn(attrs, checked, label) {
    return '<button type="button" role="switch" class="switch" aria-checked="' + (checked ? 'true' : 'false') + '" aria-label="' + esc(label) + '" ' + attrs + '>' +
      '<span class="switch-knob" aria-hidden="true"></span></button>';
  }

  function rowToggle(pref, label, sub, checked, icon) {
    return '<div class="srow srow-toggle">' +
      (icon ? rowIcon(icon) : '') +
      '<span class="srow-main"><span class="srow-label">' + esc(label) + '</span>' + (sub ? '<span class="srow-sub">' + esc(sub) + '</span>' : '') + '</span>' +
      '<span class="srow-side">' + switchBtn('data-action="pref-toggle" data-pref="' + pref + '"', checked, label) + '</span></div>';
  }

  function rowSubToggle(pref, label, sub, checked, icon) {
    return '<div class="srow srow-sub srow-toggle">' +
      '<span class="sub-branch" aria-hidden="true">' + ico('corner-down-right', 16) + '</span>' +
      (icon ? rowIcon(icon) : '') +
      '<span class="srow-main"><span class="srow-label">' + esc(label) + '</span>' + (sub ? '<span class="srow-sub">' + esc(sub) + '</span>' : '') + '</span>' +
      '<span class="srow-side">' + switchBtn('data-action="pref-toggle" data-pref="' + pref + '"', checked, label) + '</span></div>';
  }

  function pushStatus() {
    var supported = (typeof window !== 'undefined') && ('Notification' in window);
    var permission = supported ? window.Notification.permission : 'unsupported';
    var pref = !!st.prefs.push_enabled;
    var effective = supported && permission === 'granted' && pref;
    var label = !supported ? t('settings.push.notSupported', 'Not supported') : permission === 'granted' ? t('settings.push.granted', 'Granted') : permission === 'denied' ? t('settings.push.denied', 'Denied') : t('settings.push.notAsked', 'Not asked yet');
    return { supported: supported, permission: permission, pref: pref, effective: effective, label: label };
  }

  function providerLabel() {
    var u = st.user || {};
    var p = (u.app_metadata && u.app_metadata.provider) || 'email';
    if (p === 'google') return 'Google';
    if (p === 'github') return 'GitHub';
    return t('settings.provider.email', 'Email & password');
  }

  function fontLabel(s) {
    return s === 'small' ? t('settings.font.small') : s === 'large' ? t('settings.font.large') : t('settings.font.default');
  }

  function quietLabel() {
    if (!st.prefs.quiet_hours_enabled) return t('common.off');
    return esc(st.prefs.quiet_hours_start || '22:00') + ' – ' + esc(st.prefs.quiet_hours_end || '07:00');
  }

  /* Country / flag: read-only badge + admin-review request form (NO hide toggle, NO self-edit) */
  function countrySummaryHtml(p, compact) {
    if (!C2.country) return '';
    var badge = C2.country.badge(p, { size: compact ? 'sm' : 'md', showLabel: !compact });
    var chip = C2.country.statusChip(p);
    var updated = p && p.country_updated_at
      ? ' <span class="muted small">' + esc(t('country.settings.updated')) + ' ' + C2.timeHtml(p.country_updated_at, false) + '</span>'
      : '';
    return '<span class="country-current" data-country-current="1">' +
      '<span class="country-current-badge">' + badge + '</span> ' + chip + updated +
    '</span>';
  }

  function countryBlockHtml(p) {
    if (!C2.country) return '';
    var requests = st.countryRequests || [];
    return '<section class="country-panel" data-country-panel="1">' +
      '<div class="country-readonly"><p class="label">' + esc(t('country.settings.current')) + '</p>' + countrySummaryHtml(p) +
        '<p class="help country-basis-note" data-country-basis-note="1">' + esc(t('country.settings.basisNote')) + '</p>' +
        '<p class="help">' + esc(t('country.settings.readonly')) + '</p></div>' +
      '<div class="info-box soft country-privacy-box"><strong>' + esc(t('country.settings.privacyTitle')) + '</strong> ' + esc(t('country.settings.privacyBody')) + '</div>' +
      '<div class="country-requests-block"><h3 class="h4">' + esc(t('country.settings.requestsTitle')) + ' <span class="count-pill">' + requests.length + '</span></h3>' + C2.country.requestsHtml(requests) + '</div>' +
      '<div class="country-request-block"><h3 class="h4">' + esc(t('country.settings.requestTitle')) + '</h3><p class="help">' + esc(t('country.settings.requestSub')) + '</p>' + C2.country.requestFormHtml(p, requests) + '</div>' +
    '</section>';
  }

  /* Language panel — Display Language (UI locale) vs Content Languages
   * (reading / recommendation languages) + honest Auto-Translation future hook. */
  function languagePanelHtml() {
    var curLang = window.C2_I18N.current === 'ko' ? 'ko' : 'en';
    var cl = C2.contentLanguages;
    var content = cl ? cl.current() : ['all'];
    var allOn = content[0] === 'all';
    var langs = cl ? cl.codes() : [];
    var displayRows = window.C2_I18N.locales.map(function (l) {
      var active = window.C2_I18N.active.indexOf(l.code) >= 0;
      if (active) {
        var on = curLang === l.code;
        return '<div class="sheet-row" data-lang-row="' + esc(l.code) + '"><span>' + esc(t(l.key)) + '</span><span class="lang-row-actions">' +
          (on ? C2.badge(t('common.active'), 'ok') : '') +
          '<button type="button" class="btn small' + (on ? '' : ' primary') + '" data-action="set-language" data-lang="' + l.code + '" aria-pressed="' + on + '">' + esc(on ? t('settings.lang.selected', 'Selected') : t('settings.lang.use', 'Use {lang}', { lang: t(l.key) })) + '</button></span></div>';
      }
      return '<div class="sheet-row" data-lang-row="' + esc(l.code) + '"><span>' + esc(t(l.key)) + '</span>' + C2.badge(t('common.comingSoon'), 'neutral') + '</div>';
    }).join('');

    var chips = '<button type="button" class="topic-chip topic-pick content-lang-chip content-lang-all' + (allOn ? ' is-active' : '') + '" data-action="content-lang-all" data-lang="all" aria-pressed="' + allOn + '">' +
        ico('globe', 16) + '<span>' + esc(t('settings.lang.all', 'All Languages')) + '</span></button>' +
      langs.map(function (code) {
        var on = !allOn && content.indexOf(code) >= 0;
        return '<button type="button" class="topic-chip topic-pick content-lang-chip' + (on ? ' is-active' : '') + '" data-action="content-lang-toggle" data-lang="' + esc(code) + '" data-content-lang-chip="' + esc(code) + '" aria-pressed="' + on + '">' + esc(cl ? cl.chipLabel(code) : code) + '</button>';
      }).join('');

    var names = allOn ? '' : content.map(function (c) { return cl.label(c); }).join(', ');
    var summary = allOn
      ? t('settings.lang.allSub', 'Recommended treats every language equally.')
      : t('settings.lang.prioritized', 'Recommended shows these languages first: {list}', { list: names });
    var countLabel = allOn ? '' : (content.length === 1 ? t('settings.lang.selectedOne', '1 language selected') : t('settings.lang.selectedMany', '{n} languages selected', { n: content.length }));

    return '<div class="lang-panel" data-lang-panel="1">' +
      '<section class="lang-section" data-lang-section="display">' +
        '<h3 class="h4 lang-h">' + ico('type', 16) + '<span>' + esc(t('settings.lang.displayTitle', 'Display Language')) + '</span></h3>' +
        '<p class="help">' + esc(t('settings.lang.displaySub')) + '</p>' +
        '<div class="sheet-list lang-display-list">' + displayRows + '</div>' +
        '<p class="help">' + esc(t('settings.lang.activeHelp', 'English and 한국어 are active display languages — switch them in the drawer or right above. More display languages will be added the same way.')) + '</p>' +
      '</section>' +
      '<section class="lang-section" data-lang-section="content">' +
        '<h3 class="h4 lang-h">' + ico('globe', 16) + '<span>' + esc(t('settings.lang.contentTitle', 'Content Languages')) + '</span>' +
          (countLabel ? ' <span class="count-pill" data-content-lang-count="1">' + esc(countLabel) + '</span>' : '') + '</h3>' +
        '<p class="help">' + esc(t('settings.lang.contentSub')) + '</p>' +
        '<div class="content-lang-chips" role="group" aria-label="' + esc(t('settings.lang.contentTitle')) + '" data-content-lang-chips="1">' + chips + '</div>' +
        '<p class="content-lang-summary" data-content-lang-summary="1" data-content-lang-value="' + esc(content.join(',')) + '">' + ico('info', 16) + '<span>' + esc(summary) + '</span></p>' +
      '</section>' +
      '<section class="lang-section" data-lang-section="translation-target">' +
        '<h3 class="h4 lang-h">' + ico('translate', 16) + '<span>' + esc(t('translate.targetTitle', 'Target Translation Language')) + '</span> ' + C2.badge(C2.translate ? C2.translate.label(C2.translate.target()) : '', 'info') + '</h3>' +
        (C2.translate ? C2.translate.targetPanelHtml() : '') +
      '</section>' +
    '</div>';
  }

  function isKoUi() { return !!(window.C2_I18N && window.C2_I18N.current === 'ko'); }
  function translationPanelHtml() {
    if (!C2.translate) return '';
    var target = C2.translate.target();
    return '<div class="tr-settings-panel" data-tr-settings-panel="1">' +
      '<p class="label">' + esc(t('translate.targetTitle', 'Target Translation Language')) + ' <span class="muted small">(' + esc(t('translate.settingsSub', 'Language for translated posts, comments and blog intros (7 languages)')) + ')</span> → <strong>' + esc(C2.translate.optLabel(target)) + '</strong></p>' +
      C2.translate.targetPanelHtml() +
      '<p class="help">' + esc(t('settings.translation.storeHelp', 'Stored separately from the UI Display Language in your account.')) + '</p>' +
    '</div>';
  }

  /* ----------------------------------------------------------------- render */

  C2.views.settings = function () {
    var p = st.profile || {};
    var q = C2.parseRoute().query;
    if (q && q.panel) {
      if (st.settings._qPanel !== q.panel) { st.settings.sheet = q.panel; st.settings.securityMsg = null; st.settings.deleteMsg = null; }
      st.settings._qPanel = q.panel;
      try { history.replaceState(null, '', '#/settings'); } catch (e) { /* ignore */ }
    } else {
      st.settings._qPanel = null;
    }
    var usage = st.usage || {};
    var prefs = st.prefs;
    var theme = C2.currentTheme();
    var push = pushStatus();
    var flashOk = st.supportFlash || null; st.supportFlash = null;
    var quota = usage.quota_bytes || (st.entitlements && st.entitlements.per_account_quota_bytes) || 52428800;
    var used = usage.used_bytes || 0;

    var pushMsg = st.settings.pushMsg ? C2.alertHtml(push.permission === 'denied' || !push.supported ? 'warn' : 'ok', st.settings.pushMsg) : '';

    var quietRow = '<div class="srow srow-sub srow-toggle">' +
      '<span class="sub-branch" aria-hidden="true">' + ico('corner-down-right', 16) + '</span>' +
      rowIcon('moon') +
      '<span class="srow-main"><span class="srow-label">' + esc(t('settings.row.quietHours.label')) + '</span><span class="srow-sub">' + esc(t('settings.row.quietHours.sub')) + '</span></span>' +
      '<span class="srow-side"><span class="srow-value srow-value-mint" id="quiet-hours-value">' + quietLabel() + '</span>' +
      switchBtn('data-action="pref-toggle" data-pref="quiet_hours_enabled"', !!prefs.quiet_hours_enabled, t('settings.quiet.label', 'Quiet hours')) + '</span></div>';
    if (prefs.quiet_hours_enabled) {
      quietRow += '<div class="srow srow-sub2 quiet-times">' +
        '<label class="quiet-field"><span>' + esc(t('settings.quiet.from', 'From')) + '</span><input class="input input-time" type="time" id="quiet-start" value="' + esc(prefs.quiet_hours_start || '22:00') + '" data-change="quiet-time" data-field="quiet_hours_start" aria-label="' + esc(t('settings.quiet.startAria', 'Quiet hours start')) + '"></label>' +
        '<label class="quiet-field"><span>' + esc(t('settings.quiet.to', 'To')) + '</span><input class="input input-time" type="time" id="quiet-end" value="' + esc(prefs.quiet_hours_end || '07:00') + '" data-change="quiet-time" data-field="quiet_hours_end" aria-label="' + esc(t('settings.quiet.endAria', 'Quiet hours end')) + '"></label>' +
        '<span class="help">' + esc(t('settings.quiet.help', 'Quiet hours are saved with your preferences (delivery pauses while they are on).')) + '</span></div>';
    }

    var permAction = '';
    if (push.supported && push.permission === 'default') permAction = '<button type="button" class="link-btn srow-link" data-action="push-request">' + esc(t('settings.quiet.enable', 'Enable')) + ' ' + ico('chevron-right', 16) + '</button>';
    else if (push.supported && push.permission === 'denied') permAction = '<button type="button" class="link-btn srow-link" data-action="push-request">' + esc(t('settings.quiet.retry', 'Retry')) + ' ' + ico('chevron-right', 16) + '</button>';

    var html = '<section class="settings-page">' +
      '<header class="page-head">' +
        '<a class="icon-btn back-btn" href="#/" aria-label="' + esc(t('common.back', 'Back')) + '">' + ico('arrow-left', 18) + '</a>' +
        '<div><h1>' + esc(t('settings.title')) + '</h1><p class="muted">' + esc(t('settings.subtitle')) + '</p></div>' +
      '</header>' +

      // 1 · Account
      '<div class="settings-group card" role="group" aria-labelledby="grp-account">' +
        '<h2 class="group-title" id="grp-account">' + esc(t('settings.group.account')) + '</h2>' +
        rowLink('account-info', t('settings.row.accountInfo.label'), t('settings.row.accountInfo.sub'), esc(p.email || ''), 'user') +
        rowLink('edit-profile', t('settings.row.editProfile.label'), t('settings.row.editProfile.sub'), esc(p.display_name || '—'), 'square-pen') +
        rowLink('security', t('settings.row.security.label'), t('settings.row.security.sub'), esc(providerLabel()), 'lock') +
        rowLink('blog', t('settings.row.blog.label'), t('settings.row.blog.sub'), p.handle ? '»' + esc(p.handle) : '—', 'notebook-pen') +
        rowLink('country', t('settings.row.country.label'), t('settings.row.country.sub'), (C2.country ? C2.country.badge(p, { size: 'sm', showLabel: true }) : ''), 'globe') +
        rowLink('storage', t('settings.row.storage.label'), t('settings.row.storage.sub'), esc(C2.fmtMb(used)) + ' / ' + esc(C2.fmtMb(quota)), 'hard-drive') +
      '</div>' +

      // 2 · Notifications
      '<div class="settings-group card" role="group" aria-labelledby="grp-notifications">' +
        '<h2 class="group-title" id="grp-notifications">' + esc(t('settings.group.notifications')) + '</h2>' +
        rowToggle('notify_comments', t('settings.row.notifyComments.label'), t('settings.row.notifyComments.sub'), !!prefs.notify_comments, 'message-square') +
        rowToggle('notify_likes', t('settings.row.notifyLikes.label'), t('settings.row.notifyLikes.sub'), !!prefs.notify_likes, 'heart') +
        rowToggle('notify_followers', t('settings.row.notifyFollowers.label'), t('settings.row.notifyFollowers.sub'), !!prefs.notify_followers, 'user-plus') +
        '<div class="srow srow-toggle">' +
          rowIcon('bell') +
          '<span class="srow-main"><span class="srow-label">' + esc(t('settings.row.push.label')) + '</span><span class="srow-sub">' + esc(t('settings.row.push.sub')) + '</span></span>' +
          '<span class="srow-side"><span class="srow-value srow-value-mint" id="push-effective">' + (push.effective ? t('common.on') : t('common.off')) + '</span>' +
          switchBtn('data-action="push-toggle" id="push-toggle"', push.effective, t('settings.push.label', 'Push notifications')) + '</span>' +
        '</div>' +
        '<div class="srow srow-sub">' +
          '<span class="sub-branch" aria-hidden="true">' + ico('corner-down-right', 16) + '</span>' +
          rowIcon('shield-check') +
          '<span class="srow-main"><span class="srow-label">' + esc(t('settings.row.pushPermission.label')) + '</span><span class="srow-sub">' + esc(t('settings.row.pushPermission.sub')) + '</span></span>' +
          '<span class="srow-side"><span class="srow-value" id="push-permission">' + esc(push.label) + '</span>' + permAction + '</span>' +
        '</div>' +
        rowSubToggle('push_preview', t('settings.row.pushPreview.label'), t('settings.row.pushPreview.sub'), !!prefs.push_preview, 'eye') +
        quietRow +
        (pushMsg ? '<div class="srow-msg" id="push-msg">' + pushMsg + '</div>' : '<div class="srow-msg" id="push-msg"></div>') +
      '</div>' +

      // 3 · Preferences
      '<div class="settings-group card" role="group" aria-labelledby="grp-preferences">' +
        '<h2 class="group-title" id="grp-preferences">' + esc(t('settings.group.preferences')) + '</h2>' +
        '<div class="srow srow-toggle">' +
          rowIcon('moon') +
          '<span class="srow-main"><span class="srow-label">' + esc(t('settings.row.darkMode.label')) + '</span><span class="srow-sub">' + esc(t('settings.row.darkMode.sub')) + '</span></span>' +
          '<span class="srow-side">' + switchBtn('data-action="theme-toggle" id="settings-dark-toggle"', theme === 'dark', t('settings.row.darkMode.label')) + '</span>' +
        '</div>' +
        rowLink('language', t('settings.row.language.label'), t('settings.row.language.sub'), prefs.language === 'ko' ? '한국어' : 'English', 'languages') +
        rowLink('translation-lang', t('translate.targetTitle', 'Target Translation Language'), t('translate.settingsSub', 'Language for translated posts, comments and blog intros (7 languages)'), esc(C2.translate ? C2.translate.label(C2.translate.target()) : ''), 'translate') +
        rowLink('font-size', t('settings.row.fontSize.label'), t('settings.row.fontSize.sub'), esc(fontLabel(prefs.font_size)), 'type') +
        rowLink('writing', t('settings.row.writing.label'), t('settings.row.writing.sub'), prefs.default_post_view === 'compact' ? t('settings.value.compact', 'Compact') : t('settings.value.card', 'Card'), 'sliders-horizontal') +
        rowToggle('video_autoplay', t('settings.row.autoplay.label'), t('settings.row.autoplay.sub'), !!prefs.video_autoplay, 'play') +
        rowLink('privacy-ads', t('settings.row.privacy.label'), t('settings.row.privacy.sub'), (C2.ads && C2.ads.isLive()) ? t('settings.value.adsLive', 'Ads live') : t('settings.value.adsOff', 'Ads off'), 'megaphone') +
        rowLink('blocked', t('settings.row.blocked.label'), t('settings.row.blocked.sub'), String((st.friends && st.friends.blocked) ? st.friends.blocked.length : 0), 'ban') +
      '</div>' +

      // 3.5 · Data & Privacy (Phase B: export backup + On This Day memories)
      '<div class="settings-group card" role="group" aria-labelledby="grp-data" data-settings-group="data">' +
        '<h2 class="group-title" id="grp-data">' + esc(t('settings.group.data', 'Data & Privacy')) + '</h2>' +
        '<button type="button" class="srow" data-action="settings-open" data-panel="export" data-settings-row="export">' + rowIcon('download') +
          '<span class="srow-main"><span class="srow-label">' + esc(t('export.rowLabel', 'Export my data (Backup)')) + '</span><span class="srow-sub">' + esc(t('export.rowSub', 'JSON · HTML · TXT · ZIP — up to 3 exports per 24 hours')) + '</span></span>' +
          '<span class="srow-side">' + CHEV + '</span></button>' +
        '<div class="srow srow-toggle" data-settings-row="on-this-day">' + rowIcon('history') +
          '<span class="srow-main"><span class="srow-label">' + esc(t('memory.toggleSetting', 'On This Day memories')) + '</span><span class="srow-sub">' + esc(t('memory.toggleSettingSub', 'Show your old posts from this date in the dashboard and My Blog.')) + '</span></span>' +
          '<span class="srow-side"><span class="srow-value srow-value-mint" data-memory-setting-value="1">' + ((p.on_this_day_enabled !== false) ? esc(t('common.on', 'ON')) : esc(t('common.off', 'OFF'))) + '</span>' +
          switchBtn('data-action="memory-toggle" id="memory-toggle"', (p.on_this_day_enabled !== false), t('memory.toggleSetting', 'On This Day memories')) + '</span></div>' +
      '</div>' +

      // 4 · Support
      '<div class="settings-group card" role="group" aria-labelledby="grp-support">' +
        '<h2 class="group-title" id="grp-support">' + esc(t('settings.group.support')) + '</h2>' +
        rowLink('announcements', t('settings.row.announcements.label'), t('settings.row.announcements.sub'), '', 'megaphone') +
        '<button type="button" class="srow" data-action="settings-contact">' + rowIcon('message-circle') + '<span class="srow-main"><span class="srow-label">' + esc(t('settings.row.contact.label')) + '</span><span class="srow-sub">' + esc(t('settings.row.contact.sub')) + '</span></span><span class="srow-side">' + CHEV + '</span></button>' +
        '<button type="button" class="srow" data-action="support-preset" data-cat="bug" data-prefix="' + esc(t('settings.support.bugPrefix', 'Bug: ')) + '">' + rowIcon('bug') + '<span class="srow-main"><span class="srow-label">' + esc(t('settings.row.bug.label')) + '</span><span class="srow-sub">' + esc(t('settings.row.bug.sub')) + '</span></span><span class="srow-side">' + CHEV + '</span></button>' +
        '<button type="button" class="srow" data-action="support-preset" data-cat="feature" data-prefix="' + esc(t('settings.support.featurePrefix', 'Feature request: ')) + '">' + rowIcon('lightbulb') + '<span class="srow-main"><span class="srow-label">' + esc(t('settings.row.feature.label')) + '</span><span class="srow-sub">' + esc(t('settings.row.feature.sub')) + '</span></span><span class="srow-side">' + CHEV + '</span></button>' +
        rowLink('terms', t('settings.row.terms.label'), t('settings.row.terms.sub'), '', 'scroll-text') +
        rowLink('privacy-policy', t('settings.row.privacyPolicy.label'), t('settings.row.privacyPolicy.sub'), '', 'shield-check') +
        rowLink('guidelines', t('settings.row.guidelines.label'), t('settings.row.guidelines.sub'), '', 'users') +
        rowLink('app-info', t('settings.row.appInfo.label'), t('settings.row.appInfo.sub'), 'v' + C2.VERSION, 'info') +
      '</div>' +

      // 5 · Account actions
      '<div class="settings-group card" role="group" aria-labelledby="grp-actions">' +
        '<h2 class="group-title" id="grp-actions">' + esc(t('settings.group.actions')) + '</h2>' +
        '<button type="button" class="srow" data-action="signout">' + rowIcon('log-out') + '<span class="srow-main"><span class="srow-label">' + esc(t('settings.row.logout.label')) + '</span><span class="srow-sub">' + esc(t('settings.row.logout.sub')) + '</span></span><span class="srow-side">' + CHEV + '</span></button>' +
        '<button type="button" class="srow srow-danger" data-action="settings-open" data-panel="delete-account">' + rowIcon('trash-2') + '<span class="srow-main"><span class="srow-label">' + esc(t('settings.row.deleteAccount.label')) + '</span><span class="srow-sub">' + esc(t('settings.row.deleteAccount.sub')) + '</span></span><span class="srow-side">' + CHEV + '</span></button>' +
      '</div>' +

      '<p class="prefs-sync" id="prefs-sync-note" data-sync="' + esc(st.prefsSync) + '">' + esc(st.prefsSync === 'server' ? t('settings.sync.server') : t('settings.sync.local')) + '</p>' +
      '<div class="settings-beta-note">' + esc(t('settings.billingNotice')) + '</div>' +

      C2.supportSectionHtml({ flashOk: flashOk }) +
      sheetHtml() +
    '</section>';

    C2.setMain(html);
  };

  /* ------------------------------------------------------------------ sheets */

  function sheetBody(panel) {
    var p = st.profile || {};
    var usage = st.usage || {};
    var prefs = st.prefs;
    var push = pushStatus();

    switch (panel) {
      case 'account-info':
        return { title: t('settings.account.title', 'Account info'), html:
          '<dl class="kv stacked">' +
            '<div><dt>' + esc(t('settings.account.email', 'Email')) + '</dt><dd>' + esc(p.email || '—') + '</dd></div>' +
            '<div><dt>' + esc(t('settings.account.provider', 'Sign-in provider')) + '</dt><dd>' + esc(providerLabel()) + '</dd></div>' +
            '<div><dt>' + esc(t('settings.account.status', 'Approval status')) + '</dt><dd>' + C2.statusBadge(p.status) + '</dd></div>' +
            '<div><dt>' + esc(t('settings.account.role', 'Role')) + '</dt><dd>' + C2.statusBadge(p.role || 'user') + '</dd></div>' +
            '<div><dt>' + esc(t('settings.account.handle', 'Handle')) + '</dt><dd>' + (p.handle ? '»' + esc(p.handle) : esc(t('settings.account.handleNotSet', 'Not set yet'))) + '</dd></div>' +
            '<div><dt>' + esc(t('country.settings.current')) + '</dt><dd>' + countrySummaryHtml(p) + '</dd></div>' +
            '<div><dt>' + esc(t('settings.account.memberSince', 'Member since')) + '</dt><dd>' + C2.timeHtml(p.created_at, false) + '</dd></div>' +
          '</dl>' +
          '<p class="help">' + esc(t('settings.account.help', 'Your email is only visible to you and admins. Public visitors see your display name, handle, bio, avatar and public country flag.')) + '</p>' +
          countryBlockHtml(p) }; 

      case 'country':
        return { title: t('country.settings.title'), html: countryBlockHtml(p) };

      case 'edit-profile':
        return { title: t('settings.sheet.editProfileTitle', 'Edit profile'), html:
          '<form class="form" data-form="edit-profile" novalidate>' +
            '<div class="avatar-picker"><span class="avatar-preview" id="edit-profile-avatar">' + C2.avatarHtml(p, 'avatar-lg') + '</span>' +
            '<p class="help">' + esc(t('settings.sheet.editProfileNote', 'Your default honeybee avatar is built in (0 bytes of storage). To change it — or upload a custom avatar — open My Blog → Edit Home. You can also paste an https image URL below.')) + '</p></div>' +
            '<label class="field"><span class="label">' + esc(t('settings.sheet.nickname', 'Nickname / display name')) + '</span><input class="input" name="display_name" type="text" maxlength="80" required value="' + esc(p.display_name || '') + '"></label>' +
            '<label class="field"><span class="label">' + esc(t('settings.sheet.bio', 'Bio')) + ' <span class="muted">(500)</span></span><textarea class="input" name="bio" rows="3" maxlength="500">' + esc(p.bio || '') + '</textarea></label>' +
            '<label class="field"><span class="label">' + esc(t('settings.sheet.avatarUrl', 'Avatar URL')) + ' <span class="muted">(https://…)</span></span><input class="input" id="edit-profile-avatar-url" name="avatar_url" type="url" maxlength="500" value="' + esc(p.avatar_url || '') + '" placeholder="https://…" data-input="edit-profile-avatar-url" autocomplete="off" inputmode="url"></label>' +
            '<p class="field-error" id="edit-profile-error" role="alert" hidden></p>' +
            '<div class="btn-row"><button class="btn primary" type="submit">' + esc(t('settings.sheet.saveProfile', 'Save profile')) + '</button><button class="btn" type="button" data-action="sheet-close">' + esc(t('settings.sheet.cancel', 'Cancel')) + '</button></div>' +
          '</form>' +
          '<div class="country-readonly-inline"><p class="label">' + esc(t('country.settings.current')) + '</p>' + countrySummaryHtml(p) +
            '<p class="help">' + esc(t('country.settings.readonly')) + '</p></div>' };

      case 'security':
        return { title: t('settings.security.title', 'Login & security'), html:
          '<dl class="kv stacked">' +
            '<div><dt>' + esc(t('settings.account.provider', 'Sign-in provider')) + '</dt><dd>' + esc(providerLabel()) + '</dd></div>' +
            '<div><dt>' + esc(t('settings.account.email', 'Email')) + '</dt><dd>' + esc(p.email || '—') + '</dd></div>' +
          '</dl>' +
          '<div class="sheet-block"><h3>' + esc(t('settings.security.passwordReset', 'Password reset')) + '</h3><p class="help">' + esc(t('settings.security.passwordResetHelp', 'We email a one-time reset link to {email}. The link returns you here to choose a new password.', { email: p.email || t('settings.account.email', 'Email') })) + '</p>' +
            '<button type="button" class="btn" data-action="send-reset">' + esc(t('settings.security.sendReset', 'Send password reset email')) + '</button>' + (st.settings.securityMsg ? '<div id="security-msg" class="sheet-msg">' + st.settings.securityMsg + '</div>' : '<div id="security-msg" class="sheet-msg"></div>') + '</div>' +
          '<div class="sheet-block"><h3>' + esc(t('settings.security.connected', 'Connected providers')) + '</h3><p class="help">' + esc(t('settings.security.connectedHelp', 'Google and GitHub buttons appear on the sign-in screen when the project has their sign-in configured.')) + '</p></div>' +
          '<div class="sheet-block"><h3>' + esc(t('settings.security.sessions', 'Sessions')) + '</h3><p class="help">' + esc(t('settings.security.sessionsHelp', 'Signing out ends this browser session. Your preferences stay saved to your account.')) + '</p>' +
            '<button type="button" class="btn danger-outline" data-action="signout">' + esc(t('settings.security.signout', 'Sign out of this session')) + '</button></div>' };

      case 'blog':
        if (st.blog) {
          return { title: t('settings.sheet.blogMgmtTitle', 'Blog management'), html:
            '<dl class="kv stacked">' +
              '<div><dt>' + esc(t('settings.sheet.blogTitle', 'Blog title')) + '</dt><dd>' + esc(st.blog.name) + '</dd></div>' +
              '<div><dt>' + esc(t('settings.sheet.handle', 'Handle')) + '</dt><dd>»' + esc(p.handle || '') + '</dd></div>' +
              '<div><dt>' + esc(t('settings.sheet.slug', 'Slug')) + '</dt><dd><code>' + esc(st.blog.slug) + '</code></dd></div>' +
              '<div><dt>' + esc(t('settings.sheet.publicPage', 'Public page')) + '</dt><dd><a href="#/u/' + encodeURIComponent(p.handle || '') + '">#/u/' + esc(p.handle || '') + '</a></dd></div>' +
              '<div><dt>' + esc(t('settings.sheet.visibility', 'Visibility')) + '</dt><dd>' + C2.badge(st.blog.is_public ? t('settings.sheet.public', 'Public') : t('settings.sheet.private', 'Private'), st.blog.is_public ? 'ok' : 'neutral') + '</dd></div>' +
              '<div><dt>' + esc(t('country.settings.current')) + '</dt><dd>' + countrySummaryHtml(p) + '</dd></div>' +
            '</dl>' +
            '<p class="help">' + esc(t('settings.sheet.blogMgmtHelp', 'One personal blog per account — enforced by the database. You can edit the blog name, intro, avatar and cover from My Blog → Edit Home.')) + '</p>' +
            '<div class="btn-row"><a class="btn primary" href="#/u/' + encodeURIComponent(p.handle || '') + '" data-action="sheet-close">' + esc(t('settings.sheet.openPublicBlog', 'Open my public blog')) + '</a>' +
            '<a class="btn" href="#/settings?panel=edit-profile" data-action="sheet-close">' + esc(t('settings.sheet.editProfileBtn', 'Edit profile')) + '</a></div>' +
            countryBlockHtml(p) }; 
        }
        return { title: t('settings.sheet.blogMgmtTitle', 'Blog management'), html:
          '<p class="muted">' + esc(t('settings.sheet.blogNoBlog', 'You don’t have a personal blog yet.')) + '</p>' +
          '<p class="help">' + esc(t('settings.sheet.blogNoBlogHelp', 'One personal blog per account — set up your handle, blog title and avatar in a couple of steps.')) + '</p>' +
          '<div class="btn-row"><button type="button" class="btn primary" data-action="go" data-path="/create-blog">' + esc(t('settings.sheet.setUpBlog', 'Set up my blog')) + '</button></div>' };

      case 'storage': {
        var quota = usage.quota_bytes || (st.entitlements && st.entitlements.per_account_quota_bytes) || 52428800;
        var used = usage.used_bytes || 0;
        var ratio = Math.max(0, Math.min(1, quota ? used / quota : 0));
        var pct = Math.round(ratio * 1000) / 10;
        return { title: t('settings.storage.title', 'Storage management'), html:
          '<div class="meter-block"><div class="meter-labels"><strong>' + esc(C2.fmtBytes(used)) + ' / ' + esc(C2.fmtBytes(quota)) + '</strong><span>' + esc(t('settings.storage.usedPct', '{pct}% used', { pct: pct })) + '</span></div>' +
            '<div class="meter" role="img" aria-label="' + esc(t('settings.storage.meterAria', 'Storage used: {pct}%', { pct: pct })) + '"><span class="meter-fill" style="width:' + Math.min(100, pct) + '%"></span><span class="meter-mark warn" style="left:80%" title="' + esc(t('settings.storage.warnMark', '80% warning')) + '"></span><span class="meter-mark block" style="left:90%" title="' + esc(t('settings.storage.blockMark', '90% upload lock')) + '"></span></div>' +
            '<p class="help">' + esc(t('settings.storage.guardrails', 'Capacity guardrails: a warning at 80% · new uploads lock at 90%.')) + (usage.uploads_locked ? esc(t('settings.storage.lockedByAdmin', ' Uploads are currently locked by an admin.')) : '') + '</p></div>' +
          '<h3 class="h4">' + esc(t('settings.storage.included', 'Included free for every member')) + '</h3>' +
          '<ul class="check-list"><li>' + esc(t('settings.storage.perk1', '50 MB storage quota per account')) + '</li><li>' + esc(t('settings.storage.perk2', '20 MB max video size per file')) + '</li><li>' + esc(t('settings.storage.perk3', 'Light & dark themes')) + '</li><li>' + esc(t('settings.storage.perk4', 'Basic visitor & post analytics')) + '</li></ul>' +
          '<p class="help">' + esc(t('settings.storage.note', 'Attachment uploads are coming soon. Custom avatars are stored securely in your account.')) + '</p>' };
      }

      case 'language':
        return { title: t('settings.row.language.label'), html: languagePanelHtml() };

      case 'translation-lang':
        return { title: t('translate.targetTitle', 'Target Translation Language'), html: translationPanelHtml() };

      case 'font-size':
        return { title: t('settings.font.title', 'Font size'), html:
          '<div class="seg-control" role="group" aria-label="' + esc(t('settings.font.title', 'Font size')) + '">' + ['small', 'default', 'large'].map(function (s) {
            return '<button type="button" class="seg-btn' + (prefs.font_size === s ? ' active' : '') + '" data-action="set-font" data-size="' + s + '" aria-pressed="' + (prefs.font_size === s) + '">' + esc(fontLabel(s)) + '</button>';
          }).join('') + '</div>' +
          '<p class="sample-text">' + esc(t('settings.font.sample', 'Your own little world. — Crevia 2.0 keeps every screen readable at this size.')) + '</p>' +
          '<p class="help">' + esc(t('settings.font.help', 'Font size applies immediately across the app and is saved to this device and your account.')) + '</p>' };

      case 'writing':
        return { title: t('settings.writing.title', 'Writing preferences'), html:
          '<label class="field"><span class="label">' + esc(t('settings.writing.defaultView', 'Default post view')) + '</span>' +
            '<select class="input" data-change="pref-select" data-pref="default_post_view">' +
              '<option value="card"' + (prefs.default_post_view !== 'compact' ? ' selected' : '') + '>' + esc(t('settings.writing.card', 'Card — big cover previews')) + '</option>' +
              '<option value="compact"' + (prefs.default_post_view === 'compact' ? ' selected' : '') + '>' + esc(t('settings.writing.compact', 'Compact — dense list')) + '</option>' +
            '</select><span class="help">' + esc(t('settings.writing.defaultViewHelp', 'Used by the post editor and post lists by default.')) + '</span></label>' +
          '<div class="sheet-row"><span>' + esc(t('settings.writing.autosave', 'Draft autosave')) + '</span>' + switchBtn('data-action="pref-toggle" data-pref="draft_autosave"', !!prefs.draft_autosave, t('settings.writing.autosave', 'Draft autosave')) + '</div>' +
          '<p class="help">' + esc(t('settings.writing.autosaveHelp', 'Drafts are saved automatically while you write.')) + '</p>' +
          '<h3 class="h4">' + esc(t('settings.writing.soonTitle', 'Coming soon')) + '</h3>' +
          '<div class="sheet-list"><div class="sheet-row"><span>' + esc(t('settings.writing.richText', 'Rich-text editor')) + '</span>' + C2.badge(t('common.comingSoon'), 'neutral') + '</div>' +
          '<div class="sheet-row"><span>' + esc(t('settings.writing.markdown', 'Markdown shortcuts')) + '</span>' + C2.badge(t('common.comingSoon'), 'neutral') + '</div>' +
          '<div class="sheet-row"><span>' + esc(t('settings.writing.scheduled', 'Scheduled posts')) + '</span>' + C2.badge(t('common.comingSoon'), 'neutral') + '</div></div>' };

      case 'export':
        return { title: t('export.title', 'Export my data'), html: '<div id="export-panel" data-export-panel="1">' + (C2.exporter ? C2.exporter.panelHtml() : '') + '</div>' };

      case 'privacy-ads':
        return { title: L('Privacy & ads', '개인정보 · 광고'), html:
          '<div class="info-box soft"><strong>' + esc(L('Every member gets the same features for free.', '모든 회원이 같은 기능을 무료로 이용할 수 있어요.')) + '</strong> ' + esc(L('Crevia 2.0 gives every member the same features for free, supported by ads. Ads only appear when they are turned on, and only in a few calm pre-defined slots (home feed inline, below a post). No forced video ads. No interstitials or full-screen ads.', 'Crevia 2.0은 모든 회원이 같은 기능을 무료로 이용할 수 있고 광고로 운영돼요. 광고는 켜졌을 때만 미리 정한 조용한 자리 몇 곳(홈 피드 사이, 글 본문 아래)에 나오고, 강제 동영상 광고나 전면 광고는 없어요.')) + '</div>' +
          '<dl class="kv stacked">' +
            '<div><dt>' + esc(L('Ads status', '광고 상태')) + '</dt><dd>' + (C2.ads.isLive() ? C2.badge(L('Live', '송출 중'), 'ok') : C2.badge(L('Off', '꺼짐'), 'neutral')) + '</dd></div>' +
            '<div><dt>' + esc(L('Personalized ad preferences', '맞춤 광고 설정')) + '</dt><dd>' + C2.badge(t('common.comingSoon'), 'neutral') + '</dd></div>' +
          '</dl>' +
          '<p class="help">' + esc(L('When ad preferences ship, they will live here. Nothing is tracked for advertising.', '맞춤 광고 설정은 나중에 여기에서 바꿀 수 있어요. 지금은 광고를 위한 추적을 하지 않아요.')) + '</p>' };

      case 'blocked':
        return { title: t('settings.row.blocked.label'), html: (C2.friends ? C2.friends.blockedPanelHtml() : '<p class="muted">Unavailable.</p>') };

      case 'announcements':
        return { title: L('Announcements', '공지사항'), html:
          '<div class="announce-list">' + ANNOUNCEMENTS.map(function (a) {
            var dateText = (isKo() && a.dateKo) ? a.dateKo : a.date;
            if (a.dateNext) dateText = t('settings.announce.dateNext', 'Coming next');
            return '<article class="announce"><p class="announce-date">' + esc(dateText) + '</p><h3>' + esc(L(a.title, a.titleKo || a.title)) + '</h3><p class="muted">' + esc(L(a.body, a.bodyKo || a.body)) + '</p></article>';
          }).join('') + '</div>' };

      case 'terms':
        return { title: t('settings.terms.title', 'Terms of Service'), html:
          '<p class="help">' + esc(t('settings.terms.intro', 'Plain-language summary:')) + '</p>' +
          '<ul class="check-list"><li>' + esc(t('settings.terms.b1', 'Crevia 2.0 is an invite-only beta, and every member gets the same features for free.')) + '</li>' +
            '<li>' + esc(t('settings.terms.b2', 'One account per person (up to 3 by shared-network exception) and one personal blog per account.')) + '</li>' +
            '<li>' + esc(t('settings.terms.b3', 'Each account includes 50 MB of storage and videos can be up to 20 MB per file.')) + '</li>' +
            '<li>' + esc(t('settings.terms.b4', 'You keep ownership of what you write. Don’t post illegal, hateful or spam content.')) + '</li>' +
            '<li>' + esc(t('settings.terms.b5', 'Admins may suspend accounts or hide content that breaks the guidelines.')) + '</li>' +
            '<li>' + esc(t('settings.terms.b6', 'The service is provided “as is” during beta; features may change.')) + '</li></ul>' +
          '<p class="help">' + esc(t('settings.terms.footer', 'Full Terms will be published before public launch.')) + '</p>' };

      case 'privacy-policy':
        return { title: t('settings.row.privacyPolicy.label'), html:
          '<p class="help">' + esc(t('settings.privacy.summaryIntro')) + '</p>' +
          '<ul class="check-list country-privacy-list" data-privacy-policy="country">' +
            '<li><strong>' + esc(t('country.privacy.title')) + '</strong></li>' +
            '<li>' + esc(t('country.privacy.b1')) + '</li>' +
            '<li><strong>' + esc(t('country.privacy.b2')) + '</strong></li>' +
            '<li>' + esc(t('country.privacy.b3')) + '</li>' +
            '<li><strong>' + esc(t('country.privacy.b4')) + '</strong></li>' +
            '<li>' + esc(t('country.privacy.b5')) + '</li>' +
            '<li><strong>' + esc(t('country.privacy.b6')) + '</strong></li>' +
          '</ul>' +
          '<ul class="check-list">' +
            '<li>' + esc(t('settings.privacy.ip')) + '</li>' +
            '<li>' + esc(t('settings.privacy.min')) + '</li>' +
            '<li>' + esc(t('settings.privacy.ads')) + '</li>' +
            '<li>' + esc(t('settings.privacy.tickets')) + '</li>' +
            '<li>' + esc(t('settings.privacy.deletion')) + '</li>' +
          '</ul>' +
          '<p class="help">' + esc(t('settings.privacy.fullLater')) + '</p>' };

      case 'guidelines':
        return { title: t('settings.guidelines.title', 'Community Guidelines'), html:
          '<ul class="check-list"><li>' + esc(t('settings.guidelines.b1', 'Be kind — disagreement is fine, harassment is not.')) + '</li>' +
            '<li>' + esc(t('settings.guidelines.b2', 'No spam, scraping, bulk messages or fake engagement.')) + '</li>' +
            '<li>' + esc(t('settings.guidelines.b3', 'Credit sources; don’t repost other people’s work as your own.')) + '</li>' +
            '<li>' + esc(t('settings.guidelines.b4', 'No forced ads, interstitials or deceptive links in your blog.')) + '</li>' +
            '<li>' + esc(t('settings.guidelines.b5', 'Report problems through Contact Support or Bug report — the admin inbox is watched.')) + '</li></ul>' +
          '<p class="help">' + esc(t('settings.guidelines.footer', 'Breaking these may lead to suspension. Suspended members can still Contact Support to appeal.')) + '</p>' };

      case 'app-info':
        return { title: L('App info', '앱 정보'), html:
          '<dl class="kv stacked">' +
            '<div><dt>' + esc(L('App', '앱')) + '</dt><dd>Crevia 2.0 Beta</dd></div>' +
            '<div><dt>' + esc(L('Version', '버전')) + '</dt><dd><code>v' + esc(C2.VERSION) + '</code></dd></div>' +
            '<div><dt>' + esc(L('Plan', '요금제')) + '</dt><dd>' + C2.badge(L('Same features for free', '모든 기능 무료'), 'ok') + '</dd></div>' +
            '<div><dt>' + esc(L('Ads', '광고')) + '</dt><dd>' + (C2.ads.isLive() ? C2.badge(L('Live', '송출 중'), 'ok') : C2.badge(L('Off', '꺼짐'), 'neutral')) + '</dd></div>' +
            '<div><dt>' + esc(L('Repository', '저장소')) + '</dt><dd><a href="https://github.com/prod-dev51/crevia-2" target="_blank" rel="noopener noreferrer">prod-dev51/crevia-2</a></dd></div>' +
          '</dl>' +
          '<p class="help">' + esc(L('Sign-in, approval-gated access, personal blog setup, settings, admin console and Contact Support.', '로그인, 승인제 이용, 내 블로그 만들기, 설정, 관리자 콘솔, 고객센터를 제공해요.')) + '</p>' +
          (C2.pwa && C2.pwa.settingsSectionHtml ? C2.pwa.settingsSectionHtml() : '') };

      case 'delete-account':
        return { title: t('settings.delete.title', 'Delete account'), html:
          (p.role === 'admin'
            ? '<div class="alert alert-warn" role="status">' + esc(t('settings.delete.adminWarn', 'Admin accounts cannot be deleted from Settings. Transfer or remove the admin role manually in the SQL editor first — nothing here wipes an admin account.')) + '</div>'
            : '<div class="alert alert-warn" role="status"><strong>' + esc(t('settings.delete.warnTitle', 'Manual review · grace process.')) + '</strong> ' + esc(t('settings.delete.warnBody', 'Submitting a deletion request does not delete anything immediately. An admin reviews the request, then your profile, blog and content are removed after a short grace period (so a mistaken request can be undone).')) + '</div>' +
              '<p class="help">' + esc(t('settings.delete.recommend', 'We strongly recommend viewing your data first:')) + ' <a href="#/my-blog" data-action="sheet-close">' + esc(t('settings.delete.myBlog', 'My Blog')) + '</a>.</p>') +
          (st.settings.deleteMsg ? '<div class="sheet-msg" id="delete-msg">' + st.settings.deleteMsg + '</div>' : '<div class="sheet-msg" id="delete-msg"></div>') +
          '<div class="btn-row">' +
            (p.role === 'admin' ? '<button type="button" class="btn" data-action="sheet-close">' + esc(t('common.close', 'Close')) + '</button>' : '<button type="button" class="btn danger" data-action="delete-request" id="delete-request-btn">' + esc(t('settings.delete.request', 'Request account deletion')) + '</button><button type="button" class="btn" data-action="sheet-close">' + esc(t('settings.delete.keep', 'Keep my account')) + '</button>') +
          '</div>' };

      default:
        return { title: '', html: '' };
    }
  }

  function sheetHtml() {
    var panel = st.settings.sheet;
    if (!panel) return '';
    var s = sheetBody(panel);
    return '<div class="sheet-backdrop" data-action="sheet-close" aria-hidden="true"></div>' +
      '<section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" data-panel="' + esc(panel) + '">' +
        '<header class="sheet-head"><button type="button" class="icon-btn" data-action="sheet-close" aria-label="' + esc(t('common.back', 'Back')) + '">' + ico('arrow-left', 18) + '</button><h2 id="sheet-title">' + esc(s.title) + '</h2>' +
        '<button type="button" class="icon-btn sheet-x" data-action="sheet-close" aria-label="' + esc(t('common.close', 'Close')) + '">' + ico('x', 18) + '</button></header>' +
        '<div class="sheet-body">' + s.html + '</div>' +
      '</section>';
  }

  /* ----------------------------------------------------------------- actions */

  C2.actions['settings-open'] = async function (el) {
    st.settings.sheet = el.dataset.panel || null;
    st.settings.securityMsg = null; st.settings.deleteMsg = null;
    // Keep Blocked accounts / Muted authors fresh when the sheet opens.
    if (st.settings.sheet === 'blocked' && C2.friends && C2.friends.load) {
      try { await C2.friends.load(); } catch (e) { /* ignore */ }
    }
    if (st.settings.sheet === 'export' && C2.exporter && C2.exporter.loadHistory) {
      try { await C2.exporter.loadHistory(); } catch (e) { /* ignore */ }
    }
    await C2.rerenderKeepScroll();
    var sheet = document.querySelector('.sheet');
    if (sheet) { try { sheet.focus(); } catch (e) { /* ignore */ } }
  };

  C2.actions['sheet-close'] = async function () {
    st.settings.sheet = null;
    await C2.rerenderKeepScroll();
  };

  C2.actions['pref-toggle'] = async function (el) {
    var key = el.dataset.pref;
    var next;
    if (key === 'theme') next = C2.currentTheme() === 'dark' ? 'light' : 'dark';
    else next = !st.prefs[key];
    C2.setPref(key, next);
    await C2.rerenderKeepScroll();
  };

  C2.actions['set-language'] = async function (el) {
    var lang = el.dataset.lang === 'ko' ? 'ko' : 'en';
    C2.setPref('language', lang);
    C2.toast(lang === 'ko' ? '언어: 한국어' : 'Language: English');
    await C2.render();
  };

  /* Content Languages — multi-select saved to profiles.user_preferences.content_languages */
  C2.actions['content-lang-all'] = async function () {
    if (!C2.contentLanguages) return;
    if (C2.contentLanguages.isAll()) return;
    C2.contentLanguages.selectAll();
    C2.toast(t('settings.lang.contentSaved', 'Content languages saved — Recommended will prioritize them.'));
    await C2.rerenderKeepScroll();
  };
  C2.actions['content-lang-toggle'] = async function (el) {
    if (!C2.contentLanguages) return;
    var code = el.dataset.lang;
    if (!C2.contentLanguages.has(code)) return;
    C2.contentLanguages.toggle(code);
    C2.toast(t('settings.lang.contentSaved', 'Content languages saved — Recommended will prioritize them.'));
    await C2.rerenderKeepScroll();
  };

  C2.actions['set-font'] = async function (el) {
    var size = el.dataset.size;
    if (['small', 'default', 'large'].indexOf(size) < 0) return;
    C2.setPref('font_size', size);
    C2.toast(t('settings.font.toast', 'Font size: {size}', { size: fontLabel(size).replace(/<[^>]+>/g, '') }));
    await C2.rerenderKeepScroll();
  };

  C2.actions['pref-select'] = async function (el) {
    C2.setPref(el.dataset.pref, el.value);
    var note = document.getElementById('prefs-sync-note');
    if (note) C2.updatePrefsSyncNote();
  };

  C2.actions['quiet-time'] = async function (el) {
    var field = el.dataset.field;
    if (field === 'quiet_hours_start' || field === 'quiet_hours_end') {
      C2.setPref(field, el.value || (field === 'quiet_hours_start' ? '22:00' : '07:00'));
      var v = document.getElementById('quiet-hours-value');
      if (v) v.textContent = quietLabel();
    }
  };

  C2.actions['push-toggle'] = async function () {
    var cur = pushStatus();
    var box = document.getElementById('push-msg');
    if (st.prefs.push_enabled) {
      C2.setPref('push_enabled', false);
      st.settings.pushMsg = t('settings.push.turnedOff', 'Push notifications turned off.');
      await C2.rerenderKeepScroll();
      return;
    }
    if (!cur.supported) {
      C2.setPref('push_enabled', false);
      st.settings.pushMsg = t('settings.pushUnsupported');
      await C2.rerenderKeepScroll();
      return;
    }
    if (cur.permission === 'denied') {
      C2.setPref('push_enabled', false);
      st.settings.pushMsg = t('settings.pushDenied');
      await C2.rerenderKeepScroll();
      return;
    }
    var perm = cur.permission;
    if (perm === 'default') {
      try { perm = await window.Notification.requestPermission(); } catch (e) { perm = window.Notification.permission; }
    }
    if (perm === 'granted') {
      C2.setPref('push_enabled', true);
      st.settings.pushMsg = t('settings.pushEnabled');
      C2.toast(t('settings.push.turnedOn', 'Push notifications on'));
      try { new window.Notification('Crevia 2.0', { body: t('settings.push.onBody', 'Push notifications are on. Quiet hours and preview settings apply.') }); } catch (e) { /* creation can fail in some browsers */ }
    } else {
      C2.setPref('push_enabled', false);
      st.settings.pushMsg = perm === 'denied' ? t('settings.pushDenied') : t('settings.push.notGranted', 'Permission was not granted — push stays off.');
    }
    await C2.rerenderKeepScroll();
  };

  C2.actions['push-request'] = async function () {
    var cur = pushStatus();
    if (!cur.supported) { st.settings.pushMsg = t('settings.pushUnsupported'); await C2.rerenderKeepScroll(); return; }
    var perm = cur.permission;
    if (perm !== 'denied') {
      try { perm = await window.Notification.requestPermission(); } catch (e) { perm = window.Notification.permission; }
    }
    if (perm === 'granted') {
      C2.setPref('push_enabled', true);
      st.settings.pushMsg = t('settings.pushEnabled');
    } else if (perm === 'denied') {
      C2.setPref('push_enabled', false);
      st.settings.pushMsg = t('settings.pushDenied');
    } else {
      C2.setPref('push_enabled', false);
      st.settings.pushMsg = t('settings.push.notGranted', 'Permission was not granted — push stays off.');
    }
    await C2.rerenderKeepScroll();
  };

  C2.actions['settings-contact'] = async function () {
    st.settings.sheet = null;
    await C2.render();
    C2.actions['goto-support']();
  };

  C2.actions['support-preset'] = async function (el) {
    var cat = el.dataset.cat || 'general';
    var prefix = el.dataset.prefix || '';
    st.settings.sheet = null;
    st.settings.supportPreset = { category: cat, subject: prefix };
    await C2.render();
    C2.actions['goto-support']();
  };

  C2.actions['send-reset'] = async function () {
    var p = st.profile || {};
    var box = document.getElementById('security-msg');
    if (!p.email) { st.settings.securityMsg = C2.alertHtml('warn', t('settings.security.noEmail', 'No email address on this account.')); await C2.rerenderKeepScroll(); return; }
    var res = await st.sb.auth.resetPasswordForEmail(p.email, { redirectTo: C2.buildRedirect('reset-password') });
    if (res.error) st.settings.securityMsg = C2.alertHtml('danger', C2.authErrMsg(res.error.message));
    else st.settings.securityMsg = C2.alertHtml('ok', t('settings.security.resetSent', 'Password reset link sent to {email}. Check your inbox.', { email: p.email }));
    await C2.rerenderKeepScroll();
    if (box) box.scrollIntoView({ block: 'nearest' });
  };

  C2.actions['delete-request'] = async function () {
    var p = st.profile || {};
    var btn = document.getElementById('delete-request-btn');
    if (p.role === 'admin') return;
    if (btn) { btn.disabled = true; btn.textContent = t('settings.delete.sending', 'Sending…'); }
    var subject = t('settings.delete.ticketSubject', 'Account deletion request');
    var message = t('settings.delete.ticketMessage', 'I request deletion of my Crevia 2.0 account (»{handle} / {email}). I understand an admin reviews this request and that a short grace period applies before removal.', { handle: p.handle || '', email: p.email || '' });
    var res = await C2.submitSupportTicket(subject, 'account', message);
    if (btn) { btn.disabled = false; btn.textContent = t('settings.delete.request', 'Request account deletion'); }
    if (res.error) {
      st.settings.deleteMsg = C2.alertHtml('danger', C2.rpcErrMsg(res.error.message));
      await C2.rerenderKeepScroll();
      return;
    }
    await C2.reloadMyTickets();
    st.settings.deleteMsg = C2.alertHtml('ok', t('settings.delete.sent', 'Deletion request sent to the admin inbox. Your account stays active until an admin reviews and processes it (grace process).'));
    C2.toast(t('settings.delete.sentToast', 'Deletion request sent'));
    await C2.rerenderKeepScroll();
  };

  C2.actions['edit-profile-avatar-url'] = function (el) {
    var box = document.getElementById('edit-profile-avatar');
    if (!box) return;
    var p = st.profile || {};
    var v = String(el.value || '').trim();
    var u = C2.strictHttpUrl(v);
    if (v && !u) {
      var err = document.getElementById('edit-profile-error');
      if (err) { err.textContent = t('blog.avatar.urlInvalid', 'Avatar URL must start with https://'); err.hidden = false; }
    } else {
      var err2 = document.getElementById('edit-profile-error');
      if (err2) err2.hidden = true;
    }
    box.innerHTML = C2.avatarHtml({ display_name: p.display_name, default_avatar_key: p.default_avatar_key, avatar_url: u || '' }, 'avatar-lg');
  };

  C2.forms['edit-profile'] = async function (form) {
    var p = st.profile || {};
    var display = String(form.elements.display_name.value || '').trim();
    var bio = String(form.elements.bio.value || '').trim();
    var avatarInput = String(form.elements.avatar_url.value || '').trim();
    var err = document.getElementById('edit-profile-error');
    function fail(m) { if (err) { err.textContent = m; err.hidden = false; } }
    if (display.length < 1 || display.length > 80) return fail(t('settings.sheet.errDisplay', 'Display name must be 1–80 characters.'));
    if (bio.length > 500) return fail(t('settings.sheet.errBio', 'Bio must be 500 characters or fewer.'));
    var avatarUrl = avatarInput ? C2.strictHttpUrl(avatarInput) : null;
    if (avatarInput && !avatarUrl) return fail(t('blog.error.invalid_avatar_url', 'Avatar URL must start with https://'));
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = t('settings.sheet.saving', 'Saving…');
    var res = await st.sb.from('profiles').update({
      display_name: display, bio: bio || null, avatar_url: avatarUrl || null
    }).eq('id', st.user.id).select('id,display_name').single();
    btn.disabled = false; btn.textContent = t('settings.sheet.saveProfile', 'Save profile');
    if (res.error) return fail(C2.rpcErrMsg(res.error.message));
    st.settings.sheet = null;
    C2.toast(t('settings.sheet.profileUpdated', 'Profile updated'));
    await C2.loadContext();
    await C2.rerenderKeepScroll();
  };
})();
