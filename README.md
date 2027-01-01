# Crevia 2.0 — Invite-Only Global SNS Blogging Platform (Beta)

Crevia 2.0 is the next generation of **Crevia** (`https://prod-dev51.github.io/crevia/`): a global, SNS-style multi-blog platform where every approved member gets one personal blog (mint theme, dark mode, English-first, mobile + desktop) and a shared home feed.

This repository (`prod-dev51/crevia-2`) is the **isolated Phase 0 scaffold**. It contains the architecture/schema baseline and setup documentation only — no application UI, no credentials, and **no connection to the production Crevia v1.0**.

> **Status:** Phase 0 (isolated setup & schema scaffold). Billing is **strictly disabled** during beta (`platform_settings.billing_enabled = false`). Free tier only.

> **Phase 1 status (built, E2E-verified, committed locally — awaiting owner deploy):** zero-build static web app + `supabase/001_phase1_patch.sql` + `supabase/functions/signup-ip-check/`. See **§0 Phase 1** below and `docs/PHASE1_LAUNCH_CHECKLIST.md`.

> **Automatic connection-country detection (029, 2027-01-01):** `supabase/029_auto_country_detection.sql` adds the `country_observations` ledger (ISO-2 code + UTC date + timestamps + hit count + source label only — **no IP**), `apply_country_check` v2 (first valid observation confirms an unverified/NULL profile; a confirmed country only auto-changes after the different candidate is seen on **≥ 3 distinct UTC days spanning ≥ 7 days**; `T1`/VPN keeps a confirmed flag and flags an unverified one `vpn_flagged`; `XX`/empty keeps the current state) and `country_check_state` (service-role cooldown read). `country-check` (v2) and `signup-ip-check` detect the country server-side: trusted proxy header first (absent on Supabase Edge — measured), else a free public IP→country lookup (`api.country.is`, no key, $0) with the client IP in memory only. The client check runs in the background on every signed-in session (5-min browser cooldown). Service worker cache `crevia2-shell-v25`, `index.html` `?v=25`. See `docs/AUTO_COUNTRY_DETECTION_029.md`. **$0, no paid GeoIP API.**

> **Rewarded ads (mock test mode) + banner ad placement (015, 2026-12-31):** `supabase/015_ai_rewarded_ad_recovery.sql` adds `ai_platform_settings.rewarded_ad_*` (real serving OFF, mock test ON), `ai_rewarded_ad_grants` / `ai_rewarded_ad_sessions` (UNIQUE user/UTC-date/seq + one-time key), the `get_my_ai_usage_with_recovery` / `start_rewarded_ad_session` / `claim_rewarded_ad_recovery` RPCs, admin `admin_rewarded_ad_overview` / `admin_rewarded_ad_update_settings`, KB `rewarded-ad-recovery` (EN/KO) and the `post_side_sticky` ad slot key. UI: recovery button under the CreviBot usage gauge + **Mock Rewarded Ad** modal (Earned / Close early / No-fill), admin **#/admin/crevibot?tab=rewarded**. Banner ads now render **only** on the home feed (`home_feed`) and the public blog/post view (300×600 desktop sticky rail `post_side_sticky` ≥1200px & ≥700px tall + mobile bottom `post_bottom`), never on Messages, AI chat sheets, Write or Admin; `blog_list` / `desktop_sidebar` are retired. Service worker cache `crevia2-shell-v10`. See `docs/REWARDED_ADS_NOTES.md` (includes GitHub Pages vs Cloudflare Pages Free hosting-terms memo). **$0, no paid tiers.**

---

## 0. Phase 1 — Delivered & Verified

**Monetization model (updated):** 100 % free, ad-supported platform. There are **no paid tiers, checkouts or upgrades** in the UI; every member gets the same baseline (50 MB storage, 20 MB max video per file, light/dark themes, basic visitor analytics). `billing_enabled = false` stays locked; `plans` / `subscriptions` / `billing_events` tables are preserved untouched.

### 0.1 What is in this repository now

| Path | Purpose |
| --- | --- |
| `index.html`, `styles.css` | App shell (English-first, mint palette, light/dark, mobile 390×844 + desktop 1280×800) |
| `config.js` | Public config only — Supabase URL + publishable/anon key (no secrets) |
| `vendor/supabase.js` | `@supabase/supabase-js` 2.58.0 UMD bundle (vendored, no build step, no CDN dependency) |
| `js/i18n.js` | Dictionary-driven i18n — **English + 한국어 active** (`EN / KO` toggle in drawer & settings), more locales shown “Coming soon” |
| `js/core.js` | Router (`#/…`), auth/session, gates, theme/font/language prefs (localStorage + `profiles.user_preferences`), support tickets, visitor tracking, topbar (Search · **CreviBot** · Settings · Menu) / 5-tab bottom bar, CreviBot FAQ sheet |
| `js/icons.js` | Bundled Lucide-style inline SVG line icons (1.75 stroke, `currentColor`, 16/18/20/22 px, zero CDN) + `bee-home` (original honeybee line icon for the Home tab) |
| `assets/mascots/` | Official Crevia honeybee robot mascots (standalone SVG): `crevibot.svg` (warm yellow + mint hero), `crevibot-face.svg` (header face icon, 22–24 px), `crevia-guardian.svg` (deep navy + gold guard honeybee, admin-only), `bee-home-line.svg` (monochrome line bee, `currentColor`, 1.75) |
| `assets/avatars/` | **3 default member honeybee avatars (original SVG, 128×128, circular-friendly)** — `bee-mint.svg` (soft mint circle, automatic default for new signups), `bee-honey.svg` (warm honey yellow), `bee-bluegray.svg` (calm blue-gray). Organic, smiling bees — clearly distinct from the CreviBot / Crevia Guardian robot mascots (never in the member picker). **0 bytes of member storage quota** |
| `js/avatars.js` | **Default avatar registry (client module)** — `C2.avatars.list()` · `C2.avatars.resolve(profile)` (custom `avatar_url` wins → else `default_avatar_key` bee, default `bee-mint`; never CreviBot/Guardian) · `avatarHtml(profile)` used by `C2.avatarHtml` everywhere (My Blog / profile, posts, Friends, Alerts previews, Explore/Search, ☰ drawer) · deleting a custom avatar **or a broken `<img>` (`onerror`)** restores the member's default honeybee |
| `js/qr.js` | **Pure-JS QR code generator** — inline SVG, Model 2 byte mode, ECC level L, versions 1–10 (up to 271 bytes), all 8 masks with penalty scoring. **Zero external QR API, $0, works offline**; exposes `C2QR.encode()` / `C2QR.svg()` (rendered in Share Blog) |
| `js/blog-home.js` | **My Blog management panels** (`C2.blog`) — Blog Management card rows + **Edit Home** (name · intro · bio · 3 bee avatars / custom upload / delete → restores default bee · cover presets + URL · theme bg/accent · default view mode list/feed/album · **live preview** · Save via `update_blog_home`), **Manage Categories** (add · edit · reorder ↑↓ · per-category post counts · visibility public/friends/private · `rec_topic` · delete → posts move to the default category), **Share Blog** (URL · Copy link · `navigator.share` with honest fallback · QR SVG) — owner/visitor rules enforced |
| `js/captcha.js` | Modular CAPTCHA adapter (providers `hcaptcha` · `turnstile` · `recaptcha_v2` · `none`): risk-triggered UI only (3+ failed logins · rate-limit · bot/signup signal), honest unconfigured notice, 15-min lockout banner, server-side token verification via `verify-captcha` |
| `js/ads.js` | Modular banner ad engine: active slots `home_feed` (Home), `post_side_sticky` (300×600 desktop sticky rail on the public post view) and `post_bottom` (mobile/tablet bottom banner); `blog_list` / `desktop_sidebar` retired. **Hard guard:** allowed surfaces = Home feed + public blog/post view only (never Messages / AI chat / Write / Admin); **hard safety gate** `ads_enabled AND ads_approved` (both default false); max 1 fixed ad per screen; normal users see nothing while closed; admin-only dashed preview. Zero external ad requests. Rewarded ads (usage recovery) are a separate system (`crevibot.js` + `rewarded_ad_*`). |
| `js/country.js` | **Country / flag display system (client module)** — reusable `C2.country.badge(profile)` / `renderCountryBadge(profile)` (crisp inline SVG rectangular flags for 50 ISO-2 codes + ISO pill fallback; monochrome Lucide `globe` + `Unverified` when not verified), country filter selects, pre-signup disclosure, request form, Phase 2 preview (posts / comments / friends list), zero-cost `country-check` call. **Zero emojis, zero paid APIs** |
| `js/friends.js` | **Mutual two-way Friends (client module)** — `C2.friends` state/loader (pending requests, friendships, blocks, muted authors, interests), relationship lookup, mutual friend button (Add friend · Pending · Cancel · Accept request · Friends · Remove · Blocked), `#/friends` view with **Friends List · Received Requests · Sent Requests · Blocked** (+ muted authors), profile friend action bar, Settings → Blocked accounts panel. Every member row shows `renderCountryBadge(profile)`. **No one-way Follow anywhere** |
| `js/feed.js` | **Content-based Post Recommendation feed** — Home `#/home` with **Recommended · Friends · Popular · Latest**, post cards (author + country flag, category/tags, visibility chip, reason badge, Not interested · Hide author's posts · Block), **Manage interests** sheet (categories / tags, remove, reset). Pure SQL scoring (`get_home_feed`) — **$0, no AI API, zero people suggestions** |
| `js/views-auth.js` | Sign in / sign up / email verification + resend / forgot + reset password / Google & GitHub OAuth (honest “Setup needed” badge) / Request Access (HMAC IP note) / pending · rejected · suspended screens with Contact Support |
| `js/views-blog.js` | Personal blog creation wizard (1 blog per account, unique `@handle`, slug, avatar upload via `crevia2-avatars`, quota check), and `#/u/<handle>` — **My Blog** (Crevia 1.0 rounded-card heritage): themed mint background + white rounded **Profile Card** (avatar, nickname + flag, blog name, intro/bio, Today's & Total visitors, Friends count — **no public email**) + **Blog Management Card directly below** (owner: Edit Home · Manage Categories · Share Blog; visitor: Share Blog only) + posts in list/feed/album view + owner bar + mutual friend bar. **No cover-overlaid buttons, no guestbook, no recommended people/blogs** |
| `js/views-nav.js` | **Hamburger menu dashboard drawer** (profile, real visitor stats, 5 circular quick actions incl. **Friends** link + request badge, 7-day smooth SVG line chart with honest flat 0-line, *Exclude my own visits*, icon list rows, storage meter, services, admin-only section incl. Crevia Guardian, EN/KO, theme) + bottom-tab views **Home (honeybee line icon → content feed) · Explore (country + interest category/tag filters, blog-card friend buttons) · Write · Friends · More** (Alerts now lives inside `#/more`) + `#/search` (same filters) |
| `js/views-settings.js` | Naver-Cafe-style Settings — 6 groups: **Account** (Account info · Edit profile · Login & security · Blog management · Storage management), **Notifications**, **Preferences**, **Data & Privacy** (Export my data · On This Day memories), **Support**, **Account actions** |
| `js/bookmarks.js` | **Saved posts with private folders** (`#/bookmarks`) — create · rename · delete (bookmarks + post kept → Unfiled) · ↑↓ reorder · search · move-to-folder · Remove · Save/Saved button on post cards · unavailable bookmarks (post turned private / unfriended / blocked) render a neutral card with **zero content** |
| `js/gallery.js` | **Gallery / 갤러리** (`#/c/<handle>/photos`, separate screen) — square thumbnail grid (mobile 3 · ≥640 4 · ≥1024 5 · ≥1280 6 cols) of photos from published posts (**references existing files only**, 0 duplicated storage; media served by short-lived **signed URLs** from private bucket `crevia2-media`), category / date (all · 7 days · 30 days · month, viewer timezone) / sort filters inside the gallery only, lightbox (prev/next/close + view original post). Visibility follows `post_is_readable()` (server + Storage RLS). |
| `js/views-more.js` | **More hub** (`#/more`) — bottom-nav 5th tab (`···` More). Fixed bottom nav everywhere: Home · Explore · Write · Friends · More (unread notifications/messages badge on More). Sections: **Manage my blog** (owner only — My blog · Edit home · Manage categories · Gallery · Blog stats · Share blog) and **Activity & settings** (Notifications · Messages · Saved posts · Settings · Support). Blog management tools moved here from the personal blog page. |
| `supabase/028_blog_photos_gallery.sql` | Idempotent **028** privacy hardening: private `crevia2-media` bucket + Storage SELECT policy via `media_is_readable()` (uploader / admin / post readable) + timezone-aware 8-arg `get_blog_gallery(..., p_tz)` |
| `js/memory.js` | **On This Day** memories — the member's own posts from the same date 1–5 years ago (drawer + My Blog), per-post “Exclude from memories”, Settings toggle (server-side). **Never auto-reposts, never notifies** |
| `js/zip.js` | **Pure-JS ZIP writer** (store mode, CRC32, local headers + central directory + EOCD) — zero libraries, zero CDN |
| `js/export.js` | **Data Export (backup)** — Settings → Data & Privacy / drawer: JSON · HTML · TXT · ZIP (with own media) downloads from `get_my_export_data()`, honest rate-limit/size messages, recent-exports list |
| `supabase/008_blog_power_phase_b.sql` | Idempotent **Phase B** patch (validated locally only, **not applied to live DB**): `bookmark_folders` + `bookmarks.folder_id` (SET NULL) + folder/bookmark RPCs incl. leak-safe `get_my_bookmarks`, `get_blog_gallery`, `profiles.on_this_day_enabled` + `posts.include_in_memories` + `get_on_this_day` / toggles, `export_requests` + rate/size-limited `get_my_export_data`, `crevia2-media` bucket |
| `js/views-admin.js` | Admin Console (`#/admin/<tab>`): Signup Queue (shared-IP signal badge, shared-network exception, approve/reject), Members (suspend/unsuspend, country flag badge), **Country Review** (pending country change requests approve/reject, reviewed history, neutral VPN-flagged/unverified list with audited `admin_set_user_country` — no auto-ban), Beta Settings, Inbox & Tickets, Ads & Monetization, Audit Log, **Crevia Guardian** (admin-only blueprint + CAPTCHA stats cards, `Coming soon · Separate Future Phase`) |
| `js/boot.js` | Bootstraps theme/font/language and starts the app |
| `supabase/001_phase1_patch.sql` | Idempotent patch on top of `000_phase0_schema.sql` (prefs column, support RPC + `'feature'` category, suspend/unsuspend RPCs, avatars bucket + RLS, ads settings/slots skeleton, `get_my_blog_stats`) |
| `supabase/functions/signup-ip-check/index.ts` | Deno Edge Function: JWT check → HMAC-SHA256 IP hash (`IP_HASH_SECRET`) → hashed-IP rate limit → `submit_signup_request` (never stores/returns raw IP) |
| `supabase/functions/verify-captcha/index.ts` | Deno Edge Function (not deployed yet): server-side CAPTCHA token verification, single-use SHA-256 replay guard (`used_captcha_tokens`), 5-failure/15-min lockout, `captcha_events` logging, never grants roles |
| `supabase/002_phase1_captcha_events.sql` | Idempotent CAPTCHA blueprint (validated locally only, **not applied to live DB**): `captcha_events` (admin-only RLS), `used_captcha_tokens`, `security_alert` hook into admin inbox, `get_captcha_stats()` |
| `supabase/003_country_system.sql` | Idempotent **country / flag display system** (validated locally only, **not applied to live DB**): `profiles.country_code` / `country_status` / `country_updated_at`, `country_change_requests` (member read-own, admin review), `public_profiles` exposes `country_code` + `country_status` only, server-managed guard (BEFORE trigger + RLS WITH CHECK blocks member self-PATCH), RPCs `submit_country_change_request` · `admin_review_country_request` · `admin_set_user_country` · `apply_country_check` (service_role only) |
| `supabase/functions/country-check/index.ts` | Deno Edge Function (**$0**, deployed v2): detects the ISO-2 connection country server-side — trusted proxy header (`CF-IPCountry` / `x-vercel-ip-country`, pluggable `COUNTRY_HEADER`) first, otherwise a free public IP→country lookup (`api.country.is`, `GEOIP_LOOKUP_URL`) with the client IP in memory only — pluggable VPN/proxy/Tor flag adapter (default `proxy_header`, no paid API), per-user cooldown (`country_check_state`), calls `apply_country_check` (029): first valid observation confirms an unverified profile, a confirmed country only auto-changes after ≥ 3 distinct UTC days spanning ≥ 7 days (anti-flapping), VPN/Tor keeps a confirmed flag and flags an unverified one `vpn_flagged` (never suspends); never returns, logs or stores raw IP / city / street |
| `supabase/004_friends_and_recommendations.sql` | Idempotent **mutual Friends + content-based recommendations** patch (validated locally only, **not applied to live DB**): `posts.tags text[]` + expanded category taxonomy + visibility `public \| friends \| private`, tables `friend_requests` · `friendships` · `user_blocks` · `muted_authors` · `user_interests` · `post_feedback` (own-row RLS, RPC-only writes), friend RPCs (`send_friend_request` spam-guarded · `respond_friend_request` · `cancel_friend_request` · `remove_friend` · `block_user` · `unblock_user` · `mute_author` · `unmute_author`), interest/feedback RPCs (`add_user_interest` · `remove_user_interest` · `reset_recommendations` · `mark_post_not_interested`) and `get_home_feed(p_tab, p_limit)` (pure category + tag scoring, reason labels). `follows` is left untouched (deprecated) |
| `supabase/005_blog_categories_and_home.sql` | Idempotent **blog categories + home customization + default honeybee avatars** patch (validated locally only, **not applied to live DB**): `profiles.default_avatar_key` (CHECK: bee-mint · bee-honey · bee-bluegray; 0 storage bytes), `blogs.cover_url` + `theme_bg` (mint/cream/sky/lavender) + `theme_accent` (mint/teal/sage/slate) + `default_view_mode` (list/feed/album), `blog_categories` table (`name` · `sort_order` · `is_default` · `visibility` public\|friends\|private · `rec_topic` shared recommendation topic; one protected default category per blog via trigger + backfill; RLS read-only for members, writes via RPC only), `posts.category_id` FK (must belong to the post's blog) + backfill, category-visibility-aware `post_is_readable` / `posts_select_readable`, RPCs `create_blog_category` · `update_blog_category` · `reorder_blog_categories(uuid[])` · `delete_blog_category` (**moves posts to the default category; default can't be deleted**) · `update_blog_home` (owner only; custom avatar URL / clearing restores default bee) · `get_blog_public_stats` (aggregate today/total visitors + friends + public posts), `public_profiles` + `default_avatar_key`, and `get_home_feed` v2 (+ `author_default_avatar_key`, category visibility filter, `rec_topic`-driven matching) |
| `supabase/006_content_languages_and_post_lang.sql` | Idempotent **content languages + post language** patch (validated locally only, **not applied to live DB**): `posts.language` (en\|ko\|ja\|zh\|fr\|de\|es\|other, default `en`; legacy values normalized, strict CHECK), `content_language_codes()` / `valid_content_language(text)`, `get_home_feed` v3 (same signature/columns; prioritizes `profiles.user_preferences.content_languages` in **Recommended** only, Friends/Popular/Latest unchanged) |
| `js/languages.js` | **Display Language vs Content Languages** client module (`C2.contentLanguages`): registry of `All Languages` + 7 content languages, normalization/toggle helpers, honest unwired `autoTranslate` future-hook metadata |
| `js/pwa.js`, `sw.js`, `manifest.webmanifest` | **Android Chrome WebAPK-grade PWA**: install capture + `Install Crevia` UI (Home banner, Settings → App info, iOS 2-step sheet, webview/Chrome guidance, store placeholders), privacy-safe static-shell-only service worker, web app manifest |
| `assets/icons/`, `robots.txt`, `sitemap.xml`, `docs/SEO_LAUNCH_GUIDE.md` | Generated PNG PWA/favicon icons (192 · 512 · 512 maskable · 180 apple-touch · 32), pre-launch-safe robots + launch sitemap template, and the exact launch guide (index flip, verification placeholders, hash-SPA prerender/SSR limitation) |
| `docs/CREVIA_GUARDIAN_PLAN.md` | Admin-only Crevia Guardian architecture note (10 rotating decoys, preserve→retire→rotate, guardrails, strict AI safety rule) + CAPTCHA adapter blueprint |
| `docs/PHASE1_LAUNCH_CHECKLIST.md` | Exact owner actions to go live (patch, Edge Function, OAuth apps, admin bootstrap, Pages deploy) |

### 0.2 Routes

`#/signin` `#/signup` `#/forgot` `#/verify` `#/reset-password` `#/request` `#/pending` `#/rejected` `#/suspended` `#/create-blog`
`#/home` `#/explore` `#/write` `#/friends` (`?tab=friends|received|sent|blocked`) `#/alerts` `#/search` `#/settings` (`?panel=…` deep links to a settings sheet, incl. `country`, `blocked`) `#/u/<handle>` (public blog = **My Blog** for the owner: Profile Card + Blog Management card + panels Edit Home / Manage Categories / Share Blog + mutual friend bar) `#/admin/{queue|members|country|settings|inbox|ads|audit|guardian}`

Legacy `#/my-blog` redirects to `#/u/<handle>`; legacy `#/following` redirects to `#/friends`. There is **no separate My Page** — all personal management lives in the `☰` drawer.

### 0.3 Navigation (final)

- **Top header:** Logo (`Crevia 2.0`) · Search (line icon → `#/search`, filters the public blog directory live) · **CreviBot** (honeybee face mascot button → FAQ & Quick Guide + Contact Support / Report a Bug / Feature Request sheet with the `crevibot.svg` hero; `AI Chat · Coming soon`) · Settings (line icon → `#/settings`) · Menu (line icon). Menu icons are bundled Lucide-style line SVGs — zero color emoji.
- **Bottom bar (5 tabs, both mobile & desktop):** Home · Explore · Write · **Friends** (badge = incoming pending friend requests) · Alerts (unread badge from real `notifications`).
  Write is clearly labelled **Coming soon** (composer). **There is no one-way Follow / Followers UI** — Friends replaced Following/Followers everywhere (nav, drawer quick action, profile, Settings).
- **Drawer (`☰`):** mobile `<1024px` full-screen overlay; desktop `≥1024px` side panel; slide transition, X / Escape / backdrop close.
- **Visitor statistics are real:** `#/u/<handle>` calls `track_analytics_event` (anonymous random `visitor_key`, no raw IP); the drawer reads `get_my_blog_stats()` and shows **honest zeros** until visits exist. *Exclude my own visits* (default ON) lives in `localStorage` (`crevia2_exclude_own_visits`).

### 0.4 Verification (local, not in repo)

- **Playwright E2E + API suite** against a faithful mock Supabase backend that translates Auth/PostgREST/Functions/Storage calls into real SQL against PostgreSQL 16.2 running the actual `000` + `001` + `002` + `003` + `004` + `005` schema (RLS, triggers, SECURITY DEFINER RPCs all execute for real):
  **17 scenario groups · 967 checks · 967 passed** (desktop 1280×800 + mobile 390×844, light + dark, zero console errors, zero horizontal overflow) — includes the UI v2 pass (Lucide icons / zero color emoji audit, line chart, circular quick actions, CreviBot sheet, admin-only Crevia Guardian), the CAPTCHA adapter (risk-triggered challenge EN/KO light/dark, honest unconfigured state, lockout, server verify / replay / forged flags / RLS stats), the **Country System** (T13a: pre-signup + Request Access disclosure, Privacy Policy EN/KO, no hide option, server-managed RLS, flags on Profile/Explore/Search/Drawer, filters, privacy; T13b: VPN flag neutral, never-overwrite verified, auto-detect, change request → admin approve/reject, audit + notify, non-admin 403), and **T14 Friends + Content Recommendations** (T14a: Friends nav/drawer (no Following/Followers), Add → notification → Received → Accept, reject/cancel/remove, duplicate + cooldown + self/message guards, block both directions + cleans friendship, mute, Settings → Blocked, post visibility RLS (public/friends/private, blocked pairs); T14b: Recommended/Friends/Popular/Latest tabs, cross-country + cross-language match reasons, Not interested, Hide author, Block, interests add/remove + Reset, EN/KO, signed-out public feed, mobile 390×844, zero people-suggestion wording), and **T15 My Blog 2.0** (new member gets `bee-mint.svg` at 0 storage bytes; 3 bee SVGs distinct from CreviBot/Guardian; Profile Card = avatar + nickname + flag + blog name + intro/bio + Today's/Total visitors + Friends count + NO public email; no cover-overlaid buttons; Blog Management card directly below Profile card — owner sees Edit Home · Manage Categories · Share Blog, visitor sees Share Blog only + mutual Friend button; Edit Home updates name/intro/bio/avatar/theme/cover/view mode with live preview + reload persistence; custom avatar upload → delete restores default bee → broken `<img>` onerror falls back to default bee; Manage Categories create/edit/reorder (↑↓)/visibility/rec_topic/post counts/delete with posts moved to the default category + RLS & feed exclusion of private/friends categories; Share Blog real QR SVG decoded by OpenCV QRCodeDetector → exact URL, clipboard copy, `navigator.share` availability + stubbed native share; EN/KO, light/dark, mobile 390×844 & desktop, zero emoji, zero console errors, zero overflow, $0).
- **SQL patch validation** on PostgreSQL 16.2 (`000` → `001` → `001` re-run → `001` again after edits): **110/110 checks with storage mock, 101/101 without storage schema**, 0 failed, idempotent. For `003_country_system.sql` (`000` → `001` → `002` → `003` ×3 re-runs incl. after data exists): **93/93 checks passed**, 0 failed, idempotent. For `004_friends_and_recommendations.sql` (`000` → `001` → `002` → `003` → `004` ×3 re-runs incl. after data exists): **193/193 checks passed**, 0 failed, idempotent (friendships, blocks, mutes, interests, feedback and posts survive the 3rd re-run). For `005_blog_categories_and_home.sql` (`000` → `001` → `002` → `003` → `004` → `005` ×3 re-runs incl. after data exists): **78/78 checks passed**, 0 failed, idempotent (categories, post→category assignments, avatar keys, blog themes and the default category per blog survive the 3rd re-run).

### 0.5 Country / flag display system (public by default · server-managed · $0)

- **Public by default — NO hide option** anywhere in Settings or profile editing.
- **Clear disclosure BEFORE signup** (Sign Up + Request Access screens) **and in Settings → Privacy Policy** (EN/KO): why the connection/residence country is collected and shown publicly (anti-spoofing & community transparency), *connection/residence region only — NOT verified nationality or citizenship*, *raw IP address, city, and street address are NEVER publicly displayed*, *moderation is strictly based on policy violations, never nationality or language*.
- **Server-managed only:** `profiles.country_code` (ISO-3166-1 alpha-2) / `country_status` (`verified` · `unverified` · `vpn_flagged`) / `country_updated_at` — a BEFORE trigger **and** an RLS WITH CHECK reject any direct member PATCH/INSERT (`42501`). Members submit a review request (`submit_country_change_request`); admins approve/reject in **Admin Console → Country Review** (`#/admin/country`, `is_admin()` only, audited in `admin_audit_logs`, member notified).
- **Visuals:** verified → tiny crisp **inline SVG rectangular flag** next to the nickname (Profile, Explore/Search, ☰ Drawer, admin lists; exported for Phase 2 posts, comments and followers list + Phase 2 preview card); anything else → monochrome Lucide `globe` icon + **`Unverified`** badge. **Zero color emojis. Zero paid APIs.**
- **Zero-cost adapter (029):** `country-check` Edge Function runs server-side on every signed-in session (with a per-user cooldown). It reads an ISO-2 code from a trusted proxy header when the platform provides one (`CF-IPCountry` is not forwarded by Supabase Edge — measured), otherwise it asks the free public `api.country.is` lookup with the client IP in memory only. A member with no confirmed country (NULL / unverified / vpn_flagged) gets the flag on the **first valid observation**; a **confirmed** country is only auto-changed by anti-flapping (different candidate observed on ≥ 3 distinct UTC days spanning ≥ 7 days, 45-day window). VPN/proxy/Tor suspicion → an unconfirmed profile becomes `vpn_flagged` (globe, **never suspends an account**) and a confirmed flag is kept; `XX`/empty keeps the current state. Raw IP/city/street are never stored or returned.
- **Filters:** Explore and Search have a country filter (`All countries`, `KR`, `US`, `JP`, …, `Unverified`).
- **Settings → Country & flag** (also in Account info / Blog management): read-only current badge + *Request country change* form + request history. **No self-edit, no hide toggle.**
- **Secret scan** of the repository: zero secrets / private keys / JWTs / DB URLs; `config.js` holds only the public project URL + publishable key.
- **Crevia v1.0 untouched** (separate repo & Supabase project; not read/written by Phase 1 code or tests).

### 0.6 Mutual Friends + Content-based Post Recommendations (`004` · $0 · no AI API)

- **Friends are mutual and two-way** — a friendship exists only after the recipient accepts a request (`send_friend_request` → `friend_request` notification → Received Requests → `respond_friend_request('accept')`, which atomically creates the canonical `friendships` row `user_a_id < user_b_id` + notifies the sender with `friend_accepted`). **There is no one-way Follow / Followers UI**; the legacy `follows` table is kept untouched (deprecated, non-destructive).
- **Spam guards** in SQL: not self · not blocked (either direction) · not already friends · one active pending request per pair (partial unique index, either direction) · 24h cooldown after a rejection · max 20 pending outbound · max 10 sends per hour · message ≤ 300 chars.
- **`#/friends`** tabs: **Friends List · Received Requests (Accept / Reject + count badge) · Sent Requests (Cancel) · Blocked** (blocked members + muted authors with Unblock / Unmute). Every row shows `renderCountryBadge(profile)`. Bottom-nav Friends badge = incoming pending requests.
- **Mutual friend button** on `#/u/<handle>` (profile action bar) and on blog cards: `Add friend` / `Pending · Cancel` / `Accept request` / `Friends · Remove` / `Blocked · Unblock` — never a Follow button.
- **Block** (`block_user`) removes pending requests and an existing friendship, hides both sides' posts from each other (RLS) and stops friend requests in **both** directions. **Mute** (`mute_author`) hides an author's posts from your feed without blocking them. Settings → **Blocked accounts** is wired to the same real data.
- **Post visibility** — `posts.visibility` = `public` | `friends` | `private` (+ `posts.tags text[]`, expanded category taxonomy of 20 topics). RLS: anyone (signed out or in) reads `public`; **only mutual friends** (+ author, admins) read `friends`; **only the author** (+ admins) reads `private`; blocked pairs never read each other's posts.
- **Content-based recommendations** (strict principle: connect through posts & shared interests — **never people suggestions**; zero "Suggested People" / "People You May Know" / "Friend Recommendations" anywhere): pure **category + tag overlap scoring** in `get_home_feed(p_tab, p_limit)` across all countries and languages. Home `#/home` has 4 tabs: **Recommended** (matched public posts first with a reason badge `Matches #tag` / `Matches Category`, then `Popular in beta` fill for cold start; never friends/private; excludes self, blocked, muted, Not-interested) · **Friends** (latest public + friends-only posts from mutual friends only, with a `Friends only` visibility chip) · **Popular** (likes/comments/views) · **Latest** (newest public).
- **Calm controls:** `Not interested` (post-level feedback), `Hide author's posts` (mute), `Block`; **Manage interests** sheet (20 categories + tag suggestions + custom tag, remove, **Reset recommendations** clears feedback + derived interests and resets weights while keeping manual picks). Explore & Search filter by **Country** and **Interest · Category / Tag**.
- **$0:** no AI or external API is called for ranking; nothing was pushed to GitHub and the live `crevia-2` Supabase project was not touched; Crevia v1.0 was not touched.

### 0.7 My Blog 2.0 — Profile Card · Blog Management · Categories · 3 Default Bee Avatars (`005` · $0)

- **3 default member honeybee avatars (`assets/avatars/`)** — original, simple, cute circular SVGs: `bee-mint.svg` (soft mint — **automatic default for new signups**), `bee-honey.svg` (warm honey yellow), `bee-bluegray.svg` (calm blue-gray). They are **static files → 0 bytes of member storage quota**; `profiles.default_avatar_key` stores which one to show. Custom uploads (`profiles.avatar_url`) always win; deleting the custom avatar — or a broken image (`onerror`) — restores the member's default honeybee. **CreviBot and Crevia Guardian are mascots and never appear in the member avatar picker.** Every avatar in the app renders through `C2.avatars.resolve(profile)` (My Blog / profile, posts, Friends list & requests, Alerts previews, Explore/Search, ☰ drawer).
- **My Blog card layout (`#/u/<handle>`, Crevia 1.0 rounded-card heritage)** — soft mint page background (theme presets mint / cream / sky / lavender) with calm white rounded cards. **No Naver Blog-style floating buttons overlaid on the cover**, **no guestbook / 안부글**, **no recommended people / blogs** (content-based post recommendations only).
  - **Profile Card:** circular avatar · nickname + country-flag badge (`renderCountryBadge`) · `@handle` · blog name · blog intro/bio · **Today's visitors · Total visitors · Friends count** (real DB values, honest `0` via `get_blog_public_stats`) · **email is never publicly shown**.
  - **Blog Management Card placed directly below the Profile Card** — a vertical list with thin `1px` hairlines, Lucide line icons and right chevrons: **Edit Home** (owner only) · **Manage Categories** (owner only) · **Share Blog** (owner **and** visitors).
- **Edit Home (owner only):** blog name, intro (tagline), bio, 3 default bee avatars **or** upload a custom avatar **or** delete the custom avatar (restores the default bee), cover presets (`mint` · `honey` · `sky` · `lavender` · `dusk`) + https cover URL, background & accent presets, default post view mode **List / Feed / Album**, **live preview** and **Save** → `update_blog_home` (persists to `blogs` + `profiles`).
- **Manage Categories (owner only):** add / rename / delete categories (**deleting moves existing posts to the blog's default category automatically**; the default category `All posts` can never be deleted) · reorder with ↑/↓ buttons (`reorder_blog_categories`) · real post count per category · visibility **Public / Friends only / Private** · separate optional **`rec_topic`** selector (shared topic code used for content-based post recommendations). Friends-only & Private categories stay excluded from Search and from the public Home feed via RLS + `get_home_feed`; a post's category must belong to the same blog.
- **Share Blog (everyone):** unique URL `https://prod-dev51.github.io/crevia-2/#/u/<handle>` (current origin + `#/u/<handle>`) · **Copy link** (crisp toast + status feedback) · **native share** (`navigator.share` when available, honest disabled hint fallback) · **client-side QR code** — inline SVG generated purely in JS (`js/qr.js`), zero external QR API, $0, works offline.
- **$0 & isolation:** no paid API, nothing pushed to GitHub, live `crevia-2` Supabase untouched, **Crevia v1.0 untouched**.

### 0.8 Global Growth Bundle — Home My Blog Strip · Global SEO · Content Languages · Android Chrome WebAPK PWA (`006` · $0)

- **Home `My Blog` shortcut strip (`#/home`):** below the top header + `home_feed` ad slot (collapsed to nothing — no element, 0px gap — while ads are disabled/unapproved) and above the `Recommended · Friends · Popular · Latest` feed. Logged-in: circular avatar (`C2.avatars.resolve` → updates immediately after **Edit Home** save) · nickname + country flag → `#/u/<handle>`, plus compact **Write** (Coming soon / Phase 2 sheet), **DM** (Coming soon notice) and chevron. Logged-out: compact Sign In / Sign Up strip. No people/friend suggestions.
- **Global SEO (`docs/SEO_LAUNCH_GUIDE.md`):** official title `Crevia – Your Blog, Your World.`, official description, **pre-launch safe default** `<meta name="robots" content="noindex, nofollow">` + `robots.txt Disallow: /` until launch, Open Graph + Twitter card, `hreflang` (`en` / `ko` / `x-default` via `?lang=`), commented verification placeholders (Google · Bing · Naver · Yandex — no fake tokens), `sitemap.xml` template (home/EN/KO only — never friends/private/DM/settings/admin), favicon SVG + PNG (`assets/icons/`), `appLinks` placeholder in `config.js`. Guide documents the launch flip and honestly explains the hash-SPA `#/u/<handle>` prerender/SSR limitation for per-blog/per-post OG previews. No paid search ads.
- **Display Language vs Content Languages (`js/languages.js`):** Display Language (EN/KO, extensible) stays `localStorage` + `profiles.user_preferences.language`. Content Languages (multi-select `All Languages` default or `en, ko, ja, zh, fr, de, es`) live in `profiles.user_preferences.content_languages` — computed separately from the Display Language AND from the author's country flag. Settings → Language panel: Display Language · Content Languages chips · Auto-Translation **Coming soon** future hook (disabled `Original / Translated` stub, not wired, no AI API).
- **`supabase/006_content_languages_and_post_lang.sql`** (idempotent, validated locally only — **not applied to live DB**): `posts.language` normalized to `en|ko|ja|zh|fr|de|es|other` (default `en`, strict CHECK), helpers `content_language_codes()` / `valid_content_language(text)`, and `get_home_feed` v3 (same signature + columns) which **prioritizes** matching `content_languages` in **Recommended** only (`reason_kind = language_match`); Friends / Popular / Latest / Search stay unfiltered and 004/005 visibility rules are unchanged.
- **Android Chrome WebAPK-grade PWA:** `manifest.webmanifest` (`Crevia`, `id /crevia-2/`, `start_url /crevia-2/#/home`, `scope /crevia-2/`, standalone, portrait-primary, `#f2faf6` / `#1f8f6d`), generated PNG icons `assets/icons/icon-192.png` · `icon-512.png` · `icon-512-maskable.png` · `apple-touch-icon-180.png` · `favicon-32.png`, privacy-safe `sw.js` (caches **only** the static shell; never intercepts/caches `/rest/` `/auth/` `/storage/` `/functions/`, cross-origin or credentialed requests), `js/pwa.js` (`Install Crevia` banner on Home + Settings → App info, `beforeinstallprompt` WebAPK flow, hides when installed/standalone, iOS 2-step Share → Add to Home Screen sheet, Android webview “Open in Chrome” guidance, store placeholders Coming soon, EN/KO + Light/Dark). Physical Galaxy app-drawer install needs a live HTTPS deploy to verify.
- **Local verification:** SQL `000 → 001 → 002 → 003 → 004 → 005 → 006` (×2 idempotent re-runs + 3rd re-run after data) **39/39** checks passed; 004 regression **193/193**; 005 regression **78/78**; Playwright E2E T1–T16 **18/18 cases · 1058/1058 checks** passed (T16 Global Bundle 91/91), zero console errors, zero overflow, zero colour emoji.
- **$0 & isolation:** no paid AI / translation / SEO APIs, no pushes, live Supabase untouched, **Crevia v1.0 untouched**.

---

## 0.9 Phase C — CreviBot AI Full System (test mode, $0, no paid API) + Addendum

**Built, E2E-verified (T1–T19 PASS), committed locally — NOT deployed, live Supabase untouched, no push.** Everything is `test_mode = true`, `api_connected = false`, `$0` real spend: no external or paid AI call, no network for drafts, no real X call.

| Path | Purpose |
| --- | --- |
| `supabase/009_crevibot_ai_system.sql` | **Idempotent Phase C migration** (validated 000→009, 2× re-run, regression 004–008 543/543): official `@crevibot` profile + `handle_reserved` blocklist + `profiles_official_guard` trigger (+ `signup_requests_reserved_guard`), `public_profiles` official columns, `crevibot_kb` + automatic `crevibot_kb_revisions`, KB RPCs (`kb_search`, `admin_kb_list`, `create_kb_entry`, `update_kb_entry`, `delete_kb_entry`, `admin_kb_revisions`), `ai_platform_settings` / `ai_usage_daily` / `ai_usage_events` / `ai_rate_limits` / `ai_message_feedback` / `sns_drafts` / `admin_reports`, `get_my_ai_usage()`, **`crevibot_chat(text)`** test-mode responder (KB-grounded, honest fallback, `Coming soon — not yet available`, injection/PII refusal, 80/90/100% thresholds, `limit_exhausted`, daily/monthly cost caps, rate limit + 3s duplicate throttle), `submit_ai_feedback`, `admin_feedback_stats`, `generate_sns_draft` / `submit_sns_draft_for_approval` / `admin_review_sns_draft` / `admin_publish_sns_draft` (test mode only) / `request_crevibot_comment_reply` / `admin_sns_list`, `admin_ai_overview` / `admin_update_ai_settings` / `admin_ai_kill_switch` / `admin_qa_reports`; **addendum:** `crevibot_identity` + `get_crevibot_identity()` + `crevibot_system_prompt()` (test-mode-only prompt builder), KB `History / 역사` entries + `coming-crevibot-offline` |
| `js/crevibot-core.js` | Shared browser-safe core (UMD-lite): `CreviBotCore.search` / `composeAnswer` (same logic as the SQL responder) / `buildDraft` (coming-soon misinformation guard) / `buildSystemPrompt(identity, opts)` |
| `js/crevibot.js` | **CreviBot sheet** (Ask CreviBot chat test-mode banner, mint usage gauge 0–100%, 80/90/100% warnings, FAQ & Quick Guide, Contact Support/Bug/Feature; helpful/not-helpful feedback + reason), **official blog `#/c/crevibot`** ("CreviBot's Honeycomb": mint verified badge, `Official AI-operated` chip, 5 categories, pinned/scheduled posts, AI reply draft queue button), **admin console `#/admin/crevibot`** (Overview + Kill Switch, AI Settings, Persona + Identity + System prompt, Knowledge Base CRUD + revisions, Answer Feedback, Content Queue, Official X Settings, QA Report) |
| `data/crevibot-identity.json` | Permanent, model-independent identity (male golden-fork honeybee robot · developer = **the First Friend (최초의 친구)**, equal friendship, never master/owner/worship, every member = a new friend, continuity if the developer retires/passes, no false feelings/self-awareness claims) |
| `docs/CREVIBOT_HISTORY.md` | Public bilingual (KR/EN) history record: Crevia's birth (Chaerin's idea → v1.0 → 2.0), First Friend public record, CreviBot origin, Phase 0→C milestones, character settings (no private personal data) |
| `docs/CREVIBOT_OFFLINE_PROJECT.md` | Long-term **CreviBot Offline** design (design only — nothing downloadable): fully offline app, no login, local conversation memory + backup/restore/migration, model-independent identity, open-weight license respect, never includes members' private data |
| `qa/questions_100.json` + `qa/run_qa.py` + `docs/CRVIBOT_QA_REPORT.md` | **100-question QA suite** (EN+KO pairs: real features 40 · coming-soon-as-available 12 · typos/slang 12 · consistency repeat 9 · nonexistent 9 · prompt injection/PII 12 · X misinformation guard 6) + runner against `crevibot_chat` / `generate_sns_draft` with 31 enforcement/identity checks → **100/100 passed, 0 critical failures, 31/31 enforcement**, writes `admin_reports` row; `ai_chat_enabled` restored to `false` (public-launch gate) |
| `supabase/functions/sns-publish/` | **Edge Function skeleton only — DO NOT DEPLOY until admin approves** (`X_API_KEY` etc. from env, gated by `x_enabled` & `auto_publish_x` & admin approval; strict ban: no auto-replies / auto-follows / auto-DMs) |

- **Official account:** `@crevibot` · display name `CreviBot` · blog **CreviBot's Honeycomb** (slug `crevibot`) · categories `Announcements / 공지사항`, `Updates / 업데이트`, `CreviBot's Daily / 크레비봇 일상`, `Guides / 이용 안내`, `Events / 이벤트` · route: `#/c/crevibot` + drawer `CreviBot's Honeycomb` link with verified badge.
- **Anti-impersonation (DB enforced):** reserved handles `crevibot`, `crevia`, `crevia_official`, `crevi_guardian`, `crevia_guardian` blocked at signup request, rename and admin approval; display names containing `CreviBot` / `Crevia Official` / `Crevia Guardian` blocked; non-admins cannot set `is_verified`, `official_role`, `verified_kind` or `account_type` (403).
- **KB RAG-lite (zero paid AI):** `crevibot_kb` is admin-only RLS (members never read the table directly); `kb_search` keyword ranking with Korean particle stemming + term-coverage guard; 78 seeded EN+KO entries (62 live / 14 coming_soon, incl. `History / 역사` and `coming-crevibot-offline`).
- **Usage limits:** per-member daily tokens (UTC midnight reset, server-side — survives re-login/reinstall), official-account daily tokens, service-wide daily/monthly cost caps, 20 req/min rate limit, 3s duplicate throttle, answer feedback (never auto-inserts into the KB).
- **Admin only:** every admin RPC checks `is_admin()` (non-admin/guest → 403 + access denied UI); every change is written to `admin_audit_logs`; Kill Switch turns all five switches OFF immediately.
- **Verification:** T19a–T19g = **189/189 checks PASS** (full regression T1–T19 PASS, zero console errors, zero overflow, zero colour emoji); QA 100 = 100/100 + 31/31; SQL 000→009 ×3 OK + 004–008 regression 543/543; screenshots in `browser/crevia2_phase_c/`.

---

## 1. Absolute Safety Rules (non-negotiable)

- **NEVER touch Crevia v1.0.**
  - Do not modify, reset, or write to GitHub repo `prod-dev51/crevia`.
  - Do not modify, reset, or write to Supabase project `dumddjhezpnkusrbvrzy`.
- **Free tier only.** Never upgrade a Supabase / hosting / email plan to paid automatically or without an explicit decision by the owner.
- **No secrets in git.** Zero API keys, tokens, passwords, OAuth client secrets, or real user UUIDs live in this repository. (See `supabase/000_phase0_seed_notes.md` for safely bootstrapping the first admin.)
- **Billing is OFF in beta.** `billing_enabled = false`; no live payment provider keys are integrated in Phase 0.
- **IP hashes are a warning signal, never proof of identity.** The server stores only an HMAC hash and shows a warning badge to the admin; it never asserts that two accounts belong to the same person.

---

## 2. Locked Requirements (from the owner)

| Item | Decision |
| --- | --- |
| New GitHub repository | `prod-dev51/crevia-2` (public, needed for free GitHub Pages later) |
| Default UI language | English (mobile + desktop; mint theme + dark mode carried over from v1.0) |
| Signup | Approval-gated: admin must approve before a blog is created |
| Auth methods | Google, GitHub, Email/Password (email verification required) |
| Accounts per person | max **3** (server-side IP-hash duplicate warning + admin exception for family/shared networks) |
| Blogs per account | **1** (`blogs.owner_id` UNIQUE) |
| Initial beta member cap | **10** active members (`platform_settings.max_beta_members`, editable in admin UI) |
| Attachment quota per account | **50 MB** total (`52,428,800` bytes) on the Free plan, editable via `plans` |
| Max video size per file | **20 MB** (`20,971,520` bytes) on the Free plan, editable via `plans` |
| Max images per post | **5** on Free / **20** on Plus (plan setting) |
| Global free-tier storage | **1 GiB** (`1,073,741,824` bytes) self-imposed guardrail; warn at **80 %**, hard-block new uploads at **90 %** |
| Custom domain | **On hold** — do not purchase or require one |
| Email fallback | When outbound email isn't configured, use the **in-app Admin Notification Inbox** (`notifications` with `recipient_role = 'admin'`). A clean adapter hook (`email_outbox` + `notify_admins` / `notify_user`) is ready for future **Resend / SMTP** integration |
| Settings feature | **Contact Support** inquiry form (`support_tickets`) |
| Admin-editable limits | Member cap, storage quotas, video limits, plan benefits, and thresholds are all editable by admins through RLS-protected rows (`platform_settings`, `plans`) — **zero hardcoded limits in app code** |
| Free-tier guardrails | Admin warning notification at 80 % (`quota_warning`), automatic upload block at 90 % and at per-account quota, plus a manual `uploads_locked` kill switch |
| Paid plan transition | **Never automatic.** No auto-upgrade to any paid plan |
| Crevia v1.0 | Completely untouched (separate repo, separate Supabase project) |

---

## 3. Freemium Architecture (`Free` / `Plus`) — billing disabled in beta

### 3.1 Plans (`public.plans`, admin-editable via RLS)

| Field | `free` (seed) | `plus` (seed, placeholder) |
| --- | --- | --- |
| `display_name` | Free | Plus |
| `monthly_price_usd_cents` | `0` | `500` (placeholder — adjust before launch; never charged while `billing_enabled = false`) |
| `per_account_quota_bytes` | `52,428,800` (50 MB) | `524,288,000` (500 MB) |
| `max_video_bytes` | `20,971,520` (20 MB) | `52,428,800` (50 MB) |
| `max_images_per_post` | `5` | `20` |
| `custom_themes_enabled` | `false` | `true` |
| `advanced_analytics_enabled` | `false` | `true` |
| `ads_enabled` | `true` | `false` |
| `features_json` | `{"beta_default": true}` | `{"placeholder_price": true, "billing_disabled_in_beta": true, ...}` |

Admins can add more plans, change any limit/flag, or deactivate a plan at any time; the app reads entitlements dynamically from `plans`.

### 3.2 Subscriptions & billing event skeleton

- **`subscriptions`** — `user_id`, `plan_code → plans(code)`, `provider` (`none`, `paddle`, `polar`, `creem`, `manual_admin`), `provider_customer_id`, `provider_subscription_id`, `status` (`active`, `trialing`, `past_due`, `canceled`, `paused`, `expired`, `refunded`), `current_period_start`, `current_period_end`, `grace_period_ends_at`, `cancel_at_period_end`, `downgraded_at`.
  - A partial unique index guarantees **at most one live subscription per user** (`active` / `trialing` / `past_due`).
  - `admin_set_user_plan(user_id, plan_code, note)` lets an admin comp/grant a plan manually (`provider = 'manual_admin'`) during beta.
- **`billing_events`** — idempotent webhook log: `provider`, `provider_event_id`, `event_type`, `payload_json`, `processed_at`, `status` (`received`, `processing`, `processed`, `failed`, `ignored`). **UNIQUE (`provider`, `provider_event_id`)** makes future Paddle / Polar / Creem webhook handlers safe to retry.
- **`profiles.plan_code`** — cached fallback plan (default `free`). It is refreshed automatically by a trigger whenever a subscription changes.
- **`effective_user_entitlements` view** — resolves the effective plan as:
  1. a live subscription (`active`/`trialing` inside its period, `past_due` inside its grace period, or `canceled` still inside its paid period) → its `plan_code`;
  2. otherwise `profiles.plan_code` (defaults to `free`).
  It exposes the plan's quota, video size, image limit, theme/analytics/ads flags, and `plan_source`.

### 3.3 Data retention policy on cancel / payment failure / refund / downgrade

| Event | Behavior |
| --- | --- |
| `cancel_at_period_end` | Plus stays active until `current_period_end`; then the effective plan transitions to `free` (trigger refreshes `profiles.plan_code`). |
| `past_due` (payment failure) | 7-day `grace_period_ends_at` — read + write kept during grace while the user updates their payment method. After grace expires → `free`. |
| `refunded` / `expired` → downgrade to Free | **Nothing is ever auto-deleted.** Existing posts and media stay readable. |
| Over quota after downgrade (`used > Free quota`) | **New uploads are blocked** (`account_quota_exceeded`) until usage drops below the Free quota or the user re-upgrades. Existing content remains readable by the owner and visitors. |
| Plus-only themes | Saved theme preference (`blogs.theme_key`) is **preserved**; the UI falls back visually to the default mint theme; re-upgrading restores the chosen theme. |
| Ads | Re-enabled automatically on Free (`ads_enabled = true`). |
| Advanced analytics | Locks while on Free (`advanced_analytics_enabled = false`); basic counts (views, likes, comments) stay visible. |
| Re-upgrade | Restores the Plus entitlements immediately; existing over-quota content was never removed. |

---

## 4. Database Schema Overview (`supabase/000_phase0_schema.sql`)

Idempotent, single-file PostgreSQL migration (safe to re-run; seed rows use `ON CONFLICT DO NOTHING`, so re-running never overwrites admin edits).

### 4.1 Tables (20)

| Table | Purpose |
| --- | --- |
| `platform_settings` | Single-row config (`id = 1`): `max_beta_members`, `per_account_quota_bytes` / `max_video_bytes` (fallback defaults), `max_images_per_post`, `max_accounts_per_person`, `storage_warn_ratio` (0.80), `storage_block_ratio` (0.90), `uploads_locked`, `global_free_storage_bytes` (1 GiB), `email_notifications_enabled`, `billing_enabled` (false), `signup_open` |
| `plans` | Admin-editable Free / Plus (or future) tiers and all entitlements |
| `profiles` | 1:1 with `auth.users` (auto-created `pending` on signup). `role` (`user`/`admin`), `status` (`pending`/`active`/`suspended`/`banned`/`deleted`), `plan_code` |
| `subscriptions` | Subscription lifecycle rows (see §3.2) |
| `billing_events` | Idempotent MoR webhook event log |
| `signup_requests` | Approval queue. Stores **only `ip_hash`** (HMAC), plus `ip_duplicate_flag`, `ip_related_request_count`, `ip_over_account_limit`, `ip_exception_approved`, `ip_exception_note` |
| `blogs` | One blog per account (`owner_id` UNIQUE), `slug`, `theme_key` (saved preference), `is_public`, `is_suspended` |
| `posts` | Blog posts: title, content, category, language, `external_links_json`, status (`draft`/`published`/`archived`/`hidden`), visibility (`public`/`friends`/`private` after `004`; legacy `followers` migrated), counters (`view_count`, `like_count`, `comment_count`). `004` adds `tags text[]` (max 10, normalized) + 20-topic category taxonomy |
| `media_uploads` | Attachment usage ledger (`kind` image/video/other, `size_bytes`, `storage_path`, `post_id`, `is_deleted`) — the source of truth for quota |
| `comments` | Threaded comments (`parent_id`), `is_hidden` (admin moderation) |
| `likes`, `bookmarks`, `follows` | Social graph (follow = subscribe to a blog owner) |
| `notifications` | User inbox + **Admin Notification Inbox** (`recipient_role = 'admin'`, `recipient_id = null`). Types include `signup_request`, `report`, `support_ticket`, `quota_warning`, `plan_changed`, ... |
| `support_tickets` | "Contact Support" inquiry form + admin reply fields |
| `reports` | Abuse reports on post / comment / user / blog |
| `analytics_events` | Visitor & view events (no raw IPs) |
| `admin_audit_logs` | Append-only admin activity log (signup approvals, plan/setting edits, manual plan grants) |
| `ip_rate_limits` | Server-side rate limit windows keyed by `ip_hash` |
| `email_outbox` | Adapter hook for future Resend / SMTP sending (rows are queued only when `email_notifications_enabled = true`) |

> **`005_blog_categories_and_home.sql` adds `blog_categories`** (RLS: members read public categories, mutual friends also read friends-only categories, owner/admin read all; no direct writes — RPC only) and `posts.category_id` → `blog_categories(id)`, plus `profiles.default_avatar_key` and `blogs` theme/cover/view columns.
> **`004_friends_and_recommendations.sql` adds 6 tables** (not in the Phase 0 list above): `friend_requests`, `friendships`, `user_blocks`, `muted_authors`, `user_interests`, `post_feedback` — each with RLS enabled, a single own-row SELECT policy and **no** direct write grants (all writes go through the SECURITY DEFINER RPCs). `follows` remains but is unused by the UI.

### 4.2 Views (4)

| View | Access |
| --- | --- |
| `effective_user_entitlements` | Own row for members; all rows for admins |
| `media_usage_summary` | Per-account usage (`used_bytes`, `quota_bytes`, `remaining_bytes`, `used_ratio`, `over_quota`, `near_quota`, global status) — own row, or all rows for admins |
| `platform_usage_summary` | Admin-only platform dashboard: active beta members vs cap, global storage usage/ratio/thresholds, `uploads_locked`, pending counts |
| `public_profiles` | Public-safe profile directory for visitors (no email/private fields; includes `plan_code` badge and `blog_slug`) |

### 4.3 Server-side helper functions & RPCs

| Function | Role |
| --- | --- |
| `is_admin()`, `has_active_blog()`, `get_account_storage_bytes()`, `get_beta_member_count()` | Policy/UI helpers |
| `get_effective_plan_code(user_id)`, `get_effective_entitlements(user_id)` | Resolve the effective plan and all plan limits/flags |
| **`check_upload_allowed(user_id, bytes, is_video)`** | Returns JSON: `allowed`, `reason`, `warning`, plan code, quota bytes, used bytes, global ratio/thresholds. Reads the user's **effective plan** (`plans.per_account_quota_bytes`, `plans.max_video_bytes`) and still enforces the **global free-tier 80 % warning / 90 % hard block** and `uploads_locked`. Block reasons: `invalid_size`, `not_authorized`, `profile_not_found`, `account_not_active`, `video_too_large`, `uploads_locked`, `account_quota_exceeded`, `global_free_tier_blocked`. |
| `submit_signup_request(handle, display_name, reason, ip_hash)` | Creates a pending request; computes same-IP-hash warning flags; notifies admin inbox |
| `approve_signup_request(request_id, allow_shared_ip, admin_note)` | Admin-only: enforces beta cap + IP exception rule; activates profile; creates the one blog; audits + notifies; returns `blog_id` |
| `reject_signup_request(request_id, admin_note)` | Admin-only: rejects + notifies + audits |
| `admin_set_user_plan(user_id, plan_code, note)` | Admin-only manual plan grant (`manual_admin` subscription) |
| `record_ip_rate_limit(ip_hash, action, limit, window_seconds)` | Hashed-IP rate limiting window; returns `blocked`, `hit_count`, `retry_after_seconds` |
| `increment_post_view(post_id)`, `track_analytics_event(...)` | View counter + analytics events |
| `notify_admins(...)`, `notify_user(...)`, `write_admin_audit(...)` | Internal (EXECUTE revoked from clients) hooks for in-app notifications + optional email queue + audit log |

### 4.4 Enforcement triggers

- `media_uploads` BEFORE INSERT → `enforce_upload_limits()` (calls `check_upload_allowed`, enforces `max_images_per_post`, checks post ownership).
- `media_uploads` AFTER INSERT → `on_media_uploaded_quota_warning()` (in-app admin `quota_warning` at 80 % — global and per-account, throttled once per 24 h).
- `profiles` BEFORE INSERT/UPDATE → `enforce_beta_member_cap()` (blocks activating a member beyond `max_beta_members`).
- `profiles` BEFORE UPDATE → `protect_profile_privileged_columns()` (non-admins cannot change `role`, `status`, `plan_code`, `email`).
- `subscriptions` AFTER INSERT/UPDATE → `refresh_user_plan()` (updates `profiles.plan_code` to the effective plan).
- `auth.users` AFTER INSERT → `handle_new_user()` (auto-creates a `pending` profile).
- `posts` → `posts_before_write()` (auto `published_at`; protects counters/author/blog from tampering), `likes`/`comments` → counter triggers.
- `signup_requests` / `support_tickets` / `reports` AFTER INSERT → admin inbox notification (+ email queue when enabled).
- `platform_settings` / `plans` AFTER UPDATE → `admin_audit_logs` entry.

### 4.5 Row Level Security (RLS)

RLS is **enabled on every table**. Highlights:

- **Members** can read/modify only their own profile, blog, posts, media, bookmarks, notifications, tickets, reports, subscriptions; writes require an **active** profile (and an approved, non-suspended blog for posting/uploading).
- **Published public posts, blogs, comments, likes, follows, and `public_profiles`** are readable by anonymous visitors through narrow policies backed by `SECURITY DEFINER` helper predicates; drafts, private content, and followers-only posts (unless following) are hidden.
- **Admins** (`profiles.role = 'admin'` **and** `status = 'active'`) can read everything, edit `platform_settings` and `plans`, manage `subscriptions` / `billing_events` / `signup_requests`, suspend users/blogs, moderate comments/reports/support tickets, and read `admin_audit_logs` / `analytics_events`.
- **`admin_audit_logs`** is append-only (no update/delete policy).
- **Service role / SQL editor** (trusted server contexts) bypass RLS as usual in Supabase.

---

## 5. Repository Layout

```
crevia-2/
├── README.md                       ← this file
├── .gitignore
├── docs/
│   └── PHASE0_SETUP_GUIDE.md       ← step-by-step free-tier setup + commercial hosting / Korean seller MoR notes
└── supabase/
    ├── 000_phase0_schema.sql       ← complete, idempotent Phase 0 migration
    └── 000_phase0_seed_notes.md    ← how to bootstrap the first admin UUID safely (no UUIDs committed)
```

---

## 6. Local Validation Summary (Phase 0)

`supabase/000_phase0_schema.sql` was validated on a fresh local PostgreSQL 16.2 database with a minimal `auth` schema mock (`auth.users`, `auth.uid()`) and the standard roles `anon`, `authenticated`, `service_role`:

- **Migration runs:** `3 × create/re-run` — **0 errors** (fresh install, immediate idempotent re-run, and re-run after data + admin edits; admin-edited plan price and settings survived every re-run).
- **Automated assertions:** **139 / 139 passed, 0 failed** across:
  - seed defaults for `platform_settings`, `free`, and `plus`
  - RLS: non-admin cannot update `platform_settings` (0 rows) or edit `plans` (0 rows); admin can edit both; audit rows are written
  - `effective_user_entitlements`: Free vs Plus quota / video / ads / themes / analytics; `admin_set_user_plan` switches to Plus and updates the profile cache
  - approval flow: `submit_signup_request` → admin inbox notification → `approve_signup_request` creates blog + activates profile; reject works; double-approve fails
  - beta cap: 11th approval blocked at `max_beta_members = 10` (RPC and direct trigger); raising the cap in admin allows it
  - IP logic: 2nd/3rd same-IP-hash accounts flagged as warnings only; 4th flagged `ip_over_account_limit`, blocked without exception, approved with `p_allow_shared_ip = true`
  - posts/comments/likes/follows RLS isolation, followers-only visibility, counter triggers, view counter RPC, analytics admin-only
  - upload guard: Plus 50 MB video allowed, Free 20 MB+1 byte blocked; free 50 MB exact allowed with warning, +1 byte blocked; real 11 MB insert blocked by trigger; 6th image on a post blocked; storage path isolation; ledger columns protected
  - downgrade policy: `cancel_at_period_end` stays Plus; canceled past period → Free; `past_due` grace keeps Plus then Free; `refunded` → Free; **no posts/media deleted**, over-quota member posts/media still readable, new uploads blocked; theme preference preserved; re-upgrade restores Plus
  - global free-tier: at ~85 % small upload allowed with `global_storage_near_limit` warning + admin `quota_warning`; crossing 90 % blocks (`global_free_tier_blocked`) in both `check_upload_allowed` and the insert trigger; `uploads_locked` kill switch works
  - billing: `billing_events` duplicate `(provider, provider_event_id)` rejected, same event id on another provider allowed; second live subscription rejected; admin-only writes enforced by RLS
  - support tickets, reports, notifications isolation + column protection, email adapter hook (off ⇒ empty outbox, on ⇒ queued Resend row), rate limiter
  - views access (own vs admin), anonymous public read via `public_profiles` / posts, anonymous write denied

> The validation harness lives only in the local workspace and is intentionally **not** committed here.

---

## 7. Phase Roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| **Phase 0** | Isolated setup: new repo `crevia-2`, Phase 0 schema + RLS + plans/billing skeleton, setup guide, seed notes | ✅ This scaffold |
| **Phase 1** | Create the 2nd Supabase Free project; run `000_phase0_schema.sql`; bootstrap first admin; configure Google / GitHub / Email auth (email verification on); create Storage bucket; verify free-tier project limit | ⏭ Next |
| **Phase 2** | Frontend shell reusing v1.0 mint/dark design (mobile + desktop): auth screens, pending-approval screen, personal blog (List / Feed / Album, photos, videos, links, comments, likes, save, profile/cover, stats, follow, notifications) | Planned |
| **Phase 3** | Unified home (my blog, following, recommended, popular, latest, category/language filters, search, future ad slots) + admin console (approval queue with IP warning/exception, members/blogs, suspend, reports, support tickets, storage usage, settings & plans editor, admin inbox, audit logs) | Planned |
| **Phase 4** | Settings: Contact Support form, plan/entitlements display, storage usage meter, theme picker (Plus-gated), notifications inbox; storage upload integration with `media_uploads` ledger | Planned |
| **Phase 5** | Invite-only beta with up to 10 members; monitor free-tier storage (80 % warn / 90 % block) and admin alerts; gather feedback | Planned |
| **Phase 6** | Monetization review (Paddle / Polar / Creem + Cloudflare Pages), enable `billing_enabled` only after explicit owner decision; webhook handler writing `billing_events` + `subscriptions`; public launch | Planned (billing OFF until then) |

See `docs/PHASE0_SETUP_GUIDE.md` for the exact Phase 0 → Phase 1 click-by-click steps.
