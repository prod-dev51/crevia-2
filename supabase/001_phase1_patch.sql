-- =============================================================================
-- Crevia 2.0 — Phase 1 Patch (idempotent, non-destructive)
-- =============================================================================
-- File:    supabase/001_phase1_patch.sql
-- Target:  The Crevia 2.0 Supabase project ONLY (never Crevia v1.0).
-- Apply:   AFTER supabase/000_phase0_schema.sql.
-- Safe to re-run. Never drops data, never overwrites admin-edited rows.
-- If 000 is re-run later, re-run 001 afterwards as well.
--
-- Contents
--   1. profiles.user_preferences (jsonb, default '{}') — Settings persistence
--   2. support_tickets.category: add 'feature' (feature requests)
--   3. submit_support_ticket() RPC + extra INSERT policy so that PENDING,
--      REJECTED and SUSPENDED users can contact support (000 only allowed
--      active profiles to insert tickets).
--   4. admin_suspend_user() / admin_unsuspend_user() RPCs — audited + notified
--   5. crevia2-avatars Storage bucket + owner-folder RLS policies
--      (skipped gracefully when the Supabase `storage` schema is absent)
--   6. Grants (EXECUTE revoked from PUBLIC, granted only to authenticated)
--   7. Ad-supported free platform (NO paid subscriptions): ads safety-gate
--      columns on platform_settings, public.ad_slots table + seed (4
--      non-intrusive slots), admin-only RLS + audit trigger, and the
--      public-safe public.public_ad_settings view.
--      NOTE: plans / subscriptions / billing_events from 000 are preserved
--      (deactivated, never dropped). billing_enabled stays false.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Settings preferences column on profiles (synced across devices)
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists user_preferences jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_user_preferences_object'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_user_preferences_object
      check (jsonb_typeof(user_preferences) = 'object' and pg_column_size(user_preferences) <= 8192);
  end if;
end $$;

comment on column public.profiles.user_preferences is
  'Per-user Settings preferences (theme, font size, notification toggles, quiet hours, autoplay, writing prefs). Self-service editable; never contains secrets.';


-- -----------------------------------------------------------------------------
-- 2. support_tickets.category — allow 'feature' (feature requests)
-- -----------------------------------------------------------------------------
alter table public.support_tickets
  drop constraint if exists support_tickets_category_check;

alter table public.support_tickets
  add constraint support_tickets_category_check
  check (category in ('general','account','bug','billing','abuse','other','feature'));


-- -----------------------------------------------------------------------------
-- 3. Contact Support from ANY authenticated account state
--    (pending / rejected / suspended users must be able to reach the admin)
-- -----------------------------------------------------------------------------

-- 3.1 Extra permissive INSERT policy (OR-ed with 000's active-only policy, so
--     re-running 000 later does not break pending users' support access).
drop policy if exists support_tickets_insert_own_any_status on public.support_tickets;
create policy support_tickets_insert_own_any_status on public.support_tickets
  for insert to authenticated with check (
    user_id = auth.uid()
    and status = 'open'
    and admin_reply is null
    and replied_by is null
  );

-- 3.2 SECURITY DEFINER RPC — validates input, pulls email from the profile,
--     inserts the ticket (the AFTER INSERT trigger notifies the admin inbox).
--     A light per-user throttle blocks ticket flooding.
create or replace function public.submit_support_ticket(
  p_subject text,
  p_message text,
  p_category text default 'general'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_subject text := trim(coalesce(p_subject, ''));
  v_message text := trim(coalesce(p_message, ''));
  v_category text := lower(trim(coalesce(nullif(p_category, ''), 'general')));
  v_recent integer;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;

  if char_length(v_subject) < 1 or char_length(v_subject) > 200 then
    raise exception 'invalid_subject' using errcode = 'P0001';
  end if;
  if char_length(v_message) < 1 or char_length(v_message) > 5000 then
    raise exception 'invalid_message' using errcode = 'P0001';
  end if;
  if v_category not in ('general','account','bug','billing','abuse','other','feature') then
    v_category := 'general';
  end if;

  -- Throttle: max 10 tickets per user per rolling hour.
  select count(*) into v_recent
    from public.support_tickets
   where user_id = v_uid
     and created_at > now() - interval '1 hour';
  if v_recent >= 10 then
    raise exception 'support_rate_limited' using errcode = 'P0001';
  end if;

  insert into public.support_tickets (user_id, email, subject, category, message, status)
  values (v_uid, coalesce(v_prof.email, ''), v_subject, v_category, v_message, 'open')
  returning id into v_id;

  return v_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Admin suspend / unsuspend RPCs (audited + user notified)
-- -----------------------------------------------------------------------------
create or replace function public.admin_suspend_user(
  p_user_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prof public.profiles%rowtype;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 500), '');
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;

  select * into v_prof from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'cannot_suspend_self' using errcode = 'P0001';
  end if;
  if v_prof.role = 'admin' then
    raise exception 'cannot_suspend_admin' using errcode = 'P0001';
  end if;
  if v_prof.status = 'suspended' then
    raise exception 'already_suspended' using errcode = 'P0001';
  end if;
  if v_prof.status not in ('active', 'pending') then
    raise exception 'profile_not_suspendable:%', v_prof.status using errcode = 'P0001';
  end if;

  perform set_config('app.internal_write', 'on', true);
  update public.profiles set status = 'suspended' where id = p_user_id;
  update public.blogs set is_suspended = true where owner_id = p_user_id;
  perform set_config('app.internal_write', 'off', true);

  perform public.write_admin_audit(
    'user.suspend', 'profile', p_user_id::text,
    jsonb_build_object('reason', v_reason, 'previous_status', v_prof.status, 'handle', v_prof.handle)
  );

  perform public.notify_user(
    p_user_id, 'system',
    'Your Crevia 2.0 account has been suspended',
    coalesce(v_reason, 'Your account was suspended by an admin. Contact Support if you believe this is a mistake.'),
    '/settings',
    jsonb_build_object('action', 'suspend')
  );
end;
$$;

create or replace function public.admin_unsuspend_user(
  p_user_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prof public.profiles%rowtype;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 500), '');
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;

  select * into v_prof from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;
  if v_prof.status <> 'suspended' then
    raise exception 'not_suspended:%', v_prof.status using errcode = 'P0001';
  end if;

  -- The profiles BEFORE UPDATE trigger enforces max_beta_members here:
  -- if the beta is full, this raises beta_member_cap_reached and nothing changes.
  perform set_config('app.internal_write', 'on', true);
  update public.profiles set status = 'active' where id = p_user_id;
  update public.blogs set is_suspended = false where owner_id = p_user_id;
  perform set_config('app.internal_write', 'off', true);

  perform public.write_admin_audit(
    'user.unsuspend', 'profile', p_user_id::text,
    jsonb_build_object('reason', v_reason, 'handle', v_prof.handle)
  );

  perform public.notify_user(
    p_user_id, 'system',
    'Your Crevia 2.0 account has been reinstated',
    coalesce(v_reason, 'Your account is active again. Welcome back!'),
    '/my-blog',
    jsonb_build_object('action', 'unsuspend')
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Avatar bucket (crevia2-avatars) + owner-folder Storage RLS
--    Path convention: {auth.uid()}/avatar-<timestamp>.<ext>
--    Public read (avatars are shown on public profile pages); writes are
--    restricted to the owner's own folder.
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('crevia2-avatars', 'crevia2-avatars', true, 5242880,
            array['image/png','image/jpeg','image/webp','image/gif'])
    on conflict (id) do nothing;

    execute 'drop policy if exists crevia2_avatars_public_read on storage.objects';
    execute $p$create policy crevia2_avatars_public_read on storage.objects
      for select to anon, authenticated using (bucket_id = 'crevia2-avatars')$p$;

    execute 'drop policy if exists crevia2_avatars_insert_own on storage.objects';
    execute $p$create policy crevia2_avatars_insert_own on storage.objects
      for insert to authenticated with check (
        bucket_id = 'crevia2-avatars'
        and (storage.foldername(name))[1] = auth.uid()::text
      )$p$;

    execute 'drop policy if exists crevia2_avatars_update_own on storage.objects';
    execute $p$create policy crevia2_avatars_update_own on storage.objects
      for update to authenticated
      using (bucket_id = 'crevia2-avatars' and (storage.foldername(name))[1] = auth.uid()::text)
      with check (bucket_id = 'crevia2-avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;

    execute 'drop policy if exists crevia2_avatars_delete_own on storage.objects';
    execute $p$create policy crevia2_avatars_delete_own on storage.objects
      for delete to authenticated
      using (bucket_id = 'crevia2-avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;

    raise notice 'crevia2-avatars bucket and Storage policies are in place.';
  else
    raise notice 'storage schema not present - skipping crevia2-avatars bucket/RLS (apply on Supabase to enable avatar uploads).';
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 6. Grants — revoke default PUBLIC execute, grant only to authenticated
-- -----------------------------------------------------------------------------
revoke all on function public.submit_support_ticket(text, text, text) from public;
revoke all on function public.admin_suspend_user(uuid, text) from public;
revoke all on function public.admin_unsuspend_user(uuid, text) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.submit_support_ticket(text, text, text) to authenticated';
    execute 'grant execute on function public.admin_suspend_user(uuid, text) to authenticated';
    execute 'grant execute on function public.admin_unsuspend_user(uuid, text) to authenticated';
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 7. Ad-supported free platform — safety gate + modular ad slots
--    Crevia 2.0 is 100% free (no paid tiers). Future revenue comes from
--    non-intrusive ads ONLY after BOTH ads_enabled AND ads_approved are true.
--    plans / subscriptions / billing_events stay in the database untouched.
-- -----------------------------------------------------------------------------

-- 7.1 Safety-gate + provider columns on platform_settings (default: OFF)
alter table public.platform_settings
  add column if not exists ads_enabled boolean not null default false,
  add column if not exists ads_approved boolean not null default false,
  add column if not exists ad_provider text not null default 'none',
  add column if not exists ad_affiliate_categories jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'platform_settings_ad_provider_check'
       and conrelid = 'public.platform_settings'::regclass
  ) then
    alter table public.platform_settings
      add constraint platform_settings_ad_provider_check
      check (ad_provider in ('none', 'google_adsense', 'affiliate'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'platform_settings_ad_affiliate_categories_check'
       and conrelid = 'public.platform_settings'::regclass
  ) then
    alter table public.platform_settings
      add constraint platform_settings_ad_affiliate_categories_check
      check (jsonb_typeof(ad_affiliate_categories) = 'array');
  end if;
end $$;

-- 7.2 Pre-defined, non-intrusive ad slots ONLY (no video ads, no interstitials).
create table if not exists public.ad_slots (
  key         text primary key check (key in ('home_feed', 'blog_list', 'post_bottom', 'desktop_sidebar')),
  label       text not null,
  description text,
  is_enabled  boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null
);

insert into public.ad_slots (key, label, description, is_enabled, sort_order) values
  ('home_feed',       'Home feed inline',    'Inline slot between posts in the unified home feed (Phase 2).', true, 1),
  ('blog_list',       'Blog list inline',    'Inline slot inside blog lists / Explore (Phase 2).', true, 2),
  ('post_bottom',     'Below post content',  'Non-intrusive slot under a post or blog body.', true, 3),
  ('desktop_sidebar', 'Desktop sidebar',     'Right-hand sidebar on screens 1024px and wider.', true, 4)
on conflict (key) do nothing;

alter table public.ad_slots enable row level security;

drop policy if exists ad_slots_select_public on public.ad_slots;
create policy ad_slots_select_public on public.ad_slots
  for select to anon, authenticated using (true);

drop policy if exists ad_slots_insert_admin on public.ad_slots;
create policy ad_slots_insert_admin on public.ad_slots
  for insert to authenticated with check (public.is_admin());

drop policy if exists ad_slots_update_admin on public.ad_slots;
create policy ad_slots_update_admin on public.ad_slots
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists ad_slots_delete_admin on public.ad_slots;
create policy ad_slots_delete_admin on public.ad_slots
  for delete to authenticated using (public.is_admin());

drop trigger if exists ad_slots_set_updated_at on public.ad_slots;
create trigger ad_slots_set_updated_at before update on public.ad_slots
  for each row execute function public.set_updated_at();

-- 7.3 Audit every ad slot change (append-only admin_audit_logs).
create or replace function public.audit_ad_slot_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'ad_slots.' || lower(tg_op), 'ad_slot', coalesce(to_jsonb(new) ->> 'key', to_jsonb(old) ->> 'key'),
          jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new)));
  return null;
end;
$$;

drop trigger if exists ad_slots_audit on public.ad_slots;
create trigger ad_slots_audit after insert or update or delete on public.ad_slots
  for each row execute function public.audit_ad_slot_change();

-- 7.4 Public-safe ad configuration (readable by anon for public pages).
--     Exposes ONLY whether ads are live, the provider id and slot switches.
create or replace view public.public_ad_settings as
select
  ps.ads_enabled,
  ps.ads_approved,
  ps.ad_provider,
  ps.ad_affiliate_categories,
  (ps.ads_enabled and ps.ads_approved and ps.ad_provider <> 'none') as ads_live,
  coalesce((
    select jsonb_agg(jsonb_build_object('key', s.key, 'is_enabled', s.is_enabled, 'sort_order', s.sort_order) order by s.sort_order)
      from public.ad_slots s
  ), '[]'::jsonb) as slots
from public.platform_settings ps
where ps.id = 1;

revoke all on public.public_ad_settings from public;

-- 7.5 Grants for the new table/view/function
do $$
declare r record;
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select, insert, update, delete on public.ad_slots to authenticated';
    execute 'grant select on public.public_ad_settings to authenticated';
    for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'audit_ad_slot_change' loop
      execute 'revoke all on function ' || r.sig || ' from public';
    end loop;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant select on public.public_ad_settings to anon';
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 8. Personal dashboard stats (FREE for all members) — drawer & stats view
--    Visitor counts come from public.analytics_events (no raw IPs; anonymous
--    random visitor_key in metadata_json when signed out). Honest zeros when
--    no events exist. Content counts are the caller's own rows.
-- -----------------------------------------------------------------------------
create or replace function public.get_my_blog_stats(p_days integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_blog uuid;
  v_days integer := greatest(1, least(31, coalesce(p_days, 7)));
  v_today date := (now() at time zone 'utc')::date;
  v_days_json jsonb;
  v_today_views integer := 0;
  v_today_visitors integer := 0;
  v_total_views integer := 0;
  v_total_visitors integer := 0;
  v_posts integer := 0;
  v_photos integer := 0;
  v_videos integer := 0;
  v_bookmarks integer := 0;
  v_likes integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select id into v_blog from public.blogs where owner_id = v_uid limit 1;

  if v_blog is not null then
    with ev as (
      select ae.created_at,
             coalesce(nullif(ae.metadata_json ->> 'visitor_key', ''), ae.user_id::text, ae.id::text) as visitor
        from public.analytics_events ae
       where ae.blog_id = v_blog
         and ae.event_type in ('blog_view', 'page_view', 'post_view')
    )
    select
      coalesce(count(*) filter (where (ev.created_at at time zone 'utc')::date = v_today), 0)::int,
      coalesce(count(distinct ev.visitor) filter (where (ev.created_at at time zone 'utc')::date = v_today), 0)::int,
      coalesce(count(*), 0)::int,
      coalesce(count(distinct ev.visitor), 0)::int
    into v_today_views, v_today_visitors, v_total_views, v_total_visitors
    from ev;

    select coalesce(jsonb_agg(jsonb_build_object(
             'date', to_char(d.day, 'YYYY-MM-DD'),
             'views', coalesce(ev.cnt, 0),
             'visitors', coalesce(ev.uv, 0)
           ) order by d.day), '[]'::jsonb)
      into v_days_json
      from generate_series(v_today - (v_days - 1), v_today, interval '1 day') as d(day)
      left join (
        select (ae.created_at at time zone 'utc')::date as day,
               count(*)::int as cnt,
               count(distinct coalesce(nullif(ae.metadata_json ->> 'visitor_key', ''), ae.user_id::text, ae.id::text))::int as uv
          from public.analytics_events ae
         where ae.blog_id = v_blog
           and ae.event_type in ('blog_view', 'page_view', 'post_view')
         group by 1
      ) ev on ev.day = d.day::date;
  else
    select coalesce(jsonb_agg(jsonb_build_object('date', to_char(d.day, 'YYYY-MM-DD'), 'views', 0, 'visitors', 0) order by d.day), '[]'::jsonb)
      into v_days_json
      from generate_series(v_today - (v_days - 1), v_today, interval '1 day') as d(day);
  end if;

  select count(*)::int into v_posts from public.posts where author_id = v_uid;
  select count(*)::int into v_photos from public.media_uploads where user_id = v_uid and not is_deleted and kind = 'image';
  select count(*)::int into v_videos from public.media_uploads where user_id = v_uid and not is_deleted and kind = 'video';
  select count(*)::int into v_bookmarks from public.bookmarks where user_id = v_uid;
  select count(*)::int into v_likes from public.likes where user_id = v_uid;

  return jsonb_build_object(
    'has_blog', v_blog is not null,
    'today_views', v_today_views,
    'today_visitors', v_today_visitors,
    'total_views', v_total_views,
    'total_visitors', v_total_visitors,
    'days', v_days_json,
    'posts_count', v_posts,
    'photos_count', v_photos,
    'videos_count', v_videos,
    'bookmarks_count', v_bookmarks,
    'likes_count', v_likes
  );
end;
$$;

revoke all on function public.get_my_blog_stats(integer) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.get_my_blog_stats(integer) to authenticated';
  end if;
end $$;
