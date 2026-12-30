// =============================================================================
// Crevia 2.0 — Edge Function: country-check
// =============================================================================
// Zero-cost, header-based connection-country adapter for the public flag
// display system (supabase/003_country_system.sql).
//
//   POLICY
//     · Country flags are PUBLIC for every member by default — no hide option.
//     · Connection / residence region ONLY — NOT verified nationality or
//       citizenship. Raw IP, city and street address are NEVER returned or stored.
//     · The country is set automatically ONLY while the profile is not yet
//       verified. An already verified country_code is NEVER auto-overwritten,
//       even if the member later connects from a different country.
//     · VPN / proxy / Tor suspected → country_status = 'vpn_flagged' and the
//       spoofed country is NOT auto-confirmed (the member can still request an
//       admin review). VPN use alone NEVER suspends an account.
//     · Moderation is strictly based on policy violations — never nationality
//       or language.
//
//   COST
//     · $0. Reads an ISO-3166-1 alpha-2 country code from a header that a
//       trusted proxy in front of the app already provides:
//           CF-IPCountry          (Cloudflare — also 'T1' = Tor, 'XX' = unknown)
//           x-vercel-ip-country   (Vercel)
//         … or a custom trusted header named by the COUNTRY_HEADER env var.
//     · No paid geo-IP or VPN-detection API is called anywhere.
//       The VPN/proxy/Tor flag layer is a pluggable interface (VpnFlagAdapter):
//       the built-in adapter only reads trusted proxy headers ('proxy_header'),
//       or is disabled with VPN_FLAG_ADAPTER=none. A future self-hosted adapter
//       can be registered in VPN_ADAPTERS without touching the request flow.
//
//   FLOW (POST, Authorization: Bearer <user access token>, body ignored)
//     1. Verify the member's Supabase Auth JWT (never trust a user id from the body).
//     2. Read the country code from the trusted proxy header (in memory only).
//     3. Run the pluggable VPN/proxy/Tor flag adapters → { suspected, reason }.
//     4. Call public.apply_country_check(user_id, country_code, vpn_suspected)
//        with the service role; the SQL function enforces every policy rule above.
//     5. Answer with the public-safe badge state only:
//        { ok, country_code, country_status, changed, locked, vpn_suspected, source }
//        — never an IP address, city, region or street.
//
//   DEPLOY (later — separate step, live project is NOT touched by local work)
//     psql "$DB" -f supabase/003_country_system.sql
//     supabase functions deploy country-check --project-ref <CREVIA2_PROJECT_REF>
//     # optional: supabase secrets set COUNTRY_HEADER=x-my-country-header --project-ref <REF>
//     # optional: supabase secrets set TRUST_PROXY_HEADERS=1 VPN_FLAG_ADAPTER=proxy_header --project-ref <REF>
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

  // 2) Country from the trusted proxy header (in memory only — never echoed).
  const reading = readCountryHeader(req.headers);

  // 3) Pluggable VPN / proxy / Tor flag interface.
  let vpn: VpnSignal = { suspected: false, reason: null };
  try {
    const adapter = activeVpnAdapter();
    vpn = await adapter.detect({ headers: req.headers, countryCode: reading.code, tor: reading.tor });
  } catch {
    // An adapter failure must never break the check or block the member.
    vpn = { suspected: false, reason: null };
  }

  // 4) Apply with the service role. The SQL function owns every policy rule:
  //    verified country is locked against auto-overwrite; VPN suspicion flags
  //    'vpn_flagged' without confirming a spoofed country and never suspends.
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await admin.rpc('apply_country_check', {
    p_user_id: userId,
    p_country_code: reading.code,
    p_vpn_suspected: vpn.suspected,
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

  // 5) Public-safe state only — no IP, no city, no street, no adapter internals.
  return json({
    ok: true,
    country_code: result.country_code ?? null,
    country_status: result.country_status ?? 'unverified',
    changed: result.changed === true,
    locked: result.locked === true,
    vpn_suspected: vpn.suspected === true,
    source: reading.headerName ? 'trusted-proxy-header' : 'none',
  }, 200, cors);
});
