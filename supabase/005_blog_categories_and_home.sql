-- =============================================================================
-- Crevia 2.0 — Blog Categories + Home Customization + 3 Default Honeybee Avatars
-- (idempotent, non-destructive)
-- =============================================================================
-- File:   supabase/005_blog_categories_and_home.sql
-- Target: The Crevia 2.0 Supabase project ONLY (never Crevia v1.0).
-- Apply:  AFTER 000 → 001 → 002 → 003 → 004. Safe to re-run (no data is dropped).
-- If 000–004 are re-run later, re-run 005 afterwards as well.
--
-- Design rules (owner requests #74657 #74590):
--   · 3 default member honeybee avatars live as static SVG files
--     (assets/avatars/bee-mint.svg · bee-honey.svg · bee-bluegray.svg).
--     profiles.default_avatar_key stores WHICH file to use → 0 bytes of member
--     storage quota. profiles.avatar_url (custom upload) always wins; clearing
--     avatar_url restores the chosen default honeybee (bee-mint by default).
--   · blogs gains cover_url (exists) + theme_bg · theme_accent · default_view_mode.
--   · blog_categories: per-blog categories with sort_order · visibility
--     (public | friends | private) · rec_topic (shared content topic used for
--     $-free post recommendations) and one protected default category per blog.
--   · posts.category_id → blog_categories(id). Deleting a category moves its
--     posts to the blog's default category automatically; the default category
--     can never be deleted.
--   · Every write goes through SECURITY DEFINER RPCs (owner-only checks inside);
--     direct table writes are blocked with RLS + revoked grants.
--   · Non-public categories (friends / private) stay excluded from Search and
--     from the public Home feed / recommendations via RLS + get_home_feed.
--
-- Contents
--   1. profiles.default_avatar_key · blogs theme columns · posts.category_id
--   2. blog_categories table + indexes + RLS + grants
--   3. Helpers (valid_rec_topic · blog_category_is_readable)
--   4. Post readability v3 (category visibility aware) + posts RLS
--   5. Triggers (default category per new blog · category belongs to post's blog)
--   6. Backfill existing blogs + posts (idempotent)
--   7. RPCs: create_blog_category · update_blog_category · reorder_blog_categories
--           delete_blog_category · update_blog_home · get_blog_public_stats
--   8. public_profiles view (+ default_avatar_key)
--   9. get_home_feed v2 (+ author_default_avatar_key · category visibility · rec_topic)
--  10. Grants
--
-- No demo/seed posts or categories live in this file (default categories are
-- created per existing blog only so the data model stays consistent).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Columns
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists default_avatar_key text not null default 'bee-mint';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_default_avatar_key_check' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles
      add constraint profiles_default_avatar_key_check
      check (default_avatar_key in ('bee-mint', 'bee-honey', 'bee-bluegray'));
  end if;
end $$;

comment on column public.profiles.default_avatar_key is
  'Default member honeybee avatar key (static SVG in assets/avatars — 0 storage bytes). Custom profiles.avatar_url takes precedence; clearing avatar_url restores this default.';

alter table public.blogs
  add column if not exists cover_url text,
  add column if not exists theme_bg text not null default 'mint',
  add column if not exists theme_accent text not null default 'mint',
  add column if not exists default_view_mode text not null default 'feed';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'blogs_theme_bg_check' and conrelid = 'public.blogs'::regclass) then
    alter table public.blogs
      add constraint blogs_theme_bg_check
      check (theme_bg in ('mint', 'cream', 'sky', 'lavender'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'blogs_theme_accent_check' and conrelid = 'public.blogs'::regclass) then
    alter table public.blogs
      add constraint blogs_theme_accent_check
      check (theme_accent in ('mint', 'teal', 'sage', 'slate'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'blogs_default_view_mode_check' and conrelid = 'public.blogs'::regclass) then
    alter table public.blogs
      add constraint blogs_default_view_mode_check
      check (default_view_mode in ('list', 'feed', 'album'));
  end if;
end $$;

comment on column public.blogs.theme_bg is 'Soft background preset for the blog page: mint (default) · cream · sky · lavender';
comment on column public.blogs.theme_accent is 'Accent preset for the blog page: mint (default) · teal · sage · slate';
comment on column public.blogs.default_view_mode is 'Default post view mode on the blog page: list · feed (default) · album';
comment on column public.blogs.cover_url is 'Cover image: null (theme gradient) · preset:mint|honey|sky|lavender|dusk · https:// image URL';


-- -----------------------------------------------------------------------------
-- 2. blog_categories
-- -----------------------------------------------------------------------------
create table if not exists public.blog_categories (
  id          uuid primary key default gen_random_uuid(),
  blog_id     uuid not null references public.blogs(id) on delete cascade,
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  sort_order  integer not null default 0,
  is_default  boolean not null default false,
  visibility  text not null default 'public' check (visibility in ('public', 'friends', 'private')),
  rec_topic   text check (rec_topic is null or rec_topic in (
                'daily_life','development','novel','art','game','free_talk','other',
                'photography','travel','food','music','books','study',
                'health','lifestyle','business','science','movie','sports','fashion')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists blog_categories_blog_name_uniq
  on public.blog_categories (blog_id, lower(name));
create unique index if not exists blog_categories_one_default
  on public.blog_categories (blog_id) where is_default;
create index if not exists blog_categories_blog_sort_idx
  on public.blog_categories (blog_id, sort_order);

alter table public.posts
  add column if not exists category_id uuid references public.blog_categories(id) on delete set null;

comment on column public.posts.category_id is
  'Optional blog_categories.id — posts inherit their category visibility (public | friends | private). Deleting a category moves its posts to the blog default category.';

create index if not exists posts_category_id_idx on public.posts (category_id);

alter table public.blog_categories enable row level security;

drop policy if exists blog_categories_select_readable on public.blog_categories;
create policy blog_categories_select_readable on public.blog_categories
  for select to anon, authenticated using (
    public.is_admin()
    or owner_id = auth.uid()
    or (visibility = 'public'
        and public.blog_is_public(blog_id) and public.profile_is_active(owner_id))
    or (visibility = 'friends' and auth.uid() is not null
        and public.blog_is_public(blog_id) and public.profile_is_active(owner_id)
        and public.are_friends(auth.uid(), owner_id)
        and not public.is_blocked_pair(auth.uid(), owner_id))
  );

do $$
begin
  execute 'revoke all on table public.blog_categories from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke insert, update, delete, truncate on table public.blog_categories from anon';
    execute 'grant select on table public.blog_categories to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    -- Writes go through the SECURITY DEFINER RPCs below only.
    execute 'revoke insert, update, delete, truncate on table public.blog_categories from authenticated';
    execute 'grant select on table public.blog_categories to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, update, delete on table public.blog_categories to service_role';
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 3. Helpers (SECURITY DEFINER so RLS policies can call them safely)
-- -----------------------------------------------------------------------------
create or replace function public.valid_rec_topic(p_topic text)
returns boolean
language sql
immutable
as $$
  select p_topic is null or lower(p_topic) = any (array[
    'daily_life','development','novel','art','game','free_talk','other',
    'photography','travel','food','music','books','study',
    'health','lifestyle','business','science','movie','sports','fashion'
  ]);
$$;

-- True when the signed-in member may read posts filed in this category.
--   null category_id        → true (uncategorized posts keep their own visibility)
--   public category         → everyone (RLS on posts still applies overall)
--   friends category        → mutual friends (+ owner, admins), never blocked pairs
--   private category        → owner (+ admins) only
create or replace function public.blog_category_is_readable(p_category_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_category_id is null
      or public.is_admin()
      or exists (
        select 1 from public.blog_categories bc
        where bc.id = p_category_id
          and (
            bc.owner_id = auth.uid()
            or bc.visibility = 'public'
            or (bc.visibility = 'friends' and auth.uid() is not null
                and public.are_friends(auth.uid(), bc.owner_id)
                and not public.is_blocked_pair(auth.uid(), bc.owner_id))
          )
      );
$$;

revoke all on function public.valid_rec_topic(text) from public;
revoke all on function public.blog_category_is_readable(uuid) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.valid_rec_topic(text) to authenticated';
    execute 'grant execute on function public.blog_category_is_readable(uuid) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.blog_category_is_readable(uuid) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.valid_rec_topic(text) to service_role';
    execute 'grant execute on function public.blog_category_is_readable(uuid) to service_role';
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 4. Post readability v3 — category visibility aware
-- -----------------------------------------------------------------------------
create or replace function public.post_is_readable(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.posts po
    join public.blogs b on b.id = po.blog_id
    join public.profiles p on p.id = po.author_id
    where po.id = p_post_id
      and p.status = 'active'
      and not b.is_suspended
      and (
        po.author_id = auth.uid()
        or public.is_admin()
        or (po.status = 'published' and po.visibility = 'public' and b.is_public
            and (auth.uid() is null or not public.is_blocked_pair(auth.uid(), po.author_id))
            and public.blog_category_is_readable(po.category_id))
        or (po.status = 'published' and po.visibility = 'friends' and b.is_public
            and auth.uid() is not null
            and public.are_friends(auth.uid(), po.author_id)
            and not public.is_blocked_pair(auth.uid(), po.author_id)
            and public.blog_category_is_readable(po.category_id))
      )
  );
$$;

drop policy if exists posts_select_readable on public.posts;
create policy posts_select_readable on public.posts
  for select to anon, authenticated using (
    public.is_admin()
    or author_id = auth.uid()
    or (status = 'published' and visibility = 'public'
        and public.blog_is_public(blog_id) and public.profile_is_active(author_id)
        and (auth.uid() is null or not public.is_blocked_pair(auth.uid(), author_id))
        and public.blog_category_is_readable(category_id))
    or (status = 'published' and visibility = 'friends' and auth.uid() is not null
        and public.are_friends(auth.uid(), author_id)
        and public.blog_is_public(blog_id) and public.profile_is_active(author_id)
        and not public.is_blocked_pair(auth.uid(), author_id)
        and public.blog_category_is_readable(category_id))
  );


-- -----------------------------------------------------------------------------
-- 5. Triggers
-- -----------------------------------------------------------------------------

-- Every new blog automatically gets one protected default category ('All posts').
create or replace function public.create_default_blog_category()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.blog_categories c where c.blog_id = new.id and c.is_default) then
    insert into public.blog_categories (blog_id, owner_id, name, sort_order, is_default, visibility, rec_topic)
    values (new.id, new.owner_id, 'All posts', 0, true, 'public', 'free_talk')
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists blogs_create_default_category on public.blogs;
create trigger blogs_create_default_category
  after insert on public.blogs
  for each row execute function public.create_default_blog_category();

-- A post's category must belong to the same blog as the post.
create or replace function public.posts_validate_category()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.category_id is not null then
    if not exists (select 1 from public.blog_categories bc where bc.id = new.category_id and bc.blog_id = new.blog_id) then
      raise exception 'category_blog_mismatch' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists posts_validate_category on public.posts;
create trigger posts_validate_category
  before insert or update of category_id, blog_id on public.posts
  for each row execute function public.posts_validate_category();

revoke all on function public.create_default_blog_category() from public;
revoke all on function public.posts_validate_category() from public;


-- -----------------------------------------------------------------------------
-- 6. Backfill (idempotent)
-- -----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  -- Promote an existing 'All posts' category to default if that blog has none yet.
  update public.blog_categories c
     set is_default = true
   where c.name = 'All posts'
     and not exists (select 1 from public.blog_categories d where d.blog_id = c.blog_id and d.is_default);

  -- Create the default category for every blog that still has none.
  for r in
    select b.id as blog_id, b.owner_id
      from public.blogs b
     where not exists (select 1 from public.blog_categories c where c.blog_id = b.id and c.is_default)
  loop
    insert into public.blog_categories (blog_id, owner_id, name, sort_order, is_default, visibility, rec_topic)
    values (r.blog_id, r.owner_id, 'All posts', 0, true, 'public', 'free_talk')
    on conflict do nothing;
  end loop;

  -- Backfill posts.category_id → their blog's default category.
  update public.posts p
     set category_id = c.id
    from public.blog_categories c
   where c.blog_id = p.blog_id
     and c.is_default
     and p.category_id is null;

  -- Defensive: posts whose category belongs to another blog → default category.
  update public.posts p
     set category_id = c.id
    from public.blog_categories c
   where c.blog_id = p.blog_id
     and c.is_default
     and p.category_id is not null
     and not exists (select 1 from public.blog_categories x where x.id = p.category_id and x.blog_id = p.blog_id);
end $$;


-- -----------------------------------------------------------------------------
-- 7. RPCs (owner-only checks inside; SECURITY DEFINER)
-- -----------------------------------------------------------------------------

-- 7.1 Create a category for the caller's blog.
-- Errors (P0001): not_authenticated · not_active_member · blog_not_found ·
--   invalid_category_name · invalid_visibility · invalid_rec_topic ·
--   category_limit_reached · category_name_duplicate
create or replace function public.create_blog_category(
  p_name text,
  p_visibility text default 'public',
  p_rec_topic text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_blog uuid;
  v_name text;
  v_vis text;
  v_rec text;
  v_count integer;
  v_sort integer;
  v_row public.blog_categories%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;
  select id into v_blog from public.blogs where owner_id = v_uid limit 1;
  if v_blog is null then raise exception 'blog_not_found' using errcode = 'P0001'; end if;

  v_name := btrim(coalesce(p_name, ''));
  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    raise exception 'invalid_category_name' using errcode = 'P0001';
  end if;
  v_vis := lower(btrim(coalesce(nullif(p_visibility, ''), 'public')));
  if v_vis not in ('public', 'friends', 'private') then
    raise exception 'invalid_visibility' using errcode = 'P0001';
  end if;
  v_rec := nullif(lower(btrim(coalesce(p_rec_topic, ''))), '');
  if v_rec is not null and not coalesce(public.valid_rec_topic(v_rec), false) then
    raise exception 'invalid_rec_topic' using errcode = 'P0001';
  end if;

  select count(*)::int, coalesce(max(sort_order), -1) + 1
    into v_count, v_sort
    from public.blog_categories where blog_id = v_blog;
  if v_count >= 20 then
    raise exception 'category_limit_reached' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.blog_categories where blog_id = v_blog and lower(name) = lower(v_name)) then
    raise exception 'category_name_duplicate' using errcode = 'P0001';
  end if;

  insert into public.blog_categories (blog_id, owner_id, name, sort_order, is_default, visibility, rec_topic)
  values (v_blog, v_uid, v_name, v_sort, false, v_vis, v_rec)
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id, 'blog_id', v_row.blog_id, 'owner_id', v_row.owner_id, 'name', v_row.name,
    'sort_order', v_row.sort_order, 'is_default', v_row.is_default, 'visibility', v_row.visibility,
    'rec_topic', v_row.rec_topic, 'created_at', v_row.created_at, 'updated_at', v_row.updated_at
  );
end;
$$;

-- 7.2 Rename / change visibility / rec_topic of an owned category.
-- Errors: not_authenticated · not_active_member · category_not_found ·
--   invalid_category_name · invalid_visibility · invalid_rec_topic · category_name_duplicate
create or replace function public.update_blog_category(
  p_category_id uuid,
  p_name text,
  p_visibility text,
  p_rec_topic text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_cat public.blog_categories%rowtype;
  v_name text;
  v_vis text;
  v_rec text;
  v_row public.blog_categories%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;
  select * into v_cat from public.blog_categories where id = p_category_id and owner_id = v_uid;
  if not found then raise exception 'category_not_found' using errcode = 'P0001'; end if;

  v_name := btrim(coalesce(p_name, v_cat.name));
  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    raise exception 'invalid_category_name' using errcode = 'P0001';
  end if;
  v_vis := lower(btrim(coalesce(nullif(p_visibility, ''), v_cat.visibility)));
  if v_vis not in ('public', 'friends', 'private') then
    raise exception 'invalid_visibility' using errcode = 'P0001';
  end if;
  v_rec := nullif(lower(btrim(coalesce(p_rec_topic, ''))), '');
  if v_rec is not null and not coalesce(public.valid_rec_topic(v_rec), false) then
    raise exception 'invalid_rec_topic' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.blog_categories where blog_id = v_cat.blog_id and lower(name) = lower(v_name) and id <> v_cat.id) then
    raise exception 'category_name_duplicate' using errcode = 'P0001';
  end if;

  update public.blog_categories
     set name = v_name, visibility = v_vis, rec_topic = v_rec, updated_at = now()
   where id = v_cat.id
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id, 'blog_id', v_row.blog_id, 'owner_id', v_row.owner_id, 'name', v_row.name,
    'sort_order', v_row.sort_order, 'is_default', v_row.is_default, 'visibility', v_row.visibility,
    'rec_topic', v_row.rec_topic, 'created_at', v_row.created_at, 'updated_at', v_row.updated_at
  );
end;
$$;

-- 7.3 Reorder the caller's categories (full ordered list of all category ids).
-- Errors: not_authenticated · not_active_member · blog_not_found · invalid_category_order
create or replace function public.reorder_blog_categories(p_category_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_blog uuid;
  v_ids uuid[] := coalesce(p_category_ids, '{}'::uuid[]);
  v_updated integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;
  select id into v_blog from public.blogs where owner_id = v_uid limit 1;
  if v_blog is null then raise exception 'blog_not_found' using errcode = 'P0001'; end if;

  if exists (
    select 1 from unnest(v_ids) as x(cid)
     where x.cid is null
        or not exists (select 1 from public.blog_categories c where c.id = x.cid and c.blog_id = v_blog)
  ) then
    raise exception 'invalid_category_order' using errcode = 'P0001';
  end if;
  if (select count(distinct x.cid) from unnest(v_ids) as x(cid))
     <> (select count(*) from public.blog_categories where blog_id = v_blog) then
    raise exception 'invalid_category_order' using errcode = 'P0001';
  end if;

  update public.blog_categories bc
     set sort_order = (u.ord - 1)::int, updated_at = now()
    from unnest(v_ids) with ordinality as u(cid, ord)
   where bc.id = u.cid and bc.blog_id = v_blog;
  get diagnostics v_updated = row_count;

  return jsonb_build_object('ok', true, 'updated', v_updated);
end;
$$;

-- 7.4 Delete an owned category → its posts move to the blog's default category.
-- The default category can never be deleted.
-- Errors: not_authenticated · not_active_member · category_not_found · cannot_delete_default_category
create or replace function public.delete_blog_category(p_category_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_cat public.blog_categories%rowtype;
  v_default uuid;
  v_moved integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;
  select * into v_cat from public.blog_categories where id = p_category_id and owner_id = v_uid;
  if not found then raise exception 'category_not_found' using errcode = 'P0001'; end if;
  if v_cat.is_default then raise exception 'cannot_delete_default_category' using errcode = 'P0001'; end if;

  select id into v_default from public.blog_categories where blog_id = v_cat.blog_id and is_default limit 1;
  if v_default is null then
    insert into public.blog_categories (blog_id, owner_id, name, sort_order, is_default, visibility, rec_topic)
    values (v_cat.blog_id, v_cat.owner_id, 'All posts', 0, true, 'public', 'free_talk')
    returning id into v_default;
  end if;

  update public.posts
     set category_id = v_default, updated_at = now()
   where blog_id = v_cat.blog_id and category_id = p_category_id;
  get diagnostics v_moved = row_count;

  delete from public.blog_categories where id = p_category_id;

  return jsonb_build_object('ok', true, 'moved_posts', v_moved, 'default_category_id', v_default, 'deleted_id', p_category_id);
end;
$$;

-- 7.5 Update the home customization (blog name · intro · bio · default avatar key ·
--     custom avatar URL / clearing it · cover · theme bg/accent · default view mode).
-- Owner only. Errors: not_authenticated · not_active_member · blog_not_found ·
--   invalid_blog_name · invalid_intro · invalid_bio · invalid_avatar_key ·
--   invalid_avatar_url · invalid_cover_url · invalid_theme_bg · invalid_theme_accent · invalid_view_mode
create or replace function public.update_blog_home(
  p_blog_name text,
  p_intro text,
  p_bio text,
  p_default_avatar_key text,
  p_cover_url text,
  p_theme_bg text,
  p_theme_accent text,
  p_default_view_mode text,
  p_avatar_url text default null,
  p_clear_avatar boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_blog public.blogs%rowtype;
  v_prof public.profiles%rowtype;
  v_name text;
  v_intro text;
  v_bio text;
  v_key text;
  v_cover text;
  v_bg text;
  v_accent text;
  v_mode text;
  v_avatar text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;
  select * into v_blog from public.blogs where owner_id = v_uid limit 1;
  if not found then raise exception 'blog_not_found' using errcode = 'P0001'; end if;
  select * into v_prof from public.profiles where id = v_uid;

  v_name := btrim(coalesce(p_blog_name, ''));
  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    raise exception 'invalid_blog_name' using errcode = 'P0001';
  end if;
  v_intro := nullif(btrim(coalesce(p_intro, '')), '');
  if v_intro is not null and char_length(v_intro) > 160 then
    raise exception 'invalid_intro' using errcode = 'P0001';
  end if;
  v_bio := nullif(btrim(coalesce(p_bio, '')), '');
  if v_bio is not null and char_length(v_bio) > 500 then
    raise exception 'invalid_bio' using errcode = 'P0001';
  end if;
  v_key := lower(btrim(coalesce(nullif(p_default_avatar_key, ''), 'bee-mint')));
  if v_key not in ('bee-mint', 'bee-honey', 'bee-bluegray') then
    raise exception 'invalid_avatar_key' using errcode = 'P0001';
  end if;

  v_cover := nullif(btrim(coalesce(p_cover_url, '')), '');
  if v_cover is not null then
    if v_cover ~ '^preset:(mint|honey|sky|lavender|dusk)$' then
      -- theme gradient preset (no image, 0 storage bytes)
      null;
    elsif v_cover ~* '^https?://' and char_length(v_cover) <= 500 then
      null;
    else
      raise exception 'invalid_cover_url' using errcode = 'P0001';
    end if;
  end if;

  v_bg := lower(btrim(coalesce(nullif(p_theme_bg, ''), 'mint')));
  if v_bg not in ('mint', 'cream', 'sky', 'lavender') then
    raise exception 'invalid_theme_bg' using errcode = 'P0001';
  end if;
  v_accent := lower(btrim(coalesce(nullif(p_theme_accent, ''), 'mint')));
  if v_accent not in ('mint', 'teal', 'sage', 'slate') then
    raise exception 'invalid_theme_accent' using errcode = 'P0001';
  end if;
  v_mode := lower(btrim(coalesce(nullif(p_default_view_mode, ''), 'feed')));
  if v_mode not in ('list', 'feed', 'album') then
    raise exception 'invalid_view_mode' using errcode = 'P0001';
  end if;

  v_avatar := v_prof.avatar_url;
  if coalesce(p_clear_avatar, false) then
    v_avatar := null;
  elsif p_avatar_url is not null and btrim(p_avatar_url) <> '' then
    if char_length(btrim(p_avatar_url)) > 500 or btrim(p_avatar_url) !~* '^https?://' then
      raise exception 'invalid_avatar_url' using errcode = 'P0001';
    end if;
    v_avatar := btrim(p_avatar_url);
  end if;

  update public.blogs
     set name = v_name, tagline = v_intro, cover_url = v_cover, theme_bg = v_bg,
         theme_accent = v_accent, default_view_mode = v_mode, updated_at = now()
   where id = v_blog.id;

  update public.profiles
     set bio = v_bio, default_avatar_key = v_key, avatar_url = v_avatar, updated_at = now()
   where id = v_uid;

  return jsonb_build_object(
    'ok', true, 'blog_id', v_blog.id, 'name', v_name, 'intro', v_intro, 'bio', v_bio,
    'default_avatar_key', v_key, 'avatar_url', v_avatar, 'cover_url', v_cover,
    'theme_bg', v_bg, 'theme_accent', v_accent, 'default_view_mode', v_mode
  );
end;
$$;

-- 7.6 Public profile card stats — today's visitors · total visitors · friends count.
-- Aggregate counts only (no raw visitor data, no email). Works for guests (anon).
create or replace function public.get_blog_public_stats(p_owner_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_blog uuid;
  v_today date := (now() at time zone 'utc')::date;
  v_today_visitors integer := 0;
  v_total_visitors integer := 0;
  v_friends integer := 0;
  v_posts integer := 0;
begin
  if p_owner_id is null then
    raise exception 'invalid_profile' using errcode = 'P0001';
  end if;

  select b.id into v_blog
    from public.blogs b
    join public.profiles pr on pr.id = b.owner_id
   where b.owner_id = p_owner_id
     and b.is_public and not b.is_suspended
     and pr.status = 'active'
   limit 1;

  if v_blog is not null then
    with ev as (
      select ae.created_at,
             coalesce(nullif(ae.metadata_json ->> 'visitor_key', ''), ae.user_id::text, ae.id::text) as visitor
        from public.analytics_events ae
       where ae.blog_id = v_blog
         and ae.event_type in ('blog_view', 'page_view', 'post_view')
    )
    select coalesce(count(distinct ev.visitor) filter (where (ev.created_at at time zone 'utc')::date = v_today), 0)::int,
           coalesce(count(distinct ev.visitor), 0)::int
      into v_today_visitors, v_total_visitors
      from ev;

    select count(*)::int into v_posts
      from public.posts p
     where p.blog_id = v_blog
       and p.status = 'published'
       and p.visibility = 'public'
       and coalesce((select bc.visibility from public.blog_categories bc where bc.id = p.category_id), 'public') = 'public';
  end if;

  select count(*)::int into v_friends
    from public.friendships f
   where f.user_a_id = p_owner_id or f.user_b_id = p_owner_id;

  return jsonb_build_object(
    'today_visitors', v_today_visitors,
    'total_visitors', v_total_visitors,
    'friends_count', v_friends,
    'posts_count', v_posts,
    'has_public_blog', v_blog is not null
  );
end;
$$;

revoke all on function public.create_blog_category(text, text, text) from public;
revoke all on function public.update_blog_category(uuid, text, text, text) from public;
revoke all on function public.reorder_blog_categories(uuid[]) from public;
revoke all on function public.delete_blog_category(uuid) from public;
revoke all on function public.update_blog_home(text, text, text, text, text, text, text, text, text, boolean) from public;
revoke all on function public.get_blog_public_stats(uuid) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.create_blog_category(text, text, text) to authenticated';
    execute 'grant execute on function public.update_blog_category(uuid, text, text, text) to authenticated';
    execute 'grant execute on function public.reorder_blog_categories(uuid[]) to authenticated';
    execute 'grant execute on function public.delete_blog_category(uuid) to authenticated';
    execute 'grant execute on function public.update_blog_home(text, text, text, text, text, text, text, text, text, boolean) to authenticated';
    execute 'grant execute on function public.get_blog_public_stats(uuid) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.create_blog_category(text, text, text) from anon';
    execute 'revoke all on function public.update_blog_category(uuid, text, text, text) from anon';
    execute 'revoke all on function public.reorder_blog_categories(uuid[]) from anon';
    execute 'revoke all on function public.delete_blog_category(uuid) from anon';
    execute 'revoke all on function public.update_blog_home(text, text, text, text, text, text, text, text, text, boolean) from anon';
    -- Public profile card stats are aggregate counts → guests may read them.
    execute 'grant execute on function public.get_blog_public_stats(uuid) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.create_blog_category(text, text, text) to service_role';
    execute 'grant execute on function public.update_blog_category(uuid, text, text, text) to service_role';
    execute 'grant execute on function public.reorder_blog_categories(uuid[]) to service_role';
    execute 'grant execute on function public.delete_blog_category(uuid) to service_role';
    execute 'grant execute on function public.update_blog_home(text, text, text, text, text, text, text, text, text, boolean) to service_role';
    execute 'grant execute on function public.get_blog_public_stats(uuid) to service_role';
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 8. public_profiles view (+ default_avatar_key, appended so CREATE OR REPLACE works)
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
  p.country_status,
  p.default_avatar_key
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
-- 9. get_home_feed v2 — category visibility + rec_topic + author_default_avatar_key
-- -----------------------------------------------------------------------------
drop function if exists public.get_home_feed(text, integer);

create or replace function public.get_home_feed(
  p_tab text default 'recommended',
  p_limit integer default 20
)
returns table (
  post_id uuid,
  author_id uuid,
  blog_id uuid,
  title text,
  excerpt text,
  content_preview text,
  cover_url text,
  category text,
  tags text[],
  visibility text,
  language text,
  published_at timestamptz,
  created_at timestamptz,
  view_count bigint,
  like_count integer,
  comment_count integer,
  author_handle text,
  author_display_name text,
  author_avatar_url text,
  author_country_code text,
  author_country_status text,
  blog_name text,
  blog_slug text,
  reason_kind text,
  reason_value text,
  reason_label text,
  match_score numeric,
  author_default_avatar_key text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_tab text := lower(btrim(coalesce(p_tab, 'recommended')));
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_has_interests boolean := false;
begin
  if v_tab not in ('recommended', 'friends', 'popular', 'latest') then
    raise exception 'invalid_feed_tab' using errcode = 'P0001';
  end if;

  if v_uid is not null then
    select exists (select 1 from public.user_interests ui where ui.user_id = v_uid) into v_has_interests;
  end if;

  return query
  with blocked as (
    select ub.blocked_id as uid from public.user_blocks ub where ub.blocker_id = v_uid
    union
    select ub.blocker_id as uid from public.user_blocks ub where ub.blocked_id = v_uid
  ),
  muted as (
    select ma.muted_user_id as uid from public.muted_authors ma where ma.user_id = v_uid
  ),
  dismissed as (
    select pf.post_id from public.post_feedback pf where pf.user_id = v_uid
  ),
  friend_ids as (
    select case when f.user_a_id = v_uid then f.user_b_id else f.user_a_id end as uid
    from public.friendships f
    where v_uid is not null and (f.user_a_id = v_uid or f.user_b_id = v_uid)
  ),
  candidates as (
    select
      p.id, p.author_id, p.blog_id, p.title, p.excerpt,
      left(coalesce(p.content, ''), 220) as content_preview,
      p.cover_url, p.category, p.tags, p.visibility, p.language, p.published_at, p.created_at,
      p.view_count, p.like_count, p.comment_count,
      coalesce(bc.rec_topic, p.category) as rec_category,
      coalesce(bc.visibility, 'public') as category_visibility,
      pr.handle as author_handle, pr.display_name as author_display_name,
      pr.avatar_url as author_avatar_url,
      pr.default_avatar_key as author_default_avatar_key,
      pr.country_code as author_country_code, pr.country_status as author_country_status,
      b.name as blog_name, b.slug as blog_slug,
      (v_uid is not null and p.author_id = v_uid) as is_own,
      (v_uid is not null and p.author_id in (select uid from blocked)) as is_blocked_author,
      (v_uid is not null and p.author_id in (select uid from muted)) as is_muted_author,
      (v_uid is not null and p.id in (select post_id from dismissed)) as is_dismissed,
      (v_uid is not null and p.author_id in (select uid from friend_ids)) as is_friend_author,
      (coalesce(p.like_count, 0) * 4 + coalesce(p.comment_count, 0) * 3 + coalesce(p.view_count, 0))::numeric as popularity
    from public.posts p
    join public.profiles pr on pr.id = p.author_id
    join public.blogs b on b.id = p.blog_id
    left join public.blog_categories bc on bc.id = p.category_id
    where p.status = 'published'
      and b.is_public
      and not b.is_suspended
      and pr.status = 'active'
  ),
  scored as (
    select
      c.*,
      case when v_has_interests then
        -- Category interests match the post's shared rec_topic (set on the blog
        -- category) when present, otherwise the post's own category code.
        coalesce((select sum(ui.weight) * 2
                    from public.user_interests ui
                   where ui.user_id = v_uid and ui.kind = 'category' and ui.value = c.rec_category), 0)
        + coalesce((select sum(ui.weight)
                    from public.user_interests ui
                   where ui.user_id = v_uid and ui.kind = 'tag' and ui.value = any(c.tags)), 0)
      else 0 end as match_score
    from candidates c
    where not c.is_own
      and not c.is_blocked_author
      and not c.is_muted_author
      and not c.is_dismissed
  )
  select
    s.id as post_id,
    s.author_id,
    s.blog_id,
    s.title,
    s.excerpt,
    s.content_preview,
    s.cover_url,
    s.category,
    s.tags,
    s.visibility,
    s.language,
    s.published_at,
    s.created_at,
    s.view_count,
    s.like_count,
    s.comment_count,
    s.author_handle,
    s.author_display_name,
    s.author_avatar_url,
    s.author_country_code,
    s.author_country_status,
    s.blog_name,
    s.blog_slug,
    case
      when v_tab = 'friends' then 'friends'
      when v_tab = 'latest' then 'latest'
      when v_tab = 'popular' then 'popular'
      when v_tab = 'recommended' and v_has_interests and s.match_score > 0 and m.kind is not null then
        case when m.kind = 'tag' then 'interest_tag' else 'interest_category' end
      else 'popular'
    end as reason_kind,
    case
      when v_tab = 'recommended' and v_has_interests and s.match_score > 0 and m.kind is not null then m.value
      else null
    end as reason_value,
    case
      when v_tab = 'friends' then 'From your friends'
      when v_tab = 'latest' then 'Latest'
      when v_tab = 'popular' then 'Popular in beta'
      when v_tab = 'recommended' and v_has_interests and s.match_score > 0 and m.kind = 'tag' then 'Matches #' || m.value
      when v_tab = 'recommended' and v_has_interests and s.match_score > 0 and m.kind = 'category'
        then 'Matches ' || initcap(replace(m.value, '_', ' '))
      else 'Popular in beta'
    end as reason_label,
    s.match_score::numeric,
    s.author_default_avatar_key
  from scored s
  left join lateral (
    select ui.kind, ui.value
      from public.user_interests ui
     where v_uid is not null
       and ui.user_id = v_uid
       and ((ui.kind = 'category' and ui.value = s.rec_category)
         or (ui.kind = 'tag' and ui.value = any(s.tags)))
     order by ui.weight * (case when ui.kind = 'category' then 2 else 1 end) desc, ui.kind, ui.value
     limit 1
  ) m on true
  where
    -- Public tabs never show posts filed in a friends-only or private category.
    (v_tab = 'recommended' and s.visibility = 'public' and s.category_visibility = 'public')
    or (v_tab = 'popular' and s.visibility = 'public' and s.category_visibility = 'public')
    or (v_tab = 'latest' and s.visibility = 'public' and s.category_visibility = 'public')
    -- Friends tab: mutual friends' public + friends posts, never private categories.
    or (v_tab = 'friends' and s.is_friend_author and s.visibility in ('public', 'friends') and s.category_visibility <> 'private')
  order by
    case when v_tab = 'recommended' then (case when v_has_interests and s.match_score > 0 then 0 else 1 end) else 0 end,
    case when v_tab = 'recommended' then s.match_score else 0 end desc,
    case when v_tab in ('recommended', 'popular') then s.popularity else 0 end desc,
    s.published_at desc nulls last,
    s.created_at desc,
    s.id
  limit v_limit;
end;
$$;

revoke all on function public.get_home_feed(text, integer) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.get_home_feed(text, integer) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.get_home_feed(text, integer) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.get_home_feed(text, integer) to service_role';
  end if;
end $$;

-- End of 005.
