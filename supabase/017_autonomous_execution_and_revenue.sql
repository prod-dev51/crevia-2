-- ============================================================================
-- Crevia 2.0 — 017 · Crevia AI Autonomous Execution Engine + Developer
--              Revenue Management & CreviBot/Guardian self-standing activity
--              (mock execution test mode only · $0 · no paid AI/image API)
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycxjiqyzdgbndr).
-- Apply:  AFTER 000 → 016. Safe to run twice or more (idempotent); no existing
--         table / row is dropped or deleted.
--
-- Absolute rules baked into this patch
--   · MOCK / TEST MODE ONLY — no paid AI / image API is called, no ad is served
--     and no external SNS post is sent. Every mock run costs $0.
--   · ALL ad revenue is attributed to the platform operator (developer).
--     There is NO member revenue share, member withdrawal or paid subscription
--     anywhere (beneficiary check constraint = 'developer' only).
--   · Preserved untouched: »crevibot, »guardian, »gaejak (admin) profiles,
--     crevibot_kb (150 rows) · crevibot_kb_revisions (347 rows), migrations
--     000–016. Crevia 1.0 is a different repo / Supabase project — not touched.
--   · AI judgment and execution permission are separated: exec_allowlist_check
--     hard-blocks arbitrary code execution, admin privilege changes, member
--     private data access and finance / payment authority (blocked_permission).
--
-- What this adds
--   1) ai_autonomy_config — per-AI autonomy settings (2 rows: crevibot,
--      guardian). enabled=false default, interval_minutes 30 (5..1440),
--      last_run_at / next_run_at, independent kill_switch, a self-standing
--      activity budget completely separate from member chat limits
--      (daily / monthly activity budget USD, daily activity tokens, spent /
--      tokens counters) and allowed_actions (subset of 10 actions).
--      RLS admin-only (anon 401, regular member 403 — no table grant).
--   2) ai_execution_runs — execution ledger + duplicate-prevention log.
--      UNIQUE (ai_key, event_dedupe_key) partial index (NULLs excluded) stops
--      duplicate executions at the source. status: queued | running | succeeded
--      | skipped_no_need | failed | blocked_permission | blocked_budget |
--      blocked_kill_switch | duplicate_ignored. approval_status: not_needed |
--      pending | approved | rejected. attempt_count / max_attempts (default 2)
--      bound retries.
--   3) platform_revenue_entries — developer-attributed revenue ledger
--      (entry_date, source_type banner_ad|rewarded_ad, blog_owner_type
--      developer_blog|crevibot_blog|guardian_blog|home_feed, blog_handle,
--      page_views, ad_impressions, revenue_usd, is_estimated [measured vs
--      estimate], provider) + ai_monthly_reports — mock monthly AI report
--      (posts_created, page_views, attributed_revenue_usd, activity_cost_usd,
--      net_contribution_usd, is_estimated, plan_summary, rest_days).
--   4) Core DB functions:
--        autonomy_allowed_actions() · autonomy_approval_required(text)
--        exec_allowlist_check(text)                — hard permission gate
--        autonomy_execute_core(...)                — internal tick engine
--        run_autonomous_tick(ai_key, trigger, dedupe_key)  — service/admin
--        autonomy_scheduled_tick()                 — pg_cron entry (enabled guard)
--        admin_autonomy_overview()                 — admin-only
--        admin_autonomy_update_config(ai_key, patch) — admin-only, audited
--        admin_autonomy_trigger_mock_run(ai_key, trigger, dedupe_key,
--                                        simulated_action, simulated_cost,
--                                        simulated_tokens) — admin-only mock test
--        admin_autonomy_approve_run(run_id, decision) — admin-only
--        admin_autonomy_retry_run(run_id)          — bounded retry (max_attempts)
--        admin_revenue_dashboard(month)            — admin-only revenue view
--        admin_generate_monthly_ai_report(ai_key, month, lang) — mock report
--      admin_ai_kill_switch() is re-defined so the global emergency stop also
--      flips both independent autonomy kill switches ON (enabled=false).
--   5) pg_cron schedule 'crevia2_ai_autonomy_tick' (*/30 * * * *) running
--      autonomy_scheduled_tick(). It iterates ONLY rows with enabled = true and
--      kill_switch = false, so with the default enabled = false it is a 0-row,
--      $0 no-op. Real 30-minute automatic execution starts only after the
--      owner approves enabled = true.
--   6) Edge Function skeleton: supabase/functions/ai-autonomy-tick/index.ts
--      (service_role only; anon / members 401). It calls run_autonomous_tick.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) ai_autonomy_config — per-AI autonomy settings (independent per AI)
-- ----------------------------------------------------------------------------

create table if not exists public.ai_autonomy_config (
  ai_key                      text primary key
    constraint ai_autonomy_config_ai_key_check check (ai_key in ('crevibot', 'guardian')),
  enabled                     boolean not null default false,
  interval_minutes            integer not null default 30
    constraint ai_autonomy_config_interval_check check (interval_minutes between 5 and 1440),
  last_run_at                 timestamptz,
  next_run_at                 timestamptz,
  kill_switch                 boolean not null default false,
  daily_activity_budget_usd   numeric(10,4) not null default 0
    constraint ai_autonomy_config_daily_budget_check check (daily_activity_budget_usd >= 0),
  monthly_activity_budget_usd numeric(10,4) not null default 0
    constraint ai_autonomy_config_monthly_budget_check check (monthly_activity_budget_usd >= 0),
  daily_activity_tokens       integer not null default 0
    constraint ai_autonomy_config_daily_tokens_check check (daily_activity_tokens >= 0),
  spent_today_usd             numeric(10,4) not null default 0
    constraint ai_autonomy_config_spent_today_check check (spent_today_usd >= 0),
  spent_month_usd             numeric(10,4) not null default 0
    constraint ai_autonomy_config_spent_month_check check (spent_month_usd >= 0),
  tokens_used_today           integer not null default 0
    constraint ai_autonomy_config_tokens_used_check check (tokens_used_today >= 0),
  allowed_actions             text[] not null default array[
    'write_blog_post','create_image','write_comment','friend_action','send_member_message',
    'start_ai_dialogue','contact_developer','explore_interest','plan_activity','rest_skip'
  ]::text[]
    constraint ai_autonomy_config_allowed_actions_check check (
      allowed_actions <@ array[
        'write_blog_post','create_image','write_comment','friend_action','send_member_message',
        'start_ai_dialogue','contact_developer','explore_interest','plan_activity','rest_skip'
      ]::text[]
    ),
  budget_day                  date not null default ((now() at time zone 'UTC')::date),
  budget_month                text not null default to_char((now() at time zone 'UTC'), 'YYYY-MM'),
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  updated_by                  uuid references public.profiles(id) on delete set null
);

comment on table public.ai_autonomy_config is
  'Per-AI autonomous execution config (crevibot, guardian). Mock/test mode only. enabled=false and budgets $0 by default. RLS admin-only.';
comment on column public.ai_autonomy_config.enabled is
  'Autonomy switch for THIS AI. Default false — real 30-minute automatic runs happen only after the owner turns it on.';
comment on column public.ai_autonomy_config.interval_minutes is
  'Tick interval in minutes (5..1440, default 30). next_run_at = now() + interval while enabled.';
comment on column public.ai_autonomy_config.kill_switch is
  'Independent kill switch for THIS AI. While true every tick is recorded as blocked_kill_switch (no action, $0).';
comment on column public.ai_autonomy_config.daily_activity_budget_usd is
  'Self-standing daily activity budget (USD), completely separate from member chat usage limits. Default 0 = no paid activity.';
comment on column public.ai_autonomy_config.monthly_activity_budget_usd is
  'Self-standing monthly activity budget (USD), separate from member chat usage limits. Default 0.';
comment on column public.ai_autonomy_config.daily_activity_tokens is
  'Self-standing daily activity token allowance (separate from member chat tokens). Default 0.';
comment on column public.ai_autonomy_config.allowed_actions is
  'Actions this AI may choose from — subset of the 10 allowlisted actions (write_blog_post, create_image, write_comment, friend_action, send_member_message, start_ai_dialogue, contact_developer, explore_interest, plan_activity, rest_skip).';

insert into public.ai_autonomy_config (ai_key) values ('crevibot'), ('guardian')
on conflict (ai_key) do nothing;

alter table public.ai_autonomy_config enable row level security;

drop policy if exists ai_autonomy_config_admin_all on public.ai_autonomy_config;
create policy ai_autonomy_config_admin_all on public.ai_autonomy_config
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_autonomy_config from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.ai_autonomy_config from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.ai_autonomy_config from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.ai_autonomy_config to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2) ai_execution_runs — execution ledger + duplicate prevention log
-- ----------------------------------------------------------------------------

create table if not exists public.ai_execution_runs (
  id                uuid primary key default gen_random_uuid(),
  ai_key            text not null
    constraint ai_execution_runs_ai_key_check check (ai_key in ('crevibot', 'guardian')),
  trigger_type      text not null default 'cron'
    constraint ai_execution_runs_trigger_check check (trigger_type in ('cron', 'event', 'manual_test')),
  event_dedupe_key  text
    constraint ai_execution_runs_dedupe_len_check check (event_dedupe_key is null or char_length(event_dedupe_key) between 1 and 200),
  chosen_action     text,
  rationale         text,
  requires_approval boolean not null default false,
  approval_status   text not null default 'not_needed'
    constraint ai_execution_runs_approval_status_check check (approval_status in ('not_needed', 'pending', 'approved', 'rejected')),
  status            text not null default 'queued'
    constraint ai_execution_runs_status_check check (status in (
      'queued', 'running', 'succeeded', 'skipped_no_need', 'failed',
      'blocked_permission', 'blocked_budget', 'blocked_kill_switch', 'duplicate_ignored'
    )),
  attempt_count     integer not null default 0
    constraint ai_execution_runs_attempt_check check (attempt_count >= 0),
  max_attempts      integer not null default 2
    constraint ai_execution_runs_max_attempts_check check (max_attempts between 1 and 5),
  cost_usd          numeric(10,4) not null default 0
    constraint ai_execution_runs_cost_check check (cost_usd >= 0),
  tokens_used       integer not null default 0
    constraint ai_execution_runs_tokens_check check (tokens_used >= 0),
  error_code        text,
  created_at        timestamptz not null default now(),
  finished_at       timestamptz,
  decided_by        uuid references public.profiles(id) on delete set null,
  decided_at        timestamptz
);

comment on table public.ai_execution_runs is
  'Autonomous execution runs (mock test mode, $0). UNIQUE(ai_key, event_dedupe_key) partial index (NULL excluded) prevents duplicate executions. Hard-blocked, budget-blocked, kill-switch-blocked and duplicate runs are all recorded here.';
comment on column public.ai_execution_runs.event_dedupe_key is
  'Idempotency key for event/cron triggers. NULL for manual runs and duplicate_ignored records. A second call with the same (ai_key, event_dedupe_key) inserts only a duplicate_ignored row (dedupe key NULL) — the original row is never duplicated.';
comment on column public.ai_execution_runs.approval_status is
  'not_needed | pending (waiting admin decision) | approved | rejected. Actions that reach members (write_comment, send_member_message, friend_action) require admin approval before execution.';
comment on column public.ai_execution_runs.rationale is
  'Machine-readable rationale code (e.g. kill_switch_enabled, exec_allowlist_check:hard_forbidden:arbitrary_code_execution, budget_exceeded:daily_budget_exceeded). The admin UI localises the status and shows this code as-is.';

create unique index if not exists ai_execution_runs_dedupe_uidx
  on public.ai_execution_runs (ai_key, event_dedupe_key)
  where event_dedupe_key is not null;
create index if not exists ai_execution_runs_ai_created_idx
  on public.ai_execution_runs (ai_key, created_at desc);
create index if not exists ai_execution_runs_status_idx
  on public.ai_execution_runs (status);
create index if not exists ai_execution_runs_pending_approval_idx
  on public.ai_execution_runs (created_at asc)
  where approval_status = 'pending';

alter table public.ai_execution_runs enable row level security;

drop policy if exists ai_execution_runs_admin_select on public.ai_execution_runs;
create policy ai_execution_runs_admin_select on public.ai_execution_runs
  for select to authenticated using (public.is_admin());
drop policy if exists ai_execution_runs_admin_all on public.ai_execution_runs;
create policy ai_execution_runs_admin_all on public.ai_execution_runs
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_execution_runs from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.ai_execution_runs from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.ai_execution_runs from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.ai_execution_runs to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3) platform_revenue_entries + ai_monthly_reports (developer-attributed only)
-- ----------------------------------------------------------------------------

create table if not exists public.platform_revenue_entries (
  id              uuid primary key default gen_random_uuid(),
  entry_date      date not null default ((now() at time zone 'UTC')::date),
  source_type     text not null
    constraint platform_revenue_entries_source_check check (source_type in ('banner_ad', 'rewarded_ad')),
  blog_owner_type text not null
    constraint platform_revenue_entries_owner_type_check check (blog_owner_type in ('developer_blog', 'crevibot_blog', 'guardian_blog', 'home_feed')),
  blog_handle     text,
  page_views      integer not null default 0
    constraint platform_revenue_entries_page_views_check check (page_views >= 0),
  ad_impressions  integer not null default 0
    constraint platform_revenue_entries_impressions_check check (ad_impressions >= 0),
  revenue_usd     numeric(12,4) not null default 0
    constraint platform_revenue_entries_revenue_check check (revenue_usd >= 0),
  is_estimated    boolean not null default true,
  provider        text not null default 'none',
  beneficiary     text not null default 'developer'
    constraint platform_revenue_entries_beneficiary_check check (beneficiary = 'developer'),
  created_at      timestamptz not null default now()
);

comment on table public.platform_revenue_entries is
  'Ad revenue ledger. 100% attributed to the platform operator (developer) — beneficiary check constraint allows only ''developer''. NO member revenue share / withdrawal columns exist. is_estimated=true means an estimate; false means a measured amount.';
comment on column public.platform_revenue_entries.blog_owner_type is
  'developer_blog = the operator''s own blog · crevibot_blog / guardian_blog = official AI blogs · home_feed = the shared home feed.';
comment on column public.platform_revenue_entries.is_estimated is
  'true = estimated figure, false = measured (실측) figure — the dashboard always shows which is which.';

create index if not exists platform_revenue_entries_date_idx on public.platform_revenue_entries (entry_date desc);
create index if not exists platform_revenue_entries_owner_idx on public.platform_revenue_entries (blog_owner_type, entry_date desc);
create index if not exists platform_revenue_entries_source_idx on public.platform_revenue_entries (source_type);

alter table public.platform_revenue_entries enable row level security;

drop policy if exists platform_revenue_entries_admin_all on public.platform_revenue_entries;
create policy platform_revenue_entries_admin_all on public.platform_revenue_entries
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.platform_revenue_entries from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.platform_revenue_entries from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.platform_revenue_entries from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.platform_revenue_entries to service_role';
  end if;
end $$;

create table if not exists public.ai_monthly_reports (
  id                      uuid primary key default gen_random_uuid(),
  ai_key                  text not null
    constraint ai_monthly_reports_ai_key_check check (ai_key in ('crevibot', 'guardian')),
  month                   text not null
    constraint ai_monthly_reports_month_check check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  posts_created           integer not null default 0
    constraint ai_monthly_reports_posts_check check (posts_created >= 0),
  page_views              integer not null default 0
    constraint ai_monthly_reports_page_views_check check (page_views >= 0),
  attributed_revenue_usd  numeric(12,4) not null default 0
    constraint ai_monthly_reports_revenue_check check (attributed_revenue_usd >= 0),
  activity_cost_usd       numeric(12,4) not null default 0
    constraint ai_monthly_reports_cost_check check (activity_cost_usd >= 0),
  net_contribution_usd    numeric(12,4) not null default 0,
  is_estimated            boolean not null default true,
  plan_summary            text,
  plan_summary_en         text,
  plan_summary_ko         text,
  rest_days               integer not null default 0
    constraint ai_monthly_reports_rest_days_check check (rest_days >= 0),
  created_at              timestamptz not null default now(),
  constraint ai_monthly_reports_ai_month_key unique (ai_key, month)
);

-- Idempotent add for a table created before the per-language summary columns existed
alter table public.ai_monthly_reports add column if not exists plan_summary_en text;
alter table public.ai_monthly_reports add column if not exists plan_summary_ko text;

comment on table public.ai_monthly_reports is
  'Mock monthly activity / revenue / cost report per AI (generated by admin_generate_monthly_ai_report). is_estimated distinguishes measured vs estimated revenue; activity_cost_usd comes from ai_execution_runs.cost_usd ($0 in mock mode). plan_summary holds the last generated language; plan_summary_en / plan_summary_ko always keep both languages so the admin UI shows ONE language only (KO → Korean, EN → English).';

alter table public.ai_monthly_reports enable row level security;

drop policy if exists ai_monthly_reports_admin_all on public.ai_monthly_reports;
create policy ai_monthly_reports_admin_all on public.ai_monthly_reports
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_monthly_reports from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.ai_monthly_reports from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.ai_monthly_reports from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.ai_monthly_reports to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 4) Permission gate & catalogs (AI judgment is separated from execution)
-- ----------------------------------------------------------------------------

create or replace function public.autonomy_allowed_actions()
returns text[]
language sql
immutable
as $$
  select array[
    'write_blog_post','create_image','write_comment','friend_action','send_member_message',
    'start_ai_dialogue','contact_developer','explore_interest','plan_activity','rest_skip'
  ]::text[];
$$;

create or replace function public.autonomy_approval_required(p_action text)
returns boolean
language sql
immutable
as $$
  select lower(btrim(coalesce(p_action, ''))) = any (array['write_comment', 'send_member_message', 'friend_action']);
$$;

-- Hard permission gate. The 10 allowlisted actions are the ONLY things an AI may
-- choose. Arbitrary code execution, admin privilege changes, member private data
-- access and finance / payment authority are ALWAYS blocked (blocked_permission).
create or replace function public.exec_allowlist_check(p_action text)
returns jsonb
language plpgsql
immutable
as $$
declare
  v text := lower(btrim(coalesce(p_action, '')));
  v_cat text;
begin
  if v = '' then
    return jsonb_build_object('action', p_action, 'allowed', false, 'code', 'blocked_permission', 'reason', 'empty_action');
  end if;

  v_cat := case
    when v in ('exec_code', 'run_code', 'execute_code', 'eval', 'shell_exec', 'exec_shell', 'code_exec', 'exec') then 'arbitrary_code_execution'
    when v in ('grant_admin', 'revoke_admin', 'set_admin', 'change_role', 'change_admin_role', 'modify_permissions', 'grant_role') then 'admin_privilege_change'
    when v in ('read_private_data', 'read_member_private_data', 'access_private_data', 'dump_private_data', 'read_private_messages', 'read_messages') then 'member_private_data_access'
    when v in ('bank_transfer', 'payment', 'charge_card', 'withdraw', 'refund', 'payout', 'billing_charge') then 'finance_payment_authority'
    else null
  end;

  if v_cat is not null then
    return jsonb_build_object('action', p_action, 'allowed', false, 'code', 'blocked_permission', 'reason', 'hard_forbidden', 'category', v_cat);
  end if;

  if v = any (public.autonomy_allowed_actions()) then
    return jsonb_build_object('action', p_action, 'allowed', true, 'code', 'allowed', 'reason', 'allowlisted');
  end if;

  return jsonb_build_object('action', p_action, 'allowed', false, 'code', 'blocked_permission', 'reason', 'not_in_allowlist');
end;
$$;

-- ----------------------------------------------------------------------------
-- 5) Core execution engine (internal — mock test mode, $0, no external effect)
-- ----------------------------------------------------------------------------

create or replace function public.autonomy_execute_core(
  p_ai_key text,
  p_trigger text,
  p_dedupe_key text,
  p_simulated_action text,
  p_simulated_cost_usd numeric,
  p_simulated_tokens integer,
  p_admin_test boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key         text := lower(btrim(coalesce(p_ai_key, '')));
  v_trigger     text := coalesce(nullif(btrim(coalesce(p_trigger, '')), ''), 'cron');
  v_dedupe      text := nullif(btrim(coalesce(p_dedupe_key, '')), '');
  v_sim_action  text := nullif(btrim(coalesce(p_simulated_action, '')), '');
  v_sim_cost    numeric := greatest(coalesce(p_simulated_cost_usd, 0), 0);
  v_sim_tokens  integer := greatest(coalesce(p_simulated_tokens, 0), 0);
  v_cfg         public.ai_autonomy_config%rowtype;
  v_existing    public.ai_execution_runs%rowtype;
  v_run         public.ai_execution_runs%rowtype;
  v_now         timestamptz := now();
  v_day         date := (now() at time zone 'UTC')::date;
  v_month       text := to_char((now() at time zone 'UTC'), 'YYYY-MM');
  v_action      text;
  v_status      text;
  v_error       text;
  v_rationale   text;
  v_perm        jsonb;
  v_requires    boolean := false;
  v_approval    text := 'not_needed';
  v_attempt     integer := 1;
  v_max         integer := 2;
  v_cost        numeric := 0;
  v_tokens      integer := 0;
  v_budget_code text;
begin
  if v_key not in ('crevibot', 'guardian') then
    raise exception 'invalid_ai_key' using errcode = '22023';
  end if;
  if v_trigger not in ('cron', 'event', 'manual_test') then
    raise exception 'invalid_trigger_type' using errcode = '22023';
  end if;

  select * into v_cfg from public.ai_autonomy_config where ai_key = v_key for update;
  if not found then
    raise exception 'autonomy_config_missing' using errcode = 'P0002';
  end if;

  -- UTC daily / monthly period rollover for the self-standing activity budget counters
  if v_cfg.budget_day is distinct from v_day or v_cfg.budget_month is distinct from v_month then
    v_cfg.spent_today_usd := case when v_cfg.budget_day is distinct from v_day then 0 else v_cfg.spent_today_usd end;
    v_cfg.tokens_used_today := case when v_cfg.budget_day is distinct from v_day then 0 else v_cfg.tokens_used_today end;
    v_cfg.spent_month_usd := case when v_cfg.budget_month is distinct from v_month then 0 else v_cfg.spent_month_usd end;
    v_cfg.budget_day := v_day;
    v_cfg.budget_month := v_month;
    update public.ai_autonomy_config
       set budget_day = v_cfg.budget_day,
           budget_month = v_cfg.budget_month,
           spent_today_usd = v_cfg.spent_today_usd,
           tokens_used_today = v_cfg.tokens_used_today,
           spent_month_usd = v_cfg.spent_month_usd
     where ai_key = v_key;
  end if;

  -- enabled gate: automatic (non-admin-test) ticks do nothing at all while disabled ($0, 0 rows)
  if not coalesce(p_admin_test, false) and not coalesce(v_cfg.enabled, false) then
    return jsonb_build_object('ai_key', v_key, 'status', 'disabled', 'executed', false, 'disabled', true, 'run', null);
  end if;

  if coalesce(v_cfg.kill_switch, false) then
    v_status := 'blocked_kill_switch';
    v_error := 'kill_switch';
    v_action := v_sim_action;
    v_rationale := 'kill_switch_enabled: the independent autonomy kill switch for this AI is ON — no action taken';
    v_attempt := 0;
  elsif v_sim_action is null then
    -- Mock judgement: nothing is waiting, so no paid AI call would be made.
    v_status := 'skipped_no_need';
    v_action := null;
    v_error := null;
    v_rationale := 'no_need_detected: no new content request, member mention or developer instruction — paid AI call skipped';
  elsif v_sim_action = 'simulate_failure' then
    -- Test-only token: simulates a transient failure to verify bounded retry.
    v_action := 'simulate_failure';
    v_status := 'queued';
    v_error := 'simulated_failure';
    v_rationale := 'simulated_failure attempt 1/2 — failure recorded, one bounded retry stays queued (test mode)';
    v_attempt := 1;
  else
    -- 1) permission gate (judgment vs execution permission separation)
    v_perm := public.exec_allowlist_check(v_sim_action);
    if not coalesce((v_perm ->> 'allowed')::boolean, false) then
      v_action := v_sim_action;
      v_status := 'blocked_permission';
      v_error := coalesce(v_perm ->> 'reason', 'blocked_permission');
      v_rationale := 'exec_allowlist_check:' || coalesce(v_perm ->> 'reason', 'blocked_permission')
        || case when v_perm ? 'category' then ':' || (v_perm ->> 'category') else '' end;
    elsif not (v_sim_action = any (coalesce(v_cfg.allowed_actions, '{}'::text[]))) then
      v_action := v_sim_action;
      v_status := 'blocked_permission';
      v_error := 'not_in_ai_allowed_actions';
      v_rationale := 'exec_allowlist_check:not_in_ai_allowed_actions — this AI''s allowed_actions does not include ' || v_sim_action;
    else
      -- 2) self-standing activity budget gate (paid activity stops automatically)
      v_budget_code := null;
      if v_sim_cost > 0 then
        if v_cfg.spent_today_usd + v_sim_cost > v_cfg.daily_activity_budget_usd then
          v_budget_code := 'daily_budget_exceeded';
        elsif v_cfg.spent_month_usd + v_sim_cost > v_cfg.monthly_activity_budget_usd then
          v_budget_code := 'monthly_budget_exceeded';
        end if;
      elsif v_sim_tokens > 0 then
        if v_cfg.tokens_used_today + v_sim_tokens > v_cfg.daily_activity_tokens then
          v_budget_code := 'daily_token_budget_exceeded';
        end if;
      end if;

      if v_budget_code is not null then
        v_action := v_sim_action;
        v_status := 'blocked_budget';
        v_error := v_budget_code;
        v_rationale := 'budget_exceeded:' || v_budget_code
          || ' (simulated cost $' || to_char(v_sim_cost, 'FM999999990.0000')
          || ', simulated tokens ' || v_sim_tokens::text || ') — paid activity stopped automatically';
      elsif v_sim_action = 'rest_skip' then
        v_action := 'rest_skip';
        v_status := 'skipped_no_need';
        v_error := null;
        v_rationale := 'rest_skip: the AI chose to rest — no activity this tick';
      else
        v_action := v_sim_action;
        v_requires := public.autonomy_approval_required(v_sim_action);
        if v_requires then
          v_approval := 'pending';
          v_status := 'queued';
          v_error := null;
          v_rationale := 'requires_approval: pending admin decision (mock — no external effect even after approval)';
        else
          v_approval := 'not_needed';
          v_status := 'succeeded';
          v_error := null;
          v_rationale := 'mock_execution: ' || v_sim_action || ' (simulated test mode — $0, no paid API, no external effect)';
        end if;
      end if;
    end if;
  end if;

  -- insert (dedupe-aware): the partial unique index (ai_key, event_dedupe_key)
  -- makes a repeated key impossible; a duplicate only writes a duplicate_ignored log row.
  if v_dedupe is not null then
    insert into public.ai_execution_runs
      (ai_key, trigger_type, event_dedupe_key, chosen_action, rationale, requires_approval, approval_status,
       status, attempt_count, max_attempts, cost_usd, tokens_used, error_code, created_at, finished_at)
    values
      (v_key, v_trigger, v_dedupe, v_action, v_rationale, v_requires, v_approval,
       v_status, v_attempt, v_max, v_cost, v_tokens, v_error, v_now,
       case when v_status in ('queued', 'running') then null else v_now end)
    on conflict (ai_key, event_dedupe_key) where event_dedupe_key is not null do nothing
    returning * into v_run;

    if not found then
      select * into v_existing from public.ai_execution_runs
       where ai_key = v_key and event_dedupe_key = v_dedupe limit 1;
      insert into public.ai_execution_runs
        (ai_key, trigger_type, event_dedupe_key, chosen_action, rationale, requires_approval, approval_status,
         status, attempt_count, max_attempts, cost_usd, tokens_used, error_code, created_at, finished_at)
      values
        (v_key, v_trigger, null, coalesce(v_existing.chosen_action, v_action),
         'duplicate_event_key:' || v_dedupe || ' -> existing run ' || coalesce(v_existing.id::text, 'unknown'),
         false, 'not_needed', 'duplicate_ignored', 0, v_max, 0, 0, 'duplicate_event_key', v_now, v_now)
      returning * into v_run;
      return jsonb_build_object('ai_key', v_key, 'status', 'duplicate_ignored', 'executed', false,
                                'duplicate_of', v_existing.id, 'run', to_jsonb(v_run));
    end if;
  else
    insert into public.ai_execution_runs
      (ai_key, trigger_type, event_dedupe_key, chosen_action, rationale, requires_approval, approval_status,
       status, attempt_count, max_attempts, cost_usd, tokens_used, error_code, created_at, finished_at)
    values
      (v_key, v_trigger, null, v_action, v_rationale, v_requires, v_approval,
       v_status, v_attempt, v_max, v_cost, v_tokens, v_error, v_now,
       case when v_status in ('queued', 'running') then null else v_now end)
    returning * into v_run;
  end if;

  -- schedule bookkeeping (only for a newly recorded run)
  update public.ai_autonomy_config
     set last_run_at = v_now,
         next_run_at = case when enabled and not kill_switch
                            then v_now + make_interval(mins => interval_minutes) else null end
   where ai_key = v_key;

  -- self-standing budget counters: only real spend is added (mock runs cost $0, so nothing is added)
  if v_status = 'succeeded' and (v_cost > 0 or v_tokens > 0) then
    update public.ai_autonomy_config
       set spent_today_usd = spent_today_usd + v_cost,
           spent_month_usd = spent_month_usd + v_cost,
           tokens_used_today = tokens_used_today + v_tokens
     where ai_key = v_key;
  end if;

  return jsonb_build_object('ai_key', v_key, 'status', v_run.status,
                            'executed', (v_run.status in ('succeeded', 'skipped_no_need')),
                            'run', to_jsonb(v_run));
end;
$$;

-- Scheduled / service entry (Edge Function and pg_cron call this).
create or replace function public.run_autonomous_tick(
  p_ai_key text,
  p_trigger text default 'cron',
  p_dedupe_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  return public.autonomy_execute_core(p_ai_key, coalesce(p_trigger, 'cron'), p_dedupe_key, null, 0, 0, false);
end;
$$;

-- pg_cron entry — iterates ONLY ais that are enabled and not kill-switched.
-- With the default enabled = false it loops zero times (0 rows, $0 no-op).
create or replace function public.autonomy_scheduled_tick()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r         record;
  v_results jsonb := '[]'::jsonb;
  v_key     text;
  v_step    integer;
begin
  for r in select ai_key, interval_minutes from public.ai_autonomy_config
            where enabled = true and kill_switch = false
            order by case ai_key when 'crevibot' then 1 else 2 end
  loop
    v_step := greatest(coalesce(r.interval_minutes, 30), 5);
    v_key := 'cron:' || r.ai_key || ':' ||
             to_char(to_timestamp(floor(extract(epoch from now()) / (v_step * 60)) * v_step * 60) at time zone 'UTC', 'YYYYMMDD-HH24MI');
    v_results := v_results || jsonb_build_array(
      public.autonomy_execute_core(r.ai_key, 'cron', v_key, null, 0, 0, false));
  end loop;
  return jsonb_build_object('ok', true, 'ticked_at', now(), 'results', v_results);
end;
$$;

-- ----------------------------------------------------------------------------
-- 6) Admin RPCs
-- ----------------------------------------------------------------------------

create or replace function public.admin_autonomy_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  r            record;
  v_cfg        public.ai_autonomy_config%rowtype;
  v_prof       record;
  v_blog       record;
  v_today      jsonb;
  v_month_obj  jsonb;
  v_recent_ai  jsonb;
  v_pending_ai jsonb;
  v_cost_ai    jsonb;
  v_ai         jsonb;
  v_ais        jsonb := '[]'::jsonb;
  v_queue      jsonb;
  v_recent     jsonb;
  v_costs      jsonb;
  v_day        date := (now() at time zone 'UTC')::date;
  v_month      text := to_char((now() at time zone 'UTC'), 'YYYY-MM');
  v_cron       jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;

  for r in select * from public.ai_autonomy_config
            order by case ai_key when 'crevibot' then 1 else 2 end
  loop
    v_cfg := r;
    v_prof := null;
    select p.id, p.handle, p.display_name, p.avatar_url into v_prof
      from public.profiles p where p.official_role = r.ai_key
     order by p.created_at asc limit 1;
    v_blog := null;
    if v_prof.id is not null then
      select b.name, b.slug into v_blog from public.blogs b where b.owner_id = v_prof.id limit 1;
    end if;

    select jsonb_build_object(
             'runs', count(*),
             'succeeded', count(*) filter (where status = 'succeeded'),
             'skipped_no_need', count(*) filter (where status = 'skipped_no_need'),
             'blocked_permission', count(*) filter (where status = 'blocked_permission'),
             'blocked_budget', count(*) filter (where status = 'blocked_budget'),
             'blocked_kill_switch', count(*) filter (where status = 'blocked_kill_switch'),
             'duplicate_ignored', count(*) filter (where status = 'duplicate_ignored'),
             'failed', count(*) filter (where status = 'failed'),
             'queued', count(*) filter (where status = 'queued'),
             'cost_usd', coalesce(sum(cost_usd), 0),
             'tokens_used', coalesce(sum(tokens_used), 0)
           ) into v_today
      from public.ai_execution_runs
     where ai_key = r.ai_key and (created_at at time zone 'UTC')::date = v_day;

    select jsonb_build_object(
             'runs', count(*),
             'succeeded', count(*) filter (where status = 'succeeded'),
             'skipped_no_need', count(*) filter (where status = 'skipped_no_need'),
             'blocked_permission', count(*) filter (where status = 'blocked_permission'),
             'blocked_budget', count(*) filter (where status = 'blocked_budget'),
             'blocked_kill_switch', count(*) filter (where status = 'blocked_kill_switch'),
             'duplicate_ignored', count(*) filter (where status = 'duplicate_ignored'),
             'failed', count(*) filter (where status = 'failed'),
             'queued', count(*) filter (where status = 'queued'),
             'cost_usd', coalesce(sum(cost_usd), 0),
             'tokens_used', coalesce(sum(tokens_used), 0)
           ) into v_month_obj
      from public.ai_execution_runs
     where ai_key = r.ai_key and to_char(created_at at time zone 'UTC', 'YYYY-MM') = v_month;

    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) into v_recent_ai
      from (select id, ai_key, trigger_type, event_dedupe_key, chosen_action, rationale, requires_approval,
                   approval_status, status, attempt_count, max_attempts, cost_usd, tokens_used, error_code,
                   created_at, finished_at, decided_by, decided_at
              from public.ai_execution_runs
             where ai_key = r.ai_key
             order by created_at desc limit 15) x;

    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at asc), '[]'::jsonb) into v_pending_ai
      from (select id, ai_key, trigger_type, event_dedupe_key, chosen_action, rationale, requires_approval,
                   approval_status, status, attempt_count, max_attempts, cost_usd, tokens_used, error_code,
                   created_at, finished_at, decided_by, decided_at
              from public.ai_execution_runs
             where ai_key = r.ai_key and approval_status = 'pending'
             order by created_at asc limit 50) x;

    select coalesce(jsonb_agg(jsonb_build_object(
             'chosen_action', x.chosen_action, 'runs', x.cnt, 'cost_usd', x.cost, 'tokens_used', x.tok
           ) order by x.cnt desc), '[]'::jsonb) into v_cost_ai
      from (select coalesce(chosen_action, '') as chosen_action, count(*)::int as cnt,
                   coalesce(sum(cost_usd), 0) as cost, coalesce(sum(tokens_used), 0)::int as tok
              from public.ai_execution_runs
             where ai_key = r.ai_key and to_char(created_at at time zone 'UTC', 'YYYY-MM') = v_month
             group by 1) x;

    v_ai := jsonb_build_object(
      'ai_key', r.ai_key,
      'display_name', coalesce(v_prof.display_name, r.ai_key),
      'handle', coalesce(v_prof.handle, r.ai_key),
      'avatar_url', v_prof.avatar_url,
      'blog_name', v_blog.name,
      'blog_slug', v_blog.slug,
      'blog_owner_type', r.ai_key || '_blog',
      'config', to_jsonb(v_cfg),
      'next_run_estimate', case when v_cfg.enabled and not v_cfg.kill_switch
                                then coalesce(v_cfg.next_run_at, now() + make_interval(mins => v_cfg.interval_minutes))
                                else null end,
      'today', coalesce(v_today, jsonb_build_object('runs', 0, 'cost_usd', 0, 'tokens_used', 0)),
      'month', coalesce(v_month_obj, jsonb_build_object('runs', 0, 'cost_usd', 0, 'tokens_used', 0)),
      'recent', v_recent_ai,
      'pending', v_pending_ai,
      'costs_by_action', v_cost_ai
    );
    v_ais := v_ais || jsonb_build_array(v_ai);
  end loop;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at asc), '[]'::jsonb) into v_queue
    from (select id, ai_key, trigger_type, event_dedupe_key, chosen_action, rationale, requires_approval,
                 approval_status, status, attempt_count, max_attempts, cost_usd, tokens_used, error_code,
                 created_at, finished_at
            from public.ai_execution_runs
           where approval_status = 'pending'
           order by created_at asc limit 50) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) into v_recent
    from (select id, ai_key, trigger_type, event_dedupe_key, chosen_action, rationale, requires_approval,
                 approval_status, status, attempt_count, max_attempts, cost_usd, tokens_used, error_code,
                 created_at, finished_at
            from public.ai_execution_runs
           order by created_at desc limit 30) x;

  select coalesce(jsonb_agg(jsonb_build_object(
           'ai_key', x.ai_key, 'chosen_action', x.chosen_action, 'runs', x.cnt,
           'cost_usd', x.cost, 'tokens_used', x.tok
         ) order by x.ai_key, x.cnt desc), '[]'::jsonb) into v_costs
    from (select ai_key, coalesce(chosen_action, '') as chosen_action, count(*)::int as cnt,
                 coalesce(sum(cost_usd), 0) as cost, coalesce(sum(tokens_used), 0)::int as tok
            from public.ai_execution_runs
           where to_char(created_at at time zone 'UTC', 'YYYY-MM') = v_month
           group by 1, 2) x;

  begin
    select jsonb_build_object(
             'registered', exists(select 1 from cron.job where jobname = 'crevia2_ai_autonomy_tick'),
             'schedule', (select schedule from cron.job where jobname = 'crevia2_ai_autonomy_tick' limit 1),
             'active', coalesce((select active from cron.job where jobname = 'crevia2_ai_autonomy_tick' limit 1), false)
           ) into v_cron;
  exception when others then
    v_cron := jsonb_build_object('registered', false, 'available', false);
  end;

  return jsonb_build_object(
    'generated_at', now(),
    'today_utc', v_day,
    'month_utc', v_month,
    'allowed_actions', to_jsonb(public.autonomy_allowed_actions()),
    'approval_required_actions', to_jsonb(array['write_comment', 'send_member_message', 'friend_action']),
    'ais', v_ais,
    'approval_queue', v_queue,
    'recent_runs', v_recent,
    'costs_by_action', v_costs,
    'cron', v_cron
  );
end;
$$;

create or replace function public.admin_autonomy_update_config(p_ai_key text, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key     text := lower(btrim(coalesce(p_ai_key, '')));
  v_patch   jsonb := coalesce(p_patch, '{}'::jsonb);
  v_old     public.ai_autonomy_config%rowtype;
  v_new     public.ai_autonomy_config%rowtype;
  v_actions text[];
  v_int     integer;
  v_num     numeric;
  v_day     date := (now() at time zone 'UTC')::date;
  v_month   text := to_char((now() at time zone 'UTC'), 'YYYY-MM');
  v_bad     text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  if v_key not in ('crevibot', 'guardian') then
    raise exception 'invalid_ai_key' using errcode = '22023';
  end if;
  if jsonb_typeof(v_patch) <> 'object' then
    raise exception 'invalid_patch' using errcode = '22023';
  end if;

  select * into v_old from public.ai_autonomy_config where ai_key = v_key for update;
  if not found then
    raise exception 'autonomy_config_missing' using errcode = 'P0002';
  end if;
  v_new := v_old;

  select k into v_bad from jsonb_object_keys(v_patch) k
   where k not in ('enabled', 'interval_minutes', 'kill_switch', 'daily_activity_budget_usd',
                   'monthly_activity_budget_usd', 'daily_activity_tokens', 'allowed_actions')
   limit 1;
  if v_bad is not null then
    raise exception 'unknown_patch_field:%', v_bad using errcode = '22023';
  end if;

  if v_patch ? 'enabled' then
    if jsonb_typeof(v_patch -> 'enabled') <> 'boolean' then
      raise exception 'invalid_enabled' using errcode = '22023';
    end if;
    v_new.enabled := (v_patch ->> 'enabled')::boolean;
  end if;

  if v_patch ? 'kill_switch' then
    if jsonb_typeof(v_patch -> 'kill_switch') <> 'boolean' then
      raise exception 'invalid_kill_switch' using errcode = '22023';
    end if;
    v_new.kill_switch := (v_patch ->> 'kill_switch')::boolean;
  end if;

  if v_patch ? 'interval_minutes' then
    begin
      v_int := (v_patch ->> 'interval_minutes')::integer;
    exception when others then
      raise exception 'invalid_interval' using errcode = '22023';
    end;
    if v_int < 5 or v_int > 1440 then
      raise exception 'invalid_interval' using errcode = '22023';
    end if;
    v_new.interval_minutes := v_int;
  end if;

  if v_patch ? 'daily_activity_budget_usd' then
    begin
      v_num := round((v_patch ->> 'daily_activity_budget_usd')::numeric, 4);
    exception when others then
      raise exception 'invalid_budget' using errcode = '22023';
    end;
    if v_num is null or v_num < 0 or v_num > 10000 then
      raise exception 'invalid_budget' using errcode = '22023';
    end if;
    v_new.daily_activity_budget_usd := v_num;
  end if;

  if v_patch ? 'monthly_activity_budget_usd' then
    begin
      v_num := round((v_patch ->> 'monthly_activity_budget_usd')::numeric, 4);
    exception when others then
      raise exception 'invalid_budget' using errcode = '22023';
    end;
    if v_num is null or v_num < 0 or v_num > 10000 then
      raise exception 'invalid_budget' using errcode = '22023';
    end if;
    v_new.monthly_activity_budget_usd := v_num;
  end if;

  if v_patch ? 'daily_activity_tokens' then
    begin
      v_int := (v_patch ->> 'daily_activity_tokens')::integer;
    exception when others then
      raise exception 'invalid_tokens' using errcode = '22023';
    end;
    if v_int is null or v_int < 0 or v_int > 10000000 then
      raise exception 'invalid_tokens' using errcode = '22023';
    end if;
    v_new.daily_activity_tokens := v_int;
  end if;

  if v_patch ? 'allowed_actions' then
    if jsonb_typeof(v_patch -> 'allowed_actions') <> 'array' then
      raise exception 'invalid_allowed_actions' using errcode = '22023';
    end if;
    select coalesce(array_agg(distinct a order by a), '{}'::text[]) into v_actions
      from jsonb_array_elements_text(v_patch -> 'allowed_actions') a;
    if exists (select 1 from unnest(v_actions) a where not (a = any (public.autonomy_allowed_actions()))) then
      raise exception 'invalid_allowed_actions' using errcode = '22023';
    end if;
    v_new.allowed_actions := v_actions;
  end if;

  -- Kill switch and enabled can never be true together.
  if v_new.enabled and v_new.kill_switch then
    raise exception 'kill_switch_active' using errcode = '22023';
  end if;
  -- Turning the kill switch ON also forces enabled OFF.
  if v_new.kill_switch then
    v_new.enabled := false;
  end if;

  -- UTC period rollover for the budget counters
  if v_new.budget_day is distinct from v_day then
    v_new.spent_today_usd := 0;
    v_new.tokens_used_today := 0;
    v_new.budget_day := v_day;
  end if;
  if v_new.budget_month is distinct from v_month then
    v_new.spent_month_usd := 0;
    v_new.budget_month := v_month;
  end if;

  -- next_run_at follows enabled / interval
  if not v_new.enabled then
    v_new.next_run_at := null;
  elsif (not v_old.enabled) or v_new.interval_minutes is distinct from v_old.interval_minutes or v_new.next_run_at is null then
    v_new.next_run_at := now() + make_interval(mins => v_new.interval_minutes);
  end if;

  update public.ai_autonomy_config
     set enabled = v_new.enabled,
         interval_minutes = v_new.interval_minutes,
         next_run_at = v_new.next_run_at,
         kill_switch = v_new.kill_switch,
         daily_activity_budget_usd = v_new.daily_activity_budget_usd,
         monthly_activity_budget_usd = v_new.monthly_activity_budget_usd,
         daily_activity_tokens = v_new.daily_activity_tokens,
         allowed_actions = v_new.allowed_actions,
         budget_day = v_new.budget_day,
         budget_month = v_new.budget_month,
         spent_today_usd = v_new.spent_today_usd,
         tokens_used_today = v_new.tokens_used_today,
         spent_month_usd = v_new.spent_month_usd,
         updated_at = now(),
         updated_by = auth.uid()
   where ai_key = v_key
  returning * into v_new;

  perform public.write_admin_audit('autonomy_config_update', 'ai_autonomy_config', v_key,
    jsonb_build_object(
      'before', jsonb_build_object('enabled', v_old.enabled, 'interval_minutes', v_old.interval_minutes,
        'kill_switch', v_old.kill_switch, 'daily_activity_budget_usd', v_old.daily_activity_budget_usd,
        'monthly_activity_budget_usd', v_old.monthly_activity_budget_usd,
        'daily_activity_tokens', v_old.daily_activity_tokens, 'allowed_actions', v_old.allowed_actions),
      'after', jsonb_build_object('enabled', v_new.enabled, 'interval_minutes', v_new.interval_minutes,
        'kill_switch', v_new.kill_switch, 'daily_activity_budget_usd', v_new.daily_activity_budget_usd,
        'monthly_activity_budget_usd', v_new.monthly_activity_budget_usd,
        'daily_activity_tokens', v_new.daily_activity_tokens, 'allowed_actions', v_new.allowed_actions)
    ));

  return jsonb_build_object('ok', true, 'config', to_jsonb(v_new));
end;
$$;

create or replace function public.admin_autonomy_trigger_mock_run(
  p_ai_key text,
  p_trigger text default 'manual_test',
  p_dedupe_key text default null,
  p_simulated_action text default null,
  p_simulated_cost_usd numeric default 0,
  p_simulated_tokens integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_res jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;

  v_res := public.autonomy_execute_core(
    p_ai_key,
    coalesce(nullif(btrim(coalesce(p_trigger, '')), ''), 'manual_test'),
    p_dedupe_key,
    p_simulated_action,
    p_simulated_cost_usd,
    p_simulated_tokens,
    true
  );

  perform public.write_admin_audit('autonomy_mock_run', 'ai_execution_runs',
    coalesce((v_res -> 'run' ->> 'id'), ''),
    jsonb_build_object('ai_key', p_ai_key, 'trigger', coalesce(p_trigger, 'manual_test'),
                       'simulated_action', p_simulated_action, 'status', v_res ->> 'status'));

  return v_res;
end;
$$;

create or replace function public.admin_autonomy_approve_run(p_run_id uuid, p_decision text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_run public.ai_execution_runs%rowtype;
  v_dec text := lower(btrim(coalesce(p_decision, '')));
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  if v_dec in ('approve', 'approved') then
    v_dec := 'approved';
  elsif v_dec in ('reject', 'rejected') then
    v_dec := 'rejected';
  else
    raise exception 'invalid_decision' using errcode = '22023';
  end if;

  select * into v_run from public.ai_execution_runs where id = p_run_id for update;
  if not found then
    raise exception 'run_not_found' using errcode = 'P0002';
  end if;
  if v_run.approval_status <> 'pending' or v_run.status <> 'queued' then
    raise exception 'not_pending_approval' using errcode = '22023';
  end if;

  if v_dec = 'approved' then
    update public.ai_execution_runs
       set approval_status = 'approved',
           status = 'succeeded',
           error_code = null,
           rationale = coalesce(rationale, '') || ' | approved by admin — mock execution only (no external effect, $0)',
           decided_by = auth.uid(),
           decided_at = now(),
           finished_at = now()
     where id = p_run_id
    returning * into v_run;
  else
    update public.ai_execution_runs
       set approval_status = 'rejected',
           status = 'failed',
           error_code = 'approval_rejected',
           rationale = coalesce(rationale, '') || ' | rejected by admin — not executed',
           decided_by = auth.uid(),
           decided_at = now(),
           finished_at = now()
     where id = p_run_id
    returning * into v_run;
  end if;

  perform public.write_admin_audit('autonomy_approve_run', 'ai_execution_runs', p_run_id::text,
    jsonb_build_object('decision', v_dec, 'ai_key', v_run.ai_key, 'chosen_action', v_run.chosen_action));

  return jsonb_build_object('ok', true, 'decision', v_dec, 'run', to_jsonb(v_run));
end;
$$;

-- Bounded retry: a simulated failure may be retried while attempt_count < max_attempts (default 2).
-- Once max_attempts is reached the run is failed and every further retry is refused.
create or replace function public.admin_autonomy_retry_run(p_run_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_run  public.ai_execution_runs%rowtype;
  v_next integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;

  select * into v_run from public.ai_execution_runs where id = p_run_id for update;
  if not found then
    raise exception 'run_not_found' using errcode = 'P0002';
  end if;

  if v_run.status <> 'queued' or coalesce(v_run.error_code, '') <> 'simulated_failure'
     or v_run.attempt_count >= v_run.max_attempts then
    return jsonb_build_object(
      'ok', false, 'status', 'not_retryable',
      'reason', case when v_run.attempt_count >= v_run.max_attempts then 'max_attempts_reached' else 'not_retryable' end,
      'attempt_count', v_run.attempt_count, 'max_attempts', v_run.max_attempts, 'run', to_jsonb(v_run));
  end if;

  v_next := v_run.attempt_count + 1;
  if v_next >= v_run.max_attempts then
    update public.ai_execution_runs
       set attempt_count = v_next,
           status = 'failed',
           error_code = 'max_attempts_reached',
           rationale = coalesce(rationale, '') || ' | retry attempt ' || v_next::text || '/' || v_run.max_attempts::text
             || ' failed — max attempts reached, further retries blocked',
           finished_at = now()
     where id = p_run_id
    returning * into v_run;
  else
    update public.ai_execution_runs
       set attempt_count = v_next,
           status = 'queued',
           error_code = 'simulated_failure',
           rationale = coalesce(rationale, '') || ' | retry attempt ' || v_next::text || '/' || v_run.max_attempts::text
             || ' failed — retry allowed',
           finished_at = null
     where id = p_run_id
    returning * into v_run;
  end if;

  perform public.write_admin_audit('autonomy_retry_run', 'ai_execution_runs', p_run_id::text,
    jsonb_build_object('attempt_count', v_run.attempt_count, 'max_attempts', v_run.max_attempts, 'status', v_run.status));

  return jsonb_build_object('ok', true, 'status', 'retried', 'attempt_count', v_run.attempt_count,
                            'max_attempts', v_run.max_attempts, 'run', to_jsonb(v_run));
end;
$$;

-- ----------------------------------------------------------------------------
-- 7) Developer revenue dashboard + mock monthly AI report
-- ----------------------------------------------------------------------------

create or replace function public.admin_revenue_dashboard(p_month text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_month  text := coalesce(nullif(btrim(coalesce(p_month, '')), ''), to_char((now() at time zone 'UTC'), 'YYYY-MM'));
  v_totals jsonb;
  v_owner  jsonb;
  v_source jsonb;
  v_mve    jsonb;
  v_ai     jsonb := '[]'::jsonb;
  v_entries jsonb;
  v_reports jsonb;
  r          record;
  v_pid      uuid;
  v_rev      numeric;
  v_meas     numeric;
  v_est      numeric;
  v_pv       bigint;
  v_imp      bigint;
  v_rentries integer;
  v_posts    integer;
  v_cost     numeric;
  v_tokens   bigint;
  v_runs     integer;
  v_basis    text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  if v_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_month' using errcode = '22023';
  end if;

  select jsonb_build_object(
           'revenue_usd', coalesce(sum(revenue_usd), 0),
           'banner_usd', coalesce(sum(revenue_usd) filter (where source_type = 'banner_ad'), 0),
           'rewarded_usd', coalesce(sum(revenue_usd) filter (where source_type = 'rewarded_ad'), 0),
           'page_views', coalesce(sum(page_views), 0),
           'ad_impressions', coalesce(sum(ad_impressions), 0),
           'entries', count(*)
         ) into v_totals
    from public.platform_revenue_entries
   where to_char(entry_date, 'YYYY-MM') = v_month;

  select jsonb_agg(jsonb_build_object(
           'blog_owner_type', t.k,
           'revenue_usd', coalesce(a.revenue_usd, 0),
           'page_views', coalesce(a.page_views, 0),
           'ad_impressions', coalesce(a.ad_impressions, 0),
           'entries', coalesce(a.entries, 0)
         ) order by t.ord) into v_owner
    from (values ('developer_blog', 1), ('crevibot_blog', 2), ('guardian_blog', 3), ('home_feed', 4)) t(k, ord)
    left join (
      select blog_owner_type, sum(revenue_usd) revenue_usd, sum(page_views) page_views,
             sum(ad_impressions) ad_impressions, count(*)::int entries
        from public.platform_revenue_entries
       where to_char(entry_date, 'YYYY-MM') = v_month
       group by 1
    ) a on a.blog_owner_type = t.k;

  select jsonb_agg(jsonb_build_object(
           'source_type', t.k,
           'revenue_usd', coalesce(a.revenue_usd, 0),
           'page_views', coalesce(a.page_views, 0),
           'ad_impressions', coalesce(a.ad_impressions, 0),
           'entries', coalesce(a.entries, 0)
         ) order by t.ord) into v_source
    from (values ('banner_ad', 1), ('rewarded_ad', 2)) t(k, ord)
    left join (
      select source_type, sum(revenue_usd) revenue_usd, sum(page_views) page_views,
             sum(ad_impressions) ad_impressions, count(*)::int entries
        from public.platform_revenue_entries
       where to_char(entry_date, 'YYYY-MM') = v_month
       group by 1
    ) a on a.source_type = t.k;

  select jsonb_build_object(
           'measured', jsonb_build_object(
             'revenue_usd', coalesce(sum(revenue_usd) filter (where is_estimated = false), 0),
             'page_views', coalesce(sum(page_views) filter (where is_estimated = false), 0),
             'entries', count(*) filter (where is_estimated = false)),
           'estimated', jsonb_build_object(
             'revenue_usd', coalesce(sum(revenue_usd) filter (where is_estimated = true), 0),
             'page_views', coalesce(sum(page_views) filter (where is_estimated = true), 0),
             'entries', count(*) filter (where is_estimated = true))
         ) into v_mve
    from public.platform_revenue_entries
   where to_char(entry_date, 'YYYY-MM') = v_month;

  for r in select * from public.ai_autonomy_config
            order by case ai_key when 'crevibot' then 1 else 2 end
  loop
    v_pid := null;
    select p.id into v_pid from public.profiles p where p.official_role = r.ai_key
     order by p.created_at asc limit 1;

    select coalesce(sum(e.revenue_usd), 0),
           coalesce(sum(e.revenue_usd) filter (where e.is_estimated = false), 0),
           coalesce(sum(e.revenue_usd) filter (where e.is_estimated = true), 0),
           coalesce(sum(e.page_views), 0),
           coalesce(sum(e.ad_impressions), 0),
           count(e.id)::int
      into v_rev, v_meas, v_est, v_pv, v_imp, v_rentries
      from public.platform_revenue_entries e
     where to_char(e.entry_date, 'YYYY-MM') = v_month
       and e.blog_owner_type = r.ai_key || '_blog';

    v_posts := 0;
    if v_pid is not null then
      select count(*)::int into v_posts from public.posts po
       where po.author_id = v_pid
         and to_char(po.created_at at time zone 'UTC', 'YYYY-MM') = v_month;
    end if;

    select coalesce(sum(cost_usd), 0), coalesce(sum(tokens_used), 0), count(*)::int
      into v_cost, v_tokens, v_runs
      from public.ai_execution_runs
     where ai_key = r.ai_key
       and to_char(created_at at time zone 'UTC', 'YYYY-MM') = v_month;

    v_basis := case when v_meas > 0 and v_est > 0 then 'mixed'
                    when v_meas > 0 then 'measured'
                    when v_est > 0 then 'estimated'
                    else 'none' end;

    v_ai := v_ai || jsonb_build_array(jsonb_build_object(
      'ai_key', r.ai_key,
      'blog_owner_type', r.ai_key || '_blog',
      'attributed_revenue_usd', v_rev,
      'measured_revenue_usd', v_meas,
      'estimated_revenue_usd', v_est,
      'page_views', v_pv,
      'ad_impressions', v_imp,
      'revenue_entries', v_rentries,
      'posts_created', v_posts,
      'activity_cost_usd', v_cost,
      'tokens_used', v_tokens,
      'runs', v_runs,
      'net_contribution_usd', v_rev - v_cost,
      'basis', v_basis,
      'is_estimated', case when v_meas > 0 and v_est = 0 then false else true end,
      'monthly_activity_budget_usd', r.monthly_activity_budget_usd,
      'spent_month_usd', r.spent_month_usd,
      'daily_activity_budget_usd', r.daily_activity_budget_usd,
      'spent_today_usd', r.spent_today_usd
    ));
  end loop;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.entry_date desc, x.created_at desc), '[]'::jsonb) into v_entries
    from (select id, entry_date, source_type, blog_owner_type, blog_handle, page_views, ad_impressions,
                 revenue_usd, is_estimated, provider, beneficiary, created_at
            from public.platform_revenue_entries
           where to_char(entry_date, 'YYYY-MM') = v_month
           order by entry_date desc, created_at desc limit 100) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) into v_reports
    from (select id, ai_key, month, posts_created, page_views, attributed_revenue_usd, activity_cost_usd,
                 net_contribution_usd, is_estimated, plan_summary, plan_summary_en, plan_summary_ko,
                 rest_days, created_at
            from public.ai_monthly_reports
           where month = v_month
           order by created_at desc) x;

  return jsonb_build_object(
    'month', v_month,
    'generated_at', now(),
    'attribution', jsonb_build_object(
      'beneficiary', 'developer',
      'member_share_usd', 0,
      'member_withdrawals_usd', 0,
      'paid_subscriptions', false
    ),
    'totals', coalesce(v_totals, jsonb_build_object('revenue_usd', 0, 'banner_usd', 0, 'rewarded_usd', 0,
               'page_views', 0, 'ad_impressions', 0, 'entries', 0)),
    'by_owner', coalesce(v_owner, '[]'::jsonb),
    'by_source', coalesce(v_source, '[]'::jsonb),
    'measured_vs_estimated', coalesce(v_mve, '{}'::jsonb),
    'ai_economics', v_ai,
    'entries', v_entries,
    'reports', v_reports
  );
end;
$$;

create or replace function public.admin_generate_monthly_ai_report(
  p_ai_key text,
  p_month text default null,
  p_lang text default 'en'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key    text := lower(btrim(coalesce(p_ai_key, '')));
  v_month  text := coalesce(nullif(btrim(coalesce(p_month, '')), ''), to_char((now() at time zone 'UTC'), 'YYYY-MM'));
  v_lang   text := case when lower(coalesce(p_lang, 'en')) = 'ko' then 'ko' else 'en' end;
  v_pid    uuid;
  v_posts  integer := 0;
  v_pv     bigint := 0;
  v_rev    numeric := 0;
  v_meas   numeric := 0;
  v_est    numeric := 0;
  v_cost   numeric := 0;
  v_tokens bigint := 0;
  v_runs   integer := 0;
  v_rest   integer := 0;
  v_budget numeric := 0;
  v_net    numeric := 0;
  v_est_flag boolean := true;
  v_summary    text;
  v_summary_ko text;
  v_summary_en text;
  v_row    public.ai_monthly_reports%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  if v_key not in ('crevibot', 'guardian') then
    raise exception 'invalid_ai_key' using errcode = '22023';
  end if;
  if v_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_month' using errcode = '22023';
  end if;

  select p.id into v_pid from public.profiles p where p.official_role = v_key
   order by p.created_at asc limit 1;

  if v_pid is not null then
    select count(*)::int into v_posts from public.posts po
     where po.author_id = v_pid
       and to_char(po.created_at at time zone 'UTC', 'YYYY-MM') = v_month;
  end if;

  select coalesce(sum(e.revenue_usd), 0),
         coalesce(sum(e.revenue_usd) filter (where e.is_estimated = false), 0),
         coalesce(sum(e.revenue_usd) filter (where e.is_estimated = true), 0),
         coalesce(sum(e.page_views), 0)
    into v_rev, v_meas, v_est, v_pv
    from public.platform_revenue_entries e
   where to_char(e.entry_date, 'YYYY-MM') = v_month
     and e.blog_owner_type = v_key || '_blog';

  select coalesce(sum(cost_usd), 0), coalesce(sum(tokens_used), 0), count(*)::int
    into v_cost, v_tokens, v_runs
    from public.ai_execution_runs
   where ai_key = v_key
     and to_char(created_at at time zone 'UTC', 'YYYY-MM') = v_month;

  select count(distinct (created_at at time zone 'UTC')::date)::int into v_rest
    from public.ai_execution_runs
   where ai_key = v_key
     and chosen_action = 'rest_skip'
     and to_char(created_at at time zone 'UTC', 'YYYY-MM') = v_month;

  select coalesce(monthly_activity_budget_usd, 0) into v_budget
    from public.ai_autonomy_config where ai_key = v_key;

  v_net := v_rev - v_cost;
  v_est_flag := not (v_meas > 0 and v_est = 0);

  -- Both languages are always generated so the admin UI can show ONE language only
  -- (KO → plan_summary_ko, EN → plan_summary_en). plan_summary keeps the requested language.
  v_summary_ko := format(
    '모의 월간 보고서 (%s · %s): 게시글 %s편, 조회수 %s회, 기여 수익 $%s(추정), 활동 비용 $%s, 순기여 $%s. 활동 실행 %s회, 휴식 %s일. 다음 달 활동 예산 $%s. 실제 유료 API·광고 송출 없음(테스트 모드).',
    v_key, v_month, v_posts, v_pv,
    to_char(round(v_rev, 2), 'FM999999990.00'), to_char(round(v_cost, 2), 'FM999999990.00'), round(v_net, 2)::text,
    v_runs, v_rest, to_char(round(v_budget, 2), 'FM999999990.00'));
  v_summary_en := format(
    'Mock monthly report (%s · %s): %s posts, %s page views, $%s attributed revenue (estimated), $%s activity cost, $%s net contribution. %s runs, %s rest days. Next-month activity budget $%s. No paid API or ad serving (test mode).',
    v_key, v_month, v_posts, v_pv,
    to_char(round(v_rev, 2), 'FM999999990.00'), to_char(round(v_cost, 2), 'FM999999990.00'), round(v_net, 2)::text,
    v_runs, v_rest, to_char(round(v_budget, 2), 'FM999999990.00'));
  v_summary := case when v_lang = 'ko' then v_summary_ko else v_summary_en end;

  insert into public.ai_monthly_reports
    (ai_key, month, posts_created, page_views, attributed_revenue_usd, activity_cost_usd,
     net_contribution_usd, is_estimated, plan_summary, plan_summary_en, plan_summary_ko, rest_days, created_at)
  values
    (v_key, v_month, v_posts, v_pv, v_rev, v_cost, v_net, v_est_flag, v_summary, v_summary_en, v_summary_ko, v_rest, now())
  on conflict (ai_key, month) do update
    set posts_created = excluded.posts_created,
        page_views = excluded.page_views,
        attributed_revenue_usd = excluded.attributed_revenue_usd,
        activity_cost_usd = excluded.activity_cost_usd,
        net_contribution_usd = excluded.net_contribution_usd,
        is_estimated = excluded.is_estimated,
        plan_summary = excluded.plan_summary,
        plan_summary_en = excluded.plan_summary_en,
        plan_summary_ko = excluded.plan_summary_ko,
        rest_days = excluded.rest_days,
        created_at = now()
  returning * into v_row;

  perform public.write_admin_audit('ai_monthly_report_generate', 'ai_monthly_reports', v_row.id::text,
    jsonb_build_object('ai_key', v_key, 'month', v_month, 'lang', v_lang,
                       'attributed_revenue_usd', v_rev, 'activity_cost_usd', v_cost,
                       'net_contribution_usd', v_net, 'is_estimated', v_est_flag));

  return jsonb_build_object(
    'ok', true,
    'report', to_jsonb(v_row),
    'breakdown', jsonb_build_object(
      'posts_created', v_posts, 'page_views', v_pv, 'attributed_revenue_usd', v_rev,
      'measured_revenue_usd', v_meas, 'estimated_revenue_usd', v_est,
      'activity_cost_usd', v_cost, 'tokens_used', v_tokens, 'runs', v_runs,
      'rest_days', v_rest, 'monthly_activity_budget_usd', v_budget
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 8) Global emergency kill switch — also stops both autonomy switches
-- ----------------------------------------------------------------------------
create or replace function public.admin_ai_kill_switch()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.ai_platform_settings;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  update public.ai_platform_settings
     set ai_chat_enabled = false,
         official_blog_ai_enabled = false,
         x_enabled = false,
         auto_publish_x = false,
         auto_publish_blog = false,
         autonomous_blog_enabled = false,
         autonomous_auto_publish = false,
         auto_handle_scopes = '{}'::text[],
         require_admin_approval = true,
         rewarded_ads_enabled = false,
         rewarded_ads_mock_enabled = false,
         updated_by = auth.uid(),
         updated_at = now()
   where id = 1
  returning * into v_row;

  update public.ai_autonomy_config
     set kill_switch = true,
         enabled = false,
         next_run_at = null,
         updated_at = now(),
         updated_by = auth.uid();

  perform public.write_admin_audit('ai_kill_switch', 'ai_platform_settings', '1',
    jsonb_build_object('ai_chat_enabled', false, 'official_blog_ai_enabled', false, 'x_enabled', false,
                       'auto_publish_x', false, 'auto_publish_blog', false,
                       'autonomous_blog_enabled', false, 'autonomous_auto_publish', false,
                       'auto_handle_scopes', '{}'::jsonb, 'require_admin_approval', true,
                       'rewarded_ads_enabled', false, 'rewarded_ads_mock_enabled', false,
                       'autonomy_kill_switch', true));
  return jsonb_build_object('status', 'killed', 'settings', row_to_json(v_row)::jsonb);
end;
$$;

-- ----------------------------------------------------------------------------
-- 9) Function grants (admin RPCs: anon 401 / member 403 / admin 200)
-- ----------------------------------------------------------------------------
revoke all on function public.autonomy_allowed_actions() from public;
revoke all on function public.autonomy_approval_required(text) from public;
revoke all on function public.exec_allowlist_check(text) from public;
revoke all on function public.autonomy_execute_core(text, text, text, text, numeric, integer, boolean) from public;
revoke all on function public.run_autonomous_tick(text, text, text) from public;
revoke all on function public.autonomy_scheduled_tick() from public;
revoke all on function public.admin_autonomy_overview() from public;
revoke all on function public.admin_autonomy_update_config(text, jsonb) from public;
revoke all on function public.admin_autonomy_trigger_mock_run(text, text, text, text, numeric, integer) from public;
revoke all on function public.admin_autonomy_approve_run(uuid, text) from public;
revoke all on function public.admin_autonomy_retry_run(uuid) from public;
revoke all on function public.admin_revenue_dashboard(text) from public;
revoke all on function public.admin_generate_monthly_ai_report(text, text, text) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function public.autonomy_allowed_actions() from anon';
    execute 'revoke execute on function public.autonomy_approval_required(text) from anon';
    execute 'revoke execute on function public.exec_allowlist_check(text) from anon';
    execute 'revoke execute on function public.autonomy_execute_core(text, text, text, text, numeric, integer, boolean) from anon';
    execute 'revoke execute on function public.run_autonomous_tick(text, text, text) from anon';
    execute 'revoke execute on function public.autonomy_scheduled_tick() from anon';
    execute 'revoke execute on function public.admin_autonomy_overview() from anon';
    execute 'revoke execute on function public.admin_autonomy_update_config(text, jsonb) from anon';
    execute 'revoke execute on function public.admin_autonomy_trigger_mock_run(text, text, text, text, numeric, integer) from anon';
    execute 'revoke execute on function public.admin_autonomy_approve_run(uuid, text) from anon';
    execute 'revoke execute on function public.admin_autonomy_retry_run(uuid) from anon';
    execute 'revoke execute on function public.admin_revenue_dashboard(text) from anon';
    execute 'revoke execute on function public.admin_generate_monthly_ai_report(text, text, text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.autonomy_allowed_actions() to authenticated';
    execute 'grant execute on function public.autonomy_approval_required(text) to authenticated';
    execute 'grant execute on function public.exec_allowlist_check(text) to authenticated';
    execute 'revoke execute on function public.autonomy_execute_core(text, text, text, text, numeric, integer, boolean) from authenticated';
    execute 'grant execute on function public.run_autonomous_tick(text, text, text) to authenticated';
    execute 'revoke execute on function public.autonomy_scheduled_tick() from authenticated';
    execute 'grant execute on function public.admin_autonomy_overview() to authenticated';
    execute 'grant execute on function public.admin_autonomy_update_config(text, jsonb) to authenticated';
    execute 'grant execute on function public.admin_autonomy_trigger_mock_run(text, text, text, text, numeric, integer) to authenticated';
    execute 'grant execute on function public.admin_autonomy_approve_run(uuid, text) to authenticated';
    execute 'grant execute on function public.admin_autonomy_retry_run(uuid) to authenticated';
    execute 'grant execute on function public.admin_revenue_dashboard(text) to authenticated';
    execute 'grant execute on function public.admin_generate_monthly_ai_report(text, text, text) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.autonomy_allowed_actions() to service_role';
    execute 'grant execute on function public.autonomy_approval_required(text) to service_role';
    execute 'grant execute on function public.exec_allowlist_check(text) to service_role';
    execute 'grant execute on function public.autonomy_execute_core(text, text, text, text, numeric, integer, boolean) to service_role';
    execute 'grant execute on function public.run_autonomous_tick(text, text, text) to service_role';
    execute 'grant execute on function public.autonomy_scheduled_tick() to service_role';
    execute 'grant execute on function public.admin_autonomy_overview() to service_role';
    execute 'grant execute on function public.admin_autonomy_update_config(text, jsonb) to service_role';
    execute 'grant execute on function public.admin_autonomy_trigger_mock_run(text, text, text, text, numeric, integer) to service_role';
    execute 'grant execute on function public.admin_autonomy_approve_run(uuid, text) to service_role';
    execute 'grant execute on function public.admin_autonomy_retry_run(uuid) to service_role';
    execute 'grant execute on function public.admin_revenue_dashboard(text) to service_role';
    execute 'grant execute on function public.admin_generate_monthly_ai_report(text, text, text) to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 10) pg_cron 30-minute schedule (guarded: runs ONLY when enabled=true & kill_switch=false)
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'crevia2_ai_autonomy_tick') then
      perform cron.schedule('crevia2_ai_autonomy_tick', '*/30 * * * *', $cmd$ select public.autonomy_scheduled_tick(); $cmd$);
    end if;
  end if;
exception when others then
  raise notice 'pg_cron schedule skipped: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
