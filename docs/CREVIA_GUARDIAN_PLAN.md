# Crevia Guardian — Architecture Note (Planned · Separate Future Phase)

> **Status: Coming soon · Separate Future Phase.** Nothing in this document is deployed.
> No decoys exist, no paid AI APIs are connected, and no real member data is read or
> changed by any part of this plan. This note contains no secrets and no honeypot
> strings — only the operating rules the future phase must follow.

## What it is

Crevia Guardian is a **planned** admin-only security layer for Crevia 2.0. It is kept in a
separate future phase so the current beta (auth, approval gate, personal blog, settings,
admin console, Contact Support, free ad-supported model) stays small, auditable and
untouched. In the current phase it exists only as:

- an **admin-only** entry in the ☰ drawer (`Crevia Guardian`, marked *Coming soon*), and
- an **admin-only** Admin Console tab `#/admin/guardian` that documents the plan.

Both are gated server-side by `is_admin()` (and row-level security). Non-admins and
guests never see the entry, and opening `#/admin/guardian` directly lands on the normal
"Admin access required" card with zero Guardian information and zero admin API calls.

## Operating principles (the 5 rules)

1. **Maintain 10 rotating decoy honeypots / honeytokens at all times.**
   The decoy pool always holds ten fresh, clearly fake entries. None of them is a real
   credential, a real account, or a real member record.
2. **When a decoy is exposed: preserve → retire → rotate.**
   Keep the detection log first, retire the exposed decoy cleanly, then safely rotate in
   a fresh decoy so the pool stays at ten.
3. **Hard guardrails.**
   - Auto-generation rate limit (bounded generation per window).
   - False-positive suppression (an alert needs corroboration before it is raised).
   - **100% isolation from real member data** — decoys live in their own namespace and
     never read, copy or derive from real profiles, blogs, tickets or media.
4. **Planned features.**
   - Security log analysis
   - Vulnerability reporting
   - Admin alerts (in-app admin inbox notifications)
5. **Strict AI safety rule.**
   **No unlimited database write/delete privileges for AI.** Any AI assistance stays
   read-only and suggestion-only; a human admin performs every state change through the
   existing audited admin actions.

## Non-goals for this phase

- No honeypot deployment of any kind.
- No paid AI API, no external model calls, no new edge functions.
- No schema changes, no new database tables, no changes to RLS policies.
- No touch of Crevia v1.0 or the live `crevia-2` deployment.

## Modular CAPTCHA adapter (blueprint · server-verified, risk-triggered only)

A calmer alternative to a wall of CAPTCHA on every sign-in. The adapter is already
wired but **unconfigured** by default (`provider: 'none'`), so it shows the honest
notice *“CAPTCHA not yet configured — provider keys required before live rollout”*
and never loads an external script or fakes a solved challenge.

| Piece | Where | State |
| --- | --- | --- |
| Client adapter | `js/captcha.js` | Bundled · provider interface + risk policy + 15-min lockout banner |
| Server verification | `supabase/functions/verify-captcha/index.ts` | Bundled · not deployed yet |
| DB blueprint | `supabase/002_phase1_captcha_events.sql` | Validated locally only · **not** applied to the live DB |
| Public config | `config.js` → `CAPTCHA: { provider, siteKey, verifyEndpoint }` | Keys are `none` / empty by default |

### Providers supported (one config line to switch)

| Provider | Challenge | Notes |
| --- | --- | --- |
| `hcaptcha` | Image-selection grid | **Recommended** · native Supabase Auth CAPTCHA support · Accessibility Challenge |
| `turnstile` | Cloudflare Turnstile (managed) | Native Supabase Auth · unlimited free challenges · accessibility fallback |
| `recaptcha_v2` | Checkbox | Optional · verified through the same `verify-captcha` Edge Function |
| `none` | — | Default while unconfigured (local dev) · honest notice only |

### Risk-triggered policy (low friction for normal users)

The CAPTCHA UI appears **only** when one of these signals is present:

1. **Repeated failed logins** — `>= 3` consecutive sign-in failures on this device.
2. **Rate-limit signal** — the auth server answered “rate limit / too many attempts”.
3. **Bot / signup signal** — a hidden honeypot field on sign-up was filled, or an
   automated-looking signup flag was raised.

A normal sign-in with zero failures shows **no CAPTCHA at all**.

### Server-side verification rules (`verify-captcha`)

- The provider token is sent to the Edge Function; **the client result is never trusted alone**.
- **Single-use replay guard** — `SHA-256(provider + ':' + token)` goes into
  `used_captcha_tokens` (PRIMARY KEY). A second use is rejected (`409 captcha_token_replayed`).
- **No raw token, no raw IP** is stored — only the 64-hex hash and a timestamp.
- **Lockout** — 5 failed/locked-out events in 15 minutes → `429 captcha_locked_out`
  with `retry_after_seconds: 900`; the client mirrors this with a 15-minute cooldown banner.
- **Passing a CAPTCHA never grants admin** — the response carries `role_granted: false`
  and no profile/role/permission column is touched.
- **Unconfigured** → `503 captcha_not_configured` (no fake pass).

### Database blueprint (`002_phase1_captcha_events.sql`)

- `captcha_events` — `provider`, `trigger_reason` (`login_failures` / `rate_limit` /
  `bot_signal` / `signup`), `outcome` (`passed` / `failed` / `locked_out`), `token_hash`
  (`UNIQUE`), `created_at`. **Admin-only SELECT** (RLS `is_admin()`); clients can never
  insert/update/delete. Writes come only from the Edge Function's service role.
- `used_captcha_tokens` — replay guard table (`token_hash` PRIMARY KEY, `provider`, `used_at`).
- `captcha_alert_hook()` trigger → writes a `security_alert` row into the **admin
  `notifications` inbox** on high-risk thresholds (3+ failures in 15 min, or any lockout;
  duplicate alerts suppressed for 5 minutes).
- `get_captcha_stats(p_days)` — admin-only helper returning passed / failed / locked_out
  counts for the Guardian view.

### Guardian views

The admin-only `#/admin/guardian` page shows three **CAPTCHA stats cards** —
*Success*, *Failure*, *Lockout* — read from the real database (`get_captcha_stats`),
with an honest `0` empty state until provider keys are configured. These alerts are
designed to integrate with the future **10 rotating decoys**: a high-risk CAPTCHA
event and a decoy-exposure detection log will be correlated in the same Guardian phase.

## Where the plan lives in the UI

| Surface | Visibility | State |
| --- | --- | --- |
| ☰ Drawer → Admin section → `Crevia Guardian` | Admins only (`is_admin()`) | `Coming soon` badge |
| `#/admin/guardian` Admin Console tab | Admins only (server-gated) | Blueprint overview, `Coming soon · Separate Future Phase` |

## Future phase checklist (not started)

- [ ] Dedicated decoy store isolated from all member tables.
- [ ] Rotation job with generation rate limit and audit logging.
- [ ] Detection-log retention and false-positive suppression rules.
- [ ] Read-only security log analysis with human-approved actions only.
- [ ] Admin alert delivery through the existing admin notification inbox.
