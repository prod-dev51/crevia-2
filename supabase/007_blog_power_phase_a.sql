-- =============================================================================
-- Crevia 2.0 — 007 · Blog Power Tools Phase A (idempotent, non-destructive)
-- -----------------------------------------------------------------------------
-- File:   supabase/007_blog_power_phase_a.sql
-- Target: The Crevia 2.0 Supabase project ONLY (never Crevia v1.0).
-- Apply:  AFTER 000 → 001 → 002 → 003 → 004 → 005 → 006.
-- Safe to run twice or more; no data is dropped or rewritten.
--
-- What this adds
--   1. Post lifecycle + pinning
--        · posts.status supports draft | scheduled | published (+ legacy archived/hidden)
--        · posts.scheduled_at · posts.published_at (existing) · posts.is_pinned · posts.pin_order
--        · draft / scheduled posts are readable ONLY by their author (and admins)
--          in post_is_readable(), posts_select_readable RLS and get_home_feed()
--        · publish_due_scheduled_posts() — atomic, duplicate-proof publisher (cron hook)
--        · publish_post_now(uuid) · cancel_scheduled_post(uuid) (owner only)
--        · pin_post(uuid) — max 3 pinned posts per blog enforced in the DB
--        · unpin_post(uuid) · reorder_pinned_posts(uuid[]) (owner only)
--   2. Private comments
--        · comments.is_private boolean NOT NULL DEFAULT false
--        · strict comments_select_readable RLS: third parties never read private bodies
--        · get_post_comments(uuid) RPC: full body for the comment author and the
--          blog owner; everyone else receives body = NULL + is_private = true +
--          is_masked = true (the UI shows a neutral "Private comment" placeholder).
--   3. Polls
--        · polls (1 per post) · poll_options (2–10) · poll_votes (PK poll/option/user)
--        · poll_votes_guard trigger: rejects votes on closed polls, invalid
--          options, duplicate votes and >1 option for single-choice polls
--        · create_or_update_poll(...) · cast_poll_vote(uuid, uuid[]) ·
--          get_poll_results(uuid) — anonymous aggregate counts & percentages
--          plus the viewer's own selections; NEVER exposes other voters' IDs.
--
-- Zero paid APIs ($0). No seed / demo data. No billing changes.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Posts: lifecycle (draft | scheduled | published) + pinning columns
-- -----------------------------------------------------------------------------
alter table public.posts
  add column if not exists scheduled_at timestamptz,
  add column if not exists published_at timestamptz,
  add column if not exists is_pinned boolean not null default false,
  add column if not exists pin_order integer;

-- Status CHECK: keep the legacy archived/hidden values (non-destructive) and add scheduled.
alter table public.posts
  drop constraint if exists posts_status_check;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'posts_status_check_v2'
       and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts
      add constraint posts_status_check_v2
      check (status in ('draft','scheduled','published','archived','hidden'));
  end if;
  -- Remove any older constraint with the original auto-generated name so only
  -- one CHECK applies after repeated runs.
  if exists (
    select 1 from pg_constraint
     where conname = 'posts_status_check'
       and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts drop constraint posts_status_check;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'posts_pin_order_check'
       and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts
      add constraint posts_pin_order_check
      check (pin_order is null or pin_order >= 0);
  end if;
end $$;

alter table public.posts
  alter column status set default 'published';

comment on column public.posts.status is
  'Post lifecycle: draft | scheduled | published (+ legacy archived/hidden). Only published posts are visible to other members; drafts and scheduled posts are author/admin only.';
comment on column public.posts.scheduled_at is
  'UTC timestamp when a scheduled post becomes published (publish_due_scheduled_posts). NULL for drafts and immediate posts.';
comment on column public.posts.published_at is
  'UTC timestamp when the post first became public. Set once on publish (coalesce keeps the original time).';
comment on column public.posts.is_pinned is
  'True when the owner pinned this published post to the top of their blog. Pinning never changes visibility.';
comment on column public.posts.pin_order is
  '0-based order among pinned posts of the same blog (NULL when not pinned).';

create index if not exists posts_author_status_idx
  on public.posts (author_id, status, updated_at desc);
create index if not exists posts_scheduled_due_idx
  on public.posts (scheduled_at)
  where status = 'scheduled';
create index if not exists posts_pinned_idx
  on public.posts (blog_id, pin_order)
  where is_pinned;

-- -----------------------------------------------------------------------------
-- 2. Private comments: column + strict RLS + safe public RPC
-- -----------------------------------------------------------------------------
alter table public.comments
  add column if not exists is_private boolean not null default false;

comment on column public.comments.is_private is
  'Private comment: only the comment author and the blog owner (plus admins) can read the body. Everyone else receives body = NULL from get_post_comments().';

create index if not exists comments_post_created_idx
  on public.comments (post_id, created_at);

-- Strict direct-table SELECT policy: private bodies are never readable by
-- third parties through PostgREST. The public UI reads via get_post_comments().
drop policy if exists comments_select_readable on public.comments;
create policy comments_select_readable on public.comments
  for select to anon, authenticated using (
    public.is_admin()
    or author_id = auth.uid()
    or (not is_hidden and not is_private and public.post_is_public(post_id))
    or (auth.uid() is not null and public.is_post_author(post_id))
  );

-- Safe public view of a post's comments.
--   · full body → NOT private, OR viewer is the comment author, OR viewer is
--     the blog owner (post author) / admin
--   · masked    → body = NULL, is_private = true, is_masked = true
--     (the UI renders a calm neutral "Private comment" placeholder)
create or replace function public.get_post_comments(p_post_id uuid)
returns table (
  comment_id uuid,
  post_id uuid,
  author_id uuid,
  parent_id uuid,
  body text,
  is_private boolean,
  is_masked boolean,
  is_hidden boolean,
  created_at timestamptz,
  updated_at timestamptz,
  author_handle text,
  author_display_name text,
  author_avatar_url text,
  author_default_avatar_key text,
  author_country_code text,
  author_country_status text,
  can_delete boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_owner boolean := false;
begin
  if not public.post_is_readable(p_post_id) and not public.is_admin() then
    raise exception 'post_not_found' using errcode = 'P0001';
  end if;

  v_owner := public.is_admin()
    or exists (select 1 from public.posts p where p.id = p_post_id and p.author_id = v_uid);

  return query
  select
    c.id as comment_id,
    c.post_id,
    c.author_id,
    c.parent_id,
    case
      when (not c.is_private) or (v_uid is not null and c.author_id = v_uid) or v_owner
        then c.content
      else null
    end as body,
    c.is_private,
    (c.is_private and not ((v_uid is not null and c.author_id = v_uid) or v_owner)) as is_masked,
    c.is_hidden,
    c.created_at,
    c.updated_at,
    pr.handle as author_handle,
    pr.display_name as author_display_name,
    pr.avatar_url as author_avatar_url,
    pr.default_avatar_key as author_default_avatar_key,
    pr.country_code as author_country_code,
    pr.country_status as author_country_status,
    (v_uid is not null and (c.author_id = v_uid or v_owner)) as can_delete
  from public.comments c
  join public.profiles pr on pr.id = c.author_id
  where c.post_id = p_post_id
    and (not c.is_hidden or v_owner or (v_uid is not null and c.author_id = v_uid))
  order by c.created_at asc, c.id asc
  limit 200;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Polls: tables + RLS + guard trigger
-- -----------------------------------------------------------------------------
create table if not exists public.polls (
  id             uuid primary key default gen_random_uuid(),
  post_id        uuid not null unique references public.posts(id) on delete cascade,
  author_id      uuid not null references public.profiles(id) on delete cascade,
  question       text not null check (char_length(question) between 1 and 200),
  allow_multiple boolean not null default false,
  ends_at        timestamptz,
  is_anonymous   boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

comment on table public.polls is
  'One poll per post (post_id UNIQUE). Results are anonymous aggregates; poll_votes user_id is never exposed by get_poll_results().';

create table if not exists public.poll_options (
  id         uuid primary key default gen_random_uuid(),
  poll_id    uuid not null references public.polls(id) on delete cascade,
  label      text not null check (char_length(label) between 1 and 100),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists poll_options_poll_sort_idx
  on public.poll_options (poll_id, sort_order);

create table if not exists public.poll_votes (
  poll_id    uuid not null references public.polls(id) on delete cascade,
  option_id  uuid not null references public.poll_options(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (poll_id, option_id, user_id)
);

create index if not exists poll_votes_poll_user_idx
  on public.poll_votes (poll_id, user_id);

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;

-- Helper: a poll is readable exactly when its post is readable.
create or replace function public.poll_is_readable(p_poll_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.polls p
    where p.id = p_poll_id
      and public.post_is_readable(p.post_id)
  );
$$;

drop policy if exists polls_select_readable on public.polls;
create policy polls_select_readable on public.polls
  for select to anon, authenticated using (public.post_is_readable(post_id));

drop policy if exists poll_options_select_readable on public.poll_options;
create policy poll_options_select_readable on public.poll_options
  for select to anon, authenticated using (public.poll_is_readable(poll_id));

-- Votes: a member can see ONLY their own rows directly. Nobody can list other
-- voters' identities; aggregate results come from get_poll_results().
drop policy if exists poll_votes_select_own on public.poll_votes;
create policy poll_votes_select_own on public.poll_votes
  for select to authenticated using (user_id = auth.uid());

-- Guard trigger: enforces one vote per poll for single-choice polls, keeps
-- multiple-choice polls duplicate-free, validates option ownership and rejects
-- votes after the deadline. Works even if a row is inserted outside the RPC.
create or replace function public.poll_votes_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_poll public.polls%rowtype;
begin
  select * into v_poll from public.polls where id = new.poll_id;
  if not found then
    raise exception 'poll_not_found' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.poll_options po
    where po.id = new.option_id and po.poll_id = new.poll_id
  ) then
    raise exception 'invalid_option' using errcode = 'P0001';
  end if;
  if v_poll.ends_at is not null and v_poll.ends_at <= now() then
    raise exception 'poll_closed' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.poll_votes pv
    where pv.poll_id = new.poll_id
      and pv.user_id = new.user_id
      and (not v_poll.allow_multiple or pv.option_id = new.option_id)
  ) then
    raise exception 'already_voted' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists poll_votes_guard on public.poll_votes;
create trigger poll_votes_guard
  before insert on public.poll_votes
  for each row execute function public.poll_votes_guard();

-- -----------------------------------------------------------------------------
-- 4. Post readability + policies (draft/scheduled are author/admin only)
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

drop policy if exists posts_insert_own on public.posts;
create policy posts_insert_own on public.posts
  for insert to authenticated with check (
    author_id = auth.uid()
    and public.has_active_blog()
    and public.owns_blog(blog_id)
    and (status in ('draft','scheduled','published'))
  );

-- -----------------------------------------------------------------------------
-- 5. Lifecycle RPCs
-- -----------------------------------------------------------------------------

-- Publishes every due scheduled post exactly once. Atomic: the UPDATE only
-- matches rows that are STILL 'scheduled' and due, so concurrent calls (or a
-- repeated cron tick) cannot double-publish or overwrite published_at.
-- Returns the number of posts published by THIS call (0 on repeat runs).
create or replace function public.publish_due_scheduled_posts()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer := 0;
begin
  update public.posts
     set status = 'published',
         published_at = coalesce(published_at, now()),
         updated_at = now()
   where status = 'scheduled'
     and scheduled_at is not null
     and scheduled_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Owner-only: publish one draft/scheduled post immediately.
create or replace function public.publish_post_now(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_post public.posts%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;
  select * into v_post from public.posts where id = p_post_id and author_id = v_uid for update;
  if not found then raise exception 'post_not_found' using errcode = 'P0001'; end if;
  if v_post.status not in ('draft','scheduled','published') then
    raise exception 'invalid_post_status' using errcode = 'P0001';
  end if;

  update public.posts
     set status = 'published',
         published_at = coalesce(published_at, now()),
         scheduled_at = null,
         updated_at = now()
   where id = v_post.id
  returning * into v_post;

  return jsonb_build_object(
    'ok', true, 'id', v_post.id, 'status', v_post.status,
    'published_at', v_post.published_at, 'scheduled_at', v_post.scheduled_at
  );
end;
$$;

-- Owner-only: cancel a scheduled post → moves it back to drafts.
create or replace function public.cancel_scheduled_post(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_post public.posts%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;
  select * into v_post from public.posts where id = p_post_id and author_id = v_uid for update;
  if not found then raise exception 'post_not_found' using errcode = 'P0001'; end if;
  if v_post.status <> 'scheduled' then
    raise exception 'not_scheduled' using errcode = 'P0001';
  end if;

  update public.posts
     set status = 'draft',
         scheduled_at = null,
         published_at = null,
         updated_at = now()
   where id = v_post.id
  returning * into v_post;

  return jsonb_build_object('ok', true, 'id', v_post.id, 'status', v_post.status);
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Pin RPCs (owner only; max 3 pinned per blog enforced in the DB)
-- -----------------------------------------------------------------------------
create or replace function public.pin_post(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_post public.posts%rowtype;
  v_count integer := 0;
  v_next integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  select p.* into v_post
    from public.posts p
    join public.blogs b on b.id = p.blog_id
   where p.id = p_post_id and b.owner_id = v_uid
   for update;
  if not found then raise exception 'post_not_found' using errcode = 'P0001'; end if;
  if v_post.status <> 'published' then
    raise exception 'post_not_published' using errcode = 'P0001';
  end if;

  if v_post.is_pinned then
    select count(*)::int into v_count from public.posts where blog_id = v_post.blog_id and is_pinned;
    return jsonb_build_object('ok', true, 'post_id', v_post.id, 'is_pinned', true,
                              'pin_order', v_post.pin_order, 'pinned_count', v_count);
  end if;

  select count(*)::int, coalesce(max(pin_order), -1) + 1
    into v_count, v_next
    from public.posts
   where blog_id = v_post.blog_id and is_pinned;
  if v_count >= 3 then
    raise exception 'pin_limit_reached' using errcode = 'P0001';
  end if;

  update public.posts
     set is_pinned = true, pin_order = v_next
   where id = v_post.id;

  return jsonb_build_object('ok', true, 'post_id', v_post.id, 'is_pinned', true,
                            'pin_order', v_next, 'pinned_count', v_count + 1);
end;
$$;

create or replace function public.unpin_post(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_post public.posts%rowtype;
  v_count integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  select p.* into v_post
    from public.posts p
    join public.blogs b on b.id = p.blog_id
   where p.id = p_post_id and b.owner_id = v_uid
   for update;
  if not found then raise exception 'post_not_found' using errcode = 'P0001'; end if;

  update public.posts
     set is_pinned = false, pin_order = null
   where id = v_post.id;

  -- Renumber the remaining pinned posts to a tight 0..n-1 order.
  with ordered as (
    select id, row_number() over (order by pin_order nulls last, id) - 1 as rn
      from public.posts
     where blog_id = v_post.blog_id and is_pinned
  )
  update public.posts p
     set pin_order = ordered.rn
    from ordered
   where p.id = ordered.id;

  select count(*)::int into v_count from public.posts where blog_id = v_post.blog_id and is_pinned;
  return jsonb_build_object('ok', true, 'post_id', v_post.id, 'is_pinned', false,
                            'pinned_count', v_count);
end;
$$;

create or replace function public.reorder_pinned_posts(p_post_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_blog uuid;
  v_ids uuid[] := coalesce(p_post_ids, '{}'::uuid[]);
  v_total integer := 0;
  v_updated integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  select id into v_blog from public.blogs where owner_id = v_uid limit 1;
  if v_blog is null then raise exception 'blog_not_found' using errcode = 'P0001'; end if;

  select count(*)::int into v_total from public.posts where blog_id = v_blog and is_pinned;

  if coalesce(array_length(v_ids, 1), 0) <> v_total then
    raise exception 'invalid_pin_order' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(v_ids) as x(cid)
     where x.cid is null
        or not exists (
          select 1 from public.posts p
           where p.id = x.cid and p.blog_id = v_blog and p.is_pinned
        )
  ) then
    raise exception 'invalid_pin_order' using errcode = 'P0001';
  end if;
  if (select count(distinct x.cid) from unnest(v_ids) as x(cid)) <> v_total then
    raise exception 'invalid_pin_order' using errcode = 'P0001';
  end if;

  update public.posts p
     set pin_order = (u.ord - 1)::int
    from unnest(v_ids) with ordinality as u(cid, ord)
   where p.id = u.cid and p.blog_id = v_blog and p.is_pinned;
  get diagnostics v_updated = row_count;

  return jsonb_build_object('ok', true, 'updated', v_updated);
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Poll RPCs
-- -----------------------------------------------------------------------------

-- Create or replace the poll attached to an owned post.
--   p_options: JSON array of 2–10 strings (or objects with a "label" field).
-- Errors: not_authenticated · not_active_member · post_not_found ·
--         invalid_poll_question · invalid_poll_options · invalid_poll_option
create or replace function public.create_or_update_poll(
  p_post_id uuid,
  p_question text,
  p_options jsonb,
  p_allow_multiple boolean default false,
  p_ends_at timestamptz default null,
  p_is_anonymous boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_post public.posts%rowtype;
  v_question text;
  v_labels text[];
  v_label text;
  v_poll public.polls%rowtype;
  v_options jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  select * into v_post from public.posts where id = p_post_id and author_id = v_uid;
  if not found then raise exception 'post_not_found' using errcode = 'P0001'; end if;

  v_question := btrim(coalesce(p_question, ''));
  if char_length(v_question) < 1 or char_length(v_question) > 200 then
    raise exception 'invalid_poll_question' using errcode = 'P0001';
  end if;

  if p_options is null or jsonb_typeof(p_options) <> 'array' then
    raise exception 'invalid_poll_options' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(
           btrim(case
             when jsonb_typeof(e) = 'string' then (e #>> '{}')
             when jsonb_typeof(e) = 'object' then coalesce(e ->> 'label', '')
             else ''
           end)
           order by ord), '{}'::text[])
    into v_labels
    from jsonb_array_elements(p_options) with ordinality as t(e, ord);

  if coalesce(array_length(v_labels, 1), 0) < 2 or array_length(v_labels, 1) > 10 then
    raise exception 'invalid_poll_options' using errcode = 'P0001';
  end if;
  foreach v_label in array v_labels loop
    if v_label is null or char_length(v_label) < 1 or char_length(v_label) > 100 then
      raise exception 'invalid_poll_option' using errcode = 'P0001';
    end if;
  end loop;

  insert into public.polls (post_id, author_id, question, allow_multiple, ends_at, is_anonymous)
  values (v_post.id, v_uid, v_question, coalesce(p_allow_multiple, false), p_ends_at, coalesce(p_is_anonymous, true))
  on conflict (post_id) do update
     set question = excluded.question,
         author_id = excluded.author_id,
         allow_multiple = excluded.allow_multiple,
         ends_at = excluded.ends_at,
         is_anonymous = excluded.is_anonymous,
         updated_at = now()
  returning * into v_poll;

  -- Replace options in their given order (removing old options also removes
  -- votes that pointed at them via ON DELETE CASCADE).
  delete from public.poll_options where poll_id = v_poll.id;
  insert into public.poll_options (poll_id, label, sort_order)
  select v_poll.id, x.lbl, (x.ord - 1)::int
    from unnest(v_labels) with ordinality as x(lbl, ord);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', po.id, 'label', po.label, 'sort_order', po.sort_order, 'created_at', po.created_at
         ) order by po.sort_order, po.created_at), '[]'::jsonb)
    into v_options
    from public.poll_options po
   where po.poll_id = v_poll.id;

  return jsonb_build_object(
    'id', v_poll.id, 'post_id', v_poll.post_id, 'author_id', v_poll.author_id,
    'question', v_poll.question, 'allow_multiple', v_poll.allow_multiple,
    'ends_at', v_poll.ends_at, 'is_anonymous', v_poll.is_anonymous,
    'created_at', v_poll.created_at, 'updated_at', v_poll.updated_at,
    'options', v_options
  );
end;
$$;

-- Cast a vote. Blocks duplicate votes (including a second option on a
-- single-choice poll) and votes after ends_at. Returns the recorded option ids.
create or replace function public.cast_poll_vote(
  p_poll_id uuid,
  p_option_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_poll public.polls%rowtype;
  v_ids uuid[] := coalesce(p_option_ids, '{}'::uuid[]);
  v_n integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_active_user() then raise exception 'not_active_member' using errcode = 'P0001'; end if;

  select * into v_poll from public.polls where id = p_poll_id;
  if not found or not public.post_is_readable(v_poll.post_id) then
    raise exception 'poll_not_found' using errcode = 'P0001';
  end if;

  if v_poll.ends_at is not null and v_poll.ends_at <= now() then
    raise exception 'poll_closed' using errcode = 'P0001';
  end if;

  v_n := coalesce(array_length(v_ids, 1), 0);
  if v_n < 1 then
    raise exception 'no_option_selected' using errcode = 'P0001';
  end if;
  if v_n > 1 and not v_poll.allow_multiple then
    raise exception 'single_choice_only' using errcode = 'P0001';
  end if;
  if (select count(distinct x.cid) from unnest(v_ids) as x(cid)) <> v_n then
    raise exception 'duplicate_option' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(v_ids) as x(cid)
     where x.cid is null
        or not exists (select 1 from public.poll_options po where po.id = x.cid and po.poll_id = v_poll.id)
  ) then
    raise exception 'invalid_option' using errcode = 'P0001';
  end if;

  -- Block duplicates: same option always; any earlier vote for single-choice.
  if exists (
    select 1 from public.poll_votes pv
     where pv.poll_id = v_poll.id
       and pv.user_id = v_uid
       and (not v_poll.allow_multiple or pv.option_id = any(v_ids))
  ) then
    raise exception 'already_voted' using errcode = 'P0001';
  end if;

  insert into public.poll_votes (poll_id, option_id, user_id)
  select v_poll.id, x.cid, v_uid from unnest(v_ids) as x(cid);

  return jsonb_build_object('ok', true, 'poll_id', v_poll.id, 'option_ids', to_jsonb(v_ids), 'voted', true);
end;
$$;

-- Anonymous results: aggregate counts & percentages + the viewer's own
-- selections only. No voter identity (user_id, email, handle…) is ever returned.
create or replace function public.get_poll_results(p_poll_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_poll public.polls%rowtype;
  v_total_votes integer := 0;
  v_total_voters integer := 0;
  v_my_ids uuid[] := '{}'::uuid[];
  v_closed boolean := false;
  v_options jsonb;
begin
  select * into v_poll from public.polls where id = p_poll_id;
  if not found or not public.post_is_readable(v_poll.post_id) then
    raise exception 'poll_not_found' using errcode = 'P0001';
  end if;

  select count(*)::int, count(distinct pv.user_id)::int,
         coalesce(array_agg(distinct pv.option_id) filter (where v_uid is not null and pv.user_id = v_uid), '{}'::uuid[])
    into v_total_votes, v_total_voters, v_my_ids
    from public.poll_votes pv
   where pv.poll_id = v_poll.id;

  v_closed := (v_poll.ends_at is not null and v_poll.ends_at <= now());

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', po.id,
           'label', po.label,
           'sort_order', po.sort_order,
           'votes', coalesce(vc.cnt, 0),
           'percentage', case when v_total_votes > 0 then round((coalesce(vc.cnt, 0)::numeric * 100.0 / v_total_votes), 1) else 0 end,
           'selected_by_me', (po.id = any(v_my_ids))
         ) order by po.sort_order, po.created_at), '[]'::jsonb)
    into v_options
    from public.poll_options po
    left join (
      select option_id, count(*)::int as cnt
        from public.poll_votes
       where poll_id = v_poll.id
       group by option_id
    ) vc on vc.option_id = po.id
   where po.poll_id = v_poll.id;

  return jsonb_build_object(
    'poll_id', v_poll.id,
    'post_id', v_poll.post_id,
    'question', v_poll.question,
    'allow_multiple', v_poll.allow_multiple,
    'is_anonymous', v_poll.is_anonymous,
    'ends_at', v_poll.ends_at,
    'is_closed', v_closed,
    'total_votes', v_total_votes,
    'total_voters', v_total_voters,
    'my_option_ids', to_jsonb(v_my_ids),
    'options', v_options
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. get_home_feed v3 (unchanged columns; explicitly published-only)
-- -----------------------------------------------------------------------------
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
  v_langs text[] := null;   -- selected content languages (null = all languages)
begin
  if v_tab not in ('recommended', 'friends', 'popular', 'latest') then
    raise exception 'invalid_feed_tab' using errcode = 'P0001';
  end if;

  if v_uid is not null then
    select exists (select 1 from public.user_interests ui where ui.user_id = v_uid) into v_has_interests;

    -- Content Languages preference: profiles.user_preferences -> 'content_languages'
    --   ['all'] / missing / [] / invalid-only  → v_langs stays null (no priority)
    --   ['ko','ja']                             → v_langs = {ja,ko}
    select array_agg(distinct x order by x)
      into v_langs
      from (
        select lower(btrim(e.val)) as x
          from public.profiles pr
          cross join lateral jsonb_array_elements_text(
                 case when jsonb_typeof(pr.user_preferences -> 'content_languages') = 'array'
                      then pr.user_preferences -> 'content_languages'
                      else '[]'::jsonb end) as e(val)
         where pr.id = v_uid
           and public.valid_content_language(e.val)
      ) s;
    if v_langs is null or coalesce(array_length(v_langs, 1), 0) = 0 then
      v_langs := null;
    end if;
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
      lower(split_part(coalesce(p.language, 'en'), '-', 1)) as post_lang,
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
      (v_langs is not null and c.post_lang = any(v_langs)) as lang_match,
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
      when v_tab = 'recommended' and v_langs is not null and s.lang_match then 'language_match'
      else 'popular'
    end as reason_kind,
    case
      when v_tab = 'recommended' and v_has_interests and s.match_score > 0 and m.kind is not null then m.value
      when v_tab = 'recommended' and v_langs is not null and s.lang_match then s.post_lang
      else null
    end as reason_value,
    case
      when v_tab = 'friends' then 'From your friends'
      when v_tab = 'latest' then 'Latest'
      when v_tab = 'popular' then 'Popular in beta'
      when v_tab = 'recommended' and v_has_interests and s.match_score > 0 and m.kind = 'tag' then 'Matches #' || m.value
      when v_tab = 'recommended' and v_has_interests and s.match_score > 0 and m.kind = 'category'
        then 'Matches ' || initcap(replace(m.value, '_', ' '))
      when v_tab = 'recommended' and v_langs is not null and s.lang_match then 'Matches your language'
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
    -- Recommended only: content-language matches first when the member chose
    -- specific reading languages (all languages still follow, never hidden).
    case when v_tab = 'recommended' and v_langs is not null then (case when s.lang_match then 0 else 1 end) else 0 end,
    case when v_tab = 'recommended' then (case when v_has_interests and s.match_score > 0 then 0 else 1 end) else 0 end,
    case when v_tab = 'recommended' then s.match_score else 0 end desc,
    case when v_tab in ('recommended', 'popular') then s.popularity else 0 end desc,
    s.published_at desc nulls last,
    s.created_at desc,
    s.id
  limit v_limit;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Function grants (EXECUTE revoked from PUBLIC, granted sparingly)
-- -----------------------------------------------------------------------------
revoke all on function public.post_is_readable(uuid) from public;
revoke all on function public.poll_is_readable(uuid) from public;
revoke all on function public.get_post_comments(uuid) from public;
revoke all on function public.publish_due_scheduled_posts() from public;
revoke all on function public.publish_post_now(uuid) from public;
revoke all on function public.cancel_scheduled_post(uuid) from public;
revoke all on function public.pin_post(uuid) from public;
revoke all on function public.unpin_post(uuid) from public;
revoke all on function public.reorder_pinned_posts(uuid[]) from public;
revoke all on function public.create_or_update_poll(uuid, text, jsonb, boolean, timestamptz, boolean) from public;
revoke all on function public.cast_poll_vote(uuid, uuid[]) from public;
revoke all on function public.get_poll_results(uuid) from public;
revoke all on function public.poll_votes_guard() from public;
revoke all on function public.get_home_feed(text, integer) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select on table public.polls to authenticated';
    execute 'grant select on table public.poll_options to authenticated';
    execute 'grant select on table public.poll_votes to authenticated';
    execute 'grant execute on function public.post_is_readable(uuid) to authenticated';
    execute 'grant execute on function public.poll_is_readable(uuid) to authenticated';
    execute 'grant execute on function public.get_post_comments(uuid) to authenticated';
    execute 'grant execute on function public.publish_due_scheduled_posts() to authenticated';
    execute 'grant execute on function public.publish_post_now(uuid) to authenticated';
    execute 'grant execute on function public.cancel_scheduled_post(uuid) to authenticated';
    execute 'grant execute on function public.pin_post(uuid) to authenticated';
    execute 'grant execute on function public.unpin_post(uuid) to authenticated';
    execute 'grant execute on function public.reorder_pinned_posts(uuid[]) to authenticated';
    execute 'grant execute on function public.create_or_update_poll(uuid, text, jsonb, boolean, timestamptz, boolean) to authenticated';
    execute 'grant execute on function public.cast_poll_vote(uuid, uuid[]) to authenticated';
    execute 'grant execute on function public.get_poll_results(uuid) to authenticated';
    execute 'grant execute on function public.get_home_feed(text, integer) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant select on table public.polls to anon';
    execute 'grant select on table public.poll_options to anon';
    execute 'grant execute on function public.post_is_readable(uuid) to anon';
    execute 'grant execute on function public.poll_is_readable(uuid) to anon';
    execute 'grant execute on function public.get_post_comments(uuid) to anon';
    execute 'grant execute on function public.get_poll_results(uuid) to anon';
    execute 'grant execute on function public.get_home_feed(text, integer) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.polls to service_role';
    execute 'grant all on table public.poll_options to service_role';
    execute 'grant all on table public.poll_votes to service_role';
    execute 'grant execute on function public.post_is_readable(uuid) to service_role';
    execute 'grant execute on function public.poll_is_readable(uuid) to service_role';
    execute 'grant execute on function public.get_post_comments(uuid) to service_role';
    execute 'grant execute on function public.publish_due_scheduled_posts() to service_role';
    execute 'grant execute on function public.publish_post_now(uuid) to service_role';
    execute 'grant execute on function public.cancel_scheduled_post(uuid) to service_role';
    execute 'grant execute on function public.pin_post(uuid) to service_role';
    execute 'grant execute on function public.unpin_post(uuid) to service_role';
    execute 'grant execute on function public.reorder_pinned_posts(uuid[]) to service_role';
    execute 'grant execute on function public.create_or_update_poll(uuid, text, jsonb, boolean, timestamptz, boolean) to service_role';
    execute 'grant execute on function public.cast_poll_vote(uuid, uuid[]) to service_role';
    execute 'grant execute on function public.get_poll_results(uuid) to service_role';
    execute 'grant execute on function public.get_home_feed(text, integer) to service_role';
  end if;
end $$;

-- End of 007.
