-- =============================================================================
-- Crevia 2.0 — Mutual Two-Way Friends + Content-based Post Recommendations
-- (idempotent, non-destructive)
-- =============================================================================
-- File:   supabase/004_friends_and_recommendations.sql
-- Target: The Crevia 2.0 Supabase project ONLY (never Crevia v1.0).
-- Apply:  AFTER 000 → 001 → 002 → 003. Safe to re-run (no data is dropped).
-- If 000/001/002/003 are re-run later, re-run 004 afterwards as well.
--
-- Design rules (owner requests #74541 + #74554):
--   · Friends is MUTUAL and TWO-WAY — a friendship exists ONLY after the
--     recipient accepts a request. There is no one-way follow.
--   · The legacy `follows` table is left untouched (deprecated, non-destructive).
--   · Blocked members (either direction) can NEVER send friend requests, show
--     up in friend actions, read each other's friends-only posts, or appear in
--     the home feed / recommendations.
--   · Muting hides a member's posts from your feed without blocking them.
--   · Recommendations are CONTENT-based only (post category + tag overlap) —
--     NEVER people recommendations. Zero AI / paid APIs ($0): pure SQL scoring.
--   · Post visibility: 'public' | 'friends' | 'private'.
--       public  → anyone (signed out or in) when the blog is public
--       friends → mutual friends (+ the author, admins) only
--       private → the author (+ admins) only
--
-- Contents
--   1. posts: tags text[], expanded category taxonomy, visibility friends|public|private
--   2. Tables + indexes + RLS + grants
--        friend_requests · friendships · user_blocks · muted_authors
--        user_interests · post_feedback
--   3. Helper functions (are_friends, is_blocked_pair, is_muted, valid_post_category)
--   4. Post readability: post_is_readable() + posts_select_readable policy
--   5. Friend RPCs
--        send_friend_request · respond_friend_request · cancel_friend_request
--        remove_friend · block_user · unblock_user · mute_author · unmute_author
--   6. Interest / feedback / feed RPCs
--        add_user_interest · remove_user_interest · reset_recommendations
--        mark_post_not_interested · get_home_feed
--   7. Notifications type check (friend_request, friend_accepted) + grants
--
-- No demo/seed posts live in this file — demo content is created only inside
-- the local Playwright mock database.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Posts: taxonomy + visibility
-- -----------------------------------------------------------------------------
alter table public.posts
  add column if not exists tags text[] not null default '{}'::text[];

comment on column public.posts.tags is
  'Lowercase content tags (max 10, [a-z0-9_-], 1–24 chars). Normalized by the posts_normalize_taxonomy trigger. Used only for $-free content-based recommendations.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'posts_tags_limit'
       and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts
      add constraint posts_tags_limit check (cardinality(tags) <= 10);
  end if;
end $$;

-- Category taxonomy: the original 7 + 13 interest categories.
-- (Kept as a text CHECK so the app stays zero-build / zero-enum-migration.)
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'posts_category_check' and conrelid = 'public.posts'::regclass) then
    alter table public.posts drop constraint posts_category_check;
  end if;
  alter table public.posts
    add constraint posts_category_check
    check (category in (
      'daily_life','development','novel','art','game','free_talk','other',
      'photography','travel','food','music','books','study',
      'health','lifestyle','business','science','movie','sports','fashion'
    ));
end $$;

-- Visibility: legacy 'followers' is migrated to the mutual 'friends' value.
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'posts_visibility_check' and conrelid = 'public.posts'::regclass) then
    alter table public.posts drop constraint posts_visibility_check;
  end if;
  update public.posts set visibility = 'friends' where visibility = 'followers';
  alter table public.posts
    add constraint posts_visibility_check
    check (visibility in ('public','friends','private'));
end $$;

create index if not exists posts_tags_gin on public.posts using gin (tags);
create index if not exists posts_category_public_idx
  on public.posts (category, published_at desc)
  where status = 'published' and visibility = 'public';

-- Normalize category + tags on every write (lowercase, strip '#', drop invalid,
-- dedupe, keep the first 10). Runs for members and admins alike.
create or replace function public.normalize_post_taxonomy()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tags text[] := '{}';
begin
  new.category := lower(btrim(coalesce(new.category, 'free_talk')));
  if new.tags is null then
    new.tags := '{}'::text[];
  else
    -- Keep the member's order: first occurrence of each valid tag wins, max 10.
    select coalesce(array_agg(t order by first_ord), '{}')
      into v_tags
      from (
        select t, min(ord) as first_ord
          from (
            select lower(btrim(regexp_replace(x, '^#+', ''))) as t, ord
              from unnest(new.tags) with ordinality as u(x, ord)
          ) raw
         where t ~ '^[a-z0-9][a-z0-9_-]{0,23}$'
         group by t
      ) g;
    new.tags := coalesce(v_tags[1:10], '{}'::text[]);
  end if;
  return new;
end;
$$;

drop trigger if exists posts_normalize_taxonomy on public.posts;
create trigger posts_normalize_taxonomy
  before insert or update of category, tags on public.posts
  for each row execute function public.normalize_post_taxonomy();


-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------

-- 2.1 Friend requests (pending → accepted | rejected | canceled)
create table if not exists public.friend_requests (
  id            uuid primary key default gen_random_uuid(),
  sender_id     uuid not null references public.profiles(id) on delete cascade,
  recipient_id  uuid not null references public.profiles(id) on delete cascade,
  status        text not null default 'pending' check (status in ('pending','accepted','rejected','canceled')),
  message       text check (message is null or char_length(message) <= 300),
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  constraint friend_requests_not_self check (sender_id <> recipient_id)
);

-- At most ONE active pending request per unordered pair (either direction).
create unique index if not exists friend_requests_one_pending_pair
  on public.friend_requests (least(sender_id, recipient_id), greatest(sender_id, recipient_id))
  where status = 'pending';
create index if not exists friend_requests_recipient_idx
  on public.friend_requests (recipient_id, status, created_at desc);
create index if not exists friend_requests_sender_idx
  on public.friend_requests (sender_id, status, created_at desc);

comment on table public.friend_requests is
  'Mutual friend requests. Writes go through the audited SECURITY DEFINER RPCs only (send / respond / cancel).';

-- 2.2 Friendships — canonical unordered pair, mutual ONLY after acceptance
create table if not exists public.friendships (
  user_a_id  uuid not null references public.profiles(id) on delete cascade,
  user_b_id  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a_id, user_b_id),
  constraint friendships_canonical_order check (user_a_id < user_b_id)
);
create index if not exists friendships_user_b_idx on public.friendships (user_b_id);

comment on table public.friendships is
  'Two-way friendships (canonical user_a_id < user_b_id). Created only when the recipient accepts a friend request; removed by either side via remove_friend().';

-- 2.3 Blocks (either direction blocks friend requests, friend actions, feeds)
create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

-- 2.4 Muted authors — hide their posts from your feed without blocking them
create table if not exists public.muted_authors (
  user_id        uuid not null references public.profiles(id) on delete cascade,
  muted_user_id  uuid not null references public.profiles(id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (user_id, muted_user_id),
  constraint muted_authors_not_self check (user_id <> muted_user_id)
);
create index if not exists muted_authors_muted_idx on public.muted_authors (muted_user_id);

-- 2.5 Member interests (cold-start + learned weights) — content topics only
create table if not exists public.user_interests (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('category','tag')),
  value      text not null check (value = lower(btrim(value)) and value ~ '^[a-z0-9][a-z0-9_-]{0,23}$'),
  source     text not null default 'manual' check (source in ('manual','derived')),
  weight     numeric not null default 1 check (weight >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, value)
);
create index if not exists user_interests_topic_idx on public.user_interests (kind, value);

-- 2.6 Post feedback ("Not interested") — never a people signal
create table if not exists public.post_feedback (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  post_id    uuid not null references public.posts(id) on delete cascade,
  feedback   text not null default 'not_interested' check (feedback in ('not_interested')),
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index if not exists post_feedback_post_idx on public.post_feedback (post_id);

-- 2.7 RLS — own-row reads only; every write goes through the RPCs below
alter table public.friend_requests enable row level security;
alter table public.friendships   enable row level security;
alter table public.user_blocks   enable row level security;
alter table public.muted_authors enable row level security;
alter table public.user_interests enable row level security;
alter table public.post_feedback enable row level security;

drop policy if exists friend_requests_select_involved on public.friend_requests;
create policy friend_requests_select_involved on public.friend_requests
  for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid() or public.is_admin());

drop policy if exists friendships_select_own on public.friendships;
create policy friendships_select_own on public.friendships
  for select to authenticated
  using (user_a_id = auth.uid() or user_b_id = auth.uid() or public.is_admin());

drop policy if exists user_blocks_select_own on public.user_blocks;
create policy user_blocks_select_own on public.user_blocks
  for select to authenticated
  using (blocker_id = auth.uid() or public.is_admin());

drop policy if exists muted_authors_select_own on public.muted_authors;
create policy muted_authors_select_own on public.muted_authors
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists user_interests_select_own on public.user_interests;
create policy user_interests_select_own on public.user_interests
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists post_feedback_select_own on public.post_feedback;
create policy post_feedback_select_own on public.post_feedback
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

do $$
declare
  t text;
begin
  foreach t in array array['friend_requests','friendships','user_blocks','muted_authors','user_interests','post_feedback']
  loop
    execute format('revoke all on table public.%I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on table public.%I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke insert, update, delete, truncate on table public.%I from authenticated', t);
      execute format('grant select on table public.%I to authenticated', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant select, insert, update, delete on table public.%I to service_role', t);
    end if;
  end loop;
end $$;


-- -----------------------------------------------------------------------------
-- 3. Helper functions (SECURITY DEFINER so RLS policies can call them safely)
-- -----------------------------------------------------------------------------

-- True when the two members are mutual friends (order-independent).
create or replace function public.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_a is not null and p_b is not null and p_a <> p_b and exists (
    select 1 from public.friendships f
    where f.user_a_id = least(p_a, p_b) and f.user_b_id = greatest(p_a, p_b)
  );
$$;

-- True when either member has blocked the other.
create or replace function public.is_blocked_pair(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_a is not null and p_b is not null and exists (
    select 1 from public.user_blocks ub
    where (ub.blocker_id = p_a and ub.blocked_id = p_b)
       or (ub.blocker_id = p_b and ub.blocked_id = p_a)
  );
$$;

-- True when p_user muted p_author (hides their posts from feed/recommendations).
create or replace function public.is_muted(p_user uuid, p_author uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_user is not null and p_author is not null and exists (
    select 1 from public.muted_authors ma
    where ma.user_id = p_user and ma.muted_user_id = p_author
  );
$$;

-- Category taxonomy (kept in one place for the RPCs).
create or replace function public.valid_post_category(p_category text)
returns boolean
language sql
immutable
as $$
  select lower(coalesce(p_category, '')) = any (array[
    'daily_life','development','novel','art','game','free_talk','other',
    'photography','travel','food','music','books','study',
    'health','lifestyle','business','science','movie','sports','fashion'
  ]);
$$;

revoke all on function public.are_friends(uuid, uuid) from public;
revoke all on function public.is_blocked_pair(uuid, uuid) from public;
revoke all on function public.is_muted(uuid, uuid) from public;
revoke all on function public.valid_post_category(text) from public;
revoke all on function public.normalize_post_taxonomy() from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.are_friends(uuid, uuid) to authenticated';
    execute 'grant execute on function public.is_blocked_pair(uuid, uuid) to authenticated';
    execute 'grant execute on function public.is_muted(uuid, uuid) to authenticated';
    execute 'grant execute on function public.valid_post_category(text) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.are_friends(uuid, uuid) to anon';
    execute 'grant execute on function public.is_blocked_pair(uuid, uuid) to anon';
    execute 'grant execute on function public.valid_post_category(text) to anon';
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 4. Post readability — public | friends | private
-- -----------------------------------------------------------------------------

-- public  → anyone while the blog is public and the author is active
--           (blocked pairs never see each other's posts)
-- friends → mutual friends (+ author, admins) only
-- private → author (+ admins) only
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
        (po.status = 'published' and po.visibility = 'public' and b.is_public
          and (auth.uid() is null or not public.is_blocked_pair(auth.uid(), po.author_id)))
        or po.author_id = auth.uid()
        or public.is_admin()
        or (po.status = 'published' and po.visibility = 'friends' and b.is_public
            and auth.uid() is not null
            and public.are_friends(auth.uid(), po.author_id)
            and not public.is_blocked_pair(auth.uid(), po.author_id))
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
        and (auth.uid() is null or not public.is_blocked_pair(auth.uid(), author_id)))
    or (status = 'published' and visibility = 'friends' and auth.uid() is not null
        and public.are_friends(auth.uid(), author_id)
        and public.blog_is_public(blog_id) and public.profile_is_active(author_id)
        and not public.is_blocked_pair(auth.uid(), author_id))
  );


-- -----------------------------------------------------------------------------
-- 5. Friend RPCs
-- -----------------------------------------------------------------------------

-- 5.1 Send a friend request (spam-guarded).
--     Errors (P0001): not_authenticated · not_active_member · profile_not_found ·
--     cannot_friend_self · invalid_message · friend_request_blocked ·
--     already_friends · friend_request_already_pending · friend_request_cooldown ·
--     friend_request_pending_limit · friend_request_rate_limited
create or replace function public.send_friend_request(
  p_recipient_id uuid,
  p_message text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_raw text := btrim(coalesce(p_message, ''));
  v_msg text;
  v_recipient public.profiles%rowtype;
  v_sender public.profiles%rowtype;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if not public.is_active_user() then
    raise exception 'not_active_member' using errcode = 'P0001';
  end if;
  if p_recipient_id is null then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;
  if p_recipient_id = v_uid then
    raise exception 'cannot_friend_self' using errcode = 'P0001';
  end if;
  if char_length(v_raw) > 300 then
    raise exception 'invalid_message' using errcode = 'P0001';
  end if;
  v_msg := nullif(v_raw, '');

  select * into v_recipient from public.profiles where id = p_recipient_id;
  if not found or v_recipient.status <> 'active' then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;

  -- Blocking works in BOTH directions: neither side can reach the other.
  if public.is_blocked_pair(v_uid, p_recipient_id) then
    raise exception 'friend_request_blocked' using errcode = 'P0001';
  end if;

  if public.are_friends(v_uid, p_recipient_id) then
    raise exception 'already_friends' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.friend_requests fr
     where fr.status = 'pending'
       and ((fr.sender_id = v_uid and fr.recipient_id = p_recipient_id)
         or (fr.sender_id = p_recipient_id and fr.recipient_id = v_uid))
  ) then
    raise exception 'friend_request_already_pending' using errcode = 'P0001';
  end if;

  -- Cooldown after a rejection: the same sender cannot re-ask the same member for 24h.
  if exists (
    select 1 from public.friend_requests fr
     where fr.sender_id = v_uid and fr.recipient_id = p_recipient_id
       and fr.status = 'rejected'
       and fr.responded_at > now() - interval '24 hours'
  ) then
    raise exception 'friend_request_cooldown' using errcode = 'P0001';
  end if;

  -- Spam guards: cap pending outbound requests + hourly send rate.
  if (select count(*) from public.friend_requests fr where fr.sender_id = v_uid and fr.status = 'pending') >= 20 then
    raise exception 'friend_request_pending_limit' using errcode = 'P0001';
  end if;
  if (select count(*) from public.friend_requests fr where fr.sender_id = v_uid and fr.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'friend_request_rate_limited' using errcode = 'P0001';
  end if;

  insert into public.friend_requests (sender_id, recipient_id, status, message)
  values (v_uid, p_recipient_id, 'pending', v_msg)
  returning id into v_id;

  select * into v_sender from public.profiles where id = v_uid;

  insert into public.notifications (recipient_id, recipient_role, type, title, body, link, payload_json)
  values (
    p_recipient_id, 'user', 'friend_request',
    coalesce('@' || v_sender.handle, nullif(v_sender.display_name, ''), 'A member') || ' sent you a friend request',
    coalesce(v_msg, 'Open Friends to accept or reject.'),
    '/friends?tab=received',
    jsonb_build_object('action', 'friend_request', 'request_id', v_id, 'sender_id', v_uid,
                       'sender_handle', v_sender.handle)
  );

  return jsonb_build_object('ok', true, 'request_id', v_id, 'status', 'pending');
end;
$$;

-- 5.2 Recipient accepts or rejects a pending request.
--     accept → atomically creates the canonical friendship row + notifies the sender.
--     reject → request becomes 'rejected' (no notification to the sender).
--     Errors: not_authenticated · invalid_decision · friend_request_not_found ·
--             not_request_recipient · friend_request_not_pending · friend_request_blocked
create or replace function public.respond_friend_request(
  p_request_id uuid,
  p_decision text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_dec text := lower(btrim(coalesce(p_decision, '')));
  v_req public.friend_requests%rowtype;
  v_actor public.profiles%rowtype;
  v_a uuid;
  v_b uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if v_dec not in ('accept', 'reject') then
    raise exception 'invalid_decision' using errcode = 'P0001';
  end if;

  select * into v_req from public.friend_requests where id = p_request_id for update;
  if not found then
    raise exception 'friend_request_not_found' using errcode = 'P0001';
  end if;
  if v_req.recipient_id <> v_uid then
    raise exception 'not_request_recipient' using errcode = 'P0001';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'friend_request_not_pending' using errcode = 'P0001';
  end if;

  if v_dec = 'accept' then
    if public.is_blocked_pair(v_req.sender_id, v_req.recipient_id) then
      raise exception 'friend_request_blocked' using errcode = 'P0001';
    end if;

    v_a := least(v_req.sender_id, v_req.recipient_id);
    v_b := greatest(v_req.sender_id, v_req.recipient_id);
    insert into public.friendships (user_a_id, user_b_id)
    values (v_a, v_b)
    on conflict (user_a_id, user_b_id) do nothing;

    update public.friend_requests
       set status = 'accepted', responded_at = now()
     where id = v_req.id;

    select * into v_actor from public.profiles where id = v_uid;

    insert into public.notifications (recipient_id, recipient_role, type, title, body, link, payload_json)
    values (
      v_req.sender_id, 'user', 'friend_accepted',
      coalesce('@' || v_actor.handle, nullif(v_actor.display_name, ''), 'A member') || ' accepted your friend request',
      'You are now friends on Crevia. Their posts appear in your Friends feed.',
      '/friends',
      jsonb_build_object('action', 'friend_accepted', 'request_id', v_req.id,
                         'user_id', v_uid, 'handle', v_actor.handle)
    );

    return jsonb_build_object('ok', true, 'status', 'accepted', 'friend_id', v_uid);
  end if;

  update public.friend_requests
     set status = 'rejected', responded_at = now()
   where id = v_req.id;

  return jsonb_build_object('ok', true, 'status', 'rejected');
end;
$$;

-- 5.3 Sender cancels their own pending request.
create or replace function public.cancel_friend_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.friend_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  select * into v_req from public.friend_requests where id = p_request_id for update;
  if not found then
    raise exception 'friend_request_not_found' using errcode = 'P0001';
  end if;
  if v_req.sender_id <> v_uid then
    raise exception 'not_request_sender' using errcode = 'P0001';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'friend_request_not_pending' using errcode = 'P0001';
  end if;

  update public.friend_requests
     set status = 'canceled'
   where id = v_req.id;

  return jsonb_build_object('ok', true, 'status', 'canceled', 'request_id', v_req.id);
end;
$$;

-- 5.4 Either side can unfriend (mutual removal).
create or replace function public.remove_friend(p_friend_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_a uuid;
  v_b uuid;
  v_cnt integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_friend_id is null or p_friend_id = v_uid then
    raise exception 'not_friends' using errcode = 'P0001';
  end if;

  v_a := least(v_uid, p_friend_id);
  v_b := greatest(v_uid, p_friend_id);

  delete from public.friendships where user_a_id = v_a and user_b_id = v_b;
  get diagnostics v_cnt = row_count;
  if v_cnt = 0 then
    raise exception 'not_friends' using errcode = 'P0001';
  end if;

  return jsonb_build_object('ok', true, 'removed', v_cnt);
end;
$$;

-- 5.5 Block a member. Also removes any friendship + pending requests between the pair.
create or replace function public.block_user(p_target_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_target public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_target_id is null then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;
  if p_target_id = v_uid then
    raise exception 'cannot_block_self' using errcode = 'P0001';
  end if;

  select * into v_target from public.profiles where id = p_target_id;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;

  insert into public.user_blocks (blocker_id, blocked_id)
  values (v_uid, p_target_id)
  on conflict (blocker_id, blocked_id) do nothing;

  delete from public.friendships
   where user_a_id = least(v_uid, p_target_id)
     and user_b_id = greatest(v_uid, p_target_id);

  delete from public.friend_requests
   where status = 'pending'
     and ((sender_id = v_uid and recipient_id = p_target_id)
       or (sender_id = p_target_id and recipient_id = v_uid));

  return jsonb_build_object('ok', true, 'blocked', true, 'target_id', p_target_id);
end;
$$;

-- 5.6 Unblock a member.
create or replace function public.unblock_user(p_target_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_cnt integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_target_id is null then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;

  delete from public.user_blocks where blocker_id = v_uid and blocked_id = p_target_id;
  get diagnostics v_cnt = row_count;

  return jsonb_build_object('ok', true, 'blocked', false, 'removed', v_cnt, 'target_id', p_target_id);
end;
$$;

-- 5.7 Mute / unmute an author — hides their posts from your feed, without blocking.
create or replace function public.mute_author(p_target_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_target_id is null then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;
  if p_target_id = v_uid then
    raise exception 'cannot_mute_self' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_target_id) then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;

  insert into public.muted_authors (user_id, muted_user_id)
  values (v_uid, p_target_id)
  on conflict (user_id, muted_user_id) do nothing;

  return jsonb_build_object('ok', true, 'muted', true, 'target_id', p_target_id);
end;
$$;

create or replace function public.unmute_author(p_target_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_cnt integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_target_id is null then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;

  delete from public.muted_authors where user_id = v_uid and muted_user_id = p_target_id;
  get diagnostics v_cnt = row_count;

  return jsonb_build_object('ok', true, 'muted', false, 'removed', v_cnt, 'target_id', p_target_id);
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Interests / feedback / feed RPCs (content-based only — ZERO AI / $0)
-- -----------------------------------------------------------------------------

-- 6.1 Add (or re-assert as manual) a category or tag interest.
--     Errors: not_authenticated · invalid_interest_kind · invalid_interest_value · too_many_interests
create or replace function public.add_user_interest(p_kind text, p_value text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_val text := lower(btrim(regexp_replace(coalesce(p_value, ''), '^#+', '')));
  v_total integer;
  v_row public.user_interests%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if v_kind not in ('category', 'tag') then
    raise exception 'invalid_interest_kind' using errcode = 'P0001';
  end if;
  if v_val !~ '^[a-z0-9][a-z0-9_-]{0,23}$' then
    raise exception 'invalid_interest_value' using errcode = 'P0001';
  end if;
  if v_kind = 'category' and not public.valid_post_category(v_val) then
    raise exception 'invalid_interest_value' using errcode = 'P0001';
  end if;

  select * into v_row from public.user_interests ui
   where ui.user_id = v_uid and ui.kind = v_kind and ui.value = v_val;

  if not found then
    select count(*) into v_total from public.user_interests ui where ui.user_id = v_uid;
    if v_total >= 30 then
      raise exception 'too_many_interests' using errcode = 'P0001';
    end if;
    insert into public.user_interests (user_id, kind, value, source, weight)
    values (v_uid, v_kind, v_val, 'manual', 1);
  else
    update public.user_interests
       set source = 'manual', weight = greatest(weight, 1), updated_at = now()
     where user_id = v_uid and kind = v_kind and value = v_val;
  end if;

  return jsonb_build_object('ok', true, 'kind', v_kind, 'value', v_val, 'source', 'manual');
end;
$$;

-- 6.2 Remove an interest.
create or replace function public.remove_user_interest(p_kind text, p_value text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_val text := lower(btrim(regexp_replace(coalesce(p_value, ''), '^#+', '')));
  v_cnt integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if v_kind not in ('category', 'tag') then
    raise exception 'invalid_interest_kind' using errcode = 'P0001';
  end if;

  delete from public.user_interests ui
   where ui.user_id = v_uid and ui.kind = v_kind and ui.value = v_val;
  get diagnostics v_cnt = row_count;

  return jsonb_build_object('ok', true, 'removed', v_cnt, 'kind', v_kind, 'value', v_val);
end;
$$;

-- 6.3 Reset recommendations — clears learned (derived) interests + feedback and
--     resets weights to 1. Manual interests the member picked stay (weight 1).
create or replace function public.reset_recommendations()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_learned integer := 0;
  v_feedback integer := 0;
  v_kept integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  delete from public.post_feedback pf where pf.user_id = v_uid;
  get diagnostics v_feedback = row_count;

  delete from public.user_interests ui where ui.user_id = v_uid and ui.source = 'derived';
  get diagnostics v_learned = row_count;

  update public.user_interests
     set weight = 1, updated_at = now()
   where user_id = v_uid and (weight <> 1 or source <> 'manual');

  select count(*) into v_kept from public.user_interests ui where ui.user_id = v_uid;

  return jsonb_build_object('ok', true, 'feedback_cleared', v_feedback,
                            'derived_cleared', v_learned, 'manual_interests_kept', v_kept);
end;
$$;

-- 6.4 "Not interested" on a post — a content signal only, never about people.
create or replace function public.mark_post_not_interested(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_post_id is null or not exists (select 1 from public.posts p where p.id = p_post_id) then
    raise exception 'post_not_found' using errcode = 'P0001';
  end if;

  insert into public.post_feedback (user_id, post_id, feedback)
  values (v_uid, p_post_id, 'not_interested')
  on conflict (user_id, post_id) do nothing;

  return jsonb_build_object('ok', true, 'post_id', p_post_id);
end;
$$;

-- 6.5 Home feed — 4 tabs, content-based scoring across ALL countries/languages.
--     Tab 'recommended' : public posts matching the member's category/tag interests
--                         (cross-country, cross-language), excluding self, blocked,
--                         muted, "not interested", and ANY friends/private posts.
--                         Cold start / no match → popular public posts in beta.
--     Tab 'friends'     : latest public + friends posts from MUTUAL friends only.
--     Tab 'popular'     : public posts ranked by likes / comments / views.
--     Tab 'latest'      : public posts, newest first.
--     Signed-out visitors get public recommended/popular/latest (friends → empty).
--     Every row carries reason_kind / reason_value / reason_label for the UI badge.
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
  match_score numeric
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
      pr.handle as author_handle, pr.display_name as author_display_name,
      pr.avatar_url as author_avatar_url,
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
    where p.status = 'published'
      and b.is_public
      and not b.is_suspended
      and pr.status = 'active'
  ),
  scored as (
    select
      c.*,
      case when v_has_interests then
        coalesce((select sum(ui.weight) * 2
                    from public.user_interests ui
                   where ui.user_id = v_uid and ui.kind = 'category' and ui.value = c.category), 0)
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
    s.match_score::numeric
  from scored s
  left join lateral (
    select ui.kind, ui.value
      from public.user_interests ui
     where v_uid is not null
       and ui.user_id = v_uid
       and ((ui.kind = 'category' and ui.value = s.category)
         or (ui.kind = 'tag' and ui.value = any(s.tags)))
     order by ui.weight * (case when ui.kind = 'category' then 2 else 1 end) desc, ui.kind, ui.value
     limit 1
  ) m on true
  where
    (v_tab = 'friends' and s.is_friend_author and s.visibility in ('public', 'friends'))
    or (v_tab = 'recommended' and s.visibility = 'public')
    or (v_tab = 'popular' and s.visibility = 'public')
    or (v_tab = 'latest' and s.visibility = 'public')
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


-- -----------------------------------------------------------------------------
-- 7. Notifications type check + function grants
-- -----------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check
  check (type in (
    'signup_request','report','support_ticket','quota_warning',
    'comment','like','follow','new_post','plan_changed','system',
    'admin_announcement','security_alert','friend_request','friend_accepted'
  ));

revoke all on function public.post_is_readable(uuid) from public;
revoke all on function public.send_friend_request(uuid, text) from public;
revoke all on function public.respond_friend_request(uuid, text) from public;
revoke all on function public.cancel_friend_request(uuid) from public;
revoke all on function public.remove_friend(uuid) from public;
revoke all on function public.block_user(uuid) from public;
revoke all on function public.unblock_user(uuid) from public;
revoke all on function public.mute_author(uuid) from public;
revoke all on function public.unmute_author(uuid) from public;
revoke all on function public.add_user_interest(text, text) from public;
revoke all on function public.remove_user_interest(text, text) from public;
revoke all on function public.reset_recommendations() from public;
revoke all on function public.mark_post_not_interested(uuid) from public;
revoke all on function public.get_home_feed(text, integer) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.post_is_readable(uuid) to authenticated';
    execute 'grant execute on function public.send_friend_request(uuid, text) to authenticated';
    execute 'grant execute on function public.respond_friend_request(uuid, text) to authenticated';
    execute 'grant execute on function public.cancel_friend_request(uuid) to authenticated';
    execute 'grant execute on function public.remove_friend(uuid) to authenticated';
    execute 'grant execute on function public.block_user(uuid) to authenticated';
    execute 'grant execute on function public.unblock_user(uuid) to authenticated';
    execute 'grant execute on function public.mute_author(uuid) to authenticated';
    execute 'grant execute on function public.unmute_author(uuid) to authenticated';
    execute 'grant execute on function public.add_user_interest(text, text) to authenticated';
    execute 'grant execute on function public.remove_user_interest(text, text) to authenticated';
    execute 'grant execute on function public.reset_recommendations() to authenticated';
    execute 'grant execute on function public.mark_post_not_interested(uuid) to authenticated';
    execute 'grant execute on function public.get_home_feed(text, integer) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    -- Signed-out visitors can read the public home feed (public posts only).
    execute 'grant execute on function public.post_is_readable(uuid) to anon';
    execute 'grant execute on function public.get_home_feed(text, integer) to anon';
    execute 'revoke all on function public.send_friend_request(uuid, text) from anon';
    execute 'revoke all on function public.respond_friend_request(uuid, text) from anon';
    execute 'revoke all on function public.cancel_friend_request(uuid) from anon';
    execute 'revoke all on function public.remove_friend(uuid) from anon';
    execute 'revoke all on function public.block_user(uuid) from anon';
    execute 'revoke all on function public.unblock_user(uuid) from anon';
    execute 'revoke all on function public.mute_author(uuid) from anon';
    execute 'revoke all on function public.unmute_author(uuid) from anon';
    execute 'revoke all on function public.add_user_interest(text, text) from anon';
    execute 'revoke all on function public.remove_user_interest(text, text) from anon';
    execute 'revoke all on function public.reset_recommendations() from anon';
    execute 'revoke all on function public.mark_post_not_interested(uuid) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.send_friend_request(uuid, text) to service_role';
    execute 'grant execute on function public.respond_friend_request(uuid, text) to service_role';
    execute 'grant execute on function public.cancel_friend_request(uuid) to service_role';
    execute 'grant execute on function public.remove_friend(uuid) to service_role';
    execute 'grant execute on function public.block_user(uuid) to service_role';
    execute 'grant execute on function public.unblock_user(uuid) to service_role';
    execute 'grant execute on function public.mute_author(uuid) to service_role';
    execute 'grant execute on function public.unmute_author(uuid) to service_role';
    execute 'grant execute on function public.add_user_interest(text, text) to service_role';
    execute 'grant execute on function public.remove_user_interest(text, text) to service_role';
    execute 'grant execute on function public.reset_recommendations() to service_role';
    execute 'grant execute on function public.mark_post_not_interested(uuid) to service_role';
    execute 'grant execute on function public.get_home_feed(text, integer) to service_role';
  end if;
end $$;
