// =============================================================================
// Crevia 2.0 — Edge Function: country-check
// =============================================================================
// Server-side connection-country detection for the public flag display system
// (supabase/003_country_system.sql + supabase/029_auto_country_detection.sql).
//
//   POLICY
//     · Connection / residence region ONLY — NOT verified nationality or
//       citizenship. Raw IP, city and street address are NEVER stored, logged
//       or returned. Only an ISO-3166-1 alpha-2 country code is kept.
//     · Country flags are PUBLIC for every member by default (no hide option).
//     · First valid clean observation fills a member whose country is not yet
//       confirmed (NULL / unverified / vpn_flagged) — e.g. new sign-ups and
//       existing members who were left on the globe icon.
//     · Anti-flapping: an ALREADY CONFIRMED country is only auto-changed after
//       the different candidate has been observed on >= 3 distinct UTC days
//       spanning >= 7 days (enforced in public.apply_country_check).
//     · VPN / proxy / Tor suspected → a confirmed flag is preserved; an
//       unconfirmed profile becomes 'vpn_flagged' (globe, held for review).
//       VPN use alone NEVER suspends an account.
//     · 'XX' (unknown) / empty / malformed → no signal: the existing country
//       is kept; an unverified member stays on the globe icon.
//
//   HOW THE COUNTRY IS FOUND (all server-side, in memory only, $0)
//     1. Trusted proxy header first (zero network calls):
//          CF-IPCountry         (Cloudflare — 'T1' = Tor, 'XX' = unknown)
//          x-vercel-ip-country  (Vercel)
//          … or a custom header named by the COUNTRY_HEADER env var.
//        Measured on the live Supabase Edge runtime (2027-01-01): Supabase's
//        gateway does NOT forward CF-IPCountry, so in practice step 1 is empty.
//     2. Free public IP→country lookup when no header country is present:
//        the client IP is read in memory from the Cloudflare/Supabase gateway
//        headers (cf-connecting-ip → sb-forwarded-for → x-forwarded-for; these
//        are overwritten by the gateway and cannot be spoofed by the browser)
//        and asked to https://api.country.is/{ip} (free, no API key, no quota,
//        open source; override with GEOIP_LOOKUP_URL). A short timeout keeps
//        the check non-blocking: on any error the existing country is kept.
//        No paid GeoIP or VPN API is ever called. The raw IP is never written
//        to the database, logs or the response.
//     3. Pluggable VPN/proxy/Tor flag adapter (headers already received only):
//        T1 = Tor; optional x-vpn-suspected / x-proxy-suspected / x-tor-suspected
//        only when TRUST_PROXY_HEADERS=1.
//
//   FLOW (POST, Authorization: Bearer <user access token>, body ignored)
//     0. Per-user cooldown (country_check_state RPC, default 45 s, env
//        COUNTRY_LOOKUP_COOLDOWN_SECONDS): repeated page loads return the
//        current state without another lookup.
//     1. Verify the member's Supabase Auth JWT (never trust a user id from the body).
//     2. Detect the country (header → free IP lookup), plus VPN/Tor flag.
//     3. Call public.apply_country_check(user_id, code, vpn, source) with the
//        service role. The SQL function owns every policy rule above and keeps
//        the observation ledger (country codes + UTC dates only — no IP).
//     4. Answer with the public-safe badge state only:
//        { ok, country_code, country_status, country_updated_at, changed, reason,
//          vpn_suspected, source } — never an IP address, city, region or street.
//
//   DEPLOY
//     psql "$DB" -f supabase/029_auto_country_detection.sql
//     supabase functions deploy country-check --project-ref <CREVIA2_PROJECT_REF>
//     # optional: GEOIP_LOOKUP_URL, GEOIP_TIMEOUT_MS (default 2500),
//     #           COUNTRY_LOOKUP_COOLDOWN_SECONDS (default 45),
//     #           COUNTRY_HEADER, TRUST_PROXY_HEADERS, VPN_FLAG_ADAPTER
// =============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

/* ------------------------------------------------------------------ CORS */

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? '*')
  .split(',').map((o) => o.trim()).filter(Boolean);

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
    headers: {
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

/* ----------------------------------------------- country header adapter */

const ISO2 = /^[A-Z]{2}$/;
// Cloudflare special values: 'T1' = Tor, 'XX' = unknown. Never treated as a country.
const NON_COUNTRY = new Set(['XX', 'T1']);

type HeaderReading = {
  code: string | null;     // ISO-3166-1 alpha-2 uppercase, or null
  tor: boolean;            // Cloudflare T1 — Tor visitor
  headerName: string | null;
};

function countryHeaderNames(): string[] {
  const custom = (Deno.env.get('COUNTRY_HEADER') ?? '').trim().toLowerCase();
  // Default: Cloudflare first, then Vercel. Both are zero-cost proxy headers.
  return custom ? [custom] : ['cf-ipcountry', 'x-vercel-ip-country'];
}

function readCountryHeader(headers: Headers): HeaderReading {
  for (const name of countryHeaderNames()) {
    const raw = (headers.get(name) ?? '').trim().toUpperCase();
    if (!raw) continue;
    if (raw === 'T1') return { code: null, tor: true, headerName: name };
    if (NON_COUNTRY.has(raw)) return { code: null, tor: false, headerName: name };
    if (ISO2.test(raw)) return { code: raw, tor: false, headerName: name };
    // Ignore malformed values (e.g. 'USA', 'KR-11') — never store them.
  }
  return { code: null, tor: false, headerName: null };
}

/* ------------------------------------------- client IP (in memory only) */

/** Client IP from gateway-set headers. cf-connecting-ip / sb-forwarded-for are
 *  overwritten by Cloudflare / the Supabase gateway; a browser cannot spoof them. */
function clientIp(headers: Headers): string | null {
  for (const name of ['cf-connecting-ip', 'sb-forwarded-for', 'x-forwarded-for']) {
    const raw = (headers.get(name) ?? '').trim();
    if (!raw) continue;
    const first = raw.split(',')[0]?.trim();
    if (first) return first;
  }
  return null;
}

/* ------------------------------------- free public IP→country lookup ($0) */

type GeoReading = { code: string | null; source: string | null };

async function lookupCountryByIp(ip: string | null): Promise<GeoReading> {
  if (!ip) return { code: null, source: null };
  const base = (Deno.env.get('GEOIP_LOOKUP_URL') ?? 'https://api.country.is').trim().replace(/\/+$/, '');
  let host = 'lookup';
  try { host = new URL(base).host; } catch { /* keep generic label */ }
  const rawTimeout = Number(Deno.env.get('GEOIP_TIMEOUT_MS') ?? '2500');
  const timeoutMs = Number.isFinite(rawTimeout) ? Math.max(300, Math.min(4000, rawTimeout)) : 2500;
  try {
    const res = await fetch(`${base}/${encodeURIComponent(ip)}`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'CreviaCountryLookup/1.0 (+https://prod-dev51.github.io/crevia-2/)',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { code: null, source: null };
    const data = await res.json().catch(() => null) as Record<string, unknown> | null;
    const raw = String((data?.country ?? data?.country_code ?? '')).trim().toUpperCase();
    if (ISO2.test(raw) && !NON_COUNTRY.has(raw)) {
      return { code: raw, source: `geo:${host}` };
    }
    return { code: null, source: null };
  } catch {
    // Non-blocking: timeout / network error → no signal, existing country is kept.
    return { code: null, source: null };
  }
}

/* ------------------------------------- pluggable VPN / proxy / Tor flag */

export type VpnSignal = { suspected: boolean; reason: string | null };
export type VpnSignalContext = { headers: Headers; countryCode: string | null; tor: boolean };

/** Pluggable VPN/proxy/Tor flag adapter contract (zero-cost by default). */
export interface VpnFlagAdapter {
  readonly name: string;
  detect(ctx: VpnSignalContext): Promise<VpnSignal>;
}

/** Default off-switch — never calls anything. */
const noneAdapter: VpnFlagAdapter = {
  name: 'none',
  detect: async () => ({ suspected: false, reason: null }),
};

/**
 * Zero-cost proxy-header adapter.
 *  · cf-ipcountry = T1 (Cloudflare Tor visitor) → suspected (Tor).
 *  · Only when the operator confirms trusted proxy headers override client input
 *    (TRUST_PROXY_HEADERS=1): x-vpn-suspected / x-proxy-suspected / x-tor-suspected = 1|true.
 * No external API is contacted. The signal only flags the connection — it never
 * suspends an account and never confirms a spoofed country.
 */
const proxyHeaderAdapter: VpnFlagAdapter = {
  name: 'proxy_header',
  detect: async (ctx) => {
    if (ctx.tor) return { suspected: true, reason: 'tor_exit' };
    if ((Deno.env.get('TRUST_PROXY_HEADERS') ?? '') === '1') {
      for (const [header, reason] of [
        ['x-vpn-suspected', 'vpn_header'],
        ['x-proxy-suspected', 'proxy_header'],
        ['x-tor-suspected', 'tor_header'],
      ] as const) {
        const v = (ctx.headers.get(header) ?? '').trim().toLowerCase();
        if (v === '1' || v === 'true' || v === 'yes') return { suspected: true, reason };
      }
    }
    return { suspected: false, reason: null };
  },
};

/** Registry for future self-hosted adapters (e.g. an internal Tor exit list).
 *  Add `{ name, detect }` here — the request flow stays unchanged and paid APIs
 *  are never required. */
export const VPN_ADAPTERS: Record<string, VpnFlagAdapter> = {
  none: noneAdapter,
  proxy_header: proxyHeaderAdapter,
};

function activeVpnAdapter(): VpnFlagAdapter {
  // Default: proxy_header (reads only headers we already receive — $0).
  const raw = (Deno.env.get('VPN_FLAG_ADAPTER') ?? 'proxy_header').trim().toLowerCase();
  return VPN_ADAPTERS[raw] ?? proxyHeaderAdapter;
}

/* ---------------------------------------------------------------- handler */

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405, cors);

  // 1) Authenticate the member from their Supabase Auth JWT.
  //    The body is ignored on purpose — the user id comes from the verified token.
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return json({ ok: false, error: 'not_authenticated' }, 401, cors);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ ok: false, error: 'server_not_configured' }, 503, cors);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let userId = '';
  try {
    const { data, error } = await authClient.auth.getUser(jwt);
    if (error || !data?.user?.id) return json({ ok: false, error: 'not_authenticated' }, 401, cors);
    userId = data.user.id;
  } catch {
    return json({ ok: false, error: 'not_authenticated' }, 401, cors);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 2) Per-user cooldown — repeated page loads must not repeat the lookup.
  const rawCooldown = Number(Deno.env.get('COUNTRY_LOOKUP_COOLDOWN_SECONDS') ?? '45');
  const cooldownSec = Number.isFinite(rawCooldown) ? Math.max(0, Math.min(3600, rawCooldown)) : 45;
  try {
    const { data: stateData, error: stateErr } = await admin.rpc('country_check_state', { p_user_id: userId });
    if (!stateErr && stateData && (stateData as Record<string, unknown>).ok === true) {
      const st = stateData as Record<string, unknown>;
      const last = st.last_observed_at ? Date.parse(String(st.last_observed_at)) : NaN;
      if (cooldownSec > 0 && Number.isFinite(last) && (Date.now() - last) < cooldownSec * 1000) {
        return json({
          ok: true,
          country_code: st.country_code ?? null,
          country_status: st.country_status ?? 'unverified',
          country_updated_at: st.country_updated_at ?? null,
          changed: false,
          reason: 'cooldown',
          vpn_suspected: false,
          source: 'cooldown',
        }, 200, cors);
      }
    }
  } catch { /* cooldown is best-effort — never breaks the check */ }

  // 3) Country: trusted proxy header first (zero calls), then free IP→country lookup.
  const reading = readCountryHeader(req.headers);
  let code: string | null = reading.code;
  let source: string | null = reading.headerName ? `header:${reading.headerName}` : null;
  if (!code && !reading.tor) {
    const geo = await lookupCountryByIp(clientIp(req.headers));
    if (geo.code) { code = geo.code; source = geo.source; }
  }

  // 4) Pluggable VPN / proxy / Tor flag interface (headers only — $0).
  let vpn: VpnSignal = { suspected: false, reason: null };
  try {
    const adapter = activeVpnAdapter();
    vpn = await adapter.detect({ headers: req.headers, countryCode: code, tor: reading.tor });
  } catch {
    // An adapter failure must never break the check or block the member.
    vpn = { suspected: false, reason: null };
  }

  // 5) Apply with the service role. The SQL function owns every policy rule:
  //    first observation confirms an unverified profile; a confirmed country is
  //    only auto-changed after sustained observation (anti-flapping); Tor/VPN
  //    keeps a confirmed flag and flags an unverified one without suspending.
  const { data, error } = await admin.rpc('apply_country_check', {
    p_user_id: userId,
    p_country_code: code,
    p_vpn_suspected: vpn.suspected,
    p_source: source,
  });

  if (error) {
    const msg = String(error.message ?? '');
    if (error.code === 'PGRST202' || /could not find the function/i.test(msg)) {
      return json({ ok: false, error: 'country_system_not_migrated' }, 503, cors);
    }
    return json({ ok: false, error: 'country_check_failed' }, 500, cors);
  }

  const result = (data ?? {}) as Record<string, unknown>;
  if (result.ok === false) {
    return json({ ok: false, error: String(result.error ?? 'country_check_failed') }, 404, cors);
  }

  // 6) Public-safe state only — no IP, no city, no street, no adapter internals.
  const out: Record<string, unknown> = {
    ok: true,
    country_code: result.country_code ?? null,
    country_status: result.country_status ?? 'unverified',
    country_updated_at: result.country_updated_at ?? null,
    changed: result.changed === true,
    reason: result.reason ?? null,
    vpn_suspected: vpn.suspected === true,
    source: source ? (source.startsWith('header:') ? 'trusted-proxy-header' : 'free-ip-country-lookup') : 'none',
  };
  if (typeof result.candidate_country_code === 'string') {
    out.candidate_country_code = result.candidate_country_code;
    out.candidate_days = result.candidate_days ?? 0;
    out.candidate_span_days = result.candidate_span_days ?? 0;
  }
  return json(out, 200, cors);
});
