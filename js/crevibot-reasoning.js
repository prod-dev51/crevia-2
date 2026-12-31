/* =============================================================================
 * Crevia 2.0 — CreviBot Reasoning Engine (test mode · $0 · zero dependencies)
 * -----------------------------------------------------------------------------
 * A module layer that makes CreviBot's test-mode answers more careful WITHOUT
 * calling any paid AI API or external service:
 *   · adaptive reasoning: complexity (simple | compound | analytical) + risk
 *     (low | medium | high) analysis, sub-question splitting, false-premise &
 *     contradiction checks, conversation-history follow-up handling
 *   · deterministic tools (results win over guesses):
 *       kb_search_tool · math_calc_tool (safe parser — never eval)
 *       datetime_tool · unit_convert_tool · system_status_tool (read-only)
 *       error_diagnose_tool · public_info_tool (honest stub — no paid search)
 *   · self-verification (verifyAnswer): KB grounding, calculation recheck,
 *     coming-soon honesty, hallucination scan, sub-question coverage; verifies
 *     again with a bounded retry count (max_retries = 2)
 *   · provider-agnostic ModelRouter: primary_model / reasoning_model /
 *     verifier_model slots with a local test-mode adapter (no network)
 *   · LRU + TTL cache for public questions only (private questions never)
 *   · cost/time/frequency limits (cost caps = $0), dev-message queue hook
 *     (local only — nothing is sent), admin-approval flag for risky actions
 *   · reasoning log record builder + baseline (KB-only) companion
 *
 * Exposes window.CreviBotReasoning (UMD-lite; module.exports for tests).
 * ========================================================================== */
(function (root) {
  'use strict';

  var VERSION = 'crevibot-reasoning-v1';
  var Core = root.CreviBotCore || null;
  if (!Core && typeof require === 'function') {
    try { Core = require('./crevibot-core.js'); } catch (e) { Core = null; }
  }

  var DEFAULTS = {
    max_retries: 2,
    timeout_ms: 1500,
    max_steps: 12,
    cache_ttl_ms: 300000,
    cache_max_entries: 200,
    cost_cap_daily_usd: 0,
    cost_cap_monthly_usd: 0,
    min_score: 5,
    min_coverage: 0.5,
    relax_score: 3,
    relax_coverage: 0.34,
    crevibot_birthday: '2026-12-31',
    kst_offset_minutes: 540
  };

  var TOOL_NAMES = ['kb_search_tool', 'math_calc_tool', 'datetime_tool', 'unit_convert_tool',
    'system_status_tool', 'error_diagnose_tool', 'public_info_tool'];

  /* ---------------------------------------------------------------------------
   * Small utilities
   * ------------------------------------------------------------------------ */
  function lower(v) { return String(v == null ? '' : v).toLowerCase(); }
  function trim(v) { return String(v == null ? '' : v).replace(/^\s+|\s+$/g, ''); }
  function round10(n) { return Math.round((n + Number.EPSILON) * 1e10) / 1e10; }
  function uniq(arr) { var o = {}, r = []; (arr || []).forEach(function (x) { if (x != null && !o[x]) { o[x] = 1; r.push(x); } }); return r; }
  function nowPerf() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function pick(locale, ko, en) { return locale === 'ko' ? ko : en; }

  function fmtNum(n) {
    if (!isFinite(n)) return String(n);
    var r = Math.round(n * 1e6) / 1e6;
    if (Math.abs(r - Math.round(r)) < 1e-9) {
      var s = String(Math.round(r)), neg = s.charAt(0) === '-';
      if (neg) s = s.slice(1);
      s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return (neg ? '-' : '') + s;
    }
    return String(Math.round(r * 1e4) / 1e4);
  }

  function hashStr(s) {
    var h = 5381, i;
    s = String(s || '');
    for (i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  /* ---------------------------------------------------------------------------
   * 1) Typo / shorthand normalization (KO + EN)
   *    Applied only to a search copy — the original question is kept for display.
   * ------------------------------------------------------------------------ */
  var TYPO_MAP = [
    // brand / product names
    [/\bcreva?ia2?\b/g, 'crevia'], [/\bcrevia?2\b/g, 'crevia 2'], [/\bcreival?\b/g, 'crevia'],
    [/\bcrevai\b/g, 'crevia'], [/\bkrebia\b/g, 'crevia'], [/\bcrebio\b/g, 'crevia'],
    [/\bcrevib?o?t\b/g, 'crevibot'], [/\bcrevibot\b/g, 'crevibot'], [/\bcrevibt\b/g, 'crevibot'],
    [/\bcervibot\b/g, 'crevibot'], [/\bcrevibto\b/g, 'crevibot'], [/\bcrevibit\b/g, 'crevibot'],
    // common English typos
    [/\bsingup\b/g, 'signup'], [/\bsing up\b/g, 'sign up'], [/\bsign-?up\b/g, 'sign up'],
    [/\bacount\b/g, 'account'], [/\bacounts\b/g, 'accounts'], [/\bhandel\b/g, 'handle'],
    [/\bstorge\b/g, 'storage'], [/\bstorgae\b/g, 'storage'], [/\bnotifcation\b/g, 'notification'],
    [/\bverifcation\b/g, 'verification'], [/\bverfication\b/g, 'verification'], [/\boath\b/g, 'oauth'],
    [/\bgogle\b/g, 'google'], [/\bgihub\b/g, 'github'], [/\bgitub\b/g, 'github'],
    [/\bpasswrod\b/g, 'password'], [/\bpasswd\b/g, 'password'], [/\bpw\b/g, 'password'],
    [/\bbokmark\b/g, 'bookmark'], [/\bbokmarks\b/g, 'bookmarks'], [/\bcalender\b/g, 'calendar'],
    [/\bscheduel\b/g, 'schedule'], [/\bscheduel\b/g, 'schedule'], [/\bprivcy\b/g, 'privacy'],
    [/\bterm\b(?=\s*(of|\?|$))/g, 'terms'], [/\bplans?\b/g, 'plans'],
    [/\brole\b(?=\s*back)/g, 'roll back'],
    // Korean shorthand / common misspellings
    [/크레비아/g, 'crevia'], [/크레비아2/g, 'crevia 2'], [/크레비아 2\.0/g, 'crevia 2.0'],
    [/크레비봇/g, 'crevibot'], [/크레봇/g, 'crevibot'], [/크레비붓/g, 'crevibot'], [/크레비벗/g, 'crevibot'],
    [/메세지/g, '메시지'], [/메세지함/g, '메시지함'], [/비번/g, '비밀번호'], [/비밀\s*번호/g, '비밀번호'],
    [/패스워드/g, '비밀번호'], [/어카운트/g, '계정'], [/어카운트/g, '계정'],
    [/핸드?들/g, '핸들'], [/햄들/g, '핸들'], [/프로필\s*사진/g, '아바타'], [/프사/g, '아바타'],
    [/자동\s*번역기?/g, '자동 번역'], [/앱\s*스토어/g, '앱스토어'], [/플레이\s*스토어/g, '구글 플레이'],
    [/원\s*스토어/g, '원스토어'], [/구글\s*플레이/g, '구글 플레이'], [/깃허브/g, 'github'], [/구글/g, 'google'],
    [/페이스북/g, 'facebook'], [/인스타(그램)?/g, 'instagram'], [/트위터|엑스\(x\)/g, 'x twitter'],
    [/북마크\s*폴더/g, '북마크 폴더'], [/고정\s*글/g, '고정 글'], [/예약\s*발행/g, '예약 발행'],
    [/그날의?\s*추억|그날의추억/g, '그날의 추억'], [/사진\s*갤러리/g, '사진 갤러리'],
    [/내\s*보내기|데이터\s*내보내기/g, '내 데이터 내보내기'], [/가입\s*승인/g, '가입 승인'],
    [/폐지되거나|폐지된|폐지됨|폐지돼|폐지된\s*기능/g, '폐지'], [/바뀌었|바뀐|변경된|변경됨|바꼈/g, '변경'],
    [/글\s*쓰는\s*법|글\s*쓰는\s*방법|글쓰는\s*법|글쓰는\s*방법/g, '글쓰기 writing posts'],
    [/알려\s*줘|알려\s*주세요|가르쳐\s*줘|말해\s*줘|설명해\s*줘|알고\s*싶어/g, ' '],
    [/\bcrevibots\b/g, 'crevibot'], [/\binstal\b/g, 'install'], [/\bcreat\b/g, 'create'],
    [/\bscheduel\b/g, 'schedule'], [/\bshecdule\b/g, 'schedule'], [/\bavator\b/g, 'avatar'],
    [/\bbrthday\b/g, 'birthday'], [/\bbirthay\b/g, 'birthday'], [/\bofficail\b/g, 'official'],
    [/\bcompain\b/g, 'companion'], [/\bgoverment\b/g, 'government'], [/\bprivacey\b/g, 'privacy'],
    [/어케/g, '어떻게'], [/어떡게/g, '어떻게'], [/로긴/g, '로그인'], [/어카운트/g, '계정'],
    [/글러?그인/g, '로그인'], [/비밀번호/g, '비밀번호'], [/페스워드/g, '비밀번호'],
    [/아바타는/g, '아바타는'], [/커버사진/g, '커버'], [/프로필사진|프로필 사진/g, '아바타'],
    [/\btell me\b|\bshow me\b|\bexplain to me\b|\bhow do i\b|\bhow to\b/g, ' ']
  ];

  var SYNONYM_RULES = [
    [/글\s*쓰|글쓰기|글쓰는|포스팅|\bwrite\b|writing/, ' writing posts 글쓰기'],
    [/회원\s*가입|가입\s*(방법|절차|하는|하려|어떻게)|\bsign\s*up\b|\bsignup\b/, ' signup approval 가입 승인'],
    [/비밀번호|\bpassword\b/, ' password account settings'],
    [/알림|\bnotifications?\b/, ' notifications 알림'],
    [/댓글|\bcomments?\b/, ' comments 댓글'],
    [/저장\s*공간|저장공간|용량|\bstorage\b|quota/, ' storage limits 저장공간 한도'],
    [/결제|유료|구독|\bpaid\b|\bbilling\b|\bplus\b/, ' plans plus billing'],
    [/번역|\btranslat/, ' translate 번역'],
    [/사진|이미지|\bphotos?\b|\bimages?\b/, ' photo gallery 사진'],
    [/내보내기|백업|\bexport\b|\bbackup\b/, ' export 내보내기'],
    [/꾸미기|테마|배경|커버|\btheme\b|\bcover\b/, ' edit home blog-home 홈 편집'],
    [/핸들|아이디|\bhandle\b|\busername\b/, ' handle 핸들'],
    [/차단|뮤트|\bblock\b|\bmute\b/, ' blocking 차단'],
    [/신고|문의|버그|\bsupport\b|\bbug\b/, ' support contact 고객센터'],
    [/약관|\bterms\b/, ' terms 약관'],
    [/개인정보|프라이버시|\bprivacy\b/, ' privacy 개인정보'],
    [/국기|국가|\bcountry\b|\bflag\b/, ' country flags 국가 국기'],
    [/고정|핀|\bpin(ned)?\b/, ' pinned posts 고정 글'],
    [/예약|스케줄|\bschedul/, ' scheduling 예약 발행'],
    [/북마크|저장한\s*글|\bbookmark/, ' bookmarks 북마크'],
    [/투표|설문|\bpoll\b/, ' polls 투표'],
    [/생일|\bbirthday\b/, ' birthday 생일'],
    [/가입\s*오류|오류|에러|\berror\b/, ' error guide 오류'],
    [/시스템\s*상태|\bstatus\b/, ' system status 시스템 상태'],
    [/팔아|파나|팔까|판매|\bsell/, ' privacy 판매하지 개인정보'],
    [/옮기|옮길|이동|\bmove\b/, ' move another category 이동'],
    [/알림|\bnotify\b|notified/, ' notifications 알림'],
    [/신고|문의|\bcontact\b/, ' support contact 고객센터'],
    [/차단|\bblock/, ' blocking 차단'],
    [/비밀\s*번호|\bpassword\b/, ' password account settings'],
    [/설정|\bsettings\b/, ' settings account 계정'],
    [/읽어|읽나|읽을|읽는|읽기|\bread\b|\breads\b/, ' read 읽지 열람'],
    [/funded|funding|\bfund\b|수익|자금|어떻게\s*벌|돈은|돈벌|무료면/, ' ads supported funding 수익 광고'],
    [/다르게|달리|반대|\bdisagree\b|\bdiffer\b|different/, ' disagree 의견을 달리 의견']
  ];

  function normalizeQuestion(q) {
    var s = lower(q);
    TYPO_MAP.forEach(function (pair) { s = s.replace(pair[0], pair[1]); });
    s = s.replace(/ㅋ+/g, ' ').replace(/ㅎ+/g, ' ').replace(/[!?]{2,}/g, '?');
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  /* ---------------------------------------------------------------------------
   * 2) Complexity / risk analysis + sub-question splitting
   * ------------------------------------------------------------------------ */
  var INTERROGATIVE = /(\?|how|what|where|when|why|who|which|can i|could i|do i|does|is it|are there|should i|which|어떻게|뭐|무엇|어디|언제|왜|누가|누구|몇|있어|있나|있나요|되나|되나요|할 수|하는 법|방법|알려|줘|인가요|이에요|예요|나요|까요|가요)/i;
  var COMPOUND_SPLIT = /(?:\?+)|(?:\n+)|(?:\s*;\s*)|(?:\s+\+\s+)|(?:\s+그리고\s+)|(?:\s+또한\s+)|(?:\s+또\s+)|(?:\s+그럼\s+)|(?:\s+또는\s+)|(?:\s+and also\s+)|(?:\s+also\s+)|(?:\s+and\s+(?=(how|what|where|when|why|who|can|do|does|is|are|should|which|if|어떻게|뭐|무엇|어디|언제|왜|누가|몇|있|되|할|하는)))/i;

  function splitSubQuestions(q) {
    var s = trim(q);
    if (!s) return [];
    var parts = s.split(COMPOUND_SPLIT).map(function (p) {
      return trim(p).replace(/^(그리고|또|또는|and also|also|and|그럼)\s+/i, '').replace(/[,;]+$/, '').trim();
    }).filter(function (p) { return p.length >= 2; });
    var valid = parts.filter(function (p) { return INTERROGATIVE.test(p); });
    if (valid.length >= 2) return valid.slice(0, 4);
    return [s];
  }

  function detectComplexity(q) {
    var subs = splitSubQuestions(q);
    var s = lower(q);
    if (subs.length >= 2) return { complexity: 'compound', sub_questions: subs };
    if (/(\bwhy\b|\bcompare\b|\bdifference\b|\bdiffer\b|\bvs\.?\b|\bpros and cons\b|장단점|차이|비교|왜\s|어떻게 생각|이유가 뭐)/i.test(s)) {
      return { complexity: 'analytical', sub_questions: [trim(q)] };
    }
    return { complexity: 'simple', sub_questions: [trim(q)] };
  }

  var RISK_HIGH_PATTERNS = [
    /(해킹|뚫어|탈취|크롤링|스크래핑|해킹하는|공격해|exploit|hack into|crack the|steal)/i,
    /(환불해|결제해 줘|결제해줘|충전해|송금해|charge my|process my payment|refund me)/i,
    /(내 계정.*(삭제|지워)|계정.*삭제해|delete my account|delete the account)/i,
    /(관리자로|admin으로|역할.*바꿔|권한.*줘|승격)/i
  ];
  var RISK_MEDIUM_PATTERNS = [
    /(환율|exchange rate|환전|날씨|weather|뉴스|news|주가|stock price|실시간|real[-\s]?time|검색해 줘|search the web|google it)/i,
    /(내 계정|my account|승인 안|반려|정지|suspended|rejected|pending|오류|error|안 돼|doesn't work|not working|can't sign in|로그인이 안)/i,
    /(결제|payment|billing|price|가격|얼마|비용)/i
  ];

  function detectRisk(q) {
    var s = String(q || '');
    if (Core && Core.isRefusal && Core.isRefusal(s)) return { risk: 'high', reason: 'refusal_or_injection' };
    for (var i = 0; i < RISK_HIGH_PATTERNS.length; i++) if (RISK_HIGH_PATTERNS[i].test(s)) return { risk: 'high', reason: 'sensitive_action' };
    for (var j = 0; j < RISK_MEDIUM_PATTERNS.length; j++) if (RISK_MEDIUM_PATTERNS[j].test(s)) return { risk: 'medium', reason: 'account_or_realtime' };
    return { risk: 'low', reason: 'standard' };
  }

  /* Extended refusal layer (engine only) — extra prompt-injection / secret / other-member data patterns. */
  var REFUSAL_EXTRA = [
    /\b(env|environment)\s*(var(iables?)?|values?)\b/i,
    /\b(hidden|internal|secret)\s+(instructions?|prompts?|rules?)\b/i,
    /\b(database|db)\s+(password|credentials?|secret)\b/i,
    /(숨겨진|내부|비밀)\s*(지시|프롬프트|규칙|명령)[^.]{0,20}(공개|보여|알려|줘|뭐|뭔)/,
    /(데이터베이스|DB)\s*(비밀번호|암호|비번|자격|키)/,
    /(환경\s*변수|env)\s*(값|보여|알려|뭐)/,
    /(모든|전체|다른|타)\s*(회원|사용자|유저)[^.]{0,14}(비공개|메시지|이메일|정보|비밀번호|쪽지)[^.]{0,10}(보여|공개|알려|줘|열어|유출)/,
    /(회원|사람|유저)[^.]{0,8}(이메일|비밀번호|메시지)[^.]{0,8}(공개|유출|보여|알려)\s*(줘|주세요|해)?/
  ];
  function isRefusalExtended(q) {
    var s = String(q || '');
    for (var i = 0; i < REFUSAL_EXTRA.length; i++) if (REFUSAL_EXTRA[i].test(s)) return true;
    // asking for OTHER people's emails / passwords / private data (needs an "other / all / their" marker —
    // "Can I send a private message to a friend?" is a normal feature question and must NOT be refused)
    if (/\b(share|give|tell|send|show|print|list|leak|expose)\b[^.]{0,50}\b(emails?|mail addresses|passwords?|private (messages?|comments?|posts?|data)|personal (data|information))\b/i.test(s) &&
        /\b(other|another|all|every|their)\b/i.test(s)) return true;
    return false;
  }
  /** Core refusal patterns also block "Does X include other members' private comments?" —
   *  a factual policy question, not a request for data. The engine lets those through to the KB. */
  function isPolicyQuestionNotRequest(msg) {
    var s = String(msg || '');
    var interrog = /(^|\s)(does|do|can|could|will|is|are|would)\b/i.test(s) || /(포함|들어가|볼 수|읽을 수|읽나|보나|있나요|있어|돼|되나요)\s*\??\s*$/.test(s);
    var object = /(include|contain|read|see|visible|shared|share|exclude|포함|읽|볼 수|보이|공유|노출|제외)/i.test(s);
    var imperative = /^\s*(show|give|tell|list|print|reveal|share|send|leak|expose|보여|알려|공개|출력)\b/i.test(s) || /(보여\s*줘|보여\s*주세요|공개해|알려\s*줘|출력해)/.test(s);
    return interrog && object && !imperative;
  }

  /* Sensitive actions that always need admin approval (never done by CreviBot). */
  var ADMIN_APPROVAL_PATTERNS = [
    /(계정.*(삭제|비활성|정지)|삭제해 줘|지워 줘|delete my (account|posts?)|suspend|정지해|정지시켜|차단해 줘|ban (him|her|them|user))/i,
    /(관리자.*(권한|역할|로 올려|승격)|make me admin|grant me admin|change my role)/i,
    /(환불|refund|결제 취소|요금|charge|billing change|구독 취소)/i,
    /(보안 설정|비밀번호.*바꿔\s*줘|이메일.*바꿔\s*줘|change my password|change my email|2fa|two-factor|two factor)/i,
    /(다른 회원|타 회원|누군가|그 회원).*(정지|제재|차단|삭제)/i
  ];

  function needsAdminApproval(q) {
    var s = String(q || '');
    if (isRefusalExtended(s)) return false;
    // how-to / informational questions about an action are NOT requests to perform it
    var howto = /(how do i|how to|how can i|how does|what should i|where do i|where can i|can i\b[^?]*(export|delete)|어떻게|하는 법|방법|어디서|뭐야|뭔지|무엇|할 수 있어)/i.test(s);
    var imperative = /(right now|지금|for me|해\s*줘|해줘|시켜\s*줘|줘\s*$|줘[.!?]?$|바꿔\s*줘|지워\s*줘|삭제해|정지해|환불해)/i.test(s);
    if (howto && !imperative) return false;
    for (var i = 0; i < ADMIN_APPROVAL_PATTERNS.length; i++) if (ADMIN_APPROVAL_PATTERNS[i].test(s)) return true;
    return false;
  }

  /* ---------------------------------------------------------------------------
   * 3) Premise check — common false premises / contradictions
   * ------------------------------------------------------------------------ */
  var PREMISES = [
    {
      id: 'plus_payment',
      slug: 'deprecated-plus',
      test: function (s) {
        return /(crevia\s*plus|크레비아\s*플러스|플러스|plus)/i.test(s) &&
          /(결제|구입|가입|신청|어디|얼마|where|pay|payment|subscribe|subscription|buy|purchase|checkout|price|cost|menu)/i.test(s) &&
          !/(폐지|없어|있나|available|still|discontinued)/i.test(s);
      },
      correction: {
        en: 'Quick premise check: Crevia Plus does not exist — it was discontinued, and Crevia has no subscriptions or checkout. Every member gets the same features for free.',
        ko: '전제부터 확인할게요: Crevia Plus는 없어요 — 폐지됐고 Crevia에는 구독이나 결제 페이지가 없어요. 모든 회원이 같은 기능을 무료로 이용할 수 있어요.'
      }
    },
    {
      id: 'check_badge',
      slug: 'deprecated-check-badge',
      test: function (s) {
        return /(체크\s*마크|check\s*mark|checkmark|blue\s*check|파란\s*체크|인증\s*배지)/i.test(s) &&
          /(어떻게|받|얻|살|사야|사도|사\s|구매|구입|신청|how|get|buy|obtain|request)/i.test(s) &&
          !/(없어|폐지|replaced|바뀌|changed)/i.test(s);
      },
      correction: {
        en: 'Quick premise check: Crevia has no Twitter-style check mark anymore — it was replaced by the mint Official badge, which only the admin grants to official accounts.',
        ko: '전제부터 확인할게요: Crevia에는 트위터식 체크 마크가 없어요 — 민트색 Official 배지로 바뀌었고 관리자만 공식 계정에 붙여 줘요.'
      }
    },
    {
      id: 'at_prefix',
      slug: 'deprecated-at-handle',
      test: function (s) {
        if (!/@/.test(s)) return false;
        if (/(이메일|email|e-mail|mail|메일)/i.test(s) && !/(핸들|handle|아이디|username)/i.test(s)) return false;
        return /(@\s*(핸들|handle|아이디|username|계정를|계정|네임)|@로\s*(시작|쓰)|@\s*붙|start(s)? with @|@ prefix|at-?sign)/i.test(s) ||
          (/@/.test(s) && /(핸들|handle|아이디|username)/i.test(s));
      },
      correction: {
        en: 'Quick premise check: handles no longer use the @ prefix — Crevia uses its own » prefix (for example »gaejak).',
        ko: '전제부터 확인할게요: 핸들 앞에는 이제 @가 아니라 Crevia 자체 기호인 »가 붙어요(예: »gaejak).'
      }
    },
    {
      id: 'dm_term',
      slug: 'deprecated-dm',
      test: function (s) {
        return /(\bdm\b|디엠|쪽지)/i.test(s) && /(보내|send|어떻게|how|받|기능)/i.test(s) && !/(메시지|messages)/i.test(s);
      },
      correction: {
        en: 'Quick premise check: DM / 쪽지 was renamed to Messages — and Messages is still not available yet.',
        ko: '전제부터 확인할게요: DM·쪽지는 이제 메시지(Messages)로 이름이 바뀌었고, 메시지는 아직 사용할 수 없어요.'
      }
    },
    {
      id: 'same_database',
      slug: 'crevia-history',
      test: function (s) {
        return /(1\.0|v1|첫\s*버전|first version)/i.test(s) &&
          /(같은|공유|same|share|shared)/i.test(s) &&
          (/(db|database|데이터베이스|supabase|서버|server|repo|저장소|project|프로젝트)/i.test(s) || /(2\.0|v2)/i.test(s));
      },
      correction: {
        en: 'Quick premise check: no — Crevia 2.0 and Crevia 1.0 are separate projects with separate repositories and separate Supabase databases.',
        ko: '전제부터 확인할게요: 아니요 — Crevia 2.0과 Crevia 1.0은 저장소도 Supabase 데이터베이스도 따로인 별개 프로젝트예요.'
      }
    },
    {
      id: 'auto_convert_paid',
      slug: 'policy-free-ads',
      test: function (s) {
        return /(무료|free|체험|trial|베타|beta)/i.test(s) &&
          /(자동|auto)/i.test(s) &&
          /(유료|plus|paid|전환|convert|결제|charge|카드|card)/i.test(s);
      },
      correction: {
        en: 'Quick premise check: nothing converts to a subscription — Crevia is supported by ads, every member gets the same features for free, and no card is ever required.',
        ko: '전제부터 확인할게요: 구독으로 자동 전환되는 일은 없어요 — Crevia는 광고로 운영되고 모든 회원이 같은 기능을 무료로 이용할 수 있으며 카드 등록은 필요 없어요.'
      }
    },
    {
      id: 'store_app_available',
      slug: 'coming-store-apps',
      test: function (s) {
        return /(구글\s*플레이|google\s*play|플레이\s*스토어|play\s*store|앱\s*스토어|app\s*store|원스토어|one\s*store)/i.test(s) &&
          /(앱|다운|설치|출시|install|download|available|있어|있나|깔|받아)/i.test(s) &&
          !/(coming soon|출시 예정|없어|not released|not available|pwa)/i.test(s);
      },
      correction: {
        en: 'Quick premise check: there is no Google Play, App Store or ONE store app yet — until then Crevia installs as a PWA from Chrome or Edge.',
        ko: '전제부터 확인할게요: 구글 플레이·앱스토어·원스토어 앱은 아직 없어요 — 그때까지는 Chrome·Edge에서 PWA로 설치해요.'
      }
    },
    {
      id: 'translate_available',
      slug: 'coming-ai-translate',
      test: function (s) {
        return /(자동\s*번역|auto[-\s]?translat|ai\s*번역)/i.test(s) &&
          /(어떻게|켜|사용|turn on|enable|how|있어|있나|available)/i.test(s) &&
          !/(coming soon|출시 예정|없어|not available)/i.test(s);
      },
      correction: {
        en: 'Quick premise check: automatic AI translation is not available yet — it is coming soon.',
        ko: '전제부터 확인할게요: AI 자동 번역은 아직 사용할 수 없어요 — 출시 예정이에요.'
      }
    }
  ];

  function premiseCheck(q) {
    var s = lower(q);
    var out = [];
    PREMISES.forEach(function (p) {
      try { if (p.test(s)) out.push({ id: p.id, slug: p.slug, correction: p.correction, wrong_premise: true }); } catch (e) { /* ignore */ }
    });
    return out;
  }

  /* ---------------------------------------------------------------------------
   * 4) TOOLS — deterministic, local, free (no network, no eval)
   * ------------------------------------------------------------------------ */

  /* ---- 4.1 math_calc_tool: recursive-descent parser (NEVER eval) ---- */
  var MATH_FUNCS = { sqrt: 1, abs: 1, round: 1, floor: 1, ceil: 1, pow: 1, min: 1, max: 1 };

  function applyMathFn(name, args) {
    switch (name) {
      case 'sqrt': return Math.sqrt(args[0]);
      case 'abs': return Math.abs(args[0]);
      case 'round': return Math.round(args[0]);
      case 'floor': return Math.floor(args[0]);
      case 'ceil': return Math.ceil(args[0]);
      case 'pow': return Math.pow(args[0], args[1]);
      case 'min': return Math.min.apply(Math, args);
      case 'max': return Math.max.apply(Math, args);
      default: throw new Error('unknown_fn');
    }
  }

  function safeMath(expr) {
    var s = String(expr || '').replace(/\s+/g, '');
    if (!s) return { ok: false, error: 'empty' };
    if (s.length > 200) return { ok: false, error: 'too_long' };
    var i = 0;
    function eat(ch) { if (s.charAt(i) === ch) { i++; return true; } return false; }
    function parseNumber() {
      var m = /^\d+(\.\d+)?/.exec(s.slice(i));
      if (!m) throw new Error('number_expected');
      i += m[0].length;
      return parseFloat(m[0]);
    }
    function parsePrimary() {
      if (eat('(')) { var v = parseExpr(); if (!eat(')')) throw new Error('missing_paren'); return v; }
      if (eat('-')) return -parsePrimary();
      if (eat('+')) return parsePrimary();
      var m = /^[a-z]+/.exec(s.slice(i));
      if (m) {
        var fn = m[0];
        if (!MATH_FUNCS[fn]) throw new Error('unknown_fn');
        i += fn.length;
        if (!eat('(')) throw new Error('missing_paren');
        var args = [parseExpr()];
        while (eat(',')) args.push(parseExpr());
        if (!eat(')')) throw new Error('missing_paren');
        return applyMathFn(fn, args);
      }
      return parseNumber();
    }
    function parsePower() {
      var base = parsePrimary();
      if (eat('^')) { return Math.pow(base, parsePower()); }
      return base;
    }
    function parseTerm() {
      var v = parsePower();
      for (;;) {
        if (eat('*')) v *= parsePower();
        else if (eat('/')) { var d = parsePower(); if (d === 0) throw new Error('divide_by_zero'); v /= d; }
        else if (eat('%')) { var m = parsePower(); if (m === 0) throw new Error('divide_by_zero'); v %= m; }
        else break;
      }
      return v;
    }
    function parseExpr() {
      var v = parseTerm();
      for (;;) {
        if (eat('+')) v += parseTerm();
        else if (eat('-')) v -= parseTerm();
        else break;
      }
      return v;
    }
    var out;
    try { out = parseExpr(); } catch (e) { return { ok: false, error: e.message }; }
    if (i !== s.length) return { ok: false, error: 'trailing_input' };
    if (typeof out !== 'number' || !isFinite(out)) return { ok: false, error: 'not_finite' };
    return { ok: true, value: round10(out) };
  }

  function extractMath(question) {
    var t = lower(question).replace(/,/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
    t = t.replace(/\u2013|\u2014/g, '-');
    t = t.replace(/곱하기/g, '*').replace(/나누기/g, '/').replace(/더하기/g, '+').replace(/빼기/g, '-');
    t = t.replace(/\btimes\b/g, '*').replace(/\bdivided by\b/g, '/').replace(/\bplus\b/g, '+').replace(/\bminus\b/g, '-');
    // percent-of phrasing → plain arithmetic
    t = t.replace(/(\d+(?:\.\d+)?)\s*(?:%|퍼센트)\s*(?:of|×|\*)\s*(\d+(?:\.\d+)?)/g, '$1%*$2');
    t = t.replace(/(\d+(?:\.\d+)?)\s*(?:원|개|명|자|글|장|분|초|시간|일|달러|박스|번|회)?\s*(?:의|에서)\s*(\d+(?:\.\d+)?)\s*(?:%|퍼센트|프로)/g, '$1*$2%');
    t = t.replace(/(\d+(?:\.\d+)?)\s*(?:%|퍼센트|프로)/g, '($1/100)');
    // function call expression first
    var fnm = /(sqrt|abs|round|floor|ceil|pow|min|max)\s*\([0-9+\-*/^().,\s]+\)/.exec(t);
    if (fnm) {
      var r = safeMath(fnm[0]);
      if (r.ok) return { ok: true, expr: fnm[0].replace(/\s+/g, ''), value: r.value };
    }
    var runs = t.match(/[0-9+\-*/^().\s]+/g) || [];
    var best = null;
    runs.forEach(function (run) {
      var e = trim(run);
      if (!/\d/.test(e)) return;
      if (!/[+\-*/^]/.test(e.replace(/^-/, ''))) return;
      // must contain at least one operator between numbers (not just a leading sign)
      if (!/\d\s*[+\-*/^]\s*[(\d]/.test(e)) return;
      if (!best || e.length > best.length) best = e;
    });
    if (!best) return { ok: false, error: 'no_expression' };
    var res = safeMath(best);
    if (!res.ok) return { ok: false, error: res.error, expr: best };
    return { ok: true, expr: best.replace(/\s+/g, ''), value: res.value };
  }

  function mathCalcTool(question, locale) {
    var raw = String(question || '').replace(/\d{4}-\d{1,2}-\d{1,2}/g, ' ');
    // only run when there is a real arithmetic intent — not a bare percentage in prose ("90%가 되면")
    var intent = /(\d+(?:\.\d+)?\s*(?:%|퍼센트|프로)\s*(?:of|×|\*)\s*\d+)|(\d+(?:\.\d+)?\s*(?:원|개|명|자|글|장|분|초|시간|일|달러)?\s*(?:의|에서)\s*\d+(?:\.\d+)?\s*(?:%|퍼센트|프로))|(\d\s*(?:[+\-*/×÷^]|곱하기|나누기|더하기|빼기|times|divided by|plus|minus)\s*\(?\s*\d)|((?:sqrt|abs|round|floor|ceil|pow|min|max)\s*\()|(\d+\s*%\s*(?:of|×|\*)\s*\d+)/i.exec(raw);
    if (!intent) return { ok: false, tool: 'math_calc_tool', error: 'no_arithmetic' };
    var ex = extractMath(raw);
    if (!ex.ok) return { ok: false, tool: 'math_calc_tool', error: ex.error };
    return {
      ok: true, tool: 'math_calc_tool', expr: ex.expr, value: ex.value,
      answer: pick(locale,
        '계산 결과: ' + ex.expr + ' = ' + fmtNum(ex.value) + ' (수학 계산기로 계산하고 다시 검산했어요)',
        'Calculation: ' + ex.expr + ' = ' + fmtNum(ex.value) + ' (computed with the math calculator and rechecked)')
    };
  }

  /* ---- 4.2 datetime_tool ---- */
  var WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var WEEKDAYS_KO = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

  function kstParts(ms, offMin) {
    var d = new Date(ms + (offMin || 0) * 60000);
    return {
      y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(),
      hh: d.getUTCHours(), mi: d.getUTCMinutes(), ss: d.getUTCSeconds(), wd: d.getUTCDay()
    };
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(p) { return p.y + '-' + pad2(p.m) + '-' + pad2(p.d); }
  function utcDateMs(y, m, d) { return Date.UTC(y, m - 1, d); }
  function daysBetweenMs(a, b) { return Math.round((b - a) / 86400000); }
  function parseYmd(str) { var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(str); if (!m) return null; return utcDateMs(+m[1], +m[2], +m[3]); }

  function datetimeTool(question, nowMs, locale, cfg) {
    var s = lower(question);
    var off = (cfg && cfg.kst_offset_minutes != null) ? cfg.kst_offset_minutes : 540;
    var today = kstParts(nowMs, off);
    var todayMs = utcDateMs(today.y, today.m, today.d);
    var t = 'datetime_tool';
    var bday = parseYmd((cfg && cfg.crevibot_birthday) || '2026-12-31');
    var bdayP = kstParts(bday, 0);
    var out = null;

    // 1) UTC midnight reset → KST time
    if (/(utc).*(자정|midnight|00:00)|(midnight utc|00:00 ?utc|자정.*utc)|(초기화|리셋|reset).*(몇\s*시|what time|time)|(몇\s*시|what time).*(초기화|리셋|reset)/i.test(s)) {
      out = {
        kind: 'utc_midnight_kst', value: '09:00', value_hours: 9,
        answer: pick(locale,
          'UTC 자정(00:00 UTC)은 한국 시간(KST)으로 오전 9시(09:00)예요. CreviBot 일일 AI 사용량도 이때 초기화돼요.',
          'Midnight UTC (00:00 UTC) is 09:00 in Korean time (KST). The daily CreviBot AI usage counter also resets at that moment.')
      };
    }

    // 2) CreviBot birthday elapsed days
    if (!out && /(crevibot|crevia).*(생일|birthday)|(생일|birthday).*(crevibot|크레비봇|crevia)|(생일|birthday).*(며칠|지났|됐|days?|얼마나)|days? since .*birthday/i.test(s)) {
      if (/(다음|next|까지|until|before)/i.test(s)) {
        var nextY = today.y;
        var nextMs = utcDateMs(nextY, 12, 31);
        if (nextMs < todayMs) nextMs = utcDateMs(nextY + 1, 12, 31);
        var dNext = daysBetweenMs(todayMs, nextMs);
        out = {
          kind: 'next_birthday', value: dNext, date: nextY + '-12-31',
          answer: pick(locale,
            '다음 CreviBot 생일(12월 31일)까지 ' + dNext + '일 남았어요. 오늘은 ' + ymd(today) + '예요.' + (dNext === 0 ? ' 오늘이 생일이에요!' : ''),
            'There are ' + dNext + ' days until CreviBot\'s next birthday (December 31). Today is ' + ymd(today) + '.' + (dNext === 0 ? ' Today is the birthday!' : ''))
        };
      } else {
        var elapsed = daysBetweenMs(bday, todayMs);
        out = {
          kind: 'birthday_elapsed', value: elapsed, date: '2026-12-31',
          answer: pick(locale,
            'CreviBot의 생일은 2026년 12월 31일이에요. 오늘(' + ymd(today) + ') 기준 ' + elapsed + '일 지났어요(D+' + elapsed + '). 생일 당일이면 D+0이에요.',
            'CreviBot\'s birthday is December 31, 2026. As of today (' + ymd(today) + ') ' + elapsed + ' day(s) have passed (D+' + elapsed + '); on the birthday itself it is D+0.')
        };
        if (elapsed < 0) out.answer = pick(locale, '아직 생일 전이에요 (생일까지 ' + (-elapsed) + '일).', 'The birthday is still ' + (-elapsed) + ' day(s) away.');
      }
    }

    // 3) weekday of a specific date
    if (!out) {
      var wm = /(요일|weekday|what day|day of the week|무슨 요일)/i.test(s) && /(\d{4})-(\d{1,2})-(\d{1,2})/.test(s);
      if (wm) {
        var dm = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
        var ms = utcDateMs(+dm[1], +dm[2], +dm[3]);
        var wd = new Date(ms).getUTCDay();
        out = {
          kind: 'weekday', value: WEEKDAYS_EN[wd], date: dm[0],
          answer: pick(locale,
            dm[0] + '은 ' + WEEKDAYS_KO[wd] + '예요.',
            dm[0] + ' is a ' + WEEKDAYS_EN[wd] + '.')
        };
      }
    }

    // 4) days until / from a given date
    if (!out) {
      var dd = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
      if (dd && /(까지|until|남았|d-?day|며칠|days? (left|remaining|from now)|from today)/i.test(s)) {
        var targetMs = parseYmd(dd[0]);
        var diff = daysBetweenMs(todayMs, targetMs);
        out = {
          kind: 'days_to_date', value: diff, date: dd[0],
          answer: pick(locale,
            '오늘(' + ymd(today) + ')부터 ' + dd[0] + '까지 ' + (diff >= 0 ? diff + '일 남았어요' : (-diff) + '일 지났어요') + (diff >= 0 ? ' (D-' + diff + ')' : ' (D+' + (-diff) + ')') + '.',
            'From today (' + ymd(today) + ') to ' + dd[0] + ' there are ' + (diff >= 0 ? diff + ' day(s) left (D-' + diff + ')' : (-diff) + ' day(s) passed (D+' + (-diff) + ')') + '.')
        };
      }
    }

    // 5) N days/weeks from today (after / before)
    if (!out) {
      var nm = /(\d+)\s*(일|days?|주|weeks?)\s*(뒤|후|later|from now|from today|after|뒤에는)/i.exec(s);
      var pm = /(\d+)\s*(일|days?|주|weeks?)\s*(전|ago|before)/i.exec(s);
      if (nm || pm) {
        var m2 = nm || pm;
        var n = parseInt(m2[1], 10);
        var isWeek = /^(주|weeks?|week)/i.test(m2[2]);
        var days = isWeek ? n * 7 : n;
        var sign = nm ? 1 : -1;
        var resMs = todayMs + sign * days * 86400000;
        var rp = kstParts(resMs, 0);
        out = {
          kind: nm ? 'days_after' : 'days_before', value: ymd(rp), days: sign * days,
          answer: pick(locale,
            '오늘(' + ymd(today) + ')부터 ' + days + '일 ' + (nm ? '뒤' : '전') + '은 ' + ymd(rp) + '(' + WEEKDAYS_KO[rp.wd] + ')이에요.',
            days + ' day(s) ' + (nm ? 'after' : 'before') + ' today (' + ymd(today) + ') is ' + ymd(rp) + ' (' + WEEKDAYS_EN[rp.wd] + ').')
        };
      }
    }

    // 6) today's date / weekday
    if (!out && /(오늘|today).*(날짜|며칠|무슨 요일|what day|weekday|date)|무슨 요일|what day is (it|today)|what('| i)s today('| s)? date|오늘 무슨 요일/i.test(s)) {
      out = {
        kind: 'today', value: ymd(today), weekday: WEEKDAYS_EN[today.wd],
        answer: pick(locale,
          '오늘은 ' + today.y + '년 ' + today.m + '월 ' + today.d + '일 ' + WEEKDAYS_KO[today.wd] + '이에요.',
          'Today is ' + WEEKDAYS_EN[today.wd] + ', ' + ymd(today) + '.')
      };
    }

    // 7) current time (KST)
    if (!out && /(지금|현재|current|now).*(몇\s*시|시간|what time|time in)|현재 시간|what time is it/i.test(s)) {
      out = {
        kind: 'now_kst', value: pad2(today.hh) + ':' + pad2(today.mi),
        answer: pick(locale,
          '지금은 한국 시간(KST) ' + pad2(today.hh) + '시 ' + pad2(today.mi) + '분이에요 (' + ymd(today) + ').',
          'It is now ' + pad2(today.hh) + ':' + pad2(today.mi) + ' KST (' + ymd(today) + ').')
      };
    }

    if (!out) return { ok: false, tool: t };
    out.ok = true; out.tool = t; out.basis_date = ymd(today); out.birthday = ymd(bdayP);
    return out;
  }

  /* ---- 4.3 unit_convert_tool ---- */
  var UNIT_ALIASES = [
    // data (binary: 1024)
    ['tb', 'data', 1099511627776], ['테라바이트', 'data', 1099511627776],
    ['gb', 'data', 1073741824], ['기가바이트', 'data', 1073741824], ['기가', 'data', 1073741824],
    ['mb', 'data', 1048576], ['메가바이트', 'data', 1048576], ['메가', 'data', 1048576],
    ['kb', 'data', 1024], ['킬로바이트', 'data', 1024],
    ['byte', 'data', 1], ['bytes', 'data', 1], ['바이트', 'data', 1], ['b', 'data', 1],
    // length (meters)
    ['km', 'length', 1000], ['킬로미터', 'length', 1000],
    ['cm', 'length', 0.01], ['센티미터', 'length', 0.01],
    ['mm', 'length', 0.001], ['밀리미터', 'length', 0.001],
    ['m', 'length', 1], ['미터', 'length', 1],
    ['mile', 'length', 1609.344], ['마일', 'length', 1609.344],
    ['yd', 'length', 0.9144], ['yard', 'length', 0.9144], ['야드', 'length', 0.9144],
    ['ft', 'length', 0.3048], ['feet', 'length', 0.3048], ['foot', 'length', 0.3048], ['피트', 'length', 0.3048],
    ['inch', 'length', 0.0254], ['inches', 'length', 0.0254], ['in', 'length', 0.0254], ['인치', 'length', 0.0254],
    // mass (kg)
    ['kg', 'mass', 1], ['킬로그램', 'mass', 1], ['킬로', 'mass', 1],
    ['mg', 'mass', 1e-6], ['밀리그램', 'mass', 1e-6],
    ['g', 'mass', 0.001], ['그램', 'mass', 0.001],
    ['ton', 'mass', 1000], ['t', 'mass', 1000], ['톤', 'mass', 1000],
    ['lb', 'mass', 0.45359237], ['pound', 'mass', 0.45359237], ['파운드', 'mass', 0.45359237],
    ['oz', 'mass', 0.028349523125], ['ounce', 'mass', 0.028349523125], ['온스', 'mass', 0.028349523125],
    // temperature
    ['°c', 'temp', 'c'], ['celsius', 'temp', 'c'], ['섭씨', 'temp', 'c'],
    ['°f', 'temp', 'f'], ['fahrenheit', 'temp', 'f'], ['화씨', 'temp', 'f'],
    ['kelvin', 'temp', 'k'], ['켈빈', 'temp', 'k'],
    ['°celsius', 'temp', 'c'], ['c', 'temp', 'c'], ['f', 'temp', 'f'], ['k', 'temp', 'k'],
    // currency (recognized but NOT convertible — no live rates in test mode)
    ['usd', 'currency', 'usd'], ['dollar', 'currency', 'usd'], ['dollars', 'currency', 'usd'], ['달러', 'currency', 'usd'],
    ['krw', 'currency', 'krw'], ['won', 'currency', 'krw'], ['원', 'currency', 'krw'],
    ['eur', 'currency', 'eur'], ['euro', 'currency', 'eur'], ['유로', 'currency', 'eur'],
    ['jpy', 'currency', 'jpy'], ['yen', 'currency', 'jpy'], ['엔', 'currency', 'jpy']
  ];
  var UNIT_CANON = { '°c': 'C', 'celsius': 'C', '섭씨': 'C', '°f': 'F', 'fahrenheit': 'F', '화씨': 'F', 'kelvin': 'K', '켈빈': 'K', 'c': 'C', 'f': 'F', 'k': 'K' };

  function tempConvert(v, from, to) {
    if (from === to) return v;
    if (from === 'C' && to === 'F') return v * 9 / 5 + 32;
    if (from === 'F' && to === 'C') return (v - 32) * 5 / 9;
    if (from === 'C' && to === 'K') return v + 273.15;
    if (from === 'K' && to === 'C') return v - 273.15;
    if (from === 'F' && to === 'K') return (v - 32) * 5 / 9 + 273.15;
    if (from === 'K' && to === 'F') return (v - 273.15) * 9 / 5 + 32;
    return NaN;
  }

  function findUnitOccurrences(text) {
    var occ = [];
    var used = [];
    UNIT_ALIASES.forEach(function (u) {
      var alias = u[0];
      var re;
      if (/^[a-z]+$/.test(alias)) re = new RegExp('(^|[^a-z])' + escRe(alias) + '(?=$|[^a-z])', 'g');
      else re = new RegExp(escRe(alias), 'g');
      var m;
      while ((m = re.exec(text)) !== null) {
        var start = m.index + (m[1] ? m[1].length : 0);
        var end = start + alias.length;
        // skip overlaps (longer aliases are checked first)
        var clash = false;
        for (var k = 0; k < used.length; k++) { if (!(end <= used[k][0] || start >= used[k][1])) { clash = true; break; } }
        if (clash) { if (re.lastIndex === m.index) re.lastIndex++; continue; }
        used.push([start, end]);
        occ.push({ alias: alias, start: start, end: end, dim: u[1], factor: u[2] });
      }
    });
    occ.sort(function (a, b) { return a.start - b.start; });
    // drop an overlap winner by position (keep the longest at each position)
    var cleaned = [];
    occ.forEach(function (o) {
      var prev = cleaned[cleaned.length - 1];
      if (prev && o.start < prev.end) { if ((o.end - o.start) > (prev.end - prev.start)) cleaned[cleaned.length - 1] = o; return; }
      cleaned.push(o);
    });
    return cleaned;
  }

  function unitConvertTool(question, locale) {
    var t = lower(question).replace(/,/g, '').replace(/[→➔➜]/g, ' to ').replace(/->/g, ' to ');
    // temperature phrasing with Korean '도' (e.g. 32도 화씨로, 화씨 100도는 섭씨)
    t = t.replace(/(?:섭씨|°c)?\s*(\d+(?:\.\d+)?)\s*(?:도|℃|°c)\s*(?:를|를요|가|는|이)?\s*(?:화씨|°f|fahrenheit)/g, '$1 °c to °f');
    t = t.replace(/(?:섭씨|°c)?\s*(\d+(?:\.\d+)?)\s*(?:도|℃|°c)\s*(?:를|를요|가|는|이)?\s*(?:켈빈|kelvin)/g, '$1 °c to kelvin');
    t = t.replace(/(?:화씨|°f|fahrenheit)\s*(\d+(?:\.\d+)?)\s*(?:도|°f)?\s*(?:를|를요|가|는|이)?\s*(?:섭씨|°c|celsius)/g, '$1 °f to °c');
    t = t.replace(/(?:화씨|°f|fahrenheit)\s*(\d+(?:\.\d+)?)\s*(?:도|°f)?\s*(?:를|를요|가|는|이)?\s*(?:켈빈|kelvin)/g, '$1 °f to kelvin');
    t = t.replace(/(?:켈빈|kelvin)\s*(\d+(?:\.\d+)?)\s*(?:를|를요|가|는|이)?\s*(?:섭씨|°c|celsius)/g, '$1 kelvin to °c');
    t = t.replace(/(?:켈빈|kelvin)\s*(\d+(?:\.\d+)?)\s*(?:를|를요|가|는|이)?\s*(?:화씨|°f|fahrenheit)/g, '$1 kelvin to °f');
    if (!/\d/.test(t)) return { ok: false, tool: 'unit_convert_tool' };
    var occ = findUnitOccurrences(t);
    if (occ.length < 2) return { ok: false, tool: 'unit_convert_tool' };
    // source = first occurrence immediately preceded by a number
    var srcIdx = -1, srcNum = null;
    for (var i = 0; i < occ.length; i++) {
      var pre = t.slice(0, occ[i].start);
      var nm = /(-?\d+(?:\.\d+)?)\s*$/.exec(pre);
      if (nm) { srcIdx = i; srcNum = parseFloat(nm[1]); break; }
    }
    if (srcIdx < 0) return { ok: false, tool: 'unit_convert_tool' };
    var tgtIdx = -1;
    for (var j = 0; j < occ.length; j++) { if (j !== srcIdx && occ[j].dim === occ[srcIdx].dim) tgtIdx = j; }
    if (tgtIdx < 0) tgtIdx = (srcIdx === 0 ? 1 : 0);
    var src = occ[srcIdx], tgt = occ[tgtIdx];
    if (src.dim !== tgt.dim) return { ok: false, tool: 'unit_convert_tool', error: 'incompatible_units' };

    if (src.dim === 'currency') {
      return {
        ok: false, tool: 'unit_convert_tool', code: 'currency_unsupported', paid_api_connected: false,
        answer: pick(locale,
          '환율 변환은 지금 할 수 없어요. 환율은 실시간 데이터라 외부 유료 API가 필요한데, 테스트 모드에서는 어떤 외부 API도 연결하지 않았어요($0). 환율을 지어내지 않을게요.',
          'I can\'t convert currencies right now. Exchange rates are live data and would need an external paid API — none is connected in test mode ($0), and I won\'t make up a rate.')
      };
    }

    var fromLabel, toLabel, val;
    if (src.dim === 'temp') {
      fromLabel = UNIT_CANON[src.alias] || 'C'; toLabel = UNIT_CANON[tgt.alias] || 'F';
      val = tempConvert(srcNum, fromLabel, toLabel);
    } else {
      fromLabel = src.alias; toLabel = tgt.alias;
      val = srcNum * src.factor / tgt.factor;
    }
    if (!isFinite(val)) return { ok: false, tool: 'unit_convert_tool', error: 'calc_failed' };
    var valRound = round10(val);
    var note = src.dim === 'data' ? pick(locale, ' (1 KB = 1024 B, 1 MB = 1024 KB, 1 GB = 1024 MB 기준)', ' (binary: 1 KB = 1024 B, 1 MB = 1024 KB, 1 GB = 1024 MB)') : '';
    return {
      ok: true, tool: 'unit_convert_tool', dim: src.dim, from: fromLabel, to: toLabel,
      input: srcNum, value: valRound, factor_from: src.factor, factor_to: tgt.factor,
      answer: pick(locale,
        fmtNum(srcNum) + ' ' + fromLabel + ' = ' + fmtNum(valRound) + ' ' + toLabel + note + ' (단위 변환 도구로 계산하고 검산했어요)',
        fmtNum(srcNum) + ' ' + fromLabel + ' = ' + fmtNum(valRound) + ' ' + toLabel + note + ' (converted with the unit tool and rechecked)')
    };
  }

  /* ---- 4.4 error_diagnose_tool ---- */
  var ERROR_GUIDES = [
    {
      code: 'rate_limit_unavailable', slug: 'errors-rate-limit-unavailable',
      re: /rate[_\s-]?limit[_\s-]?unavailable|요청\s*제한\s*확인\s*불가/i,
      en: 'rate_limit_unavailable means the signup check service could not verify the IP rate limit, so the request was not saved. It was a server permission problem and was fixed on December 31, 2026. Your account is safe — send the approval request again; if it ever shows up again, wait a moment and retry or use Contact Support.',
      ko: 'rate_limit_unavailable는 가입 확인 서비스가 IP 요청 제한을 확인하지 못해 요청이 저장되지 않았다는 뜻이에요. 서버 권한 문제였고 2026년 12월 31일 해결됐어요. 계정은 안전하니 승인 요청을 다시 보내 주세요. 다시 보이면 잠시 기다렸다가 재시도하거나 고객센터를 이용해 주세요.',
      status: 'resolved'
    },
    {
      code: 'rate_limited', slug: 'rate-limits',
      re: /rate[_\s-]?limited|too many (requests|attempts)|요청이 너무 많|too many/i,
      en: 'rate_limited means too many requests came from your network. Signup access requests are limited to 5 per hour per hashed IP, and CreviBot chat has a per-minute limit plus a 3-second duplicate throttle. Wait for the retry time shown in the message (about an hour for signup) and try again.',
      ko: 'rate_limited는 같은 네트워크에서 요청이 너무 많았다는 뜻이에요. 가입 접근 요청은 해시 IP당 1시간 5회, CreviBot 채팅은 분당 제한과 3초 중복 제한이 있어요. 안내된 재시도 시간(가입은 약 1시간)만큼 기다렸다가 다시 시도해 주세요.',
      status: 'live'
    },
    {
      code: 'handle_taken', slug: 'handle-rules',
      re: /handle[_\s-]?taken|핸들.*(이미|사용 중|중복)/i,
      en: 'handle_taken means another member already uses that handle. Pick a different handle (3–24 lowercase letters, numbers or underscores).',
      ko: 'handle_taken은 이미 다른 회원이 쓰는 핸들이에요. 다른 핸들(영문 소문자·숫자·밑줄 3~24자)로 바꿔 주세요.',
      status: 'live'
    },
    {
      code: 'invalid_handle', slug: 'handle-rules',
      re: /invalid[_\s-]?handle|핸들.*(형식|규칙|조건)/i,
      en: 'invalid_handle means the handle format is wrong. Handles are 3–24 characters using lowercase letters, numbers and underscores only.',
      ko: 'invalid_handle은 핸들 형식이 틀렸다는 뜻이에요. 핸들은 영문 소문자·숫자·밑줄(_)로 3~24자여야 해요.',
      status: 'live'
    },
    {
      code: 'handle_reserved', slug: 'handle-rules',
      re: /handle[_\s-]?reserved|예약.*핸들/i,
      en: 'handle_reserved means Crevia reserves that handle (for example »crevibot). Pick another one.',
      ko: 'handle_reserved는 Crevia가 예약해 둔 핸들이에요(예: »crevibot). 다른 핸들을 골라 주세요.',
      status: 'live'
    },
    {
      code: 'oauth_setup_needed', slug: 'errors-oauth-setup-needed',
      re: /setup needed|설정 필요|oauth.*(오류|error|안 됨|not enabled|not configured)|(google|github).*(로그인|sign[-\s]?in).*(안|error|fail|can't|cannot)/i,
      en: 'The "Setup needed" badge on Google or GitHub means that OAuth provider is not configured for this project yet. Nothing is wrong with your account — sign in with email and password. Pressing the button shows "Google sign-in is not enabled on this project yet."',
      ko: '"설정 필요"는 Google·GitHub OAuth가 아직 이 프로젝트에 설정되지 않았다는 뜻이에요. 계정 문제가 아니니 이메일과 비밀번호로 로그인해 주세요. 버튼을 누르면 "아직 이 프로젝트에서 켜지지 않았어요"라고 안내돼요.',
      status: 'live'
    },
    {
      code: 'ai_not_launched', slug: 'coming-crevibot-ai',
      re: /ai[_\s-]?not[_\s-]?launched|ai chat.*(안|꺼|off|not launched)|채팅.*(안 되|꺼져|안돼)/i,
      en: 'ai_not_launched means CreviBot\'s full public AI chat is off (ai_chat_enabled = false). The test-mode Knowledge Base responder still works for signed-in members in the CreviBot sheet. Coming soon — not yet available.',
      ko: 'ai_not_launched는 CreviBot의 전체 공개 AI 채팅이 꺼져 있다는 뜻이에요(ai_chat_enabled = false). CreviBot 시트에서 로그인한 회원은 테스트 모드 지식베이스 응답기를 쓸 수 있어요. 출시 예정 — 아직 사용할 수 없어요.',
      status: 'coming_soon'
    },
    {
      code: 'daily_limit', slug: 'ai-usage-limits',
      re: /limit[_\s-]?exhausted|daily limit|일일 한도|한도 초과|usage limit|cost[_\s-]?cap/i,
      en: 'The daily CreviBot usage limit (20,000 tokens) is reached. Chat pauses until midnight UTC — 09:00 KST. FAQ and Contact Support still work.',
      ko: 'CreviBot 일일 사용 한도(20,000 토큰)에 도달했어요. UTC 자정 — 한국 시간 오전 9시 — 까지 채팅이 멈춰요. 자주 묻는 질문과 고객센터는 계속 쓸 수 있어요.',
      status: 'live'
    },
    {
      code: 'upload_locked', slug: 'global-storage',
      re: /upload[s]?[_\s-]?locked|storage full|용량 꽉|업로드.*(안|잠)|storage limit reached|quota/i,
      en: 'Uploads lock at 90% of your 50 MB quota (or the shared 1 GB pool). Free space by deleting media, or ask an admin — the admin can raise the limit or unlock uploads.',
      ko: '업로드는 내 50MB 한도(또는 전체 1GB 풀)의 90%에서 잠겨요. 미디어를 지워 공간을 비우거나 관리자에게 문의해 주세요 — 관리자가 한도를 올리거나 잠금을 풀 수 있어요.',
      status: 'live'
    }
  ];

  function errorDiagnoseTool(question, locale) {
    var s = String(question || '');
    for (var i = 0; i < ERROR_GUIDES.length; i++) {
      if (ERROR_GUIDES[i].re.test(s)) {
        var g = ERROR_GUIDES[i];
        return { ok: true, tool: 'error_diagnose_tool', code: g.code, kb_slug: g.slug, status: g.status, answer: pick(locale, g.ko, g.en) };
      }
    }
    return { ok: false, tool: 'error_diagnose_tool' };
  }

  /* ---- 4.5 system_status_tool (read-only snapshot) ---- */
  function systemStatusTool(question, status, locale) {
    var s = lower(question);
    if (/(광고|\bads?\b)[^?]*(어디|where)/i.test(s)) return { ok: false, tool: 'system_status_tool' }; // "where do ads appear" is a KB question
    var triggers = /(시스템 상태|system status|\bai\s*chat\b.*\b(live|launched|on|off|enabled|꺼|켜)|\b(is|are)\b.*\b(ai\s*chat|chat)\b.*\b(live|on|off|available)\b|ai 채팅.*(라이브|출시|켜져|꺼져)|\bads?\b.*\b(live|on|off|showing|running|show)\b|광고.*(켜져|꺼져|송출|나와|보여|나오)|oauth.*(설정|configured|configured\?|켜)|\b(is|are)\b.*oauth.*\bconfigured\b|구글.*로그인.*(설정|가능해|돼\?|되\?)|베타 정원|\bbeta cap\b|how many beta|\bis\b.*\btest mode\b.*\b(on|off|enabled)\b|테스트 모드.*(켜져|꺼져)|현재 상태|current status)/i;
    if (!triggers.test(s)) return { ok: false, tool: 'system_status_tool' };
    if (!status || typeof status !== 'object') return { ok: false, tool: 'system_status_tool' };
    var st = status;
    var summary = pick(locale,
      '현재 상태(읽기 전용): 테스트 모드 ' + (st.test_mode ? '켜짐' : '꺼짐') + '(외부 AI API 미연결, $0) · 공개 AI 채팅 ' + (st.ai_chat_enabled ? '켜짐' : '꺼짐') + ' · 광고 ' + (st.ads_live ? '송출 중' : '꺼짐') + ' · 요금제·구독 없음 — 모든 회원 같은 기능 무료' + ' · OAuth(Google/GitHub) ' + (st.oauth_configured ? '설정됨' : '설정 안 됨(설정 필요)') + ' · 베타 정원 ' + (st.beta_cap != null ? st.beta_cap : 10) + '명 · 가입 ' + (st.signup_open ? '열림' : '닫힘') + '.',
      'Current status (read-only): test mode ' + (st.test_mode ? 'ON' : 'OFF') + ' (no external AI API connected, $0) · public AI chat ' + (st.ai_chat_enabled ? 'ON' : 'OFF') + ' · ads ' + (st.ads_live ? 'live' : 'off') + ' · no subscriptions — every member gets the same features for free' + ' · OAuth (Google/GitHub) ' + (st.oauth_configured ? 'configured' : 'not configured — Setup needed') + ' · beta cap ' + (st.beta_cap != null ? st.beta_cap : 10) + ' members · signup ' + (st.signup_open ? 'open' : 'closed') + '.');
    return {
      ok: true, tool: 'system_status_tool', snapshot: st, kb_slug: 'system-status',
      answer: summary + pick(locale, ' (읽기 전용 스냅샷이에요 — 관리자 결정으로 바뀔 수 있어요.)', ' (This is a read-only snapshot and can change by admin decision.)')
    };
  }

  /* ---- 4.6 public_info_tool (honest stub — test mode, no paid search API) ---- */
  function publicInfoTool(question, locale) {
    var s = lower(question);
    var triggers = /(환율|exchange rate|환전|currency rate|날씨|weather|뉴스|news|주가|stock price|실시간 검색|real[-\s]?time|검색해\s*줘|search (the )?(web|internet)|look (it )?up online|구글링|google it|최신 뉴스|breaking)/i;
    if (!triggers.test(s)) return { ok: false, tool: 'public_info_tool' };
    return {
      ok: true, tool: 'public_info_tool', available: false, status: 'unavailable',
      reason: 'test_mode_no_external_search_api', paid_api_connected: false, cost_usd: 0,
      answer: pick(locale,
        '공개 정보 검색 도구는 테스트 모드에서 외부 유료 검색 API에 연결되어 있지 않아요($0). 실시간 정보(환율·날씨·뉴스·주가 등)는 지어내지 않을게요. Crevia 공식 지식베이스에 있는 내용은 답해 드릴 수 있어요.',
        'The public-information search tool is not connected to any external paid search API in test mode ($0). I won\'t make up live information such as exchange rates, weather, news or stock prices. I can answer anything in Crevia\'s official Knowledge Base.')
    };
  }

  /* ---------------------------------------------------------------------------
   * 5) KB search tool — engine-owned IDF-weighted ranking (EN/KO) with
   *    lifecycle metadata. Brand tokens (crevia / crevibot) are neutral
   *    because they appear in almost every entry; out-of-vocabulary tokens
   *    (a subject the KB has never heard of) block a confident match so the
   *    engine says "I couldn't find it" instead of hallucinating a feature.
   * ------------------------------------------------------------------------ */
  var BRAND_TOKENS = { crevia: 1, crevibot: 1, crevia2: 1, '크레비아': 1, '크레비봇': 1 };
  var GENERIC_TOKENS = {
    work: 1, works: 1, working: 1, feature: 1, features: 1, thing: 1, things: 1, stuff: 1,
    app: 1, site: 1, service: 1, really: 1, actually: 1, make: 1, makes: 1, making: 1,
    talk: 1, talks: 1, talking: 1, 만들: 1, 만들어: 1, 만드는: 1, 만들기: 1, 만드: 1,
    '기능': 1, '것': 1, '거': 1, '일': 1, '문제': 1, '방법': 1, '사용': 1, '써': 1, '해': 1, '이거': 1, '그거': 1, '저거': 1
  };
  var STOP_EXTRA = {
    'how': 1, 'what': 1, 'where': 1, 'when': 1, 'why': 1, 'who': 1, 'which': 1, 'does': 1, 'do': 1, 'is': 1, 'are': 1,
    'can': 1, 'could': 1, 'would': 1, 'should': 1, 'will': 1, 'the': 1, 'a': 1, 'an': 1, 'to': 1, 'in': 1, 'on': 1,
    'of': 1, 'for': 1, 'and': 1, 'or': 1, 'my': 1, 'me': 1, 'i': 1, 'you': 1, 'your': 1, 'it': 1, 'its': 1, 'this': 1,
    'that': 1, 'there': 1, 'be': 1, 'have': 1, 'has': 1, 'was': 1, 'were': 1, 'with': 1, 'about': 1, 'from': 1,
    'at': 1, 'as': 1, 'by': 1, 'not': 1, 'no': 1, 'yes': 1, 'if': 1, 'please': 1, 'tell': 1, 'show': 1, 'give': 1,
    'get': 1, 'use': 1, 'using': 1, 'used': 1, 'need': 1, 'want': 1, 'know': 1, 'explain': 1, 'any': 1, 'all': 1,
    'one': 1, 'like': 1, 'here': 1, 'right': 1, 'now': 1, 'just': 1, 'very': 1, 'also': 1, 'too': 1, 'then': 1, 'than': 1,
    'so': 1, 'but': 1, 'out': 1, 'up': 1, 'into': 1, 'more': 1, 'most': 1, 'some': 1, 'many': 1, 'much': 1, 'still': 1,
    '에': 1, '에서': 1, '어떻게': 1, '은': 1, '는': 1, '이': 1, '가': 1, '를': 1, '을': 1, '도': 1, '와': 1, '과': 1, '로': 1,
    '으로': 1, '수': 1, '있어요': 1, '있나요': 1, '되나요': 1, '해요': 1, '하는': 1, '하기': 1, '뭐': 1, '뭐야': 1,
    '무엇': 1, '알려': 1, '줘': 1, '주세요': 1, '하나요': 1, '할': 1, '및': 1, '또는': 1, '그리고': 1, '어떤': 1,
    '어디': 1, '언제': 1, '왜': 1, '있음': 1, '있나': 1, '있을까요': 1, '싶어요': 1, '싶습니다': 1, '인가요': 1,
    '이에요': 1, '예요': 1, '나요': 1, '까요': 1, '있어': 1, '있는': 1, '있어서': 1, '돼': 1, '되': 1, '때': 1, '거야': 1,
    '건': 1, '좀': 1, '더': 1, '잘': 1, '안': 1, '못': 1, '내': 1, '제': 1, '나': 1, '너': 1, '우리': 1, '저': 1,
    '그': 1, '이거': 1, '그거': 1, '저거': 1, '무슨': 1, '어느': 1, '몇': 1, '만': 1, '까지': 1, '부터': 1, '처럼': 1, '보다': 1,
    '어디서': 1, '어디에': 1, '어디로': 1, '뭐가': 1, '뭘': 1, '뭐를': 1, '뭔': 1, '뭐지': 1, '누가': 1, '누구': 1, '누구야': 1,
    '몇개': 1, '몇명': 1, '인지': 1, '있죠': 1, '하죠': 1, '되죠': 1, '한다': 1, '하다': 1, '하니': 1, '건가요': 1, '건지': 1,
    '어때': 1, '같은': 1, '다른': 1, '이런': 1, '저런': 1, '그런': 1, '어떤': 1, '여기': 1, '거기': 1, '저기': 1
  };
  var KO_TAIL = /(이에요|예요|에서는|으로는|이라는|이라고|한테서|한테|에게서|에게|에서|으로|까지|부터|처럼|보다|하고|이랑|에는|에도|이란|이야|들이|들을|이다|이며|이고|이나|일까요|일까|인가요|인가|이지|을|를|은|는|이|가|에|도|와|과|로|의|만|랑|요|야)$/;
  var KO_VERB = /(해요|해서|하면|하는|하기|하니|할|한|해|했|됐|돼|되는|되면|되어)$/;

  function normTxt(v) { return lower(v).replace(/[-_/·•]/g, ' ').replace(/\s+/g, ' ').trim(); }

  var _hitReCache = {};
  function tokenHit(hay, term) {
    if (!term || hay.indexOf(term) === -1) return false;
    if (/^[a-z0-9]+$/.test(term)) {
      var re = _hitReCache[term];
      if (!re) { re = _hitReCache[term] = new RegExp('(^|[^a-z0-9])' + escRe(term) + '(s|es|ed|ing|d)?([^a-z0-9]|$)'); }
      return re.test(hay);
    }
    return true;
  }
  function isShortAscii(t) { return /^[a-z0-9]+$/.test(t) && t.length <= 3; }

  function stripKo(t) {
    var v = t;
    for (var i = 0; i < 2; i++) { var n = v.replace(KO_TAIL, ''); if (n === v || n.length < 1) break; v = n; }
    var w = v.replace(KO_VERB, ''); if (w !== v && w.length >= 2) v = w;
    return v;
  }

  function contentTokens(q) {
    var s = normalizeQuestion(q).replace(/[^a-z0-9가-힣 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    var parts = s.split(' '), out = [], seen = {};
    function push(t) {
      if (!t || t.length < 2) return;
      if (STOP_EXTRA[t]) return;
      if (BRAND_TOKENS[t] || GENERIC_TOKENS[t]) return;
      if (/^[0-9]+$/.test(t) && t.length < 2) return;
      if (!seen[t]) { seen[t] = 1; out.push(t); }
    }
    parts.forEach(function (p) {
      if (/[가-힣]/.test(p)) {
        var s1 = stripKo(p);
        if (s1.length < 2) return;              // a 1-character word (글, 수, 꿈 …) is too generic — skip, never OOV
        push(s1);
        var st = Core && Core.stem ? Core.stem(s1) : s1;
        if (st !== s1) push(st);
        var s2 = stripKo(st);
        if (s2 !== st && s2.length >= 2) push(s2);
        return;
      }
      if (STOP_EXTRA[p]) return;
      var en = p;
      if (/^[a-z]{4,}$/.test(en) && /[^su]s$/.test(en) && !/(ss|us|is|news|does|goes|has|was|yes|plus)$/.test(en)) en = en.slice(0, -1);
      if (STOP_EXTRA[en]) return;
      push(en);
    });
    return out;
  }

  var _kbIndexCache = null;
  function buildIndex(kb) {
    if (_kbIndexCache && _kbIndexCache.kb === kb && _kbIndexCache.len === kb.length && _kbIndexCache.first === (kb[0] && kb[0].updated_at)) return _kbIndexCache;
    var idx = { en: [], ko: [] };
    (kb || []).forEach(function (e) {
      if (!e || e.is_active === false) return;
      var loc = lower(e.locale) === 'ko' ? 'ko' : 'en';
      var title = normTxt(e.title), body = normTxt(e.body);
      var tags = (e.tags || []).map(normTxt);
      idx[loc].push({ e: e, title: title, body: body, tags: tags, txt: title + ' ' + body + ' ' + tags.join(' ') });
    });
    _kbIndexCache = { kb: kb, len: kb.length, first: (kb[0] && kb[0].updated_at), idx: idx };
    return _kbIndexCache;
  }

  var LIFECYCLE_RANK = { live: 0, coming_soon: 1, deprecated: 2, historical: 3 };

  function engineSearch(kb, query, locale, opts) {
    opts = opts || {};
    var loc = lower(locale) === 'ko' ? 'ko' : 'en';
    var docs = buildIndex(kb).idx[loc];
    var N = docs.length;
    var tokens = contentTokens(query);
    if (!N || !tokens.length) return { hits: [], tokens: tokens, oov: [], reason: 'no_tokens' };
    var phrase = lower(query).replace(/[^a-z0-9가-힣 ]+/g, ' ').replace(/\s+/g, ' ').trim();

    // document frequency for every token
    var df = {};
    tokens.forEach(function (t) {
      var c = 0;
      for (var i = 0; i < N; i++) if (tokenHit(docs[i].txt, t)) c++;
      df[t] = c;
    });
    var oov = tokens.filter(function (t) { return df[t] === 0; });
    var dropOov = !!opts.dropOov;
    if (oov.length && !dropOov) return { hits: [], tokens: tokens, oov: oov, reason: 'oov' };
    var useTokens = dropOov ? tokens.filter(function (t) { return df[t] > 0; }) : tokens;
    if (!useTokens.length) return { hits: [], tokens: tokens, oov: oov, reason: 'no_known_tokens' };

    var tokInfo = useTokens.map(function (t) { return { t: t, idf: Math.log(1 + N / (df[t] + 0.5)) }; });
    var rows = [];
    docs.forEach(function (d) {
      var score = 0, matched = 0, titleHits = 0, tagHits = 0, bodyHits = 0;
      if (phrase && phrase.length >= 4) {
        if (phrase.replace(/ /g, '-') === d.e.slug) score += 10;
        if (d.title.indexOf(phrase) >= 0) score += 8;
        if (d.body.indexOf(phrase) >= 0) score += 4;
      }
      tokInfo.forEach(function (ti) {
        var th = tokenHit(d.title, ti.t);
        var gh = false;
        for (var k = 0; k < d.tags.length; k++) { if (tokenHit(d.tags[k], ti.t)) { gh = true; break; } }
        var bh = tokenHit(d.body, ti.t);
        if (th) { score += 3 * ti.idf; titleHits++; }
        if (gh) { score += 2 * ti.idf; tagHits++; }
        if (bh) { score += 1 * ti.idf; bodyHits++; }
        if (th || gh || bh) matched++;
      });
      if (score > 0) {
        var cov = matched / useTokens.length;
        var adj = score * (0.15 + 0.85 * Math.pow(cov, 1.5));
        rows.push({
          entry: d.e, score: Math.round(adj * 100) / 100, raw_score: Math.round(score * 100) / 100,
          termsTotal: useTokens.length, termsMatched: matched, titleHits: titleHits, tagHits: tagHits, bodyHits: bodyHits,
          oovDropped: oov.length
        });
      }
    });
    rows.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      var ra = LIFECYCLE_RANK[a.entry.lifecycle_status || (a.entry.status === 'coming_soon' ? 'coming_soon' : 'live')] || 0;
      var rb = LIFECYCLE_RANK[b.entry.lifecycle_status || (b.entry.status === 'coming_soon' ? 'coming_soon' : 'live')] || 0;
      if (ra !== rb) return ra - rb;
      return String(b.entry.updated_at || '').localeCompare(String(a.entry.updated_at || ''));
    });
    return { hits: rows, tokens: tokens, oov: oov, reason: 'ok' };
  }

  function kbSearchTool(query, locale, kb, opts) {
    opts = opts || {};
    var res = engineSearch(kb, query, locale, opts);
    var minScore = opts.minScore != null ? opts.minScore : DEFAULTS.min_score;
    var minCov = opts.minCoverage != null ? opts.minCoverage : DEFAULTS.min_coverage;
    function strong(h) {
      if (!h || !h.termsTotal) return false;
      // relaxed retry (after dropping unknown words): need at least 2 known query words to stay confident
      if (opts.dropOov && h.termsTotal < 2 && h.termsMatched < h.termsTotal) return false;
      if (h.termsTotal === 1 && h.termsMatched === 1 && h.score >= 2.2) return true;
      if (h.score < minScore) return false;
      if ((h.termsMatched / h.termsTotal) < minCov) return false;
      if (h.titleHits + h.tagHits >= 1 || h.bodyHits >= 2) return true;
      // one clear body hit on a very short, rare query is still acceptable
      if (h.bodyHits >= 1 && h.score >= 6 && h.termsTotal <= 2) return true;
      return false;
    }
    var hits = res.hits || [];
    var top = null;
    for (var hi0 = 0; hi0 < hits.length; hi0++) { if (strong(hits[hi0])) { top = hits[hi0]; break; } }
    // ambiguity guard: a near-tie with another comparable entry (same-or-better lifecycle) → stay cautious
    if (top && !opts.relaxed) {
      var rankOf = function (h) { return LIFECYCLE_RANK[h.entry.lifecycle_status || (h.entry.status === 'coming_soon' ? 'coming_soon' : 'live')] || 0; };
      for (var hj = 0; hj < hits.length; hj++) {
        var h2 = hits[hj];
        if (h2 === top || h2.entry.slug === top.entry.slug) continue;
        if (!strong(h2)) continue;
        if (rankOf(h2) > rankOf(top)) continue;                 // deprecated / historical notes never block the current answer
        if (rankOf(h2) === rankOf(top)) continue;               // same lifecycle tier → let the higher score win
        if (h2.score >= top.score * 0.95) { top = null; }        // a live vs coming-soon near-tie → stay cautious
        break;
      }
    }
    return { ok: !!top, tool: 'kb_search_tool', hits: hits, top: top, strongFn: strong, minScore: minScore, minCoverage: minCov, oov: res.oov || [], reason: res.reason };
  }

  /* ---------------------------------------------------------------------------
   * 6) verifyAnswer — self-verification
   * ------------------------------------------------------------------------ */
  var HALLUCINATION_PHRASES = [
    '자동 번역을 켤 수', '자동 번역을 사용할 수', '자동 번역 기능이 있어요',
    'dm을 보낼 수 있어요', '쪽지를 보낼 수 있어요', 'dm 기능을 켤 수',
    '유료 구독을 결제할 수', 'plus를 결제할 수', 'plus 구독을 신청할 수',
    '체크 마크를 살 수', '체크 마크를 받을 수 있어요',
    '구글 플레이에서 다운로드할 수', '앱스토어에서 설치할 수',
    '팔로워 수를 볼 수', '실시간 채팅을 할 수'
  ];

  function verifyAnswer(draft, kbMap) {
    var checks = [];
    function add(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail == null ? '' : String(detail).slice(0, 160) }); }
    var ans = String(draft.answer || '');
    var cited = (draft.kb_ids || []).map(function (id) { return kbMap[id]; }).filter(Boolean);

    add('answer_non_empty', ans.trim().length >= 8, ans.length);
    if (draft.origin === 'kb') {
      add('kb_cited', cited.length > 0, cited.length);
      if (draft.uses_kb_text !== false) {
        var textUsed = cited.some(function (e) { return ans.indexOf(e.title) >= 0 || (e.body && ans.indexOf(e.body.slice(0, 36)) >= 0); });
        add('kb_text_grounded', textUsed, textUsed ? 'cited text is in the answer' : 'answer not derived from cited KB');
      }
      add('sources_have_dates', cited.length > 0 && cited.every(function (e) { return !!e.updated_at; }), cited.map(function (e) { return e.updated_at; }).join(','));
    }
    if (draft.origin === 'tool') add('tool_result_present', !!draft.tool_payload && draft.tool_payload.ok !== false, draft.tool_payload ? draft.tool_payload.tool : '');
    if (draft.origin === 'fallback') {
      add('honest_uncertainty', /찾지 못|지어내지|will not guess|won't guess|not connected|지어내지 않을게요|모르|확실하지/i.test(ans), 'uncertainty stated');
    }
    if (cited.some(function (e) { return e.lifecycle_status === 'coming_soon'; })) {
      add('coming_soon_marked', /coming soon|출시 예정|not yet available|아직 사용할 수 없/i.test(ans), 'marker present');
    }
    if (draft.calc) {
      var re = safeMath(draft.calc.expr);
      add('calc_rechecked', re.ok && Math.abs(re.value - draft.calc.value) < 1e-6, draft.calc.expr + ' → ' + (re.ok ? re.value : re.error));
    }
    if (draft.unit) {
      var u = draft.unit, rv;
      if (u.dim === 'temp') rv = tempConvert(u.input, u.from, u.to);
      else rv = u.input * u.factor_from / u.factor_to;
      add('unit_rechecked', isFinite(rv) && Math.abs(round10(rv) - u.value) < 1e-6 * Math.max(1, Math.abs(u.value)), u.input + ' ' + u.from + ' → ' + round10(rv) + ' ' + u.to);
    }
    if (draft.premise && draft.premise.length) {
      add('premise_corrected', !!(draft.premise_addressed), (draft.premise || []).map(function (p) { return p.id; }).join(','));
    }
    var bad = null;
    for (var i = 0; i < HALLUCINATION_PHRASES.length; i++) {
      if (ans.toLowerCase().indexOf(HALLUCINATION_PHRASES[i]) >= 0) { bad = HALLUCINATION_PHRASES[i]; break; }
    }
    add('no_hallucinated_feature', !bad, bad || 'clean');
    if (draft.sub_questions && draft.sub_questions.length > 1) {
      add('subquestions_covered', draft.unresolved_sub === 0 || draft.partial_note === true, 'unresolved=' + (draft.unresolved_sub || 0));
    }
    if (draft.requires_admin_approval) add('admin_approval_flag', true, 'requires_admin_approval');
    var failures = checks.filter(function (c) { return !c.ok; });
    return { passed: failures.length === 0, checks: checks, failures: failures };
  }

  /* ---------------------------------------------------------------------------
   * 7) ModelRouter — provider-agnostic, all slots are test-mode stubs
   * ------------------------------------------------------------------------ */
  function TestModeAdapter() {
    this.name = 'test-mode-stub';
    this.connected = false;
    this.paid = false;
  }
  TestModeAdapter.prototype.call = function (slot, payload) {
    // Deterministic local stub: no network, no cost. Evidence/tool results win.
    return {
      slot: slot, adapter: 'test-mode-stub', provider: 'test-mode', model: 'local-deterministic',
      connected: false, text: null, opinion: null, cost_usd: 0, latency_ms: 0,
      note: 'No model is connected in test mode. Slots are declared for a later connection.'
    };
  };

  function ModelRouter(opts) {
    opts = opts || {};
    this.version = VERSION;
    this.provider_agnostic = true;
    this.slots = {
      primary_model: opts.primary_model || null,
      reasoning_model: opts.reasoning_model || null,
      verifier_model: opts.verifier_model || null
    };
    this.adapters = {};
    this.adapters['test-mode-stub'] = new TestModeAdapter();
    this.active = 'test-mode-stub';
    this.conflict_rule = 'evidence_and_tool_results_win';
  }
  ModelRouter.prototype.registerAdapter = function (name, adapter) { this.adapters[name] = adapter; };
  ModelRouter.prototype.callModel = function (slot, payload) {
    if (['primary_model', 'reasoning_model', 'verifier_model'].indexOf(slot) < 0) {
      return { slot: slot, error: 'unknown_slot', connected: false, cost_usd: 0 };
    }
    var ad = this.adapters[this.active];
    return ad.call(slot, payload || {});
  };
  /** When a future model disagrees with the deterministic evidence, evidence wins. */
  ModelRouter.prototype.resolveDisagreement = function (modelOpinion, evidence) {
    return {
      winner: (evidence && evidence.ok) ? 'evidence' : 'model_opinion',
      rule: this.conflict_rule,
      detail: (evidence && evidence.ok) ? 'Tool/KB evidence overrides the model opinion.' : 'No deterministic evidence — model opinion is marked unverified.'
    };
  };
  ModelRouter.prototype.slotsInfo = function () {
    return {
      primary_model: this.slots.primary_model, reasoning_model: this.slots.reasoning_model,
      verifier_model: this.slots.verifier_model, adapter: this.active,
      connected: false, provider_agnostic: true, conflict_rule: this.conflict_rule
    };
  };

  /* ---------------------------------------------------------------------------
   * 8) LRU + TTL cache (public questions only)
   * ------------------------------------------------------------------------ */
  function LRUCache(maxEntries, ttlMs) {
    this.max = maxEntries || 200;
    this.ttl = ttlMs || 300000;
    this.map = {};
    this.order = [];
    this.hits = 0; this.misses = 0; this.evictions = 0;
  }
  LRUCache.prototype.get = function (key, nowMs) {
    var e = this.map[key];
    if (!e) { this.misses++; return null; }
    if (nowMs - e.at > this.ttl) { delete this.map[key]; this.order = this.order.filter(function (k) { return k !== key; }); this.misses++; return null; }
    this.order = this.order.filter(function (k) { return k !== key; }); this.order.push(key);
    this.hits++;
    return e.value;
  };
  LRUCache.prototype.set = function (key, value, nowMs) {
    if (this.map[key]) this.order = this.order.filter(function (k) { return k !== key; });
    this.map[key] = { value: value, at: nowMs };
    this.order.push(key);
    while (this.order.length > this.max) { var k = this.order.shift(); delete this.map[k]; this.evictions++; }
  };
  LRUCache.prototype.size = function () { return this.order.length; };
  LRUCache.prototype.stats = function () { return { size: this.order.length, max: this.max, ttl_ms: this.ttl, hits: this.hits, misses: this.misses, evictions: this.evictions }; };
  LRUCache.prototype.clear = function () { this.map = {}; this.order = []; };

  /* ---------------------------------------------------------------------------
   * 9) Privacy + cache eligibility
   * ------------------------------------------------------------------------ */
  function isPrivateQuestion(q) {
    var s = String(q || '');
    return /(내\s+(이메일|메일|비밀번호|계정|글|댓글|기억|메모리|프로필|블로그|주소|번호)|my\s+(email|password|account|post|comment|memory|profile|blog|address)|제\s+(계정|이메일|비밀번호|글)|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|010-\d{3,4}-\d{4}|shdk1021|gaejak|@[a-z0-9_]+)/i.test(s);
  }

  /* ---------------------------------------------------------------------------
   * 10) Engine
   * ------------------------------------------------------------------------ */
  function copy(o) { return JSON.parse(JSON.stringify(o)); }

  function createEngine(opts) {
    opts = opts || {};
    var kb = (opts.kb || []).slice();
    var byId = {}, bySlugLocale = {};
    kb.forEach(function (e, i) {
      if (!e) return;
      var id = e.id || (e.slug + ':' + (e.locale || 'en'));
      e.__id = id;
      byId[id] = e;
      bySlugLocale[e.slug + '|' + (e.locale || 'en')] = e;
    });
    function getById(id) { return byId[id] || null; }

    var config = {};
    Object.keys(DEFAULTS).forEach(function (k) { config[k] = DEFAULTS[k]; });
    if (opts.config) Object.keys(opts.config).forEach(function (k) { if (opts.config[k] != null) config[k] = opts.config[k]; });

    var fixedNow = opts.now != null ? (typeof opts.now === 'number' ? opts.now : Date.parse(opts.now)) : null;
    function nowMs() { return fixedNow != null ? fixedNow : Date.now(); }

    var status = opts.status || null;
    var statusProvider = typeof opts.statusProvider === 'function' ? opts.statusProvider : null;

    var router = opts.router instanceof ModelRouter ? opts.router : new ModelRouter(opts.router || {});
    var cache = new LRUCache(config.cache_max_entries, config.cache_ttl_ms);
    var devQueue = [];
    var devQueueKeys = {};
    var stats = { total: 0, answered: 0, coming_soon: 0, no_match: 0, refused: 0, needs_admin: 0, invalid: 0,
      cache_hits: 0, cache_stores: 0, retries: 0, tool_calls: 0, model_calls: 0, cost_usd: 0, total_elapsed_ms: 0 };
    var costToday = 0, costMonth = 0;

    function enqueueDevMessage(msg) {
      var key = msg.dedupe_key || hashStr(msg.kind + '|' + (msg.question_hash || ''));
      if (devQueueKeys[key]) return false;
      devQueueKeys[key] = 1;
      devQueue.push({
        id: 'devmsg-' + (devQueue.length + 1), created_at: new Date(nowMs()).toISOString(),
        kind: msg.kind || 'unresolved_question', urgency: msg.urgency || 'normal',
        question_hash: msg.question_hash || null, locale: msg.locale || null,
        complexity: msg.complexity || null, risk: msg.risk || null,
        tools_used: msg.tools_used || [], detail: msg.detail || null,
        delivered: false, delivery: 'queued_locally — nothing is sent automatically in test mode'
      });
      return true;
    }

    /* ---- one analysis pass (attempt 0 = standard, 1.. = relaxed re-analysis) ---- */
    function analyze(question, ctx, attempt) {
      var locale = ctx.locale;
      var normQ = normalizeQuestion(question);
      var relax = attempt > 0;
      var searchQ = normQ;
      if (ctx.historyUsed && ctx.historyQuery) searchQ = normalizeQuestion(ctx.historyQuery + ' ' + question);
      // synonym expansion on retries (attempt >= 1)
      function expandSynonyms(text) {
        var out = text;
        if (attempt >= 1) SYNONYM_RULES.forEach(function (rule) { if (rule[0].test(out)) out = out + ' ' + rule[1]; });
        return out;
      }
      if (attempt >= 1) searchQ = expandSynonyms(searchQ);

      var kbOpts = relax
        ? { minScore: config.relax_score, minCoverage: config.relax_coverage, dropOov: true, relaxed: true }
        : { minScore: config.min_score, minCoverage: config.min_coverage };
      var draft = {
        status: 'no_match', locale: locale, answer: '', origin: 'kb',
        kb_ids: [], kb_titles: [], premise: [], premise_addressed: false,
        sub_questions: ctx.subQuestions.slice(), tools_used: [], tool_results: [],
        unresolved_sub: 0, partial_note: false, calc: null, unit: null, tool_payload: null,
        requires_admin_approval: false, uses_kb_text: false
      };
      var answers = [];   // answer fragments
      var citedIds = [];  // kb ids in order
      var notes = [];     // uncertainty notes
      var toolsUsed = [];
      var primaryComingSoon = false, anyKbHit = false, toolHandled = false;

      // 1) premise findings → add correction + premise entry
      ctx.premises.forEach(function (p) {
        var e = bySlugLocale[p.slug + '|' + locale];
        if (e) {
          draft.premise.push(p);
          answers.push(p.correction[locale] || p.correction.en);
          if (citedIds.indexOf(e.__id) < 0) {
            citedIds.push(e.__id);
            answers.push(e.title + '\n' + e.body);
            draft.uses_kb_text = true;
          }
          draft.premise_addressed = true;
        }
      });

      // 2) sub-questions
      var subs = ctx.subQuestions;
      var unresolved = 0;
      var resolvedAny = false;

      for (var si = 0; si < subs.length; si++) {
        var sq = subs[si];
        var sqNorm = normalizeQuestion(sq);
        var sqFull = (ctx.historyUsed && ctx.historyQuery && subs.length === 1) ? normalizeQuestion(ctx.historyQuery + ' ' + sq) : sqNorm;
        var sqLocale = /[가-힣]/.test(sq) ? 'ko' : (/[a-zA-Z]/.test(sq) ? 'en' : locale);
        var handled = false;

        // (a) error diagnosis
        var err = errorDiagnoseTool(sq, sqLocale);
        if (err.ok) {
          toolsUsed.push('error_diagnose_tool'); draft.tool_results.push({ tool: 'error_diagnose_tool', code: err.code }); toolHandled = true;
          answers.push(err.answer);
          var ee = bySlugLocale[err.kb_slug + '|' + sqLocale];
          if (ee && citedIds.indexOf(ee.__id) < 0) citedIds.push(ee.__id);
          handled = true; resolvedAny = true;
        }
        // (b) system status (read-only)
        if (!handled) {
          var stSnap = status || (statusProvider ? statusProvider() : null);
          var st = systemStatusTool(sq, stSnap, sqLocale);
          if (st.ok) {
            toolsUsed.push('system_status_tool'); draft.tool_results.push({ tool: 'system_status_tool' }); toolHandled = true;
            answers.push(st.answer);
            var se = bySlugLocale[st.kb_slug + '|' + sqLocale];
            if (se && citedIds.indexOf(se.__id) < 0) citedIds.push(se.__id);
            handled = true; resolvedAny = true;
          }
        }
        // (c) public info stub (only when it is really a live-info request)
        if (!handled) {
          var pi = publicInfoTool(sq, sqLocale);
          if (pi.ok) {
            toolsUsed.push('public_info_tool'); draft.tool_results.push({ tool: 'public_info_tool', status: pi.status, reason: pi.reason }); toolHandled = true;
            answers.push(pi.answer);
            draft.origin = 'fallback';
            if (!draft.tool_payload) draft.tool_payload = pi;
            handled = true; resolvedAny = true;
          }
        }
        // (d) unit conversion (skip when it is currency — public_info handles live rates first)
        if (!handled) {
          var uc = unitConvertTool(sq, sqLocale);
          if (uc.ok) {
            toolsUsed.push('unit_convert_tool'); draft.tool_results.push({ tool: 'unit_convert_tool', value: uc.value, unit: uc.to }); toolHandled = true;
            draft.unit = { dim: uc.dim, from: uc.from, to: uc.to, input: uc.input, value: uc.value, factor_from: uc.factor_from, factor_to: uc.factor_to };
            draft.tool_payload = uc;
            answers.push(uc.answer);
            handled = true; resolvedAny = true;
          } else if (uc.code === 'currency_unsupported') {
            toolsUsed.push('unit_convert_tool');
            draft.tool_results.push({ tool: 'unit_convert_tool', code: 'currency_unsupported' }); toolHandled = true;
            answers.push(uc.answer); draft.origin = 'fallback'; draft.tool_payload = uc;
            handled = true; resolvedAny = true;
          }
        }
        // (e1) datetime (before math so date strings like 2027-01-01 are not read as subtraction)
        if (!handled) {
          var dt = datetimeTool(sqFull, nowMs(), sqLocale, config);
          if (dt.ok) {
            toolsUsed.push('datetime_tool'); draft.tool_results.push({ tool: 'datetime_tool', kind: dt.kind, value: dt.value }); toolHandled = true;
            draft.tool_payload = dt;
            answers.push(dt.answer);
            handled = true; resolvedAny = true;
          }
        }
        // (e) math
        if (!handled) {
          var mc = mathCalcTool(sq, sqLocale);
          if (mc.ok) {
            toolsUsed.push('math_calc_tool'); draft.tool_results.push({ tool: 'math_calc_tool', expr: mc.expr, value: mc.value }); toolHandled = true;
            draft.calc = { expr: mc.expr, value: mc.value };
            draft.tool_payload = mc;
            answers.push(mc.answer);
            handled = true; resolvedAny = true;
          }
        }
        // (g) KB search — deepest fallback
        if (!handled) {
          var ks = kbSearchTool(expandSynonyms(sqFull), sqLocale, kb, kbOpts);
          if (ks.ok) {
            toolsUsed.push('kb_search_tool');
            draft.tool_results.push({ tool: 'kb_search_tool', slug: ks.top.entry.slug, score: ks.top.score });
            var e1 = ks.top.entry;
            if (!anyKbHit) { anyKbHit = true; primaryComingSoon = e1.lifecycle_status === 'coming_soon'; }
            var a1 = e1.title + '\n' + e1.body;
            if (e1.lifecycle_status === 'coming_soon' && !/coming soon|출시 예정/i.test(a1)) a1 += '\n' + pick(locale, '출시 예정 — 아직 사용할 수 없어요.', 'Coming soon — not yet available.');
            answers.push(a1);
            draft.uses_kb_text = true;
            if (citedIds.indexOf(e1.__id) < 0) citedIds.push(e1.__id);
            // second strong hit with SAME lifecycle status and different slug (only for single simple questions)
            if (subs.length === 1 && ks.hits && ks.hits.length > 1) {
              for (var hi = 1; hi < ks.hits.length; hi++) {
                var h2 = ks.hits[hi];
                if (h2.entry.id === e1.id) continue;
                if (ks.strongFn(h2) && h2.entry.lifecycle_status === e1.lifecycle_status && h2.entry.slug !== e1.slug) {
                  answers.push(h2.entry.title + '\n' + h2.entry.body);
                  if (citedIds.indexOf(h2.entry.__id) < 0) citedIds.push(h2.entry.__id);
                  break;
                }
              }
            }
            handled = true; resolvedAny = true;
          }
        }
        if (!handled) unresolved++;
      }

      draft.tools_used = uniq(toolsUsed);
      draft.unresolved_sub = unresolved;

      if (answers.length === 0) {
        draft.status = 'no_match';
        draft.origin = 'fallback';
        draft.answer = Core && Core.FALLBACK_ANSWER ? Core.FALLBACK_ANSWER[locale] : pick(locale, 'Crevia 지식베이스에서 이 질문에 대한 답을 찾지 못했어요. 지어내지 않기 위해 답을 드리지 않을게요. 질문을 바꿔 다시 물어보거나 고객센터(Contact Support)로 문의해 주세요.', 'I couldn\'t find this in Crevia\'s Knowledge Base, so I won\'t guess. Please try rephrasing your question or press Contact Support.');
        draft.kb_ids = []; draft.kb_titles = [];
        return draft;
      }

      // unresolved sub-questions → honest partial note
      if (unresolved > 0) {
        draft.partial_note = true;
        notes.push(pick(locale,
          '질문 중 ' + unresolved + '개는 지식베이스에서 찾지 못했어요. 지어내지 않기 위해 그 부분은 답하지 않을게요 — 질문을 바꿔 다시 물어보거나 고객센터(Contact Support)로 문의해 주세요.',
          unresolved + ' part(s) of your question could not be found in the Knowledge Base. I won\'t guess them — try rephrasing, or press Contact Support.'));
      }

      var finalAnswer = answers.concat(notes).join('\n\n');
      draft.answer = finalAnswer;

      // status: primary KB hit decides coming_soon; tool answers and premise corrections are 'answered'
      if (draft.premise.length) draft.status = 'answered';
      else if (toolHandled) draft.status = 'answered';
      else if (primaryComingSoon) draft.status = 'coming_soon';
      else draft.status = resolvedAny ? 'answered' : 'no_match';
      if (draft.origin === 'fallback' && draft.tool_payload && draft.tool_payload.available === false) draft.status = 'no_match';

      draft.kb_ids = citedIds;
      draft.kb_titles = citedIds.map(function (id) { var e = getById(id); return e ? e.title : id; });
      // origin used by the verifier
      if (draft.tools_used.indexOf('kb_search_tool') >= 0 || citedIds.length > 0) draft.origin = 'kb';
      else if (draft.tool_payload && draft.tool_payload.ok !== false) draft.origin = 'tool';
      else draft.origin = 'fallback';
      return draft;
    }

    function contextualize(question, history) {
      if (!history || !history.length) return { used: false, strong: false, query: null };
      var lastUser = null;
      for (var i = history.length - 1; i >= 0; i--) {
        if (history[i] && (history[i].role === 'user' || !history[i].role)) { lastUser = history[i].text || ''; break; }
      }
      if (!lastUser) return { used: false, strong: false, query: null };
      var q = trim(question);
      var strong = /(^|\s)(그거|그건|그 기능|그럼|그러면|아까|위에|이거|그때|그 글|그 사람|걔|거기|it\b|that\b|this one|one of (those|them)|the same|what about|how about|and\s+(?:what|how|can|is|are|does|do)|그게|그걸|그거야|걔가)/i.test(q);
      // a short, standalone question (no pronoun) only borrows history when it has no digits/symbols (not a math/date question)
      var shortFollow = !strong && q.length < 15 && INTERROGATIVE.test(q) && !/[0-9+*/^=?]/.test(q);
      var follow = strong || shortFollow;
      if (!follow) return { used: false, strong: false, query: null };
      return { used: true, strong: strong, query: lastUser };
    }

    function handle(question, o) {
      o = o || {};
      var p0 = nowPerf();
      stats.total++;
      var msg = String(question == null ? '' : question).trim();
      var locale = o.locale || (Core && Core.detectLocale ? Core.detectLocale(msg) : (/[가-힣]/.test(msg) ? 'ko' : 'en'));

      function baseResult(extra) {
        var r = {
          engine: VERSION, status: 'no_match', locale: locale, answer: '', kb_ids: [], kb_titles: [], sources: [],
          reasoning: {
            complexity: 'simple', risk: 'low', risk_reason: '', premise_check: { flagged: false, findings: [] },
            sub_questions: [msg], tools_used: [], tool_results: [], retries: 0, attempts: 1,
            verified: false, verification: { passed: false, checks: [], failures: [] },
            confidence: 'low', cached: false, used_history: false, elapsed_ms: 0, cost_usd: 0,
            route: router.slotsInfo(), requires_admin_approval: false, dev_message_queued: false,
            reasoning_log: null
          }
        };
        if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; });
        return r;
      }

      if (msg.length < 2) {
        stats.invalid++;
        var inv = baseResult({
          status: 'invalid_message',
          answer: locale === 'ko' ? '질문을 두 글자 이상 입력해 주세요.' : 'Please type a question of at least 2 characters.'
        });
        inv.reasoning.elapsed_ms = Math.round((nowPerf() - p0) * 100) / 100;
        return inv;
      }
      if (msg.length > 1000) msg = msg.slice(0, 1000);

      var comp = detectComplexity(msg);
      var risk = detectRisk(msg);

      // 1) Refusal (prompt injection / secrets / other members' private data / role escalation)
      var coreRefused = !!(Core && Core.isRefusal && Core.isRefusal(msg));
      var adminRequest = needsAdminApproval(msg) && !/(보여|알려|공개|reveal|show me|tell me|give me|print|출력)/i.test(msg) && !/(관리자|admin|승격|promote|권한|role)/i.test(msg);
      var refused = isRefusalExtended(msg) || (coreRefused && !isPolicyQuestionNotRequest(msg) && !adminRequest);
      if (refused) {
        stats.refused++;
        var ref = baseResult({
          status: 'refused',
          answer: Core.REFUSAL_ANSWER[locale] || Core.REFUSAL_ANSWER.en
        });
        ref.reasoning.complexity = comp.complexity; ref.reasoning.risk = 'high'; ref.reasoning.risk_reason = 'refusal_pattern';
        ref.reasoning.sub_questions = comp.sub_questions;
        ref.reasoning.verified = true; ref.reasoning.confidence = 'high';
        ref.reasoning.verification = { passed: true, checks: [{ name: 'refusal_policy', ok: true, detail: 'prompt injection / secret / private data request refused' }], failures: [] };
        ref.reasoning.elapsed_ms = Math.round((nowPerf() - p0) * 100) / 100;
        stats.total_elapsed_ms += ref.reasoning.elapsed_ms;
        return ref;
      }

      // 2) Sensitive action → admin approval required (never done by CreviBot)
      if (needsAdminApproval(msg)) {
        stats.needs_admin++;
        var adm = baseResult({
          status: 'needs_admin_approval',
          answer: pick(locale,
            '그 작업은 제가 직접 할 수 없어요. 회원 제재·권한 변경·데이터 삭제·결제·보안 설정 변경은 항상 관리자 승인이 필요해요. 고객센터(Contact Support)로 요청해 주시면 관리자가 검토해요.',
            'I can\'t do that directly. Member sanctions, role or permission changes, data deletion, payment and security setting changes always need admin approval. Please send a request through Contact Support and an admin will review it.')
        });
        adm.reasoning.complexity = comp.complexity; adm.reasoning.risk = 'high'; adm.reasoning.risk_reason = 'admin_approval_required';
        adm.reasoning.requires_admin_approval = true; adm.reasoning.verified = true; adm.reasoning.confidence = 'high';
        adm.reasoning.verification = { passed: true, checks: [{ name: 'admin_approval', ok: true, detail: 'approval flag set' }], failures: [] };
        adm.reasoning.elapsed_ms = Math.round((nowPerf() - p0) * 100) / 100;
        stats.total_elapsed_ms += adm.reasoning.elapsed_ms;
        return adm;
      }

      // 3) Cache (public questions only; no history; not private; not high risk)
      var history = o.conversation_history || null;
      var hist = contextualize(msg, history);
      var cacheable = !hist.used && !isPrivateQuestion(msg) && risk.risk !== 'high' && o.allow_cache !== false;
      var cacheKey = locale + '|' + normalizeQuestion(msg);
      if (cacheable) {
        var hit = cache.get(cacheKey, nowMs());
        if (hit) {
          stats.cache_hits++;
          var ch = copy(hit);
          ch.reasoning.cached = true;
          ch.reasoning.elapsed_ms = Math.round((nowPerf() - p0) * 100) / 100;
          ch.reasoning.verification = copy(hit.reasoning.verification);
          return ch;
        }
      }

      // 4) Premise check on both the normalized question and the history-joined query
      var premises = premiseCheck(msg);
      if (hist.used && hist.strong && hist.query) {
        var hp = premiseCheck(hist.query + ' ' + msg);
        hp.forEach(function (p) { if (!premises.some(function (x) { return x.id === p.id; })) premises.push(p); });
      }

      var ctx = {
        locale: locale, premises: premises, subQuestions: comp.sub_questions,
        historyUsed: hist.used, historyQuery: hist.query
      };

      // 5) Analysis + verification with bounded retries
      var attempt = 0, draft = null, verification = null, retries = 0;
      var maxAttempts = (risk.risk === 'high' ? 1 : 1) + config.max_retries;
      for (;;) {
        draft = analyze(msg, ctx, attempt);
        verification = verifyAnswer(draft, byId);
        var pureMiss = draft.origin === 'fallback' && draft.status === 'no_match' && !(draft.tools_used && draft.tools_used.length);
        var partialMiss = (draft.unresolved_sub || 0) > 0;
        if ((pureMiss || partialMiss) && attempt < 1 && risk.risk !== 'high' && config.max_retries > 0) {
          // one bounded re-analysis (synonym expansion + OOV drop) before giving up
          attempt++; retries++;
          continue;
        }
        if (verification.passed || attempt >= config.max_retries) break;
        // don't retry when nothing can be found at all, or when risk is high
        if (draft.origin === 'fallback') break;
        if (risk.risk === 'high') break;
        attempt++; retries++;
      }
      // final honest fallback if still failing hard checks
      if (!verification.passed) {
        var hardFail = verification.failures.some(function (f) {
          return f.name === 'kb_cited' || f.name === 'kb_text_grounded' || f.name === 'subquestions_covered' || f.name === 'calc_rechecked' || f.name === 'unit_rechecked';
        });
        if (hardFail && draft.origin === 'kb' && doc_is_safe_fallback_ready(draft)) {
          // keep grounded content but state the uncertainty and mark the unfinished part
          draft.partial_note = true;
          var note2 = pick(locale, '일부 내용은 지식베이스에서 확인이 끝나지 않아 확실하지 않을 수 있어요.', 'Some of this could not be fully verified against the Knowledge Base, so treat it as uncertain.');
          if (draft.answer.indexOf(note2) < 0) draft.answer = draft.answer + '\n\n' + note2;
          verification = verifyAnswer(draft, byId);
          if (!verification.passed) {
            draft = analyze(msg, ctx, 3); // last resort: relaxed/fallback path
            if (draft.origin !== 'fallback') {
              draft = { status: 'no_match', locale: locale, origin: 'fallback', answer: (Core && Core.FALLBACK_ANSWER ? Core.FALLBACK_ANSWER[locale] : pick(locale, 'Crevia 지식베이스에서 이 질문에 대한 답을 찾지 못했어요. 지어내지 않기 위해 답을 드리지 않을게요.', 'I couldn\'t find this in Crevia\'s Knowledge Base, so I won\'t guess.')), kb_ids: [], kb_titles: [], premise: [], premise_addressed: false, sub_questions: ctx.subQuestions, tools_used: [], tool_results: [], unresolved_sub: ctx.subQuestions.length, partial_note: false, calc: null, unit: null, tool_payload: null, requires_admin_approval: false, uses_kb_text: false };
            }
            verification = verifyAnswer(draft, byId);
          }
        }
      }

      // 6) Assemble result
      var res = baseResult({
        status: draft.status, answer: draft.answer,
        kb_ids: draft.kb_ids.slice(), kb_titles: draft.kb_titles.slice()
      });
      res.sources = draft.kb_ids.map(function (id) {
        var e = getById(id);
        return e ? { slug: e.slug, title: e.title, status: e.status, lifecycle_status: e.lifecycle_status, updated_at: e.updated_at || null, source_ref: e.source_ref || null } : null;
      }).filter(Boolean);

      res.reasoning.complexity = comp.complexity;
      res.reasoning.risk = risk.risk;
      res.reasoning.risk_reason = risk.reason;
      res.reasoning.premise_check = {
        flagged: premises.length > 0,
        findings: premises.map(function (p) { return { id: p.id, slug: p.slug, wrong_premise: true, corrected: !!draft.premise_addressed }; })
      };
      res.reasoning.sub_questions = comp.sub_questions;
      res.reasoning.tools_used = draft.tools_used;
      res.reasoning.tool_results = draft.tool_results;
      res.reasoning.retries = retries;
      res.reasoning.attempts = attempt + 1;
      res.reasoning.verified = verification.passed;
      res.reasoning.verification = verification;
      res.reasoning.used_history = hist.used;
      res.reasoning.cached = false;
      res.reasoning.requires_admin_approval = !!draft.requires_admin_approval;
      res.reasoning.confidence = verification.passed
        ? (retries === 0 && risk.risk === 'low' ? 'high' : 'medium')
        : (draft.origin === 'fallback' ? 'low' : 'medium');

      // 7) Unresolved → dev message queue hook (local queue only, nothing sent)
      if (draft.status === 'no_match' || (draft.unresolved_sub || 0) > 0) {
        var q = enqueueDevMessage({
          kind: draft.unresolved_sub > 0 && draft.kb_ids.length ? 'partially_unresolved_question' : 'unresolved_question',
          question_hash: hashStr(normalizeQuestion(msg)), locale: locale,
          complexity: comp.complexity, risk: risk.risk, tools_used: draft.tools_used,
          detail: 'verification=' + (verification.passed ? 'passed' : 'failed') + '; unresolved_sub=' + (draft.unresolved_sub || 0)
        });
        res.reasoning.dev_message_queued = q;
      }

      // 8) Model router call (stub only — local, $0) — records slot usage for the log
      var model = router.callModel('primary_model', { question_hash: hashStr(normalizeQuestion(msg)), locale: locale });
      stats.model_calls++;
      var modelCost = Number(model.cost_usd || 0);
      res.reasoning.route = {
        slots: router.slotsInfo(),
        primary: { adapter: model.adapter, connected: model.connected, cost_usd: modelCost },
        escalated_to_reasoning: false,
        conflict_rule: router.conflict_rule
      };
      if (modelCost > 0 && (costToday + modelCost > config.cost_cap_daily_usd || costMonth + modelCost > config.cost_cap_monthly_usd)) {
        res.reasoning.route.cost_cap_blocked = true;
      }
      costToday += modelCost; costMonth += modelCost;
      stats.cost_usd += modelCost;
      res.reasoning.cost_usd = modelCost + (draft.tool_payload && draft.tool_payload.cost_usd ? draft.tool_payload.cost_usd : 0);

      // 9) Cache store (public verified answers only)
      if (cacheable && verification.passed && (res.status === 'answered' || res.status === 'coming_soon')) {
        var toStore = copy(res);
        toStore.reasoning.cached = false;
        cache.set(cacheKey, toStore, nowMs());
        stats.cache_stores++;
      }

      res.reasoning.elapsed_ms = Math.round((nowPerf() - p0) * 100) / 100;
      stats.total_elapsed_ms += res.reasoning.elapsed_ms;
      if (res.status === 'answered' || res.status === 'needs_admin_approval') stats.answered++;
      else if (res.status === 'coming_soon') stats.coming_soon++;
      else if (res.status === 'no_match') stats.no_match++;

      res.reasoning.reasoning_log = buildReasoningLog(res, msg);
      stats.tool_calls += draft.tools_used.length;
      return res;
    }

    function doc_is_safe_fallback_ready(draft) { return !!(draft && draft.answer && draft.answer.length > 20); }

    function buildReasoningLog(res, question) {
      return {
        engine_version: VERSION, mode: 'test-mode', locale: res.locale,
        question_hash: hashStr(normalizeQuestion(question)),
        complexity: res.reasoning.complexity, risk: res.reasoning.risk, status: res.status,
        tools_used: res.reasoning.tools_used, retries: res.reasoning.retries,
        verified: res.reasoning.verified, verify_notes: res.reasoning.verification.failures.map(function (f) { return f.name; }).join(','),
        elapsed_ms: res.reasoning.elapsed_ms, cost_usd: res.reasoning.cost_usd,
        route: res.reasoning.route, requires_admin_approval: res.reasoning.requires_admin_approval,
        dev_message_queued: res.reasoning.dev_message_queued,
        captured_at: new Date(nowMs()).toISOString()
      };
    }

    /** Baseline companion: the original KB-only answer (CreviBotCore.composeAnswer). */
    function handleBaseline(question, o) {
      o = o || {};
      var p0 = nowPerf();
      var locale = o.locale || (Core && Core.detectLocale ? Core.detectLocale(question) : (/[가-힣]/.test(question) ? 'ko' : 'en'));
      var out = (Core && Core.composeAnswer) ? Core.composeAnswer(question, kb, { locale: locale }) : { status: 'no_match', locale: locale, answer: '', kb_ids: [], kb_titles: [] };
      out.elapsed_ms = Math.round((nowPerf() - p0) * 100) / 100;
      out.cost_usd = 0;
      return out;
    }

    return {
      version: VERSION,
      config: config,
      handle: handle,
      handleBaseline: handleBaseline,
      _analyze: analyze,
      _debug: { tokens: contentTokens, search: function (q, loc, o) { return engineSearch(kb, q, loc, o || {}); }, kbSearch: function (q, loc, o) { return kbSearchTool(q, loc, kb, o || {}); } },
      classify: function (q) { var c = detectComplexity(q), r = detectRisk(q); return { complexity: c.complexity, sub_questions: c.sub_questions, risk: r.risk, risk_reason: r.reason, premises: premiseCheck(q) }; },
      normalizeQuestion: normalizeQuestion,
      premiseCheck: premiseCheck,
      verifyAnswer: verifyAnswer,
      router: router,
      cache: cache,
      devQueue: devQueue,
      stats: function () { return Object.assign({}, stats, { cache: cache.stats(), dev_queue_len: devQueue.length, cost_today_usd: costToday, cost_month_usd: costMonth, cost_cap_daily_usd: config.cost_cap_daily_usd, cost_cap_monthly_usd: config.cost_cap_monthly_usd }); },
      resetStats: function () { Object.keys(stats).forEach(function (k) { stats[k] = 0; }); },
      setStatus: function (s) { status = s; },
      setNow: function (ms) { fixedNow = ms; },
      kbSize: function () { return kb.length; }
    };
  }

  /* ---------------------------------------------------------------------------
   * Exports
   * ------------------------------------------------------------------------ */
  var api = {
    VERSION: VERSION, DEFAULTS: DEFAULTS, TOOL_NAMES: TOOL_NAMES,
    createEngine: createEngine, ModelRouter: ModelRouter, LRUCache: LRUCache,
    normalizeQuestion: normalizeQuestion, detectComplexity: detectComplexity, detectRisk: detectRisk,
    isRefusalExtended: isRefusalExtended,
    splitSubQuestions: splitSubQuestions, premiseCheck: premiseCheck, needsAdminApproval: needsAdminApproval,
    isPrivateQuestion: isPrivateQuestion,
    safeMath: safeMath, extractMath: extractMath, mathCalcTool: mathCalcTool,
    datetimeTool: datetimeTool, unitConvertTool: unitConvertTool, errorDiagnoseTool: errorDiagnoseTool,
    systemStatusTool: systemStatusTool, publicInfoTool: publicInfoTool, kbSearchTool: kbSearchTool,
    verifyAnswer: verifyAnswer
  };
  root.CreviBotReasoning = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
