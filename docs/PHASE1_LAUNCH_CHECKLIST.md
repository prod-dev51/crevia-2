# Crevia 2.0 — Phase 1 Launch Checklist (owner actions)

Phase 1 is **built, tested and committed locally** in `work/crevia-2` (static web app, zero build step, GitHub Pages / Cloudflare Pages free compatible).
Nothing in this list has been applied to the live `crevia-2` Supabase project (`aroxciycxjiqyzdgbndr`) or pushed to GitHub — each item needs the owner's own login/approval.
**Crevia v1.0 (`prod-dev51/crevia`, Supabase `dumddjhezpnkusrbvrzy`) is never touched by anything below.**

---

## 1. Database patch (live `crevia-2` project)

Live currently has **only** `supabase/000_phase0_schema.sql`. Phase 1 adds one idempotent, non-destructive patch:

1. Open Supabase Dashboard → project `crevia-2` → SQL Editor.
2. Run `supabase/001_phase1_patch.sql` (safe to re-run; validated locally on PostgreSQL 16.2 twice in a row).
   What it adds (never drops/truncates anything):
   - `profiles.user_preferences jsonb NOT NULL DEFAULT '{}'` (settings sync: theme, font, language, notification prefs…)
   - `support_tickets.category` check extended with `'feature'` + `submit_support_ticket(p_subject, p_message, p_category)` RPC
     (so **pending / rejected / suspended** users can also send Contact Support tickets; 10 tickets/hour rate limit)
   - `admin_suspend_user(p_user_id, p_reason)` / `admin_unsuspend_user(p_user_id, p_reason)` RPCs (audited, notifies member, respects beta cap)
   - Storage bucket **`crevia2-avatars`** (public, 5 MB limit, png/jpeg/webp/gif) + owner-folder RLS (`<uid>/…`)
   - Ads/monetization skeleton: `platform_settings.ads_enabled` / `ads_approved` (both default **false**) / `ad_provider` / `ad_affiliate_categories`,
     table `ad_slots` (4 slots only: `home_feed`, `blog_list`, `post_bottom`, `desktop_sidebar`), public view `public_ad_settings`
   - `get_my_blog_stats(p_days)` RPC (drawer visitor stats + 7-day series + content counts; honest zeros when no events)
3. Expected result: “Success. No rows returned”.

### 1b. Country / flag system patch (`003_country_system.sql` + `002` if CAPTCHA keys are configured)

1. Run `supabase/002_phase1_captcha_events.sql` (if not applied yet) → then `supabase/003_country_system.sql` in the SQL Editor (both idempotent, safe to re-run; locally validated 3× incl. after data exists).
   What 003 adds (never drops anything): `profiles.country_code` / `country_status` / `country_updated_at`,
   table `country_change_requests` (member reads own, admin review RPCs), `public_profiles` view exposes
   **`country_code` + `country_status` only** (no email / IP / city / street), server-managed guard
   (BEFORE trigger + RLS WITH CHECK — direct member PATCH fails), RPCs `submit_country_change_request`,
   `admin_review_country_request`, `admin_set_user_country`, `apply_country_check` (service_role only).
2. Deploy the zero-cost Edge Function `supabase/functions/country-check/index.ts` (`$0`, no paid geo/VPN API).
   It reads `CF-IPCountry` / `x-vercel-ip-country` from the proxy in front of the site (or set `COUNTRY_HEADER`).
   Until deployed, profiles simply stay **`Unverified`** (globe icon) — nothing breaks; the app calls the function silently.

### 1c. Mutual Friends + content-based recommendations patch (`004_friends_and_recommendations.sql`)

1. In the same SQL Editor, after `003`, run `supabase/004_friends_and_recommendations.sql` (idempotent; locally validated 3× incl. after data exists — 193/193 checks).
   What 004 adds (never drops member content): `posts.tags text[]` + expanded category taxonomy + visibility `public | friends | private`
   (legacy `followers` values migrate to `friends`), tables `friend_requests` · `friendships` · `user_blocks` · `muted_authors` ·
   `user_interests` · `post_feedback`, friend RPCs (`send_friend_request`, `respond_friend_request`, `cancel_friend_request`,
   `remove_friend`, `block_user`, `unblock_user`, `mute_author`, `unmute_author`), interest/feed RPCs (`add_user_interest`,
   `remove_user_interest`, `reset_recommendations`, `mark_post_not_interested`, `get_home_feed`), and `notifications` types
   `friend_request` / `friend_accepted`. The legacy `follows` table is left untouched (deprecated; no one-way Follow UI).
2. Nothing to deploy for ranking — it is pure SQL ($0, no AI API). Until 004 is applied, the Home feed shows an honest error
   and the Friends view shows empty lists; nothing crashes.
3. Note: 004 inserts **no demo posts**. Posts are created by members (composer is still a later phase) — until posts exist the
   feed shows its empty state.

### 1d. Blog Power Tools Phase A patch (`007_blog_power_phase_a.sql`)

1. Apply `005_blog_categories_and_home.sql`, `006_content_languages_and_post_lang.sql` and finally
   `supabase/007_blog_power_phase_a.sql` in the SQL Editor (in that order; all idempotent and non-destructive).
   What 007 adds (zero paid APIs, $0):
   - **Post lifecycle & pinning**: `posts.status` now supports `draft | scheduled | published` (default `published`),
     `scheduled_at`, `published_at`, `is_pinned`, `pin_order`; drafts/scheduled posts are author/admin-only via
     `post_is_readable()` + `posts_select_readable` RLS + `get_home_feed()`.
   - **Scheduled publishing**: `publish_due_scheduled_posts()` (atomic, duplicate-proof — only rows still `scheduled` and due),
     `publish_post_now(uuid)` and `cancel_scheduled_post(uuid)` (owner only).
   - **Pins**: `pin_post(uuid)` (max **3** pinned posts per blog enforced in the DB), `unpin_post(uuid)`,
     `reorder_pinned_posts(uuid[])` (owner only; pinning never changes visibility).
   - **Private comments**: `comments.is_private` + strict SELECT RLS; `get_post_comments(uuid)` returns the full body only to
     the comment author and the blog owner, and `body = NULL` + `is_private = true` + `is_masked = true` to everyone else
     (the UI shows a neutral “Private comment” placeholder — the text never crosses the network).
   - **Polls**: `polls` (1 per post) · `poll_options` (2–10) · `poll_votes` (PK poll/option/user) with a guard trigger
     (closed polls, invalid options, duplicates, single-choice rule); RPCs `create_or_update_poll(...)`,
     `cast_poll_vote(uuid, uuid[])`, `get_poll_results(uuid)` (anonymous aggregate counts & percentages + viewer's own
     selections — **never** other voters' identities).
2. **Optional Supabase free `pg_cron` hook** (so scheduled posts publish even when nobody opens the app):
   In Supabase Dashboard → **Database → Extensions**, enable `pg_cron` (included on the free plan). Then in SQL Editor run:
   ```sql
   select cron.schedule(
     'crevia_publish_due_scheduled_posts',
     '* * * * *',
     $$ select public.publish_due_scheduled_posts(); $$
   );
   ```
   That runs the idempotent publisher every minute on the server. To pause/remove it later:
   `select cron.unschedule('crevia_publish_due_scheduled_posts');`.
   The hook is **optional** — the app also calls `publish_due_scheduled_posts()` opportunistically when a signed-in member
   opens Write or a blog page, so scheduled posts still go live without `pg_cron` (just not while everyone is away).
   No paid API or external service is involved.

## 2. Edge Function `signup-ip-check` (hashed-IP fairness + rate limit)

The Request Access form calls the Edge Function `signup-ip-check` (never the raw IP; HMAC-SHA256 only).

1. Generate a long random secret (e.g. 32+ bytes) and keep it out of git.
2. Supabase Dashboard → Edge Functions → deploy `supabase/functions/signup-ip-check/index.ts`
   (or `supabase functions deploy signup-ip-check --no-verify-jwt=false` if the CLI is used later).
3. Set Edge Function secrets:
   - `IP_HASH_SECRET` = the random secret from step 1
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY` (provided automatically by Supabase)
   - `SUPABASE_SERVICE_ROLE_KEY` (provided automatically; used **only** for the hashed-IP rate limiter)
4. Until this is deployed, the Request Access form shows an honest message:
   “Signup request service isn’t available yet. Nothing was submitted…” — nothing is faked.

## 3. OAuth providers (Google + GitHub)

The auth screen shows a “Setup needed” badge on a provider until Supabase reports it enabled (`GET /auth/v1/settings`).

- **Google**: Google Cloud Console → create OAuth 2.0 Client ID (Web) →
  Authorized redirect URI: `https://aroxciycxjiqyzdgbndr.supabase.co/auth/v1/callback`
  → paste Client ID/Secret into Supabase → Authentication → Providers → Google.
- **GitHub**: GitHub → Settings → Developer settings → OAuth Apps → New →
  Authorization callback URL: `https://aroxciycxjiqyzdgbndr.supabase.co/auth/v1/callback`
  → paste Client ID/Secret into Supabase → Authentication → Providers → GitHub.
- No OAuth secrets belong in this repository.

## 4. Auth URL configuration (Supabase → Authentication → URL Configuration)

- **Site URL**: `https://prod-dev51.github.io/crevia-2/`
- **Redirect URLs** (add all that apply):
  - `https://prod-dev51.github.io/crevia-2/**`
  - `http://localhost:8787/app/**` (local preview; or your own local port)
- Email templates keep `{{ .ConfirmationURL }}`; the app appends its own `?next=verified|reset-password|oauth` marker to `emailRedirectTo` / `redirectTo`.
- If “Confirm email” is OFF in Supabase, sign-up lands straight on Request Access; if ON, the “Check your inbox” screen + Resend button appear (both verified).

## 5. First admin bootstrap (one-time)

Phase 0 seed notes describe the safe flow. In short:

1. Sign up normally in the app with the owner's email and verify it.
2. In SQL Editor, promote **that auth user only** (never commit a real UUID):
   ```sql
   update public.profiles
      set role = 'admin', status = 'active', handle = 'admin', display_name = 'Crevia Admin'
    where id = (select id from auth.users where email = 'OWNER_EMAIL_HERE');
   ```
3. Sign out and back in → the `☰` drawer shows **Admin Dashboard**, and `#/admin/queue` opens the console.
   Privileges are enforced by `is_admin()` + RLS on every request, not by hiding buttons.

## 6. Deploy the static site (free)

This repo is a zero-build static app: `index.html`, `styles.css`, `config.js`, `js/*.js`, `vendor/supabase.js`.

- **GitHub Pages (free)**: repo `prod-dev51/crevia-2` → Settings → Pages → Branch `main` / root.
  The app uses hash routing (`#/u/<handle>`, `#/settings`, …) so no SPA rewrites are needed.
- **Cloudflare Pages (free)** alternative: build command none, output directory `/`.
- `config.js` contains only the **public** Supabase URL and the **publishable/anon** key — no private keys.
  (Set `APP_BASE_URL` there only if the site is served from a sub-path other than the repo root.)
- The current GitHub connection token cannot push to `crevia-2` (403) — the owner needs to add `crevia-2` to the GitHub App/connection or push manually:
  `git -C work/crevia-2 push origin main` (1 local commit on top of Phase 0 `9e558a6`).

## 7. After launch — optional, explicitly gated

- **Ads / monetization**: stays OFF until the admin opens `Admin Console → Ads & Monetization`, sets a provider, enables the master switch **and** ticks “Ad review approved”.
  Even when live, Phase 1 only renders labelled, non-intrusive **placeholder** units (no external ad-network requests, no script, $0).
  Real Google AdSense / affiliate IDs are a Phase 2 decision and need the owner's own account.
- **Global Trends / Crevia AI Support / following feed / followers / photos & videos / bookmarks / likes / On This Day**:
  visibly marked **Coming soon** (Phase 2). No paid external APIs were added.
- **Blog Power Tools Phase A** (post composer `#/write`, Drafts & Scheduled, Pinned Posts, Private Comments, Polls) is built
  and tested in the local repo; it only goes live after `007_blog_power_phase_a.sql` is applied to the live project above.
- **Blog Power Tools Phase B** (Bookmark Folders `#/bookmarks`, Photo Gallery `#/photos` + My Blog, On This Day memories, Data Export JSON/HTML/TXT/ZIP)
  is built and tested in the local repo; it only goes live after `008_blog_power_phase_b.sql` is applied to the live project above.
  - Photos in the gallery are only **references** to existing files: images recorded in `media_uploads` for a post plus an https post `cover_url` — nothing is re-uploaded or copied.
  - Export is self-only and rate-limited (3 successful exports / 24h, 500 posts / 100 MB media guard); other members’ private comments and emails are never included.
  - On This Day memories are read-only: Crevia never auto-reposts or notifies anyone.
- **Billing**: `platform_settings.billing_enabled` remains `false` and is read-only in the Phase 1 admin UI.
  `plans` / `subscriptions` / `billing_events` tables are preserved untouched (never dropped). Crevia 2.0 is 100 % free for all members.
