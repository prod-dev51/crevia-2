# ai-autonomy-tick (Edge Function · mock test mode · $0)

Server-side tick for the Crevia AI Autonomous Execution Engine (`017_autonomous_execution_and_revenue.sql`).
Runs on Supabase regardless of whether a PC / phone has the app open.

## Auth
- Gateway `verify_jwt = true` (missing / invalid JWT → 401).
- Inside the function the JWT role **must** be `service_role` — anon key and member tokens receive `401 { error: "service_role_only" }`.
- No user id is read from the request body.

## Request
```
POST /functions/v1/ai-autonomy-tick
Authorization: Bearer <service_role key>
Content-Type: application/json

{ "ai_key": "crevibot" | "guardian" (optional — omit = both),
  "trigger": "cron" | "event" (optional, default cron),
  "dedupe_key": "..." (optional) }
```

## Behaviour
Calls `public.run_autonomous_tick(p_ai_key, p_trigger, p_dedupe_key)` per AI. The DB function enforces,
in order: `enabled` (automatic ticks only — disabled → 0 rows, `$0`) → `kill_switch` (`blocked_kill_switch`)
→ `exec_allowlist_check` (`blocked_permission`) → own activity budget (`blocked_budget`) → approval
requirement (`queued` · `pending`) → duplicate event key (`duplicate_ignored`, UNIQUE partial index), and
records ONE mock decision in `ai_execution_runs` with `cost_usd = 0`.

## Cost
$0 — no paid AI / image API, no ad, no external SNS post. Only the Postgres RPC is called.

## Deploy
```
python3 work/crevia-2-ops/ratelimit/deploy_function.py ai-autonomy-tick work/crevia-2/supabase/functions/ai-autonomy-tick/index.ts
```

## Schedule
`pg_cron` job `crevia2_ai_autonomy_tick` (`*/30 * * * *`) calls `public.autonomy_scheduled_tick()`
(same gates; default `enabled = false` → 0 rows, `$0` no-op). This Edge Function is the HTTP entry for a
future scheduler hook once `enabled = true` is approved by the owner.
