# country-check (Supabase Edge Function)

Zero-cost, header-based connection-country check for the Crevia 2.0 public flag
display system (`supabase/003_country_system.sql`).

- Verifies the caller's Supabase Auth JWT (the request body is ignored).
- Reads an ISO-3166-1 alpha-2 code from a **trusted proxy header** that is
  already present in production — `CF-IPCountry` (Cloudflare) or
  `x-vercel-ip-country` (Vercel) — or from a custom header named by
  `COUNTRY_HEADER`. `XX` (unknown) and `T1` (Tor) are never stored as a country.
- **Never reads, returns, or stores** a raw IP address, city, region or street.
- Calls `public.apply_country_check(user_id, country_code, vpn_suspected)` with
  the service role. The SQL function enforces all policy rules:
  - an already **verified** `country_code` is **never auto-overwritten**, even
    if the member later connects from another country;
  - a VPN / proxy / Tor suspected connection sets `country_status =
    'vpn_flagged'` and does **not** auto-confirm a spoofed country;
  - VPN use alone **never suspends** an account; moderation is based only on
    policy violations — never nationality or language;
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
  "changed": true, "locked": false, "vpn_suspected": false,
  "source": "trusted-proxy-header" }
```

## Deploy (Crevia 2.0 project only — never Crevia v1.0)

```sh
# 1. Apply the SQL patch (after 000 → 001 → 002)
psql "$CREVIA2_DB_URL" -f supabase/003_country_system.sql

# 2. Deploy the function
supabase functions deploy country-check --project-ref <CREVIA2_PROJECT_REF>

# 3. Optional settings (Edge Function secrets — never in config.js)
supabase secrets set ALLOWED_ORIGINS=https://prod-dev51.github.io --project-ref <CREVIA2_PROJECT_REF>
# custom trusted proxy header (default: CF-IPCountry, then x-vercel-ip-country)
# supabase secrets set COUNTRY_HEADER=x-my-country-header --project-ref <CREVIA2_PROJECT_REF>
# only if your proxy strips/overrides client-supplied x-vpn-suspected headers
# supabase secrets set TRUST_PROXY_HEADERS=1 --project-ref <CREVIA2_PROJECT_REF>
# supabase secrets set VPN_FLAG_ADAPTER=proxy_header --project-ref <CREVIA2_PROJECT_REF>
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected
by the Edge Function runtime automatically — never put them in this repo.
