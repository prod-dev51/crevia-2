# signup-ip-check (Supabase Edge Function)

Handles the approval-gated **Request access** submit for Crevia 2.0 Phase 1.

- Verifies the caller's Supabase Auth JWT.
- Reads the client IP from proxy headers **in memory only**, then derives
  `HMAC-SHA256(IP, IP_HASH_SECRET)`.
- Applies a hashed-IP rate limit (`record_ip_rate_limit`, service role) and calls
  `submit_signup_request(handle, display_name, reason, ip_hash)` with the
  **user's own JWT** (the RPC is SECURITY DEFINER and resolves the member from
  `auth.uid()`).
- **Never stores, logs, or returns the raw IP.** Only the hex HMAC hash is
  passed to the database (which is all the Phase 0 schema stores).

**Connection country (029):** after the request is saved, the function also
detects the member's connection country server-side — a trusted proxy country
header if one is ever forwarded, otherwise the free public `api.country.is`
IP→country lookup (`GEOIP_LOOKUP_URL`) using the client IP already held in memory
— and calls `apply_country_check(user_id, code, vpn, source)` with the service
role so a new member starts with their initial flag (first valid observation
confirms). This step is best-effort: a failure never blocks the signup request.
The raw IP is never stored or logged; only the ISO-3166-1 alpha-2 code is kept.
The response includes `country: { country_code, country_status, detected }`.

The raw IP is never received by the browser app either — the frontend just calls
`supabase.functions.invoke('signup-ip-check', { body: { requested_handle, display_name, reason } })`.
If the function (or its secret) is missing, the app shows an honest message
instead of faking a request.

## Deploy (Crevia 2.0 project only — never Crevia v1.0)

```sh
# 1. Generate a long random secret (kept ONLY in Supabase Edge Function secrets)
openssl rand -hex 32

# 2. Store it as an Edge Function secret (do NOT commit it anywhere)
supabase secrets set IP_HASH_SECRET=<paste-the-random-hex> --project-ref <CREVIA2_PROJECT_REF>

# 3. Optional: lock CORS to the Pages origin
supabase secrets set ALLOWED_ORIGINS=https://prod-dev51.github.io --project-ref <CREVIA2_PROJECT_REF>

# 4. Deploy the function
supabase functions deploy signup-ip-check --project-ref <CREVIA2_PROJECT_REF>
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected
by the Edge Function runtime automatically — never put them in this repo.

> Rotating `IP_HASH_SECRET` changes all future hashes (old hashes no longer
> correlate with new ones). Only rotate if the secret leaks.
