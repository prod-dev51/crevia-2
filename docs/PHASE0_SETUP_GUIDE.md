# Crevia 2.0 — Phase 0 Setup Guide (Free Tier Only)

This guide walks through **Phase 0 → Phase 1** step by step, using only free plans and **never touching Crevia v1.0** (GitHub `prod-dev51/crevia` / Supabase project `dumddjhezpnkusrbvrzy`).

> **Golden rule before every action:** confirm which project/org/repo you are in.
> - Crevia v1.0 Supabase project ref: `dumddjhezpnkusrbvrzy` → **do not open the SQL editor, run queries, change settings, or modify storage there.**
> - Crevia 2.0 repo: `prod-dev51/crevia-2` (public).
> - Billing must remain `platform_settings.billing_enabled = false` throughout beta. No live payment keys in Phase 0.

---

## 1. Create the 2nd Supabase Free project (Crevia 2.0)

Supabase Free allows **up to 2 active projects per organization**. Crevia v1.0 already uses 1, so Crevia 2.0 can be the 2nd free project at **$0/month**.

1. Go to <https://supabase.com/dashboard> → organization **GAEJAK** (the same org as v1.0 is fine for the 2-project free limit, **but note the free-tier usage is shared org-wide** — see §1.1).
   - If the dashboard says the free project limit is reached, do **not** upgrade or delete v1.0. Create a second free organization instead, then create the project there.
2. Click **New project**.
   - **Project name:** `crevia-2` (clearly different from the v1.0 project).
   - **Database password:** generate a strong password and store it in the password manager / vault — never paste it into git, docs, or chat.
   - **Region:** the region closest to the main audience (e.g. `Northeast Asia (Tokyo)` or `Southeast Asia (Singapore)` for global visitors; pick one and stay consistent).
   - **Plan:** **Free** (do not select Pro).
3. Wait for the project to finish provisioning, then copy the **Project ref** (Project Settings → General → Reference ID). Write it down locally; it is **not** a secret, but keep it out of this repo.
4. **Check the free limits** (Project Settings → Billing / Usage):
   - Database: 500 MB per project (org pooled)
   - Storage: 1 GB (org pooled with v1.0)
   - Egress: 5 GB / month
   - Monthly active users (Auth): 50,000 MAU
   - Edge Functions: 500K invocations
   - Built-in email (Supabase SMTP): severely rate-limited (a few messages per hour) — for a beta of ≤ 10 members that is usually fine, but see §5.

### 1.1 Shared org storage — important for the 1 GB guardrail

`platform_settings.global_free_storage_bytes` defaults to **1 GiB (1,073,741,824 bytes)** and is a **self-imposed app guardrail**. If the Supabase organization is shared with Crevia v1.0 (which already has a `crevia-videos` bucket), the real org storage quota is **shared**. Before the beta:

- Check **Storage → Usage** at the org level.
- If v1.0 already uses some storage, lower `platform_settings.global_free_storage_bytes` to the remaining budget (or estimate conservatively, e.g. 900 MB), so the app blocks uploads (90 % = 810 MB) before Supabase's own 1 GB limit is hit.
- Alternatively, house Crevia 2.0 in its own free org so it gets its own 1 GB.

This setting is admin-editable at any time (no redeploy needed).

---

## 2. Run the Phase 0 schema

1. Open the **new Crevia 2.0 project** (double-check the project name/ref — **not** `dumddjhezpnkusrbvrzy`).
2. Go to **SQL Editor → New query**.
3. Paste the full contents of `supabase/000_phase0_schema.sql` and click **Run**.
   - The script is **idempotent**: running it again is safe and will not overwrite admin-edited `platform_settings` / `plans` rows.
   - It creates 20 tables, 4 views, helper functions, triggers, RLS policies, and seeds one `platform_settings` row + `free` / `plus` plans.
4. Verify quickly in SQL Editor:

```sql
select max_beta_members, per_account_quota_bytes, max_video_bytes,
       global_free_storage_bytes, storage_warn_ratio, storage_block_ratio,
       uploads_locked, email_notifications_enabled, billing_enabled
from public.platform_settings where id = 1;

select code, monthly_price_usd_cents, per_account_quota_bytes, max_video_bytes,
       max_images_per_post, custom_themes_enabled, advanced_analytics_enabled, ads_enabled
from public.plans order by sort_order;
```

Expected: `max_beta_members = 10`, `per_account_quota_bytes = 52428800`, `max_video_bytes = 20971520`, `global_free_storage_bytes = 1073741824`, `storage_warn_ratio = 0.8000`, `storage_block_ratio = 0.9000`, `uploads_locked = false`, `email_notifications_enabled = false`, `billing_enabled = false`, and plans `free` (50 MB / 20 MB / ads on) and `plus` (500 MB / 50 MB / ads off).

5. **Note on the `auth.users` trigger:** the migration tries to create `on_auth_user_created` on `auth.users`. If the SQL editor lacks permission, it raises a NOTICE and skips it — then create it manually or use the `handle_new_user()` function (see `supabase/000_phase0_seed_notes.md` §4).

---

## 3. Bootstrap the first admin

Follow `supabase/000_phase0_seed_notes.md`. In short:

1. Create your admin login in **Authentication → Users → Add user** (or sign up once in the app), then copy your **User UID** from the Users table.
2. Run the placeholder SQL from the seed notes in the SQL editor, replacing `<YOUR_ADMIN_AUTH_UUID>` locally (never commit it).
3. Your profile becomes `role = 'admin'`, `status = 'active'`; the beta member cap counts only non-admin members, so the admin does not consume one of the 10 seats.

---

## 4. Configure Auth: Google, GitHub, Email/Password

Go to **Authentication → Providers**.

### 4.1 Email / Password (email verification required)

1. Enable **Email** provider.
2. Turn **Confirm email** ON (email verification is a locked requirement).
3. Keep the default **Site URL** and **Redirect URLs** until the frontend URL is known (Phase 2). Add both:
   - `https://prod-dev51.github.io/crevia-2/` (or the custom URL once decided)
   - `http://localhost:3000/*` / `http://localhost:5173/*` for local development
4. **Email delivery note:** Supabase's built-in email service is rate-limited on Free. For ≤ 10 beta signups this is usually enough, but if confirmation emails do not arrive, configure **custom SMTP** (see §5, Resend SMTP) — do not upgrade to Pro just for this.

### 4.2 Google OAuth

1. In Google Cloud Console (<https://console.cloud.google.com>), create/select a project → **APIs & Services → OAuth consent screen** (External, app name `Crevia 2.0`, support email, developer contact). Add the test users (the beta members) while the app is in Testing.
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   - **Authorized JavaScript origins:**
     - `https://<SUPABASE_PROJECT_REF>.supabase.co`
     - `https://prod-dev51.github.io`
     - (add the production domain later, once chosen)
   - **Authorized redirect URI:**
     - `https://<SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback`
3. Copy the **Client ID** and **Client Secret** into **Supabase → Authentication → Providers → Google** and enable it.
   - The Client Secret goes **only** into the Supabase dashboard (Vault / provider settings). Never commit it to git or paste it into docs.

### 4.3 GitHub OAuth

1. GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**.
   - **Application name:** `Crevia 2.0`
   - **Homepage URL:** `https://prod-dev51.github.io/crevia-2/`
   - **Authorization callback URL:** `https://<SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback`
2. Copy the **Client ID**, generate a **Client Secret**, paste both into **Supabase → Authentication → Providers → GitHub**, enable it.

### 4.4 Auth URL configuration

**Authentication → URL Configuration:**

- **Site URL:** `https://prod-dev51.github.io/crevia-2/`
- **Redirect URLs:** add `https://prod-dev51.github.io/crevia-2/**` and local dev URLs (`http://localhost:3000/**`).
- Keep email confirmation ON for all three providers (Google/GitHub emails are verified by the provider; Email/Password requires the confirmation link).

> **Never put OAuth secrets in `crevia-2` repo files.** They live only in the Supabase dashboard (and, later, in Edge Function secrets).

---

## 5. Email fallback & future Resend / SMTP adapter

During beta, outbound notification email is **OFF**:

- `platform_settings.email_notifications_enabled = false`
- Signup requests, reports, support tickets, quota warnings, and plan changes are delivered to the **in-app Admin Notification Inbox** (`notifications` with `recipient_role = 'admin'`, `recipient_id = null`).
- User-facing notifications (approval, rejection, plan change) go to the user's in-app inbox (`recipient_role = 'user'`, `recipient_id = auth.uid()`).

The schema already includes the **adapter hook** so email can be switched on without touching core tables:

1. `email_outbox` table (`to_email`, `template`, `subject`, `body_text`, `payload_json`, `status`, `provider`, `sent_at`).
2. `notify_admins()` / `notify_user()` insert a notification and, **only when `email_notifications_enabled = true`**, queue an `email_outbox` row (`provider = 'resend'`, `status = 'queued'`).
3. Future integration (optional, Phase 4+):
   - Sign up for **Resend Free** (3,000 emails/month, 100/day).
   - Custom domain is **on hold**, so either send from Resend's test sender during beta or wait until a domain is verified; also configure **Supabase custom SMTP** with Resend credentials so auth confirmation emails are reliable.
   - Create a Supabase **Edge Function** (or cron job) using the `service_role` key that polls `email_outbox` where `status = 'queued'`, sends via Resend API, and marks `sent` / `failed` with `error_message`.
   - Store the Resend API key in **Supabase Edge Function secrets** only (never in this repo).
   - Flip `platform_settings.email_notifications_enabled = true` from the admin UI (RLS admin-only).
4. Supabase built-in auth emails (confirm signup, magic link) are separate from this hook: configure **Authentication → Emails → SMTP Settings** with Resend SMTP (`smtp.resend.com`, port 465, user `resend`, password = API key) when you want reliable verification emails.

---

## 6. GitHub Pages (free hosting for the static frontend)

The repository `prod-dev51/crevia-2` is public so **GitHub Pages on the Free plan** can host the static frontend for $0.

1. On GitHub: repo `prod-dev51/crevia-2` → **Settings → Pages** → Source **Deploy from a branch** → Branch `main` / `/ (root)` (or `/docs` if you prefer) → Save.
2. The site will be served at `https://prod-dev51.github.io/crevia-2/`.
3. Add that URL to **Supabase → Authentication → URL Configuration** (Site URL + Redirect URLs).
4. When frontend files are added in Phase 2, put an `index.html` at the publish root and keep the Supabase **anon public key** + project URL in a small public config file (these are designed to be public; **never** put the `service_role` key in frontend code).
5. **Commercial hosting caveat:** GitHub Pages' ToS does not allow running a commercial SaaS/business on it, and Vercel Hobby is non-commercial only. That is fine for the **free invite-only beta**, but **before switching to paid plans**, move the static frontend to **Cloudflare Pages (Free)** or **Netlify (Free)** — see §7.

---

## 7. Commercial hosting & Korean-seller payment (MoR) notes — late 2026

### 7.1 Hosting when moving from free beta to paid launch

| Host | Free tier | Commercial SaaS allowed? | Notes |
| --- | --- | --- | --- |
| **GitHub Pages** | Yes, static, 100 GB soft bandwidth | ❌ ToS disallows commercial business use | Fine for the invite-only free beta; migrate before paid launch |
| **Vercel Hobby** | Yes | ❌ Hobby is for non-commercial personal projects | Do not run paid Crevia on Hobby |
| **Cloudflare Pages (Free)** | Yes, unlimited static bandwidth, 500 builds/month | ✅ Commercial use allowed | **Recommended** for paid launch; serve static frontend, call Supabase directly; **no raw card forms on your own page** — use the MoR's hosted checkout/overlay |
| **Netlify (Free)** | Yes, 100 GB bandwidth/month | ✅ Allowed | Alternative |

Because Supabase stays the backend (Free → Pro $25/month only when needed), a static frontend on Cloudflare Pages keeps hosting at $0 while allowing commercial operation.

### 7.2 Korean seller — payment providers (Merchant of Record, late 2026)

| Provider | Fee | Korea seller / payout | Status & notes |
| --- | --- | --- | --- |
| **Stripe Direct / Managed Payments** | — | ❌ Korea **not supported** (requires a legal entity in a supported country) | Cannot use directly from Korea |
| **Lemon Squeezy** | — | — | ❌ **Closed to new stores** (2026-11-16); payments end **2027-03-31** — do not build on it |
| **Paddle** | **5 % + $0.50** flat (no extra non‑US card surcharge) | ✅ Korea seller supported; **$100 minimum payout** (wire / Payoneer); **strict domain & policy review** | MoR handles global sales tax/VAT; apply early, needs a real site + terms/privacy |
| **Polar** | Starter **5 % + $0.50** + **1.5 %** for non‑US issued cards | ✅ Payouts via **Stripe Connect Express to KR** | Developer-friendly MoR; slower payout cycle |
| **Creem** | **3.9 % + $0.40** flat; **$50 minimum**; payout fee **$7 or 1 %** | ✅ Korea seller supported | Cheapest headline rate; newer provider, smaller ecosystem |

**Plan (billing stays OFF during beta):**

1. Keep `platform_settings.billing_enabled = false` and no live keys in Phase 0–5.
2. When validating willingness to pay with beta members, collect interest manually (no card data ever touches Crevia).
3. Before paid launch, pick a MoR (Paddle for policy-heavy legitimacy, Polar for simpler onboarding, Creem for lower fees), complete their review with the public site + Terms/Privacy/Refund pages, and use their **hosted checkout** (never raw card forms on our own page).
4. Integration: MoR webhook → Supabase **Edge Function** (service_role) → insert into `billing_events` with `(provider, provider_event_id)` unique for idempotency → update `subscriptions` (`provider`, `provider_customer_id`, `provider_subscription_id`, `status`, `current_period_end`, `grace_period_ends_at`, `cancel_at_period_end`) → the `subscriptions_refresh_plan` trigger updates `profiles.plan_code`; `effective_user_entitlements` picks it up immediately.
5. Adjust `plans.plus` price (`monthly_price_usd_cents`, placeholder `500`) and limits in the admin UI before turning `billing_enabled = true` (an explicit owner decision — **never automatic**).

### 7.3 Retention on cancel / payment failure / refund / downgrade (implemented in schema)

- **No automatic deletion of user posts or media, ever.**
- `cancel_at_period_end`: Plus stays until `current_period_end`, then `free`.
- `past_due`: 7-day grace (`grace_period_ends_at`) with read+write kept; then `free`.
- `refunded` / `expired` / downgraded to Free while storage > Free quota: existing posts & media remain **readable**; **new uploads blocked** until usage drops below the Free quota (or re-upgrade); Plus-only themes fall back visually to default mint (saved `blogs.theme_key` preserved for re-upgrade); ads re-enable; advanced analytics lock while basic counts remain visible.

---

## 8. Free-tier guardrails & admin operations

| Control | Where | Default |
| --- | --- | --- |
| Beta member cap | `platform_settings.max_beta_members` (admin UI) | `10` — enforced by trigger on profile activation and by `approve_signup_request` |
| Global storage budget | `platform_settings.global_free_storage_bytes` | `1 GiB` (lower it if the org is shared with v1.0) |
| Warn ratio | `platform_settings.storage_warn_ratio` | `0.80` → admin inbox `quota_warning` (+ queued email if enabled) at 80 % globally or per account |
| Hard block ratio | `platform_settings.storage_block_ratio` | `0.90` → `check_upload_allowed` returns `global_free_tier_blocked`; insert trigger rejects `upload_blocked:global_free_tier_blocked` |
| Manual upload kill switch | `platform_settings.uploads_locked` | `false` → set `true` to block all new uploads (`uploads_locked`) |
| Per-account quota / video size / images per post | `plans` rows | Free: 50 MB / 20 MB / 5; Plus: 500 MB / 50 MB / 20 |
| Plan benefits | `plans.*` (`custom_themes_enabled`, `advanced_analytics_enabled`, `ads_enabled`, `features_json`) | Free: ads on, no themes/analytics; Plus: no ads, themes + analytics |
| Billing | `platform_settings.billing_enabled` | **`false` — keep false in beta** |
| Email notifications | `platform_settings.email_notifications_enabled` | `false` (admin inbox fallback) |

All of the above are ordinary rows protected by RLS: **only admins** (`role = 'admin'`, `status = 'active'`) can update them from the admin UI. Every change is logged to `admin_audit_logs` automatically.

### 8.1 How the guardrails interact in `check_upload_allowed(user_id, bytes, is_video)`

1. Invalid size → `invalid_size`.
2. Non-admin checking another user → `not_authorized`.
3. Inactive/suspended account → `account_not_active`.
4. Video larger than the **effective plan's** `max_video_bytes` → `video_too_large`.
5. `uploads_locked = true` → `uploads_locked`.
6. `used_bytes + bytes > plan.per_account_quota_bytes` → `account_quota_exceeded`.
7. `global_used + bytes > global_free_storage_bytes × storage_block_ratio` → `global_free_tier_blocked`.
8. Otherwise allowed, with `warning` = `account_quota_near_limit` and/or `global_storage_near_limit` when the projected usage reaches the 80 % ratio (account or global).

`media_uploads` has a BEFORE INSERT trigger that runs the same check, so **client-side checks cannot be bypassed** — the database rejects the row.

---

## 9. Phase 0 → Phase 1 checklist

- [ ] New Supabase Free project `crevia-2` created in org GAEJAK (or a second free org if the 2-project limit is reached).
- [ ] Project ref noted locally (not committed); confirmed it is **not** `dumddjhezpnkusrbvrzy`.
- [ ] `supabase/000_phase0_schema.sql` executed in the new project's SQL editor; seed values verified (16 checks).
- [ ] First admin bootstrapped with the seed-notes SQL (UUID kept local only).
- [ ] Org Storage usage checked; `global_free_storage_bytes` adjusted if v1.0 shares the 1 GB quota.
- [ ] Email provider ON with Confirm email; Google + GitHub OAuth apps created with the Supabase callback URL; secrets stored in Supabase dashboard only.
- [ ] Auth URL Configuration updated with GitHub Pages URL (and local dev URLs).
- [ ] Repository `prod-dev51/crevia-2` is public; GitHub Pages configured.
- [ ] `billing_enabled = false` confirmed; no payment keys anywhere.
- [ ] Crevia v1.0 untouched (repo `prod-dev51/crevia` and Supabase `dumddjhezpnkusrbvrzy`).

---

## 10. Troubleshooting

| Symptom | Check |
| --- | --- |
| `approve_signup_request` fails with `beta_member_cap_reached` | `platform_settings.max_beta_members` (default 10). Raise it in the admin UI only if intended. |
| Signup request flagged `shared IP warning` | Expected for family / shared networks. It is a **warning only** unless `ip_related_request_count + 1 > max_accounts_per_person` (3); then admin must pass the exception toggle (`p_allow_shared_ip = true`). |
| Upload rejected `global_free_tier_blocked` | Global usage ≥ 90 % of `global_free_storage_bytes`. Lower usage or raise the budget (only up to the real Supabase free quota); `uploads_locked` is a separate switch. |
| Member downgraded to Free shows "upload blocked" | Expected: over Free quota after downgrade — posts/media stay readable; new uploads resume after deleting/marking `is_deleted` on media or re-upgrading. |
| Auth confirmation emails not delivered | Built-in Supabase SMTP rate limit — configure custom SMTP (Resend) or allowlist test users. Admin inbox fallback covers admin notifications, not auth emails. |
| Re-running the schema on an existing project | Safe (idempotent); it will not overwrite admin-edited `platform_settings` / `plans`. Still, never run it on the v1.0 project ref. |
