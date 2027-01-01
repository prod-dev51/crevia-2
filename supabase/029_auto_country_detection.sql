-- =============================================================================
-- Crevia 2.0 — 029 Automatic connection-country detection + anti-flapping
-- =============================================================================
-- File:   supabase/029_auto_country_detection.sql
-- Target: The Crevia 2.0 Supabase project ONLY (never Crevia v1.0).
-- Apply:  AFTER supabase/003_country_system.sql (and every later migration).
-- Safe to re-run (idempotent, non-destructive). Never drops member data.
--
-- WHAT THIS ADDS
--   1. public.country_observations — per-member connection-country observation
--      ledger (ISO-3166-1 alpha-2 code + UTC date + timestamps + hit count +
--      source label ONLY). No IP address, city, region or street is ever stored.
--      service_role only (RLS on, no anon/authenticated policies/grants).
--   2. public.apply_country_check(...) v2 — automatic detection with
--      anti-flapping for confirmed countries:
--        · No confirmed country yet (NULL / 'unverified' / 'vpn_flagged')
--            → the FIRST valid, clean observation confirms the flag immediately.
--        · Confirmed country == observed country
--            → nothing changes; candidate rows for other countries are cleared.
--        · Confirmed country != observed country (VPN / trip / relocation)
--            → the candidate is only recorded. The confirmed flag is changed
--              automatically ONLY once the candidate has been observed on at
--              least 3 distinct UTC calendar days AND the first→last observation
--              span is at least 7 days (within a 45-day rolling window).
--        · 'T1' (Tor) / VPN-proxy suspected
--            → confirmed flag is kept untouched; an unverified profile becomes
--              'vpn_flagged' (globe icon, held for review). Never suspends.
--        · 'XX' / empty / malformed
--            → no signal: existing country is kept; otherwise stays unverified
--              (globe icon).
--   3. public.country_check_state(p_user_id) — service_role-only read of the
--      current profile country + latest observation time (used by the Edge
--      Function for a per-user cooldown so repeated page loads do not trigger
--      duplicate lookups).
--   4. Grant hardening: TRUNCATE / REFERENCES / TRIGGER privileges are removed
--      from anon + authenticated on profiles / country_change_requests; the
--      country_change_requests write revokes from 003 are re-asserted.
--
-- POLICY (unchanged from 003)
--   · Connection / residence country ONLY — NOT verified nationality or
--     citizenship. Public by default, no hide option.
--   · Server-managed only: members can never write profiles.country_code /
--     country_status / country_updated_at directly (BEFORE trigger + RLS
--     WITH CHECK from 003 stay in force and are re-asserted below).
--   · Members request a correction (submit_country_change_request) and an admin
--     approves/rejects it (admin_review_country_request).
--   · Zero cost: no paid GeoIP / VPN API.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. country_observations — observation ledger (country codes only, never IPs)
-- -----------------------------------------------------------------------------
create table if not exists public.country_observations (
  user_id       uuid not null references public.profiles(id) on delete cascade,
  country_code  text not null,
  observed_date date not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  hit_count     integer not null default 1,
  source        text,
  constraint country_observations_pkey primary key (user_id, country_code, observed_date),
  constraint country_observations_code_format
    check (country_code ~ '^[A-Z]{2}$' and country_code not in ('XX', 'T1')),
  constraint country_observations_hit_positive check (hit_count > 0),
  constraint country_observations_source_len check (source is null or char_length(source) <= 48)
);

create index if not exists country_observations_user_seen_idx
  on public.country_observations (user_id, last_seen_at desc);

alter table public.country_observations enable row level security;

revoke all on table public.country_observations from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.country_observations from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.country_observations from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, update, delete on table public.country_observations to service_role';
  end if;
end $$;

comment on table public.country_observations is
  'Connection-country observation ledger for anti-flapping (ISO-3166-1 alpha-2 code + UTC date + timestamps + hit count + source label only). NEVER stores an IP address, city or street. service_role only.';
comment on column public.country_observations.observed_date is
  'UTC calendar day of the observation. A confirmed country is only auto-changed after a different candidate is seen on >= 3 distinct days spanning >= 7 days.';
comment on column public.country_observations.source is
  'Where the country code came from (e.g. header:cf-ipcountry, geo:api.country.is). A label only — never an IP.';


-- -----------------------------------------------------------------------------
-- 2. apply_country_check v2 (service_role only)
--    New signature replaces the 003 3-argument version. All extra arguments
--    have defaults so named-argument RPC calls with 3 or 4 arguments resolve.
-- -----------------------------------------------------------------------------
drop function if exists public.apply_country_check(uuid, text, boolean);

create or replace function public.apply_country_check(
  p_user_id uuid,
  p_country_code text,
  p_vpn_suspected boolean default false,
  p_source text default null,
  p_observed_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  -- Anti-flapping thresholds for changing an ALREADY CONFIRMED country:
  c_min_days       constant integer := 3;   -- distinct UTC calendar days observed
  c_min_span_days  constant integer := 7;   -- last observed date - first observed date >= 7 days
  c_retention_days constant integer := 45;  -- rolling observation window

  v_prof    public.profiles%rowtype;
  v_raw     text := upper(trim(coalesce(p_country_code, '')));
  v_code    text := null;
  v_tor     boolean := false;
  v_vpn     boolean := coalesce(p_vpn_suspected, false);
  v_now     timestamptz;
  v_day     date;
  v_source  text;
  v_days    integer := 0;
  v_first   date;
  v_last    date;
  v_span    integer := 0;
  v_changed boolean := false;
begin
  if not public.is_privileged_context() then
    raise exception 'service_role_only' using errcode = '42501';
  end if;

  v_now := coalesce(p_observed_at, now());
  v_day := (v_now at time zone 'UTC')::date;
  v_source := nullif(left(trim(coalesce(p_source, '')), 48), '');

  -- Cloudflare 'T1' = Tor exit; 'XX' = unknown; anything not ISO-2 is ignored.
  if v_raw = 'T1' then
    v_tor := true;
  elsif v_raw ~ '^[A-Z]{2}$' and v_raw <> 'XX' then
    v_code := v_raw;
  end if;

  select * into v_prof from public.profiles where id = p_user_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  -- ---------------------------------------------------------------- VPN / Tor
  -- VPN use alone never suspends an account and never erases a confirmed flag.
  if v_vpn or v_tor then
    if v_prof.country_status = 'verified' and v_prof.country_code is not null then
      return jsonb_build_object(
        'ok', true,
        'country_code', v_prof.country_code,
        'country_status', v_prof.country_status,
        'country_updated_at', v_prof.country_updated_at,
        'changed', false,
        'reason', 'vpn_or_tor_preserved');
    end if;
    if v_prof.country_status is distinct from 'vpn_flagged' then
      perform set_config('app.internal_write', 'on', true);
      update public.profiles
         set country_status = 'vpn_flagged',
             country_updated_at = v_now
       where id = p_user_id;
      perform set_config('app.internal_write', 'off', true);
      v_changed := true;
    end if;
    return jsonb_build_object(
      'ok', true,
      'country_code', v_prof.country_code,
      'country_status', 'vpn_flagged',
      'country_updated_at', case when v_changed then v_now else v_prof.country_updated_at end,
      'changed', v_changed,
      'reason', 'vpn_or_tor_held');
  end if;

  -- --------------------------------------------------------------- no signal
  if v_code is null then
    return jsonb_build_object(
      'ok', true,
      'country_code', v_prof.country_code,
      'country_status', v_prof.country_status,
      'country_updated_at', v_prof.country_updated_at,
      'changed', false,
      'reason', 'no_country_signal');
  end if;

  -- ------------------------------------- first confirmation (no confirmed flag yet)
  -- New members and existing unverified members (country_code NULL) get their
  -- flag on the FIRST valid, clean observation.
  if v_prof.country_status <> 'verified' or v_prof.country_code is null then
    perform set_config('app.internal_write', 'on', true);
    update public.profiles
       set country_code = v_code,
           country_status = 'verified',
           country_updated_at = v_now
     where id = p_user_id;
    perform set_config('app.internal_write', 'off', true);

    delete from public.country_observations where user_id = p_user_id;
    insert into public.country_observations as co
      (user_id, country_code, observed_date, first_seen_at, last_seen_at, hit_count, source)
    values (p_user_id, v_code, v_day, v_now, v_now, 1, v_source)
    on conflict (user_id, country_code, observed_date) do update
      set last_seen_at = greatest(co.last_seen_at, excluded.last_seen_at),
          hit_count = co.hit_count + 1,
          source = coalesce(excluded.source, co.source);

    return jsonb_build_object(
      'ok', true,
      'country_code', v_code,
      'country_status', 'verified',
      'country_updated_at', v_now,
      'changed', true,
      'reason', 'first_confirmation');
  end if;

  -- ------------------------------------------- observation matches confirmed country
  if v_prof.country_code = v_code then
    delete from public.country_observations
     where user_id = p_user_id and country_code <> v_code;

    insert into public.country_observations as co
      (user_id, country_code, observed_date, first_seen_at, last_seen_at, hit_count, source)
    values (p_user_id, v_code, v_day, v_now, v_now, 1, v_source)
    on conflict (user_id, country_code, observed_date) do update
      set last_seen_at = greatest(co.last_seen_at, excluded.last_seen_at),
          hit_count = co.hit_count + 1,
          source = coalesce(excluded.source, co.source);

    delete from public.country_observations
     where user_id = p_user_id and observed_date < (v_day - c_retention_days);

    return jsonb_build_object(
      'ok', true,
      'country_code', v_prof.country_code,
      'country_status', 'verified',
      'country_updated_at', v_prof.country_updated_at,
      'changed', false,
      'reason', 'same_as_confirmed');
  end if;

  -- ------------------------------- different country while a confirmed flag exists
  -- Anti-flapping: record the candidate only; change the flag after sustained
  -- observation (>= 3 distinct UTC days AND >= 7 days first→last span).
  insert into public.country_observations as co
    (user_id, country_code, observed_date, first_seen_at, last_seen_at, hit_count, source)
  values (p_user_id, v_code, v_day, v_now, v_now, 1, v_source)
  on conflict (user_id, country_code, observed_date) do update
    set last_seen_at = greatest(co.last_seen_at, excluded.last_seen_at),
        hit_count = co.hit_count + 1,
        source = coalesce(excluded.source, co.source);

  delete from public.country_observations
   where user_id = p_user_id and observed_date < (v_day - c_retention_days);

  select count(distinct observed_date), min(observed_date), max(observed_date)
    into v_days, v_first, v_last
    from public.country_observations
   where user_id = p_user_id
     and country_code = v_code;
  v_span := coalesce((v_last - v_first), 0);

  if v_days >= c_min_days and v_span >= c_min_span_days then
    perform set_config('app.internal_write', 'on', true);
    update public.profiles
       set country_code = v_code,
           country_status = 'verified',
           country_updated_at = v_now
     where id = p_user_id;
    perform set_config('app.internal_write', 'off', true);

    delete from public.country_observations where user_id = p_user_id;

    return jsonb_build_object(
      'ok', true,
      'country_code', v_code,
      'country_status', 'verified',
      'country_updated_at', v_now,
      'changed', true,
      'reason', 'sustained_country_change',
      'previous_country_code', v_prof.country_code,
      'observed_days', v_days,
      'observed_span_days', v_span);
  end if;

  return jsonb_build_object(
    'ok', true,
    'country_code', v_prof.country_code,
    'country_status', v_prof.country_status,
    'country_updated_at', v_prof.country_updated_at,
    'changed', false,
    'reason', 'candidate_observing',
    'candidate_country_code', v_code,
    'candidate_days', v_days,
    'candidate_span_days', v_span,
    'required_days', c_min_days,
    'required_span_days', c_min_span_days);
end;
$$;

comment on function public.apply_country_check(uuid, text, boolean, text, timestamptz) is
  'Edge Function country-check backend (service_role only). First valid observation confirms an unverified/NULL profile; a confirmed country only auto-changes after the candidate is observed on >= 3 distinct UTC days spanning >= 7 days (anti-flapping). T1/VPN keeps a confirmed flag; XX/empty keeps the current state. Stores country codes only, never IPs.';

revoke all on function public.apply_country_check(uuid, text, boolean, text, timestamptz) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.apply_country_check(uuid, text, boolean, text, timestamptz) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.apply_country_check(uuid, text, boolean, text, timestamptz) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.apply_country_check(uuid, text, boolean, text, timestamptz) to service_role';
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 3. country_check_state — service_role-only state + cooldown read
-- -----------------------------------------------------------------------------
create or replace function public.country_check_state(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prof public.profiles%rowtype;
  v_last timestamptz;
begin
  if not public.is_privileged_context() then
    raise exception 'service_role_only' using errcode = '42501';
  end if;

  select * into v_prof from public.profiles where id = p_user_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  select max(last_seen_at) into v_last
    from public.country_observations
   where user_id = p_user_id;

  return jsonb_build_object(
    'ok', true,
    'country_code', v_prof.country_code,
    'country_status', v_prof.country_status,
    'country_updated_at', v_prof.country_updated_at,
    'last_observed_at', v_last);
end;
$$;

revoke all on function public.country_check_state(uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.country_check_state(uuid) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.country_check_state(uuid) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.country_check_state(uuid) to service_role';
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 4. Re-assert the server-managed guard + privilege hardening
-- -----------------------------------------------------------------------------

-- 4.1 The BEFORE trigger that blocks member writes to the three country columns
--     (definition from 003, re-asserted so this migration is self-sufficient).
create or replace function public.protect_profile_country_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_privileged_context() or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.country_code is not null
       or new.country_status is distinct from 'unverified'
       or new.country_updated_at is not null then
      raise exception 'profiles: country_code, country_status and country_updated_at are server-managed'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.country_code is distinct from old.country_code
     or new.country_status is distinct from old.country_status
     or new.country_updated_at is distinct from old.country_updated_at then
    raise exception 'profiles: country_code, country_status and country_updated_at are server-managed — submit a country change request for admin review'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_country on public.profiles;
create trigger profiles_protect_country
  before insert or update on public.profiles
  for each row execute function public.protect_profile_country_columns();

-- 4.2 Minimal table privileges: anon/authenticated keep only what RLS needs.
revoke truncate, references, trigger on table public.profiles from public;
revoke truncate, references, trigger on table public.country_change_requests from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke truncate, references, trigger on table public.profiles from anon';
    execute 'revoke truncate, references, trigger on table public.country_change_requests from anon';
    execute 'revoke insert, update, delete, truncate on table public.country_change_requests from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke truncate, references, trigger on table public.profiles from authenticated';
    execute 'revoke truncate, references, trigger on table public.country_change_requests from authenticated';
    execute 'revoke insert, update, delete, truncate on table public.country_change_requests from authenticated';
  end if;
end $$;

-- 4.3 profiles RLS UPDATE policy (own row or admin) with the country-signature
--     WITH CHECK (same as 003) — members can still edit normal profile fields
--     but a direct country change is rejected by both the trigger and RLS.
drop policy if exists profiles_update_own_admin on public.profiles;
create policy profiles_update_own_admin on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (
    (id = auth.uid() or public.is_admin())
    and (
      public.is_admin()
      or public.is_privileged_context()
      or (coalesce(country_code, '') || '|' || country_status || '|' || coalesce(country_updated_at::text, ''))
           = coalesce(public.profile_country_signature(auth.uid()), '|unverified|')
    )
  );
