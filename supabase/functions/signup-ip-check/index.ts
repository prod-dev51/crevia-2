// =============================================================================
// Crevia 2.0 — Edge Function: signup-ip-check
// =============================================================================
// Handles "Request access" for the approval-gated beta without ever exposing or
// storing a raw IP address:
//
//   1. Verifies the caller's Supabase Auth JWT (must be a signed-in user).
//   2. Reads the client IP from the platform headers *in memory only*.
//   3. Derives HMAC-SHA256(IP, IP_HASH_SECRET) -> 64-char hex hash.
//      The raw IP is never written to the database, logs, or the response.
//   4. Applies a hashed-IP rate limit via public.record_ip_rate_limit() (service role).
//   5. Calls public.submit_signup_request(handle, display_name, reason, ip_hash)
//      with the user's own JWT (the SECURITY DEFINER RPC stores only the hash and
//      computes the shared-IP *warning* flags — a warning signal, never proof of
//      identity).
//
// Required secrets (Supabase Dashboard -> Edge Functions -> Secrets):
//   IP_HASH_SECRET   long random string (e.g. `openssl rand -hex 32`)
// Auto-provided by Supabase: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// Optional: ALLOWED_ORIGINS  comma-separated list (default: *)
//
// Deploy:
//   supabase functions deploy signup-ip-check --project-ref <CREVIA2_PROJECT_REF>
//   supabase secrets set IP_HASH_SECRET=<random> --project-ref <CREVIA2_PROJECT_REF>
// =============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const RATE_LIMIT = 5; // signup requests per hashed IP per hour
const RATE_WINDOW_SECONDS = 3600;

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? '*')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function corsHeaders(origin: string | null): Record<string, string> {
  let allow = '*';
  if (!ALLOWED_ORIGINS.includes('*')) {
    allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0] ?? 'null';
  }
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** First hop IP from the proxy headers. Never leaves this function or gets logged. */
function clientIp(req: Request): string | null {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('cf-connecting-ip')?.trim()
    || req.headers.get('x-real-ip')?.trim()
    || null;
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return toHex(sig);
}

/* ------------------------------------------------ connection-country (029)
 * Same zero-cost, server-side detection as the country-check Edge Function:
 *   1) a trusted proxy country header if the platform ever provides one
 *      (CF-IPCountry / x-vercel-ip-country — measured absent on Supabase Edge);
 *   2) otherwise a free public IP→country lookup (api.country.is, no key, $0)
 *      using the client IP already held in memory for the HMAC hash.
 * The raw IP is never stored or logged — only the ISO-3166-1 alpha-2 code is
 * passed to public.apply_country_check() through the service role. A failure
 * here never blocks the signup request (the member stays on the globe icon and
 * the client country-check retries on the first signed-in session).
 * ------------------------------------------------------------------------- */
const ISO2 = /^[A-Z]{2}$/;
const NON_COUNTRY = new Set(['XX', 'T1']);

function readCountryHeader(headers: Headers): { code: string | null; tor: boolean; headerName: string | null } {
  const custom = (Deno.env.get('COUNTRY_HEADER') ?? '').trim().toLowerCase();
  const names = custom ? [custom] : ['cf-ipcountry', 'x-vercel-ip-country'];
  for (const name of names) {
    const raw = (headers.get(name) ?? '').trim().toUpperCase();
    if (!raw) continue;
    if (raw === 'T1') return { code: null, tor: true, headerName: name };
    if (NON_COUNTRY.has(raw)) return { code: null, tor: false, headerName: name };
    if (ISO2.test(raw)) return { code: raw, tor: false, headerName: name };
  }
  return { code: null, tor: false, headerName: null };
}

async function lookupCountryByIp(ip: string): Promise<{ code: string | null; source: string | null }> {
  const base = (Deno.env.get('GEOIP_LOOKUP_URL') ?? 'https://api.country.is').trim().replace(/\/+$/, '');
  let host = 'lookup';
  try { host = new URL(base).host; } catch { /* generic label */ }
  const rawTimeout = Number(Deno.env.get('GEOIP_TIMEOUT_MS') ?? '2500');
  const timeoutMs = Number.isFinite(rawTimeout) ? Math.max(300, Math.min(4000, rawTimeout)) : 2500;
  try {
    const res = await fetch(`${base}/${encodeURIComponent(ip)}`, {
      method: 'GET',
      headers: { 'Accept': 'application/json', 'User-Agent': 'CreviaCountryLookup/1.0 (+https://prod-dev51.github.io/crevia-2/)' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { code: null, source: null };
    const data = await res.json().catch(() => null) as Record<string, unknown> | null;
    const raw = String(data?.country ?? data?.country_code ?? '').trim().toUpperCase();
    if (ISO2.test(raw) && !NON_COUNTRY.has(raw)) return { code: raw, source: `geo:${host}` };
    return { code: null, source: null };
  } catch {
    return { code: null, source: null };
  }
}

/** Map PostgreSQL / PostgREST errors to a short client-safe code. */
function errorCode(message: string): { code: string; status: number } {
  const m = message.toLowerCase();
  if (m.includes('not_authenticated')) return { code: 'not_authenticated', status: 401 };
  if (m.includes('account_suspended')) return { code: 'account_suspended', status: 403 };
  if (m.includes('already_has_blog')) return { code: 'already_has_blog', status: 409 };
  if (m.includes('signup_request_already_pending')) return { code: 'signup_request_already_pending', status: 409 };
  if (m.includes('handle_taken')) return { code: 'handle_taken', status: 409 };
  if (m.includes('handle_reserved')) return { code: 'handle_reserved', status: 409 };
  if (m.includes('invalid_handle')) return { code: 'invalid_handle', status: 400 };
  if (m.includes('signup_closed')) return { code: 'signup_closed', status: 403 };
  if (m.includes('ip_hash_required')) return { code: 'ip_hash_required', status: 400 };
  if (m.includes('profile_not_found')) return { code: 'profile_not_found', status: 404 };
  return { code: 'server_error', status: 500 };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  const cors = corsHeaders(origin);

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const ipSecret = Deno.env.get('IP_HASH_SECRET') ?? '';

  if (!ipSecret || ipSecret.length < 16) {
    // Honest failure: do not pretend an IP check happened.
    return json({ error: 'server_not_configured', detail: 'IP_HASH_SECRET is not set' }, 503, cors);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return json({ error: 'not_authenticated' }, 401, cors);
  }

  // 1. Verify the caller's JWT with the anon client (no service role needed for this).
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData?.user) {
    return json({ error: 'not_authenticated' }, 401, cors);
  }
  const userId = userData.user.id;

  // 2-3. Hash the client IP in memory (HMAC-SHA256). Raw IP is never stored.
  const ip = clientIp(req);
  if (!ip) return json({ error: 'ip_unavailable' }, 400, cors);
  const ipHash = await hmacSha256Hex(ipSecret, ip);

  // 4. Parse + validate the request body.
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid_json' }, 400, cors);
  }
  const handle = String(body.requested_handle ?? '').trim().toLowerCase();
  const displayName = String(body.display_name ?? '').trim().slice(0, 80);
  const reason = String(body.reason ?? '').trim().slice(0, 1000);
  if (!/^[a-z0-9_]{3,24}$/.test(handle)) {
    return json({ error: 'invalid_handle' }, 400, cors);
  }

  // Service-role client: bypasses RLS for the rate limiter + RPC only.
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 5. Hashed-IP rate limit (hash only — the table never sees the raw IP).
  const { data: rl, error: rlError } = await admin.rpc('record_ip_rate_limit', {
    p_ip_hash: ipHash,
    p_action: 'signup_request',
    p_limit: RATE_LIMIT,
    p_window_seconds: RATE_WINDOW_SECONDS,
  });
  if (rlError) {
    // Server-side diagnostics only (error code/message — never the IP or any secret).
    console.error('signup-ip-check: record_ip_rate_limit failed', rlError.code ?? '', rlError.message ?? '');
    return json({ error: 'rate_limit_unavailable' }, 503, cors);
  }
  if (rl && (rl as { blocked?: boolean }).blocked) {
    return json({
      error: 'rate_limited',
      retry_after_seconds: (rl as { retry_after_seconds?: number }).retry_after_seconds ?? RATE_WINDOW_SECONDS,
    }, 429, cors);
  }

  // 6. Create the pending signup request (stores only the hash + warning flags).
  //    Called with the USER'S JWT (not service role): submit_signup_request()
  //    is SECURITY DEFINER and derives the member from auth.uid(). The service
  //    role is only used above for the hashed-IP rate limiter.
  const { data: rpcData, error: rpcError } = await userClient.rpc('submit_signup_request', {
    p_requested_handle: handle,
    p_display_name: displayName || null,
    p_reason: reason || null,
    p_ip_hash: ipHash,
  });
  if (rpcError) {
    const mapped = errorCode(rpcError.message ?? '');
    return json({ error: mapped.code }, mapped.status, cors);
  }

  const result = (rpcData ?? {}) as Record<string, unknown>;
  const requestId = result.request_id ?? null;

  // 7. Crevia Guardian signup review (024) — server-side RULE-BASED review under the
  //    locked guardian_review_policy, executed through the service-role client.
  //    · Normal verified applications are auto-approved (respecting max_beta_members).
  //    · Uncertain ones are put on hold (held) for extra verification / developer review.
  //    · IP / VPN / country alone can NEVER reject — they may only hold.
  //    · If the admin paused auto-review (kill switch), the request stays pending.
  //    · No real AI model is called ($0). A mock_ai advisory row (if enabled) is
  //      recorded separately with applied=false and never changes the decision.
  let guardian: Record<string, unknown> = { reviewed: false, available: false };
  let requestStatus = String(result.status ?? 'pending');
  if (requestId) {
    try {
      const { data: evalData, error: evalError } = await admin.rpc('guardian_evaluate_signup_request', {
        p_request_id: requestId,
      });
      if (evalError) {
        // Honest fallback: the request stays pending for manual developer review.
        console.error('signup-ip-check: guardian_evaluate_signup_request failed', evalError.code ?? '', evalError.message ?? '');
        guardian = { reviewed: false, available: false, error: 'review_unavailable' };
      } else {
        const ev = (evalData ?? {}) as Record<string, unknown>;
        requestStatus = String(ev.request_status ?? requestStatus);
        guardian = {
          reviewed: true,
          available: true,
          paused: Boolean(ev.paused),
          already_decided: Boolean(ev.already_decided),
          decision: ev.decision ?? null,
          review_engine: ev.review_engine ?? null,
          applied: Boolean(ev.applied),
          reason_code: ev.reason_code ?? null,
          reason_ko: ev.reason_ko ?? null,
          reason_en: ev.reason_en ?? null,
          policy_version: ev.policy_version ?? null,
          review_mode: ev.review_mode ?? null,
          auto_review_enabled: ev.auto_review_enabled ?? null,
          advisory_logged: Boolean(ev.advisory_id),
        };
      }
    } catch (e) {
      console.error('signup-ip-check: guardian review exception', e instanceof Error ? e.message : String(e));
      guardian = { reviewed: false, available: false, error: 'review_unavailable' };
    }
  }

  // 8. Connection-country detection at sign-up / access request time (029).
  //    Initial country for a brand-new member (first valid observation fills it).
  //    Best-effort only: any failure leaves the member unverified (globe) and
  //    never blocks the request.
  const country: Record<string, unknown> = { country_code: null, country_status: 'unverified', detected: false };
  try {
    const reading = readCountryHeader(req.headers);
    let code: string | null = reading.code;
    let source: string | null = reading.headerName ? `header:${reading.headerName}` : null;
    if (!code && !reading.tor) {
      const geo = await lookupCountryByIp(ip);
      if (geo.code) { code = geo.code; source = geo.source; }
    }
    if (code || reading.tor) {
      const { data: ccData, error: ccError } = await admin.rpc('apply_country_check', {
        p_user_id: userId,
        p_country_code: code,
        p_vpn_suspected: reading.tor,
        p_source: source,
      });
      if (ccError) {
        console.error('signup-ip-check: apply_country_check failed', ccError.code ?? '', ccError.message ?? '');
      } else if (ccData && (ccData as Record<string, unknown>).ok === true) {
        const cc = ccData as Record<string, unknown>;
        country.country_code = cc.country_code ?? null;
        country.country_status = cc.country_status ?? 'unverified';
        country.detected = true;
      }
    }
  } catch (e) {
    console.error('signup-ip-check: country detection skipped', e instanceof Error ? e.message : String(e));
  }

  // Only the user's own request metadata is returned — never the ip_hash or internal signals.
  return json({
    ok: true,
    request_id: requestId,
    status: requestStatus,
    ip_duplicate_flag: Boolean(result.ip_duplicate_flag),
    ip_related_request_count: result.ip_related_request_count ?? 0,
    ip_over_account_limit: Boolean(result.ip_over_account_limit),
    max_accounts_per_person: result.max_accounts_per_person ?? null,
    user_id: userId,
    guardian,
    country,
  }, 200, cors);
});
