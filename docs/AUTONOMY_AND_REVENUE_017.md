# 017 · Crevia AI Autonomous Execution Engine + Developer Revenue Management (mock test mode · $0)

Admin console: `#/admin/crevibot?tab=autonomy` (자율 실행 / Autonomy) and `#/admin/crevibot?tab=revenue` (수익 관리 / Revenue).

## Absolute rules
- Mock / test mode only. No paid AI or image API is called, no ad is served, no external SNS post is sent. Every mock run costs **$0**.
- **All ad revenue belongs to the platform operator (developer).** There is no member revenue share, member withdrawal or paid subscription — `platform_revenue_entries.beneficiary` has a check constraint that allows only `'developer'`.
- Preserved untouched: `»crevibot`, `»guardian`, `»gaejak` (admin), `crevibot_kb` (150 rows), `crevibot_kb_revisions` (347 rows), migrations 000–016. Crevia 1.0 is a separate repo / Supabase project and is not touched.
- AI judgment and execution permission are separated: `exec_allowlist_check(action)` hard-blocks arbitrary code execution, admin privilege changes, member private data access and finance / payment authority (`blocked_permission`).

## Database (017_autonomous_execution_and_revenue.sql)
| Object | Purpose |
| --- | --- |
| `ai_autonomy_config` | 2 rows (`crevibot`, `guardian`). `enabled=false`, `interval_minutes=30` (5..1440), `last_run_at`, `next_run_at`, `kill_switch`, self-standing activity budget (daily / monthly USD, daily tokens, spent counters — completely separate from member chat limits), `allowed_actions` (subset of the 10 allowlisted actions). RLS admin-only (anon 401, member 403). |
| `ai_execution_runs` | Execution ledger + duplicate prevention. `UNIQUE (ai_key, event_dedupe_key)` partial index (NULL excluded). Status: `queued` · `running` · `succeeded` · `skipped_no_need` · `failed` · `blocked_permission` · `blocked_budget` · `blocked_kill_switch` · `duplicate_ignored`. Approval: `not_needed` · `pending` · `approved` · `rejected`. `attempt_count` / `max_attempts` (default 2). |
| `platform_revenue_entries` | Developer-attributed revenue ledger. `entry_date`, `source_type` (`banner_ad` / `rewarded_ad`), `blog_owner_type` (`developer_blog` / `crevibot_blog` / `guardian_blog` / `home_feed`), `blog_handle`, `page_views`, `ad_impressions`, `revenue_usd`, `is_estimated` (estimated vs measured), `provider`, `beneficiary='developer'`. |
| `ai_monthly_reports` | Mock monthly report per AI + month: `posts_created`, `page_views`, `attributed_revenue_usd`, `activity_cost_usd`, `net_contribution_usd`, `is_estimated`, `plan_summary` (+ `plan_summary_en` / `plan_summary_ko` — both always generated so the UI shows ONE language only), `rest_days`. |

### Functions
- `autonomy_allowed_actions()`, `autonomy_approval_required(action)`, `exec_allowlist_check(action)`
- `autonomy_execute_core(...)` (internal) — the tick engine, gate order: enabled (automatic ticks only) → kill_switch → `exec_allowlist_check` + this AI's `allowed_actions` → activity budget (daily / monthly / token) → approval requirement → duplicate event key; then inserts ONE mock run (`cost_usd = 0`).
- `run_autonomous_tick(p_ai_key, p_trigger, p_dedupe_key)` — service_role / admin entry (Edge Function calls this). `enabled=false` → returns `{status:'disabled'}` with 0 rows.
- `autonomy_scheduled_tick()` — pg_cron entry; loops ONLY rows with `enabled = true AND kill_switch = false` (default → 0 loops, $0 no-op).
- `admin_autonomy_overview()`, `admin_autonomy_update_config(ai_key, patch)`, `admin_autonomy_trigger_mock_run(ai_key, trigger, dedupe_key, simulated_action, simulated_cost_usd, simulated_tokens)`, `admin_autonomy_approve_run(run_id, decision)`, `admin_autonomy_retry_run(run_id)` (bounded retry — refused once `max_attempts` is reached), `admin_revenue_dashboard(month)`, `admin_generate_monthly_ai_report(ai_key, month, lang)`.
- `admin_ai_kill_switch()` — global emergency stop now also sets both `ai_autonomy_config.kill_switch = true`, `enabled = false`, `next_run_at = null`.

### pg_cron
`crevia2_ai_autonomy_tick` — `*/30 * * * *` → `select public.autonomy_scheduled_tick();`
Guarded by `enabled = true and kill_switch = false`: while `enabled = false` (default) every scheduled tick is a 0-row, $0 no-op. Real 30-minute automatic execution starts only after the owner approves `enabled = true`.

## Edge Function
`supabase/functions/ai-autonomy-tick/index.ts` (deployed, `verify_jwt = true`) — `service_role` only (anon / member tokens → 401 `service_role_only`). It calls `run_autonomous_tick` per AI and returns `{ ok, ticked_at, mode: 'mock_test_$0', paid_api_calls: 0, results }`. No paid API call, $0.

## UI
- **자율 실행 / Autonomy**: independent card per AI (enabled toggle, interval, last / next run, daily & monthly activity budget and tokens separated from member chat limits, independent kill switch, 10 allowed-action checkboxes), mock execution test form (trigger type cron / event / manual_test, simulated action incl. `rest_skip`, auto no-need and simulated failure, optional event key), recent runs table (status badges / attempts / cost / rationale; bounded retry button), approval queue (Approve / Reject), activity cost by action.
- **수익 관리 / Revenue**: developer attribution notice, month totals, banner vs rewarded, developer blog vs CreviBot / Guardian official blogs vs home feed, AI operating cost & net contribution, measured vs estimated badges & totals, monthly AI activity budget form, mock monthly AI report buttons & report cards, revenue entries table.

## Cost
$0 — Supabase Free (DB + 1 Edge Function) and GitHub Pages only.
