# 029 — Automatic connection-country detection & anti-flapping

Applied to the Crevia 2.0 project only (`aroxciycxjiqyzdgbndr`). Crevia v1.0 is never touched.
Zero paid APIs — $0 (existing free Supabase Edge Functions + free public IP→country lookup).

## 1. Why `»gaejak` (and any normal member) showed the globe icon

Live state before 029 (2026-12-31 04:29 UTC signup of `gaejak`):

| field | value |
| --- | --- |
| `profiles.country_code` | `NULL` |
| `profiles.country_status` | `unverified` |
| `profiles.country_updated_at` | `NULL` |
| `country_change_requests` | 0 rows |
| `signup_requests` | 0 rows |

`profiles.country_*` is server-managed (default `NULL` / `unverified`). The only
writer was the `country-check` Edge Function, which read **only** a trusted
proxy country header (`CF-IPCountry` / `x-vercel-ip-country`).

Measured on the live Supabase Edge runtime (2027-01-01, temporary diagnostic
function returning header **names** only, deleted afterwards): a request carries
23 headers — `cf-connecting-ip`, `cf-ray`, `cf-visitor`, `cf-worker`, `cdn-loop`,
`x-forwarded-for`, `sb-forwarded-for`, `x-amzn-trace-id`, … — but **no
`cf-ipcountry` and no `x-vercel-ip-country`**. A live call to the old
`country-check` with a temporary user returned
`{"ok":true,"country_code":null,"country_status":"unverified","changed":false,"source":"none"}`.

So `apply_country_check(uid, NULL, false)` always returned
`reason: no_country_signal` and the profile stayed `unverified` → globe icon.
Client-supplied `cf-ipcountry` / `x-vercel-ip-country` headers are stripped by
Cloudflare (verified: received as `null`), so headers remain spoof-resistant.

## 2. Detection pipeline (server-side only)

`country-check` (v2) and `signup-ip-check` (v4):

1. **Trusted proxy header** (zero network calls) — `CF-IPCountry` /
   `x-vercel-ip-country` / custom `COUNTRY_HEADER`. Kept as the first choice; on
   Supabase Edge it is currently absent.
2. **Free public IP→country lookup** — `https://api.country.is/{ip}` (free, no
   API key, no quota, open source, MaxMind GeoLite2 data; override with
   `GEOIP_LOOKUP_URL`; timeout `GEOIP_TIMEOUT_MS` default 2500 ms). The client IP
   is read **in memory only** from gateway-set headers (`cf-connecting-ip` →
   `sb-forwarded-for` → `x-forwarded-for`), which Cloudflare / the Supabase
   gateway overwrite and a browser cannot spoof. Any error/timeout → no signal.
3. **VPN / proxy / Tor adapter** (headers only): Cloudflare `T1` = Tor; optional
   `x-vpn-suspected` / `x-proxy-suspected` / `x-tor-suspected` only when
   `TRUST_PROXY_HEADERS=1`.

Nothing but the ISO-3166-1 alpha-2 code (plus UTC date, timestamps, hit count and a
source label) is written to `public.country_observations`. **No raw IP, city,
region or street is stored, logged or returned.**

## 3. Rules in `apply_country_check` v2 (service_role only)

| situation | result |
| --- | --- |
| no confirmed country (`NULL` / `unverified` / `vpn_flagged`) + first valid clean observation | **confirm immediately** (`first_confirmation`, changed = true) |
| confirmed country == observed country | no change; candidate rows for other countries cleared |
| confirmed country != observed country | candidate recorded only (`candidate_observing`) |
| candidate observed on **≥ 3 distinct UTC days AND first→last span ≥ 7 days** (45-day rolling window) | auto-change confirmed country (`sustained_country_change`), observations reset |
| `T1` (Tor) / VPN-proxy suspected + confirmed country | confirmed flag **kept**, status stays `verified` (`vpn_or_tor_preserved`) |
| `T1` / VPN-proxy suspected + no confirmed country | `vpn_flagged`, country stays NULL → globe, held (never suspends) |
| `XX` / empty / malformed | no signal — existing country kept; unverified stays unverified (globe) |

`country_check_state(p_user_id)` gives the Edge Function the current state and
the latest observation time for a per-user cooldown (default 45 s). The browser
also applies a 5-minute per-account cooldown and calls the function once per
signed-in page session in the background (non-blocking first render; re-renders
when the flag changes).

## 4. Security / privacy invariants

- `protected_profile_country_columns` trigger + `profiles_update_own_admin` RLS
  WITH CHECK still reject any member PATCH/INSERT of `country_code`,
  `country_status`, `country_updated_at` (verified live: HTTP 403 / `42501`).
- `country_observations`: RLS on, **no** anon/authenticated grants, service_role only.
- `apply_country_check` / `country_check_state`: execute revoked from public /
  anon / authenticated; service_role only.
- `country_change_requests`: members read their own; writes only through
  `submit_country_change_request` → admin `admin_review_country_request`.
- Privilege hardening: TRUNCATE / REFERENCES / TRIGGER removed from anon and
  authenticated on `profiles` and `country_change_requests`.
