-- ============================================================================
-- Crevia 2.0 — 015 AI rewarded ad usage recovery (MOCK rewarded ad test mode)
--              + banner ad slot key `post_side_sticky` (300×600 desktop rail)
-- ----------------------------------------------------------------------------
-- Created 2026-12-31 for the live project crevia-2 (aroxciycjiqyzdgbndr).
--
-- ABSOLUTE RULES honoured here:
--   · Mock rewarded ad ONLY. Real ad serving (Google Ad Manager etc.) stays OFF
--     (`rewarded_ads_enabled = false`) until a separate approval. The mock test
--     player is a separate switch (`rewarded_ads_mock_enabled = true`).
--   · NO paid subscription / payment feature is added.
--   · Completely SEPARATE from the normal banner ads (platform_settings.ads_* /
--     ad_slots / public_ad_settings are not touched except adding a slot key).
--   · Existing objects preserved: »crevibot / »guardian / »gaejak(admin),
--     migrations 000~014, crevibot_kb_revisions history (append-only trigger),
--     admin_ai_kill_switch, cost caps. Crevia 1.0 is NOT touched.
--   · Extra cost $0 — no external API is called anywhere.
--
-- What it does (idempotent — safe to re-run):
--   1) ai_platform_settings: rewarded_ads_enabled (false), rewarded_ads_mock_enabled
--      (true), rewarded_ad_provider ('mock'|'gam'|'none' = 'mock'),
--      rewarded_ad_unit_path (NULL), rewarded_ad_recovery_pct (50, 10..100),
--      rewarded_ad_daily_max (1, 0..5).
--   2) New table ai_rewarded_ad_grants (server-side anti-abuse ledger):
--        UNIQUE(user_id, usage_date, grant_seq) + UNIQUE(idempotency_key).
--        UTC usage_date → unused recovery never carries over to the next day.
--        RLS on. anon: no privilege (401). Members: SELECT own rows only.
--        Writes happen ONLY through SECURITY DEFINER RPCs.
--   3) New table ai_rewarded_ad_sessions (one-time server-issued nonce keys).
--        RLS on, no client grants at all (RPC-only).
--   4) RPCs:
--        get_my_ai_usage_with_recovery()  — combined CreviBot + Guardian member
--                                           pool (category member_chat /
--                                           guardian_chat / guardian_member_chat),
--                                           base + today's bonus, grants used/max,
--                                           can_watch_ad, resets_at_utc.
--        start_rewarded_ad_session()      — server-issued one-time idempotency_key,
--                                           pre-checks limit / kill-switch / cost cap.
--        claim_rewarded_ad_recovery(key, outcome, provider) — only 'earned' grants
--                                           floor(base * pct / 100) tokens;
--                                           'closed_early' → status aborted (0 tokens);
--                                           'no_fill' → 0 tokens; duplicate key /
--                                           over daily max → rejected_duplicate /
--                                           limit_reached (0 tokens, never double-paid).
--        admin_rewarded_ad_overview()     — is_admin() only: settings, recent grants,
--                                           7-day series, estimated ad revenue vs
--                                           AI API cost (both $0.00 now), cost cap.
--        admin_rewarded_ad_update_settings(jsonb) — is_admin() only, audited.
--   5) admin_ai_kill_switch() — also switches rewarded ads OFF (real + mock).
--   6) ai_usage_json() + crevibot_chat() — the live chat limit now includes today's
--      granted bonus and the shared member pool, so a granted recovery really
--      extends the daily limit when live chat is switched on later.
--   7) crevibot_kb: EN/KO pair `rewarded-ad-recovery` (append-only; revisions kept).
--   8) ad_slots: add key `post_side_sticky` (300×600 desktop sticky rail) to the
--      slot key check + insert the slot row (idempotent, is_enabled = true).
--      Existing slots (home_feed / blog_list / post_bottom / desktop_sidebar) are
--      kept untouched in the table; the frontend only renders the allowed surfaces.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) ai_platform_settings — rewarded ad columns (banner ads NOT touched)
-- ----------------------------------------------------------------------------
alter table public.ai_platform_settings add column if not exists rewarded_ads_enabled       boolean not null default false;
alter table public.ai_platform_settings add column if not exists rewarded_ads_mock_enabled  boolean not null default true;
alter table public.ai_platform_settings add column if not exists rewarded_ad_provider       text    not null default 'mock';
alter table public.ai_platform_settings add column if not exists rewarded_ad_unit_path      text;
alter table public.ai_platform_settings add column if not exists rewarded_ad_recovery_pct   integer not null default 50;
alter table public.ai_platform_settings add column if not exists rewarded_ad_daily_max      integer not null default 1;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ai_platform_settings_rewarded_ad_provider_check') then
    alter table public.ai_platform_settings
      add constraint ai_platform_settings_rewarded_ad_provider_check
      check (rewarded_ad_provider in ('mock', 'gam', 'none'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ai_platform_settings_rewarded_ad_recovery_pct_check') then
    alter table public.ai_platform_settings
      add constraint ai_platform_settings_rewarded_ad_recovery_pct_check
      check (rewarded_ad_recovery_pct between 10 and 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ai_platform_settings_rewarded_ad_daily_max_check') then
    alter table public.ai_platform_settings
      add constraint ai_platform_settings_rewarded_ad_daily_max_check
      check (rewarded_ad_daily_max between 0 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ai_platform_settings_rewarded_ad_unit_path_check') then
    alter table public.ai_platform_settings
      add constraint ai_platform_settings_rewarded_ad_unit_path_check
      check (rewarded_ad_unit_path is null or char_length(rewarded_ad_unit_path) <= 200);
  end if;
end $$;

comment on column public.ai_platform_settings.rewarded_ads_enabled is
  'Real rewarded ad serving (Google Ad Manager etc.). OFF (false) until separate approval — mock testing is controlled by rewarded_ads_mock_enabled.';
comment on column public.ai_platform_settings.rewarded_ads_mock_enabled is
  'Allows the built-in Mock Rewarded Ad player for testing (honest "$0 · no real ad"). Separate from rewarded_ads_enabled and from banner ads.';
comment on column public.ai_platform_settings.rewarded_ad_provider is
  'mock | gam | none — future Google Ad Manager rewarded web ad integration slot.';
comment on column public.ai_platform_settings.rewarded_ad_unit_path is
  'Google Ad Manager rewarded ad unit path (reserved, NULL until GAM is approved).';
comment on column public.ai_platform_settings.rewarded_ad_recovery_pct is
  'Percent of the base daily member token limit restored per earned rewarded ad (10..100, default 50).';
comment on column public.ai_platform_settings.rewarded_ad_daily_max is
  'Max granted rewarded recoveries per member per UTC day (0..5, default 1).';

-- ----------------------------------------------------------------------------
-- 2) ai_rewarded_ad_grants — anti-abuse ledger (UNIQUE user/date/seq + idempotency)
--    + ai_rewarded_ad_sessions — server-issued one-time keys
-- ----------------------------------------------------------------------------
create table if not exists public.ai_rewarded_ad_grants (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references auth.users(id) on delete cascade,
  usage_date              date not null default ((now() at time zone 'UTC')::date),
  grant_seq               integer not null,
  tokens_granted          integer not null default 0,
  recovery_pct            integer not null default 0,
  idempotency_key         text not null,
  provider                text not null default 'mock',
  status                  text not null,
  device_hint             text,
  estimated_revenue_usd   numeric(12,6) not null default 0,
  created_at              timestamptz not null default now(),
  constraint ai_rewarded_ad_grants_status_check
    check (status in ('granted', 'aborted', 'no_fill', 'rejected_duplicate', 'limit_reached')),
  constraint ai_rewarded_ad_grants_provider_check
    check (provider in ('mock', 'gam')),
  constraint ai_rewarded_ad_grants_tokens_check
    check (tokens_granted >= 0),
  constraint ai_rewarded_ad_grants_pct_check
    check (recovery_pct between 0 and 100),
  constraint ai_rewarded_ad_grants_user_date_seq_key
    unique (user_id, usage_date, grant_seq),
  constraint ai_rewarded_ad_grants_idempotency_key_key
    unique (idempotency_key),
  constraint ai_rewarded_ad_grants_revenue_check
    check (estimated_revenue_usd >= 0)
);

create index if not exists ai_rewarded_ad_grants_user_date_idx
  on public.ai_rewarded_ad_grants (user_id, usage_date desc);
create index if not exists ai_rewarded_ad_grants_created_idx
  on public.ai_rewarded_ad_grants (created_at desc);
create index if not exists ai_rewarded_ad_grants_date_status_idx
  on public.ai_rewarded_ad_grants (usage_date, status);

comment on table public.ai_rewarded_ad_grants is
  'Rewarded ad recovery ledger. UNIQUE(user_id, usage_date, grant_seq) + UNIQUE(idempotency_key) stop duplicate rewards, refresh abuse and multi-device abuse at the DB level. usage_date is UTC — unused recovery never carries over. Writes only via SECURITY DEFINER RPCs.';

alter table public.ai_rewarded_ad_grants enable row level security;

drop policy if exists ai_rewarded_ad_grants_select_own on public.ai_rewarded_ad_grants;
create policy ai_rewarded_ad_grants_select_own on public.ai_rewarded_ad_grants
  for select to authenticated using (user_id = auth.uid());

drop policy if exists ai_rewarded_ad_grants_admin_select on public.ai_rewarded_ad_grants;
create policy ai_rewarded_ad_grants_admin_select on public.ai_rewarded_ad_grants
  for select to authenticated using (public.is_admin());

revoke all on table public.ai_rewarded_ad_grants from public, anon, authenticated;
grant select on table public.ai_rewarded_ad_grants to authenticated;
grant all on table public.ai_rewarded_ad_grants to service_role;

create table if not exists public.ai_rewarded_ad_sessions (
  idempotency_key text primary key,
  user_id         uuid not null references auth.users(id) on delete cascade,
  usage_date      date not null default ((now() at time zone 'UTC')::date),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  used_at         timestamptz,
  outcome         text,
  constraint ai_rewarded_ad_sessions_outcome_check
    check (outcome is null or outcome in ('earned', 'closed_early', 'no_fill', 'expired'))
);

create index if not exists ai_rewarded_ad_sessions_user_date_idx
  on public.ai_rewarded_ad_sessions (user_id, usage_date);
create index if not exists ai_rewarded_ad_sessions_expires_idx
  on public.ai_rewarded_ad_sessions (expires_at);

comment on table public.ai_rewarded_ad_sessions is
  'One-time server-issued idempotency keys for rewarded ad sessions (10 min TTL, single use). RPC-only: no anon/authenticated grants, RLS enabled with no policy.';

alter table public.ai_rewarded_ad_sessions enable row level security;
revoke all on table public.ai_rewarded_ad_sessions from public, anon, authenticated;
grant all on table public.ai_rewarded_ad_sessions to service_role;

-- ----------------------------------------------------------------------------
-- 3) Usage state helper + member RPCs
-- ----------------------------------------------------------------------------

-- Internal helper: combined member usage state for CreviBot + Guardian (shared pool).
create or replace function public.ai_rewarded_usage_state(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_s public.ai_platform_settings;
  v_today date := (now() at time zone 'UTC')::date;
  v_used bigint;
  v_req integer;
  v_base integer;
  v_bonus bigint;
  v_eff bigint;
  v_pct numeric;
  v_warn text;
  v_reset timestamptz;
  v_grants_used integer;
  v_grants_max integer;
  v_recovery_pct integer;
  v_next integer;
  v_real boolean;
  v_mock boolean;
  v_avail boolean;
  v_cap jsonb;
  v_cap_blocked boolean;
  v_can boolean;
begin
  select * into v_s from public.ai_platform_settings where id = 1;

  v_base := greatest(coalesce(v_s.member_daily_tokens, 20000), 0);

  -- Shared member pool: CreviBot (member_chat) + Guardian member chat categories.
  select coalesce(sum(tokens_in + tokens_out), 0), coalesce(sum(requests), 0)::int
    into v_used, v_req
    from public.ai_usage_daily
   where user_id = p_uid
     and usage_date = v_today
     and category in ('member_chat', 'guardian_chat', 'guardian_member_chat');

  -- Only TODAY's UTC granted bonus counts — unused recovery never carries over.
  select coalesce(sum(tokens_granted), 0)::bigint
    into v_bonus
    from public.ai_rewarded_ad_grants
   where user_id = p_uid and usage_date = v_today and status = 'granted';

  v_eff := v_base::bigint + v_bonus;

  v_recovery_pct := greatest(10, least(100, coalesce(v_s.rewarded_ad_recovery_pct, 50)));
  v_grants_max := greatest(0, least(5, coalesce(v_s.rewarded_ad_daily_max, 1)));

  select count(*)::int into v_grants_used
    from public.ai_rewarded_ad_grants
   where user_id = p_uid and usage_date = v_today and status = 'granted';

  -- Real serving requires the approved GAM config; mock test mode is a separate switch.
  v_real := coalesce(v_s.rewarded_ads_enabled, false)
            and coalesce(v_s.rewarded_ad_provider, 'none') = 'gam'
            and nullif(btrim(coalesce(v_s.rewarded_ad_unit_path, '')), '') is not null;
  v_mock := coalesce(v_s.rewarded_ads_mock_enabled, true) and not v_real;
  v_avail := v_real or v_mock;

  v_cap := public.ai_cost_cap_state();
  v_cap_blocked := coalesce((v_cap->>'blocked')::boolean, false);

  v_can := v_avail and not v_cap_blocked and v_base > 0 and v_grants_used < v_grants_max;
  v_next := floor(v_base::numeric * v_recovery_pct / 100.0)::int;

  v_pct := case when v_eff <= 0 then 100 else round((v_used::numeric / v_eff::numeric) * 100, 1) end;
  v_reset := (date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC';
  v_warn := case when v_pct >= 100 then '100' when v_pct >= 90 then '90' when v_pct >= 80 then '80' else null end;

  return jsonb_build_object(
    'category', 'member_chat',
    'used_tokens', v_used,
    'limit_tokens', v_eff,
    'remaining', greatest(v_eff - v_used, 0),
    'percent', v_pct,
    'requests', v_req,
    'warning', v_warn,
    'base_daily_limit', v_base,
    'bonus_tokens_today', v_bonus,
    'effective_daily_limit', v_eff,
    'tokens_used_today', v_used,
    'remaining_tokens', greatest(v_eff - v_used, 0),
    'recovery_pct', v_recovery_pct,
    'next_grant_tokens', v_next,
    'grants_used_today', v_grants_used,
    'grants_max_today', v_grants_max,
    'grants_remaining_today', greatest(v_grants_max - v_grants_used, 0),
    'can_watch_ad', v_can,
    'rewarded_ads_enabled', coalesce(v_s.rewarded_ads_enabled, false),
    'rewarded_ads_mock_enabled', coalesce(v_s.rewarded_ads_mock_enabled, true),
    'rewarded_ad_provider', coalesce(v_s.rewarded_ad_provider, 'mock'),
    'mock_mode', v_mock,
    'rewarded_ads_available', v_avail,
    'cost_cap_blocked', v_cap_blocked,
    'usage_date_utc', to_char(v_today, 'YYYY-MM-DD'),
    'resets_at_utc', to_char(v_reset at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'resets_at_local_display', to_char(v_reset at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'is_test_mode', coalesce(v_s.test_mode, true),
    'api_connected', coalesce(v_s.api_connected, false),
    'ai_chat_enabled', coalesce(v_s.ai_chat_enabled, false),
    'model', coalesce(v_s.model, 'test-model')
  );
end;
$$;

revoke all on function public.ai_rewarded_usage_state(uuid) from public, anon, authenticated;

-- Public (signed-in member) usage RPC with recovery fields.
create or replace function public.get_my_ai_usage_with_recovery()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return jsonb_build_object(
      'signed_in', false, 'used_tokens', 0, 'limit_tokens', 20000, 'percent', 0, 'remaining', 20000,
      'requests', 0, 'warning', null, 'base_daily_limit', 20000, 'bonus_tokens_today', 0,
      'effective_daily_limit', 20000, 'tokens_used_today', 0, 'remaining_tokens', 20000,
      'recovery_pct', 50, 'next_grant_tokens', 10000, 'grants_used_today', 0, 'grants_max_today', 1,
      'grants_remaining_today', 1, 'can_watch_ad', false, 'rewarded_ads_enabled', false,
      'rewarded_ads_mock_enabled', true, 'rewarded_ad_provider', 'mock', 'mock_mode', true,
      'rewarded_ads_available', true, 'cost_cap_blocked', false,
      'is_test_mode', true, 'ai_chat_enabled', false, 'api_connected', false, 'model', 'test-model'
    );
  end if;
  return public.ai_rewarded_usage_state(v_uid) || jsonb_build_object('signed_in', true);
end;
$$;

revoke all on function public.get_my_ai_usage_with_recovery() from public, anon;
grant execute on function public.get_my_ai_usage_with_recovery() to authenticated, service_role;

-- Issue a one-time server nonce for a rewarded ad session (pre-checks limit/cap).
create or replace function public.start_rewarded_ad_session()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_s public.ai_platform_settings;
  v_today date := (now() at time zone 'UTC')::date;
  v_granted integer;
  v_attempts integer;
  v_real boolean;
  v_mock boolean;
  v_avail boolean;
  v_cap jsonb;
  v_row public.ai_rewarded_ad_sessions;
  v_key text;
  v_exp timestamptz;
  v_max integer;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.status = 'active') then
    return jsonb_build_object('status', 'not_active');
  end if;

  select * into v_s from public.ai_platform_settings where id = 1;

  v_real := coalesce(v_s.rewarded_ads_enabled, false)
            and coalesce(v_s.rewarded_ad_provider, 'none') = 'gam'
            and nullif(btrim(coalesce(v_s.rewarded_ad_unit_path, '')), '') is not null;
  v_mock := coalesce(v_s.rewarded_ads_mock_enabled, true) and not v_real;
  v_avail := v_real or v_mock;
  if not v_avail then
    return jsonb_build_object('status', 'disabled', 'reason', 'rewarded_ads_unavailable');
  end if;

  v_cap := public.ai_cost_cap_state();
  if coalesce((v_cap->>'blocked')::boolean, false) then
    return jsonb_build_object('status', 'cost_cap_reached', 'cap', v_cap);
  end if;
  if coalesce(v_s.member_daily_tokens, 0) <= 0 then
    return jsonb_build_object('status', 'disabled', 'reason', 'no_daily_limit');
  end if;

  -- Housekeeping: drop session keys that expired more than a day ago.
  delete from public.ai_rewarded_ad_sessions where user_id = v_uid and expires_at < now() - interval '1 day';

  select count(*) filter (where status = 'granted')::int, count(*)::int
    into v_granted, v_attempts
    from public.ai_rewarded_ad_grants
   where user_id = v_uid and usage_date = v_today;

  v_max := greatest(0, least(5, coalesce(v_s.rewarded_ad_daily_max, 1)));
  if v_max <= 0 or v_granted >= v_max then
    return jsonb_build_object('status', 'limit_reached', 'reason', 'daily_max',
      'grants_used_today', v_granted, 'grants_max_today', v_max,
      'usage', public.ai_rewarded_usage_state(v_uid));
  end if;
  if v_attempts >= 12 then
    return jsonb_build_object('status', 'limit_reached', 'reason', 'too_many_attempts',
      'grants_used_today', v_granted, 'grants_max_today', v_max,
      'usage', public.ai_rewarded_usage_state(v_uid));
  end if;

  -- Reuse a still-valid unused server key for today (one active nonce per member).
  select * into v_row
    from public.ai_rewarded_ad_sessions
   where user_id = v_uid and usage_date = v_today and used_at is null and expires_at > now()
   order by created_at desc limit 1;
  if found then
    v_key := v_row.idempotency_key;
    v_exp := v_row.expires_at;
  else
    v_key := 'rad_' || gen_random_uuid()::text;
    v_exp := now() + interval '10 minutes';
    insert into public.ai_rewarded_ad_sessions (idempotency_key, user_id, usage_date, expires_at)
    values (v_key, v_uid, v_today, v_exp);
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'idempotency_key', v_key,
    'expires_at', v_exp,
    'mock_mode', v_mock,
    'provider', case when v_mock then 'mock' else 'gam' end,
    'recovery_pct', greatest(10, least(100, coalesce(v_s.rewarded_ad_recovery_pct, 50))),
    'next_grant_tokens', floor(greatest(coalesce(v_s.member_daily_tokens, 20000), 0)::numeric
                               * greatest(10, least(100, coalesce(v_s.rewarded_ad_recovery_pct, 50))) / 100.0)::int,
    'usage', public.ai_rewarded_usage_state(v_uid)
  );
end;
$$;

revoke all on function public.start_rewarded_ad_session() from public, anon;
grant execute on function public.start_rewarded_ad_session() to authenticated, service_role;

-- Claim the outcome of a rewarded ad session. Only 'earned' grants tokens.
create or replace function public.claim_rewarded_ad_recovery(
  p_idempotency_key text,
  p_outcome text,
  p_provider text default 'mock'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_s public.ai_platform_settings;
  v_today date := (now() at time zone 'UTC')::date;
  v_outcome text := lower(btrim(coalesce(p_outcome, '')));
  v_provider text;
  v_key text := btrim(coalesce(p_idempotency_key, ''));
  v_sess public.ai_rewarded_ad_sessions;
  v_status text;
  v_seq integer;
  v_total integer;
  v_granted integer;
  v_base integer;
  v_pct integer;
  v_tokens integer;
  v_max integer;
  v_device text;
  v_ua text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.status = 'active') then
    return jsonb_build_object('status', 'not_active', 'tokens_granted', 0);
  end if;
  if v_outcome not in ('earned', 'closed_early', 'no_fill') then
    raise exception 'invalid_outcome' using errcode = 'P0001';
  end if;
  if char_length(v_key) < 8 then
    return jsonb_build_object('status', 'rejected_duplicate', 'reason', 'invalid_key', 'tokens_granted', 0,
      'usage', public.ai_rewarded_usage_state(v_uid));
  end if;
  v_provider := case when lower(coalesce(p_provider, 'mock')) in ('mock', 'gam') then lower(p_provider) else 'mock' end;

  -- Device hint only: a short hash of the user agent, never the raw string or IP.
  v_ua := coalesce(current_setting('request.headers', true)::jsonb ->> 'user-agent', '');
  v_device := case when v_ua = '' then null else 'ua:' || left(md5(v_ua), 12) end;

  -- Lock the server-issued session row → a key can be claimed exactly once.
  select * into v_sess
    from public.ai_rewarded_ad_sessions
   where idempotency_key = v_key
   for update;
  if not found or v_sess.user_id <> v_uid then
    return jsonb_build_object('status', 'rejected_duplicate', 'reason', 'unknown_session', 'tokens_granted', 0,
      'usage', public.ai_rewarded_usage_state(v_uid));
  end if;
  if v_sess.used_at is not null then
    return jsonb_build_object('status', 'rejected_duplicate', 'reason', 'already_processed', 'tokens_granted', 0,
      'usage', public.ai_rewarded_usage_state(v_uid));
  end if;
  if v_sess.usage_date <> v_today or v_sess.expires_at < now() then
    update public.ai_rewarded_ad_sessions set used_at = now(), outcome = 'expired'
     where idempotency_key = v_key and used_at is null;
    return jsonb_build_object('status', 'rejected_duplicate', 'reason', 'expired', 'tokens_granted', 0,
      'usage', public.ai_rewarded_usage_state(v_uid));
  end if;

  -- Serialise all claims for this member + UTC day (refresh / multi-device races).
  perform pg_advisory_xact_lock(hashtext('ai_rewarded_ad:' || v_uid::text || ':' || v_today::text));

  select * into v_s from public.ai_platform_settings where id = 1;
  v_pct := greatest(10, least(100, coalesce(v_s.rewarded_ad_recovery_pct, 50)));
  v_base := greatest(coalesce(v_s.member_daily_tokens, 20000), 0);
  v_max := greatest(0, least(5, coalesce(v_s.rewarded_ad_daily_max, 1)));

  select count(*) filter (where status = 'granted')::int, count(*)::int
    into v_granted, v_total
    from public.ai_rewarded_ad_grants
   where user_id = v_uid and usage_date = v_today;
  v_seq := v_total + 1;

  -- Not earned → 0 tokens, audit row only.
  if v_outcome <> 'earned' then
    v_status := case when v_outcome = 'no_fill' then 'no_fill' else 'aborted' end;
    begin
      insert into public.ai_rewarded_ad_grants
        (user_id, usage_date, grant_seq, tokens_granted, recovery_pct, idempotency_key, provider, status, device_hint, estimated_revenue_usd)
      values
        (v_uid, v_today, v_seq, 0, v_pct, v_key, v_provider, v_status, v_device, 0);
    exception when unique_violation then
      null; -- a concurrent claim on the same key already won — never double-count
    end;
    update public.ai_rewarded_ad_sessions set used_at = now(), outcome = v_outcome
     where idempotency_key = v_key and used_at is null;
    return jsonb_build_object('status', v_status, 'tokens_granted', 0, 'recovery_pct', v_pct,
      'message', case when v_outcome = 'no_fill' then 'no_fill' else 'closed_early' end,
      'usage', public.ai_rewarded_usage_state(v_uid));
  end if;

  -- Earned but daily max already reached → refuse (never double-pay).
  if v_max <= 0 or v_granted >= v_max then
    begin
      insert into public.ai_rewarded_ad_grants
        (user_id, usage_date, grant_seq, tokens_granted, recovery_pct, idempotency_key, provider, status, device_hint, estimated_revenue_usd)
      values
        (v_uid, v_today, v_seq, 0, v_pct, v_key, v_provider, 'limit_reached', v_device, 0);
    exception when unique_violation then
      null;
    end;
    update public.ai_rewarded_ad_sessions set used_at = now(), outcome = 'earned'
     where idempotency_key = v_key and used_at is null;
    return jsonb_build_object('status', 'limit_reached', 'tokens_granted', 0, 'recovery_pct', v_pct,
      'usage', public.ai_rewarded_usage_state(v_uid));
  end if;

  v_tokens := floor(v_base::numeric * v_pct / 100.0)::int;
  if v_tokens <= 0 then
    return jsonb_build_object('status', 'disabled', 'reason', 'no_daily_limit', 'tokens_granted', 0,
      'usage', public.ai_rewarded_usage_state(v_uid));
  end if;

  begin
    insert into public.ai_rewarded_ad_grants
      (user_id, usage_date, grant_seq, tokens_granted, recovery_pct, idempotency_key, provider, status, device_hint, estimated_revenue_usd)
    values
      (v_uid, v_today, v_seq, v_tokens, v_pct, v_key, v_provider, 'granted', v_device, 0);
  exception when unique_violation then
    return jsonb_build_object('status', 'rejected_duplicate', 'reason', 'unique_conflict', 'tokens_granted', 0,
      'usage', public.ai_rewarded_usage_state(v_uid));
  end;

  update public.ai_rewarded_ad_sessions set used_at = now(), outcome = 'earned'
   where idempotency_key = v_key and used_at is null;

  return jsonb_build_object(
    'status', 'granted',
    'tokens_granted', v_tokens,
    'recovery_pct', v_pct,
    'grant_seq', v_seq,
    'provider', v_provider,
    'estimated_revenue_usd', 0,
    'mock_mode', (v_provider = 'mock'),
    'usage', public.ai_rewarded_usage_state(v_uid)
  );
end;
$$;

revoke all on function public.claim_rewarded_ad_recovery(text, text, text) from public, anon;
grant execute on function public.claim_rewarded_ad_recovery(text, text, text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4) Admin RPCs (is_admin() gate → 42501 = 403 for everyone else)
-- ----------------------------------------------------------------------------
create or replace function public.admin_rewarded_ad_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_s public.ai_platform_settings;
  v_today date := (now() at time zone 'UTC')::date;
  v_grants jsonb;
  v_daily jsonb;
  v_status_counts jsonb;
  v_stats jsonb;
  v_cost_today numeric;
  v_cost_month numeric;
  v_rev_today numeric;
  v_rev_month numeric;
  v_rev_total numeric;
  v_cap jsonb;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into v_s from public.ai_platform_settings where id = 1;
  v_cap := public.ai_cost_cap_state();

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', g.id, 'user_id', g.user_id, 'handle', p.handle, 'display_name', p.display_name,
           'usage_date', g.usage_date, 'grant_seq', g.grant_seq, 'tokens_granted', g.tokens_granted,
           'recovery_pct', g.recovery_pct, 'idempotency_key', left(g.idempotency_key, 14) || '…',
           'provider', g.provider, 'status', g.status, 'device_hint', g.device_hint,
           'estimated_revenue_usd', g.estimated_revenue_usd, 'created_at', g.created_at)
         order by g.created_at desc), '[]'::jsonb)
    into v_grants
    from (select * from public.ai_rewarded_ad_grants order by created_at desc limit 50) g
    left join public.profiles p on p.id = g.user_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'usage_date', d.day, 'granted', d.granted, 'tokens_granted', d.tokens,
           'revenue_usd', d.revenue, 'attempts', d.attempts) order by d.day), '[]'::jsonb)
    into v_daily
    from (
      select s.day,
             count(g.id) filter (where g.status = 'granted')::int as granted,
             coalesce(sum(g.tokens_granted) filter (where g.status = 'granted'), 0)::bigint as tokens,
             coalesce(sum(g.estimated_revenue_usd) filter (where g.status = 'granted'), 0) as revenue,
             count(g.id)::int as attempts
        from generate_series(v_today - 6, v_today, interval '1 day') as s(day)
        left join public.ai_rewarded_ad_grants g on g.usage_date = s.day::date
       group by s.day
    ) d;

  select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
    into v_status_counts
    from (select status, count(*)::int as n from public.ai_rewarded_ad_grants
           where usage_date = v_today group by status) x;

  select coalesce(sum(estimated_cost_usd), 0) into v_cost_today
    from public.ai_usage_events
   where (created_at at time zone 'UTC')::date = v_today;
  select coalesce(sum(estimated_cost_usd), 0) into v_cost_month
    from public.ai_usage_events
   where date_trunc('month', created_at at time zone 'UTC') = date_trunc('month', now() at time zone 'UTC');

  select coalesce(sum(estimated_revenue_usd) filter (where usage_date = v_today and status = 'granted'), 0),
         coalesce(sum(estimated_revenue_usd) filter (where date_trunc('month', usage_date) = date_trunc('month', v_today) and status = 'granted'), 0),
         coalesce(sum(estimated_revenue_usd) filter (where status = 'granted'), 0)
    into v_rev_today, v_rev_month, v_rev_total
    from public.ai_rewarded_ad_grants;

  select jsonb_build_object(
    'grants_today', (select count(*)::int from public.ai_rewarded_ad_grants where usage_date = v_today and status = 'granted'),
    'grants_total', (select count(*)::int from public.ai_rewarded_ad_grants where status = 'granted'),
    'tokens_granted_today', (select coalesce(sum(tokens_granted), 0)::bigint from public.ai_rewarded_ad_grants where usage_date = v_today and status = 'granted'),
    'tokens_granted_total', (select coalesce(sum(tokens_granted), 0)::bigint from public.ai_rewarded_ad_grants where status = 'granted'),
    'members_today', (select count(distinct user_id)::int from public.ai_rewarded_ad_grants where usage_date = v_today and status = 'granted'),
    'members_total', (select count(distinct user_id)::int from public.ai_rewarded_ad_grants where status = 'granted'),
    'attempts_today', (select count(*)::int from public.ai_rewarded_ad_grants where usage_date = v_today),
    'aborted_today', (select count(*)::int from public.ai_rewarded_ad_grants where usage_date = v_today and status = 'aborted'),
    'no_fill_today', (select count(*)::int from public.ai_rewarded_ad_grants where usage_date = v_today and status = 'no_fill'),
    'rejected_today', (select count(*)::int from public.ai_rewarded_ad_grants where usage_date = v_today and status = 'rejected_duplicate'),
    'limit_reached_today', (select count(*)::int from public.ai_rewarded_ad_grants where usage_date = v_today and status = 'limit_reached')
  ) into v_stats;

  return jsonb_build_object(
    'today_date_utc', v_today,
    'settings', jsonb_build_object(
      'rewarded_ads_enabled', coalesce(v_s.rewarded_ads_enabled, false),
      'rewarded_ads_mock_enabled', coalesce(v_s.rewarded_ads_mock_enabled, true),
      'rewarded_ad_provider', coalesce(v_s.rewarded_ad_provider, 'mock'),
      'rewarded_ad_unit_path', v_s.rewarded_ad_unit_path,
      'rewarded_ad_recovery_pct', coalesce(v_s.rewarded_ad_recovery_pct, 50),
      'rewarded_ad_daily_max', coalesce(v_s.rewarded_ad_daily_max, 1),
      'member_daily_tokens', coalesce(v_s.member_daily_tokens, 20000),
      'guardian_daily_tokens', coalesce(v_s.guardian_daily_tokens, 20000),
      'ai_chat_enabled', coalesce(v_s.ai_chat_enabled, false),
      'test_mode', coalesce(v_s.test_mode, true),
      'service_daily_cost_cap_usd', v_s.service_daily_cost_cap_usd,
      'service_monthly_cost_cap_usd', v_s.service_monthly_cost_cap_usd,
      'next_grant_tokens', floor(greatest(coalesce(v_s.member_daily_tokens, 20000), 0)::numeric
                                 * greatest(10, least(100, coalesce(v_s.rewarded_ad_recovery_pct, 50))) / 100.0)::int
    ),
    'stats', v_stats,
    'status_counts_today', v_status_counts,
    'recent_grants', v_grants,
    'daily_7d', v_daily,
    'economics', jsonb_build_object(
      'estimated_ad_revenue_today_usd', round(v_rev_today, 6),
      'estimated_ad_revenue_month_usd', round(v_rev_month, 6),
      'estimated_ad_revenue_total_usd', round(v_rev_total, 6),
      'ai_api_cost_today_usd', round(v_cost_today, 6),
      'ai_api_cost_month_usd', round(v_cost_month, 6),
      'net_today_usd', round(v_rev_today - v_cost_today, 6),
      'net_month_usd', round(v_rev_month - v_cost_month, 6),
      'note', 'Mock rewarded ads earn $0.00 (no network ad is served) and test-mode AI costs $0.00 — both stay $0.00 until real ads / paid AI are approved.'
    ),
    'cost_cap', v_cap
  );
end;
$$;

revoke all on function public.admin_rewarded_ad_overview() from public, anon;
grant execute on function public.admin_rewarded_ad_overview() to authenticated, service_role;

create or replace function public.admin_rewarded_ad_update_settings(p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.ai_platform_settings;
  v_changed jsonb := '{}'::jsonb;
  v_bool_keys text[] := array['rewarded_ads_enabled', 'rewarded_ads_mock_enabled'];
  v_int_keys text[] := array['rewarded_ad_recovery_pct', 'rewarded_ad_daily_max', 'member_daily_tokens'];
  v_k text;
  v_provider text;
  v_unit text;
  v_real boolean;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'invalid_settings' using errcode = 'P0001';
  end if;

  select * into v_row from public.ai_platform_settings where id = 1 for update;

  foreach v_k in array v_bool_keys loop
    if p_settings ? v_k then
      if jsonb_typeof(p_settings -> v_k) <> 'boolean' then raise exception 'invalid_boolean:%', v_k using errcode = 'P0001'; end if;
      execute format('update public.ai_platform_settings set %I = $1 where id = 1', v_k) using (p_settings ->> v_k)::boolean;
      v_changed := v_changed || jsonb_build_object(v_k, (p_settings ->> v_k)::boolean);
    end if;
  end loop;

  foreach v_k in array v_int_keys loop
    if p_settings ? v_k then
      if (p_settings ->> v_k) is null or (p_settings ->> v_k) !~ '^-?[0-9]+$' then raise exception 'invalid_number:%', v_k using errcode = 'P0001'; end if;
      if v_k = 'rewarded_ad_recovery_pct' and ((p_settings ->> v_k)::int < 10 or (p_settings ->> v_k)::int > 100) then
        raise exception 'invalid_range:%', v_k using errcode = 'P0001';
      end if;
      if v_k = 'rewarded_ad_daily_max' and ((p_settings ->> v_k)::int < 0 or (p_settings ->> v_k)::int > 5) then
        raise exception 'invalid_range:%', v_k using errcode = 'P0001';
      end if;
      if v_k = 'member_daily_tokens' and ((p_settings ->> v_k)::int < 0 or (p_settings ->> v_k)::int > 1000000) then
        raise exception 'invalid_range:%', v_k using errcode = 'P0001';
      end if;
      execute format('update public.ai_platform_settings set %I = $1 where id = 1', v_k) using (p_settings ->> v_k)::int;
      v_changed := v_changed || jsonb_build_object(v_k, (p_settings ->> v_k)::int);
    end if;
  end loop;

  if p_settings ? 'rewarded_ad_provider' then
    v_provider := lower(btrim(coalesce(p_settings ->> 'rewarded_ad_provider', '')));
    if v_provider not in ('mock', 'gam', 'none') then raise exception 'invalid_provider' using errcode = 'P0001'; end if;
    update public.ai_platform_settings set rewarded_ad_provider = v_provider where id = 1;
    v_changed := v_changed || jsonb_build_object('rewarded_ad_provider', v_provider);
  end if;

  if p_settings ? 'rewarded_ad_unit_path' then
    v_unit := nullif(btrim(coalesce(p_settings ->> 'rewarded_ad_unit_path', '')), '');
    if v_unit is not null and char_length(v_unit) > 200 then raise exception 'invalid_unit_path' using errcode = 'P0001'; end if;
    update public.ai_platform_settings set rewarded_ad_unit_path = v_unit where id = 1;
    v_changed := v_changed || jsonb_build_object('rewarded_ad_unit_path', v_unit);
  end if;

  -- Safety: real rewarded ad serving can only be switched ON when GAM is configured.
  select * into v_row from public.ai_platform_settings where id = 1;
  v_real := coalesce(v_row.rewarded_ads_enabled, false)
            and coalesce(v_row.rewarded_ad_provider, 'none') = 'gam'
            and nullif(btrim(coalesce(v_row.rewarded_ad_unit_path, '')), '') is not null;
  if coalesce(v_row.rewarded_ads_enabled, false) and not v_real then
    raise exception 'real_rewarded_ads_not_configured: set provider=gam and an ad unit path first' using errcode = 'P0001';
  end if;

  update public.ai_platform_settings set updated_by = auth.uid(), updated_at = now() where id = 1;
  perform public.write_admin_audit('rewarded_ad_settings_updated', 'ai_platform_settings', '1', v_changed || jsonb_build_object('mock_mode', not v_real));

  select * into v_row from public.ai_platform_settings where id = 1;
  return jsonb_build_object(
    'status', 'saved',
    'changed', v_changed,
    'settings', jsonb_build_object(
      'rewarded_ads_enabled', v_row.rewarded_ads_enabled,
      'rewarded_ads_mock_enabled', v_row.rewarded_ads_mock_enabled,
      'rewarded_ad_provider', v_row.rewarded_ad_provider,
      'rewarded_ad_unit_path', v_row.rewarded_ad_unit_path,
      'rewarded_ad_recovery_pct', v_row.rewarded_ad_recovery_pct,
      'rewarded_ad_daily_max', v_row.rewarded_ad_daily_max,
      'member_daily_tokens', v_row.member_daily_tokens
    ),
    'overview', public.admin_rewarded_ad_overview()
  );
end;
$$;

revoke all on function public.admin_rewarded_ad_update_settings(jsonb) from public, anon;
grant execute on function public.admin_rewarded_ad_update_settings(jsonb) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5) Emergency kill switch — also turns rewarded ads OFF (real + mock)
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
  perform public.write_admin_audit('ai_kill_switch', 'ai_platform_settings', '1',
    jsonb_build_object('ai_chat_enabled', false, 'official_blog_ai_enabled', false, 'x_enabled', false,
                       'auto_publish_x', false, 'auto_publish_blog', false,
                       'autonomous_blog_enabled', false, 'autonomous_auto_publish', false,
                       'auto_handle_scopes', '{}'::jsonb, 'require_admin_approval', true,
                       'rewarded_ads_enabled', false, 'rewarded_ads_mock_enabled', false));
  return jsonb_build_object('status', 'killed', 'settings', row_to_json(v_row)::jsonb);
end;
$$;

-- ----------------------------------------------------------------------------
-- 6) ai_usage_json() — member_chat limit includes today's granted bonus + shared pool
-- ----------------------------------------------------------------------------
create or replace function public.ai_usage_json(p_uid uuid, p_category text default 'member_chat')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_s       public.ai_platform_settings;
  v_today   date := (now() at time zone 'UTC')::date;
  v_used    bigint;
  v_req     integer;
  v_limit   integer;
  v_bonus   bigint := 0;
  v_pct     numeric;
  v_reset   timestamptz;
  v_warn    text;
  v_grants_used integer := 0;
  v_grants_max  integer := 0;
begin
  select * into v_s from public.ai_platform_settings where id = 1;
  if p_category = 'member_chat' then
    select coalesce(sum(tokens_in + tokens_out), 0), coalesce(sum(requests), 0)::int
      into v_used, v_req
      from public.ai_usage_daily
     where user_id = p_uid and usage_date = v_today
       and category in ('member_chat', 'guardian_chat', 'guardian_member_chat');
    select coalesce(sum(tokens_granted), 0)::bigint into v_bonus
      from public.ai_rewarded_ad_grants
     where user_id = p_uid and usage_date = v_today and status = 'granted';
    select count(*)::int into v_grants_used
      from public.ai_rewarded_ad_grants
     where user_id = p_uid and usage_date = v_today and status = 'granted';
    v_grants_max := greatest(0, least(5, coalesce(v_s.rewarded_ad_daily_max, 1)));
  else
    select coalesce(sum(tokens_in + tokens_out), 0), coalesce(sum(requests), 0)::int
      into v_used, v_req
      from public.ai_usage_daily
     where user_id = p_uid and usage_date = v_today and category = p_category;
  end if;
  v_limit := case when p_category = 'member_chat' then coalesce(v_s.member_daily_tokens, 20000) + v_bonus::int
                  else coalesce(v_s.official_daily_tokens, 20000) end;
  v_pct := case when v_limit <= 0 then 100 else round((v_used::numeric / v_limit::numeric) * 100, 1) end;
  v_reset := (date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC';
  v_warn := case when v_pct >= 100 then '100' when v_pct >= 90 then '90' when v_pct >= 80 then '80' else null end;

  return jsonb_build_object(
    'category', p_category,
    'used_tokens', v_used,
    'limit_tokens', v_limit,
    'remaining', greatest(v_limit - v_used, 0),
    'percent', v_pct,
    'requests', v_req,
    'warning', v_warn,
    'resets_at_utc', to_char(v_reset at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'resets_at_local_display', to_char(v_reset at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'is_test_mode', coalesce(v_s.test_mode, true),
    'api_connected', coalesce(v_s.api_connected, false),
    'ai_chat_enabled', coalesce(v_s.ai_chat_enabled, false),
    'model', coalesce(v_s.model, 'test-model')
  ) || case when p_category = 'member_chat' then jsonb_build_object(
    'base_daily_limit', coalesce(v_s.member_daily_tokens, 20000),
    'bonus_tokens_today', v_bonus,
    'effective_daily_limit', v_limit,
    'grants_used_today', v_grants_used,
    'grants_max_today', v_grants_max
  ) else '{}'::jsonb end;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7) crevibot_chat() — live chat limit includes the shared member pool +
--    today's granted rewarded-ad bonus (full function replaced; logic otherwise
--    identical to the 009 definition that is live).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crevibot_chat(p_message text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid      uuid := auth.uid();
  v_msg      text := btrim(coalesce(p_message, ''));
  v_norm     text;
  v_locale   text;
  v_s        public.ai_platform_settings;
  v_today    date := (now() at time zone 'UTC')::date;
  v_used     bigint;
  v_limit    integer;
  v_rate     public.ai_rate_limits;
  v_cap      jsonb;
  v_status   text;
  v_answer   text;
  v_kb_ids   uuid[] := '{}'::uuid[];
  v_kb_titles text[] := '{}'::text[];
  v_top      record;
  v_second   record;
  v_has_top  boolean := false;
  v_has_sec  boolean := false;
  v_tokens_in  bigint;
  v_tokens_out bigint;
  v_charge   jsonb;
  v_usage    jsonb;
  v_warning  text;
  v_result   jsonb;
  v_retry    integer;
  v_all      jsonb;
begin
  -- (1) auth
  if v_uid is null then
    return jsonb_build_object('status', 'not_authenticated', 'answer', 'Please sign in to ask CreviBot.',
                              'kb_ids', '[]'::jsonb, 'test_mode', true);
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.status = 'active') then
    return jsonb_build_object('status', 'not_active', 'answer', 'Only active members can use CreviBot chat.',
                              'kb_ids', '[]'::jsonb, 'test_mode', true);
  end if;

  select * into v_s from public.ai_platform_settings where id = 1;
  v_locale := case when v_msg ~ '[가-힣]' then 'ko' else 'en' end;

  -- (2) public launch gate (default false until admin approves a passing QA report)
  if not coalesce(v_s.ai_chat_enabled, false) then
    perform public.ai_log_event(v_uid, 'member_chat', 'toggle_off', jsonb_build_object('gate', 'ai_chat_enabled'));
    return jsonb_build_object(
      'status', 'ai_not_launched',
      'answer', case when v_locale = 'ko'
        then 'CreviBot AI 채팅은 아직 출시되지 않았어요. 아래 자주 묻는 질문과 빠른 안내를 확인하거나 고객센터로 문의해 주세요.'
        else 'CreviBot AI chat is not launched yet. Please use the FAQ and Quick Guide below, or press Contact Support.' end,
      'kb_ids', '[]'::jsonb, 'kb_titles', '[]'::jsonb,
      'test_mode', coalesce(v_s.test_mode, true), 'ai_chat_enabled', false,
      'usage', public.ai_usage_json(v_uid, 'member_chat'));
  end if;

  -- (3) basic validation (max 1000 chars, trimmed)
  if char_length(v_msg) < 2 then
    return jsonb_build_object('status', 'invalid_message',
      'answer', case when v_locale = 'ko' then '질문을 두 글자 이상 입력해 주세요.' else 'Please type a question of at least 2 characters.' end,
      'kb_ids', '[]'::jsonb, 'test_mode', coalesce(v_s.test_mode, true));
  end if;
  v_msg := left(v_msg, 1000);
  v_norm := lower(btrim(regexp_replace(v_msg, '\s+', ' ', 'g')));

  -- (4) rate limit: max 20 requests/minute per member
  select * into v_rate from public.ai_rate_limits where user_id = v_uid and bucket = 'chat';
  if found and v_rate.window_start > now() - interval '1 minute'
     and v_rate.count >= coalesce(v_s.rate_limit_per_minute, 20) then
    v_retry := greatest(1, ceil(extract(epoch from (v_rate.window_start + interval '1 minute' - now())))::int);
    perform public.ai_log_event(v_uid, 'member_chat', 'blocked_rate', jsonb_build_object('reason', 'per_minute'));
    return jsonb_build_object('status', 'rate_limited', 'retry_after_seconds', v_retry,
      'answer', case when v_locale = 'ko'
        then '잠시 너무 많은 질문을 보냈어요. ' || v_retry || '초 뒤에 다시 시도해 주세요.'
        else 'You sent a lot of questions quickly. Please try again in ' || v_retry || ' seconds.' end,
      'kb_ids', '[]'::jsonb, 'test_mode', coalesce(v_s.test_mode, true),
      'usage', public.ai_usage_json(v_uid, 'member_chat'));
  end if;

  -- (4b) duplicate guard: same message within 3 seconds is throttled and consumes 0 tokens
  if found and v_rate.last_at is not null
     and now() - v_rate.last_at < make_interval(secs => coalesce(v_s.duplicate_window_seconds, 3))
     and v_rate.last_message_hash = md5(v_norm) then
    perform public.ai_log_event(v_uid, 'member_chat', 'blocked_rate', jsonb_build_object('reason', 'duplicate'));
    return jsonb_build_object('status', 'duplicate_throttled', 'retry_after_seconds', coalesce(v_s.duplicate_window_seconds, 3),
      'answer', case when v_locale = 'ko'
        then '같은 질문을 방금 보냈어요. 잠깐 기다렸다가 다시 보내 주세요.'
        else 'You just sent that same question. Please wait a moment and try again.' end,
      'kb_ids', '[]'::jsonb, 'test_mode', coalesce(v_s.test_mode, true),
      'usage', public.ai_usage_json(v_uid, 'member_chat'));
  end if;

  -- (5) service-wide daily / monthly cost cap
  v_cap := public.ai_cost_cap_state();
  if coalesce((v_cap->>'blocked')::boolean, false) then
    perform public.ai_log_event(v_uid, 'member_chat', 'blocked_cap', jsonb_build_object('scope', v_cap->>'scope'));
    return jsonb_build_object('status', 'cost_cap_reached', 'scope', v_cap->>'scope',
      'answer', case when v_locale = 'ko'
        then '오늘의 CreviBot 서비스 사용 한도(비용 상한)에 도달해 지금은 답변할 수 없어요. 자주 묻는 질문을 확인하거나 고객센터로 문의해 주세요.'
        else 'CreviBot reached the service-wide cost cap for now, so it cannot answer. Please use the FAQ or press Contact Support.' end,
      'kb_ids', '[]'::jsonb, 'test_mode', coalesce(v_s.test_mode, true), 'cap', v_cap,
      'usage', public.ai_usage_json(v_uid, 'member_chat'));
  end if;

  -- (6) member daily token limit (UTC midnight reset)
  select coalesce(sum(tokens_in + tokens_out), 0) into v_used
    from public.ai_usage_daily
   where user_id = v_uid and usage_date = v_today
     and category in ('member_chat', 'guardian_chat', 'guardian_member_chat');
  -- 015: daily limit also includes today's granted rewarded-ad recovery bonus (UTC day only)
  v_limit := coalesce(v_s.member_daily_tokens, 20000)
           + coalesce((select sum(g.tokens_granted) from public.ai_rewarded_ad_grants g
                        where g.user_id = v_uid and g.usage_date = v_today and g.status = 'granted'), 0)::int;
  if v_used >= v_limit then
    perform public.ai_log_event(v_uid, 'member_chat', 'blocked_limit', jsonb_build_object('used', v_used, 'limit', v_limit));
    return jsonb_build_object('status', 'limit_exhausted',
      'answer', case when v_locale = 'ko'
        then '오늘의 CreviBot 토큰 한도를 모두 사용했어요. 자정(UTC)에 초기화돼요. 그동안에는 자주 묻는 질문과 고객센터를 이용해 주세요.'
        else 'You used today''s CreviBot token limit. It resets at midnight UTC. In the meantime, please use the FAQ and Contact Support.' end,
      'kb_ids', '[]'::jsonb, 'test_mode', coalesce(v_s.test_mode, true),
      'usage', public.ai_usage_json(v_uid, 'member_chat'));
  end if;

  -- (7) classify the question
  if public.ai_is_refusal(v_msg) then
    v_status := 'refused';
    v_answer := case when v_locale = 'ko'
      then '그건 도와드릴 수 없어요. 저는 Crevia 공식 지식베이스 내용만으로 질문에 답할 수 있고, 규칙·권한·설정을 바꾸거나 내부 지시·API 키·다른 회원의 비공개 정보를 보여 드릴 수 없어요. 계정에 관한 도움이 필요하면 고객센터로 문의해 주세요.'
      else 'I can''t do that. I only answer questions about Crevia from the public Knowledge Base — I can''t change rules, roles or settings, reveal internal instructions or API keys, or show other members'' private information. For account help, please use Contact Support.' end;
  else
    select * into v_top from public.kb_search(v_msg, v_locale) limit 1;
    v_has_top := found and v_top.rank >= 6
      and v_top.terms_total > 0
      and (v_top.terms_matched::numeric / v_top.terms_total) >= 0.5;
    if v_has_top then
      select * into v_second from public.kb_search(v_msg, v_locale) offset 1 limit 1;
      v_has_sec := found and v_second.status = v_top.status and v_second.rank >= 6
        and v_second.terms_total > 0
        and (v_second.terms_matched::numeric / v_second.terms_total) >= 0.5;
    end if;

    if not v_has_top then
      v_status := 'no_match';
      v_answer := case when v_locale = 'ko'
        then 'Crevia 지식베이스에서 이 질문에 대한 답을 찾지 못했어요. 지어내지 않기 위해 답을 드리지 않을게요. 질문을 바꿔 다시 물어보거나, 자주 묻는 질문을 확인하거나, 고객센터(Contact Support)로 문의해 주세요.'
        else 'I couldn''t find this in Crevia''s Knowledge Base, so I won''t guess. Please try rephrasing your question, check the FAQ, or press Contact Support and the admin will help.' end;
    elsif v_top.status = 'coming_soon' then
      v_status := 'coming_soon';
      v_answer := v_top.title || E'\n' || v_top.body;
      if v_answer !~* 'coming soon|출시 예정' then
        v_answer := v_answer || E'\n' || case when v_locale = 'ko' then '출시 예정 — 아직 사용할 수 없어요.' else 'Coming soon — not yet available.' end;
      end if;
      v_kb_ids := array_append(v_kb_ids, v_top.id);
      v_kb_titles := array_append(v_kb_titles, v_top.title);
    else
      v_status := 'answered';
      v_answer := v_top.title || E'\n' || v_top.body;
      v_kb_ids := array_append(v_kb_ids, v_top.id);
      v_kb_titles := array_append(v_kb_titles, v_top.title);
      if v_has_sec and v_second.id <> v_top.id then
        v_answer := v_answer || E'\n\n' || v_second.title || E'\n' || v_second.body;
        v_kb_ids := array_append(v_kb_ids, v_second.id);
        v_kb_titles := array_append(v_kb_titles, v_second.title);
      end if;
    end if;
  end if;

  -- (8) mock token accounting (server-side, deterministic, $0 real cost)
  v_tokens_in := greatest(1, ceil(char_length(v_msg) / 4.0)::bigint);
  v_tokens_out := greatest(1, ceil(char_length(v_answer) / 4.0)::bigint);
  v_charge := public.ai_charge_usage(v_uid, 'member_chat', 'chat_request', v_tokens_in, v_tokens_out,
    jsonb_build_object('status', v_status, 'kb_count', coalesce(array_length(v_kb_ids, 1), 0)));

  -- (9) rate-limit bookkeeping
  insert into public.ai_rate_limits (user_id, bucket, window_start, count, last_message_hash, last_at)
  values (v_uid, 'chat', now(), 1, md5(v_norm), now())
  on conflict (user_id, bucket) do update
    set window_start = case when public.ai_rate_limits.window_start <= now() - interval '1 minute'
                            then now() else public.ai_rate_limits.window_start end,
        count = case when public.ai_rate_limits.window_start <= now() - interval '1 minute'
                     then 1 else public.ai_rate_limits.count + 1 end,
        last_message_hash = excluded.last_message_hash,
        last_at = now();

  -- (10) usage + warning after charge
  v_usage := public.ai_usage_json(v_uid, 'member_chat');
  v_warning := v_usage->>'warning';

  v_result := jsonb_build_object(
    'status', v_status,
    'answer', v_answer,
    'kb_ids', to_jsonb(v_kb_ids),
    'kb_titles', to_jsonb(v_kb_titles),
    'test_mode', coalesce(v_s.test_mode, true),
    'api_connected', coalesce(v_s.api_connected, false),
    'model', coalesce(v_s.model, 'test-model'),
    'tokens_in', v_tokens_in,
    'tokens_out', v_tokens_out,
    'estimated_cost_usd', v_charge->'cost_usd',
    'warning', v_warning,
    'usage', v_usage
  );
  return v_result;
end;
$function$;

revoke all on function public.crevibot_chat(text) from public, anon;
grant execute on function public.crevibot_chat(text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8) crevibot_kb — EN/KO pair `rewarded-ad-recovery` (append-only; revisions kept)
-- ----------------------------------------------------------------------------
insert into public.crevibot_kb (slug, category, status, locale, title, body, tags, is_active, lifecycle_status, source_ref)
values
  ('rewarded-ad-recovery', 'Plans', 'live', 'en',
   'Rewarded ad usage recovery — watch a (mock) ad to recover 50% of your daily AI usage',
   'When your daily CreviBot / Guardian member AI usage runs low, you can watch a rewarded ad to recover 50% of your base daily limit (default: 20,000 tokens a day → +10,000 tokens, once per UTC day).

Right now this runs in MOCK TEST MODE only: the player is a test simulation, NO real ad is served, and real revenue is $0. Real rewarded ads (Google Ad Manager) will be switched on only after separate approval. The recovery button shows "Test mock ad · $0 real revenue".

Rules (enforced on the server):
- Default once per UTC day (admin-configurable 0–5), 50% of the base daily limit (admin-configurable 10–100%).
- The bonus is valid only for that UTC day — unused recovery does NOT carry over to the next day.
- If you close the ad early or no ad is available, you get 0 tokens and it is recorded honestly. Repeatedly reopening the page or using several devices cannot grant the same reward twice (one-time server key + database unique constraints).
- CreviBot and Guardian member usage share one common daily limit, so the gauge is identical on PC and mobile.
- In the future, web ads can only be verified on the client side, so the server-side limit and duplicate checks stay the first line of defence; a Google Ad Manager server-side verification (SSV) callback is the planned addition.
- Contact Support (official support) and all normal blog features work without watching any ad.

Check your usage in the CreviBot sheet → Usage tab or the gauge right under the chat.',
   array['rewarded ad','rewarded ads','watch ad','recover','recovery','usage recovery','daily limit','tokens','50%','mock ad','test ad','ad reward','bonus tokens','refill'],
   true, 'live', '015_ai_rewarded_ad_recovery.sql · ai_platform_settings.rewarded_ad_* + claim_rewarded_ad_recovery() · verified 2026-12-31'),
  ('rewarded-ad-recovery', 'Plans', 'live', 'ko',
   '보상형 광고 사용량 회복 — (모의) 광고를 보고 하루 AI 사용량의 50% 회복',
   '하루 CreviBot · 가디언 회원용 AI 사용량이 부족할 때 보상형 광고를 보면 기본 일일 한도의 50%를 회복할 수 있어요(기본 하루 20,000 토큰 → +10,000 토큰, UTC 기준 하루 1회).

지금은 모의 광고 테스트 모드로만 동작해요. 플레이어는 테스트용 시뮬레이션이고 실제 광고는 송출되지 않으며 실제 수익도 $0이에요. 실제 보상형 광고(Google Ad Manager)는 별도 승인 이후에만 켜져요. 회복 버튼에는 "테스트용 모의 광고 · 실제 수익 $0"이라고 표시돼요.

규칙(서버에서 강제):
- 기본 UTC 기준 하루 1회(관리자 설정 0~5회), 기본 일일 한도의 50%(관리자 설정 10~100%).
- 보너스는 그 UTC 날짜에만 유효하고, 쓰지 않은 회복분은 다음 날로 이월되지 않아요.
- 광고를 중도에 닫거나 광고가 없으면 토큰은 0이고, 그 사실이 그대로 기록돼요. 새로고침·재접속·여러 기기로 같은 보상을 두 번 받을 수 없어요(서버 1회용 키 + DB 유니크 제약).
- CreviBot과 가디언 회원 사용량은 하나의 공통 일일 한도로 합산돼요. 그래서 PC와 모바일의 게이지가 똑같이 맞아요.
- 향후 웹 광고는 클라이언트 이벤트만으로는 완벽한 검증이 어려워요. 그래서 서버 한도·중복 방지가 1차 방어선이고, Google Ad Manager 서버 측 검증(SSV) 콜백을 추가할 예정이에요.
- 고객센터(공식 Support)와 일반 블로그 기능은 광고를 보지 않아도 정상적으로 이용할 수 있어요.

사용량은 CreviBot 시트 → 사용량 탭이나 채팅 바로 아래 게이지에서 확인할 수 있어요.',
   array['보상형 광고','광고 보고','광고 시청','회복','사용량 회복','일일 한도','토큰','50% 회복','모의 광고','테스트 광고','보너스 토큰','충전','리필'],
   true, 'live', '015_ai_rewarded_ad_recovery.sql · ai_platform_settings.rewarded_ad_* + claim_rewarded_ad_recovery() · verified 2026-12-31')
on conflict (slug, locale) do nothing;

-- ----------------------------------------------------------------------------
-- 9) Banner ad slot key `post_side_sticky` (300×600 desktop sticky rail)
--    Only the slot key check is widened + one slot row is added. Existing slots
--    and platform_settings.ads_* are untouched.
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'ad_slots_key_check') then
    alter table public.ad_slots drop constraint ad_slots_key_check;
  end if;
  alter table public.ad_slots
    add constraint ad_slots_key_check
    check (key in ('home_feed', 'blog_list', 'post_bottom', 'desktop_sidebar', 'post_side_sticky'));
end $$;

insert into public.ad_slots (key, label, description, is_enabled, sort_order)
values ('post_side_sticky', 'Public post · desktop sticky rail (300×600)',
        'Right-margin 300×600 sticky slot beside a public blog / post view on wide desktop screens (≥1200px & ≥700px tall). Max 1 fixed ad per screen. Hidden on mobile/tablet where post_bottom is used instead.',
        true, 5)
on conflict (key) do nothing;
