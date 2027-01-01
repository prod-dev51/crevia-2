-- =============================================================================
-- Crevia 2.0 — 028 · Blog Photos Gallery privacy hardening (idempotent, non-destructive)
-- -----------------------------------------------------------------------------
-- File:   supabase/028_blog_photos_gallery.sql
-- Target: The Crevia 2.0 Supabase project ONLY (never Crevia v1.0).
-- Apply:  AFTER 000 → 001 → … → 027.
-- Safe to run twice or more; no rows are deleted or rewritten.
--
-- Context
--   The photo gallery (사진첩 / Photos, #/c/<handle>/photos) reuses EXISTING post
--   media only: media_uploads image rows (bucket + storage_path) and an https
--   post cover_url. Nothing is re-uploaded or copied.
--
-- What this migration changes (privacy only — no policy is weakened)
--   1. Bucket crevia2-media becomes PRIVATE.
--        · Before: public bucket + `select using (bucket_id = 'crevia2-media')`
--          for anon/authenticated → anyone holding the public object URL could
--          fetch a photo from a private / friends-only post.
--        · Now: a private bucket whose SELECT policy only lets a viewer read an
--          object when
--              (a) it lives in their own upload folder  {auth.uid()}/…
--          or  (b) public.media_is_readable(bucket, path) is true — i.e. the
--                  object belongs to a non-deleted media_uploads row whose post
--                  is readable by the caller (public · friends · author ·
--                  admin, with blocks and category visibility applied by the
--                  existing post_is_readable()).
--        · Photos are served to the gallery as short-lived signed URLs created
--          through the Storage API (createSignedUrls). The Storage API enforces
--          this same SELECT policy, so an unauthorised viewer cannot sign or
--          fetch the file, and a public URL (…/object/public/crevia2-media/…)
--          no longer resolves.
--        · Owner-folder INSERT / UPDATE / DELETE policies are unchanged.
--   2. public.media_is_readable(p_bucket, p_path) — SECURITY DEFINER helper used
--        by the Storage SELECT policy. EXECUTE is granted only to anon,
--        authenticated and service_role (never PUBLIC).
--   3. public.get_blog_gallery(..., p_tz text DEFAULT 'UTC')
--        · Same visibility logic as 008 (every row gated by post_is_readable(),
--          published posts only, category filter, cover + media sources,
--          total_count = filtered visible count). Only the "photo date" used by
--          the date filter / month grouping is now computed in the viewer's IANA
--          timezone p_tz (invalid names fall back to UTC) instead of always UTC.
--        · The legacy 7-argument signature is dropped first so there is exactly
--          one function; older clients that still pass 7 named arguments keep
--          working because p_tz has a default.
--   4. Grants re-applied: get_blog_gallery → anon, authenticated, service_role.
--
-- Zero paid APIs ($0). No new tables. No seed/test rows. No existing data change.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. media_is_readable(bucket, path) — is this storage object readable by caller?
-- -----------------------------------------------------------------------------
create or replace function public.media_is_readable(p_bucket text, p_path text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.media_uploads m
     where m.bucket = p_bucket
       and m.storage_path = p_path
       and not m.is_deleted
       and (
             m.user_id = auth.uid()                       -- the uploader (own file)
             or public.is_admin()                         -- Crevia admin
             or (m.post_id is not null and public.post_is_readable(m.post_id))
           )
  );
$$;

comment on function public.media_is_readable(text, text) is
  'Storage SELECT gate for crevia2-media: true only for the uploader, an admin, or when the media row is attached to a post the caller may read (public / friends / author / admin, blocks + category visibility via post_is_readable).';

revoke all on function public.media_is_readable(text, text) from public;
grant execute on function public.media_is_readable(text, text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Private crevia2-media bucket + authorized-only Storage SELECT policy
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('crevia2-media', 'crevia2-media', false, null,
            array['image/png','image/jpeg','image/webp','image/gif','video/mp4','video/webm'])
    on conflict (id) do update set public = false;

    -- Remove the old blanket public read (this was the direct-URL leak).
    execute 'drop policy if exists crevia2_media_public_read on storage.objects';
    execute 'drop policy if exists crevia2_media_read_authorized on storage.objects';
    execute $p$create policy crevia2_media_read_authorized on storage.objects
      for select to anon, authenticated using (
        bucket_id = 'crevia2-media'
        and (
          (auth.uid() is not null and (storage.foldername(name))[1] = auth.uid()::text)
          or public.media_is_readable(bucket_id, name)
        )
      )$p$;

    -- Owner-folder write policies (re-ensured idempotently — unchanged rules).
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
  else
    raise notice '028: storage schema not present — skipped crevia2-media bucket/RLS (apply on Supabase).';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 3. get_blog_gallery — same privacy gate + viewer-timezone photo dates
-- -----------------------------------------------------------------------------
drop function if exists public.get_blog_gallery(uuid, uuid, date, date, text, integer, integer);

create or replace function public.get_blog_gallery(
  p_blog_id uuid,
  p_category_id uuid default null,
  p_date_from date default null,
  p_date_to date default null,
  p_sort text default 'newest',
  p_limit integer default 60,
  p_offset integer default 0,
  p_tz text default 'UTC'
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
  v_tz text := coalesce(nullif(btrim(p_tz), ''), 'UTC');
begin
  if p_blog_id is null then return; end if;
  if not exists (select 1 from pg_timezone_names tz where tz.name = v_tz) then
    v_tz := 'UTC';
  end if;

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
       and (b.owner_id = auth.uid() or b.is_public or public.is_admin())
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
           ((p.effective_at at time zone v_tz)::date) as pdate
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

comment on function public.get_blog_gallery(uuid, uuid, date, date, text, integer, integer, text) is
  'Photo gallery for one blog: references existing media_uploads image rows + https post cover_url only. Every row is gated by post_is_readable() (public / friends / private + blocks + category visibility). Only published posts are listed. Photo dates / date filters use the viewer timezone p_tz (invalid → UTC). Storage objects are private; photos are fetched via short-lived signed URLs.';

revoke all on function public.get_blog_gallery(uuid, uuid, date, date, text, integer, integer, text) from public;
grant execute on function public.get_blog_gallery(uuid, uuid, date, date, text, integer, integer, text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Self-check (raises → whole transaction rolls back on any failure)
-- -----------------------------------------------------------------------------
do $$
declare
  v_pub boolean;
  v_pol integer;
  v_fn integer;
begin
  if to_regclass('storage.buckets') is not null then
    select public into v_pub from storage.buckets where id = 'crevia2-media';
    if v_pub is distinct from false then
      raise exception '028: crevia2-media bucket must be private (found public=%)', v_pub;
    end if;
    select count(*) into v_pol from pg_policies
     where schemaname = 'storage' and tablename = 'objects' and policyname = 'crevia2_media_read_authorized';
    if v_pol <> 1 then raise exception '028: storage read policy crevia2_media_read_authorized missing'; end if;
    select count(*) into v_pol from pg_policies
     where schemaname = 'storage' and tablename = 'objects' and policyname = 'crevia2_media_public_read';
    if v_pol <> 0 then raise exception '028: legacy blanket public read policy still present'; end if;
  end if;

  select count(*) into v_fn from pg_proc
   where pronamespace = 'public'::regnamespace and proname = 'media_is_readable';
  if v_fn <> 1 then raise exception '028: media_is_readable missing'; end if;

  if to_regprocedure('public.get_blog_gallery(uuid,uuid,date,date,text,integer,integer)') is not null then
    raise exception '028: legacy 7-argument get_blog_gallery still exists';
  end if;
  if to_regprocedure('public.get_blog_gallery(uuid,uuid,date,date,text,integer,integer,text)') is null then
    raise exception '028: 8-argument get_blog_gallery missing';
  end if;

  raise notice '028: blog photos gallery privacy hardening OK (bucket private + authorized-only storage read + timezone-aware gallery RPC).';
end $$;
