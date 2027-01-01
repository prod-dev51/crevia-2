# country-check (Supabase Edge Function)

Server-side connection-country detection for the Crevia 2.0 public flag display
system (`supabase/003_country_system.sql` + `supabase/029_auto_country_detection.sql`).

- Verifies the caller's Supabase Auth JWT (the request body is ignored).
- **Detects the country server-side only** — the browser never sends an IP or a
  country:
  1. trusted proxy header first (zero calls): `CF-IPCountry` (Cloudflare —
     `T1` = Tor, `XX` = unknown) or `x-vercel-ip-country`, or a custom header
     named by `COUNTRY_HEADER`. *Measured on the live Supabase Edge runtime
     (2027-01-01): the gateway does not forward `CF-IPCountry`, so this step is
     usually empty.*
  2. otherwise a **free public IP→country lookup** (`https://api.country.is`,
     no API key, no quota, open source; override with `GEOIP_LOOKUP_URL`). The
     client IP is read in memory from gateway-set headers
     (`cf-connecting-ip` → `sb-forwarded-for` → `x-forwarded-for`; these are
     overwritten by Cloudflare / the Supabase gateway and cannot be spoofed by
     the browser) and given a short timeout (`GEOIP_TIMEOUT_MS`, default 2500).
     On timeout / error → no signal, the existing country is kept.
- **Never stores, logs or returns** a raw IP address, city, region or street.
  Only an ISO-3166-1 alpha-2 code (+ UTC observation date, timestamps, hit count
  and a source label like `geo:api.country.is`) is kept in
  `public.country_observations`.
- Per-user cooldown (`country_check_state`, `COUNTRY_LOOKUP_COOLDOWN_SECONDS`,
  default 45 s): repeated page loads return the current state without another
  lookup.
- Calls `public.apply_country_check(user_id, country_code, vpn_suspected, source)`
  with the service role. The SQL function enforces all policy rules:
  - no confirmed country yet (NULL / `unverified` / `vpn_flagged`) → the **first
    valid clean observation confirms** the flag immediately;
  - a **confirmed** country is **anti-flapping protected**: a different candidate
    is only recorded, and the flag changes automatically after the candidate has
    been observed on **≥ 3 distinct UTC calendar days spanning ≥ 7 days**
    (45-day rolling window); same-country observations clear candidate rows;
  - `T1` (Tor) / VPN-proxy suspected → a confirmed flag is **kept untouched**;
    an unconfirmed profile becomes `vpn_flagged` (globe icon, held for review).
    VPN use alone **never suspends** an account; moderation is based only on
    policy violations — never nationality or language;
  - `XX` / empty / malformed → no signal: the existing country is kept; an
    unverified member stays on the globe icon;
  - members cannot edit or hide their country themselves — they request an
    admin review (`submit_country_change_request` → `admin_review_country_request`).
- **Zero paid APIs.** The VPN/proxy/Tor flag layer is a pluggable interface
  (`VpnFlagAdapter`): the default `proxy_header` adapter only inspects headers
  we already receive (Cloudflare `T1` = Tor; optionally `x-vpn-suspected` /
  `x-proxy-suspected` / `x-tor-suspected` when `TRUST_PROXY_HEADERS=1`).
  Set `VPN_FLAG_ADAPTER=none` to disable it, or register a self-hosted adapter
  in `VPN_ADAPTERS`.

Response (public-safe only):

```json
{ "ok": true, "country_code": "KR", "country_status": "verified",
  "country_updated_at": "2027-01-01T07:39:47.882192+00:00",
  "changed": true, "reason": "first_confirmation", "vpn_suspected": false,
  "source": "free-ip-country-lookup" }
```

`reason` is one of `first_confirmation`, `same_as_confirmed`,
`candidate_observing`, `sustained_country_change`, `vpn_or_tor_preserved`,
`vpn_or_tor_held`, `no_country_signal`, `cooldown`.

## Deploy (Crevia 2.0 project only — never Crevia v1.0)

```sh
# 1. Apply the SQL patches (after 000 → … → 028)
psql "$CREVIA2_DB_URL" -f supabase/029_auto_country_detection.sql

# 2. Deploy the function
supabase functions deploy country-check --project-ref <CREVIA2_PROJECT_REF>

# 3. Optional settings (Edge Function secrets — never in config.js)
supabase secrets set ALLOWED_ORIGINS=https://prod-dev51.github.io --project-ref <CREVIA2_PROJECT_REF>
# supabase secrets set GEOIP_LOOKUP_URL=https://api.country.is --project-ref <CREVIA2_PROJECT_REF>
# supabase secrets set COUNTRY_LOOKUP_COOLDOWN_SECONDS=45 --project-ref <CREVIA2_PROJECT_REF>
# custom trusted proxy header (default: CF-IPCountry, then x-vercel-ip-country)
# supabase secrets set COUNTRY_HEADER=x-my-country-header --project-ref <CREVIA2_PROJECT_REF>
# only if your proxy strips/overrides client-supplied x-vpn-suspected headers
# supabase secrets set TRUST_PROXY_HEADERS=1 --project-ref <CREVIA2_PROJECT_REF>
# supabase secrets set VPN_FLAG_ADAPTER=proxy_header --project-ref <CREVIA2_PROJECT_REF>
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected
by the Edge Function runtime automatically — never put them in this repo.
