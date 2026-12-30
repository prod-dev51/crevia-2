// =============================================================================
// Crevia 2.0 — Edge Function: verify-captcha
// =============================================================================
// Modular, SERVER-SIDE CAPTCHA verification. The browser token is NEVER trusted
// on its own and passing a CAPTCHA never grants a role.
//
//   provider: CAPTCHA_PROVIDER env → 'hcaptcha' | 'turnstile' | 'recaptcha_v2' | 'none'
//   secrets : HCAPTCHA_SECRET | TURNSTILE_SECRET | RECAPTCHA_SECRET
//             (provider keys live ONLY in Supabase Edge secrets — never in config.js)
//
// Flow (POST JSON { token, trigger_reason, provider? }):
//   1. Refuse honestly when unconfigured ('none' or missing secret) → 503
//      { error: 'captcha_not_configured' }  ·  no fake pass.
//   2. Ignore every client-side flag (client_passed / verified / role ...): only
//      the provider's own siteverify response decides the outcome.
//   3. Lockout window: 5 failed/locked_out events in the last 15 minutes → record
//      'locked_out' and answer 429 { retry_after_seconds: 900 }.
//   4. Replay guard: SHA-256(provider + ':' + token) is inserted into
//      public.used_captcha_tokens (PRIMARY KEY). A second use → 409
//      { error: 'captcha_token_replayed' } and a 'failed' event is recorded.
//      Raw tokens are NEVER stored; raw IPs are NEVER collected or stored.
//   5. Ask the provider's siteverify endpoint. Failure → 'failed' event → 403.
//   6. Success → 'passed' event → 200 { ok: true, verified: true, outcome: 'passed',
//      role_granted: false }. No profile, role or permission column is touched.
//   7. A DB trigger on captcha_events (captcha_alert_hook) writes a
//      'security_alert' row into the admin notifications inbox on high-risk
//      thresholds (3+ failures in 15 min, or any lockout).
//
// Deploy (later — NOT part of this UI pass):
//   supabase functions deploy verify-captcha --project-ref <CREVIA2_PROJECT_REF>
//   supabase secrets set CAPTCHA_PROVIDER=hcaptcha HCAPTCHA_SECRET=<secret> --project-ref <REF>
//   psql "$DB" -f supabase/002_phase1_captcha_events.sql
// =============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

type ProviderId = 'hcaptcha' | 'turnstile' | 'recaptcha_v2';
type TriggerReason = 'login_failures' | 'rate_limit' | 'bot_signal' | 'signup';

const TRIGGERS: TriggerReason[] = ['login_failures', 'rate_limit', 'bot_signal', 'signup'];
const LOCKOUT_FAILURES = 5;
const LOCKOUT_WINDOW_SECONDS = 15 * 60;
const LOCKOUT_RETRY_SECONDS = 15 * 60;

const VERIFY_URLS: Record<ProviderId, string> = {
  hcaptcha: 'https://api.hcaptcha.com/siteverify',
  turnstile: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  recaptcha_v2: 'https://www.google.com/recaptcha/api/siteverify',
};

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
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function providerConfig(): { provider: ProviderId | 'none'; secret: string } {
  const raw = (Deno.env.get('CAPTCHA_PROVIDER') ?? 'none').trim().toLowerCase();
  const provider: ProviderId | 'none' =
    raw === 'hcaptcha' || raw === 'turnstile' || raw === 'recaptcha_v2' ? raw : 'none';
  const secretName = provider === 'hcaptcha' ? 'HCAPTCHA_SECRET'
    : provider === 'turnstile' ? 'TURNSTILE_SECRET'
    : provider === 'recaptcha_v2' ? 'RECAPTCHA_SECRET' : '';
  const secret = secretName ? (Deno.env.get(secretName) ?? '').trim() : '';
  return { provider, secret };
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function verifyWithProvider(provider: ProviderId, secret: string, token: string): Promise<boolean> {
  try {
    // No remoteip is sent: raw IPs are never collected or stored by Crevia.
    const form = new URLSearchParams({ secret, response: token });
    const res = await fetch(VERIFY_URLS[provider], {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!res.ok) return false;
    const data = await res.json() as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405, cors);

  const { provider, secret } = providerConfig();
  if (provider === 'none' || !secret) {
    return json({
      ok: false,
      error: 'captcha_not_configured',
      message: 'CAPTCHA not yet configured — provider keys required before live rollout',
    }, 503, cors);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json() as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400, cors);
  }
  if (body && typeof body === 'object' && ('client_passed' in body || 'verified' in body && typeof body.verified === 'boolean')) {
    // Client-side "passed" flags are explicitly ignored — but the attempt is
    // treated as a forged token and recorded as a failure.
    return await recordAndFail(provider, cors, String(body.trigger_reason ?? ''), 'captcha_client_flag_rejected');
  }

  const trigger = String(body.trigger_reason ?? '') as TriggerReason;
  if (!TRIGGERS.includes(trigger)) return json({ ok: false, error: 'invalid_trigger_reason' }, 400, cors);

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  const windowStart = new Date(Date.now() - LOCKOUT_WINDOW_SECONDS * 1000).toISOString();
  const { count: recentFailures } = await admin
    .from('captcha_events')
    .select('id', { count: 'exact', head: true })
    .in('outcome', ['failed', 'locked_out'])
    .gte('created_at', windowStart);

  if ((recentFailures ?? 0) >= LOCKOUT_FAILURES) {
    await admin.from('captcha_events').insert({ provider, trigger_reason: trigger, outcome: 'locked_out', token_hash: null });
    return json({ ok: false, error: 'captcha_locked_out', retry_after_seconds: LOCKOUT_RETRY_SECONDS }, 429, cors);
  }

  if (!token || token.length > 4096) {
    await admin.from('captcha_events').insert({ provider, trigger_reason: trigger, outcome: 'failed', token_hash: null });
    return json({ ok: false, error: 'captcha_token_missing' }, 400, cors);
  }

  // Single-use token replay guard (only the hash is stored — never the raw token).
  const tokenHash = await sha256Hex(`${provider}:${token}`);
  const { error: useError } = await admin.from('used_captcha_tokens').insert({ token_hash: tokenHash, provider });
  if (useError) {
    await admin.from('captcha_events').insert({ provider, trigger_reason: trigger, outcome: 'failed', token_hash: null });
    return json({ ok: false, error: 'captcha_token_replayed' }, 409, cors);
  }

  const passed = await verifyWithProvider(provider, secret, token);
  if (!passed) {
    await admin.from('captcha_events').insert({ provider, trigger_reason: trigger, outcome: 'failed', token_hash: tokenHash });
    return json({ ok: false, error: 'captcha_failed' }, 403, cors);
  }

  await admin.from('captcha_events').insert({ provider, trigger_reason: trigger, outcome: 'passed', token_hash: tokenHash });

  // Passing a CAPTCHA never grants a role: the response carries no role and no
  // profile/permission column is touched anywhere in this function.
  return json({
    ok: true,
    verified: true,
    outcome: 'passed',
    provider,
    trigger_reason: trigger,
    role_granted: false,
  }, 200, cors);
});

async function recordAndFail(
  provider: ProviderId,
  cors: Record<string, string>,
  rawTrigger: string,
  error: string,
): Promise<Response> {
  const trigger: TriggerReason = TRIGGERS.includes(rawTrigger as TriggerReason) ? rawTrigger as TriggerReason : 'bot_signal';
  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  await admin.from('captcha_events').insert({ provider, trigger_reason: trigger, outcome: 'failed', token_hash: null });
  return json({ ok: false, error }, 400, cors);
}
