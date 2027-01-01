-- ============================================================================
-- Crevia 2.0 — 027 · Direct Messages (메시지 / Messages) + block enforcement
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycxjiqyzdgbndr).
-- Apply:  AFTER 000 → 026. Safe to run any number of times (idempotent).
--
-- What this creates
--   · public.dm_threads   — one canonical conversation per member pair
--                           (user_a < user_b, UNIQUE pair) — no duplicate threads
--   · public.dm_messages  — 1–2000 character messages, read_at for read receipts
--   · RLS on both tables  — only the two participants (or an admin) can SELECT;
--                           anon has no table privileges; authenticated has
--                           SELECT only (no direct INSERT/UPDATE/DELETE — every
--                           write goes through the SECURITY DEFINER RPCs below)
--   · RPCs (authenticated only, anon revoked)
--       dm_list_threads()                       conversation list + unread totals
--       dm_get_thread(p_thread_id uuid)         one conversation + messages
--       dm_mark_read(p_thread_id uuid)          read receipt (read_at)
--       dm_send_message(p_recipient_id, p_body) validated send (creates thread)
--       dm_unread_count()                       lightweight unread counter
--   · Blocks: reuses the existing public.user_blocks table (004) and its
--     block_user()/unblock_user() RPCs — no second block table is created.
--     A blocked pair (either direction) can never send new messages; existing
--     conversations stay visible in the list so either side can unblock.
--   · notifications: new type 'message' (unread-message notification, one per
--     thread until read) — constraint extended in place.
--   · Validations: empty message, > 2000 chars, self-message, inactive /
--     suspended / missing recipient, blocked pair, flood guard (40 / 60 s).
--
-- Preserved untouched: »gaejak account/blog/data, 000–026 objects, Crevia 1.0.
-- Extra cost $0 — no external service, no paid API.
-- ============================================================================

-- 1) Tables -------------------------------------------------------------------

create table if not exists public.dm_threads (
  id              uuid primary key default gen_random_uuid(),
  user_a          uuid not null references public.profiles(id) on delete cascade,
  user_b          uuid not null references public.profiles(id) on delete cascade,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  last_message_at timestamptz,
  constraint dm_threads_pair_order  check (user_a < user_b),
  constraint dm_threads_pair_unique unique (user_a, user_b)
);
create index if not exists dm_threads_user_b_idx  on public.dm_threads (user_b, last_message_at desc nulls last);
create index if not exists dm_threads_last_idx    on public.dm_threads (last_message_at desc nulls last);

comment on table public.dm_threads is
  'Direct message conversations (메시지). One row per member pair (user_a < user_b). Reads: participant-only RLS. Writes: dm_send_message() RPC only.';

create table if not exists public.dm_messages (
  id         uuid primary key default gen_random_uuid(),
  thread_id  uuid not null references public.dm_threads(id) on delete cascade,
  sender_id  uuid not null references public.profiles(id) on delete cascade,
  body       text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  constraint dm_messages_body_len check (char_length(body) between 1 and 2000)
);
create index if not exists dm_messages_thread_idx  on public.dm_messages (thread_id, created_at, id);
create index if not exists dm_messages_unread_idx  on public.dm_messages (thread_id) where read_at is null;

comment on table public.dm_messages is
  'Direct message bodies (1–2000 chars). read_at is set by dm_mark_read() when the recipient opens the conversation.';

-- 2) RLS ----------------------------------------------------------------------

alter table public.dm_threads  enable row level security;
alter table public.dm_messages enable row level security;

drop policy if exists dm_threads_select_participant on public.dm_threads;
create policy dm_threads_select_participant on public.dm_threads
  for select to authenticated
  using (user_a = auth.uid() or user_b = auth.uid() or public.is_admin());

drop policy if exists dm_messages_select_participant on public.dm_messages;
create policy dm_messages_select_participant on public.dm_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.dm_threads t
       where t.id = dm_messages.thread_id
         and (t.user_a = auth.uid() or t.user_b = auth.uid())
    )
    or public.is_admin()
  );

-- 3) Table privileges — anon none, authenticated SELECT only (writes via RPC) --

revoke all on table public.dm_threads  from public;
revoke all on table public.dm_messages from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.dm_threads from anon';
    execute 'revoke all on table public.dm_messages from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.dm_threads from authenticated';
    execute 'revoke all on table public.dm_messages from authenticated';
    execute 'grant select on table public.dm_threads to authenticated';
    execute 'grant select on table public.dm_messages to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.dm_threads to service_role';
    execute 'grant all on table public.dm_messages to service_role';
  end if;
end $$;

-- 4) Notifications: allow type 'message' (same constraint, extended in place) --

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check
  check (type in (
    'signup_request','report','support_ticket','quota_warning',
    'comment','like','follow','new_post','plan_changed','system',
    'admin_announcement','security_alert','friend_request','friend_accepted',
    'message'
  ));

-- 5) RPC: conversation list + unread totals ----------------------------------

create or replace function public.dm_list_threads()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_threads jsonb;
  v_unread integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  with mine as (
    select t.id,
           t.created_at,
           t.updated_at,
           t.last_message_at,
           case when t.user_a = v_uid then t.user_b else t.user_a end as peer_id
      from public.dm_threads t
     where (t.user_a = v_uid or t.user_b = v_uid)
       and t.last_message_at is not null
  ),
  lastmsg as (
    select distinct on (m.thread_id)
           m.thread_id, m.id, m.sender_id, m.body, m.created_at, m.read_at
      from public.dm_messages m
      join mine on mine.id = m.thread_id
     order by m.thread_id, m.created_at desc, m.id desc
  ),
  unread as (
    select m.thread_id, count(*)::int as cnt
      from public.dm_messages m
      join mine on mine.id = m.thread_id
     where m.sender_id <> v_uid and m.read_at is null
     group by m.thread_id
  ),
  rows as (
    select mi.id as thread_id,
           mi.last_message_at,
           mi.created_at as thread_created_at,
           coalesce(un.cnt, 0) as unread_count,
           lm.id         as last_id,
           lm.sender_id  as last_sender_id,
           lm.body       as last_body,
           lm.created_at as last_created_at,
           lm.read_at    as last_read_at,
           p.id as peer_id,
           p.handle,
           p.display_name,
           p.avatar_url,
           p.bio,
           p.default_avatar_key,
           p.country_code,
           p.country_status,
           p.official_role,
           p.is_verified,
           p.verified_kind,
           exists (select 1 from public.user_blocks b where b.blocker_id = v_uid and b.blocked_id = p.id) as blocked_by_me,
           exists (select 1 from public.user_blocks b where b.blocker_id = p.id and b.blocked_id = v_uid) as blocked_me
      from mine mi
      join public.profiles p on p.id = mi.peer_id
      left join lastmsg lm on lm.thread_id = mi.id
      left join unread un on un.thread_id = mi.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.thread_id,
           'created_at', r.thread_created_at,
           'updated_at', r.last_message_at,
           'last_message_at', r.last_message_at,
           'unread_count', r.unread_count,
           'blocked_by_me', r.blocked_by_me,
           'blocked_me', r.blocked_me,
           'peer', jsonb_build_object(
             'id', r.peer_id,
             'handle', r.handle,
             'display_name', r.display_name,
             'avatar_url', r.avatar_url,
             'bio', r.bio,
             'default_avatar_key', r.default_avatar_key,
             'country_code', r.country_code,
             'country_status', r.country_status,
             'official_role', r.official_role,
             'is_verified', r.is_verified,
             'verified_kind', r.verified_kind
           ),
           'last_message', case when r.last_id is null then null else jsonb_build_object(
             'id', r.last_id,
             'sender_id', r.last_sender_id,
             'body', r.last_body,
             'created_at', r.last_created_at,
             'read_at', r.last_read_at
           ) end
         ) order by r.last_message_at desc nulls last, r.thread_id), '[]'::jsonb)
    into v_threads
    from rows r;

  select coalesce(count(*), 0)::int
    into v_unread
    from public.dm_messages m
    join public.dm_threads t on t.id = m.thread_id
   where (t.user_a = v_uid or t.user_b = v_uid)
     and m.sender_id <> v_uid
     and m.read_at is null;

  return jsonb_build_object('ok', true, 'threads', coalesce(v_threads, '[]'::jsonb), 'unread_total', v_unread);
end;
$$;

-- 6) RPC: lightweight unread counter (for the nav badge) ---------------------

create or replace function public.dm_unread_count()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_unread integer := 0;
  v_threads integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  select coalesce(count(*), 0)::int,
         coalesce(count(distinct m.thread_id), 0)::int
    into v_unread, v_threads
    from public.dm_messages m
    join public.dm_threads t on t.id = m.thread_id
   where (t.user_a = v_uid or t.user_b = v_uid)
     and m.sender_id <> v_uid
     and m.read_at is null;

  return jsonb_build_object('ok', true, 'unread', v_unread, 'threads', v_threads);
end;
$$;

-- 7) RPC: read one conversation (participant only) ---------------------------

create or replace function public.dm_get_thread(p_thread_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.dm_threads%rowtype;
  v_peer_id uuid;
  v_peer jsonb;
  v_msgs jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_thread_id is null then
    raise exception 'dm_thread_not_found' using errcode = 'P0001';
  end if;

  select * into v_t from public.dm_threads where id = p_thread_id;
  if not found or (v_t.user_a <> v_uid and v_t.user_b <> v_uid) then
    raise exception 'dm_thread_not_found' using errcode = 'P0001';
  end if;

  v_peer_id := case when v_t.user_a = v_uid then v_t.user_b else v_t.user_a end;

  select jsonb_build_object(
           'id', p.id,
           'handle', p.handle,
           'display_name', p.display_name,
           'avatar_url', p.avatar_url,
           'bio', p.bio,
           'default_avatar_key', p.default_avatar_key,
           'country_code', p.country_code,
           'country_status', p.country_status,
           'official_role', p.official_role,
           'is_verified', p.is_verified,
           'verified_kind', p.verified_kind
         )
    into v_peer
    from public.profiles p
   where p.id = v_peer_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id,
           'sender_id', x.sender_id,
           'body', x.body,
           'created_at', x.created_at,
           'read_at', x.read_at
         ) order by x.created_at asc, x.id asc), '[]'::jsonb)
    into v_msgs
    from (
      select m.id, m.sender_id, m.body, m.created_at, m.read_at
        from public.dm_messages m
       where m.thread_id = p_thread_id
       order by m.created_at desc, m.id desc
       limit 300
    ) x;

  return jsonb_build_object(
    'ok', true,
    'thread', jsonb_build_object(
      'id', v_t.id,
      'created_at', v_t.created_at,
      'updated_at', v_t.updated_at,
      'last_message_at', v_t.last_message_at,
      'peer', coalesce(v_peer, '{}'::jsonb),
      'blocked_by_me', exists (select 1 from public.user_blocks b where b.blocker_id = v_uid and b.blocked_id = v_peer_id),
      'blocked_me', exists (select 1 from public.user_blocks b where b.blocker_id = v_peer_id and b.blocked_id = v_uid)
    ),
    'messages', coalesce(v_msgs, '[]'::jsonb)
  );
end;
$$;

-- 8) RPC: read receipt — mark every received message in the thread as read ---

create or replace function public.dm_mark_read(p_thread_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.dm_threads%rowtype;
  v_cnt integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_thread_id is null then
    raise exception 'dm_thread_not_found' using errcode = 'P0001';
  end if;

  select * into v_t from public.dm_threads where id = p_thread_id;
  if not found or (v_t.user_a <> v_uid and v_t.user_b <> v_uid) then
    raise exception 'dm_thread_not_found' using errcode = 'P0001';
  end if;

  update public.dm_messages
     set read_at = now()
   where thread_id = p_thread_id
     and sender_id <> v_uid
     and read_at is null;
  get diagnostics v_cnt = row_count;

  return jsonb_build_object('ok', true, 'marked', v_cnt, 'thread_id', p_thread_id);
end;
$$;

-- 9) RPC: send a message (validated; creates the thread on first message) ----

create or replace function public.dm_send_message(
  p_recipient_id uuid,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_recipient public.profiles%rowtype;
  v_sender public.profiles%rowtype;
  v_a uuid;
  v_b uuid;
  v_thread uuid;
  v_msg public.dm_messages%rowtype;
  v_now timestamptz := now();
  v_recent integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if not public.is_active_user() then
    raise exception 'not_active_member' using errcode = 'P0001';
  end if;
  if p_recipient_id is null then
    raise exception 'dm_recipient_unavailable' using errcode = 'P0001';
  end if;
  if p_recipient_id = v_uid then
    raise exception 'dm_cannot_message_self' using errcode = 'P0001';
  end if;
  if char_length(v_body) = 0 then
    raise exception 'dm_empty_message' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'dm_message_too_long' using errcode = 'P0001';
  end if;

  select * into v_recipient from public.profiles where id = p_recipient_id;
  if not found or v_recipient.status <> 'active' then
    raise exception 'dm_recipient_unavailable' using errcode = 'P0001';
  end if;

  -- Blocking works in BOTH directions: neither side can message the other.
  if public.is_blocked_pair(v_uid, p_recipient_id) then
    raise exception 'dm_blocked' using errcode = 'P0001';
  end if;

  -- Gentle flood guard: at most 40 messages per sender per 60 seconds.
  select count(*)::int into v_recent
    from public.dm_messages m
   where m.sender_id = v_uid
     and m.created_at > v_now - interval '60 seconds';
  if v_recent >= 40 then
    raise exception 'dm_rate_limited' using errcode = 'P0001';
  end if;

  v_a := least(v_uid, p_recipient_id);
  v_b := greatest(v_uid, p_recipient_id);

  insert into public.dm_threads (user_a, user_b, created_at, updated_at, last_message_at)
  values (v_a, v_b, v_now, v_now, v_now)
  on conflict (user_a, user_b) do nothing;

  select id into v_thread from public.dm_threads where user_a = v_a and user_b = v_b;

  insert into public.dm_messages (thread_id, sender_id, body, created_at)
  values (v_thread, v_uid, v_body, v_now)
  returning * into v_msg;

  update public.dm_threads
     set last_message_at = v_now,
         updated_at = v_now
   where id = v_thread;

  -- Notify the recipient once per thread until the unread notification is read.
  select * into v_sender from public.profiles where id = v_uid;
  if not exists (
    select 1 from public.notifications n
     where n.recipient_id = p_recipient_id
       and n.type = 'message'
       and n.is_read = false
       and n.payload_json->>'thread_id' = v_thread::text
  ) then
    insert into public.notifications (recipient_id, recipient_role, type, title, body, link, payload_json)
    values (
      p_recipient_id, 'user', 'message',
      coalesce(nullif(v_sender.display_name, ''), '»' || coalesce(v_sender.handle, 'member')) || ' sent you a message',
      left(v_body, 160),
      '/messages/' || v_thread::text,
      jsonb_build_object('action', 'message', 'thread_id', v_thread, 'sender_id', v_uid, 'sender_handle', v_sender.handle)
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'thread_id', v_thread,
    'message', jsonb_build_object(
      'id', v_msg.id,
      'sender_id', v_msg.sender_id,
      'body', v_msg.body,
      'created_at', v_msg.created_at,
      'read_at', v_msg.read_at
    )
  );
end;
$$;

-- 10) Function grants — authenticated only, anon revoked ----------------------

revoke all on function public.dm_list_threads()             from public;
revoke all on function public.dm_unread_count()             from public;
revoke all on function public.dm_get_thread(uuid)           from public;
revoke all on function public.dm_mark_read(uuid)            from public;
revoke all on function public.dm_send_message(uuid, text)   from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.dm_list_threads()            to authenticated';
    execute 'grant execute on function public.dm_unread_count()            to authenticated';
    execute 'grant execute on function public.dm_get_thread(uuid)          to authenticated';
    execute 'grant execute on function public.dm_mark_read(uuid)           to authenticated';
    execute 'grant execute on function public.dm_send_message(uuid, text)  to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.dm_list_threads()            from anon';
    execute 'revoke all on function public.dm_unread_count()            from anon';
    execute 'revoke all on function public.dm_get_thread(uuid)          from anon';
    execute 'revoke all on function public.dm_mark_read(uuid)           from anon';
    execute 'revoke all on function public.dm_send_message(uuid, text)  from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.dm_list_threads()            to service_role';
    execute 'grant execute on function public.dm_unread_count()            to service_role';
    execute 'grant execute on function public.dm_get_thread(uuid)          to service_role';
    execute 'grant execute on function public.dm_mark_read(uuid)           to service_role';
    execute 'grant execute on function public.dm_send_message(uuid, text)  to service_role';
  end if;
end $$;

-- 11) Self-check (raises → whole transaction rolls back) ----------------------

do $$
declare
  v_missing text := '';
begin
  if to_regclass('public.dm_threads') is null then v_missing := v_missing || ' dm_threads'; end if;
  if to_regclass('public.dm_messages') is null then v_missing := v_missing || ' dm_messages'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.dm_threads'::regclass) then v_missing := v_missing || ' dm_threads_rls'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.dm_messages'::regclass) then v_missing := v_missing || ' dm_messages_rls'; end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'dm_threads' and policyname = 'dm_threads_select_participant') then v_missing := v_missing || ' dm_threads_policy'; end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'dm_messages' and policyname = 'dm_messages_select_participant') then v_missing := v_missing || ' dm_messages_policy'; end if;
  if to_regprocedure('public.dm_list_threads()') is null then v_missing := v_missing || ' dm_list_threads'; end if;
  if to_regprocedure('public.dm_unread_count()') is null then v_missing := v_missing || ' dm_unread_count'; end if;
  if to_regprocedure('public.dm_get_thread(uuid)') is null then v_missing := v_missing || ' dm_get_thread'; end if;
  if to_regprocedure('public.dm_mark_read(uuid)') is null then v_missing := v_missing || ' dm_mark_read'; end if;
  if to_regprocedure('public.dm_send_message(uuid,text)') is null then v_missing := v_missing || ' dm_send_message'; end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.notifications'::regclass and conname = 'notifications_type_check' and pg_get_constraintdef(oid) like '%message%') then v_missing := v_missing || ' notifications_type_message'; end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    if has_function_privilege('anon', 'public.dm_send_message(uuid,text)', 'execute') then v_missing := v_missing || ' anon_can_send'; end if;
    if has_function_privilege('anon', 'public.dm_list_threads()', 'execute') then v_missing := v_missing || ' anon_can_list'; end if;
    if has_table_privilege('anon', 'public.dm_messages', 'select') then v_missing := v_missing || ' anon_can_read'; end if;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    if has_table_privilege('authenticated', 'public.dm_messages', 'insert') then v_missing := v_missing || ' auth_direct_insert'; end if;
    if has_table_privilege('authenticated', 'public.dm_messages', 'update') then v_missing := v_missing || ' auth_direct_update'; end if;
    if has_table_privilege('authenticated', 'public.dm_messages', 'delete') then v_missing := v_missing || ' auth_direct_delete'; end if;
  end if;
  if v_missing <> '' then
    raise exception '027 self-check failed:%', v_missing;
  end if;
  perform set_config('app.dm_027_ok', 'true', true);
end $$;
