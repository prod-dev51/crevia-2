-- =============================================================================
-- Crevia 2.0 — Country / Flag Display System (idempotent, non-destructive)
-- =============================================================================
-- File:   supabase/003_country_system.sql
-- Target: The Crevia 2.0 Supabase project ONLY (never Crevia v1.0).
-- Apply:  AFTER supabase/000_phase0_schema.sql → 001 → 002.
-- Safe to re-run. Never drops data, never overwrites admin-edited rows.
-- If 000/001/002 are re-run later, re-run 003 afterwards as well.
--
-- Operating policy (user-approved):
--   · Country flags are PUBLIC for every member by default — there is NO hide
--     option anywhere in Settings or profile editing.
--   · Connection / residence region ONLY — NOT verified nationality or
--     citizenship. Raw IP, city and street address are NEVER publicly displayed.
--   · Server-managed ONLY: members can never edit country_code / country_status
--     directly (BEFORE trigger + RLS WITH CHECK block direct PATCH/INSERT).
--   · Members request a correction or relocation review; an admin approves or
--     rejects it (audited + user notified).
--   · VPN / proxy / Tor suspected connections are flagged (country_status =
--     'vpn_flagged') instead of auto-confirming a spoofed country. VPN use
--     alone NEVER suspends an account. Moderation is strictly based on policy
--     violations, never nationality or language.
--   · Country check adapter is zero-cost, header-based (Edge Function
--     country-check) — no paid VPN/geo API is called.
--
-- Contents
--   1. profiles.country_code / country_status / country_updated_at (+ checks)
--   2. public.country_change_requests table, indexes, RLS
--   3. public.public_profiles view → exposes country_code + country_status
--      (no email, no raw IP, no city, no street address)
--   4. Server-managed guard: protect_profile_country_columns() trigger +
--      RLS WITH CHECK snapshot on profiles_update_own_admin
--   5. RPCs
--        submit_country_change_request(p_requested_country_code, p_reason)
--        admin_review_country_request(p_request_id, p_decision, p_admin_note)
--        admin_set_user_country(p_user_id, p_country_code, p_status, p_reason)
--        apply_country_check(p_user_id, p_country_code, p_vpn_suspected)
--          → service_role / Edge Function country-check ONLY
--        profile_country_signature(p_uid)  (RLS helper)
--   6. Grants
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Country columns on profiles (server-managed; default = unverified)
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists country_code text,
  add column if not exists country_status text not null default 'unverified',
  add column if not exists country_updated_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_country_code_format'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_country_code_format
      check (country_code is null or country_code ~ '^[A-Z]{2}$');
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_country_status_check'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_country_status_check
      check (country_status in ('verified', 'unverified', 'vpn_flagged'));
  end if;
end $$;

comment on column public.profiles.country_code is
  'ISO-3166-1 alpha-2 connection/residence country code (uppercase) detected from the network or verified by an admin. NOT verified nationality or citizenship. Server-managed only.';
comment on column public.profiles.country_status is
  'verified = connection country confirmed (trusted header or admin review) · unverified = not confirmed yet · vpn_flagged = VPN/proxy/Tor suspected, auto-confirmation held for review. VPN alone never suspends an account.';
comment on column public.profiles.country_updated_at is
  'When country_code / country_status was last written by the server. Server-managed only.';


-- -----------------------------------------------------------------------------
-- 2. Country change requests (relocation / misdetection review queue)
-- -----------------------------------------------------------------------------
create table if not exists public.country_change_requests (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references public.profiles(id) on delete cascade,
  current_country_code text check (current_country_code is null or current_country_code ~ '^[A-Z]{2}$'),
  requested_country_code text not null check (requested_country_code ~ '^[A-Z]{2}$'),
  reason               text check (reason is null or char_length(reason) <= 500),
  status               text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note           text check (admin_note is null or char_length(admin_note) <= 500),
  reviewed_by          uuid references public.profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  reviewed_at          timestamptz
);

-- Idempotent upgrades if an earlier draft of the table already existed.
alter table public.country_change_requests
  add column if not exists reviewed_by uuid references public.profiles(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists admin_note text;

create index if not exists country_change_requests_user_idx
  on public.country_change_requests (user_id, created_at desc);
create index if not exists country_change_requests_status_idx
  on public.country_change_requests (status, created_at desc);

-- At most ONE pending request per member (a rejected/approved request frees a slot).
create unique index if not exists country_change_requests_one_pending
  on public.country_change_requests (user_id)
  where status = 'pending';

alter table public.country_change_requests enable row level security;

-- Members read only their own requests; admins read every request.
drop policy if exists country_change_requests_select_own_admin on public.country_change_requests;
create policy country_change_requests_select_own_admin on public.country_change_requests
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- No INSERT / UPDATE / DELETE policies for authenticated or anon:
-- every write goes through the audited SECURITY DEFINER RPCs below, so a
-- member can never self-approve or tamper with a request.
revoke all on table public.country_change_requests from anon;
revoke insert, update, delete, truncate on table public.country_change_requests from authenticated;
grant select on table public.country_change_requests to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, update, delete on table public.country_change_requests to service_role';
  end if;
end $$;

comment on table public.country_change_requests is
  'Member-submitted relocation / misdetection review requests for the public connection country. Reviewed by an admin only (audited in admin_audit_logs). Never stores IP, city or address.';


-- -----------------------------------------------------------------------------
-- 3. public_profiles view — exposes country_code + country_status ONLY
--    (no email, no raw IP, no city, no street address, no country_updated_at)
-- -----------------------------------------------------------------------------
create or replace view public.public_profiles as
select
  p.id,
  p.handle,
  p.display_name,
  p.avatar_url,
  p.bio,
  e.plan_code,
  p.created_at,
  b.slug as blog_slug,
  (b.id is not null) as has_public_blog,
  p.country_code,
  p.country_status
from public.profiles p
left join lateral public.get_effective_entitlements(p.id) e on true
left join public.blogs b on b.owner_id = p.id and b.is_public and not b.is_suspended
where p.status = 'active';

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select on public.public_profiles to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant select on public.public_profiles to anon';
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 4. Server-managed guard
--    4.1 BEFORE INSERT/UPDATE trigger — blocks member self-modification of
--        country_code / country_status / country_updated_at (SQLSTATE 42501).
--    4.2 RLS WITH CHECK on profiles_update_own_admin — compares the NEW row's
--        country signature with the stored row so a direct PATCH that changes
--        any of the three columns is rejected even if the trigger were missing.
-- -----------------------------------------------------------------------------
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

-- 4.2 Stored-row country signature for the RLS WITH CHECK (SECURITY DEFINER so
--     the policy read does not recurse into profiles RLS). Returns NULL unless
--     the caller is the profile owner or an admin.
create or replace function public.profile_country_signature(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
           when p.id = auth.uid() or public.is_admin()
             then coalesce(p.country_code, '') || '|' || p.country_status || '|' || coalesce(p.country_updated_at::text, '')
           else null
         end
    from public.profiles p
   where p.id = p_uid;
$$;

revoke all on function public.profile_country_signature(uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.profile_country_signature(uuid) to authenticated';
  end if;
end $$;

-- 4.3 Re-create the own-row UPDATE policy with the country-signature WITH CHECK.
--     Members can still edit display_name / bio / avatar_url / user_preferences /
--     handle etc. — but any direct change to the three country columns fails.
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


-- -----------------------------------------------------------------------------
-- 5. RPCs
-- -----------------------------------------------------------------------------

-- 5.1 Member submits a relocation / misdetection review request.
--     Returns the new request id. One pending request per member at a time.
create or replace function public.submit_country_change_request(
  p_requested_country_code text,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_code text := upper(trim(coalesce(p_requested_country_code, '')));
  v_reason text := trim(coalesce(p_reason, ''));
  v_recent integer := 0;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;

  if v_code !~ '^[A-Z]{2}$' then
    raise exception 'invalid_country_code' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 1 or char_length(v_reason) > 500 then
    raise exception 'invalid_reason' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.country_change_requests
     where user_id = v_uid and status = 'pending'
  ) then
    raise exception 'country_request_already_pending' using errcode = 'P0001';
  end if;

  -- Light throttle: max 5 requests per member per rolling hour.
  select count(*) into v_recent
    from public.country_change_requests
   where user_id = v_uid
     and created_at > now() - interval '1 hour';
  if v_recent >= 5 then
    raise exception 'country_request_rate_limited' using errcode = 'P0001';
  end if;

  insert into public.country_change_requests
    (user_id, current_country_code, requested_country_code, reason, status)
  values
    (v_uid, v_prof.country_code, v_code, v_reason, 'pending')
  returning id into v_id;

  -- Admin inbox notification (recipient_role = 'admin', recipient_id NULL).
  insert into public.notifications
    (recipient_role, recipient_id, type, title, body, link, payload_json)
  values
    ('admin', null, 'system',
     'Country change request: ' || coalesce('@' || v_prof.handle, v_prof.email, 'member') || ' → ' || v_code,
     left(v_reason, 400),
     '/admin/country',
     jsonb_build_object('action', 'country_change_request', 'request_id', v_id,
                        'user_id', v_uid, 'requested_country_code', v_code,
                        'current_country_code', v_prof.country_code));

  return v_id;
end;
$$;


-- 5.2 Admin approves or rejects a pending request (is_admin() only).
--     Approve → profiles.country_code = requested, country_status = 'verified',
--               user notified, audited in admin_audit_logs.
--     Reject  → profile untouched, user notified with the note, audited.
create or replace function public.admin_review_country_request(
  p_request_id uuid,
  p_decision text,
  p_admin_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req public.country_change_requests%rowtype;
  v_prof public.profiles%rowtype;
  v_decision text := lower(trim(coalesce(p_decision, '')));
  v_note text := nullif(left(trim(coalesce(p_admin_note, '')), 500), '');
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;

  if v_decision in ('approve', 'approved') then
    v_decision := 'approved';
  elsif v_decision in ('reject', 'rejected') then
    v_decision := 'rejected';
  else
    raise exception 'invalid_decision' using errcode = 'P0001';
  end if;

  select * into v_req from public.country_change_requests where id = p_request_id for update;
  if not found then
    raise exception 'country_request_not_found' using errcode = 'P0001';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'country_request_not_pending' using errcode = 'P0001';
  end if;

  select * into v_prof from public.profiles where id = v_req.user_id for update;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;

  if v_decision = 'approved' then
    perform set_config('app.internal_write', 'on', true);
    update public.profiles
       set country_code = v_req.requested_country_code,
           country_status = 'verified',
           country_updated_at = now()
     where id = v_req.user_id;
    perform set_config('app.internal_write', 'off', true);

    update public.country_change_requests
       set status = 'approved',
           admin_note = v_note,
           reviewed_by = auth.uid(),
           reviewed_at = now()
     where id = p_request_id;

    perform public.notify_user(
      v_req.user_id,
      'system',
      'Country change approved: ' || v_req.requested_country_code,
      coalesce(v_note, 'Your public connection country is now ' || v_req.requested_country_code || ' (verified).'),
      '/settings?panel=country',
      jsonb_build_object('action', 'country_change_approved', 'request_id', p_request_id, 'country_code', v_req.requested_country_code)
    );

    perform public.write_admin_audit(
      'country.request.approve', 'country_change_request', p_request_id::text,
      jsonb_build_object('user_id', v_req.user_id, 'handle', v_prof.handle,
                         'previous_country_code', v_prof.country_code,
                         'previous_country_status', v_prof.country_status,
                         'country_code', v_req.requested_country_code, 'admin_note', v_note)
    );

    return jsonb_build_object('id', p_request_id, 'status', 'approved',
                              'country_code', v_req.requested_country_code, 'country_status', 'verified');
  else
    update public.country_change_requests
       set status = 'rejected',
           admin_note = v_note,
           reviewed_by = auth.uid(),
           reviewed_at = now()
     where id = p_request_id;

    perform public.notify_user(
      v_req.user_id,
      'system',
      'Country change request not approved',
      coalesce(v_note, 'Your country change request was reviewed and not approved. Your public country stays the same.'),
      '/settings?panel=country',
      jsonb_build_object('action', 'country_change_rejected', 'request_id', p_request_id)
    );

    perform public.write_admin_audit(
      'country.request.reject', 'country_change_request', p_request_id::text,
      jsonb_build_object('user_id', v_req.user_id, 'handle', v_prof.handle,
                         'requested_country_code', v_req.requested_country_code, 'admin_note', v_note)
    );

    return jsonb_build_object('id', p_request_id, 'status', 'rejected',
                              'country_code', v_prof.country_code, 'country_status', v_prof.country_status);
  end if;
end;
$$;


-- 5.3 Admin directly sets a member's country / status (is_admin() only, audited).
--     Used for misdetection fixes and verified corrections. Never suspends.
create or replace function public.admin_set_user_country(
  p_user_id uuid,
  p_country_code text,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prof public.profiles%rowtype;
  v_code text := nullif(upper(trim(coalesce(p_country_code, ''))), '');
  v_status text := lower(trim(coalesce(p_status, '')));
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 500), '');
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;

  if v_status not in ('verified', 'unverified', 'vpn_flagged') then
    raise exception 'invalid_country_status' using errcode = 'P0001';
  end if;
  if v_code is not null and v_code !~ '^[A-Z]{2}$' then
    raise exception 'invalid_country_code' using errcode = 'P0001';
  end if;
  if v_status = 'verified' and v_code is null then
    raise exception 'country_code_required' using errcode = 'P0001';
  end if;

  select * into v_prof from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;

  perform set_config('app.internal_write', 'on', true);
  update public.profiles
     set country_code = v_code,
         country_status = v_status,
         country_updated_at = now()
   where id = p_user_id;
  perform set_config('app.internal_write', 'off', true);

  perform public.write_admin_audit(
    'country.set', 'profile', p_user_id::text,
    jsonb_build_object('handle', v_prof.handle,
                       'old_country_code', v_prof.country_code, 'old_country_status', v_prof.country_status,
                       'country_code', v_code, 'country_status', v_status, 'reason', v_reason)
  );

  perform public.notify_user(
    p_user_id,
    'system',
    'Your public country was updated by an admin',
    coalesce(v_reason, 'An admin updated your public connection country.') || ' (' || v_status || ')',
    '/settings?panel=country',
    jsonb_build_object('action', 'country_set', 'country_code', v_code, 'country_status', v_status)
  );

  return jsonb_build_object('user_id', p_user_id, 'country_code', v_code, 'country_status', v_status);
end;
$$;


-- 5.4 Edge Function country-check backend (service_role ONLY).
--     · Valid ISO-2 header code + not VPN suspected:
--         - already verified → NEVER auto-overwritten (locked, changed = false)
--         - otherwise → country_code set, country_status = 'verified'
--     · VPN / proxy / Tor suspected:
--         - country_status = 'vpn_flagged', spoofed country NOT auto-confirmed
--         - the account is NEVER suspended here (status column untouched)
--     · No usable signal → state unchanged (stays unverified)
--     Raw IP / city / detailed location are never passed in or stored.
create or replace function public.apply_country_check(
  p_user_id uuid,
  p_country_code text,
  p_vpn_suspected boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prof public.profiles%rowtype;
  v_code text := nullif(upper(trim(coalesce(p_country_code, ''))), '');
  v_vpn boolean := coalesce(p_vpn_suspected, false);
  v_changed boolean := false;
begin
  if not public.is_privileged_context() then
    raise exception 'service_role_only' using errcode = '42501';
  end if;

  -- T1 = Tor (Cloudflare), XX = unknown — never treated as a country.
  if v_code is not null and (v_code !~ '^[A-Z]{2}$' or v_code in ('XX', 'T1')) then
    v_code := null;
  end if;

  select * into v_prof from public.profiles where id = p_user_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  -- 1) A verified country is locked from automatic changes.
  if v_prof.country_status = 'verified' and v_prof.country_code is not null then
    return jsonb_build_object('ok', true,
                              'country_code', v_prof.country_code, 'country_status', v_prof.country_status,
                              'changed', false, 'locked', true);
  end if;

  -- 2) VPN / proxy / Tor suspected → hold auto-confirmation and flag for review.
  if v_vpn then
    if v_prof.country_status is distinct from 'vpn_flagged' then
      perform set_config('app.internal_write', 'on', true);
      update public.profiles
         set country_status = 'vpn_flagged',
             country_updated_at = now()
       where id = p_user_id;
      perform set_config('app.internal_write', 'off', true);
      v_changed := true;
    end if;
    return jsonb_build_object('ok', true,
                              'country_code', v_prof.country_code, 'country_status', 'vpn_flagged',
                              'changed', v_changed, 'locked', false, 'reason', 'vpn_suspected');
  end if;

  -- 3) No usable country signal → keep the current state.
  if v_code is null then
    return jsonb_build_object('ok', true,
                              'country_code', v_prof.country_code, 'country_status', v_prof.country_status,
                              'changed', false, 'locked', false, 'reason', 'no_country_signal');
  end if;

  -- 4) Clean connection with a trusted header country → auto-confirm.
  perform set_config('app.internal_write', 'on', true);
  update public.profiles
     set country_code = v_code,
         country_status = 'verified',
         country_updated_at = now()
   where id = p_user_id;
  perform set_config('app.internal_write', 'off', true);

  return jsonb_build_object('ok', true,
                            'country_code', v_code, 'country_status', 'verified',
                            'changed', true, 'locked', false);
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Grants — revoke default PUBLIC execute, grant only where intended
-- -----------------------------------------------------------------------------
revoke all on function public.submit_country_change_request(text, text) from public;
revoke all on function public.admin_review_country_request(uuid, text, text) from public;
revoke all on function public.admin_set_user_country(uuid, text, text, text) from public;
revoke all on function public.apply_country_check(uuid, text, boolean) from public;
revoke all on function public.profile_country_signature(uuid) from public;
revoke all on function public.protect_profile_country_columns() from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.submit_country_change_request(text, text) to authenticated';
    execute 'grant execute on function public.admin_review_country_request(uuid, text, text) to authenticated';
    execute 'grant execute on function public.admin_set_user_country(uuid, text, text, text) to authenticated';
    execute 'grant execute on function public.profile_country_signature(uuid) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.submit_country_change_request(text, text) from anon';
    execute 'revoke all on function public.admin_review_country_request(uuid, text, text) from anon';
    execute 'revoke all on function public.admin_set_user_country(uuid, text, text, text) from anon';
    execute 'revoke all on function public.apply_country_check(uuid, text, boolean) from anon';
    execute 'revoke all on function public.profile_country_signature(uuid) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.apply_country_check(uuid, text, boolean) to service_role';
    execute 'grant execute on function public.admin_review_country_request(uuid, text, text) to service_role';
    execute 'grant execute on function public.admin_set_user_country(uuid, text, text, text) to service_role';
  end if;
end $$;
