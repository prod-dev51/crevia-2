/* =============================================================================
 * Crevia 2.0 — Country / Flag Display System (client module)
 * -----------------------------------------------------------------------------
 * Policy (server-managed, public by default):
 *   · Every member's connection/residence country is PUBLIC — there is NO hide
 *     option anywhere in Settings or profile editing.
 *   · Connection/residence region ONLY — NOT verified nationality or
 *     citizenship. Raw IP, city and street address are NEVER shown publicly.
 *   · Verified country (country_status === 'verified' + ISO-2 country_code) →
 *     tiny crisp inline SVG rectangular flag (or a clean two-letter ISO pill
 *     for countries without an SVG flag).
 *   · Anything else (country_status !== 'verified' or country_code NULL) →
 *     monochrome Lucide `globe` icon + "Unverified" badge.
 *   · Zero emojis. Zero paid APIs. Server-managed: members can only REQUEST a
 *     review (Settings → Country), never edit or hide the value.
 *
 * Reusable anywhere (Profile, Explore/Search, drawer — and Phase 2 posts,
 * comments and the followers list are wired to the same helper):
 *
 *     C2.country.badge(profile)                 → inline badge HTML
 *     C2.country.badge(profile, { size: 'sm' }) → compact variant
 *     C2.country.badge(profile, { showLabel: true }) → flag + KR caption
 *     C2.country.isVerified(profile)            → boolean
 *     C2.country.svg(code)                      → inline SVG flag (or '')
 *     C2.country.flag(code)                     → framed flag HTML (or '')
 *     C2.country.name(code)                     → localized country name
 *     C2.country.options(presentCodes, opts)    → [{ code, name, label }]
 *     C2.country.matches(profile, filter)       → boolean ('all' | 'unverified' | ISO-2)
 *     C2.country.filterSelectHtml(scope, selected, presentCodes)
 *     C2.country.disclosureHtml('signup' | 'request')
 *     C2.country.requestFormHtml(profile, requests)
 *     C2.country.requestsHtml(requests)
 *     C2.country.statusChip(profile)            → admin/settings status chip
 *     C2.country.check(force)                   → async zero-cost country-check
 * ========================================================================== */
(function () {
  'use strict';

  var api = {};

  /* ------------------------------------------------------------------ i18n */

  function t(key, fallback, vars) {
    if (window.C2_I18N && window.C2_I18N.t) return window.C2_I18N.t(key, fallback, vars);
    return fallback || key;
  }
  function lang() { return (window.C2_I18N && window.C2_I18N.current === 'ko') ? 'ko' : 'en'; }
  function esc(v) {
    if (window.C2 && window.C2.esc) return window.C2.esc(v);
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function icon(name, size) {
    if (window.C2_ICONS && window.C2_ICONS.svg) return window.C2_ICONS.svg(name, size || 16);
    if (window.C2 && window.C2.icon) return window.C2.icon(name, size || 16);
    return '';
  }

  /* ------------------------------------------------------------- countries */
  /* code · English name · Korean name — used for labels, selects and a11y. */
  var COUNTRIES = [
    { code: 'KR', en: 'South Korea', ko: '대한민국' },
    { code: 'US', en: 'United States', ko: '미국' },
    { code: 'JP', en: 'Japan', ko: '일본' },
    { code: 'GB', en: 'United Kingdom', ko: '영국' },
    { code: 'DE', en: 'Germany', ko: '독일' },
    { code: 'FR', en: 'France', ko: '프랑스' },
    { code: 'CA', en: 'Canada', ko: '캐나다' },
    { code: 'AU', en: 'Australia', ko: '호주' },
    { code: 'SG', en: 'Singapore', ko: '싱가포르' },
    { code: 'BR', en: 'Brazil', ko: '브라질' },
    { code: 'TW', en: 'Taiwan', ko: '대만' },
    { code: 'CN', en: 'China', ko: '중국' },
    { code: 'HK', en: 'Hong Kong', ko: '홍콩' },
    { code: 'IN', en: 'India', ko: '인도' },
    { code: 'ID', en: 'Indonesia', ko: '인도네시아' },
    { code: 'TH', en: 'Thailand', ko: '태국' },
    { code: 'VN', en: 'Vietnam', ko: '베트남' },
    { code: 'PH', en: 'Philippines', ko: '필리핀' },
    { code: 'MY', en: 'Malaysia', ko: '말레이시아' },
    { code: 'MX', en: 'Mexico', ko: '멕시코' },
    { code: 'ES', en: 'Spain', ko: '스페인' },
    { code: 'IT', en: 'Italy', ko: '이탈리아' },
    { code: 'NL', en: 'Netherlands', ko: '네덜란드' },
    { code: 'SE', en: 'Sweden', ko: '스웨덴' },
    { code: 'NO', en: 'Norway', ko: '노르웨이' },
    { code: 'DK', en: 'Denmark', ko: '덴마크' },
    { code: 'FI', en: 'Finland', ko: '핀란드' },
    { code: 'PL', en: 'Poland', ko: '폴란드' },
    { code: 'PT', en: 'Portugal', ko: '포르투갈' },
    { code: 'CH', en: 'Switzerland', ko: '스위스' },
    { code: 'AT', en: 'Austria', ko: '오스트리아' },
    { code: 'BE', en: 'Belgium', ko: '벨기에' },
    { code: 'IE', en: 'Ireland', ko: '아일랜드' },
    { code: 'CZ', en: 'Czechia', ko: '체코' },
    { code: 'GR', en: 'Greece', ko: '그리스' },
    { code: 'TR', en: 'Türkiye', ko: '튀르키예' },
    { code: 'UA', en: 'Ukraine', ko: '우크라이나' },
    { code: 'RU', en: 'Russia', ko: '러시아' },
    { code: 'IL', en: 'Israel', ko: '이스라엘' },
    { code: 'SA', en: 'Saudi Arabia', ko: '사우디아라비아' },
    { code: 'AE', en: 'United Arab Emirates', ko: '아랍에미리트' },
    { code: 'EG', en: 'Egypt', ko: '이집트' },
    { code: 'ZA', en: 'South Africa', ko: '남아프리카공화국' },
    { code: 'NG', en: 'Nigeria', ko: '나이지리아' },
    { code: 'NZ', en: 'New Zealand', ko: '뉴질랜드' },
    { code: 'AR', en: 'Argentina', ko: '아르헨티나' },
    { code: 'CL', en: 'Chile', ko: '칠레' },
    { code: 'MN', en: 'Mongolia', ko: '몽골' },
    { code: 'KZ', en: 'Kazakhstan', ko: '카자흐스탄' },
    { code: 'MO', en: 'Macao', ko: '마카오' }
  ];
  var BY_CODE = {};
  COUNTRIES.forEach(function (c) { BY_CODE[c.code] = c; });
  var POPULAR = ['KR', 'US', 'JP', 'GB', 'DE', 'FR', 'CA', 'AU', 'SG', 'BR', 'TW'];

  /* ------------------------------------------------------------ SVG flags */
  /* Tiny crisp rectangular flags, 24x16 viewBox (3:2), NO color emojis.
   * The rounded corners + hairline border come from .country-flag-frame. */
  var FLAGS = {
    KR: '<rect width="24" height="16" fill="#fff"/><circle cx="12" cy="8" r="3.5" fill="#0047A0"/><path d="M8.5 8a3.5 3.5 0 0 1 7 0Z" fill="#CD2E3A"/><g stroke="#111827" stroke-width="0.62" fill="none"><g transform="rotate(-56 5.2 4.1)"><path d="M3.4 3.5h3.6M3.4 4.1h3.6M3.4 4.7h3.6"/></g><g transform="rotate(56 18.8 4.1)"><path d="M17 3.5h3.6M17 4.1h3.6M17 4.7h3.6"/></g><g transform="rotate(56 5.2 11.9)"><path d="M3.4 11.3h3.6M3.4 11.9h3.6M3.4 12.5h3.6"/></g><g transform="rotate(-56 18.8 11.9)"><path d="M17 11.3h3.6M17 11.9h3.6M17 12.5h3.6"/></g></g>',
    US: '<rect width="24" height="16" fill="#fff"/><g fill="#B22234"><rect y="0" width="24" height="1.23"/><rect y="2.46" width="24" height="1.23"/><rect y="4.92" width="24" height="1.23"/><rect y="7.38" width="24" height="1.23"/><rect y="9.85" width="24" height="1.23"/><rect y="12.31" width="24" height="1.23"/><rect y="14.77" width="24" height="1.23"/></g><rect width="10" height="8.62" fill="#3C3B6E"/><g fill="#fff"><circle cx="1.6" cy="1.4" r=".5"/><circle cx="3.9" cy="1.4" r=".5"/><circle cx="6.2" cy="1.4" r=".5"/><circle cx="8.5" cy="1.4" r=".5"/><circle cx="2.8" cy="2.9" r=".5"/><circle cx="5.1" cy="2.9" r=".5"/><circle cx="7.4" cy="2.9" r=".5"/><circle cx="1.6" cy="4.4" r=".5"/><circle cx="3.9" cy="4.4" r=".5"/><circle cx="6.2" cy="4.4" r=".5"/><circle cx="8.5" cy="4.4" r=".5"/><circle cx="2.8" cy="5.9" r=".5"/><circle cx="5.1" cy="5.9" r=".5"/><circle cx="7.4" cy="5.9" r=".5"/><circle cx="1.6" cy="7.4" r=".5"/><circle cx="3.9" cy="7.4" r=".5"/><circle cx="6.2" cy="7.4" r=".5"/><circle cx="8.5" cy="7.4" r=".5"/></g>',
    JP: '<rect width="24" height="16" fill="#fff"/><circle cx="12" cy="8" r="4.3" fill="#BC002D"/>',
    GB: '<rect width="24" height="16" fill="#012169"/><path d="M0 0l24 16M24 0L0 16" stroke="#fff" stroke-width="3.2"/><path d="M0 0l24 16M24 0L0 16" stroke="#C8102E" stroke-width="1.2"/><path d="M12 0v16M0 8h24" stroke="#fff" stroke-width="5"/><path d="M12 0v16M0 8h24" stroke="#C8102E" stroke-width="2.8"/>',
    DE: '<rect width="24" height="16" fill="#FFCE00"/><rect width="24" height="10.67" fill="#DD0000"/><rect width="24" height="5.33" fill="#000"/>',
    FR: '<rect width="24" height="16" fill="#fff"/><rect width="8" height="16" fill="#0055A4"/><rect x="16" width="8" height="16" fill="#EF4135"/>',
    CA: '<rect width="24" height="16" fill="#fff"/><rect width="6" height="16" fill="#D80621"/><rect x="18" width="6" height="16" fill="#D80621"/><path d="M12 3.4l1.1 2.2 1.6-.6-.6 2.1 1.3 1-1.8.8.3 1.9-1.9-1.1-1.9 1.1.3-1.9-1.8-.8 1.3-1-.6-2.1 1.6.6z" fill="#D80621"/><path d="M12 10.4v1.8" stroke="#D80621" stroke-width=".8"/>',
    AU: '<rect width="24" height="16" fill="#012169"/><g><rect width="10" height="8" fill="#012169"/><path d="M0 0l10 8M10 0L0 8" stroke="#fff" stroke-width="1.6"/><path d="M0 0l10 8M10 0L0 8" stroke="#C8102E" stroke-width=".6"/><path d="M5 0v8M0 4h10" stroke="#fff" stroke-width="2.4"/><path d="M5 0v8M0 4h10" stroke="#C8102E" stroke-width="1.3"/></g><g fill="#fff"><circle cx="18" cy="4" r=".7"/><circle cx="20.5" cy="6.5" r=".7"/><circle cx="16" cy="7" r=".7"/><circle cx="19" cy="9.5" r=".7"/><circle cx="15.5" cy="11.5" r=".9"/><circle cx="18" cy="13.5" r=".5"/></g>',
    SG: '<rect width="24" height="16" fill="#fff"/><rect width="24" height="8" fill="#EF3340"/><circle cx="5.6" cy="4" r="2.6" fill="#fff"/><circle cx="6.9" cy="4" r="2.2" fill="#EF3340"/><g fill="#fff"><circle cx="9.5" cy="2.3" r=".55"/><circle cx="11" cy="3.5" r=".55"/><circle cx="10.4" cy="5.4" r=".55"/><circle cx="8.5" cy="5.4" r=".55"/><circle cx="8" cy="3.5" r=".55"/></g>',
    BR: '<rect width="24" height="16" fill="#009C3B"/><path d="M12 2l10 6-10 6L2 8z" fill="#FFDF00"/><circle cx="12" cy="8" r="3.1" fill="#002776"/><path d="M9.2 7.3c1.8-.7 3.9-.5 5.6.4" stroke="#fff" stroke-width=".7" fill="none"/>',
    TW: '<rect width="24" height="16" fill="#FE0000"/><rect width="11" height="8" fill="#000095"/><circle cx="5.5" cy="4" r="1.5" fill="#fff"/><g stroke="#fff" stroke-width=".5"><path d="M5.5 1.8v4.4M3.3 4h4.4M4 2.5l3 3M7 2.5l-3 3"/></g>',
    CN: '<rect width="24" height="16" fill="#DE2910"/><path d="M4.6 2.1l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z" fill="#FFDE00"/><g fill="#FFDE00"><circle cx="8.7" cy="1.8" r=".5"/><circle cx="10" cy="2.9" r=".5"/><circle cx="10" cy="4.8" r=".5"/><circle cx="8.7" cy="5.9" r=".5"/></g>',
    HK: '<rect width="24" height="16" fill="#DE2910"/><g fill="#fff" transform="translate(12 8)"><ellipse cx="0" cy="-2.1" rx="1" ry="2" transform="rotate(0)"/><ellipse cx="0" cy="-2.1" rx="1" ry="2" transform="rotate(72)"/><ellipse cx="0" cy="-2.1" rx="1" ry="2" transform="rotate(144)"/><ellipse cx="0" cy="-2.1" rx="1" ry="2" transform="rotate(216)"/><ellipse cx="0" cy="-2.1" rx="1" ry="2" transform="rotate(288)"/><circle r=".7" fill="#DE2910"/></g>',
    IN: '<rect width="24" height="16" fill="#fff"/><rect width="24" height="5.33" fill="#FF9933"/><rect y="10.67" width="24" height="5.33" fill="#138808"/><circle cx="12" cy="8" r="1.9" fill="none" stroke="#000080" stroke-width=".7"/><circle cx="12" cy="8" r=".45" fill="#000080"/>',
    ID: '<rect width="24" height="16" fill="#fff"/><rect width="24" height="8" fill="#CE1126"/>',
    TH: '<rect width="24" height="16" fill="#A51931"/><rect y="2.67" width="24" height="10.67" fill="#F4F5F8"/><rect y="5.33" width="24" height="5.33" fill="#2D2A4A"/>',
    VN: '<rect width="24" height="16" fill="#DA251D"/><path d="M12 4l1.2 2.6 2.8.3-2.1 1.9.6 2.8-2.5-1.4-2.5 1.4.6-2.8-2.1-1.9 2.8-.3z" fill="#FFFF00"/>',
    PH: '<rect width="24" height="16" fill="#0038A8"/><rect y="8" width="24" height="8" fill="#CE1126"/><path d="M0 0l10 8-10 8z" fill="#fff"/><circle cx="3.4" cy="8" r="1.2" fill="#FCD116"/>',
    MY: '<rect width="24" height="16" fill="#fff"/><g fill="#CC0001"><rect width="24" height="1.23"/><rect y="2.46" width="24" height="1.23"/><rect y="4.92" width="24" height="1.23"/><rect y="7.38" width="24" height="1.23"/><rect y="9.85" width="24" height="1.23"/><rect y="12.31" width="24" height="1.23"/><rect y="14.77" width="24" height="1.23"/></g><rect width="12" height="8.62" fill="#010066"/><circle cx="4.4" cy="4.3" r="2.2" fill="#FFCC00"/><circle cx="5.4" cy="4.3" r="1.9" fill="#010066"/><path d="M8.4 4.3l.5 1.1 1.2.1-.9.8.3 1.2-1.1-.6-1.1.6.3-1.2-.9-.8 1.2-.1z" fill="#FFCC00"/>',
    MX: '<rect width="24" height="16" fill="#fff"/><rect width="8" height="16" fill="#006847"/><rect x="16" width="8" height="16" fill="#CE1126"/><ellipse cx="12" cy="8" rx="1.5" ry="1.9" fill="#8C6B3C"/>',
    ES: '<rect width="24" height="16" fill="#AA151B"/><rect y="4" width="24" height="8" fill="#F1BF00"/><ellipse cx="7" cy="8" rx="1.3" ry="1.6" fill="#AD1519"/>',
    IT: '<rect width="24" height="16" fill="#fff"/><rect width="8" height="16" fill="#009246"/><rect x="16" width="8" height="16" fill="#CE2B37"/>',
    NL: '<rect width="24" height="16" fill="#fff"/><rect width="24" height="5.33" fill="#AE1C28"/><rect y="10.67" width="24" height="5.33" fill="#21468B"/>',
    SE: '<rect width="24" height="16" fill="#006AA7"/><path d="M7 0v16M0 8h24" stroke="#FECC00" stroke-width="2.8"/>',
    NO: '<rect width="24" height="16" fill="#BA0C2F"/><path d="M7 0v16M0 8h24" stroke="#fff" stroke-width="3.2"/><path d="M7 0v16M0 8h24" stroke="#00205B" stroke-width="1.6"/>',
    DK: '<rect width="24" height="16" fill="#C60C30"/><path d="M7 0v16M0 8h24" stroke="#fff" stroke-width="3"/>',
    FI: '<rect width="24" height="16" fill="#fff"/><path d="M7 0v16M0 8h24" stroke="#003580" stroke-width="3"/>',
    PL: '<rect width="24" height="16" fill="#fff"/><rect y="8" width="24" height="8" fill="#DC143C"/>',
    PT: '<rect width="24" height="16" fill="#FF0000"/><rect width="9.6" height="16" fill="#006600"/><circle cx="9.6" cy="8" r="2.2" fill="#FFD700"/><circle cx="9.6" cy="8" r="1.2" fill="#FF0000"/>',
    CH: '<rect width="24" height="16" fill="#D52B1E"/><path d="M12 4v8M8 8h8" stroke="#fff" stroke-width="2.6"/>',
    AT: '<rect width="24" height="16" fill="#fff"/><rect width="24" height="5.33" fill="#ED2939"/><rect y="10.67" width="24" height="5.33" fill="#ED2939"/>',
    BE: '<rect width="24" height="16" fill="#FAE042"/><rect width="8" height="16" fill="#000"/><rect x="16" width="8" height="16" fill="#ED2939"/>',
    IE: '<rect width="24" height="16" fill="#fff"/><rect width="8" height="16" fill="#169B62"/><rect x="16" width="8" height="16" fill="#FF883E"/>',
    CZ: '<rect width="24" height="16" fill="#fff"/><rect y="8" width="24" height="8" fill="#D7141A"/><path d="M0 0l10 8-10 8z" fill="#11457E"/>',
    GR: '<rect width="24" height="16" fill="#fff"/><g fill="#0D5EAF"><rect width="24" height="1.78"/><rect y="3.56" width="24" height="1.78"/><rect y="7.11" width="24" height="1.78"/><rect y="10.67" width="24" height="1.78"/><rect y="14.22" width="24" height="1.78"/><rect width="9" height="9"/></g><path d="M4.5 0v9M0 4.5h9" stroke="#fff" stroke-width="1.6"/>',
    TR: '<rect width="24" height="16" fill="#E30A17"/><circle cx="9.5" cy="8" r="3.2" fill="#fff"/><circle cx="10.7" cy="8" r="2.5" fill="#E30A17"/><path d="M14.8 5.6l.75 1.6 1.75.2-1.3 1.2.35 1.75-1.55-.9-1.55.9.35-1.75-1.3-1.2 1.75-.2z" fill="#fff"/>',
    UA: '<rect width="24" height="16" fill="#0057B7"/><rect y="8" width="24" height="8" fill="#FFD700"/>',
    RU: '<rect width="24" height="16" fill="#fff"/><rect y="5.33" width="24" height="5.33" fill="#0039A6"/><rect y="10.67" width="24" height="5.33" fill="#D52B1E"/>',
    IL: '<rect width="24" height="16" fill="#fff"/><rect y="1.6" width="24" height="1.5" fill="#0038B8"/><rect y="12.9" width="24" height="1.5" fill="#0038B8"/><path d="M12 4.6l3.2 5.5H8.8zM12 11.4L8.8 5.9h6.4z" fill="none" stroke="#0038B8" stroke-width=".8"/>',
    SA: '<rect width="24" height="16" fill="#006C35"/><path d="M7 11.3h10" stroke="#fff" stroke-width="1"/><g stroke="#fff" stroke-width=".6" fill="none"><path d="M7.5 5.5c.8-1 1.6-1 2.4 0M10 4.8v2.6M11 5.5c.8-1 1.6-1 2.4 0M14 4.8v2.6M15.5 5.5h1.4"/></g>',
    AE: '<rect width="24" height="16" fill="#fff"/><rect x="6" width="18" height="5.33" fill="#00732F"/><rect x="6" y="10.67" width="18" height="5.33" fill="#000"/><rect width="6" height="16" fill="#FF0000"/>',
    EG: '<rect width="24" height="16" fill="#fff"/><rect width="24" height="5.33" fill="#CE1126"/><rect y="10.67" width="24" height="5.33" fill="#000"/><circle cx="12" cy="8" r="1.3" fill="#C09300"/>',
    ZA: '<rect width="24" height="16" fill="#fff"/><rect width="24" height="4.5" fill="#DE3831"/><rect y="11.5" width="24" height="4.5" fill="#002395"/><rect y="7" width="24" height="2" fill="#007A4D"/><path d="M0 0l8 8-8 8z" fill="#007A4D"/><path d="M0 3l5 5-5 5" fill="none" stroke="#FFB612" stroke-width="1.6"/>',
    NG: '<rect width="24" height="16" fill="#fff"/><rect width="8" height="16" fill="#008751"/><rect x="16" width="8" height="16" fill="#008751"/>',
    NZ: '<rect width="24" height="16" fill="#012169"/><g><rect width="10" height="8" fill="#012169"/><path d="M0 0l10 8M10 0L0 8" stroke="#fff" stroke-width="1.6"/><path d="M0 0l10 8M10 0L0 8" stroke="#C8102E" stroke-width=".6"/><path d="M5 0v8M0 4h10" stroke="#fff" stroke-width="2.4"/><path d="M5 0v8M0 4h10" stroke="#C8102E" stroke-width="1.3"/></g><g fill="#CC142B"><circle cx="18" cy="4" r=".75"/><circle cx="20.2" cy="7" r=".75"/><circle cx="16.6" cy="8.6" r=".75"/><circle cx="18.4" cy="11.6" r=".75"/></g>',
    AR: '<rect width="24" height="16" fill="#fff"/><rect width="24" height="5.33" fill="#74ACDF"/><rect y="10.67" width="24" height="5.33" fill="#74ACDF"/><circle cx="12" cy="8" r="1.4" fill="#F6B40E"/>',
    CL: '<rect width="24" height="16" fill="#fff"/><rect y="8" width="24" height="8" fill="#D52B1E"/><rect width="8" height="8" fill="#0039A6"/><path d="M4 2.4l.9 1.9 2.1.3-1.5 1.4.4 2.1-1.9-1-1.9 1 .4-2.1-1.5-1.4 2.1-.3z" fill="#fff"/>',
    MN: '<rect width="24" height="16" fill="#C4272F"/><rect x="8" width="8" height="16" fill="#015197"/><circle cx="4" cy="8" r="1.6" fill="#F9CF02"/><path d="M4 5.2v5.6M2.4 6.6h3.2" stroke="#C4272F" stroke-width=".5"/>',
    KZ: '<rect width="24" height="16" fill="#00AFCA"/><circle cx="12" cy="7.5" r="2.2" fill="#FEC50C"/><g stroke="#FEC50C" stroke-width=".5"><path d="M12 3.6v1.6M12 9.8v1.6M8.1 7.5h1.6M14.3 7.5h1.6M9.3 4.8l1.1 1.1M13.6 9.1l1.1 1.1M14.7 4.8l-1.1 1.1M10.4 9.1l-1.1 1.1"/></g><path d="M7 12.8c1.6-1 3.4-1 5 0s3.4 1 5 0" stroke="#FEC50C" stroke-width=".7" fill="none"/>',
    MO: '<rect width="24" height="16" fill="#00785E"/><g fill="#fff"><circle cx="12" cy="6.4" r="1.5"/><circle cx="9.3" cy="8.4" r="1.4"/><circle cx="14.7" cy="8.4" r="1.4"/><circle cx="10.4" cy="11.4" r="1.3"/><circle cx="13.6" cy="11.4" r="1.3"/></g><path d="M7 13h10" stroke="#FFDE00" stroke-width=".6"/>'
  };

  /* ------------------------------------------------------------- core API */

  api.list = function () { return COUNTRIES.slice(); };
  api.hasFlag = function (code) { return !!FLAGS[String(code || '').toUpperCase()]; };

  api.name = function (code) {
    var c = BY_CODE[String(code || '').toUpperCase()];
    if (!c) return String(code || '').toUpperCase();
    return lang() === 'ko' ? c.ko : c.en;
  };

  /** Inline SVG rectangular flag (24x16) for known ISO-2 codes; '' otherwise. */
  api.svg = function (code) {
    var c = String(code || '').toUpperCase();
    if (!FLAGS[c]) return '';
    return '<svg class="country-flag-svg" data-country-flag="' + c + '" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 16" preserveAspectRatio="none" aria-hidden="true" focusable="false">' + FLAGS[c] + '</svg>';
  };

  /** Framed flag (rounded rect + hairline) or a crisp two-letter ISO pill fallback. */
  api.flag = function (code) {
    var c = String(code || '').toUpperCase();
    if (FLAGS[c]) {
      return '<span class="country-flag-frame" data-country-flag-frame="' + c + '" aria-hidden="true">' + api.svg(c) + '</span>';
    }
    if (/^[A-Z]{2}$/.test(c)) {
      return '<span class="country-iso-pill" data-country-iso-pill="' + c + '" aria-hidden="true">' + c + '</span>';
    }
    return '';
  };

  api.isVerified = function (profile) {
    if (!profile) return false;
    var code = profile.country_code ? String(profile.country_code).toUpperCase() : '';
    var status = profile.country_status || 'unverified';
    return status === 'verified' && /^[A-Z]{2}$/.test(code);
  };

  /**
   * Reusable badge next to a nickname (Profile, Explore/Search, drawer, and
   * Phase 2 posts / comments / followers list).
   *   verified   → crisp SVG flag (or ISO pill fallback)
   *   unverified → monochrome Lucide globe icon + "Unverified"
   */
  api.badge = function (profile, opts) {
    opts = opts || {};
    var sizeCls = opts.size === 'sm' ? ' country-badge-sm' : opts.size === 'lg' ? ' country-badge-lg' : '';
    var code = profile && profile.country_code ? String(profile.country_code).toUpperCase() : '';
    var status = (profile && profile.country_status) || 'unverified';

    if (api.isVerified(profile)) {
      var nm = api.name(code);
      var title = t('country.badge.title', '{name} ({code}) · connection/residence region, not nationality', { name: nm, code: code });
      var inner = api.flag(code) + (opts.showLabel ? '<span class="country-badge-text">' + esc(code) + '</span>' : '');
      return '<span class="country-badge is-verified' + sizeCls + '" data-country-badge="1" data-country-code="' + esc(code) + '" data-country-status="verified" data-country-verified="true" role="img" title="' + esc(title) + '" aria-label="' + esc(title) + '">' + inner + '</span>';
    }

    var held = status === 'vpn_flagged';
    var utitle = held
      ? t('country.badge.vpnTitle', 'Connection country unverified — VPN/proxy suspected, review held (not a violation)')
      : t('country.badge.unverifiedTitle', 'Connection country not verified yet — shown as a globe, not a flag');
    var txt = t('country.badge.unverified', 'Unverified');
    return '<span class="country-badge is-unverified' + sizeCls + '" data-country-badge="1" data-country-code="" data-country-status="' + esc(status) + '" data-country-verified="false" role="img" title="' + esc(utitle) + '" aria-label="' + esc(utitle) + '">' +
      icon('globe', opts.size === 'lg' ? 18 : 16) + '<span class="country-badge-text">' + esc(txt) + '</span></span>';
  };

  /** Compact status chip for Settings / Admin (neutral wording — VPN is not a violation). */
  api.statusChip = function (profile) {
    var status = (profile && profile.country_status) || 'unverified';
    if (api.isVerified(profile)) return '<span class="badge badge-ok" data-country-status-chip="verified">' + esc(t('country.status.verified', 'Verified')) + '</span>';
    if (status === 'vpn_flagged') return '<span class="badge badge-warn" data-country-status-chip="vpn_flagged">' + esc(t('country.status.vpn_flagged', 'VPN/proxy suspected · review held')) + '</span>';
    return '<span class="badge badge-neutral" data-country-status-chip="unverified">' + esc(t('country.status.unverified', 'Unverified')) + '</span>';
  };

  /** Select options: popular countries first (or the full list), plus present codes. */
  api.options = function (presentCodes, opts) {
    opts = opts || {};
    var base = opts.compact ? POPULAR.slice() : COUNTRIES.map(function (c) { return c.code; });
    var codes = base.slice();
    (presentCodes || []).forEach(function (c) {
      c = String(c || '').toUpperCase();
      if (/^[A-Z]{2}$/.test(c) && codes.indexOf(c) < 0) codes.push(c);
    });
    var out = codes.map(function (c) {
      var nm = api.name(c);
      return { code: c, name: nm, label: nm + ' (' + c + ')' };
    });
    if (opts.includeUnverified) {
      out.push({ code: 'unverified', name: t('country.filter.unverified', 'Unverified'), label: t('country.filter.unverified', 'Unverified') });
    }
    return out;
  };

  /** Does a public profile match a country filter ('all' | 'unverified' | ISO-2)? */
  api.matches = function (profile, filter) {
    if (!filter || filter === 'all') return true;
    if (filter === 'unverified') return !api.isVerified(profile);
    return api.isVerified(profile) && String(profile.country_code || '').toUpperCase() === String(filter).toUpperCase();
  };

  /** Country <select> for Explore / Search filters (no emojis — plain labels). */
  api.filterSelectHtml = function (scope, selected, presentCodes) {
    var cur = selected || 'all';
    var opts = ['<option value="all"' + (cur === 'all' ? ' selected' : '') + '>' + esc(t('country.filter.all', 'All countries')) + '</option>'];
    api.options(presentCodes, { compact: true, includeUnverified: true }).forEach(function (o) {
      opts.push('<option value="' + esc(o.code) + '"' + (cur === o.code ? ' selected' : '') + '>' + esc(o.label) + '</option>');
    });
    return '<select class="input country-filter-select" id="' + esc(scope) + '-country-filter" data-change="country-filter" data-scope="' + esc(scope) + '" aria-label="' + esc(t('country.filter.label', 'Filter by country')) + '">' + opts.join('') + '</select>';
  };

  /* ------------------------------------------------------- disclosure text */

  /** Clear disclosure BEFORE signup / access request AND in the Privacy Policy. */
  api.disclosureHtml = function (kind) {
    kind = kind || 'signup';
    var heading = kind === 'request'
      ? t('country.disclosure.requestTitle', 'Before you request access: your connection country is public')
      : t('country.disclosure.signupTitle', 'Before you sign up: your connection country is public');
    var items = [
      t('country.disclosure.public', 'Crevia shows your connection/residence country as a small flag next to your nickname on your profile, Explore & Search, and in posts and comments.'),
      t('country.disclosure.noHide', 'It is public for every member by default — there is no hide option.'),
      t('country.disclosure.scope', 'Connection/residence region only — NOT verified nationality or citizenship. Raw IP address, city, and street address are NEVER publicly displayed.'),
      t('country.disclosure.moderation', 'Moderation is strictly based on policy violations, never nationality or language.')
    ];
    return '<aside class="country-disclosure" data-country-disclosure="' + esc(kind) + '" role="note" aria-label="' + esc(heading) + '">' +
      '<div class="country-disclosure-head">' + icon('globe', 16) + '<strong>' + esc(heading) + '</strong></div>' +
      '<ul class="country-disclosure-list">' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<p class="country-disclosure-note">' + esc(t('country.disclosure.note', 'VPN or proxy connections may show a globe icon + Unverified until an admin review confirms your country. You can request a correction or relocation review in Settings → Country at any time.')) + '</p>' +
    '</aside>';
  };

  /* ------------------------------------------------ settings request form */

  api.requestsHtml = function (requests) {
    var list = requests || [];
    if (!list.length) return '<p class="empty country-requests-empty">' + esc(t('country.requests.empty', 'No country change requests yet.')) + '</p>';
    return '<div class="country-requests">' + list.map(function (r) {
      var st = r.status || 'pending';
      var kind = st === 'approved' ? 'ok' : st === 'rejected' ? 'danger' : 'warn';
      var stLabel = st === 'approved' ? t('country.status.approved', 'Approved') : st === 'rejected' ? t('country.status.rejected', 'Rejected') : t('country.status.pending', 'Pending review');
      var from = r.current_country_code ? api.flag(r.current_country_code) + ' ' + esc(r.current_country_code) : icon('globe', 14) + ' ' + esc(t('country.badge.unverified', 'Unverified'));
      var to = api.flag(r.requested_country_code) + ' ' + esc(api.name(r.requested_country_code) + ' (' + r.requested_country_code + ')');
      return '<article class="country-request-item" data-country-request-id="' + esc(r.id) + '" data-country-request-status="' + esc(st) + '">' +
        '<div class="country-request-head"><span class="country-request-move">' + from + ' <span class="country-arrow" aria-hidden="true">' + icon('arrow-right', 14) + '</span> ' + to + '</span>' +
        '<span class="badge badge-' + kind + '">' + esc(stLabel) + '</span></div>' +
        (r.reason ? '<p class="small muted country-request-reason">' + esc(r.reason) + '</p>' : '') +
        (r.admin_note ? '<blockquote class="quote"><span class="quote-label">' + esc(t('country.requests.adminNote', 'Note from the admin')) + '</span><p class="pre-wrap">' + esc(r.admin_note) + '</p></blockquote>' : '') +
        '<p class="ticket-meta">' + esc(t('country.requests.sent', 'Sent')) + ' ' + C2time(r.created_at) + (r.reviewed_at ? ' · ' + esc(t('country.requests.reviewed', 'Reviewed')) + ' ' + C2time(r.reviewed_at) : '') + '</p>' +
      '</article>';
    }).join('') + '</div>';
  };

  function C2time(iso) {
    if (window.C2 && window.C2.timeHtml) return window.C2.timeHtml(iso);
    return esc(iso || '');
  }

  api.requestFormHtml = function (profile, requests) {
    var list = requests || [];
    var pending = null;
    for (var i = 0; i < list.length; i++) { if (list[i].status === 'pending') { pending = list[i]; break; } }
    if (pending) {
      return '<div class="country-request-pending" data-country-request-pending="1">' + icon('hourglass', 16) +
        '<span>' + esc(t('country.form.pending', 'You already have a pending request for {code}. An admin will review it soon.', { code: pending.requested_country_code })) + '</span></div>';
    }
    var cur = (profile && profile.country_code) ? String(profile.country_code).toUpperCase() : '';
    var opts = ['<option value="">' + esc(t('country.form.choose', 'Choose a country…')) + '</option>'];
    api.options([cur], {}).forEach(function (o) {
      opts.push('<option value="' + esc(o.code) + '"' + (cur === o.code ? ' selected' : '') + '>' + esc(o.label) + '</option>');
    });
    return '<form class="form country-request-form" data-form="country-change" id="country-request-form" novalidate>' +
      '<label class="field"><span class="label">' + esc(t('country.form.countryLabel', 'Country to review')) + '</span>' +
        '<select class="input" name="requested_country_code" id="country-request-code" required>' + opts.join('') + '</select></label>' +
      '<label class="field"><span class="label">' + esc(t('country.form.reasonLabel', 'Reason (relocation, misdetection, VPN)')) + '</span>' +
        '<textarea class="input" name="reason" id="country-request-reason" rows="3" maxlength="500" required placeholder="' + esc(t('country.form.reasonPlaceholder', 'e.g. I moved to Canada in December — please review my country.')) + '"></textarea></label>' +
      '<p class="field-error" id="country-request-error" role="alert" hidden></p>' +
      '<div class="btn-row"><button class="btn primary" type="submit" id="country-request-submit">' + esc(t('country.form.submit', 'Submit request for admin review')) + '</button>' +
      '<span class="help">' + esc(t('country.form.help', 'Only an admin can change your public country. Your flag stays as it is until the request is approved.')) + '</span></div>' +
    '</form>';
  };

  /* ------------------------------------------------------- zero-cost check */

  /**
   * Calls the zero-cost `country-check` Edge Function once per signed-in user
   * per page session (plus a short per-browser cooldown so repeated reloads do
   * not repeat the call). The server detects the connection country from the
   * request's network headers / a free server-side IP→country lookup — the
   * browser never sends an IP. On success the profile's country fields are
   * updated in place; the caller re-renders when `changed` is true. Silent on
   * failure (keeps the current country / globe icon).
   */
  var CHECK_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes per browser per account
  api.check = async function (force) {
    var C2 = window.C2; var st = C2 && C2.state;
    if (!C2 || !st || !st.sb || !st.session || !st.profile) return null;
    var cfg = C2.CFG || {};
    if (cfg.COUNTRY_CHECK && cfg.COUNTRY_CHECK.enabled === false) return null;
    var uid = st.session.user.id;
    if (!force && st._countryCheckedFor === uid) return st._countryCheckResult || null;
    var lsKey = 'crevia2_country_check_at_' + uid;
    try {
      var lastAt = Number(localStorage.getItem(lsKey) || 0);
      if (!force && lastAt && (Date.now() - lastAt) < CHECK_COOLDOWN_MS) {
        st._countryCheckedFor = uid;
        return st._countryCheckResult || null;
      }
    } catch (e0) { /* localStorage unavailable — continue */ }
    st._countryCheckedFor = uid;
    try { localStorage.setItem(lsKey, String(Date.now())); } catch (e1) { /* ignore */ }
    try {
      var res = await st.sb.functions.invoke('country-check', { body: {} });
      if (res.error || !res.data || res.data.ok !== true) return null;
      var d = res.data;
      st._countryCheckResult = d;
      var changed = false;
      if (st.profile && (st.profile.country_code !== (d.country_code || null) || st.profile.country_status !== (d.country_status || 'unverified'))) {
        changed = true;
      }
      if (st.profile) {
        st.profile.country_code = d.country_code || null;
        st.profile.country_status = d.country_status || 'unverified';
        if (d.country_updated_at) st.profile.country_updated_at = d.country_updated_at;
      }
      d._uiChanged = changed;
      return d;
    } catch (e) {
      return null;
    }
  };

  /** Admin-only flag display preview: the same badge component on post header,
   *  comment and friends row. Rendered ONLY inside #/admin/country — never on a
   *  member-facing screen. */
  api.previewHtml = function (profile) {
    var p = profile || {};
    var badge = api.badge(p);
    var who = esc(p.display_name || p.handle || t('country.preview.you', 'You'));
    var soon = (window.C2 && window.C2.badge) ? window.C2.badge(t('country.preview.adminBadge', 'Admin only'), 'info') : '';
    return '<div class="card country-preview-card" data-country-preview="admin" data-admin-only="1">' +
      '<div class="card-head"><div><p class="eyebrow">' + esc(t('country.preview.adminEyebrow', 'Admin only · Flag display preview')) + '</p><h2>' + esc(t('country.preview.title', 'Flag display preview')) + '</h2></div>' + soon + '</div>' +
      '<p class="help">' + esc(t('country.preview.sub', 'The same badge component is used on posts, comments and the Friends list.')) + '</p>' +
      '<div class="country-preview-list">' +
        '<div class="country-preview-row country-preview-post" data-country-preview-row="post"><span class="country-preview-kind">' + esc(t('country.preview.post', 'Post header')) + '</span><span class="country-preview-name"><strong>' + who + '</strong>' + badge + '</span><span class="muted small">' + esc(t('country.preview.samplePost', 'A quiet morning walk by the river')) + '</span></div>' +
        '<div class="country-preview-row country-preview-comment" data-country-preview-row="comment"><span class="country-preview-kind">' + esc(t('country.preview.comment', 'Comment')) + '</span><span class="country-preview-name"><strong>' + who + '</strong>' + badge + '</span><span class="muted small">' + esc(t('country.preview.sampleComment', 'I loved this post — reading it again tonight.')) + '</span></div>' +
        '<div class="country-preview-row country-preview-follower" data-country-preview-row="friend"><span class="country-preview-kind">' + esc(t('country.preview.friend', 'Friends list')) + '</span><span class="country-preview-name"><strong>' + who + '</strong>' + badge + '</span><span class="muted small">»' + esc(p.handle || 'member') + '</span></div>' +
      '</div>' +
    '</div>';
  };

  /* Brief-compatible alias: reusable renderCountryBadge(profile, opts) helper
   * (Profile, Explore/Search, drawer — and Phase 2 posts / comments / followers). */
  api.renderCountryBadge = api.badge;

  api._FLAGS = FLAGS;
  api._COUNTRIES = COUNTRIES;

  window.C2_COUNTRY = api;
  window.renderCountryBadge = api.badge;
  window.C2 = window.C2 || {};
  window.C2.country = api;

  /* ------------------------------------------- shared member actions */

  window.C2.reloadMyCountry = async function () {
    var C2 = window.C2; var st = C2 && C2.state;
    if (!C2 || !st || !st.sb || !st.session || !st.countrySupported) return;
    var r = await st.sb.from('country_change_requests')
      .select('id,current_country_code,requested_country_code,reason,status,admin_note,reviewed_at,created_at')
      .eq('user_id', st.session.user.id).order('created_at', { ascending: false }).limit(20);
    if (!r.error) st.countryRequests = r.data || [];
  };

  window.C2.forms['country-change'] = async function (form) {
    var C2 = window.C2; var st = C2.state;
    var code = String(form.elements.requested_country_code.value || '').trim().toUpperCase();
    var reason = String(form.elements.reason.value || '').trim();
    var errEl = document.getElementById('country-request-error');
    function showErr(m) {
      if (errEl) { errEl.textContent = m; errEl.hidden = false; }
      else C2.toast(m, 'danger');
    }
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
    if (!/^[A-Z]{2}$/.test(code)) { showErr(t('country.error.code', 'Please choose a country.')); return; }
    if (reason.length < 3) { showErr(t('country.error.reason', 'Please write a short reason (3–500 characters).')); return; }
    if (reason.length > 500) { showErr(t('country.error.reason', 'Please write a short reason (3–500 characters).')); return; }
    var btn = form.querySelector('button[type=submit]');
    if (btn) { btn.disabled = true; btn.textContent = t('common.saving', 'Saving…'); }
    var res = await st.sb.rpc('submit_country_change_request', { p_requested_country_code: code, p_reason: reason });
    if (btn) { btn.disabled = false; btn.textContent = t('country.form.submit', 'Submit request for admin review'); }
    if (res.error) {
      showErr(C2.rpcErrMsg(res.error.message || ''));
      return;
    }
    C2.toast(t('country.requestSent', 'Request sent — an admin will review it.'));
    await C2.reloadMyCountry();
    await C2.rerenderKeepScroll();
  };
})();
