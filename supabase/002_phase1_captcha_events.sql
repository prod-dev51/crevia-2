-- =============================================================================
-- Crevia 2.0 — 002 Phase 1 CAPTCHA blueprint (idempotent · LOCAL VALIDATION ONLY)
-- =============================================================================
-- Database blueprint for the modular, server-verified CAPTCHA adapter
-- (js/captcha.js + supabase/functions/verify-captcha).
--
--   · public.captcha_events       one row per verification attempt (admin-only read)
--   · public.used_captcha_tokens  single-use token hash table (replay guard, UNIQUE)
--   · captcha_alert_hook()        high-risk threshold → writes a 'security_alert'
--                                 row into the admin notifications inbox
--
-- Privacy rules encoded here:
--   · NO raw IP is stored anywhere.
--   · NO raw CAPTCHA token is stored — only its SHA-256 hash (64 hex chars).
--   · Writes happen ONLY from the Edge Function with the service role (which
--     bypasses RLS). Client roles (anon / authenticated) can never insert,
--     update or delete. Admins can SELECT events (RLS: public.is_admin()).
--   · Passing a CAPTCHA never changes roles, profiles or permissions.
--
-- ⚠ Do NOT run this against the live project yet. Validate locally first, e.g.:
--      psql "$LOCAL_DB" -f supabase/002_phase1_captcha_events.sql
--      psql "$LOCAL_DB" -f supabase/002_phase1_captcha_events.sql   -- idempotent re-run
-- =============================================================================

-- 1) Single-use token hash table (replay guard) ------------------------------
create table if not exists public.used_captcha_tokens (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  provider   text not null check (provider in ('hcaptcha', 'turnstile', 'recaptcha_v2')),
  used_at    timestamptz not null default now()
);

comment on table public.used_captcha_tokens is
  'Single-use CAPTCHA token hashes (SHA-256 hex). Replay guard only — raw tokens are never stored.';
comment on column public.used_captcha_tokens.token_hash is
  'SHA-256(provider || '':'' || token) as 64 lowercase hex chars.';

create index if not exists used_captcha_tokens_used_at_idx on public.used_captcha_tokens (used_at desc);

-- 2) CAPTCHA verification events ---------------------------------------------
create table if not exists public.captcha_events (
  id             uuid primary key default gen_random_uuid(),
  provider       text not null check (provider in ('hcaptcha', 'turnstile', 'recaptcha_v2', 'none')),
  trigger_reason text not null check (trigger_reason in ('login_failures', 'rate_limit', 'bot_signal', 'signup')),
  outcome        text not null check (outcome in ('passed', 'failed', 'locked_out')),
  token_hash     text check (token_hash is null or token_hash ~ '^[a-f0-9]{64}$'),
  created_at     timestamptz not null default now()
);

comment on table public.captcha_events is
  'Server-verified CAPTCHA attempts. Admin-only read. No raw IP and no raw token are stored.';

create index if not exists captcha_events_created_at_idx on public.captcha_events (created_at desc);
create index if not exists captcha_events_outcome_idx on public.captcha_events (outcome, created_at desc);
create index if not exists captcha_events_trigger_idx on public.captcha_events (trigger_reason, created_at desc);
create unique index if not exists captcha_events_token_hash_uidx
  on public.captcha_events (token_hash) where token_hash is not null;

-- 3) Row Level Security -------------------------------------------------------
alter table public.used_captcha_tokens enable row level security;
alter table public.captcha_events enable row level security;

drop policy if exists "used_captcha_tokens_admin_select" on public.used_captcha_tokens;
create policy "used_captcha_tokens_admin_select" on public.used_captcha_tokens
  for select to authenticated using (public.is_admin());

drop policy if exists "captcha_events_admin_select" on public.captcha_events;
create policy "captcha_events_admin_select" on public.captcha_events
  for select to authenticated using (public.is_admin());

revoke all on table public.used_captcha_tokens from anon;
revoke all on table public.used_captcha_tokens from authenticated;
grant select on table public.used_captcha_tokens to authenticated;

revoke all on table public.captcha_events from anon;
revoke insert, update, delete, truncate on table public.captcha_events from authenticated;
grant select on table public.captcha_events to authenticated;

-- 4) Allow the 'security_alert' notification type (admin inbox) ---------------
do $$
begin
  if exists (
    select 1 from pg_constraint
     where conrelid = 'public.notifications'::regclass and conname = 'notifications_type_check'
  ) then
    alter table public.notifications drop constraint notifications_type_check;
  end if;
  alter table public.notifications
    add constraint notifications_type_check check (type in (
      'signup_request', 'report', 'support_ticket', 'quota_warning',
      'comment', 'like', 'follow', 'new_post', 'plan_changed', 'system',
      'admin_announcement', 'security_alert'
    ));
end $$;

-- 5) High-risk threshold alert hook → admin notifications inbox --------------
create or replace function public.captcha_alert_hook()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_failures_15m integer := 0;
  v_recent_alerts integer := 0;
  v_retry_seconds integer := 900;
begin
  if new.outcome not in ('failed', 'locked_out') then
    return new;
  end if;

  select count(*) into v_failures_15m
    from public.captcha_events
   where outcome in ('failed', 'locked_out')
     and created_at > now() - interval '15 minutes';

  -- Alert on the first lockout, or once the high-risk threshold (3 failures in
  -- the window) is crossed.
  if new.outcome <> 'locked_out' and v_failures_15m < 3 then
    return new;
  end if;

  -- Suppress duplicate alerts within 5 minutes so the admin inbox stays calm.
  select count(*) into v_recent_alerts
    from public.notifications
   where recipient_role = 'admin'
     and type = 'security_alert'
     and payload_json ->> 'source' = 'captcha'
     and created_at > now() - interval '5 minutes';

  if v_recent_alerts = 0 then
    insert into public.notifications (recipient_role, type, title, body, link, payload_json)
    values (
      'admin',
      'security_alert',
      'Security alert: CAPTCHA verification failures',
      format('CAPTCHA %s triggered by %s — %s failure(s) in the last 15 minutes. Review in Crevia Guardian (planned phase).',
             new.outcome, new.trigger_reason, v_failures_15m),
      '/admin/guardian',
      jsonb_build_object(
        'source', 'captcha',
        'provider', new.provider,
        'outcome', new.outcome,
        'trigger_reason', new.trigger_reason,
        'failures_15m', v_failures_15m,
        'retry_after_seconds', v_retry_seconds
      )
    );
  end if;

  return new;
end;
$$;

comment on function public.captcha_alert_hook() is
  'After-insert hook on captcha_events: writes a security_alert row into the admin notifications inbox.';

drop trigger if exists captcha_events_alert_hook on public.captcha_events;
create trigger captcha_events_alert_hook
  after insert on public.captcha_events
  for each row execute function public.captcha_alert_hook();

-- 6) Admin-only helper RPC: CAPTCHA stats for the Guardian view ----------------
-- Returns honest zeros when there are no events yet. SECURITY INVOKER so RLS
-- (is_admin()) applies: a non-admin calling this sees nothing / is rejected.
create or replace function public.get_captcha_stats(p_days integer default 30)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_days integer := greatest(1, least(90, coalesce(p_days, 30)));
  v_passed integer := 0;
  v_failed integer := 0;
  v_locked integer := 0;
  v_total integer := 0;
  v_recent integer := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;

  select
    coalesce(count(*) filter (where outcome = 'passed'), 0)::int,
    coalesce(count(*) filter (where outcome = 'failed'), 0)::int,
    coalesce(count(*) filter (where outcome = 'locked_out'), 0)::int,
    count(*)::int
  into v_passed, v_failed, v_locked, v_total
  from public.captcha_events
  where created_at > now() - (v_days || ' days')::interval;

  select count(*)::int into v_recent
  from public.captcha_events
  where created_at > now() - interval '24 hours';

  return jsonb_build_object(
    'days', v_days,
    'passed', v_passed,
    'failed', v_failed,
    'locked_out', v_locked,
    'total', v_total,
    'last_24h', v_recent,
    'has_events', v_total > 0
  );
end;
$$;

revoke all on function public.get_captcha_stats(integer) from public;
revoke all on function public.get_captcha_stats(integer) from anon;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.get_captcha_stats(integer) to authenticated';
  end if;
end $$;
