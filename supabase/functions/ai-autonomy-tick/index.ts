/* =============================================================================
 * Crevia 2.0 — Edge Function: ai-autonomy-tick  (SKELETON · mock test mode · $0)
 * -----------------------------------------------------------------------------
 * Server-side tick for the Crevia AI Autonomous Execution Engine (017 SQL).
 * Runs on the server regardless of whether a PC / phone has the app open.
 *
 *   AUTH
 *     · Gateway: verify_jwt = true (missing / invalid JWT → 401).
 *     · Inside: the JWT role MUST be `service_role` — anon key and normal
 *       member tokens get HTTP 401 { error: 'service_role_only' }.
 *     · No user id is ever read from the request body.
 *
 *   WHAT IT DOES
 *     1. Reads ai_autonomy_config (enabled · kill_switch · interval · own
 *        activity budget · allowed_actions) through the DB function
 *        run_autonomous_tick(p_ai_key, p_trigger, p_dedupe_key).
 *     2. The DB function itself enforces every gate, in this order:
 *          enabled (automatic ticks only — disabled → 0 rows, $0)
 *          → kill_switch (blocked_kill_switch)
 *          → exec_allowlist_check (blocked_permission)
 *          → daily / monthly / token activity budget (blocked_budget)
 *          → approval requirement (queued · pending)
 *          → duplicate event key (duplicate_ignored via UNIQUE partial index)
 *        and records ONE mock decision in ai_execution_runs (cost_usd = 0).
 *     3. Returns { ok, ticked_at, results: [...] } — one result per AI.
 *
 *   COST
 *     · $0. No paid AI / image API is called, no ad is served, no external SNS
 *       post is sent. This function only calls the Postgres RPC above.
 *
 *   REQUEST (POST, Authorization: Bearer <service_role key>)
 *     body (optional JSON): { ai_key?: 'crevibot'|'guardian', trigger?: 'cron'|'event', dedupe_key?: string }
 *     - ai_key omitted → ticks both AIs.
 *     - dedupe_key → same key again returns duplicate_ignored (no duplicate row).
 *
 *   DEPLOY
 *     supabase functions deploy ai-autonomy-tick --project-ref <CREVIA2_PROJECT_REF>
 *   SCHEDULE
 *     pg_cron job `crevia2_ai_autonomy_tick` (every 30 minutes) calls the SQL
 *     function autonomy_scheduled_tick(), which is gated the same way
 *     (enabled = false by default → 0 rows, $0 no-op). This Edge Function is the
 *     HTTP entry for a future pg_net / scheduler hook once enabled = true is
 *     approved by the owner.
 * ============================================================================= */

// deno-lint-ignore-file no-explicit-any

declare const Deno: any;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const AI_KEYS = ["crevibot", "guardian"];
const TRIGGERS = ["cron", "event"];

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** Decode a JWT payload without verifying (the gateway already verified it). */
function jwtPayload(token: string): Record<string, any> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const raw = atob(b64);
    const text = decodeURIComponent(escape(raw));
    return JSON.parse(text);
  } catch (_e) {
    return null;
  }
}

async function tick(aiKey: string, trigger: string, dedupeKey: string | null): Promise<any> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/run_autonomous_tick`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
      "apikey": SERVICE_ROLE_KEY,
      "Authorization": `Bearer ${SERVICE_ROLE_KEY}`,
    },
    body: JSON.stringify({ p_ai_key: aiKey, p_trigger: trigger, p_dedupe_key: dedupeKey }),
  });
  const raw = await res.text();
  let data: any = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (_e) { data = null; }
  if (!res.ok) {
    return { ai_key: aiKey, ok: false, http_status: res.status, error: (data && (data.message || data.error)) || raw.slice(0, 200) };
  }
  return data ?? { ai_key: aiKey, status: "unknown" };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== "POST") {
    return json({ ok: false, error: "method_not_allowed" }, 405);
  }

  // service_role only: anon key / member token → 401
  const auth = req.headers.get("Authorization") ?? req.headers.get("authorization") ?? "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const payload = token ? jwtPayload(token) : null;
  if (!payload || payload.role !== "service_role") {
    return json({ ok: false, error: "service_role_only" }, 401);
  }

  let body: any = {};
  try {
    const text = await req.text();
    body = text ? JSON.parse(text) : {};
  } catch (_e) {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const aiKey = body && typeof body.ai_key === "string" ? body.ai_key.trim().toLowerCase() : "";
  const trigger = body && typeof body.trigger === "string" ? body.trigger.trim().toLowerCase() : "cron";
  const dedupeKey = body && typeof body.dedupe_key === "string" && body.dedupe_key.trim()
    ? body.dedupe_key.trim().slice(0, 200)
    : null;

  if (aiKey && !AI_KEYS.includes(aiKey)) return json({ ok: false, error: "invalid_ai_key" }, 400);
  if (!TRIGGERS.includes(trigger)) return json({ ok: false, error: "invalid_trigger" }, 400);

  const keys = aiKey ? [aiKey] : AI_KEYS;
  const results: any[] = [];
  for (const key of keys) {
    results.push(await tick(key, trigger, dedupeKey));
  }

  return json({
    ok: results.every((r) => r && r.status !== undefined && r.error === undefined),
    ticked_at: new Date().toISOString(),
    mode: "mock_test_$0",
    paid_api_calls: 0,
    results,
  }, 200);
});
