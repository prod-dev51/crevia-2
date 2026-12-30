-- =============================================================================
-- Crevia 2.0 — 008 · Blog Power Tools Phase B (idempotent, non-destructive)
-- -----------------------------------------------------------------------------
-- File:   supabase/008_blog_power_phase_b.sql
-- Target: The Crevia 2.0 Supabase project ONLY (never Crevia v1.0).
-- Apply:  AFTER 000 → 001 → 002 → 003 → 004 → 005 → 006 → 007.
-- Safe to run twice or more; no data is dropped or rewritten.
--
-- What this adds (Phase B — Blog Power Tools Part 2)
--   1. Bookmark Folders
--        · bookmark_folders (owner-only RLS) · bookmarks.folder_id (ON DELETE
--          SET NULL → deleting a folder keeps the post AND the bookmark as
--          "Unfiled") · bookmarks.id surrogate key + updated_at
--        · create_bookmark_folder · rename_bookmark_folder ·
--          delete_bookmark_folder · reorder_bookmark_folders (uuid[]) ·
--          save_bookmark(post, folder) · move_bookmark(bookmark, folder) ·
--          remove_bookmark(bookmark) · get_my_bookmarks(folder, search)
--        · get_my_bookmarks NEVER leaks content of bookmarked posts the viewer
--          can no longer read (turned private / unfriended / blocked / removed):
--          returns is_unavailable = true with title / excerpt / author / media
--          all NULL.
--   2. Photo Gallery
--        · get_blog_gallery(blog, category, date_from, date_to, sort, limit,
--          offset) — references EXISTING files only (media_uploads images that
--          belong to the post + an https post cover_url). Zero new uploads,
--          zero duplicated storage. Every row is gated by post_is_readable()
--          so public / friends / private + blocks + category visibility apply.
--   3. On This Day (memories)
--        · profiles.on_this_day_enabled (Settings toggle, server-side)
--        · posts.include_in_memories (per-post exclude toggle)
--        · get_on_this_day(tz) — caller's own published posts from the same
--          calendar date 1–5 years ago. Read-only: NEVER auto-reposts, NEVER
--          notifies anyone.
--        · set_on_this_day_enabled(boolean) ·
--          set_post_include_in_memories(post, boolean)
--   4. Data Export (backup)
--        · export_requests audit log (own rows readable; RPC-only writes)
--        · get_my_export_data(format) — self only, max 3 successful exports
--          per 24h (export_rate_limited), max 500 posts / 100 MB media
--          (export_too_large). Returns profile + blog + categories + own posts
--          (with poll + image references) + comments on own posts (public ones
--          with author handle only; own private comments; NEVER other people's
--          private comments) + own media ledger. No secrets, no emails/IPs of
--          other members.
--   5. Storage bucket crevia2-media (public read, owner-folder writes) when the
--      Supabase storage schema exists — the bucket the media ledger points to.
--
-- Zero paid APIs ($0). No seed / demo data. No billing changes.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Bookmark folders: table + RLS + bookmarks extension
-- -----------------------------------------------------------------------------
create table if not exists public.bookmark_folders (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 40),
  sort_order  integer not null default 0 check (sort_order >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists bookmark_folders_owner_name_uniq
  on public.bookmark_folders (owner_id, lower(btrim(name)));
create index if not exists bookmark_folders_owner_sort_idx
  on public.bookmark_folders (owner_id, sort_order, created_at);

comment on table public.bookmark_folders is
  'Personal bookmark folders. Private to the owner (RLS) — never readable by other members or admins through the API.';
comment on column public.bookmark_folders.sort_order is
  '0-based display order among the owner''s folders (reorder_bookmark_folders).';

alter table public.bookmark_folders enable row level security;

drop policy if exists bookmark_folders_select_own on public.bookmark_folders;
create policy bookmark_folders_select_own on public.bookmark_folders
  for select to authenticated using (owner_id = auth.uid());

drop policy if exists bookmark_folders_insert_own on public.bookmark_folders;
create policy bookmark_folders_insert_own on public.bookmark_folders
  for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists bookmark_folders_update_own on public.bookmark_folders;
create policy bookmark_folders_update_own on public.bookmark_folders
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists bookmark_folders_delete_own on public.bookmark_folders;
create policy bookmark_folders_delete_own on public.bookmark_folders
  for delete to authenticated using (owner_id = auth.uid());

drop trigger if exists bookmark_folders_updated_at on public.bookmark_folders;
create trigger bookmark_folders_updated_at
  before update on public.bookmark_folders
  for each row execute function public.set_updated_at();

-- Extend bookmarks: surrogate id, folder_id (deleting a folder only unfiles
-- the bookmark — the post and the bookmark row stay), updated_at.
alter table public.bookmarks
  add column if not exists id uuid not null default gen_random_uuid(),
  add column if not exists folder_id uuid references public.bookmark_folders(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists bookmarks_id_uniq on public.bookmarks (id);
create index if not exists bookmarks_user_folder_idx on public.bookmarks (user_id, folder_id, created_at desc);
create index if not exists bookmarks_folder_idx on public.bookmarks (folder_id);

comment on column public.bookmarks.folder_id is
  'Optional bookmark_folders.id (owner only). ON DELETE SET NULL — deleting a folder keeps the bookmark as Unfiled and never touches the post.';
comment on column public.bookmarks.id is
  'Surrogate key for bookmark rows (the natural key stays (post_id, user_id)).';

-- Direct-table UPDATE: only the owner, and only into one of their own folders.
drop policy if exists bookmarks_update_own on public.bookmarks;
create policy bookmarks_update_own on public.bookmarks
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (folder_id is null or exists (
      select 1 from public.bookmark_folders f where f.id = folder_id and f.owner_id = auth.uid()
    ))
  );

create or replace function public.bookmarks_protect_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_privileged_context() or public.is_admin() then
    return new;
  end if;
  if new.id is distinct from old.id
     or new.post_id is distinct from old.post_id
     or new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at then
    raise exception 'bookmarks: id, post_id, user_id and created_at cannot be changed'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists bookmarks_protect_columns on public.bookmarks;
create trigger bookmarks_protect_columns
  before update on public.bookmarks
  for each row execute function public.bookmarks_protect_columns();

-- Table privileges: reads through RLS only; every write goes through the RPCs
-- below (validation, folder ownership, readability checks).
do $$
begin
  execute 'revoke all on table public.bookmark_folders from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.bookmark_folders from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke insert, update, delete, truncate on table public.bookmark_folders from authenticated';
    execute 'grant select on table public.bookmark_folders to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, update, delete on table public.bookmark_folders to service_role';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Bookmark folder + bookmark RPCs (all SECURITY DEFINER, owner-scoped)
-- -----------------------------------------------------------------------------

-- create_bookmark_folder(name)
-- Errors: not_authenticated · not_active_member · invalid_folder_name ·
--         bookmark_folder_duplicate · folder_limit_reached
create or replace function public.create_bookmark_folder(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_count integer := 0;
  v_next integer := 0;
  v_row public.bookmark_folders%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;
  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    raise exception 'invalid_folder_name' using errcode = 'P0001';
  end if;

  select count(*)::int into v_count from public.bookmark_folders where owner_id = v_uid;
  if v_count >= 50 then
    raise exception 'folder_limit_reached' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.bookmark_folders
     where owner_id = v_uid and lower(btrim(name)) = lower(v_name)
  ) then
    raise exception 'bookmark_folder_duplicate' using errcode = 'P0001';
  end if;

  select coalesce(max(sort_order), -1) + 1 into v_next
    from public.bookmark_folders where owner_id = v_uid;

  insert into public.bookmark_folders (owner_id, name, sort_order)
  values (v_uid, v_name, v_next)
  returning * into v_row;

  return jsonb_build_object('ok', true, 'id', v_row.id, 'name', v_row.name,
                            'sort_order', v_row.sort_order, 'created_at', v_row.created_at);
end;
$$;

-- rename_bookmark_folder(id, name)
-- Errors: not_authenticated · not_active_member · bookmark_folder_not_found ·
--         invalid_folder_name · bookmark_folder_duplicate
create or replace function public.rename_bookmark_folder(p_folder_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_row public.bookmark_folders%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  select * into v_row from public.bookmark_folders
   where id = p_folder_id and owner_id = v_uid for update;
  if not found then raise exception 'bookmark_folder_not_found' using errcode = 'P0001'; end if;

  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    raise exception 'invalid_folder_name' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.bookmark_folders
     where owner_id = v_uid and id <> p_folder_id and lower(btrim(name)) = lower(v_name)
  ) then
    raise exception 'bookmark_folder_duplicate' using errcode = 'P0001';
  end if;

  update public.bookmark_folders
     set name = v_name, updated_at = now()
   where id = p_folder_id
  returning * into v_row;

  return jsonb_build_object('ok', true, 'id', v_row.id, 'name', v_row.name);
end;
$$;

-- delete_bookmark_folder(id) — bookmarks are kept and become "Unfiled".
-- Errors: not_authenticated · not_active_member · bookmark_folder_not_found
create or replace function public.delete_bookmark_folder(p_folder_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_unfiled integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  if not exists (select 1 from public.bookmark_folders where id = p_folder_id and owner_id = v_uid) then
    raise exception 'bookmark_folder_not_found' using errcode = 'P0001';
  end if;

  select count(*)::int into v_unfiled
    from public.bookmarks where user_id = v_uid and folder_id = p_folder_id;

  -- FK bookmarks.folder_id → bookmark_folders ON DELETE SET NULL keeps every
  -- bookmark (and the original post) alive as Unfiled.
  delete from public.bookmark_folders where id = p_folder_id and owner_id = v_uid;

  return jsonb_build_object('ok', true, 'deleted_folder_id', p_folder_id, 'unfiled_count', v_unfiled);
end;
$$;

-- reorder_bookmark_folders(uuid[]) — must list exactly the owner's folders.
-- Errors: not_authenticated · not_active_member · invalid_folder_order
create or replace function public.reorder_bookmark_folders(p_folder_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[] := coalesce(p_folder_ids, '{}'::uuid[]);
  v_total integer := 0;
  v_updated integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  select count(*)::int into v_total from public.bookmark_folders where owner_id = v_uid;
  if coalesce(array_length(v_ids, 1), 0) <> v_total then
    raise exception 'invalid_folder_order' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(v_ids) as x(fid)
     where x.fid is null
        or not exists (select 1 from public.bookmark_folders f where f.id = x.fid and f.owner_id = v_uid)
  ) then
    raise exception 'invalid_folder_order' using errcode = 'P0001';
  end if;
  if (select count(distinct x.fid) from unnest(v_ids) as x(fid)) <> v_total then
    raise exception 'invalid_folder_order' using errcode = 'P0001';
  end if;
  if v_total = 0 then
    return jsonb_build_object('ok', true, 'updated', 0);
  end if;

  update public.bookmark_folders f
     set sort_order = (u.ord - 1)::int, updated_at = now()
    from unnest(v_ids) with ordinality as u(fid, ord)
   where f.id = u.fid and f.owner_id = v_uid;
  get diagnostics v_updated = row_count;

  return jsonb_build_object('ok', true, 'updated', v_updated);
end;
$$;

-- save_bookmark(post, folder?) — create or move. Respects post readability.
-- Errors: not_authenticated · not_active_member · post_not_readable ·
--         bookmark_folder_not_found
create or replace function public.save_bookmark(p_post_id uuid, p_folder_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.bookmarks%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  if p_folder_id is not null then
    if not exists (select 1 from public.bookmark_folders where id = p_folder_id and owner_id = v_uid) then
      raise exception 'bookmark_folder_not_found' using errcode = 'P0001';
    end if;
  end if;

  if p_post_id is null or not public.post_is_readable(p_post_id) then
    raise exception 'post_not_readable' using errcode = 'P0001';
  end if;

  insert into public.bookmarks (post_id, user_id, folder_id, updated_at)
  values (p_post_id, v_uid, p_folder_id, now())
  on conflict (post_id, user_id) do update
    set folder_id = excluded.folder_id, updated_at = now()
  returning * into v_row;

  return jsonb_build_object('ok', true, 'bookmark_id', v_row.id, 'post_id', v_row.post_id,
                            'folder_id', v_row.folder_id, 'created_at', v_row.created_at);
end;
$$;

-- move_bookmark(bookmark_id, folder?) — folder NULL = Unfiled.
-- Errors: not_authenticated · not_active_member · bookmark_not_found ·
--         bookmark_folder_not_found
create or replace function public.move_bookmark(p_bookmark_id uuid, p_folder_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.bookmarks%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  select * into v_row from public.bookmarks
   where id = p_bookmark_id and user_id = v_uid for update;
  if not found then raise exception 'bookmark_not_found' using errcode = 'P0001'; end if;

  if p_folder_id is not null then
    if not exists (select 1 from public.bookmark_folders where id = p_folder_id and owner_id = v_uid) then
      raise exception 'bookmark_folder_not_found' using errcode = 'P0001';
    end if;
  end if;

  update public.bookmarks
     set folder_id = p_folder_id, updated_at = now()
   where id = v_row.id and user_id = v_uid
  returning * into v_row;

  return jsonb_build_object('ok', true, 'bookmark_id', v_row.id, 'post_id', v_row.post_id,
                            'folder_id', v_row.folder_id);
end;
$$;

-- remove_bookmark(bookmark_id) — removes the saved row only (post untouched).
-- Errors: not_authenticated · not_active_member · bookmark_not_found
create or replace function public.remove_bookmark(p_bookmark_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_deleted integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  delete from public.bookmarks where id = p_bookmark_id and user_id = v_uid;
  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then raise exception 'bookmark_not_found' using errcode = 'P0001'; end if;

  return jsonb_build_object('ok', true, 'removed', true);
end;
$$;

-- get_my_bookmarks(folder?, search?) — the caller's own bookmarks only.
--   · p_folder_id NULL            → every folder (All saved)
--   · p_folder_id = nil UUID      → Unfiled (folder_id IS NULL)
--   · p_folder_id = folder UUID   → that folder (must be owned by caller)
--   · Posts the caller can no longer read (turned private, unfriended, blocked,
--     removed) come back with is_unavailable = true and NO content at all:
--     title / excerpt / tags / author / cover are NULL and never searched.
-- Errors: not_authenticated · bookmark_folder_not_found
create or replace function public.get_my_bookmarks(p_folder_id uuid default null, p_search text default '')
returns table (
  bookmark_id uuid,
  post_id uuid,
  folder_id uuid,
  folder_name text,
  saved_at timestamptz,
  is_unavailable boolean,
  title text,
  excerpt text,
  category text,
  category_id uuid,
  tags text[],
  visibility text,
  published_at timestamptz,
  author_id uuid,
  author_handle text,
  author_display_name text,
  author_avatar_url text,
  author_default_avatar_key text,
  author_country_code text,
  author_country_status text,
  blog_id uuid,
  cover_url text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_q text := left(btrim(coalesce(p_search, '')), 100);
  v_pat text := '%' || left(btrim(coalesce(p_search, '')), 100) || '%';
  v_unfiled constant uuid := '00000000-0000-0000-0000-000000000000'::uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  if p_folder_id is not null and p_folder_id <> v_unfiled then
    if not exists (select 1 from public.bookmark_folders where id = p_folder_id and owner_id = v_uid) then
      raise exception 'bookmark_folder_not_found' using errcode = 'P0001';
    end if;
  end if;

  return query
  with base as (
    select bk.id as bookmark_id, bk.post_id, bk.folder_id,
           bf.name as folder_name, bk.created_at as saved_at,
           public.post_is_readable(bk.post_id) as can_read,
           po.title, po.excerpt, po.category, po.category_id, po.tags, po.visibility, po.published_at,
           po.author_id, po.blog_id, po.cover_url,
           pr.handle as author_handle, pr.display_name as author_display_name,
           pr.avatar_url as author_avatar_url, pr.default_avatar_key as author_default_avatar_key,
           pr.country_code as author_country_code, pr.country_status as author_country_status
      from public.bookmarks bk
      left join public.bookmark_folders bf on bf.id = bk.folder_id and bf.owner_id = v_uid
      left join public.posts po on po.id = bk.post_id
      left join public.profiles pr on pr.id = po.author_id
     where bk.user_id = v_uid
       and (p_folder_id is null
            or (p_folder_id = v_unfiled and bk.folder_id is null)
            or bk.folder_id = p_folder_id)
  )
  select b.bookmark_id, b.post_id, b.folder_id, b.folder_name, b.saved_at,
         (not b.can_read) as is_unavailable,
         case when b.can_read then b.title else null end,
         case when b.can_read then b.excerpt else null end,
         case when b.can_read then b.category else null end,
         case when b.can_read then b.category_id else null end,
         case when b.can_read then b.tags else null end,
         case when b.can_read then b.visibility else null end,
         case when b.can_read then b.published_at else null end,
         case when b.can_read then b.author_id else null end,
         case when b.can_read then b.author_handle else null end,
         case when b.can_read then b.author_display_name else null end,
         case when b.can_read then b.author_avatar_url else null end,
         case when b.can_read then b.author_default_avatar_key else null end,
         case when b.can_read then b.author_country_code else null end,
         case when b.can_read then b.author_country_status else null end,
         case when b.can_read then b.blog_id else null end,
         case when b.can_read then b.cover_url else null end
    from base b
   where v_q = ''
      or (b.can_read and (
            coalesce(b.title, '') ilike v_pat
         or coalesce(b.excerpt, '') ilike v_pat
         or coalesce(b.author_handle, '') ilike v_pat
         or coalesce(array_to_string(b.tags, ' '), '') ilike v_pat))
   order by b.saved_at desc, b.bookmark_id
   limit 200;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Photo Gallery RPC — references existing post media only (0 new storage)
-- -----------------------------------------------------------------------------
-- Every row is gated by post_is_readable() (public / friends / private + blocks
-- + category visibility). Only published posts are listed (drafts/scheduled are
-- never shown, even to their author). Sources, de-duplicated by photo_id:
--   · media_uploads rows of kind 'image' attached to the post (not deleted)
--   · an https post cover_url (external URL, no storage copy is made)
-- Errors: none (unknown/unreadable blog simply returns zero rows).
create or replace function public.get_blog_gallery(
  p_blog_id uuid,
  p_category_id uuid default null,
  p_date_from date default null,
  p_date_to date default null,
  p_sort text default 'newest',
  p_limit integer default 60,
  p_offset integer default 0
)
returns table (
  photo_id text,
  source text,
  post_id uuid,
  blog_id uuid,
  category_id uuid,
  category_name text,
  title text,
  post_visibility text,
  author_id uuid,
  author_handle text,
  author_display_name text,
  published_at timestamptz,
  photo_date date,
  sort_at timestamptz,
  image_url text,
  storage_bucket text,
  storage_path text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit integer := greatest(1, least(120, coalesce(p_limit, 60)));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_desc boolean := lower(coalesce(p_sort, 'newest')) <> 'oldest';
begin
  if p_blog_id is null then return; end if;

  return query
  with visible_posts as (
    select po.id, po.blog_id, po.author_id, po.category_id, bc.name as category_name,
           po.title, po.visibility, po.published_at, po.created_at, po.cover_url,
           coalesce(po.published_at, po.created_at) as effective_at
      from public.posts po
      join public.blogs b on b.id = po.blog_id
      left join public.blog_categories bc on bc.id = po.category_id
     where po.blog_id = p_blog_id
       and po.status = 'published'
       and not b.is_suspended
       and (b.owner_id = auth.uid() or b.is_public)
       and public.post_is_readable(po.id)
       and (p_category_id is null or po.category_id = p_category_id)
  ),
  photos as (
    select 'media'::text as source,
           ('m:' || m.id::text) as photo_id,
           vp.id as post_id, vp.blog_id, vp.category_id, vp.category_name, vp.title, vp.visibility,
           vp.author_id, vp.published_at, vp.effective_at, vp.created_at as post_created_at,
           null::text as image_url, m.bucket as storage_bucket, m.storage_path,
           m.created_at as photo_created_at
      from visible_posts vp
      join public.media_uploads m
        on m.post_id = vp.id and m.kind = 'image' and not m.is_deleted and m.user_id = vp.author_id
    union all
    select 'cover'::text,
           ('c:' || vp.id::text),
           vp.id, vp.blog_id, vp.category_id, vp.category_name, vp.title, vp.visibility,
           vp.author_id, vp.published_at, vp.effective_at, vp.created_at,
           btrim(vp.cover_url), null::text, null::text, vp.created_at
      from visible_posts vp
     where vp.cover_url ~* '^https?://'
  ),
  dated as (
    select p.*,
           ((p.effective_at at time zone 'UTC')::date) as pdate
      from photos p
  ),
  filtered as (
    select d.*, count(*) over () as total_count
      from dated d
     where (p_date_from is null or d.pdate >= p_date_from)
       and (p_date_to is null or d.pdate <= p_date_to)
  )
  select f.photo_id, f.source, f.post_id, f.blog_id, f.category_id, f.category_name, f.title,
         f.visibility, f.author_id, pr.handle, pr.display_name, f.published_at, f.pdate,
         f.effective_at, f.image_url, f.storage_bucket, f.storage_path, f.total_count
    from filtered f
    join public.profiles pr on pr.id = f.author_id
   order by
     (case when v_desc then f.effective_at end) desc nulls last,
     (case when not v_desc then f.effective_at end) asc nulls last,
     f.photo_id
   limit v_limit offset v_offset;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. On This Day (memories) — settings columns + read-only RPCs
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists on_this_day_enabled boolean not null default true;

alter table public.posts
  add column if not exists include_in_memories boolean not null default true;

comment on column public.profiles.on_this_day_enabled is
  'Settings toggle for On This Day memories. When false, get_on_this_day() returns zero rows.';
comment on column public.posts.include_in_memories is
  'Per-post toggle: false hides this post from On This Day memories. Never changes visibility.';

-- get_on_this_day(tz) — caller's OWN published posts from the same month-day in
-- the previous 1–5 years (in the caller's timezone). Read-only: it never writes
-- a post, never re-publishes anything and never notifies anyone.
-- Errors: not_authenticated
create or replace function public.get_on_this_day(p_tz text default 'UTC')
returns table (
  years_ago integer,
  post_id uuid,
  title text,
  excerpt text,
  category text,
  category_id uuid,
  visibility text,
  published_at timestamptz,
  include_in_memories boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text := coalesce(nullif(btrim(p_tz), ''), 'UTC');
  v_now timestamp;
  v_enabled boolean;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  begin
    v_now := now() at time zone v_tz;
  exception when others then
    v_tz := 'UTC';
    v_now := now() at time zone 'UTC';
  end;

  select coalesce(p.on_this_day_enabled, true) into v_enabled
    from public.profiles p where p.id = v_uid;
  if not coalesce(v_enabled, false) then
    return;
  end if;

  return query
  select (extract(year from v_now)::int - extract(year from (p.published_at at time zone v_tz))::int) as years_ago,
         p.id as post_id,
         p.title,
         p.excerpt,
         p.category,
         p.category_id,
         p.visibility,
         p.published_at,
         p.include_in_memories
    from public.posts p
   where p.author_id = v_uid
     and p.status = 'published'
     and p.include_in_memories = true
     and p.published_at is not null
     and extract(month from (p.published_at at time zone v_tz)) = extract(month from v_now)
     and extract(day from (p.published_at at time zone v_tz)) = extract(day from v_now)
     and extract(year from (p.published_at at time zone v_tz))
         between extract(year from v_now) - 5 and extract(year from v_now) - 1
   order by p.published_at desc;
end;
$$;

-- set_post_include_in_memories(post, include) — owner only.
-- Errors: not_authenticated · not_active_member · post_not_found
create or replace function public.set_post_include_in_memories(p_post_id uuid, p_include boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_val boolean := coalesce(p_include, true);
  v_post public.posts%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  select * into v_post from public.posts where id = p_post_id and author_id = v_uid for update;
  if not found then raise exception 'post_not_found' using errcode = 'P0001'; end if;

  update public.posts set include_in_memories = v_val where id = v_post.id;
  return jsonb_build_object('ok', true, 'post_id', v_post.id, 'include_in_memories', v_val);
end;
$$;

-- set_on_this_day_enabled(enabled) — Settings toggle (server-side persisted).
-- Errors: not_authenticated
create or replace function public.set_on_this_day_enabled(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_val boolean := coalesce(p_enabled, true);
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  update public.profiles set on_this_day_enabled = v_val, updated_at = now() where id = v_uid;
  return jsonb_build_object('ok', true, 'on_this_day_enabled', v_val);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Data export — audit log + self-only export RPC (rate & size limited)
-- -----------------------------------------------------------------------------
create table if not exists public.export_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  format        text not null default 'json' check (format in ('json','html','txt','zip')),
  status        text not null default 'ok' check (status in ('ok','rate_limited','too_large')),
  post_count    integer,
  comment_count integer,
  media_count   integer,
  total_bytes   bigint,
  created_at    timestamptz not null default now()
);

create index if not exists export_requests_user_created_idx
  on public.export_requests (user_id, created_at desc);
create index if not exists export_requests_user_status_idx
  on public.export_requests (user_id, status, created_at desc);

comment on table public.export_requests is
  'Audit log of data-export calls (timestamp, format, status). Written only by get_my_export_data(); members may read their own rows.';

alter table public.export_requests enable row level security;

drop policy if exists export_requests_select_own on public.export_requests;
create policy export_requests_select_own on public.export_requests
  for select to authenticated using (user_id = auth.uid());

do $$
begin
  execute 'revoke all on table public.export_requests from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.export_requests from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke insert, update, delete, truncate on table public.export_requests from authenticated';
    execute 'grant select on table public.export_requests to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, update, delete on table public.export_requests to service_role';
  end if;
end $$;

-- get_my_export_data(format) — exports ONLY the caller's own data.
--   · rate limit: max 3 successful exports per rolling 24h → export_rate_limited
--   · size guard: max 500 posts or 100 MB of own media → export_too_large
--   · comments_on_my_posts: public (non-private) comments on own posts with the
--     author's handle + display name only (no emails, no IPs) + the caller's
--     own private comments. Other members' PRIVATE comments are never included.
-- Errors: not_authenticated · export_rate_limited · export_too_large
create or replace function public.get_my_export_data(p_format text default 'json')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_fmt text := lower(coalesce(nullif(btrim(p_format), ''), 'json'));
  v_recent integer := 0;
  v_posts integer := 0;
  v_cats integer := 0;
  v_media integer := 0;
  v_media_bytes bigint := 0;
  v_comments integer := 0;
  v_size bigint := 0;
  v_payload jsonb;
  c_max_exports constant integer := 3;
  c_max_posts constant integer := 500;
  c_max_media_bytes constant bigint := 104857600; -- 100 MB
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if v_fmt not in ('json', 'html', 'txt', 'zip') then
    v_fmt := 'json';
  end if;

  -- 1) rate limit on successful exports in the last 24 hours
  --    (rejected calls raise, so the whole call rolls back and only successful
  --    exports are recorded in the audit log with status = 'ok')
  select count(*)::int into v_recent
    from public.export_requests
   where user_id = v_uid and status = 'ok' and created_at > now() - interval '24 hours';
  if v_recent >= c_max_exports then
    raise exception 'export_rate_limited' using errcode = 'P0001';
  end if;

  -- 2) size guard
  select count(*)::int into v_cats from public.blog_categories where owner_id = v_uid;
  select count(*)::int into v_posts from public.posts where author_id = v_uid;
  select count(*)::int, coalesce(sum(size_bytes), 0)::bigint
    into v_media, v_media_bytes
    from public.media_uploads where user_id = v_uid and not is_deleted;

  if v_posts > c_max_posts or v_media_bytes > c_max_media_bytes then
    raise exception 'export_too_large' using errcode = 'P0001';
  end if;

  -- 3) build the structured JSON payload (own data only)
  v_payload := jsonb_build_object(
    'export_version', 1,
    'generated_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'format', v_fmt,
    'profile', (
      select jsonb_build_object(
        'id', p.id,
        'email', p.email,
        'handle', p.handle,
        'display_name', p.display_name,
        'bio', p.bio,
        'avatar_url', p.avatar_url,
        'default_avatar_key', p.default_avatar_key,
        'country_code', p.country_code,
        'country_status', p.country_status,
        'language_code', p.language_code,
        'plan_code', p.plan_code,
        'created_at', p.created_at,
        'preferences', coalesce(p.user_preferences, '{}'::jsonb),
        'on_this_day_enabled', p.on_this_day_enabled)
      from public.profiles p where p.id = v_uid),
    'blog', (
      select jsonb_build_object(
        'id', b.id, 'name', b.name, 'slug', b.slug, 'tagline', b.tagline, 'description', b.description,
        'cover_url', b.cover_url, 'theme_key', b.theme_key, 'theme_bg', b.theme_bg, 'theme_accent', b.theme_accent,
        'default_view_mode', b.default_view_mode, 'default_language', b.default_language,
        'is_public', b.is_public, 'created_at', b.created_at)
      from public.blogs b where b.owner_id = v_uid),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'name', c.name, 'sort_order', c.sort_order, 'is_default', c.is_default,
          'visibility', c.visibility, 'rec_topic', c.rec_topic, 'created_at', c.created_at)
        order by c.sort_order, c.created_at)
      from public.blog_categories c where c.owner_id = v_uid), '[]'::jsonb),
    'posts', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', p.id, 'title', p.title, 'content', p.content, 'excerpt', p.excerpt,
          'category', p.category, 'category_id', p.category_id,
          'category_name', (select bc.name from public.blog_categories bc where bc.id = p.category_id),
          'tags', to_jsonb(coalesce(p.tags, '{}'::text[])),
          'language', p.language, 'status', p.status, 'visibility', p.visibility,
          'cover_url', p.cover_url, 'is_pinned', p.is_pinned, 'pin_order', p.pin_order,
          'include_in_memories', p.include_in_memories,
          'scheduled_at', p.scheduled_at, 'published_at', p.published_at,
          'created_at', p.created_at, 'updated_at', p.updated_at,
          'view_count', p.view_count, 'like_count', p.like_count, 'comment_count', p.comment_count,
          'poll', (select jsonb_build_object(
                       'question', pl.question, 'allow_multiple', pl.allow_multiple,
                       'ends_at', pl.ends_at, 'is_anonymous', pl.is_anonymous,
                       'options', coalesce((select jsonb_agg(jsonb_build_object('label', o.label, 'sort_order', o.sort_order) order by o.sort_order)
                                              from public.poll_options o where o.poll_id = pl.id), '[]'::jsonb))
                     from public.polls pl where pl.post_id = p.id),
          'images', coalesce((select jsonb_agg(jsonb_build_object(
                                 'id', m.id, 'bucket', m.bucket, 'storage_path', m.storage_path,
                                 'file_name', m.file_name, 'mime_type', m.mime_type, 'size_bytes', m.size_bytes)
                               order by m.created_at)
                                from public.media_uploads m
                               where m.post_id = p.id and m.user_id = v_uid and not m.is_deleted), '[]'::jsonb)
        ) order by p.created_at, p.id)
      from public.posts p where p.author_id = v_uid), '[]'::jsonb),
    'comments_on_my_posts', coalesce((
      select jsonb_agg(x.obj order by x.created_at, x.id)
        from (
          -- public (non-private) comments on the caller's posts: handle only
          select c.created_at, c.id, jsonb_build_object(
              'comment_id', c.id, 'post_id', c.post_id, 'post_title', p.title,
              'parent_id', c.parent_id, 'author_handle', pr.handle,
              'author_display_name', pr.display_name, 'content', c.content,
              'is_private', false, 'is_own', (c.author_id = v_uid), 'created_at', c.created_at) as obj
            from public.comments c
            join public.posts p on p.id = c.post_id
            join public.profiles pr on pr.id = c.author_id
           where p.author_id = v_uid and c.is_private = false and c.is_hidden = false
          union all
          -- the caller's OWN private comments (on any post)
          select c.created_at, c.id, jsonb_build_object(
              'comment_id', c.id, 'post_id', c.post_id, 'post_title', p.title,
              'parent_id', c.parent_id, 'author_handle', pr.handle,
              'author_display_name', pr.display_name, 'content', c.content,
              'is_private', true, 'is_own', true, 'created_at', c.created_at) as obj
            from public.comments c
            join public.posts p on p.id = c.post_id
            join public.profiles pr on pr.id = c.author_id
           where c.author_id = v_uid and c.is_private = true and c.is_hidden = false
        ) x), '[]'::jsonb),
    'media_urls', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', m.id, 'post_id', m.post_id, 'bucket', m.bucket, 'storage_path', m.storage_path,
          'file_name', m.file_name, 'mime_type', m.mime_type, 'kind', m.kind,
          'size_bytes', m.size_bytes, 'created_at', m.created_at) order by m.created_at)
      from public.media_uploads m where m.user_id = v_uid and not m.is_deleted), '[]'::jsonb)
  );

  v_comments := jsonb_array_length(v_payload -> 'comments_on_my_posts');
  v_size := octet_length(v_payload::text)::bigint;
  if v_size > c_max_media_bytes then
    raise exception 'export_too_large' using errcode = 'P0001';
  end if;

  -- 4) audit row (timestamp, format, status)
  insert into public.export_requests (user_id, format, status, post_count, comment_count, media_count, total_bytes)
  values (v_uid, v_fmt, 'ok', v_posts, v_comments, v_media, v_size);

  return v_payload;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Storage bucket crevia2-media (the bucket the media ledger points to)
--    Public read for gallery <img> URLs; writes only inside the owner folder
--    {auth.uid()}/… . Skipped gracefully when the storage schema is absent.
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('crevia2-media', 'crevia2-media', true, null,
            array['image/png','image/jpeg','image/webp','image/gif','video/mp4','video/webm'])
    on conflict (id) do nothing;

    execute 'drop policy if exists crevia2_media_public_read on storage.objects';
    execute $p$create policy crevia2_media_public_read on storage.objects
      for select to anon, authenticated using (bucket_id = 'crevia2-media')$p$;

    execute 'drop policy if exists crevia2_media_insert_own on storage.objects';
    execute $p$create policy crevia2_media_insert_own on storage.objects
      for insert to authenticated with check (
        bucket_id = 'crevia2-media'
        and (storage.foldername(name))[1] = auth.uid()::text
      )$p$;

    execute 'drop policy if exists crevia2_media_update_own on storage.objects';
    execute $p$create policy crevia2_media_update_own on storage.objects
      for update to authenticated
      using (bucket_id = 'crevia2-media' and (storage.foldername(name))[1] = auth.uid()::text)
      with check (bucket_id = 'crevia2-media' and (storage.foldername(name))[1] = auth.uid()::text)$p$;

    execute 'drop policy if exists crevia2_media_delete_own on storage.objects';
    execute $p$create policy crevia2_media_delete_own on storage.objects
      for delete to authenticated
      using (bucket_id = 'crevia2-media' and (storage.foldername(name))[1] = auth.uid()::text)$p$;

    raise notice 'crevia2-media bucket and Storage policies are in place.';
  else
    raise notice 'storage schema not present - skipping crevia2-media bucket/RLS (apply on Supabase to enable post media).';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 7. Function grants (EXECUTE revoked from PUBLIC, granted sparingly)
-- -----------------------------------------------------------------------------
revoke all on function public.bookmarks_protect_columns() from public;
revoke all on function public.create_bookmark_folder(text) from public;
revoke all on function public.rename_bookmark_folder(uuid, text) from public;
revoke all on function public.delete_bookmark_folder(uuid) from public;
revoke all on function public.reorder_bookmark_folders(uuid[]) from public;
revoke all on function public.save_bookmark(uuid, uuid) from public;
revoke all on function public.move_bookmark(uuid, uuid) from public;
revoke all on function public.remove_bookmark(uuid) from public;
revoke all on function public.get_my_bookmarks(uuid, text) from public;
revoke all on function public.get_blog_gallery(uuid, uuid, date, date, text, integer, integer) from public;
revoke all on function public.get_on_this_day(text) from public;
revoke all on function public.set_post_include_in_memories(uuid, boolean) from public;
revoke all on function public.set_on_this_day_enabled(boolean) from public;
revoke all on function public.get_my_export_data(text) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.create_bookmark_folder(text) to authenticated';
    execute 'grant execute on function public.rename_bookmark_folder(uuid, text) to authenticated';
    execute 'grant execute on function public.delete_bookmark_folder(uuid) to authenticated';
    execute 'grant execute on function public.reorder_bookmark_folders(uuid[]) to authenticated';
    execute 'grant execute on function public.save_bookmark(uuid, uuid) to authenticated';
    execute 'grant execute on function public.move_bookmark(uuid, uuid) to authenticated';
    execute 'grant execute on function public.remove_bookmark(uuid) to authenticated';
    execute 'grant execute on function public.get_my_bookmarks(uuid, text) to authenticated';
    execute 'grant execute on function public.get_blog_gallery(uuid, uuid, date, date, text, integer, integer) to authenticated';
    execute 'grant execute on function public.get_on_this_day(text) to authenticated';
    execute 'grant execute on function public.set_post_include_in_memories(uuid, boolean) to authenticated';
    execute 'grant execute on function public.set_on_this_day_enabled(boolean) to authenticated';
    execute 'grant execute on function public.get_my_export_data(text) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    -- Gallery is readable on public blogs while signed out (post_is_readable
    -- still limits anon to public posts of public blogs).
    execute 'grant execute on function public.get_blog_gallery(uuid, uuid, date, date, text, integer, integer) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.create_bookmark_folder(text) to service_role';
    execute 'grant execute on function public.rename_bookmark_folder(uuid, text) to service_role';
    execute 'grant execute on function public.delete_bookmark_folder(uuid) to service_role';
    execute 'grant execute on function public.reorder_bookmark_folders(uuid[]) to service_role';
    execute 'grant execute on function public.save_bookmark(uuid, uuid) to service_role';
    execute 'grant execute on function public.move_bookmark(uuid, uuid) to service_role';
    execute 'grant execute on function public.remove_bookmark(uuid) to service_role';
    execute 'grant execute on function public.get_my_bookmarks(uuid, text) to service_role';
    execute 'grant execute on function public.get_blog_gallery(uuid, uuid, date, date, text, integer, integer) to service_role';
    execute 'grant execute on function public.get_on_this_day(text) to service_role';
    execute 'grant execute on function public.set_post_include_in_memories(uuid, boolean) to service_role';
    execute 'grant execute on function public.set_on_this_day_enabled(boolean) to service_role';
    execute 'grant execute on function public.get_my_export_data(text) to service_role';
  end if;
end $$;

-- End of 008.
