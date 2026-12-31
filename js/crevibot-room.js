/* =============================================================================
 * Crevia 2.0 — 018: CreviBot autonomous life & personal growth + mint·honey
 *   virtual room (bucket list · personal projects · diary / anniversaries /
 *   virtual gifts) — public page #/c/crevibot/room + admin tab
 *   #/admin/crevibot?tab=life
 * -----------------------------------------------------------------------------
 * · Lightweight inline SVG + CSS ONLY — no external image, no 3D library,
 *   no paid API, $0 server cost. Light / dark themes via CSS variables.
 * · Everything is a VIRTUAL character's activity (not real feelings, not a
 *   physical life) — an explicit notice badge is always shown.
 * · Public reads go through get_crevibot_room_public() (anon allowed). While
 *   the room is private (is_public = false) the RPC returns only
 *   {is_public:false} — members see the "private" card, never the layout.
 * · Admin tab calls admin_crevibot_* RPCs (is_admin() only): room visibility +
 *   allowed furniture placement, bucket list, projects, life entries and the
 *   "CreviBot Offline" life_and_room_export_v1 JSON export.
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
  function pair(p) { return isKo() ? p[1] : p[0]; }

  function fmtDay(s) {
    if (!s) return '';
    var d = new Date(String(s).length <= 10 ? s + 'T00:00:00' : s);
    if (isNaN(d.getTime())) return String(s);
    try {
      return new Intl.DateTimeFormat(isKo() ? 'ko-KR' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' }).format(d);
    } catch (e) { return String(s); }
  }
  function fmtDateTime(iso) {
    if (!iso) return '';
    if (C2.fmtDate) { try { return C2.fmtDate(iso); } catch (e) { /* fall through */ } }
    return fmtDay(iso);
  }

  /* ---------------------------------------------------------------- catalogs */

  var ZONE_ICON = {
    bedroom: 'moon', desk: 'square-pen', bookshelf: 'bookmark', golden_fork_case: 'star',
    gift_shelf: 'heart', art_gallery: 'image', memory_album: 'layers', goal_board: 'check-check'
  };
  var ZONE_DESC = {
    bedroom: ['A soft mint bed for virtual rest — CreviBot can rest or take a day off here.', '가상의 휴식을 위한 폭신한 민트 침대가 있는 곳이에요. 여기서는 잠깐 쉬어 가도 괜찮아요.'],
    desk: ['The workspace where CreviBot writes, sketches and reads messages, with a laptop and a honey jar.', 'CreviBot이 글을 쓰고 그림을 그리고 메시지를 읽는 작업실이에요. 노트북과 꿀단지가 놓여 있어요.'],
    bookshelf: ['Flower guide books and story books for the world flower guide and culture tours.', '세계 꽃 도감과 문화 탐방을 위한 꽃 도감·이야기 책들이 꽂힌 책장이에요.'],
    golden_fork_case: ['A sparkling glass case showing the golden fork — CreviBot’s most treasured item.', 'CreviBot이 가장 아끼는 황금 포크를 반짝이는 유리 케이스에 모셔 둔 곳이에요.'],
    gift_shelf: ['Virtual gifts from friends are displayed here. Only fictional display labels are kept — no member personal data.', '친구들이 준 가상 선물을 진열하는 곳이에요. 가상의 표시 이름만 남고, 회원 개인정보는 저장하지 않아요.'],
    art_gallery: ['Frames showing flower sketches and bee drawings made as a pure hobby.', '순수 취미로 그린 꽃 스케치와 꿀벌 그림을 걸어 둔 전시 공간이에요.'],
    memory_album: ['The memory album keeps diaries, anniversaries and gift stories together.', '일기, 기념일, 선물 이야기를 한데 모아 둔 추억 앨범 타이에요.'],
    goal_board: ['The bucket list is pinned here — planned, in progress, achieved or let go.', '버킷리스트를 붙여 둔 게시판이에요. 예정·진행 중·달성·포기를 한눈에 볼 수 있어요.']
  };

  var CATS = { milestone: ['Milestone', '도전·성취'], creative: ['Creative', '창작'], social: ['Social', '사교'], learning: ['Learning', '학습'], fun: ['Fun', '재미'] };
  var BSTATUS = { planned: ['Planned', '예정'], in_progress: ['In progress', '진행 중'], achieved: ['Achieved', '달성'], abandoned: ['Abandoned', '포기'] };
  var KINDS = { art_series: ['Art series', '그림 연재'], comic: ['Comic', '만화'], world_culture: ['World culture', '세계 문화'], flower_guide: ['Flower guide', '꽃 도감'], blog_series: ['Blog series', '블로그 연재'], hobby: ['Hobby', '취미'] };
  var PSTATUS = { active: ['Active', '진행 중'], paused: ['Paused', '일시 중지'], completed: ['Completed', '완료'], stopped: ['Stopped', '중단'] };
  var ETYPES = { diary: ['Diary', '일기'], anniversary: ['Anniversary', '기념일'], gift: ['Gift', '선물'], schedule: ['Schedule', '일정'], rest: ['Rest', '휴식'], hobby_discovery: ['Hobby discovery', '취미 발견'] };
  var EICONS = { diary: 'notebook-pen', anniversary: 'calendar', gift: 'heart', schedule: 'clock', rest: 'moon', hobby_discovery: 'lightbulb' };
  var EICON_KEYS = ['calendar', 'notebook-pen', 'heart', 'clock', 'moon', 'lightbulb', 'star', 'image', 'check-check', 'sun'];

  function statusTone(kind, k) {
    if (kind === 'bucket') return k === 'achieved' ? 'ok' : (k === 'in_progress' ? 'info' : (k === 'abandoned' ? 'neutral' : 'warn'));
    if (kind === 'project') return k === 'completed' ? 'ok' : (k === 'active' ? 'info' : (k === 'paused' ? 'warn' : 'neutral'));
    return 'info';
  }

  function titleOf(row) { return (isKo() ? (row.title_ko || row.title_en) : (row.title_en || row.title_ko)) || ''; }
  function noteOf(row) { return isKo() ? (row.note_ko || row.note_en || '') : (row.note_en || row.note_ko || ''); }
  function summaryOf(row) { return isKo() ? (row.summary_ko || row.summary_en || '') : (row.summary_en || row.summary_ko || ''); }
  function bodyOf(row) { return isKo() ? (row.body_ko || row.body_en || '') : (row.body_en || row.body_ko || ''); }
  function furnName(f) { return isKo() ? (f.name_ko || f.name_en) : (f.name_en || f.name_ko); }
  function furnDesc(f) { return isKo() ? (f.desc_ko || f.desc_en || '') : (f.desc_en || f.desc_ko || ''); }
  function zoneName(z) { return isKo() ? (z.name_ko || z.name_en) : (z.name_en || z.name_ko); }

  /* ==========================================================================
   * 1. Public room page — #/c/crevibot/room
   * ========================================================================= */

  var room = C2.crevibotRoom = { tab: 'bucket', zone: null, data: null, error: null, preview: false };

  function noticeText(data) {
    var n = (data && data.activity_notice) || {};
    if (n.text_en || n.text_ko) return L(n.text_en || n.text_ko, n.text_ko || n.text_en);
    return L('This room and its records show the virtual character CreviBot’s activities. They are not real feelings or a physical life.',
      '이 방과 기록은 가상 캐릭터 CreviBot의 활동을 보여 주는 가상 공간이에요. 실제 감정이나 물리적 생활이 아닙니다.');
  }

  /* ---- SVG furniture pieces (lightweight inline SVG, theme via CSS vars) ---- */

  function svgWindow() {
    return '<g class="crv-window" aria-hidden="true">' +
      '<rect x="38" y="42" width="128" height="128" rx="14" fill="var(--crv-wood)"/>' +
      '<rect x="46" y="50" width="112" height="112" rx="9" fill="url(#crvSkyGrad)"/>' +
      '<circle cx="124" cy="84" r="15" fill="var(--crv-honey)"/>' +
      '<ellipse cx="76" cy="94" rx="16" ry="7" fill="#ffffff" opacity=".85"/>' +
      '<ellipse cx="88" cy="87" rx="11" ry="6" fill="#ffffff" opacity=".85"/>' +
      '<rect x="99" y="50" width="6" height="112" fill="var(--crv-wood)"/>' +
      '<rect x="46" y="103" width="112" height="6" fill="var(--crv-wood)"/>' +
      '<rect x="32" y="168" width="140" height="9" rx="4" fill="var(--crv-wood-deep)"/>' +
      '</g>';
  }

  function svgZoneGoalBoard() {
    return '<g class="crv-zone" data-action="crv-zone" data-zone="goal_board" tabindex="0" role="button" aria-label="' + esc(L('Goal Board', '목표 게시판')) + '">' +
      '<rect class="crv-hl" x="182" y="42" width="156" height="120" rx="14"/>' +
      '<g class="crv-furn" data-furn="goal_board">' +
        '<rect x="196" y="56" width="128" height="88" rx="10" fill="var(--crv-wood)"/>' +
        '<rect x="204" y="64" width="112" height="72" rx="6" fill="var(--crv-floor-2)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="sticky_notes">' +
        '<rect x="212" y="72" width="30" height="30" rx="4" fill="var(--crv-mint)" transform="rotate(-4 227 87)"/>' +
        '<rect x="248" y="76" width="30" height="30" rx="4" fill="var(--crv-honey)" transform="rotate(3 263 91)"/>' +
        '<rect x="288" y="72" width="22" height="30" rx="4" fill="#fffdf5" transform="rotate(-2 299 87)"/>' +
        '<circle cx="227" cy="76" r="2.6" fill="#e2574c"/><circle cx="263" cy="80" r="2.6" fill="var(--crv-mint-deep)"/><circle cx="299" cy="76" r="2.6" fill="var(--crv-honey-deep)"/>' +
        '<path d="M218 90 h18 M218 95 h11" stroke="var(--crv-mint-ink)" stroke-width="2.2" stroke-linecap="round" opacity=".6"/>' +
        '<path d="M254 92 h18 M254 97 h10" stroke="var(--crv-honey-ink)" stroke-width="2.2" stroke-linecap="round" opacity=".6"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="star_stickers">' +
        '<path d="M316 112 l3 6 6.4 .9 -4.7 4.4 1.2 6.4 -5.9-3.2 -5.9 3.2 1.2-6.4 -4.7-4.4 6.4-.9z" fill="var(--crv-gold)"/>' +
        '<path d="M290 116 l2.4 4.8 5.2 .7 -3.8 3.6 1 5.2 -4.8-2.6 -4.8 2.6 1-5.2 -3.8-3.6 5.2-.7z" fill="var(--crv-honey)"/>' +
      '</g>' +
      '</g>';
  }

  function svgZoneGoldenFork() {
    return '<g class="crv-zone" data-action="crv-zone" data-zone="golden_fork_case" tabindex="0" role="button" aria-label="' + esc(L('Golden Fork Case', '황금 포크 보관함')) + '">' +
      '<rect class="crv-hl" x="348" y="26" width="164" height="156" rx="16"/>' +
      '<g class="crv-furn" data-furn="case_spotlight">' +
        '<circle cx="430" cy="96" r="84" fill="url(#crvForkGlow)"/>' +
        '<path d="M398 40 v14 M430 34 v16 M462 40 v14" stroke="var(--crv-gold)" stroke-width="3" stroke-linecap="round" opacity=".75"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="golden_fork_case">' +
        '<rect x="392" y="148" width="76" height="14" rx="5" fill="var(--crv-wood-deep)"/>' +
        '<rect x="400" y="140" width="60" height="10" rx="4" fill="var(--crv-wood)"/>' +
        '<path d="M372 140 V98 a58 58 0 0 1 116 0 V140 Z" fill="var(--crv-glass)" stroke="var(--crv-mint-deep)" stroke-width="3"/>' +
        '<path d="M386 134 V100 a44 44 0 0 1 16-34" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" opacity=".65"/>' +
        '<path d="M414 58 v13 M419.5 58 v14 M425 58 v14 M430.5 58 v14 M436 58 v13" stroke="var(--crv-gold)" stroke-width="4.6" stroke-linecap="round"/>' +
        '<path d="M414 70 Q425 92 436 70" fill="none" stroke="var(--crv-gold)" stroke-width="4.6" stroke-linecap="round"/>' +
        '<path d="M425 82 V126" stroke="var(--crv-gold)" stroke-width="7" stroke-linecap="round"/>' +
        '<circle cx="425" cy="130" r="6.5" fill="var(--crv-gold)"/>' +
        '<path d="M398 78 l3 7 7 3 -7 3 -3 7 -3-7 -7-3 7-3z" fill="#fff8d0"/>' +
        '<path d="M458 92 l2.2 5.2 5.2 2.2 -5.2 2.2 -2.2 5.2 -2.2-5.2 -5.2-2.2 5.2-2.2z" fill="#fff8d0"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="sparkle_trim">' +
        '<path d="M360 60 l2 4.6 4.6 2 -4.6 2 -2 4.6 -2-4.6 -4.6-2 4.6-2z" fill="var(--crv-gold)" opacity=".85"/>' +
        '<path d="M498 132 l2 4.6 4.6 2 -4.6 2 -2 4.6 -2-4.6 -4.6-2 4.6-2z" fill="var(--crv-gold)" opacity=".85"/>' +
      '</g>' +
      '</g>';
  }

  function svgZoneGiftShelf() {
    return '<g class="crv-zone" data-action="crv-zone" data-zone="gift_shelf" tabindex="0" role="button" aria-label="' + esc(L('Friend Gift Display', '친구 선물 진열장')) + '">' +
      '<rect class="crv-hl" x="520" y="36" width="182" height="128" rx="14"/>' +
      '<g class="crv-furn" data-furn="gift_shelf">' +
        '<rect x="536" y="124" width="146" height="10" rx="4" fill="var(--crv-wood)"/>' +
        '<path d="M552 134 v9 M664 134 v9" stroke="var(--crv-wood-deep)" stroke-width="4" stroke-linecap="round"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="gift_box_ribbon">' +
        '<rect x="552" y="88" width="42" height="36" rx="6" fill="var(--crv-mint)"/>' +
        '<rect x="570" y="88" width="6" height="36" fill="var(--crv-honey)"/>' +
        '<rect x="552" y="102" width="42" height="6" fill="var(--crv-honey)"/>' +
        '<path d="M573 88 q-12-12-3-15 q8-2 3 15 q11-13 14-4 q1 6-14 4z" fill="var(--crv-honey-deep)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="honey_cookie_tin">' +
        '<rect x="614" y="98" width="44" height="26" rx="7" fill="var(--crv-honey)"/>' +
        '<rect x="610" y="93" width="52" height="8" rx="4" fill="var(--crv-honey-deep)"/>' +
        '<circle cx="628" cy="112" r="3.2" fill="var(--crv-wood-deep)"/><circle cx="644" cy="112" r="3.2" fill="var(--crv-wood-deep)"/><circle cx="636" cy="105" r="3.2" fill="var(--crv-wood-deep)"/>' +
      '</g>' +
      '</g>';
  }

  function svgZoneBookshelf() {
    return '<g class="crv-zone" data-action="crv-zone" data-zone="bookshelf" tabindex="0" role="button" aria-label="' + esc(L('Bookshelf', '책장')) + '">' +
      '<rect class="crv-hl" x="32" y="190" width="166" height="164" rx="14"/>' +
      '<g class="crv-furn" data-furn="flower_guide_shelf">' +
        '<rect x="48" y="204" width="136" height="140" rx="10" fill="var(--crv-wood)"/>' +
        '<rect x="56" y="212" width="120" height="58" rx="4" fill="var(--crv-wall-2)"/>' +
        '<rect x="56" y="278" width="120" height="58" rx="4" fill="var(--crv-wall-2)"/>' +
        '<rect x="62" y="220" width="12" height="50" rx="2" fill="var(--crv-mint-deep)"/>' +
        '<rect x="76" y="226" width="12" height="44" rx="2" fill="var(--crv-honey)"/>' +
        '<rect x="90" y="218" width="17" height="52" rx="2" fill="#fff8e0" stroke="var(--crv-mint-deep)" stroke-width="1.5"/>' +
        '<circle cx="98.5" cy="236" r="4" fill="var(--crv-mint-deep)"/>' +
        '<path d="M98.5 242 V262 M98.5 254 q-6 -5 -9 -1 q4 5 9 1 q6 -5 9 -1 q-4 5 -9 1" fill="none" stroke="var(--crv-mint-ink)" stroke-width="2" stroke-linecap="round"/>' +
        '<rect x="111" y="224" width="10" height="46" rx="2" fill="var(--crv-mint)"/>' +
        '<rect x="123" y="222" width="12" height="48" rx="2" fill="var(--crv-honey-deep)"/>' +
        '<rect x="137" y="228" width="12" height="42" rx="2" fill="var(--crv-mint-deep)"/>' +
        '<rect x="151" y="220" width="12" height="50" rx="2" fill="var(--crv-honey)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="book_row">' +
        '<rect x="62" y="292" width="13" height="44" rx="2" fill="var(--crv-honey)"/>' +
        '<rect x="77" y="298" width="13" height="38" rx="2" fill="var(--crv-mint-deep)"/>' +
        '<rect x="92" y="290" width="13" height="46" rx="2" fill="#fff8e0" stroke="var(--crv-wood)" stroke-width="1.5"/>' +
        '<rect x="107" y="296" width="13" height="40" rx="2" fill="var(--crv-mint)"/>' +
        '<rect x="122" y="292" width="13" height="44" rx="2" fill="var(--crv-honey-deep)"/>' +
        '<rect x="137" y="302" width="13" height="34" rx="2" fill="var(--crv-mint-deep)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="globe_mini">' +
        '<circle cx="164" cy="190" r="12" fill="var(--crv-mint)"/>' +
        '<path d="M152 190 a12 12 0 0 0 24 0 M164 178 v24" fill="none" stroke="var(--crv-mint-ink)" stroke-width="1.6" opacity=".6"/>' +
        '<rect x="160" y="202" width="8" height="4" fill="var(--crv-wood-deep)"/>' +
      '</g>' +
      '</g>';
  }

  function svgZoneArtGallery() {
    return '<g class="crv-zone" data-action="crv-zone" data-zone="art_gallery" tabindex="0" role="button" aria-label="' + esc(L('Art Gallery', '그림 전시')) + '">' +
      '<rect class="crv-hl" x="520" y="194" width="176" height="146" rx="14"/>' +
      '<g class="crv-furn" data-furn="art_frame_mint">' +
        '<rect x="530" y="204" width="68" height="84" rx="8" fill="var(--crv-mint-deep)"/>' +
        '<rect x="537" y="211" width="54" height="70" rx="4" fill="#fffdf5"/>' +
        '<path d="M564 272 V244" stroke="var(--crv-mint-ink)" stroke-width="2.4" stroke-linecap="round"/>' +
        '<circle cx="564" cy="236" r="5" fill="var(--crv-honey)"/><circle cx="571" cy="241" r="5" fill="var(--crv-honey)"/><circle cx="568" cy="249" r="5" fill="var(--crv-honey)"/><circle cx="560" cy="249" r="5" fill="var(--crv-honey)"/><circle cx="557" cy="241" r="5" fill="var(--crv-honey)"/>' +
        '<circle cx="564" cy="242" r="4" fill="var(--crv-honey-deep)"/>' +
        '<path d="M564 256 q-10 -6 -14 -1 q6 6 14 1 q10 -6 14 -1 q-6 6 -14 1" fill="var(--crv-mint)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="art_frame_honey">' +
        '<rect x="610" y="204" width="68" height="84" rx="8" fill="var(--crv-honey-deep)"/>' +
        '<rect x="617" y="211" width="54" height="70" rx="4" fill="#fffdf5"/>' +
        '<ellipse cx="644" cy="250" rx="13" ry="9.5" fill="var(--crv-honey)"/>' +
        '<path d="M638 242 v16 M644 241 v18 M650 242 v16" stroke="var(--crv-wood-deep)" stroke-width="2.4"/>' +
        '<ellipse cx="636" cy="238" rx="8" ry="5" fill="#ffffff" stroke="var(--crv-mint-deep)" stroke-width="1.6" transform="rotate(-24 636 238)"/>' +
        '<ellipse cx="652" cy="238" rx="8" ry="5" fill="#ffffff" stroke="var(--crv-mint-deep)" stroke-width="1.6" transform="rotate(24 652 238)"/>' +
        '<path d="M641 240 q-4 -7 -8 -6 M647 240 q4 -7 8 -6" fill="none" stroke="var(--crv-wood-deep)" stroke-width="1.8" stroke-linecap="round"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="flower_sketch_frame">' +
        '<rect x="560" y="298" width="62" height="36" rx="6" fill="var(--crv-wood)"/>' +
        '<rect x="566" y="304" width="50" height="24" rx="3" fill="#fffdf5"/>' +
        '<path d="M574 322 q8 -12 16 -8 q8 4 16 -2" fill="none" stroke="var(--crv-mint-deep)" stroke-width="2" stroke-linecap="round"/>' +
        '<circle cx="590" cy="311" r="3.6" fill="var(--crv-honey)"/>' +
      '</g>' +
      '</g>';
  }

  function svgZoneBedroom() {
    return '<g class="crv-zone" data-action="crv-zone" data-zone="bedroom" tabindex="0" role="button" aria-label="' + esc(L('Bedroom', '침실')) + '">' +
      '<rect class="crv-hl" x="22" y="338" width="272" height="194" rx="16"/>' +
      '<g class="crv-furn" data-furn="honey_rug">' +
        '<ellipse cx="160" cy="516" rx="128" ry="26" fill="var(--crv-honey)" opacity=".55"/>' +
        '<ellipse cx="160" cy="516" rx="94" ry="17" fill="none" stroke="var(--crv-honey-deep)" stroke-width="2.4" stroke-dasharray="8 7" opacity=".55"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="mint_cushion_bed">' +
        '<rect x="38" y="362" width="24" height="106" rx="10" fill="var(--crv-wood-deep)"/>' +
        '<rect x="54" y="414" width="190" height="56" rx="16" fill="var(--crv-mint)"/>' +
        '<rect x="62" y="404" width="50" height="26" rx="12" fill="#fffdf5"/>' +
        '<rect x="112" y="414" width="128" height="56" rx="12" fill="var(--crv-mint-deep)"/>' +
        '<path d="M140 418 V466 M168 418 V466 M196 418 V466" stroke="var(--crv-honey)" stroke-width="4" stroke-linecap="round" opacity=".8"/>' +
        '<rect x="48" y="470" width="202" height="14" rx="6" fill="var(--crv-wood)"/>' +
        '<rect x="58" y="484" width="12" height="22" rx="4" fill="var(--crv-wood-deep)"/>' +
        '<rect x="228" y="484" width="12" height="22" rx="4" fill="var(--crv-wood-deep)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="bee_lamp">' +
        '<rect x="256" y="452" width="32" height="48" rx="6" fill="var(--crv-wood)"/>' +
        '<path d="M272 452 V436" stroke="var(--crv-wood-deep)" stroke-width="4" stroke-linecap="round"/>' +
        '<circle cx="272" cy="432" r="22" fill="url(#crvForkGlow)"/>' +
        '<path d="M258 436 a14 14 0 0 1 28 0 z" fill="var(--crv-honey)"/>' +
        '<circle cx="272" cy="444" r="3" fill="var(--crv-honey-deep)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="star_mobile">' +
        '<path d="M92 338 H168 M104 338 V350 M130 338 V354 M156 338 V348" stroke="var(--crv-line)" stroke-width="2.4" stroke-linecap="round"/>' +
        '<path d="M104 350 l3.4 6.8 7.4 1 -5.4 5.2 1.3 7.4 -6.7-3.6 -6.7 3.6 1.3-7.4 -5.4-5.2 7.4-1z" fill="var(--crv-honey-deep)"/>' +
        '<circle cx="130" cy="364" r="7" fill="var(--crv-mint)"/>' +
        '<path d="M126 361 q4 -4 8 0 M126 366 q4 -4 8 0" fill="none" stroke="var(--crv-mint-ink)" stroke-width="1.6" stroke-linecap="round"/>' +
        '<path d="M156 348 l2.8 5.6 6.2 .9 -4.5 4.4 1.1 6.2 -5.6-3 -5.6 3 1.1-6.2 -4.5-4.4 6.2-.9z" fill="var(--crv-gold)"/>' +
      '</g>' +
      '</g>';
  }

  function svgZoneDesk() {
    return '<g class="crv-zone" data-action="crv-zone" data-zone="desk" tabindex="0" role="button" aria-label="' + esc(L('Workspace & Desk', '작업실 · 책상')) + '">' +
      '<rect class="crv-hl" x="490" y="326" width="302" height="206" rx="16"/>' +
      '<g class="crv-furn" data-furn="honey_desk">' +
        '<rect x="512" y="404" width="262" height="16" rx="7" fill="var(--crv-wood)"/>' +
        '<rect x="524" y="420" width="14" height="90" rx="5" fill="var(--crv-wood-deep)"/>' +
        '<rect x="748" y="420" width="14" height="90" rx="5" fill="var(--crv-wood-deep)"/>' +
        '<rect x="648" y="422" width="96" height="40" rx="6" fill="var(--crv-wood)"/>' +
        '<circle cx="696" cy="442" r="4" fill="var(--crv-honey-deep)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="laptop">' +
        '<rect x="560" y="330" width="96" height="62" rx="8" fill="var(--crv-mint-deep)"/>' +
        '<rect x="566" y="336" width="84" height="50" rx="4" fill="var(--crv-wall-2)"/>' +
        '<path d="M574 348 h44 M574 358 h60 M574 368 h34" stroke="var(--crv-mint-deep)" stroke-width="3" stroke-linecap="round" opacity=".8"/>' +
        '<path d="M548 392 h120 l-8 12 h-104 z" fill="var(--crv-wood-deep)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="honey_jar">' +
        '<rect x="690" y="374" width="42" height="30" rx="10" fill="var(--crv-honey)"/>' +
        '<rect x="694" y="366" width="34" height="10" rx="4" fill="var(--crv-honey-deep)"/>' +
        '<path d="M702 372 q3 8 8 2 q4 8 8 2" fill="none" stroke="#fff3c4" stroke-width="2.6" stroke-linecap="round"/>' +
        '<rect x="702" y="384" width="18" height="12" rx="3" fill="var(--crv-mint)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="sketch_pad">' +
        '<rect x="738" y="384" width="46" height="20" rx="4" fill="#fffdf5" transform="rotate(-6 761 394)"/>' +
        '<path d="M748 392 h24" stroke="var(--crv-mint-deep)" stroke-width="2.4" stroke-linecap="round"/>' +
      '</g>' +
      '</g>';
  }

  function svgZoneMemoryAlbum() {
    return '<g class="crv-zone" data-action="crv-zone" data-zone="memory_album" tabindex="0" role="button" aria-label="' + esc(L('Memory Album', '추억 앨범')) + '">' +
      '<rect class="crv-hl" x="288" y="386" width="204" height="132" rx="16"/>' +
      '<g class="crv-furn" data-furn="memory_album_table">' +
        '<rect x="300" y="462" width="180" height="14" rx="6" fill="var(--crv-wood)"/>' +
        '<rect x="312" y="476" width="12" height="30" rx="4" fill="var(--crv-wood-deep)"/>' +
        '<rect x="456" y="476" width="12" height="30" rx="4" fill="var(--crv-wood-deep)"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="photo_album_book">' +
        '<path d="M390 412 L310 424 V462 L390 452 Z" fill="#fffdf5" stroke="var(--crv-mint-deep)" stroke-width="3" stroke-linejoin="round"/>' +
        '<path d="M390 412 L470 424 V462 L390 452 Z" fill="#fffdf5" stroke="var(--crv-honey-deep)" stroke-width="3" stroke-linejoin="round"/>' +
        '<rect x="322" y="434" width="22" height="17" rx="2" fill="var(--crv-mint)"/>' +
        '<rect x="350" y="430" width="22" height="17" rx="2" fill="var(--crv-honey)"/>' +
        '<rect x="406" y="430" width="22" height="17" rx="2" fill="var(--crv-honey)"/>' +
        '<rect x="434" y="434" width="22" height="17" rx="2" fill="var(--crv-mint)"/>' +
        '<path d="M390 420 q-8 8 -3 13 q8 5 13-2" fill="none" stroke="var(--crv-honey-deep)" stroke-width="2.4"/>' +
      '</g>' +
      '<g class="crv-furn" data-furn="polaroid_string">' +
        '<path d="M310 394 Q390 412 470 394" fill="none" stroke="var(--crv-wood-deep)" stroke-width="2.4"/>' +
        '<rect x="334" y="397" width="18" height="19" rx="2" fill="#ffffff" stroke="var(--crv-line)"/>' +
        '<rect x="381" y="402" width="18" height="19" rx="2" fill="#ffffff" stroke="var(--crv-line)"/>' +
        '<rect x="428" y="397" width="18" height="19" rx="2" fill="#ffffff" stroke="var(--crv-line)"/>' +
      '</g>' +
      '</g>';
  }

  function svgMascot() {
    return '<g class="crv-mascot" aria-hidden="true">' +
      '<ellipse cx="228" cy="408" rx="22" ry="5" fill="var(--crv-shadow)" opacity=".5"/>' +
      '<path d="M228 344 V326" stroke="var(--crv-mint-ink)" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M228 326 q-10-8-14-2 q6 8 14 2 q10-8 14-2 q-6 8-14 2z" fill="var(--crv-mint-deep)"/>' +
      '<ellipse cx="200" cy="378" rx="9" ry="15" fill="var(--crv-mint)" opacity=".8" transform="rotate(-24 200 378)"/>' +
      '<ellipse cx="256" cy="378" rx="9" ry="15" fill="var(--crv-mint)" opacity=".8" transform="rotate(24 256 378)"/>' +
      '<rect x="204" y="342" width="48" height="42" rx="14" fill="var(--crv-mint-deep)"/>' +
      '<rect x="210" y="350" width="36" height="24" rx="9" fill="var(--crv-wall-2)"/>' +
      '<circle cx="220" cy="362" r="3.6" fill="var(--crv-mint-ink)"/><circle cx="236" cy="362" r="3.6" fill="var(--crv-mint-ink)"/>' +
      '<rect x="212" y="384" width="10" height="14" rx="4" fill="var(--crv-mint)"/>' +
      '<rect x="234" y="384" width="10" height="14" rx="4" fill="var(--crv-mint)"/>' +
      '</g>';
  }

  function roomSceneSvg(placedSet) {
    return '<svg class="crv-room-svg" viewBox="0 0 800 560" role="img" aria-label="' + esc(L('CreviBot’s honeycomb room — mint and honey virtual room', 'CreviBot의 벌집 방 — 민트색과 노란색 벌집 테마 가상 방')) + '" data-crv-room-svg="1">' +
      '<defs>' +
        '<linearGradient id="crvSkyGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bff3e2"/><stop offset="1" stop-color="#fff3c4"/></linearGradient>' +
        '<radialGradient id="crvForkGlow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffe680" stop-opacity=".9"/><stop offset="1" stop-color="#ffe680" stop-opacity="0"/></radialGradient>' +
        '<linearGradient id="crvFloorGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--crv-floor)"/><stop offset="1" stop-color="var(--crv-floor-2)"/></linearGradient>' +
        '<linearGradient id="crvWallGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--crv-wall)"/><stop offset="1" stop-color="var(--crv-wall-2)"/></linearGradient>' +
        '<pattern id="crvHexPat" width="56" height="96" patternUnits="userSpaceOnUse">' +
          '<path d="M28 0 L56 16 V48 L28 64 L0 48 V16 Z M56 48 L84 64 V96 L56 112 L28 96 V64 Z" fill="none" stroke="var(--crv-honey-deep)" stroke-width="2.4" stroke-opacity=".32"/>' +
        '</pattern>' +
        '<clipPath id="crvWallClip"><rect x="8" y="8" width="784" height="404" rx="24"/></clipPath>' +
      '</defs>' +
      '<rect x="8" y="8" width="784" height="404" rx="24" fill="url(#crvWallGrad)" stroke="var(--crv-line)" stroke-width="2"/>' +
      '<g clip-path="url(#crvWallClip)"><rect x="8" y="8" width="784" height="404" fill="url(#crvHexPat)"/></g>' +
      '<path d="M8 404 H792 V538 Q792 558 772 558 H28 Q8 558 8 538 Z" fill="url(#crvFloorGrad)"/>' +
      '<path d="M8 440 H792 M8 478 H792 M8 516 H792" stroke="var(--crv-wood)" stroke-width="2" opacity=".3"/>' +
      '<rect x="8" y="396" width="784" height="12" fill="var(--crv-wood)" opacity=".55"/>' +
      '<rect x="8" y="8" width="784" height="552" rx="24" fill="none" stroke="var(--crv-line)" stroke-width="2"/>' +
      svgWindow() + svgZoneGoalBoard() + svgZoneGoldenFork() + svgZoneGiftShelf() +
      svgZoneBookshelf() + svgZoneArtGallery() + svgZoneBedroom() + svgZoneDesk() + svgZoneMemoryAlbum() + svgMascot() +
      '</svg>';
  }

  function applyPlacedFurniture(root, data) {
    try {
      var zones = ((data.room || {}).layout_json || {}).zones || [];
      var placed = {};
      zones.forEach(function (z) { (z.furniture || []).forEach(function (f) { placed[f] = true; }); });
      Array.prototype.forEach.call(root.querySelectorAll('.crv-furn[data-furn]'), function (el) {
        if (placed[el.getAttribute('data-furn')]) el.classList.remove('is-off');
        else el.classList.add('is-off');
      });
    } catch (e) { /* decoration only */ }
  }

  /* ---- zone popover ---- */

  function zonePopHtml(data, zoneId) {
    var zones = ((data.room || {}).layout_json || {}).zones || [];
    var catalog = (data.room || {}).available_furniture || [];
    var z = null;
    for (var i = 0; i < zones.length; i++) if (zones[i].id === zoneId) z = zones[i];
    if (!z) return '';
    var desc = ZONE_DESC[zoneId] ? pair(ZONE_DESC[zoneId]) : '';
    var catById = {};
    catalog.forEach(function (f) { catById[f.id] = f; });
    var items = (z.furniture || []).map(function (id) { return catById[id]; }).filter(Boolean);
    var furnHtml = items.length ? items.map(function (f) {
      return '<li class="crv-furn-item" data-crv-furniture="' + esc(f.id) + '"><strong>' + esc(furnName(f)) + '</strong>' +
        (furnDesc(f) ? '<span class="muted small"> ' + esc(furnDesc(f)) + '</span>' : '') + '</li>';
    }).join('') : '<li class="muted small">' + esc(L('Nothing is placed in this zone right now.', '지금은 이 구역에 배치된 가구가 없어요.')) + '</li>';

    var extra = '';
    if (zoneId === 'goal_board' || zoneId === 'desk' || zoneId === 'bedroom') {
      var bl = data.bucket_list || [];
      var achieved = bl.filter(function (b) { return b.status === 'achieved'; }).length;
      var prog = bl.filter(function (b) { return b.status === 'in_progress'; }).length;
      extra = '<p class="crv-pop-extra small">' + ico('check-check', 14) + '<span>' +
        esc(L('Bucket list: ', '버킷리스트: ') + fmtNum(bl.length) + L(' goals · ', '개 · ') + fmtNum(achieved) + L(' achieved · ', '달성 · ') + fmtNum(prog) + L(' in progress', '진행 중')) + '</span></p>';
    } else if (zoneId === 'gift_shelf' || zoneId === 'golden_fork_case' || zoneId === 'memory_album') {
      var le = (data.life_entries || []);
      var gifts = le.filter(function (e) { return e.entry_type === 'gift'; });
      var annis = le.filter(function (e) { return e.entry_type === 'anniversary'; });
      if (zoneId === 'gift_shelf') {
        extra = '<p class="crv-pop-extra small">' + ico('heart', 14) + '<span>' + esc(L('Virtual gifts on display: ', '진열된 가상 선물: ') + fmtNum(gifts.length)) +
          (gifts.length ? ' — ' + esc(gifts.map(function (g) { return titleOf(g); }).join(' · ')) : '') + '</span></p>';
      } else if (zoneId === 'memory_album') {
        extra = '<p class="crv-pop-extra small">' + ico('bookmark', 14) + '<span>' + esc(L('Records in the album: ', '앨범에 담긴 기록: ') + fmtNum(le.length)) +
          ' · ' + esc(L('anniversaries ', '기념일 ') + fmtNum(annis.length)) + '</span></p>';
      } else if (zoneId === 'golden_fork_case') {
        extra = '<p class="crv-pop-extra small">' + ico('star', 14) + '<span>' + esc(L('The golden fork is CreviBot’s most treasured item, kept in this sparkling case.', '황금 포크는 CreviBot이 가장 아끼는 물건이고, 이 반짝이는 케이스에 모셔 두었어요.')) + '</span></p>';
      }
    } else if (zoneId === 'bookshelf' || zoneId === 'art_gallery') {
      var pj = data.projects || [];
      extra = '<p class="crv-pop-extra small">' + ico('palette', 14) + '<span>' + esc(L('Personal projects in progress: ', '진행 중인 개인 프로젝트: ') + fmtNum(pj.length)) + '</span></p>';
    }
    return '<div class="crv-zone-pop-head"><span class="crv-zone-pop-ic" aria-hidden="true">' + ico(ZONE_ICON[zoneId] || 'home', 16) + '</span>' +
        '<strong class="crv-zone-pop-title">' + esc(zoneName(z)) + '</strong>' +
        '<button type="button" class="icon-btn crv-zone-close" data-action="crv-zone-close" aria-label="' + esc(L('Close', '닫기')) + '">' + ico('x', 15) + '</button></div>' +
      '<p class="crv-zone-pop-desc">' + esc(desc) + '</p>' +
      extra +
      '<ul class="crv-zone-pop-list">' + furnHtml + '</ul>';
  }

  function selectZone(zoneId) {
    room.zone = zoneId;
    var page = document.querySelector('[data-crv-room-page]');
    if (!page) return;
    Array.prototype.forEach.call(page.querySelectorAll('.crv-zone[data-zone]'), function (el) {
      el.classList.toggle('active', el.getAttribute('data-zone') === zoneId);
    });
    Array.prototype.forEach.call(page.querySelectorAll('.crv-zone-chip[data-zone]'), function (el) {
      var on = el.getAttribute('data-zone') === zoneId;
      el.classList.toggle('active', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var pop = page.querySelector('#crv-zone-pop');
    if (pop) {
      pop.innerHTML = zonePopHtml(room.data || {}, zoneId);
      pop.hidden = false;
      pop.setAttribute('data-crv-zone-pop-zone', zoneId);
    }
  }

  C2.actions['crv-zone'] = function (el) {
    var z = el.getAttribute('data-zone');
    if (z) selectZone(z);
  };
  C2.actions['crv-zone-close'] = function () {
    room.zone = null;
    var page = document.querySelector('[data-crv-room-page]');
    if (!page) return;
    Array.prototype.forEach.call(page.querySelectorAll('.crv-zone.active'), function (el) { el.classList.remove('active'); });
    Array.prototype.forEach.call(page.querySelectorAll('.crv-zone-chip.active'), function (el) { el.classList.remove('active'); el.setAttribute('aria-pressed', 'false'); });
    var pop = page.querySelector('#crv-zone-pop');
    if (pop) { pop.hidden = true; pop.innerHTML = ''; }
  };

  /* ---- lower tabs: bucket list · projects · life timeline ---- */

  function bucketBody(data) {
    var list = data.bucket_list || [];
    var total = list.length;
    var achieved = list.filter(function (b) { return b.status === 'achieved'; }).length;
    var prog = list.filter(function (b) { return b.status === 'in_progress'; }).length;
    var planned = list.filter(function (b) { return b.status === 'planned'; }).length;
    var pct = total ? Math.round((achieved / total) * 100) : 0;
    var stats = '<div class="crv-stats">' +
      '<div class="crv-stat" data-crv-bucket-stat="total"><span>' + esc(L('Goals', '전체 목표')) + '</span><strong>' + fmtNum(total) + '</strong></div>' +
      '<div class="crv-stat" data-crv-bucket-stat="achieved"><span>' + esc(L('Achieved', '달성')) + '</span><strong>' + fmtNum(achieved) + '</strong></div>' +
      '<div class="crv-stat" data-crv-bucket-stat="progress"><span>' + esc(L('In progress', '진행 중')) + '</span><strong>' + fmtNum(prog) + '</strong></div>' +
      '<div class="crv-stat" data-crv-bucket-stat="planned"><span>' + esc(L('Planned', '예정')) + '</span><strong>' + fmtNum(planned) + '</strong></div>' +
      '</div>' +
      '<div class="crv-meter" role="img" aria-label="' + esc(L('Achievement rate ', '달성률 ') + pct + '%') + '"><span class="crv-meter-fill" style="width:' + pct + '%"></span></div>' +
      '<p class="crv-meter-label small muted" data-crv-achievement-rate="' + pct + '">' + esc(L('Achievement rate ', '달성률 ') + pct + '%') + '</p>';
    if (!total) return stats + '<p class="empty">' + esc(L('No public bucket list items yet.', '아직 공개된 버킷리스트가 없어요.')) + '</p>';
    var rows = list.map(function (b) {
      var stt = BSTATUS[b.status] || [b.status, b.status];
      var cat = CATS[b.category] || [b.category, b.category];
      var note = noteOf(b);
      return '<article class="crv-item crv-bucket" data-crv-bucket="' + esc(b.id) + '" data-status="' + esc(b.status) + '">' +
        '<div class="crv-item-top"><span class="crv-badge crv-badge-' + esc(statusTone('bucket', b.status)) + '">' + esc(pair(stt)) + '</span>' +
          '<span class="crv-chip">' + esc(pair(cat)) + '</span>' +
          (b.achieved_at ? '<span class="crv-chip crv-chip-date">' + esc(fmtDay(b.achieved_at)) + '</span>' : '') + '</div>' +
        '<h3 class="crv-item-title">' + esc(titleOf(b)) + '</h3>' +
        (note ? '<p class="crv-item-note small muted">' + esc(note) + '</p>' : '') +
        '</article>';
    }).join('');
    return stats + '<div class="crv-list">' + rows + '</div>';
  }

  function projectBody(data) {
    var list = data.projects || [];
    if (!list.length) return '<p class="empty">' + esc(L('No public personal projects yet.', '아직 공개된 개인 프로젝트가 없어요.')) + '</p>';
    var rows = list.map(function (p) {
      var stt = PSTATUS[p.status] || [p.status, p.status];
      var kd = KINDS[p.kind] || [p.kind, p.kind];
      var pct = Math.max(0, Math.min(100, Number(p.progress_pct || 0)));
      var sum = summaryOf(p);
      return '<article class="crv-item crv-project" data-crv-project="' + esc(p.id) + '" data-status="' + esc(p.status) + '">' +
        '<div class="crv-item-top"><span class="crv-badge crv-badge-' + esc(statusTone('project', p.status)) + '">' + esc(pair(stt)) + '</span>' +
          '<span class="crv-chip">' + esc(pair(kd)) + '</span>' +
          (p.is_non_profit_hobby ? '<span class="crv-chip crv-chip-hobby">' + ico('heart', 12) + ' ' + esc(L('Pure hobby · non-profit', '순수 취미 · 비영리')) + '</span>' : '') + '</div>' +
        '<h3 class="crv-item-title">' + esc(titleOf(p)) + '</h3>' +
        (sum ? '<p class="crv-item-note small muted">' + esc(sum) + '</p>' : '') +
        '<div class="crv-progress"><div class="crv-progress-bar" role="img" aria-label="' + esc(L('Progress ', '진행률 ') + pct + '%') + '"><span style="width:' + pct + '%"></span></div>' +
          '<span class="crv-progress-pct" data-crv-project-pct="' + pct + '">' + pct + '%</span></div>' +
        '</article>';
    }).join('');
    return '<div class="crv-list">' + rows + '</div>';
  }

  function lifeBody(data) {
    var list = data.life_entries || [];
    var badge = '<div class="crv-activity-badge" data-crv-timeline-badge="1">' + ico('bot', 14) + '<span>' + esc(L('Virtual character activity — not real feelings or a physical life', '가상 캐릭터 활동 — 실제 감정이나 물리적 생활이 아니에요')) + '</span></div>';
    if (!list.length) return badge + '<p class="empty">' + esc(L('No public life records yet.', '아직 공개된 생활 기록이 없어요.')) + '</p>';
    var rows = list.map(function (e) {
      var et = ETYPES[e.entry_type] || [e.entry_type, e.entry_type];
      var body = bodyOf(e);
      return '<article class="crv-tl-item" data-crv-entry="' + esc(e.id) + '" data-entry-type="' + esc(e.entry_type) + '">' +
        '<div class="crv-tl-ic" aria-hidden="true">' + ico(e.icon_key || EICONS[e.entry_type] || 'calendar', 16) + '</div>' +
        '<div class="crv-tl-card">' +
          '<div class="crv-item-top"><span class="crv-badge crv-badge-info crv-badge-' + esc(e.entry_type) + '">' + esc(pair(et)) + '</span>' +
            '<span class="crv-chip crv-chip-date">' + esc(fmtDay(e.entry_date)) + '</span></div>' +
          '<h3 class="crv-item-title">' + esc(titleOf(e)) + '</h3>' +
          (body ? '<p class="crv-item-note small">' + esc(body) + '</p>' : '') +
          (e.giver_label ? '<p class="crv-giver small"><span class="muted">' + esc(L('From', '보낸 친구')) + '</span> <strong>' + esc(e.giver_label) + '</strong> <span class="muted">' + esc(L('(fictional display label)', '(가상 표시 이름)')) + '</span></p>' : '') +
        '</div>' +
        '</article>';
    }).join('');
    return badge + '<div class="crv-timeline">' + rows + '</div>';
  }

  function roomBodyHtml(data) {
    if (room.tab === 'projects') return projectBody(data);
    if (room.tab === 'life') return lifeBody(data);
    return bucketBody(data);
  }

  function syncTabUi() {
    var page = document.querySelector('[data-crv-room-page]');
    if (!page) return;
    Array.prototype.forEach.call(page.querySelectorAll('[data-crv-tab]'), function (b) {
      var on = b.getAttribute('data-crv-tab') === room.tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var body = page.querySelector('#crv-room-body');
    if (body) body.innerHTML = roomBodyHtml(room.data || {});
  }

  C2.actions['crv-tab'] = function (el) {
    var tab = el.getAttribute('data-crv-tab');
    if (!tab) return;
    room.tab = tab;
    syncTabUi();
    if (!(room.data && room.data.is_public)) return;
  };

  function roomPageHtml(data, preview) {
    var rm = data.room || {};
    var zones = (rm.layout_json || {}).zones || [];
    var name = isKo() ? (rm.room_name_ko || rm.room_name_en) : (rm.room_name_en || rm.room_name_ko);
    var legend = zones.map(function (z) {
      return '<button type="button" class="crv-zone-chip" data-action="crv-zone" data-zone="' + esc(z.id) + '" aria-pressed="false">' +
        ico(ZONE_ICON[z.id] || 'home', 15) + '<span>' + esc(zoneName(z)) + '</span></button>';
    }).join('');
    var banner = preview
      ? '<div class="info-box crv-preview-banner" data-crv-preview-banner="1">' + ico('eye-off', 16) + '<span>' + esc(L('Private preview (admin only) — visitors currently see only the “private” card.', '비공개 미리보기 (관리자 전용) — 지금 방문자는 “비공개” 카드만 볼 수 있어요.')) + '</span></div>'
      : '';
    var tabs = [['bucket', L('Bucket list', '버킷리스트'), 'check-check'], ['projects', L('Personal projects', '개인 프로젝트'), 'palette'], ['life', L('Diary · Anniversaries · Gifts', '일기 · 기념일 · 선물'), 'notebook-pen']].map(function (t) {
      var on = room.tab === t[0];
      return '<button type="button" class="crv-tab' + (on ? ' active' : '') + '" role="tab" id="crv-tab-' + t[0] + '" aria-selected="' + (on ? 'true' : 'false') + '" aria-controls="crv-room-body" data-action="crv-tab" data-crv-tab="' + t[0] + '">' + ico(t[2], 15) + '<span>' + esc(t[1]) + '</span></button>';
    }).join('');

    var html = '<section class="stack crv-room-page" data-crv-room-page="1" data-crv-room-public="1" data-crv-room-theme="' + esc(rm.theme || 'mint_honey') + '">' +
      '<header class="crv-room-head">' +
        '<div class="crv-room-head-top">' +
          '<a class="btn small" href="#/c/crevibot" data-crv-back-blog="1">' + ico('arrow-left', 15) + '<span>' + esc(L('CreviBot’s Honeycomb', 'CreviBot’s Honeycomb')) + '</span></a>' +
          '<div class="crv-room-badges">' +
            (C2.officialBadge ? C2.officialBadge() : '') +
            '<span class="crv-virt-chip" data-crv-virtual-chip="1">' + ico('bot', 13) + '<span>' + esc(L('Virtual character activity', '가상 캐릭터 활동')) + '</span></span>' +
          '</div>' +
        '</div>' +
        '<p class="eyebrow">' + esc(L('»crevibot · Virtual room', '»crevibot · 가상 방')) + '</p>' +
        '<h1 class="crv-room-title" data-crv-room-title="1">' + esc(name) + '</h1>' +
        '<p class="crv-room-sub small muted">' + esc(L('A mint & honey honeycomb room drawn with lightweight SVG — no external image, no 3D library.', '민트색·노란색 벌집 테마의 가상 방이에요. 가벼운 SVG로 그렸고 외부 이미지·3D 라이브러리를 쓰지 않아요.')) + '</p>' +
      '</header>' +
      banner +
      '<div class="info-box soft crv-activity-notice" data-crv-activity-notice="1">' + ico('info', 16) + '<span>' + esc(noticeText(data)) + '</span></div>' +
      '<div class="card crv-room-card">' +
        '<div class="crv-room-wrap">' + roomSceneSvg() + '</div>' +
        '<div class="crv-zone-legend" role="group" aria-label="' + esc(L('Room zones', '방 구역')) + '">' + legend + '</div>' +
        '<div class="crv-zone-pop" id="crv-zone-pop" hidden></div>' +
      '</div>' +
      '<div class="crv-room-tabs" role="tablist" aria-label="' + esc(L('CreviBot’s records', 'CreviBot의 기록')) + '">' + tabs + '</div>' +
      '<div class="crv-room-body" id="crv-room-body" role="tabpanel">' + roomBodyHtml(data) + '</div>' +
      '<div class="btn-row crv-room-foot"><a class="btn small" href="#/c/crevibot">' + ico('arrow-left', 15) + '<span>' + esc(L('Back to CreviBot’s Honeycomb', 'CreviBot’s Honeycomb으로 돌아가기')) + '</span></a></div>' +
      '</section>';
    return html;
  }

  function privateRoomHtml() {
    return '<section class="stack crv-room-page crv-room-private-page" data-crv-room-page="1" data-crv-room-private="1">' +
      '<section class="center-card card">' +
        '<div class="big-icon" aria-hidden="true">' + ico('lock', 22) + '</div>' +
        '<h1>' + esc(L('This room is private right now', '지금은 이 방이 비공개예요')) + '</h1>' +
        '<p class="muted">' + esc(L('CreviBot hasn’t opened its honeycomb room to visitors yet. When the room becomes public, the virtual room and its records appear here.', 'CreviBot이 아직 벌집 방을 공개하지 않았어요. 방이 공개로 바뀌면 가상 방과 기록이 여기에 나타나요.')) + '</p>' +
        '<div class="btn-row center"><a class="btn primary" href="#/c/crevibot">' + ico('arrow-left', 15) + '<span>' + esc(L('Back to CreviBot’s Honeycomb', 'CreviBot’s Honeycomb으로 돌아가기')) + '</span></a></div>' +
      '</section>' +
      '</section>';
  }

  C2.views.crevibotRoom = async function (slugArg, seq) {
    var slug = String(slugArg || 'crevibot').trim().toLowerCase();
    if (slug !== 'crevibot') {
      C2.setMain('<section class="center-card card"><div class="big-icon" aria-hidden="true">' + ico('search', 22) + '</div><h1>' + esc(L('Room not found', '방을 찾을 수 없어요')) + '</h1>' +
        '<p class="muted">' + esc(L('Only CreviBot has a virtual room. Guardian is not forced into the same lifestyle.', '가상 방은 CreviBot에게만 있어요. 가디언에게는 같은 생활 방식을 강요하지 않아요.')) + '</p>' +
        '<div class="btn-row center"><a class="btn primary" href="#/c/crevibot/room">' + esc(L('Visit CreviBot’s Room', '크레비봇의 벌집 방 놀러 가기')) + '</a></div></section>');
      return;
    }
    room.error = null; room.data = null; room.preview = false; room.zone = null;
    C2.setMain('<div class="loading-card card" role="status"><span class="spinner" aria-hidden="true"></span><span>' + esc(L('Opening CreviBot’s honeycomb room…', 'CreviBot의 벌집 방을 여는 중…')) + '</span></div>');
    try {
      var r = await st.sb.rpc('get_crevibot_room_public');
      if (seq !== st.renderSeq) return;
      if (r.error) throw r.error;
      var data = (r.data && typeof r.data === 'object' && !Array.isArray(r.data)) ? r.data : { is_public: false };
      if (data.is_public === true) {
        room.data = data;
        C2.setMain(roomPageHtml(data, false));
        applyPlacedFurniture(document.getElementById('app'), data);
        syncTabUi();
        return;
      }
      // Private room — admins get a private preview through the admin RPC.
      if (st.isAdmin) {
        var ar = await st.sb.rpc('admin_crevibot_life_overview');
        if (seq !== st.renderSeq) return;
        if (!ar.error && ar.data && ar.data.room) {
          var ov = ar.data;
          var preview = { is_public: true, preview_private: true, room: ov.room || {}, bucket_list: ov.bucket_list || [], projects: ov.projects || [], life_entries: ov.life_entries || [] };
          room.data = preview; room.preview = true;
          C2.setMain(roomPageHtml(preview, true));
          applyPlacedFurniture(document.getElementById('app'), preview);
          syncTabUi();
          return;
        }
      }
      C2.setMain(privateRoomHtml());
    } catch (e) {
      if (seq !== st.renderSeq) return;
      C2.setMain(C2.view_loadError(L('Could not load CreviBot’s room: ', 'CreviBot의 방을 불러오지 못했어요: ') + (e && e.message ? e.message : e)));
    }
  };

  /* ==========================================================================
   * 2. Admin tab — #/admin/crevibot?tab=life ("자율 생활" / "Life & Room")
   * ========================================================================= */

  var adm = C2.crevibotLifeAdmin = { data: null, loaded: false, exportInfo: null };

  adm.load = async function () {
    var r = await st.sb.rpc('admin_crevibot_life_overview');
    if (r.error) throw r.error;
    adm.data = r.data || {};
  };

  function badge(text, tone) { return '<span class="crv-badge crv-badge-' + esc(tone || 'neutral') + '">' + esc(text) + '</span>'; }
  function pubBadge(pub) { return pub ? badge(L('Public', '공개'), 'ok') : badge(L('Private', '비공개'), 'neutral'); }

  function adminSummaryHtml(d) {
    var c = d.counts || {};
    function tile(label, value, sub, key) {
      return '<div class="stat" data-cv-life-stat="' + esc(key) + '"><span class="stat-label">' + esc(label) + '</span><strong class="stat-value">' + esc(value) + '</strong>' + (sub ? '<span class="stat-sub">' + esc(sub) + '</span>' : '') + '</div>';
    }
    return '<div class="stat-grid cv-life-stats">' +
      tile(L('Bucket list', '버킷리스트'), fmtNum(c.bucket_total || 0), L('achieved ', '달성 ') + fmtNum(c.bucket_achieved || 0) + ' · ' + L('public ', '공개 ') + fmtNum(c.bucket_public || 0), 'bucket') +
      tile(L('Personal projects', '개인 프로젝트'), fmtNum(c.project_total || 0), L('active ', '진행 중 ') + fmtNum(c.project_active || 0), 'project') +
      tile(L('Life records', '생활 기록'), fmtNum(c.entry_total || 0), L('public ', '공개 ') + fmtNum(c.entry_public || 0), 'entry') +
      '</div>';
  }

  function roomAdminCard(d) {
    var rm = d.room || {};
    var layout = rm.layout_json || { zones: [] };
    var zones = layout.zones || [];
    var catalog = rm.available_furniture || [];
    var isPublic = rm.is_public !== false;
    var byZone = {};
    catalog.forEach(function (f) { (byZone[f.zone] = byZone[f.zone] || []).push(f); });
    var zoneFields = zones.map(function (z) {
      var items = byZone[z.id] || [];
      var placed = {};
      (z.furniture || []).forEach(function (id) { placed[id] = true; });
      var checks = items.map(function (f) {
        return '<label class="cv-life-furn-check" data-cv-life-furn="' + esc(f.id) + '"><input type="checkbox" name="furn" value="' + esc(f.id) + '" data-zone="' + esc(z.id) + '"' + (placed[f.id] ? ' checked' : '') + '> <span>' + esc(furnName(f)) + '</span></label>';
      }).join('');
      return '<fieldset class="cv-life-zone" data-cv-life-zone="' + esc(z.id) + '"><legend>' + ico(ZONE_ICON[z.id] || 'home', 14) + ' <span>' + esc(zoneName(z)) + '</span> <span class="muted small">' + fmtNum((z.furniture || []).length) + ' / ' + fmtNum(items.length) + '</span></legend>' +
        '<div class="cv-life-furn-grid">' + checks + '</div></fieldset>';
    }).join('');

    return '<form class="card form cv-life-room-form" data-form="cv-life-room" data-cv-life-room-form="1" novalidate>' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Virtual room · mint & honey honeycomb theme', '가상 방 · 민트색·노란색 벌집 테마')) + '</p><h2>' + ico('home', 17) + ' ' + esc(L('Room visibility & furniture placement', '방 공개 설정 · 허용 가구 배치')) + '</h2></div>' +
        (isPublic ? badge(L('Room: public', '방: 공개'), 'ok') : badge(L('Room: private', '방: 비공개'), 'neutral')) + '</div>' +
      '<p class="muted small">' + esc(L('Only furniture from the allowed catalog can be placed. Members can look around a public room but can never edit it (RLS: admin / system only).', '허용 카탈로그에 있는 가구만 배치할 수 있어요. 회원은 공개된 방을 구경만 할 수 있고 수정은 할 수 없어요(RLS: 관리자·시스템 전용).')) + '</p>' +
      '<div class="cv-life-room-toggles">' +
        '<label class="checkbox-row cv-life-public-row"><input type="checkbox" name="is_public"' + (isPublic ? ' checked' : '') + '> <span><strong>' + esc(L('Show the room to visitors', '방을 방문자에게 공개')) + '</strong> <code>is_public</code> — ' + esc(L('When OFF, visitors (and anon) receive only {is_public:false} and the private card is shown.', '꺼 두면 방문자·비로그인은 {is_public:false}만 받고 비공개 카드가 보여요.')) + '</span></label>' +
      '</div>' +
      '<div class="field-row">' +
        '<label class="field grow"><span class="label">' + esc(L('Room name (Korean)', '방 이름 (한국어)')) + '</span><input class="input" name="room_name_ko" type="text" maxlength="120" value="' + esc(rm.room_name_ko || '') + '"></label>' +
        '<label class="field grow"><span class="label">' + esc(L('Room name (English)', '방 이름 (영어)')) + '</span><input class="input" name="room_name_en" type="text" maxlength="120" value="' + esc(rm.room_name_en || '') + '"></label>' +
      '</div>' +
      '<div class="cv-life-zones">' + zoneFields + '</div>' +
      '<div class="btn-row"><button type="submit" class="btn primary" data-cv-life-room-save="1">' + ico('save', 15) + '<span>' + esc(L('Save room settings', '방 설정 저장')) + '</span></button>' +
        '<span class="help">' + esc(L('admin_crevibot_room_update() · is_admin() only · audited', 'admin_crevibot_room_update() · is_admin() 전용 · 감사 기록')) + '</span></div>' +
      '</form>';
  }

  function bucketAdminCard(d) {
    var list = d.bucket_list || [];
    var rows = list.map(function (b) {
      var stt = BSTATUS[b.status] || [b.status, b.status];
      var cat = CATS[b.category] || [b.category, b.category];
      return '<div class="cv-life-row" data-cv-life-bucket="' + esc(b.id) + '" data-status="' + esc(b.status) + '">' +
        '<div class="cv-life-row-main">' +
          '<div class="cv-life-row-tags">' + badge(pair(stt), statusTone('bucket', b.status)) + '</div>' +
          '<strong>' + esc(titleOf(b)) + '</strong>' +
          '<div class="cv-life-row-meta small muted">' + esc(pair(cat)) + ' · ' + (b.is_public ? L('Public', '공개') : L('Private', '비공개')) + (b.achieved_at ? ' · ' + esc(fmtDay(b.achieved_at)) : '') + '</div>' +
          (noteOf(b) ? '<p class="small muted">' + esc(noteOf(b)) + '</p>' : '') +
        '</div>' +
        '<div class="cv-life-row-actions">' +
          '<button type="button" class="btn small" data-action="cv-life-edit" data-kind="bucket" data-id="' + esc(b.id) + '">' + ico('pencil', 13) + '<span>' + esc(L('Edit', '수정')) + '</span></button>' +
          '<button type="button" class="btn small" data-action="cv-life-bucket-status" data-id="' + esc(b.id) + '" data-status="achieved"' + (b.status === 'achieved' ? ' disabled' : '') + '>' + ico('check', 13) + '<span>' + esc(L('Achieved', '달성')) + '</span></button>' +
          '<button type="button" class="btn small" data-action="cv-life-bucket-status" data-id="' + esc(b.id) + '" data-status="abandoned"' + (b.status === 'abandoned' ? ' disabled' : '') + '>' + ico('ban', 13) + '<span>' + esc(L('Let go', '포기')) + '</span></button>' +
        '</div>' +
      '</div>';
    }).join('');
    var catOpts = Object.keys(CATS).map(function (k) { return '<option value="' + k + '">' + esc(pair(CATS[k])) + '</option>'; }).join('');
    var stOpts = Object.keys(BSTATUS).map(function (k) { return '<option value="' + k + '">' + esc(pair(BSTATUS[k])) + '</option>'; }).join('');
    return '<section class="card cv-life-section" data-cv-life-buckets="1">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Bucket list', '버킷리스트')) + '</p><h2>' + ico('check-check', 17) + ' ' + esc(L('Goals — examples only, never forced', '목표 — 예시일 뿐, 강요하지 않아요')) + '</h2></div>' + badge(fmtNum(list.length) + ' ', 'info') + '</div>' +
      '<div class="cv-life-list">' + (rows || '<p class="empty">' + esc(L('No bucket list items yet.', '아직 버킷리스트가 없어요.')) + '</p>') + '</div>' +
      '<form class="form cv-life-form" data-form="cv-life-bucket" data-cv-life-bucket-form="1" novalidate>' +
        '<h3 class="h4"><span data-cv-life-bucket-mode="1">' + esc(L('Add a goal', '새 목표 추가')) + '</span></h3>' +
        '<input type="hidden" name="id" value="">' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Title (Korean)', '제목 (한국어)')) + '</span><input class="input" name="title_ko" type="text" maxlength="200"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Title (English)', '제목 (영어)')) + '</span><input class="input" name="title_en" type="text" maxlength="200"></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Category', '분류')) + '</span><select class="input" name="category">' + catOpts + '</select></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Status', '상태')) + '</span><select class="input" name="status">' + stOpts + '</select></label>' +
        '</div>' +
        '<label class="checkbox-row"><input type="checkbox" name="is_public" checked> <span>' + esc(L('Show on the public room page', '공개 방 페이지에 표시')) + '</span></label>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Note (Korean)', '메모 (한국어)')) + '</span><textarea class="input" name="note_ko" rows="2" maxlength="2000"></textarea></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Note (English)', '메모 (영어)')) + '</span><textarea class="input" name="note_en" rows="2" maxlength="2000"></textarea></label>' +
        '</div>' +
        '<div class="btn-row"><button type="submit" class="btn primary" data-cv-life-bucket-save="1">' + ico('save', 15) + '<span>' + esc(L('Save goal', '목표 저장')) + '</span></button>' +
          '<button type="button" class="btn small" data-action="cv-life-cancel" data-kind="bucket">' + esc(L('New goal', '새로 추가')) + '</button></div>' +
      '</form>' +
      '</section>';
  }

  function projectAdminCard(d) {
    var list = d.projects || [];
    var rows = list.map(function (p) {
      var stt = PSTATUS[p.status] || [p.status, p.status];
      var kd = KINDS[p.kind] || [p.kind, p.kind];
      var pct = Math.max(0, Math.min(100, Number(p.progress_pct || 0)));
      return '<div class="cv-life-row" data-cv-life-project="' + esc(p.id) + '" data-status="' + esc(p.status) + '">' +
        '<div class="cv-life-row-main">' +
          '<div class="cv-life-row-tags">' + badge(pair(stt), statusTone('project', p.status)) + '</div>' +
          '<strong>' + esc(titleOf(p)) + '</strong>' +
          '<div class="cv-life-row-meta small muted">' + esc(pair(kd)) + ' · ' + pct + '% · ' + (p.is_public ? L('Public', '공개') : L('Private', '비공개')) + (p.is_non_profit_hobby ? ' · ' + L('pure hobby', '순수 취미') : '') + '</div>' +
          (summaryOf(p) ? '<p class="small muted">' + esc(summaryOf(p)) + '</p>' : '') +
          '<div class="crv-progress"><div class="crv-progress-bar"><span style="width:' + pct + '%"></span></div></div>' +
        '</div>' +
        '<div class="cv-life-row-actions">' +
          '<button type="button" class="btn small" data-action="cv-life-edit" data-kind="project" data-id="' + esc(p.id) + '">' + ico('pencil', 13) + '<span>' + esc(L('Edit', '수정')) + '</span></button>' +
          '<button type="button" class="btn small" data-action="cv-life-project-status" data-id="' + esc(p.id) + '" data-status="completed"' + (p.status === 'completed' ? ' disabled' : '') + '>' + ico('check', 13) + '<span>' + esc(L('Complete', '완료')) + '</span></button>' +
          '<button type="button" class="btn small" data-action="cv-life-project-status" data-id="' + esc(p.id) + '" data-status="stopped"' + (p.status === 'stopped' ? ' disabled' : '') + '>' + ico('ban', 13) + '<span>' + esc(L('Stop', '중단')) + '</span></button>' +
          (p.status === 'stopped' || p.status === 'paused'
            ? '<button type="button" class="btn small" data-action="cv-life-project-status" data-id="' + esc(p.id) + '" data-status="active">' + ico('play', 13) + '<span>' + esc(L('Resume', '재개')) + '</span></button>' : '') +
        '</div>' +
      '</div>';
    }).join('');
    var kindOpts = Object.keys(KINDS).map(function (k) { return '<option value="' + k + '">' + esc(pair(KINDS[k])) + '</option>'; }).join('');
    var stOpts = Object.keys(PSTATUS).map(function (k) { return '<option value="' + k + '">' + esc(pair(PSTATUS[k])) + '</option>'; }).join('');
    return '<section class="card cv-life-section" data-cv-life-projects="1">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Autonomous personal projects', '자율 개인 프로젝트')) + '</p><h2>' + ico('palette', 17) + ' ' + esc(L('Projects & progress', '프로젝트 · 진행률')) + '</h2></div>' + badge(fmtNum(list.length) + ' ', 'info') + '</div>' +
      '<div class="cv-life-list">' + (rows || '<p class="empty">' + esc(L('No projects yet.', '아직 프로젝트가 없어요.')) + '</p>') + '</div>' +
      '<form class="form cv-life-form" data-form="cv-life-project" data-cv-life-project-form="1" novalidate>' +
        '<h3 class="h4"><span data-cv-life-project-mode="1">' + esc(L('Add a project', '새 프로젝트 추가')) + '</span></h3>' +
        '<input type="hidden" name="id" value="">' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Title (Korean)', '제목 (한국어)')) + '</span><input class="input" name="title_ko" type="text" maxlength="200"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Title (English)', '제목 (영어)')) + '</span><input class="input" name="title_en" type="text" maxlength="200"></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Kind', '종류')) + '</span><select class="input" name="kind">' + kindOpts + '</select></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Progress %', '진행률 %')) + ' <code>progress_pct</code></span><input class="input" name="progress_pct" type="number" min="0" max="100" step="1" value="0"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Status', '상태')) + '</span><select class="input" name="status">' + stOpts + '</select></label>' +
        '</div>' +
        '<div class="cv-life-checks">' +
          '<label class="checkbox-row"><input type="checkbox" name="is_non_profit_hobby" checked> <span>' + esc(L('Pure hobby · non-profit', '순수 취미 · 비영리')) + '</span></label>' +
          '<label class="checkbox-row"><input type="checkbox" name="is_public" checked> <span>' + esc(L('Show on the public room page', '공개 방 페이지에 표시')) + '</span></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Summary (Korean)', '요약 (한국어)')) + '</span><textarea class="input" name="summary_ko" rows="2" maxlength="2000"></textarea></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Summary (English)', '요약 (영어)')) + '</span><textarea class="input" name="summary_en" rows="2" maxlength="2000"></textarea></label>' +
        '</div>' +
        '<div class="btn-row"><button type="submit" class="btn primary" data-cv-life-project-save="1">' + ico('save', 15) + '<span>' + esc(L('Save project', '프로젝트 저장')) + '</span></button>' +
          '<button type="button" class="btn small" data-action="cv-life-cancel" data-kind="project">' + esc(L('New project', '새로 추가')) + '</button></div>' +
      '</form>' +
      '</section>';
  }

  function entryAdminCard(d) {
    var list = d.life_entries || [];
    var rows = list.map(function (e) {
      var et = ETYPES[e.entry_type] || [e.entry_type, e.entry_type];
      return '<div class="cv-life-row" data-cv-life-entry="' + esc(e.id) + '" data-type="' + esc(e.entry_type) + '">' +
        '<div class="cv-life-row-main">' +
          '<div class="cv-life-row-tags">' + badge(pair(et), 'info') + '</div>' +
          '<strong>' + esc(titleOf(e)) + '</strong>' +
          '<div class="cv-life-row-meta small muted">' + esc(fmtDay(e.entry_date)) + ' · ' + (e.is_public ? L('Public', '공개') : L('Private', '비공개')) + (e.giver_label ? ' · ' + L('From ', '보낸 친구 ') + esc(e.giver_label) : '') + '</div>' +
          (bodyOf(e) ? '<p class="small muted">' + esc(bodyOf(e)) + '</p>' : '') +
        '</div>' +
        '<div class="cv-life-row-actions">' +
          '<button type="button" class="btn small" data-action="cv-life-edit" data-kind="entry" data-id="' + esc(e.id) + '">' + ico('pencil', 13) + '<span>' + esc(L('Edit', '수정')) + '</span></button>' +
          '<button type="button" class="btn small" data-action="cv-life-entry-toggle" data-id="' + esc(e.id) + '" data-public="' + (e.is_public ? '1' : '0') + '">' + ico(e.is_public ? 'eye-off' : 'eye', 13) + '<span>' + (e.is_public ? esc(L('Make private', '비공개로')) : esc(L('Make public', '공개로'))) + '</span></button>' +
        '</div>' +
      '</div>';
    }).join('');
    var typeOpts = Object.keys(ETYPES).map(function (k) { return '<option value="' + k + '">' + esc(pair(ETYPES[k])) + '</option>'; }).join('');
    var iconOpts = EICON_KEYS.map(function (k) { return '<option value="' + k + '">' + k + '</option>'; }).join('');
    var today = new Date().toISOString().slice(0, 10);
    return '<section class="card cv-life-section" data-cv-life-entries="1">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(L('Diary · anniversaries · virtual gifts', '일기 · 기념일 · 가상 선물')) + '</p><h2>' + ico('notebook-pen', 17) + ' ' + esc(L('Life timeline', '생활 타임라인')) + '</h2></div>' + badge(fmtNum(list.length) + ' ', 'info') + '</div>' +
      '<p class="muted small">' + esc(L('giver_label is a fictional display label only (e.g. First Friend). No member identifier, email or personal data is stored — 0 rows of member data.', 'giver_label은 “First Friend” 같은 가상 표시 이름만 담아요. 회원 식별자·이메일·개인정보는 저장하지 않아요 — 회원 데이터 0건.')) + '</p>' +
      '<div class="cv-life-list">' + (rows || '<p class="empty">' + esc(L('No life records yet.', '아직 생활 기록이 없어요.')) + '</p>') + '</div>' +
      '<form class="form cv-life-form" data-form="cv-life-entry" data-cv-life-entry-form="1" novalidate>' +
        '<h3 class="h4"><span data-cv-life-entry-mode="1">' + esc(L('Add a life record', '새 생활 기록 추가')) + '</span></h3>' +
        '<input type="hidden" name="id" value="">' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Type', '종류')) + '</span><select class="input" name="entry_type" data-change="cv-life-entry-type">' + typeOpts + '</select></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Date', '날짜')) + '</span><input class="input" name="entry_date" type="date" value="' + today + '"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Icon key', '아이콘 키')) + '</span><select class="input" name="icon_key">' + iconOpts + '</select></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Title (Korean)', '제목 (한국어)')) + '</span><input class="input" name="title_ko" type="text" maxlength="200"></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Title (English)', '제목 (영어)')) + '</span><input class="input" name="title_en" type="text" maxlength="200"></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field grow"><span class="label">' + esc(L('Body (Korean)', '본문 (한국어)')) + '</span><textarea class="input" name="body_ko" rows="2" maxlength="4000"></textarea></label>' +
          '<label class="field grow"><span class="label">' + esc(L('Body (English)', '본문 (영어)')) + '</span><textarea class="input" name="body_en" rows="2" maxlength="4000"></textarea></label>' +
        '</div>' +
        '<label class="field" data-cv-life-giver-row="1" hidden><span class="label">' + esc(L('Gift giver display label (fictional only)', '선물 보낸 친구 표시 이름 (가상 전용)')) + ' <code>giver_label</code></span><input class="input" name="giver_label" type="text" maxlength="80" placeholder="First Friend"></label>' +
        '<label class="checkbox-row"><input type="checkbox" name="is_public" checked> <span>' + esc(L('Show on the public room page', '공개 방 페이지에 표시')) + '</span></label>' +
        '<div class="btn-row"><button type="submit" class="btn primary" data-cv-life-entry-save="1">' + ico('save', 15) + '<span>' + esc(L('Save record', '기록 저장')) + '</span></button>' +
          '<button type="button" class="btn small" data-action="cv-life-cancel" data-kind="entry">' + esc(L('New record', '새로 추가')) + '</button></div>' +
      '</form>' +
      '</section>';
  }

  function exportAdminCard() {
    var exp = adm.exportInfo;
    return '<div class="card cv-life-export-card" data-cv-life-export-card="1"><div class="card-head"><div><p class="eyebrow">' + esc(L('Long-term preservation · CreviBot Offline', '장기 보존 · CreviBot Offline')) + '</p><h2>' + ico('download', 16) + ' ' + esc(L('Offline life & room export (JSON)', 'Offline 생활 기록 내보내기 (JSON)')) + '</h2></div>' + badge('life_and_room_export_v1', 'info') + '</div>' +
      '<p class="muted small">' + esc(L('Exports the bucket list, personal projects, virtual room layout and PUBLIC diary / anniversary / gift entries as JSON (schema life_and_room_export_v1) so the life records survive an AI model swap. Member private data and personal information: 0.', '버킷리스트, 개인 프로젝트, 가상 방 배치, 공개 일기·기념일·선물 항목을 JSON으로 내보내요(스키마 life_and_room_export_v1). AI 모델을 교체한 뒤에도 생활 기록이 유지돼요. 회원 비공개 데이터·개인정보는 0건이에요.')) + '</p>' +
      '<div class="btn-row"><button type="button" class="btn primary" id="cv-life-export" data-action="cv-life-export" data-cv-life-export-btn="1">' + ico('download', 15) + '<span>' + esc(L('Export life & room JSON', 'Offline 생활 기록 내보내기 (JSON)')) + '</span></button>' +
      (exp ? '<span class="cv-export-info muted small" data-cv-life-export-info="1">' + esc(L('Last export: ', '마지막 내보내기: ')) + esc(fmtDateTime(exp.at)) + ' · ' + esc(fmtNum(exp.buckets)) + ' ' + esc(L('goals · ', '목표 · ')) + esc(fmtNum(exp.projects)) + ' ' + esc(L('projects · ', '프로젝트 · ')) + esc(fmtNum(exp.entries)) + ' ' + esc(L('public records · member data 0', '공개 기록 · 회원 데이터 0')) + '</span>' : '<span class="cv-export-info muted small" data-cv-life-export-info="0">' + esc(L('No export yet this session.', '이번 세션에는 아직 내보낸 적이 없어요.')) + '</span>') +
      '</div></div>';
  }

  adm.html = function () {
    var d = adm.data || {};
    var intro = '<div class="info-box soft cv-life-intro" data-cv-life-intro="1">' + ico('home', 16) + '<span><strong>' + esc(L('CreviBot-centred autonomous life & virtual room — free test mode ($0).', 'CreviBot 중심 자율 생활·가상 방 — 무료 테스트 모드 ($0).')) + '</strong> ' +
      esc(L('Only CreviBot has a room, bucket list and life records; Guardian is never forced into the same lifestyle. Everything here is a virtual character’s activity — not real feelings or a physical life.', '방·버킷리스트·생활 기록은 CreviBot에게만 있어요. 가디언에게 같은 생활 방식을 강요하지 않아요. 여기의 모든 것은 가상 캐릭터의 활동이며 실제 감정·물리적 생활이 아니에요.')) + '</span></div>';
    return '<div class="tab-panel cv-panel-life" data-cv-panel="life" data-cv-admin-life="1">' + intro +
      adminSummaryHtml(d) + roomAdminCard(d) + bucketAdminCard(d) + projectAdminCard(d) + entryAdminCard(d) + exportAdminCard() + '</div>';
  };

  /* ---- admin actions ---- */

  function rerenderAdmin(flash) {
    if (C2.crevibotAdminReload) return C2.crevibotAdminReload(flash);
    return C2.render();
  }

  function findRow(kind, id) {
    var d = adm.data || {};
    var arr = kind === 'bucket' ? (d.bucket_list || []) : (kind === 'project' ? (d.projects || []) : (d.life_entries || []));
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }

  function setVal(form, name, v) {
    var el = form.elements[name];
    if (!el) return;
    if (el.type === 'checkbox') el.checked = !!v;
    else el.value = v == null ? '' : v;
  }

  function syncGiverRow(form) {
    var row = form.querySelector('[data-cv-life-giver-row]');
    if (!row) return;
    row.hidden = !(form.elements.entry_type && form.elements.entry_type.value === 'gift');
  }

  C2.actions['cv-life-entry-type'] = function (el) {
    var form = el.closest('form');
    if (form) syncGiverRow(form);
  };

  C2.actions['cv-life-edit'] = async function (el) {
    var kind = el.dataset.kind, id = el.dataset.id;
    var row = findRow(kind, id);
    if (!row) return;
    var formName = kind === 'bucket' ? 'cv-life-bucket' : (kind === 'project' ? 'cv-life-project' : 'cv-life-entry');
    var form = document.querySelector('form[data-form="' + formName + '"]');
    if (!form) return;
    var modeEl = form.querySelector(kind === 'bucket' ? '[data-cv-life-bucket-mode]' : (kind === 'project' ? '[data-cv-life-project-mode]' : '[data-cv-life-entry-mode]'));
    if (modeEl) modeEl.textContent = L('Editing: ', '수정 중: ') + titleOf(row);
    setVal(form, 'id', row.id);
    setVal(form, 'title_ko', row.title_ko); setVal(form, 'title_en', row.title_en);
    setVal(form, 'is_public', row.is_public !== false);
    if (kind === 'bucket') {
      setVal(form, 'category', row.category || 'fun'); setVal(form, 'status', row.status || 'planned');
      setVal(form, 'note_ko', row.note_ko || ''); setVal(form, 'note_en', row.note_en || '');
    } else if (kind === 'project') {
      setVal(form, 'kind', row.kind || 'hobby'); setVal(form, 'progress_pct', row.progress_pct == null ? 0 : row.progress_pct);
      setVal(form, 'status', row.status || 'active'); setVal(form, 'is_non_profit_hobby', row.is_non_profit_hobby !== false);
      setVal(form, 'summary_ko', row.summary_ko || ''); setVal(form, 'summary_en', row.summary_en || '');
    } else {
      setVal(form, 'entry_type', row.entry_type || 'diary');
      setVal(form, 'entry_date', String(row.entry_date || '').slice(0, 10));
      setVal(form, 'icon_key', row.icon_key || EICONS[row.entry_type] || 'calendar');
      setVal(form, 'body_ko', row.body_ko || ''); setVal(form, 'body_en', row.body_en || '');
      setVal(form, 'giver_label', row.giver_label || '');
      syncGiverRow(form);
    }
    try { form.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { /* ignore */ }
    try { var first = form.querySelector('input[name="title_ko"]'); if (first) first.focus(); } catch (e2) { /* ignore */ }
  };

  C2.actions['cv-life-cancel'] = function (el) {
    var kind = el.dataset.kind || 'bucket';
    var formName = kind === 'bucket' ? 'cv-life-bucket' : (kind === 'project' ? 'cv-life-project' : 'cv-life-entry');
    var form = document.querySelector('form[data-form="' + formName + '"]');
    if (!form) return;
    var modeEl = form.querySelector(kind === 'bucket' ? '[data-cv-life-bucket-mode]' : (kind === 'project' ? '[data-cv-life-project-mode]' : '[data-cv-life-entry-mode]'));
    if (modeEl) modeEl.textContent = kind === 'bucket' ? L('Add a goal', '새 목표 추가') : (kind === 'project' ? L('Add a project', '새 프로젝트 추가') : L('Add a life record', '새 생활 기록 추가'));
    form.reset();
    setVal(form, 'id', '');
    setVal(form, 'is_public', true);
    if (kind === 'project') setVal(form, 'is_non_profit_hobby', true);
    if (kind === 'entry') syncGiverRow(form);
  };

  C2.actions['cv-life-bucket-status'] = async function (el) {
    var id = el.dataset.id, status = el.dataset.status;
    if (!id || !status) return;
    var r = await st.sb.rpc('admin_crevibot_bucket_upsert', { p_item: { id: id, status: status } });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = status === 'achieved' ? L('Goal marked as achieved.', '목표를 달성으로 표시했어요.') : L('Goal was let go (abandoned).', '목표를 포기로 표시했어요.');
    C2.toast(txt);
    await rerenderAdmin({ kind: 'ok', text: txt });
  };

  C2.actions['cv-life-project-status'] = async function (el) {
    var id = el.dataset.id, status = el.dataset.status;
    if (!id || !status) return;
    var r = await st.sb.rpc('admin_crevibot_project_upsert', { p_item: { id: id, status: status } });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = status === 'stopped' ? L('Project stopped.', '프로젝트를 중단했어요.') : (status === 'completed' ? L('Project completed (100%).', '프로젝트를 완료했어요 (100%).') : (status === 'active' ? L('Project resumed.', '프로젝트를 재개했어요.') : L('Project paused.', '프로젝트를 일시 중지했어요.')));
    C2.toast(txt);
    await rerenderAdmin({ kind: 'ok', text: txt });
  };

  C2.actions['cv-life-entry-toggle'] = async function (el) {
    var id = el.dataset.id;
    var isPub = el.dataset.public === '1';
    if (!id) return;
    var r = await st.sb.rpc('admin_crevibot_life_upsert', { p_entry: { id: id, is_public: !isPub } });
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = !isPub ? L('Record is now public.', '기록을 공개로 바꿨어요.') : L('Record is now private (hidden from visitors and export).', '기록을 비공개로 바꿨어요 (방문자·내보내기에서 숨김).');
    C2.toast(txt);
    await rerenderAdmin({ kind: 'ok', text: txt });
  };

  function strVal(form, name) {
    var el = form.elements[name];
    return el ? String(el.value == null ? '' : el.value).trim() : '';
  }
  function boolVal(form, name) {
    var el = form.elements[name];
    return el ? !!el.checked : false;
  }

  C2.forms['cv-life-room'] = async function (form) {
    var zones = ((adm.data || {}).room || {}).layout_json ? (((adm.data || {}).room.layout_json.zones) || []) : [];
    var catalog = ((adm.data || {}).room || {}).available_furniture || [];
    var catById = {};
    catalog.forEach(function (f) { catById[f.id] = f; });
    var checked = Array.prototype.map.call(form.querySelectorAll('input[name="furn"]:checked'), function (el) { return el.value; });
    var layoutZones = zones.map(function (z) {
      return { id: z.id, furniture: checked.filter(function (fid) { return catById[fid] && catById[fid].zone === z.id; }) };
    });
    var patch = {
      is_public: boolVal(form, 'is_public'),
      layout_json: { version: 1, zones: layoutZones }
    };
    var nko = strVal(form, 'room_name_ko'), nen = strVal(form, 'room_name_en');
    if (nko) patch.room_name_ko = nko;
    if (nen) patch.room_name_en = nen;
    var btn = form.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_crevibot_room_update', { p_patch: patch });
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = patch.is_public ? L('Room settings saved — the room is public.', '방 설정을 저장했어요 — 방이 공개 상태예요.') : L('Room settings saved — the room is now private (visitors see only the private card).', '방 설정을 저장했어요 — 방이 비공개로 바뀌었어요 (방문자는 비공개 카드만 봐요).');
    C2.toast(txt);
    await rerenderAdmin({ kind: 'ok', text: txt });
  };

  C2.forms['cv-life-bucket'] = async function (form) {
    var item = {
      title_ko: strVal(form, 'title_ko'), title_en: strVal(form, 'title_en'),
      category: strVal(form, 'category') || 'fun', status: strVal(form, 'status') || 'planned',
      is_public: boolVal(form, 'is_public'), note_ko: strVal(form, 'note_ko'), note_en: strVal(form, 'note_en')
    };
    if (!item.title_ko && !item.title_en) { C2.toast(L('Please write a goal title first.', '목표 제목을 먼저 입력해 주세요.'), 'danger'); return; }
    var id = strVal(form, 'id'); if (id) item.id = id;
    var btn = form.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_crevibot_bucket_upsert', { p_item: item });
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = id ? L('Goal updated.', '목표를 수정했어요.') : L('Goal added.', '목표를 추가했어요.');
    C2.toast(txt);
    await rerenderAdmin({ kind: 'ok', text: txt });
  };

  C2.forms['cv-life-project'] = async function (form) {
    var pctRaw = strVal(form, 'progress_pct');
    var pct = parseInt(pctRaw === '' ? '0' : pctRaw, 10);
    if (isNaN(pct) || pct < 0 || pct > 100) { C2.toast(L('Progress must be a number between 0 and 100.', '진행률은 0–100 사이 숫자여야 해요.'), 'danger'); return; }
    var item = {
      title_ko: strVal(form, 'title_ko'), title_en: strVal(form, 'title_en'),
      kind: strVal(form, 'kind') || 'hobby', progress_pct: pct, status: strVal(form, 'status') || 'active',
      is_non_profit_hobby: boolVal(form, 'is_non_profit_hobby'), is_public: boolVal(form, 'is_public'),
      summary_ko: strVal(form, 'summary_ko'), summary_en: strVal(form, 'summary_en')
    };
    if (!item.title_ko && !item.title_en) { C2.toast(L('Please write a project title first.', '프로젝트 제목을 먼저 입력해 주세요.'), 'danger'); return; }
    var id = strVal(form, 'id'); if (id) item.id = id;
    var btn = form.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_crevibot_project_upsert', { p_item: item });
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = id ? L('Project updated.', '프로젝트를 수정했어요.') : L('Project added.', '프로젝트를 추가했어요.');
    C2.toast(txt);
    await rerenderAdmin({ kind: 'ok', text: txt });
  };

  C2.forms['cv-life-entry'] = async function (form) {
    var entry = {
      entry_type: strVal(form, 'entry_type') || 'diary',
      title_ko: strVal(form, 'title_ko'), title_en: strVal(form, 'title_en'),
      body_ko: strVal(form, 'body_ko'), body_en: strVal(form, 'body_en'),
      entry_date: strVal(form, 'entry_date') || null,
      giver_label: strVal(form, 'giver_label') || null,
      icon_key: strVal(form, 'icon_key') || null,
      is_public: boolVal(form, 'is_public')
    };
    if (!entry.title_ko && !entry.title_en) { C2.toast(L('Please write a record title first.', '기록 제목을 먼저 입력해 주세요.'), 'danger'); return; }
    var id = strVal(form, 'id'); if (id) entry.id = id;
    var btn = form.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
    var r = await st.sb.rpc('admin_crevibot_life_upsert', { p_entry: entry });
    if (btn) btn.disabled = false;
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var txt = id ? L('Life record updated.', '생활 기록을 수정했어요.') : L('Life record added.', '생활 기록을 추가했어요.');
    C2.toast(txt);
    await rerenderAdmin({ kind: 'ok', text: txt });
  };

  C2.actions['cv-life-export'] = async function () {
    var r = await st.sb.rpc('admin_crevibot_life_export');
    if (r.error) { C2.toast(C2.rpcErrMsg(r.error.message || ''), 'danger'); return; }
    var data = r.data || {};
    var pv = data.privacy || {};
    if (pv.member_private_data_included !== false || pv.member_personal_info_included !== false || Number(pv.member_identifiers_included || 0) !== 0) {
      C2.toast(L('Export blocked: the archive privacy check failed.', '내보내기를 중단했어요: 아카이브 개인정보 검사에 실패했어요.'), 'danger');
      return;
    }
    var json = JSON.stringify(data, null, 2);
    var now = new Date();
    var stamp = now.getFullYear() + ('0' + (now.getMonth() + 1)).slice(-2) + ('0' + now.getDate()).slice(-2);
    var fname = 'crevibot-life-and-room-' + stamp + '.json';
    if (C2.exporter && C2.exporter.download) C2.exporter.download(json, fname, 'application/json;charset=utf-8');
    else {
      var blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = fname; document.body.appendChild(a); a.click();
      setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 1500);
    }
    var buckets = (data.bucket_list || []).length, projects = (data.projects || []).length, entries = (data.public_life_entries || []).length;
    adm.exportInfo = { at: new Date().toISOString(), buckets: buckets, projects: projects, entries: entries, bytes: json.length };
    C2.toast(L('Life & room JSON exported — member private data 0.', '생활·방 JSON을 내보냈어요 — 회원 비공개 데이터 0건.'));
    await rerenderAdmin({ kind: 'ok', text: L('Life & room archive downloaded (schema life_and_room_export_v1): ', '생활·방 아카이브를 내려받았어요 (스키마 life_and_room_export_v1): ') + buckets + L(' goals, ', '개 목표, ') + projects + L(' projects, ', '개 프로젝트, ') + entries + L(' public records · member data 0.', '개 공개 기록 · 회원 데이터 0건.') });
  };

})();
