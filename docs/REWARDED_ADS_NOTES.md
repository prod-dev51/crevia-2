# Crevia 2.0 — Rewarded Ads (AI usage recovery) & Banner Ad Placement Notes

Last updated: 2026-12-31 · Test mode only · **$0** additional cost · **no paid subscription / payment features**

This document covers two **separate** ad systems in Crevia 2.0:

1. **Rewarded ads for AI usage recovery** (mock test mode) — member watches a (mock) ad to
   recover a percentage of the daily CreviBot / Guardian member AI usage.
2. **Normal banner ad placement** — a stricter, hosting-safe placement system that shows
   banner ads **only** on the home feed and the public blog/post view.

They share nothing at runtime: rewarded ads live in `ai_platform_settings.rewarded_ad_*`,
`ai_rewarded_ad_grants`, `ai_rewarded_ad_sessions` and the `*_rewarded_ad_*` RPCs;
banner ads live in `platform_settings.ads_enabled / ads_approved / ad_provider`,
`ad_slots` and `js/ads.js`.

---

## 0. Absolute rules in force

| Rule | Status |
| --- | --- |
| Mock rewarded ad ONLY (real ad serving OFF) | `rewarded_ads_enabled = false`, `rewarded_ads_mock_enabled = true`, `rewarded_ad_provider = 'mock'` |
| Real rewarded ads (Google Ad Manager) | OFF until separate approval. Turning `rewarded_ads_enabled` ON requires `rewarded_ad_provider = 'gam'` **and** a non-empty `rewarded_ad_unit_path` (server raises `real_rewarded_ads_not_configured` otherwise). |
| Paid subscriptions / payments | Not added. `plans` stays free-only, `billing_enabled = false`. |
| Banner ads | OFF (`ads_enabled = false`, `ads_approved = false`, `ad_provider = 'none'`) until review approval. |
| Crevia 1.0 (`prod-dev51/crevia`, `dumddjhezpnkusrbvrzy`) | Untouched. |
| Extra cost | $0 — no external API (ad network, AI, SSV) is called anywhere. |
| Existing data | `»crevibot`, `»guardian`, `»gaejak` (admin), migrations 000–014, `crevibot_kb_revisions` history preserved (append-only trigger). |

---

## 1. Rewarded ad usage recovery (mock rewarded ad test mode)

### 1.1 Data model (`supabase/015_ai_rewarded_ad_recovery.sql`)

`ai_platform_settings` (existing columns preserved) gains:

| Column | Default | Range / values | Meaning |
| --- | --- | --- | --- |
| `rewarded_ads_enabled` | `false` | boolean | Real rewarded ad serving (GAM etc.) — OFF until approval |
| `rewarded_ads_mock_enabled` | `true` | boolean | Allows the built-in **Mock Rewarded Ad** test player |
| `rewarded_ad_provider` | `'mock'` | `mock` / `gam` / `none` | Future provider slot (GAM = Google Ad Manager) |
| `rewarded_ad_unit_path` | `NULL` | ≤ 200 chars | Reserved GAM ad unit path |
| `rewarded_ad_recovery_pct` | `50` | 10–100 | % of the **base** daily member token limit recovered per earned ad |
| `rewarded_ad_daily_max` | `1` | 0–5 | Max granted recoveries per member per UTC day |

New tables (both RLS enabled, no `anon` privileges, RPC-only writes):

- **`ai_rewarded_ad_grants`** — the anti-abuse ledger
  - `id`, `user_id`, `usage_date` (UTC), `grant_seq`, `tokens_granted`, `recovery_pct`,
    `idempotency_key` (UNIQUE), `provider` (`mock`/`gam`), `status`
    (`granted` / `aborted` / `no_fill` / `rejected_duplicate` / `limit_reached`),
    `device_hint` (only `ua:<12-hex hash>` — never raw UA or IP), `estimated_revenue_usd`
    (always 0 in mock mode), `created_at`.
  - **`UNIQUE (user_id, usage_date, grant_seq)`** + **`UNIQUE (idempotency_key)`** →
    duplicate rewards, refresh abuse and multi-device abuse are blocked at the database level.
  - `usage_date` is UTC; the bonus only counts for `usage_date = current UTC date`, so **unused
    recovery never carries over to the next day** (automatically 0 carry-over).
  - Members: `SELECT` own rows only (`user_id = auth.uid()`); admins: `is_admin()` SELECT.
    `anon`: no table privilege → 401.
- **`ai_rewarded_ad_sessions`** — one-time server-issued nonce keys (10-minute TTL, single use,
  one active key per member per day). No client grants at all.

### 1.2 RPCs (all `SECURITY DEFINER`, `EXECUTE` granted to `authenticated` only — `anon` gets 401/403)

| RPC | Who | Behaviour |
| --- | --- | --- |
| `get_my_ai_usage_with_recovery()` | signed-in member | Combined **CreviBot + Guardian member pool** (`member_chat`, `guardian_chat`, `guardian_member_chat` → one common daily limit, identical on PC and mobile). Returns `base_daily_limit`, `bonus_tokens_today`, `effective_daily_limit`, `tokens_used_today`, `remaining_tokens`, `recovery_pct`, `next_grant_tokens`, `grants_used_today`, `grants_max_today`, `can_watch_ad`, `rewarded_ads_enabled`, `rewarded_ads_mock_enabled`, `rewarded_ad_provider`, `mock_mode`, `rewarded_ads_available`, `cost_cap_blocked`, `resets_at_utc`, plus the legacy gauge keys (`used_tokens`, `limit_tokens`, `remaining`, `percent`, `warning`, …). |
| `start_rewarded_ad_session()` | signed-in member | Pre-checks active profile, availability (mock or real-ready GAM), service cost cap (`ai_cost_cap_state()`), `member_daily_tokens > 0`, daily max, and a per-day attempt ceiling (12 rows/day). Issues (or reuses a still-valid) one-time `idempotency_key`. Returns `limit_reached` / `cost_cap_reached` / `disabled` without issuing a key. |
| `claim_rewarded_ad_recovery(p_idempotency_key, p_outcome, p_provider default 'mock')` | signed-in member | Locks the session row `FOR UPDATE` + advisory lock per member/UTC-day. `p_outcome = 'earned'` → inserts a `granted` row with `tokens_granted = floor(base * pct / 100)` (default +10,000 for a 20,000 base). `'closed_early'` → status `aborted`, **0 tokens**, audit row only. `'no_fill'` → status `no_fill`, **0 tokens**. Already-used/unknown/expired key → `rejected_duplicate`, 0 tokens. Earned after daily max → `limit_reached`, 0 tokens. A DB `unique_violation` is caught and returned as `rejected_duplicate` — never double-paid. |
| `admin_rewarded_ad_overview()` | `is_admin()` only (else `42501` → 403) | Settings, today's stats, 7-day series, latest 50 grants (with member handle), status counts, **estimated ad revenue vs AI API cost** comparison (`economics`, both $0.00 today), cost cap state. |
| `admin_rewarded_ad_update_settings(p_settings jsonb)` | `is_admin()` only | Saves `rewarded_ads_enabled`, `rewarded_ads_mock_enabled`, `rewarded_ad_provider`, `rewarded_ad_unit_path`, `rewarded_ad_recovery_pct` (10–100), `rewarded_ad_daily_max` (0–5), `member_daily_tokens` (0–1,000,000). Writes `admin_audit_logs` (`rewarded_ad_settings_updated`). Refuses real serving without a valid GAM config. |

Related patches in the same migration:

- `admin_ai_kill_switch()` now also sets `rewarded_ads_enabled = false` and
  `rewarded_ads_mock_enabled = false` (emergency stop covers rewarded ads).
- `ai_usage_json()` and `crevibot_chat()` now include today's granted bonus and the shared member
  pool in the daily limit, so a granted recovery really extends the live chat limit when AI chat
  is switched on later.
- `crevibot_kb`: EN/KO pair **`rewarded-ad-recovery`** (category `Plans`, status `live`,
  lifecycle `live`). Revisions history stays append-only (345 → 347 rows).
- `ad_slots`: slot key check widened with `post_side_sticky` + one new slot row (see §2).

### 1.3 Frontend

- `js/crevibot.js` — CreviBot sheet:
  - **Under the daily usage gauge** (both the mini gauge in the Chat tab and the full gauge in the
    Usage tab) a **Rewarded ad recovery** box renders: `광고 보고 사용량 50% 회복` /
    `Watch ad to recover 50%` (percent, tokens and remaining count come from the server), a
    remaining counter (`오늘 1/1회 남음` / `오늘 회복 완료`), and the honest label
    `테스트용 모의 광고 · 실제 수익 $0 · 실제 광고 송출 없음`.
  - When `grants_used_today >= grants_max_today` the button is disabled and reads
    `오늘 회복 완료` / `Recovered today`.
  - **Mock Rewarded Ad modal** (`data-cv-ad-modal`): opens only on a voluntary click
    (`data-action="cv-ad-open"`), calls `start_rewarded_ad_session()`, and shows three simulation
    outcome buttons — `보상 획득 완료 (Earned)` / `중도 닫기 (미획득)` / `광고 없음 (No-fill)` —
    plus a close (X / backdrop) which is treated as *closed early* (0 tokens, audited).
    - Earned → gauge refreshes immediately from the RPC response (`+10,000 tokens`, effective limit
      20,000 → 30,000) and the button turns into `오늘 회복 완료`.
    - Closed early → toast, no tokens, sessions stays available for the remaining daily count.
    - No-fill → in-modal notice (“no ad is available right now, no reward was granted”) with
      Try again / Close.
  - Usage tab lists base daily limit, rewarded bonus today, effective daily limit and grants
    today, plus the no-carry-over note.
- **Admin `#/admin/crevibot?tab=rewarded`** (“Rewarded Ads”):
  - Toggles: `rewarded_ads_enabled` (real, OFF), `rewarded_ads_mock_enabled` (mock test).
  - Provider select + GAM unit path field (reserved).
  - Number fields: base daily tokens, recovery percent, max rewards per day, with a live
    “next reward = +N tokens” helper.
  - Revenue vs AI API cost comparison card (six cells: revenue today/month/total, AI cost
    today/month, net today — all $0.00 now).
  - Service cost cap meters + Kill Switch button (linked to the emergency stop).
  - Recent grants / audit table (time, member handle, status badge, tokens, %, provider, seq,
    est. revenue, device hint) and a 7-day daily summary.
  - A clear note: banner ads live separately in **Ads & Monetization** (`#/admin/ads`).

### 1.4 Honest limits of web rewarded-ad verification (read before turning real ads on)

- On the web, a rewarded ad runs **inside the browser**. A client-side “ad finished” event can be
  forged (dev tools, patched JS), so **client events alone can never fully verify a reward**.
- What we have today as the first line of defence (already enforced server-side):
  1. One-time server-issued `idempotency_key` (single use, 10-minute TTL, locked `FOR UPDATE`).
  2. Daily max per member per UTC day + a per-day attempt ceiling.
  3. DB `UNIQUE(user_id, usage_date, grant_seq)` and `UNIQUE(idempotency_key)` — no double grants.
  4. UTC-day-only bonus (no carry-over), shared member pool, cost-cap and kill-switch gating.
- **Planned for real GAM integration**:
  - Google Ad Manager **rewarded web ads** with an Ad Manager ad unit path stored in
    `rewarded_ad_unit_path` (provider `gam`).
  - Google Ad Manager **server-side verification (SSV)** callback — a small Supabase Edge Function
    (free tier) that receives GAM's signed reward callback, verifies its signature, and marks the
    grant server-side before the client can claim it. Until that exists, the server limit / nonce /
    unique-constraint layer above remains the primary defence, and the UI says the player is a
    mock test.
- No real ad code is shipped in this version: `js/ads.js` only holds placeholder adapters and
  `rewarded_ad_provider = 'mock'` serves the built-in test player.

---

## 2. Banner ad placement system (improved)

### 2.1 Allowed surfaces (hard guard — JS + CSS)

Banner ads render **only** on:

| Route | Surface | Slot | Layout |
| --- | --- | --- | --- |
| `#/` (Home) | Home feed | `home_feed` | Inline between posts (collapses to nothing when OFF) |
| `#/u/<handle>` (public blog / post view) | Desktop wide: `≥1200px` width **and** `≥700px` height | `post_side_sticky` | **300 × 600** vertical rail in the right margin, `position: sticky; top: 84px`, inside the page grid column so it scrolls away naturally when the post container ends |
| `#/u/<handle>` (public blog / post view) | Mobile & tablet (below the desktop breakpoint) | `post_bottom` | Responsive banner at the bottom of the post view; the rail is `display: none` |

Hard guards (`C2.ads.isSurfaceAllowed(key)` in `js/ads.js`) whitelist **only** those routes, so
banner slots are never rendered on:

- Messages (`#/messages*`) — none exist yet, and the whitelist already blocks them
- AI chat sheets (CreviBot sheet / Guardian) — sheets never call `renderSlot`
- Write (`#/write`) and Admin (`#/admin/*`)
- Explore / Search (`blog_list` slot is **retired** and no longer rendered), Settings, Auth,
  official AI blogs (`#/c/crevibot`, `#/c/guardian`), My Blog workspace

Other rules:

- **Max 1 fixed ad per screen**: on desktop wide only the sticky rail is shown (`post_bottom`
  becomes `display: none`); on mobile/tablet only the bottom banner is shown.
- **Label**: every live banner carries a “Sponsored” / “광고” chip (`ads.label` in i18n) plus its size; admin previews show “Admin preview · not live”.
- **Gate closed → zero empty space**: when `ads_enabled` / `ads_approved` / provider / slot switch
  is off (or the surface is not allowed), `renderSlot` returns `''` — no element, no gap, and the
  `has-sidebar` grid class is not added, so the page stays single-column.
- **No auto-refresh, no click-bait, no forced video/interstitial.**
- **Admin-only preview** (`#/admin/ads` → “Preview slots on pages (admin only)” checkbox,
  localStorage `crevia2_ad_preview`, only honoured when `state.isAdmin === true`): shows dashed
  placeholders for `home_feed`, the 300×600 sticky rail on PC and the bottom banner on mobile.
  Normal members and visitors never see previews.
- The `ad_slots` table keeps the old `blog_list` and `desktop_sidebar` rows for history; the admin
  slot list marks them **Retired · not rendered anywhere**.

### 2.2 Code map

- `js/ads.js` — `SLOTS` (3 active), `RETIRED_SLOTS`, `isSurfaceAllowed()`, `renderSlot()`,
  `previewCard()`, placeholder providers (`google_adsense`, `affiliate`).
- `js/views-blog.js` — public blog renders `post_bottom` + `post_side_sticky` (rail aside);
  My Blog renders no ads.
- `js/feed.js` — `home_feed` inline slot on `#/`.
- `js/views-nav.js` — Explore no longer renders any ad slot.
- `js/views-admin.js` — Ads & Monetization panel copy, preview cards, retired-slot badges.
- `styles.css` — `.ad-slot-*`, `.ad-rail-sticky`, desktop media query
  `@media (min-width: 1200px) and (min-height: 700px)`.
- `sw.js` — service worker cache `crevia2-shell-v10`.

---

## 3. Hosting terms memo (GitHub Pages vs Cloudflare Pages Free)

Read 2026-12-31 from official terms and community confirmations:

- **GitHub Pages** (GitHub Terms for Additional Products and Features — Pages section, version
  effective 2026-08-27): Pages is meant for personal and organizational project showcases and
  **“is not intended for or allowed to be used as a free web hosting service to run your online
  business, e-commerce site, or any other website that is primarily directed at either facilitating
  commercial transactions or providing commercial software as a service (SaaS)”**. “Some
  monetization efforts are permitted on Pages, such as donation buttons and crowdfunding links.”
  GitHub's Acceptable Use Policy says it does not generally prohibit advertising, but the primary
  focus of content on Pages should not be advertising or promotional marketing.
  - Reading for Crevia 2.0: while it is a free beta showcase, GitHub Pages is fine. Once the site
    runs **ads as a business** (banner ads live / rewarded ads real), it risks falling under the
    “online business / commercial SaaS” restriction.
- **Cloudflare Pages Free**: Cloudflare's Self-Serve Subscription Agreement (last updated
  2025-09-12) sets **no personal-use or non-commercial limit** on free plans or Pages; its only
  selling-related restriction is that you may not process or collect credit-card information on a
  web property receiving Free Services. The Developer Platform Service-Specific Terms name
  Cloudflare Pages and allow hosting content; Cloudflare community staff answered (Oct–Nov 2026)
  that **commercial use of the Free plan is OK** (no SLA / no technical support, lower traffic
  priority). The plans page describes the Free plan as “for personal or hobby projects that aren't
  business-critical”, but no agreement clause limits it to non-commercial use.
- **Recommendation memo**: keep GitHub Pages for the current free beta; if real ads go live
  (banner ads approved, or GAM rewarded ads enabled), migrate the static front end to
  **Cloudflare Pages Free** (still $0) first. `crevia-2` is a pure static site with relative paths
  — moving it is a repository/Pages setting change plus updating `C2.appBase()` / OAuth redirect
  URLs, not a code rewrite.

---

## 4. Verification checklist (what was tested live)

- DB: `015` applied in a single transaction, re-run idempotent (rolled back dry-run OK).
  `ai_rewarded_ad_grants` / `ai_rewarded_ad_sessions` exist, RLS on, `anon` has no privilege,
  member has SELECT only on own grants, functions executable by `authenticated` only.
- API (temp member, created and fully deleted after):
  - `earned` → `granted`, +50% of base (base 20,000 → +10,000; effective limit 30,000).
  - Same `idempotency_key` again → `rejected_duplicate`, 0 tokens (no second row).
  - Second session after daily max → `limit_reached` / `start` returns `limit_reached`,
    0 tokens.
  - `closed_early` → `aborted`, 0 tokens; `no_fill` → `no_fill`, 0 tokens.
  - UTC next-day: granting a row dated yesterday adds **0** to today's bonus (SQL check).
  - `anon` calling the RPCs / selecting the table → 401; normal member calling the admin RPCs →
    403 (`admin_only`).
- Live UI (Playwright, KO/EN × mobile 390×844 / PC 1280×800 / PC 1440×900 × light/dark):
  gauge → recovery button position, mock ad modal (close early = no recovery, no-fill notice,
  earned → gauge recovers, button becomes `오늘 회복 완료`), admin rewarded tab settings + ledger
  + revenue vs cost card, admin ads preview toggle with 300×600 sticky rail (PC) and mobile bottom
  banner, no ads on `#/write`, `#/admin/*`, `#/explore`, AI chat sheet; console errors 0,
  HTTP 4xx/5xx 0, horizontal overflow 0.
- Screenshots: `browser/crevia2_rewarded_ads/`.
- Cost: $0 (no external call). Crevia 1.0 untouched.
