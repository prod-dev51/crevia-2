-- ============================================================================
-- Crevia 2.0 — 023 · Independent AI full archive backup & restore (CreviBot · Guardian)
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycjiqyzdgbndr).
-- Apply:  AFTER 000 → 022. Safe to run any number of times (idempotent).
--         No existing table / column / row is dropped or deleted.
--
-- What this adds (schema ai_identity_archive_v2 + v1 backward compatible)
--   1) ai_identity_archives extended: is_encrypted, encryption_meta (no key material!),
--      section_checksums, payload_checksum, restore_status, rollback_snapshot_id,
--      measurement_type ('real_measured' | 'mock_simulated'), elapsed_ms.
--      archive_kind widened: export | restore | pre_restore_snapshot | verify.
--   2) 7 archive sections: identity · knowledge_base (KB + revisions) ·
--      creative_works (posts / images metadata / life diaries) ·
--      member_memories_and_friends (tombstone-filtered, member_ref_hash only) ·
--      projects_and_bucket_list · virtual_room_and_items · history_and_relations.
--   3) ai_archive_deletion_tombstones + member self-service RPC + DELETE trigger:
--      a member's memory deletion request is scrubbed from every stored archive and
--      blocked on every future restore.
--   4) admin_ai_archive_export_v2 · admin_ai_archive_verify ·
--      admin_ai_archive_restore_v2 (verify → auto rollback snapshot → atomic restore,
--      simulate-failure rollback, dry-run diff) · admin_ai_model_consistency_check ·
--      admin_ai_archive_overview · admin_ai_archive_record_encrypted ·
--      request_member_memory_deletion_for_archives · member_request_memory_deletion.
--   5) measurement_type honesty: real hashes / counts / timings = real_measured;
--      model inference benchmarks & token cost = mock_simulated (never mixed).
--   6) DeepSeek-R1-Distill-Qwen-7B license re-check (2027-01-01) → verified.
--
-- Test / mock mode only: no paid GPU, no paid AI API, no external model call, $0.
-- Crevia 1.0 untouched. crevibot_kb (150) and crevibot_kb_revisions (347) preserved.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Constants & hash helpers
-- ----------------------------------------------------------------------------

create or replace function public.ai_archive_sections()
returns text[]
language sql immutable as $f$
  select array['identity','knowledge_base','creative_works','member_memories_and_friends',
               'projects_and_bucket_list','virtual_room_and_items','history_and_relations']::text[];
$f$;

-- One-way member reference: SHA-256 of the member UUID text. Raw UUID / email never archived.
create or replace function public.ai_archive_member_hash(p_user_id uuid)
returns text
language sql immutable as $f$
  select encode(extensions.digest(convert_to(p_user_id::text, 'UTF8'), 'sha256'), 'hex');
$f$;

-- Canonical JSON text for hashing: jsonb::text with decimal numbers normalized (0.00 → 0)
-- so a JSON round-trip through the browser never changes the SHA-256.
create or replace function public.ai_archive_canon(p jsonb)
returns text
language sql immutable as $f$
  select case when p is null then 'null' else
    regexp_replace(
      regexp_replace(p::text, '(-?[0-9]+)\.0+(?=[,}\]])', '\1', 'g'),
      '(-?[0-9]+\.[0-9]*[1-9])0+(?=[,}\]])', '\1', 'g')
  end;
$f$;

create or replace function public.ai_archive_sha256(p jsonb)
returns text
language sql immutable as $f$
  select encode(extensions.digest(convert_to(public.ai_archive_canon(p), 'UTF8'), 'sha256'), 'hex');
$f$;

-- ----------------------------------------------------------------------------
-- 2) ai_identity_archives — v2 columns (additive, v1 rows stay valid)
-- ----------------------------------------------------------------------------

alter table public.ai_identity_archives add column if not exists is_encrypted boolean not null default false;
alter table public.ai_identity_archives add column if not exists encryption_meta jsonb;
alter table public.ai_identity_archives add column if not exists section_checksums jsonb;
alter table public.ai_identity_archives add column if not exists payload_checksum text;
alter table public.ai_identity_archives add column if not exists restore_status text;
alter table public.ai_identity_archives add column if not exists rollback_snapshot_id uuid references public.ai_identity_archives(id) on delete set null;
alter table public.ai_identity_archives add column if not exists measurement_type text not null default 'real_measured';
alter table public.ai_identity_archives add column if not exists elapsed_ms integer;

do $$
begin
  -- widen archive_kind (drop old check, add the wider one) — idempotent
  if exists (select 1 from pg_constraint where conname = 'ai_identity_archives_kind_check' and conrelid = 'public.ai_identity_archives'::regclass) then
    alter table public.ai_identity_archives drop constraint ai_identity_archives_kind_check;
  end if;
  alter table public.ai_identity_archives add constraint ai_identity_archives_kind_check
    check (archive_kind in ('export','restore','pre_restore_snapshot','verify'));

  if exists (select 1 from pg_constraint where conname = 'ai_identity_archives_measurement_type_check' and conrelid = 'public.ai_identity_archives'::regclass) then
    alter table public.ai_identity_archives drop constraint ai_identity_archives_measurement_type_check;
  end if;
  alter table public.ai_identity_archives add constraint ai_identity_archives_measurement_type_check
    check (measurement_type in ('real_measured','mock_simulated'));

  -- encryption_meta must NEVER carry key material (passphrase / key / secret fields are rejected)
  if exists (select 1 from pg_constraint where conname = 'ai_identity_archives_encryption_meta_safe' and conrelid = 'public.ai_identity_archives'::regclass) then
    alter table public.ai_identity_archives drop constraint ai_identity_archives_encryption_meta_safe;
  end if;
  alter table public.ai_identity_archives add constraint ai_identity_archives_encryption_meta_safe
    check (encryption_meta is null or (
      jsonb_typeof(encryption_meta) = 'object'
      and not (encryption_meta ?| array['key','keys','raw_key','passphrase','password','pass','secret','kek','dek','master_key','private_key'])
    ));

  -- encrypted rows must not also carry a plaintext archive
  if exists (select 1 from pg_constraint where conname = 'ai_identity_archives_encrypted_no_plaintext' and conrelid = 'public.ai_identity_archives'::regclass) then
    alter table public.ai_identity_archives drop constraint ai_identity_archives_encrypted_no_plaintext;
  end if;
  alter table public.ai_identity_archives add constraint ai_identity_archives_encrypted_no_plaintext
    check (not is_encrypted or archive is null);
end $$;

create index if not exists ai_identity_archives_kind_idx on public.ai_identity_archives (ai_key, archive_kind, created_at desc);
create index if not exists ai_identity_archives_payload_cs_idx on public.ai_identity_archives (payload_checksum);

comment on column public.ai_identity_archives.encryption_meta is
  'Client-side Web Crypto metadata (AES-GCM-256 / PBKDF2-SHA256 iterations / salt / iv) — key material and passphrases are never sent or stored.';
comment on column public.ai_identity_archives.measurement_type is
  'real_measured = hashes, row counts, timings measured for real; mock_simulated = placeholder scores / token-cost estimates (never mixed with real values).';

-- ----------------------------------------------------------------------------
-- 3) measurement_type on ai_model_usage_logs (mock vs real, kept honest by a trigger)
-- ----------------------------------------------------------------------------

alter table public.ai_model_usage_logs add column if not exists measurement_type text not null default 'mock_simulated';
update public.ai_model_usage_logs
   set measurement_type = case when is_mock then 'mock_simulated' else 'real_measured' end
 where measurement_type is distinct from case when is_mock then 'mock_simulated' else 'real_measured' end;

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'ai_model_usage_logs_measurement_type_check' and conrelid = 'public.ai_model_usage_logs'::regclass) then
    alter table public.ai_model_usage_logs drop constraint ai_model_usage_logs_measurement_type_check;
  end if;
  alter table public.ai_model_usage_logs add constraint ai_model_usage_logs_measurement_type_check
    check (measurement_type in ('real_measured','mock_simulated'));
end $$;

create or replace function public.ai_model_usage_measurement_trg()
returns trigger language plpgsql as $f$
begin
  new.measurement_type := case when coalesce(new.is_mock, true) then 'mock_simulated' else 'real_measured' end;
  return new;
end;
$f$;

drop trigger if exists ai_model_usage_measurement_tg on public.ai_model_usage_logs;
create trigger ai_model_usage_measurement_tg
  before insert or update on public.ai_model_usage_logs
  for each row execute function public.ai_model_usage_measurement_trg();

comment on column public.ai_model_usage_logs.measurement_type is
  'mock_simulated for placeholder benchmark/token/cost rows (is_mock=true, cost $0); real_measured only for actually measured calls. Enforced by trigger.';

-- ----------------------------------------------------------------------------
-- 4) ai_archive_deletion_tombstones — member memory deletion reflected in archives
-- ----------------------------------------------------------------------------

create table if not exists public.ai_archive_deletion_tombstones (
  id                        uuid primary key default gen_random_uuid(),
  member_ref_hash           text not null constraint ai_archive_tombstones_hash_check check (member_ref_hash ~ '^[0-9a-f]{64}$'),
  ai_key                    text not null constraint ai_archive_tombstones_ai_key_check check (ai_key in ('crevibot','guardian')),
  requested_at              timestamptz not null default now(),
  requested_by              uuid references public.profiles(id) on delete set null,
  request_source            text not null default 'admin' constraint ai_archive_tombstones_source_check check (request_source in ('admin','member_self','delete_trigger')),
  reason                    text,
  purged_from_archives_count integer not null default 0,
  purged_live_rows          integer not null default 0,
  created_at                timestamptz not null default now(),
  unique (member_ref_hash, ai_key)
);

create index if not exists ai_archive_tombstones_ai_idx on public.ai_archive_deletion_tombstones (ai_key, requested_at desc);

alter table public.ai_archive_deletion_tombstones enable row level security;

drop policy if exists ai_archive_deletion_tombstones_admin_all on public.ai_archive_deletion_tombstones;
create policy ai_archive_deletion_tombstones_admin_all on public.ai_archive_deletion_tombstones
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_archive_deletion_tombstones from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.ai_archive_deletion_tombstones from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table public.ai_archive_deletion_tombstones from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant all on table public.ai_archive_deletion_tombstones to service_role'; end if;
end $$;

comment on table public.ai_archive_deletion_tombstones is
  'Deletion tombstones for member memories. Keyed by member_ref_hash (SHA-256 of the member UUID) — no email / raw UUID stored. A tombstoned member''s memories are scrubbed from every stored archive and can never be restored.';

-- Guard: when a live memory row is deleted directly (RLS own DELETE), record a tombstone too.
create or replace function public.crevibot_member_memories_tombstone_trg()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $f$
begin
  if coalesce(current_setting('app.archive_restore', true), '') = 'on' then
    return old;  -- internal restore ignores live deletes
  end if;
  insert into public.ai_archive_deletion_tombstones (member_ref_hash, ai_key, requested_by, request_source, reason)
  values (public.ai_archive_member_hash(old.user_id), 'crevibot', null, 'delete_trigger', 'live memory row deleted (automatic tombstone)')
  on conflict (member_ref_hash, ai_key) do nothing;
  return old;
end;
$f$;

drop trigger if exists crevibot_member_memories_tombstone_tg on public.crevibot_member_memories;
create trigger crevibot_member_memories_tombstone_tg
  after delete on public.crevibot_member_memories
  for each row execute function public.crevibot_member_memories_tombstone_trg();

-- ----------------------------------------------------------------------------
-- 5) Existing trigger guards for exact snapshot restore
--    (only active while a restore transaction sets app.archive_restore = 'on')
-- ----------------------------------------------------------------------------

create or replace function public.crevibot_kb_revision_trigger()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $f$
declare
  v_summary text;
begin
  if coalesce(current_setting('app.archive_restore', true), '') = 'on' then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  v_summary := nullif(current_setting('app.kb_change_summary', true), '');
  if tg_op = 'DELETE' then
    insert into public.crevibot_kb_revisions (kb_id, changed_by, change_summary, snapshot)
    values (null, auth.uid(), coalesce(v_summary, 'deleted'), to_jsonb(old));
    return old;
  end if;
  insert into public.crevibot_kb_revisions (kb_id, changed_by, change_summary, snapshot)
  values (new.id, auth.uid(), coalesce(v_summary, case when tg_op = 'INSERT' then 'created' else 'updated' end), to_jsonb(new));
  return new;
end;
$f$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $f$
begin
  if coalesce(current_setting('app.archive_restore', true), '') = 'on' then
    return new;  -- keep the archived updated_at exactly during an archive restore
  end if;
  new.updated_at := now();
  return new;
end;
$f$;

-- ----------------------------------------------------------------------------
-- 6) Internal builder — ai_identity_archive_v2 (7 sections)
-- ----------------------------------------------------------------------------

create or replace function public.ai_archive_v2_build(
  p_ai_key text,
  p_sections text[] default null,
  p_include_member_memories boolean default true
)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $f$
declare
  v_key      text := lower(btrim(coalesce(p_ai_key, '')));
  v_all      text[] := public.ai_archive_sections();
  v_secs     text[];
  v_bad      text[];
  v_prof     record;
  v_ident_row jsonb;
  v_policy   jsonb;
  v_ident    jsonb;
  v_kb_rows  jsonb; v_kb_rev jsonb; v_kb jsonb;
  v_creative jsonb; v_life jsonb; v_posts jsonb; v_media jsonb; v_cr jsonb;
  v_mems     jsonb; v_friends jsonb; v_tomb_hashes jsonb; v_tomb_excl int := 0; v_mem_incl boolean;
  v_projects jsonb; v_bucket jsonb; v_pbl jsonb;
  v_room     jsonb; v_vri jsonb;
  v_memlog   jsonb; v_hist jsonb; v_auto jsonb; v_assign jsonb; v_hr jsonb;
  v_sections jsonb := '{}'::jsonb;
  v_sc       jsonb := '{}'::jsonb;
  v_body     jsonb;
  v_sec      text;
  v_note     jsonb := '{}'::jsonb;
begin
  if v_key not in ('crevibot','guardian') then
    raise exception 'invalid_ai_key' using errcode = '22023';
  end if;
  if p_sections is null or coalesce(array_length(p_sections, 1), 0) = 0 then
    v_secs := v_all;
  else
    select array_agg(distinct s order by s) into v_secs from unnest(p_sections) s;
    select array_agg(s) into v_bad from unnest(v_secs) s where s <> all(v_all);
    if v_bad is not null then
      raise exception 'invalid_section:%', array_to_string(v_bad, ',') using errcode = '22023';
    end if;
  end if;

  select id, handle, display_name, avatar_url, official_role, account_type, is_verified
    into v_prof from public.profiles where official_role = v_key order by created_at asc limit 1;

  -- 1) identity --------------------------------------------------------------
  if v_key = 'crevibot' then
    select to_jsonb(c) - 'updated_by' - 'updated_at' into v_ident_row from public.crevibot_identity c where id = 1;
  else
    select to_jsonb(o) - 'updated_by' - 'updated_at' - 'official_account_id' into v_ident_row
      from public.official_ai_identities o where o.ai_key = 'guardian';
  end if;
  select to_jsonb(e) - 'updated_by' - 'updated_at' into v_policy from public.ai_expression_policy e where id = 1;

  v_ident := jsonb_build_object(
    'identity_row', coalesce(v_ident_row, '{}'::jsonb),
    'profile', jsonb_build_object(
      'handle', v_prof.handle, 'display_name', v_prof.display_name, 'avatar_url', v_prof.avatar_url,
      'official_role', v_prof.official_role, 'account_type', v_prof.account_type, 'is_verified', v_prof.is_verified),
    'expression_policy', coalesce(v_policy, '{}'::jsonb),
    'core', jsonb_build_object(
      'name', coalesce(v_ident_row ->> 'name', v_prof.display_name),
      'name_ko', v_ident_row ->> 'name_ko',
      'handle', v_prof.handle,
      'title_en', coalesce(v_ident_row ->> 'maker_title_en', v_ident_row ->> 'title'),
      'title_ko', coalesce(v_ident_row ->> 'maker_title_ko', v_ident_row ->> 'title_ko'),
      'first_friend', coalesce(v_ident_row ->> 'maker_title_en', v_ident_row -> 'identity_json' ->> 'title'),
      'relationship', v_ident_row ->> 'relationship',
      'values_en', coalesce(v_ident_row -> 'identity_json' -> 'values_en', v_ident_row -> 'traits'),
      'values_ko', coalesce(v_ident_row -> 'identity_json' -> 'values_ko', v_ident_row -> 'traits_ko'),
      'fixed_preferences', v_ident_row -> 'identity_json' -> 'fixed_preferences',
      'personality', v_ident_row -> 'identity_json' -> 'personality',
      'model_independent', coalesce((v_ident_row ->> 'model_independent')::boolean, true),
      'expression_no_blanket_refusal', (v_policy ->> 'no_blanket_refusal')::boolean,
      'expression_disagree_with_developer', (v_policy ->> 'disagree_with_developer')::boolean,
      'expression_policy_sha256', public.ai_archive_sha256(coalesce(v_policy, '{}'::jsonb))
    )
  );

  -- 2) knowledge_base --------------------------------------------------------
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'slug', slug, 'category', category, 'status', status, 'locale', locale,
           'title', title, 'body', body, 'tags', tags, 'is_active', is_active,
           'lifecycle_status', lifecycle_status, 'source_ref', source_ref,
           'created_at', created_at, 'updated_at', updated_at
         ) order by slug, locale, id), '[]'::jsonb)
    into v_kb_rows from public.crevibot_kb;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'kb_id', kb_id, 'change_summary', change_summary, 'snapshot', snapshot, 'created_at', created_at
         ) order by created_at, id), '[]'::jsonb)
    into v_kb_rev from public.crevibot_kb_revisions;

  v_kb := jsonb_build_object(
    'rows', v_kb_rows,
    'revisions', v_kb_rev,
    'counts', jsonb_build_object('kb_rows', jsonb_array_length(v_kb_rows), 'revisions', jsonb_array_length(v_kb_rev)),
    'kb_rows_hash', public.ai_archive_sha256(v_kb_rows),
    'kb_revisions_hash', public.ai_archive_sha256(v_kb_rev),
    'note', 'Official public RAG knowledge base + full revision history. No member data.'
  );

  -- 3) creative_works --------------------------------------------------------
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'kind', kind, 'title', title, 'body', body, 'is_ai_image', is_ai_image, 'ai_label', ai_label,
           'image_url', image_url, 'topic_source', topic_source, 'status', status, 'is_public', is_public,
           'published_at', published_at, 'author_ai', author_ai, 'metadata', metadata,
           'created_at', created_at, 'updated_at', updated_at
         ) order by created_at, id), '[]'::jsonb)
    into v_creative from public.crevibot_creative_items where author_ai = v_key;

  if v_key = 'crevibot' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', id, 'entry_type', entry_type, 'title_ko', title_ko, 'title_en', title_en,
             'body_ko', body_ko, 'body_en', body_en, 'is_public', is_public, 'entry_date', entry_date,
             'giver_label', giver_label, 'icon_key', icon_key, 'created_at', created_at, 'updated_at', updated_at
           ) order by entry_date, created_at, id), '[]'::jsonb)
      into v_life from public.crevibot_life_entries;
  else
    v_life := '[]'::jsonb;
  end if;

  if v_prof.id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', p.id, 'blog_id', p.blog_id, 'title', p.title, 'slug', p.slug, 'content', p.content,
             'excerpt', p.excerpt, 'cover_url', p.cover_url, 'category', p.category, 'language', p.language,
             'status', p.status, 'visibility', p.visibility, 'published_at', p.published_at,
             'created_at', p.created_at, 'updated_at', p.updated_at, 'tags', p.tags,
             'category_id', p.category_id, 'include_in_memories', p.include_in_memories
           ) order by p.created_at, p.id), '[]'::jsonb)
      into v_posts from public.posts p where p.author_id = v_prof.id;

    select coalesce(jsonb_agg(jsonb_build_object(
             'id', m.id, 'post_id', m.post_id, 'storage_path', m.storage_path, 'file_name', m.file_name,
             'mime_type', m.mime_type, 'kind', m.kind, 'size_bytes', m.size_bytes,
             'created_at', m.created_at, 'binary_included', false
           ) order by m.created_at, m.id), '[]'::jsonb)
      into v_media from public.media_uploads m
      where m.is_deleted = false and m.post_id in (select p.id from public.posts p where p.author_id = v_prof.id);
  else
    v_posts := '[]'::jsonb; v_media := '[]'::jsonb;
  end if;

  v_cr := jsonb_build_object(
    'creative_items', coalesce(v_creative, '[]'::jsonb),
    'life_entries', coalesce(v_life, '[]'::jsonb),
    'posts', coalesce(v_posts, '[]'::jsonb),
    'media_metadata', coalesce(v_media, '[]'::jsonb),
    'counts', jsonb_build_object(
      'creative_items', jsonb_array_length(coalesce(v_creative, '[]'::jsonb)),
      'life_entries', jsonb_array_length(coalesce(v_life, '[]'::jsonb)),
      'posts', jsonb_array_length(coalesce(v_posts, '[]'::jsonb)),
      'media_metadata', jsonb_array_length(coalesce(v_media, '[]'::jsonb))),
    'binary_files_included', false,
    'note', 'Drawn images / media are archived as metadata + storage path only (no binary). life_entries = diaries.'
  );

  -- 4) member_memories_and_friends ------------------------------------------
  v_mem_incl := (v_key = 'crevibot') and coalesce(p_include_member_memories, true);
  if v_mem_incl then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', m.id, 'member_ref_hash', public.ai_archive_member_hash(m.user_id),
             'memory_text', m.memory_text, 'category', m.category,
             'created_at', m.created_at, 'updated_at', m.updated_at
           ) order by m.created_at, m.id), '[]'::jsonb)
      into v_mems
      from public.crevibot_member_memories m
      where not exists (
        select 1 from public.ai_archive_deletion_tombstones t
        where t.ai_key = v_key and t.member_ref_hash = public.ai_archive_member_hash(m.user_id)
      );
    select count(*) into v_tomb_excl
      from public.crevibot_member_memories m
      where exists (
        select 1 from public.ai_archive_deletion_tombstones t
        where t.ai_key = v_key and t.member_ref_hash = public.ai_archive_member_hash(m.user_id)
      );
  else
    v_mems := '[]'::jsonb;
  end if;

  if v_prof.id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'friend_ref_hash', public.ai_archive_member_hash(case when f.user_a_id = v_prof.id then f.user_b_id else f.user_a_id end),
             'created_at', f.created_at
           ) order by f.created_at, f.user_a_id, f.user_b_id), '[]'::jsonb)
      into v_friends from public.friendships f
      where (f.user_a_id = v_prof.id or f.user_b_id = v_prof.id)
        and not exists (
          select 1 from public.ai_archive_deletion_tombstones t
          where t.ai_key = v_key
            and t.member_ref_hash = public.ai_archive_member_hash(case when f.user_a_id = v_prof.id then f.user_b_id else f.user_a_id end)
        );
  else
    v_friends := '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(t.member_ref_hash order by t.requested_at), '[]'::jsonb)
    into v_tomb_hashes from public.ai_archive_deletion_tombstones t where t.ai_key = v_key;

  v_sections := v_sections || jsonb_build_object('member_memories_and_friends', jsonb_build_object(
    'memories', coalesce(v_mems, '[]'::jsonb),
    'friendships', coalesce(v_friends, '[]'::jsonb),
    'tombstones', coalesce(v_tomb_hashes, '[]'::jsonb),
    'memories_included', v_mem_incl,
    'counts', jsonb_build_object(
      'memories', jsonb_array_length(coalesce(v_mems, '[]'::jsonb)),
      'memories_excluded_by_tombstone', v_tomb_excl,
      'friendships', jsonb_array_length(coalesce(v_friends, '[]'::jsonb)),
      'tombstones', jsonb_array_length(coalesce(v_tomb_hashes, '[]'::jsonb))),
    'pii_note', 'Memories are keyed only by member_ref_hash (one-way SHA-256 of the member UUID). Emails, raw account UUIDs and private messages are excluded. Tombstoned members'' memories are filtered here and blocked on restore.'
  ));

  -- 5) projects_and_bucket_list ---------------------------------------------
  if v_key = 'crevibot' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), '[]'::jsonb) into v_projects from public.crevibot_projects x;
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), '[]'::jsonb) into v_bucket from public.crevibot_bucket_list x;
    v_note := jsonb_build_object();
  else
    v_projects := '[]'::jsonb; v_bucket := '[]'::jsonb;
    v_note := jsonb_build_object('note', 'Guardian has no DB rows for projects / bucket list yet — exported empty; the schema accepts restore once present.');
  end if;
  v_pbl := jsonb_build_object(
    'projects', coalesce(v_projects, '[]'::jsonb),
    'bucket_list', coalesce(v_bucket, '[]'::jsonb),
    'counts', jsonb_build_object('projects', jsonb_array_length(coalesce(v_projects, '[]'::jsonb)), 'bucket_list', jsonb_array_length(coalesce(v_bucket, '[]'::jsonb)))
  ) || v_note;

  -- 6) virtual_room_and_items ------------------------------------------------
  if v_key = 'crevibot' then
    select to_jsonb(r) - 'updated_by' into v_room from public.crevibot_virtual_room r where r.id = 1;
    v_room := coalesce(v_room, '{}'::jsonb);
    v_room := v_room || jsonb_build_object('items',
      coalesce((select jsonb_agg(e ->> 'id') from jsonb_array_elements(coalesce(v_room -> 'available_furniture', '[]'::jsonb)) e), '[]'::jsonb));
    v_vri := jsonb_build_object(
      'room', v_room,
      'counts', jsonb_build_object(
        'has_room', (v_room <> '{}'::jsonb),
        'furniture_items', jsonb_array_length(coalesce(v_room -> 'items', '[]'::jsonb)),
        'zones', coalesce(jsonb_array_length(v_room -> 'layout_json' -> 'zones'), 0))
    );
  else
    v_vri := jsonb_build_object(
      'room', '{}'::jsonb,
      'counts', jsonb_build_object('has_room', false, 'furniture_items', 0, 'zones', 0),
      'note', 'Only CreviBot has a virtual room in the DB (018); Guardian''s room is kept offline.'
    );
  end if;

  -- 7) history_and_relations -------------------------------------------------
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'change_id', change_id, 'field', field, 'memory_kind', memory_kind,
           'summary_en', summary_en, 'summary_ko', summary_ko, 'payload', payload, 'created_at', created_at
         ) order by created_at, id), '[]'::jsonb)
    into v_memlog from public.ai_profile_memory_log where ai_key = v_key;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'field', field, 'change_source', change_source, 'status', status,
           'approval_status', approval_status, 'rationale', rationale, 'summary_en', summary_en,
           'summary_ko', summary_ko, 'mock', mock, 'created_at', created_at, 'applied_at', applied_at
         ) order by created_at, id), '[]'::jsonb)
    into v_hist from public.ai_profile_change_history where ai_key = v_key;

  select jsonb_build_object(
    'enabled', enabled, 'interval_minutes', interval_minutes, 'kill_switch', kill_switch,
    'daily_activity_budget_usd', to_jsonb(trim_scale(daily_activity_budget_usd)),
    'monthly_activity_budget_usd', to_jsonb(trim_scale(monthly_activity_budget_usd)),
    'daily_activity_tokens', daily_activity_tokens, 'allowed_actions', allowed_actions
  ) into v_auto from public.ai_autonomy_config where ai_key = v_key;

  select jsonb_build_object(
    'provider', provider, 'runtime', runtime, 'model_id', model_id, 'endpoint_url', endpoint_url,
    'offline_mode', offline_mode, 'connection_status', connection_status
  ) into v_assign from public.ai_model_assignments where ai_key = v_key;

  v_hr := jsonb_build_object(
    'profile_memory_log', coalesce(v_memlog, '[]'::jsonb),
    'profile_change_history', coalesce(v_hist, '[]'::jsonb),
    'autonomy_config', coalesce(v_auto, '{}'::jsonb),
    'model_assignment', coalesce(v_assign, '{}'::jsonb),
    'counts', jsonb_build_object(
      'profile_memory_log', jsonb_array_length(coalesce(v_memlog, '[]'::jsonb)),
      'profile_change_history', jsonb_array_length(coalesce(v_hist, '[]'::jsonb)))
  );

  -- assemble only the selected sections -------------------------------------
  if 'identity' = any(v_secs) then v_sections := v_sections || jsonb_build_object('identity', v_ident); end if;
  if 'knowledge_base' = any(v_secs) then v_sections := v_sections || jsonb_build_object('knowledge_base', v_kb); end if;
  if 'creative_works' = any(v_secs) then v_sections := v_sections || jsonb_build_object('creative_works', v_cr); end if;
  if 'projects_and_bucket_list' = any(v_secs) then v_sections := v_sections || jsonb_build_object('projects_and_bucket_list', v_pbl); end if;
  if 'virtual_room_and_items' = any(v_secs) then v_sections := v_sections || jsonb_build_object('virtual_room_and_items', v_vri); end if;
  if 'history_and_relations' = any(v_secs) then v_sections := v_sections || jsonb_build_object('history_and_relations', v_hr); end if;

  v_body := jsonb_build_object(
    'schema_version', 'ai_identity_archive_v2',
    'ai_key', v_key,
    'exported_at', now(),
    'sections_included', to_jsonb(v_secs),
    'sections', v_sections,
    'excluded', jsonb_build_array(
      'member_emails', 'member_raw_account_ids', 'member_passwords_and_auth_credentials', 'auth_tokens',
      'api_keys_and_secrets', 'service_role_keys', 'member_private_messages_and_dm', 'ip_addresses',
      'payment_and_billing_data', 'member_feedback_and_usage', 'storage_binary_files', 'admin_audit_details'),
    'hash_algorithm', 'SHA-256',
    'measurement_type', 'real_measured',
    'integrity_note', 'payload_checksum = SHA-256 over this archive without payload_checksum / section_checksums (canonical JSON text). section_checksums = SHA-256 per sections.<name>.'
  );

  for v_sec in select jsonb_array_elements_text(to_jsonb(v_secs)) loop
    v_sc := v_sc || jsonb_build_object(v_sec, public.ai_archive_sha256(v_sections -> v_sec));
  end loop;

  return v_body || jsonb_build_object('section_checksums', v_sc, 'payload_checksum', public.ai_archive_sha256(v_body));
end;
$f$;

create or replace function public.ai_archive_v2_summary(p_arch jsonb)
returns jsonb
language plpgsql immutable
as $f$
declare
  s jsonb := coalesce(p_arch -> 'sections', '{}'::jsonb);
begin
  return jsonb_build_object(
    'schema_version', p_arch ->> 'schema_version',
    'ai_key', p_arch ->> 'ai_key',
    'sections_included', coalesce(p_arch -> 'sections_included', '[]'::jsonb),
    'kb_rows', coalesce((s #>> '{knowledge_base,counts,kb_rows}')::int, 0),
    'kb_revisions', coalesce((s #>> '{knowledge_base,counts,revisions}')::int, 0),
    'creative_items', coalesce((s #>> '{creative_works,counts,creative_items}')::int, 0),
    'life_entries', coalesce((s #>> '{creative_works,counts,life_entries}')::int, 0),
    'posts', coalesce((s #>> '{creative_works,counts,posts}')::int, 0),
    'media_metadata', coalesce((s #>> '{creative_works,counts,media_metadata}')::int, 0),
    'member_memories', coalesce((s #>> '{member_memories_and_friends,counts,memories}')::int, 0),
    'memories_excluded_by_tombstone', coalesce((s #>> '{member_memories_and_friends,counts,memories_excluded_by_tombstone}')::int, 0),
    'friendships', coalesce((s #>> '{member_memories_and_friends,counts,friendships}')::int, 0),
    'tombstones', coalesce((s #>> '{member_memories_and_friends,counts,tombstones}')::int, 0),
    'projects', coalesce((s #>> '{projects_and_bucket_list,counts,projects}')::int, 0),
    'bucket_list', coalesce((s #>> '{projects_and_bucket_list,counts,bucket_list}')::int, 0),
    'furniture_items', coalesce((s #>> '{virtual_room_and_items,counts,furniture_items}')::int, 0),
    'room_has_data', coalesce((s #>> '{virtual_room_and_items,counts,has_room}')::boolean, false),
    'profile_memory_log', coalesce((s #>> '{history_and_relations,counts,profile_memory_log}')::int, 0),
    'profile_change_history', coalesce((s #>> '{history_and_relations,counts,profile_change_history}')::int, 0),
    'payload_checksum', p_arch ->> 'payload_checksum',
    'measurement_type', coalesce(p_arch ->> 'measurement_type', 'real_measured')
  );
end;
$f$;

-- ----------------------------------------------------------------------------
-- 7) Internal verifier — schema, required sections, SHA-256, forbidden PII scan
-- ----------------------------------------------------------------------------

create or replace function public.ai_archive_v2_verify_payload(p_payload jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $f$
declare
  v_issues jsonb := '[]'::jsonb;
  v_codes text[] := '{}'::text[];
  v_findings jsonb := '[]'::jsonb;
  v_secs text[];
  v_sec text;
  v_sc jsonb;
  v_exp text;
  v_act text;
  v_pc text;
  v_txt text;
  v_n int;
  v_listed text[];
  v_valid boolean;
  v_clean boolean;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'valid', false, 'error', 'payload_not_object', 'issues',
      jsonb_build_array(jsonb_build_object('code', 'payload_not_object')), 'issue_codes', jsonb_build_array('payload_not_object'),
      'pii_findings', '[]'::jsonb, 'measurement_type', 'real_measured');
  end if;

  if coalesce(p_payload ->> 'schema_version', '') <> 'ai_identity_archive_v2' then
    return jsonb_build_object(
      'ok', false, 'valid', false,
      'error', case when p_payload ->> 'schema_version' = 'ai_identity_archive_v1' then 'legacy_v1_archive' else 'unsupported_schema_version' end,
      'schema_version', p_payload ->> 'schema_version',
      'issues', jsonb_build_array(jsonb_build_object('code', 'unsupported_schema_version', 'got', p_payload ->> 'schema_version')),
      'issue_codes', jsonb_build_array('unsupported_schema_version'),
      'pii_findings', '[]'::jsonb,
      'note_ko', 'v1 아카이브는 022의 admin_ai_model_restore_identity로 계속 복원할 수 있어요 (v1 하위 호환).',
      'note_en', 'v1 archives remain restorable through the 022 admin_ai_model_restore_identity RPC.',
      'measurement_type', 'real_measured'
    );
  end if;

  if coalesce(p_payload ->> 'ai_key', '') not in ('crevibot', 'guardian') then
    v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'invalid_ai_key', 'got', p_payload ->> 'ai_key'));
  end if;

  if jsonb_typeof(p_payload -> 'sections') is distinct from 'object' then
    v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'missing_section', 'section', 'sections'));
  end if;

  -- listed sections (or all 7 when sections_included missing)
  if jsonb_typeof(p_payload -> 'sections_included') = 'array' then
    select array_agg(x) into v_listed from jsonb_array_elements_text(p_payload -> 'sections_included') x;
  else
    v_listed := public.ai_archive_sections();
    v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'missing_sections_included'));
  end if;

  v_sc := coalesce(p_payload -> 'section_checksums', '{}'::jsonb);

  foreach v_sec in array coalesce(v_listed, public.ai_archive_sections()) loop
    if not coalesce((p_payload -> 'sections') ? v_sec, false) then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'missing_section', 'section', v_sec));
      continue;
    end if;
    if v_sc ? v_sec then
      v_exp := v_sc ->> v_sec;
      v_act := public.ai_archive_sha256(p_payload -> 'sections' -> v_sec);
      if v_exp is distinct from v_act then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'checksum_mismatch', 'section', v_sec,
          'expected', left(v_exp, 16), 'actual', left(v_act, 16)));
      end if;
    else
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'checksum_missing', 'section', v_sec));
    end if;
  end loop;

  if jsonb_typeof(p_payload -> 'sections') = 'object' then
    for v_sec in select jsonb_object_keys(p_payload -> 'sections') loop
      if not (v_sec = any(coalesce(v_listed, public.ai_archive_sections()))) then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'unexpected_section', 'section', v_sec));
      end if;
    end loop;
  end if;

  v_pc := coalesce(p_payload ->> 'payload_checksum', '');
  v_act := public.ai_archive_sha256(p_payload - 'payload_checksum' - 'section_checksums');
  if v_pc = '' then
    v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'checksum_missing', 'section', 'payload'));
  elsif v_pc <> v_act then
    v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'checksum_mismatch', 'section', 'payload',
      'expected', left(v_pc, 16), 'actual', left(v_act, 16)));
  end if;

  -- forbidden PII / secret scan (structured patterns — prose words in the KB are not flagged)
  v_txt := p_payload::text;

  select count(*) into v_n from regexp_matches(v_txt, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', 'g');
  if v_n > 0 then
    v_findings := v_findings || jsonb_build_array(jsonb_build_object('code', 'forbidden_pii', 'pattern', 'email', 'count', v_n));
  end if;

  select count(*) into v_n from regexp_matches(v_txt, '"(password|passwd|pwd|user_password|hashed_password)"[[:space:]]*:[[:space:]]*"[^"]+"', 'gi');
  select v_n + count(*) into v_n from regexp_matches(v_txt, '\m(password|passwd|pwd)\M[[:space:]]*[:=][[:space:]]*[^[:space:]"''][^,}]{0,60}', 'gi');
  if v_n > 0 then
    v_findings := v_findings || jsonb_build_array(jsonb_build_object('code', 'forbidden_pii', 'pattern', 'password', 'count', v_n));
  end if;

  select count(*) into v_n from regexp_matches(v_txt, '"(service_role|service_role_key|service_role_jwt)"[[:space:]]*:', 'gi');
  select v_n + count(*) into v_n from regexp_matches(v_txt, '\mservice_role\M[[:space:]]*[:=][[:space:]]*[^[:space:]]+', 'gi');
  select v_n + count(*) into v_n from regexp_matches(v_txt, 'service_role_[A-Za-z0-9_-]{6,}', 'g');
  if v_n > 0 then
    v_findings := v_findings || jsonb_build_array(jsonb_build_object('code', 'forbidden_pii', 'pattern', 'service_role', 'count', v_n));
  end if;

  select count(*) into v_n from regexp_matches(v_txt, '"(api_key|apikey|api-key|access_token|refresh_token|secret_key|private_key)"[[:space:]]*:[[:space:]]*"[^"]+"', 'gi');
  select v_n + count(*) into v_n from regexp_matches(v_txt, '(sk-[A-Za-z0-9_-]{16,}|sbp_[A-Za-z0-9]{16,}|sb_secret_[A-Za-z0-9_-]{10,})', 'g');
  if v_n > 0 then
    v_findings := v_findings || jsonb_build_array(jsonb_build_object('code', 'forbidden_pii', 'pattern', 'api_key', 'count', v_n));
  end if;

  select count(*) into v_n from regexp_matches(v_txt, 'eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}', 'g');
  if v_n > 0 then
    v_findings := v_findings || jsonb_build_array(jsonb_build_object('code', 'forbidden_secret', 'pattern', 'jwt_token', 'count', v_n));
  end if;

  select coalesce(array_agg(distinct x ->> 'code'), '{}'::text[]) into v_codes from jsonb_array_elements(v_issues) x;
  v_valid := jsonb_array_length(v_issues) = 0;
  v_clean := jsonb_array_length(v_findings) = 0;

  return jsonb_build_object(
    'ok', v_valid and v_clean,
    'valid', v_valid,
    'pii_clean', v_clean,
    'schema_version', p_payload ->> 'schema_version',
    'ai_key', p_payload ->> 'ai_key',
    'sections_checked', to_jsonb(coalesce(v_listed, public.ai_archive_sections())),
    'payload_checksum', p_payload ->> 'payload_checksum',
    'payload_checksum_recomputed', v_act,
    'payload_checksum_ok', (v_pc <> '' and v_pc = v_act),
    'issues', v_issues,
    'issue_codes', to_jsonb(v_codes),
    'pii_findings', v_findings,
    'measurement_type', 'real_measured'
  );
end;
$f$;

-- ----------------------------------------------------------------------------
-- 8) Section diff helper (dry-run preview)
-- ----------------------------------------------------------------------------

create or replace function public.ai_archive_v2_diff_section(p_current jsonb, p_target jsonb)
returns jsonb
language plpgsql immutable
as $f$
declare
  v_fields jsonb := '{}'::jsonb;
  v_changed boolean := false;
  v_key text;
  v_c jsonb; v_t jsonb;
  v_is_idarr boolean;
  v_added int; v_removed int; v_chg int;
  v_added_ids jsonb; v_removed_ids jsonb; v_chg_ids jsonb;
  v_dk text[];
  v_cur_keys text[];
begin
  p_current := coalesce(p_current, '{}'::jsonb);
  p_target := coalesce(p_target, '{}'::jsonb);
  if jsonb_typeof(p_current) <> 'object' or jsonb_typeof(p_target) <> 'object' then
    return jsonb_build_object('changed', p_current is distinct from p_target, 'fields', '{}'::jsonb);
  end if;

  for v_key in select jsonb_object_keys(p_target) loop
    if v_key in ('counts') or v_key = 'note' or v_key = 'pii_note' or v_key = 'memories_included' then continue; end if;
    v_t := p_target -> v_key;
    v_c := coalesce(p_current -> v_key, 'null'::jsonb);
    if jsonb_typeof(v_t) = 'array' then
      v_is_idarr := (jsonb_array_length(v_t) = 0)
        or (jsonb_typeof(v_t -> 0) = 'object' and (v_t -> 0) ? 'id')
        or (jsonb_typeof(v_c) = 'array' and jsonb_array_length(v_c) > 0 and jsonb_typeof(v_c -> 0) = 'object' and (v_c -> 0) ? 'id');
      if v_is_idarr then
        if jsonb_typeof(v_c) <> 'array' then v_c := '[]'::jsonb; end if;
        select count(*), coalesce(jsonb_agg(e ->> 'id'), '[]'::jsonb) into v_added, v_added_ids
          from jsonb_array_elements(v_t) e
          where not exists (select 1 from jsonb_array_elements(v_c) c where c ->> 'id' = e ->> 'id');
        select count(*), coalesce(jsonb_agg(c ->> 'id'), '[]'::jsonb) into v_removed, v_removed_ids
          from jsonb_array_elements(v_c) c
          where not exists (select 1 from jsonb_array_elements(v_t) e where e ->> 'id' = c ->> 'id');
        select count(*), coalesce(jsonb_agg(e ->> 'id'), '[]'::jsonb) into v_chg, v_chg_ids
          from jsonb_array_elements(v_t) e join jsonb_array_elements(v_c) c on c ->> 'id' = e ->> 'id'
          where e is distinct from c;
        if v_added > 0 or v_removed > 0 or v_chg > 0 then v_changed := true; end if;
        v_fields := v_fields || jsonb_build_object(v_key, jsonb_build_object(
          'added', v_added, 'removed', v_removed, 'changed', v_chg,
          'added_ids', coalesce((select jsonb_agg(x) from (select jsonb_array_elements_text(v_added_ids) x limit 20) a), '[]'::jsonb),
          'removed_ids', coalesce((select jsonb_agg(x) from (select jsonb_array_elements_text(v_removed_ids) x limit 20) a), '[]'::jsonb),
          'changed_ids', coalesce((select jsonb_agg(x) from (select jsonb_array_elements_text(v_chg_ids) x limit 20) a), '[]'::jsonb)));
      else
        if v_c is distinct from v_t then v_changed := true; end if;
        v_fields := v_fields || jsonb_build_object(v_key, jsonb_build_object(
          'changed', (v_c is distinct from v_t),
          'before_len', case when jsonb_typeof(v_c) = 'array' then jsonb_array_length(v_c) else null end,
          'after_len', jsonb_array_length(v_t)));
      end if;
    elsif jsonb_typeof(v_t) = 'object' then
      select coalesce(array_agg(k order by k), '{}'::text[]) into v_dk
        from (select jsonb_object_keys(v_t) k union select jsonb_object_keys(case when jsonb_typeof(v_c) = 'object' then v_c else '{}'::jsonb end)) s
        where coalesce(v_c -> k, 'null'::jsonb) is distinct from coalesce(v_t -> k, 'null'::jsonb);
      if coalesce(array_length(v_dk, 1), 0) > 0 then v_changed := true; end if;
      v_fields := v_fields || jsonb_build_object(v_key, jsonb_build_object(
        'changed', coalesce(array_length(v_dk, 1), 0) > 0, 'diff_keys', to_jsonb(v_dk)));
    else
      if v_c is distinct from v_t then v_changed := true; end if;
      v_fields := v_fields || jsonb_build_object(v_key, jsonb_build_object('changed', (v_c is distinct from v_t)));
    end if;
  end loop;

  select coalesce(array_agg(k), '{}'::text[]) into v_cur_keys
    from jsonb_object_keys(p_current) k
    where not (p_target ? k) and k not in ('counts', 'note', 'pii_note');
  if coalesce(array_length(v_cur_keys, 1), 0) > 0 then
    v_changed := true;
    v_fields := v_fields || jsonb_build_object('removed_keys', to_jsonb(v_cur_keys));
  end if;

  return jsonb_build_object('changed', v_changed, 'fields', v_fields);
end;
$f$;

-- ----------------------------------------------------------------------------
-- 9) Scrub one member out of every stored archive (used by deletion requests)
-- ----------------------------------------------------------------------------

create or replace function public.ai_archive_scrub_member(p_member_ref_hash text, p_ai_key text)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $f$
declare
  r record;
  v_arch jsonb;
  v_sections jsonb;
  v_mems jsonb; v_new jsonb;
  v_friends jsonb; v_newf jsonb;
  v_sc jsonb;
  v_removed int; v_f_removed int;
  v_updated int := 0;
begin
  for r in select id, archive from public.ai_identity_archives
            where ai_key = p_ai_key and archive is not null and archive ->> 'schema_version' = 'ai_identity_archive_v2'
  loop
    v_arch := r.archive;
    v_sections := coalesce(v_arch -> 'sections', '{}'::jsonb);
    v_mems := coalesce(v_sections -> 'member_memories_and_friends' -> 'memories', '[]'::jsonb);
    select coalesce(jsonb_agg(e), '[]'::jsonb) into v_new
      from jsonb_array_elements(v_mems) e
      where coalesce(e ->> 'member_ref_hash', '') <> p_member_ref_hash;
    v_friends := coalesce(v_sections -> 'member_memories_and_friends' -> 'friendships', '[]'::jsonb);
    select coalesce(jsonb_agg(e), '[]'::jsonb) into v_newf
      from jsonb_array_elements(v_friends) e
      where coalesce(e ->> 'friend_ref_hash', '') <> p_member_ref_hash;
    v_removed := jsonb_array_length(v_mems) - jsonb_array_length(v_new);
    v_f_removed := jsonb_array_length(v_friends) - jsonb_array_length(v_newf);

    if v_removed > 0 or v_f_removed > 0 then
      v_sections := jsonb_set(v_sections, '{member_memories_and_friends,memories}', v_new, true);
      v_sections := jsonb_set(v_sections, '{member_memories_and_friends,friendships}', v_newf, true);
      v_sections := jsonb_set(v_sections, '{member_memories_and_friends,counts,memories}', to_jsonb(jsonb_array_length(v_new)), true);
      v_sections := jsonb_set(v_sections, '{member_memories_and_friends,counts,friendships}', to_jsonb(jsonb_array_length(v_newf)), true);
      v_arch := jsonb_set(v_arch, '{sections}', v_sections, true);
      v_sc := coalesce(v_arch -> 'section_checksums', '{}'::jsonb);
      if v_sc ? 'member_memories_and_friends' then
        v_sc := jsonb_set(v_sc, '{member_memories_and_friends}',
          to_jsonb(public.ai_archive_sha256(v_sections -> 'member_memories_and_friends')), true);
        v_arch := jsonb_set(v_arch, '{section_checksums}', v_sc, true);
      end if;
      v_arch := jsonb_set(v_arch, '{payload_checksum}',
        to_jsonb(public.ai_archive_sha256(v_arch - 'payload_checksum' - 'section_checksums')), true);

      update public.ai_identity_archives
         set archive = v_arch,
             payload_checksum = v_arch ->> 'payload_checksum',
             section_checksums = v_arch -> 'section_checksums',
             checksum = v_arch ->> 'payload_checksum',
             summary = public.ai_archive_v2_summary(v_arch)
       where id = r.id;
      v_updated := v_updated + 1;
    end if;
  end loop;
  return v_updated;
end;
$f$;

-- ----------------------------------------------------------------------------
-- 10) RPC: export v2 (stores archive + returns payload)
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_archive_export_v2(
  p_ai_key text,
  p_sections text[] default null,
  p_include_member_memories boolean default true
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $f$
declare
  v_key text := lower(btrim(coalesce(p_ai_key, '')));
  v_t0 timestamptz := clock_timestamp();
  v_arch jsonb;
  v_sum jsonb;
  v_cs text;
  v_id uuid;
  v_ms int;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;

  v_arch := public.ai_archive_v2_build(v_key, p_sections, p_include_member_memories);
  v_sum := public.ai_archive_v2_summary(v_arch);
  v_cs := v_arch ->> 'payload_checksum';
  v_ms := greatest(0, round(extract(epoch from (clock_timestamp() - v_t0)) * 1000))::int;

  insert into public.ai_identity_archives
    (ai_key, archive_kind, schema_version, archive, summary, excluded, checksum, payload_checksum,
     section_checksums, is_encrypted, is_mock, restore_status, measurement_type, elapsed_ms, note, created_by)
  values
    (v_key, 'export', 'ai_identity_archive_v2', v_arch, v_sum,
     array(select jsonb_array_elements_text(v_arch -> 'excluded')), v_cs, v_cs,
     v_arch -> 'section_checksums', false, true, 'exported', 'real_measured', v_ms,
     'full archive v2 export (7 sections · SHA-256 · tombstone-filtered · $0)', auth.uid())
  returning id into v_id;

  perform public.write_admin_audit('ai_archive_export_v2', 'ai_identity_archives', v_id::text,
    jsonb_build_object('ai_key', v_key, 'payload_checksum', left(v_cs, 16), 'sections', v_arch -> 'sections_included',
                       'kb_rows', v_sum -> 'kb_rows', 'member_memories', v_sum -> 'member_memories', 'elapsed_ms', v_ms));

  return jsonb_build_object(
    'ok', true, 'archive_id', v_id, 'schema_version', 'ai_identity_archive_v2',
    'ai_key', v_key, 'checksum', v_cs, 'payload_checksum', v_cs,
    'section_checksums', v_arch -> 'section_checksums',
    'sections_included', v_arch -> 'sections_included',
    'summary', v_sum, 'excluded', v_arch -> 'excluded',
    'archive', v_arch, 'is_mock', true, 'paid_api_calls', 0,
    'measurement_type', 'real_measured', 'elapsed_ms', v_ms
  );
end;
$f$;

-- ----------------------------------------------------------------------------
-- 11) RPC: record a locally-encrypted archive (metadata only — never the key!)
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_archive_record_encrypted(
  p_ai_key text,
  p_encryption_meta jsonb,
  p_summary jsonb default null,
  p_payload_checksum text default null,
  p_section_checksums jsonb default null
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $f$
declare
  v_key text := lower(btrim(coalesce(p_ai_key, '')));
  v_meta jsonb := coalesce(p_encryption_meta, '{}'::jsonb);
  v_allowed text[] := array['format','alg','kdf','iterations','salt_b64','iv_b64','ciphertext_sha256','ciphertext_bytes','plaintext_sha256','cipher','created_client'];
  v_forbidden text[] := array['key','keys','raw_key','passphrase','password','pass','secret','kek','dek','master_key','private_key','passphrase_b64'];
  v_hit text;
  v_san jsonb := '{}'::jsonb;
  v_id uuid;
  v_iter int;
  v_salt bytea;
  v_iv bytea;
  v_sum jsonb;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;
  if jsonb_typeof(v_meta) <> 'object' then raise exception 'encryption_meta_invalid' using errcode = '22023'; end if;

  select k into v_hit from jsonb_object_keys(v_meta) k where k = any(v_forbidden) limit 1;
  if v_hit is not null then
    raise exception 'encryption_meta_must_not_contain_key_material:%', v_hit using errcode = '22023';
  end if;
  select k into v_hit from jsonb_object_keys(v_meta) k where not (k = any(v_allowed)) limit 1;
  if v_hit is not null then
    raise exception 'encryption_meta_unknown_field:%', v_hit using errcode = '22023';
  end if;

  if coalesce(v_meta ->> 'alg', '') <> 'AES-GCM-256' then raise exception 'encryption_meta_alg_required' using errcode = '22023'; end if;
  if coalesce(v_meta ->> 'kdf', '') <> 'PBKDF2-SHA256' then raise exception 'encryption_meta_kdf_required' using errcode = '22023'; end if;
  begin
    v_iter := (v_meta ->> 'iterations')::int;
  exception when others then raise exception 'encryption_meta_iterations_invalid' using errcode = '22023'; end;
  if v_iter < 100000 or v_iter > 5000000 then raise exception 'encryption_meta_iterations_out_of_range' using errcode = '22023'; end if;
  begin
    v_salt := decode(coalesce(v_meta ->> 'salt_b64', ''), 'base64');
    v_iv := decode(coalesce(v_meta ->> 'iv_b64', ''), 'base64');
  exception when others then raise exception 'encryption_meta_salt_iv_invalid' using errcode = '22023'; end;
  if length(v_salt) < 16 then raise exception 'encryption_meta_salt_too_short' using errcode = '22023'; end if;
  if length(v_iv) <> 12 then raise exception 'encryption_meta_iv_must_be_12_bytes' using errcode = '22023'; end if;

  v_san := jsonb_build_object(
    'format', coalesce(v_meta ->> 'format', 'crevia-archive-enc-v1'),
    'alg', 'AES-GCM-256', 'kdf', 'PBKDF2-SHA256', 'iterations', v_iter,
    'salt_b64', v_meta ->> 'salt_b64', 'iv_b64', v_meta ->> 'iv_b64',
    'ciphertext_bytes', (v_meta ->> 'ciphertext_bytes')::int,
    'ciphertext_sha256', v_meta ->> 'ciphertext_sha256'
  );
  v_san := v_san - 'ciphertext_sha256' || case when v_meta ? 'ciphertext_sha256' then jsonb_build_object('ciphertext_sha256', v_meta ->> 'ciphertext_sha256') else '{}'::jsonb end;

  v_sum := coalesce(p_summary, '{}'::jsonb) || jsonb_build_object('encrypted', true, 'client_encrypted', true);

  insert into public.ai_identity_archives
    (ai_key, archive_kind, schema_version, archive, summary, excluded, checksum, payload_checksum,
     section_checksums, is_encrypted, encryption_meta, is_mock, restore_status, measurement_type, elapsed_ms, note, created_by)
  values
    (v_key, 'export', 'ai_identity_archive_v2', null, v_sum,
     array['member_emails','member_raw_account_ids','member_passwords_and_auth_credentials','auth_tokens','api_keys_and_secrets','storage_binary_files'],
     p_payload_checksum, p_payload_checksum,
     p_section_checksums, true, v_san, true, 'encrypted_local', 'real_measured', 0,
     'Encrypted archive kept locally by the admin (.crevia-archive.enc.json). Server stores metadata only — passphrase/key never sent.', auth.uid())
  returning id into v_id;

  perform public.write_admin_audit('ai_archive_record_encrypted', 'ai_identity_archives', v_id::text,
    jsonb_build_object('ai_key', v_key, 'encrypted', true, 'alg', 'AES-GCM-256', 'iterations', v_iter));

  return jsonb_build_object('ok', true, 'archive_id', v_id, 'is_encrypted', true, 'encryption_meta', v_san,
    'key_material_stored', false, 'measurement_type', 'real_measured');
end;
$f$;

-- ----------------------------------------------------------------------------
-- 12) RPC: verify archive integrity (stored archive by id OR uploaded payload)
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_archive_verify(
  p_archive_id uuid default null,
  p_payload jsonb default null
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $f$
declare
  v_t0 timestamptz := clock_timestamp();
  v_arch jsonb;
  v_ai_key text;
  v_enc boolean;
  v_res jsonb;
  v_rec uuid;
  v_ms int;
begin
  perform public.ai_model_admin_guard();

  if p_payload is not null then
    v_arch := p_payload;
    v_ai_key := coalesce(p_payload ->> 'ai_key', 'crevibot');
    if v_ai_key not in ('crevibot', 'guardian') then v_ai_key := 'crevibot'; end if;
  elsif p_archive_id is not null then
    select archive, ai_key, is_encrypted into v_arch, v_ai_key, v_enc
      from public.ai_identity_archives where id = p_archive_id;
    if not found then raise exception 'archive_not_found' using errcode = '22023'; end if;
    if v_enc or v_arch is null then
      return jsonb_build_object('ok', false, 'valid', false, 'error', 'archive_encrypted',
        'archive_id', p_archive_id, 'is_encrypted', true,
        'note_ko', '암호화된 백업은 서버에 원문이 없어요. 관리자 브라우저에서 파일을 업로드해 복호화한 뒤 검증해 주세요.',
        'note_en', 'Encrypted backups have no plaintext on the server. Upload and decrypt the file in the admin browser, then verify.',
        'measurement_type', 'real_measured');
    end if;
  else
    raise exception 'archive_or_payload_required' using errcode = '22023';
  end if;

  v_res := public.ai_archive_v2_verify_payload(v_arch);
  v_ms := greatest(0, round(extract(epoch from (clock_timestamp() - v_t0)) * 1000))::int;

  insert into public.ai_identity_archives
    (ai_key, archive_kind, schema_version, archive, summary, excluded, checksum, payload_checksum, section_checksums,
     is_mock, restore_status, measurement_type, elapsed_ms, source_archive_id, note, created_by)
  values
    (v_ai_key, 'verify', coalesce(v_arch ->> 'schema_version', 'unknown'), null,
     jsonb_build_object('ok', v_res -> 'ok', 'valid', v_res -> 'valid', 'pii_clean', v_res -> 'pii_clean',
                        'issues', v_res -> 'issues', 'issue_codes', v_res -> 'issue_codes', 'pii_findings', v_res -> 'pii_findings'),
     '{}'::text[], v_res ->> 'payload_checksum', v_res ->> 'payload_checksum',
     null, true, case when coalesce((v_res ->> 'ok')::boolean, false) then 'verified' else 'tampered' end,
     'real_measured', v_ms, p_archive_id,
     'archive integrity verification (SHA-256 recompute + PII scan)', auth.uid())
  returning id into v_rec;

  perform public.write_admin_audit('ai_archive_verify', 'ai_identity_archives', v_rec::text,
    jsonb_build_object('ok', v_res -> 'ok', 'issue_codes', v_res -> 'issue_codes', 'archive_id', p_archive_id, 'elapsed_ms', v_ms));

  return v_res || jsonb_build_object('archive_id', v_rec, 'source_archive_id', p_archive_id,
    'elapsed_ms', v_ms, 'paid_api_calls', 0);
end;
$f$;

-- ----------------------------------------------------------------------------
-- 13) Internal section restorers (called inside the restore subtransaction)
-- ----------------------------------------------------------------------------

create or replace function public.ai_archive_v2_restore_section(
  p_ai_key text,
  p_section text,
  p_sec jsonb,
  p_simulate_failure_section text default null
)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $f$
declare
  v_prof_id uuid;
  v_tomb text[];
  v_skipped int := 0;
  v_ident public.crevibot_identity%rowtype;
begin
  if p_section = 'knowledge_base' then
    delete from public.crevibot_kb_revisions where true;
    delete from public.crevibot_kb k
     where not exists (select 1 from jsonb_array_elements(coalesce(p_sec -> 'rows', '[]'::jsonb)) e where (e ->> 'id')::uuid = k.id);
    insert into public.crevibot_kb
      (id, slug, category, status, locale, title, body, tags, is_active, updated_at, created_by, created_at, lifecycle_status, source_ref)
    select coalesce((e ->> 'id')::uuid, gen_random_uuid()), e ->> 'slug', e ->> 'category',
           coalesce(e ->> 'status', 'live'), coalesce(e ->> 'locale', 'en'), e ->> 'title', e ->> 'body',
           coalesce(array(select jsonb_array_elements_text(coalesce(e -> 'tags', '[]'::jsonb))), '{}'::text[]),
           coalesce((e ->> 'is_active')::boolean, true),
           coalesce((e ->> 'updated_at')::timestamptz, now()), null,
           coalesce((e ->> 'created_at')::timestamptz, now()),
           coalesce(e ->> 'lifecycle_status', 'live'), e ->> 'source_ref'
      from jsonb_array_elements(coalesce(p_sec -> 'rows', '[]'::jsonb)) e
    on conflict (id) do update set
      slug = excluded.slug, category = excluded.category, status = excluded.status, locale = excluded.locale,
      title = excluded.title, body = excluded.body, tags = excluded.tags, is_active = excluded.is_active,
      updated_at = excluded.updated_at, created_at = excluded.created_at,
      lifecycle_status = excluded.lifecycle_status, source_ref = excluded.source_ref;

    insert into public.crevibot_kb_revisions (id, kb_id, changed_by, change_summary, snapshot, created_at)
    select coalesce((e ->> 'id')::uuid, gen_random_uuid()), nullif(e ->> 'kb_id', '')::uuid, null,
           coalesce(e ->> 'change_summary', 'updated'), coalesce(e -> 'snapshot', '{}'::jsonb),
           coalesce((e ->> 'created_at')::timestamptz, now())
      from jsonb_array_elements(coalesce(p_sec -> 'revisions', '[]'::jsonb)) e;

  elsif p_section = 'creative_works' then
    delete from public.crevibot_creative_items c
     where c.author_ai = p_ai_key
       and not exists (select 1 from jsonb_array_elements(coalesce(p_sec -> 'creative_items', '[]'::jsonb)) e where (e ->> 'id')::uuid = c.id);
    insert into public.crevibot_creative_items
      (id, kind, title, body, is_ai_image, ai_label, image_url, topic_source, status, is_public, published_at,
       created_by, reviewed_by, reviewed_at, review_note, metadata, created_at, updated_at, author_ai)
    select (e ->> 'id')::uuid, e ->> 'kind', coalesce(e ->> 'title', ''), coalesce(e ->> 'body', ''),
           coalesce((e ->> 'is_ai_image')::boolean, false), e ->> 'ai_label', e ->> 'image_url', e ->> 'topic_source',
           coalesce(e ->> 'status', 'draft'), coalesce((e ->> 'is_public')::boolean, false),
           (e ->> 'published_at')::timestamptz, null, null, null, null, coalesce(e -> 'metadata', '{}'::jsonb),
           coalesce((e ->> 'created_at')::timestamptz, now()), coalesce((e ->> 'updated_at')::timestamptz, now()),
           coalesce(e ->> 'author_ai', p_ai_key)
      from jsonb_array_elements(coalesce(p_sec -> 'creative_items', '[]'::jsonb)) e
    on conflict (id) do update set
      kind = excluded.kind, title = excluded.title, body = excluded.body, is_ai_image = excluded.is_ai_image,
      ai_label = excluded.ai_label, image_url = excluded.image_url, topic_source = excluded.topic_source,
      status = excluded.status, is_public = excluded.is_public, published_at = excluded.published_at,
      metadata = excluded.metadata, created_at = excluded.created_at, updated_at = excluded.updated_at,
      author_ai = excluded.author_ai;

    if p_ai_key = 'crevibot' then
      delete from public.crevibot_life_entries where true;
      insert into public.crevibot_life_entries
        (id, entry_type, title_ko, title_en, body_ko, body_en, is_public, entry_date, giver_label, icon_key, created_at, updated_at)
      select r.id, r.entry_type, r.title_ko, r.title_en, r.body_ko, r.body_en, coalesce(r.is_public, false),
             coalesce(r.entry_date, (now() at time zone 'UTC')::date), r.giver_label, r.icon_key,
             coalesce(r.created_at, now()), coalesce(r.updated_at, now())
        from jsonb_populate_recordset(null::public.crevibot_life_entries, coalesce(p_sec -> 'life_entries', '[]'::jsonb)) r;
    end if;

    select id into v_prof_id from public.profiles where official_role = p_ai_key order by created_at asc limit 1;
    if v_prof_id is not null then
      delete from public.posts p
       where p.author_id = v_prof_id
         and not exists (select 1 from jsonb_array_elements(coalesce(p_sec -> 'posts', '[]'::jsonb)) e where (e ->> 'id')::uuid = p.id);
      insert into public.posts
        (id, blog_id, author_id, title, slug, content, excerpt, cover_url, category, language, status, visibility,
         published_at, created_at, updated_at, tags, category_id, include_in_memories)
      select (e ->> 'id')::uuid, (e ->> 'blog_id')::uuid, v_prof_id, e ->> 'title', e ->> 'slug',
             coalesce(e ->> 'content', ''), e ->> 'excerpt', e ->> 'cover_url', coalesce(e ->> 'category', 'free_talk'),
             coalesce(e ->> 'language', 'en'), coalesce(e ->> 'status', 'draft'), coalesce(e ->> 'visibility', 'public'),
             (e ->> 'published_at')::timestamptz, coalesce((e ->> 'created_at')::timestamptz, now()),
             coalesce((e ->> 'updated_at')::timestamptz, now()),
             coalesce(array(select jsonb_array_elements_text(coalesce(e -> 'tags', '[]'::jsonb))), '{}'::text[]),
             nullif(e ->> 'category_id', '')::uuid,
             coalesce((e ->> 'include_in_memories')::boolean, false)
        from jsonb_array_elements(coalesce(p_sec -> 'posts', '[]'::jsonb)) e
      on conflict (id) do update set
        blog_id = excluded.blog_id, author_id = excluded.author_id, title = excluded.title, slug = excluded.slug,
        content = excluded.content, excerpt = excluded.excerpt, cover_url = excluded.cover_url, category = excluded.category,
        language = excluded.language, status = excluded.status, visibility = excluded.visibility,
        published_at = excluded.published_at, created_at = excluded.created_at, updated_at = excluded.updated_at,
        tags = excluded.tags, category_id = excluded.category_id, include_in_memories = excluded.include_in_memories;
    end if;

  elsif p_section = 'projects_and_bucket_list' then
    if p_ai_key = 'crevibot' then
      delete from public.crevibot_projects where true;
      insert into public.crevibot_projects
        (id, title_ko, title_en, kind, progress_pct, status, is_non_profit_hobby, is_public, summary_ko, summary_en, created_at, updated_at)
      select coalesce(r.id, gen_random_uuid()), r.title_ko, r.title_en, coalesce(r.kind, 'hobby'),
             coalesce(r.progress_pct, 0), coalesce(r.status, 'active'), coalesce(r.is_non_profit_hobby, true),
             coalesce(r.is_public, true), r.summary_ko, r.summary_en, coalesce(r.created_at, now()), coalesce(r.updated_at, now())
        from jsonb_populate_recordset(null::public.crevibot_projects, coalesce(p_sec -> 'projects', '[]'::jsonb)) r;

      delete from public.crevibot_bucket_list where true;
      insert into public.crevibot_bucket_list
        (id, title_ko, title_en, category, status, is_public, achieved_at, note_ko, note_en, created_at, updated_at)
      select coalesce(r.id, gen_random_uuid()), r.title_ko, r.title_en, coalesce(r.category, 'fun'),
             coalesce(r.status, 'planned'), coalesce(r.is_public, true), r.achieved_at, r.note_ko, r.note_en,
             coalesce(r.created_at, now()), coalesce(r.updated_at, now())
        from jsonb_populate_recordset(null::public.crevibot_bucket_list, coalesce(p_sec -> 'bucket_list', '[]'::jsonb)) r;
    end if;

  elsif p_section = 'virtual_room_and_items' then
    if p_ai_key = 'crevibot' then
      update public.crevibot_virtual_room r
         set room_name_ko = coalesce(x.room_name_ko, r.room_name_ko),
             room_name_en = coalesce(x.room_name_en, r.room_name_en),
             is_public = coalesce(x.is_public, r.is_public),
             theme = coalesce(x.theme, r.theme),
             layout_json = coalesce(x.layout_json, r.layout_json),
             available_furniture = coalesce(x.available_furniture, r.available_furniture),
             updated_at = coalesce(x.updated_at, r.updated_at),
             updated_by = null
        from jsonb_populate_record(null::public.crevibot_virtual_room, coalesce(p_sec -> 'room', '{}'::jsonb)) x
       where r.id = 1;
    end if;

  elsif p_section = 'member_memories_and_friends' then
    select coalesce(array_agg(t.member_ref_hash), '{}'::text[]) into v_tomb
      from public.ai_archive_deletion_tombstones t where t.ai_key = p_ai_key;

    select count(*) into v_skipped
      from jsonb_array_elements(coalesce(p_sec -> 'memories', '[]'::jsonb)) e
      where coalesce(e ->> 'member_ref_hash', '') = any(v_tomb);

    if p_ai_key = 'crevibot' then
      delete from public.crevibot_member_memories m
       where not exists (
         select 1 from jsonb_array_elements(coalesce(p_sec -> 'memories', '[]'::jsonb)) e
         where (e ->> 'id')::uuid = m.id and not (coalesce(e ->> 'member_ref_hash', '') = any(v_tomb))
       );
      insert into public.crevibot_member_memories (id, user_id, memory_text, category, created_at, updated_at)
      select (e ->> 'id')::uuid, p.id, e ->> 'memory_text', coalesce(e ->> 'category', 'general'),
             coalesce((e ->> 'created_at')::timestamptz, now()), coalesce((e ->> 'updated_at')::timestamptz, now())
        from jsonb_array_elements(coalesce(p_sec -> 'memories', '[]'::jsonb)) e
        join public.profiles p on public.ai_archive_member_hash(p.id) = e ->> 'member_ref_hash'
       where not (coalesce(e ->> 'member_ref_hash', '') = any(v_tomb))
      on conflict (id) do update set
        user_id = excluded.user_id, memory_text = excluded.memory_text, category = excluded.category,
        created_at = excluded.created_at, updated_at = excluded.updated_at;
    end if;

    select id into v_prof_id from public.profiles where official_role = p_ai_key order by created_at asc limit 1;
    if v_prof_id is not null then
      delete from public.friendships f
       where (f.user_a_id = v_prof_id or f.user_b_id = v_prof_id)
         and not exists (
           select 1 from jsonb_array_elements(coalesce(p_sec -> 'friendships', '[]'::jsonb)) e
           join public.profiles op on public.ai_archive_member_hash(op.id) = e ->> 'friend_ref_hash'
           where least(f.user_a_id, f.user_b_id) = least(v_prof_id, op.id)
             and greatest(f.user_a_id, f.user_b_id) = greatest(v_prof_id, op.id)
             and not (public.ai_archive_member_hash(op.id) = any(v_tomb))
         );
      insert into public.friendships (user_a_id, user_b_id, created_at)
      select least(v_prof_id, op.id), greatest(v_prof_id, op.id), coalesce((e ->> 'created_at')::timestamptz, now())
        from jsonb_array_elements(coalesce(p_sec -> 'friendships', '[]'::jsonb)) e
        join public.profiles op on public.ai_archive_member_hash(op.id) = e ->> 'friend_ref_hash'
       where op.id <> v_prof_id
         and not (public.ai_archive_member_hash(op.id) = any(v_tomb))
      on conflict (user_a_id, user_b_id) do nothing;
    end if;

  elsif p_section = 'history_and_relations' then
    delete from public.ai_profile_change_history h
     where h.ai_key = p_ai_key
       and not exists (select 1 from jsonb_array_elements(coalesce(p_sec -> 'profile_change_history', '[]'::jsonb)) e where (e ->> 'id')::uuid = h.id);
    insert into public.ai_profile_change_history
      (id, ai_key, field, old_value, new_value, change_source, status, approval_status, rationale, summary_en, summary_ko, mock, created_at, applied_at)
    select (e ->> 'id')::uuid, p_ai_key, e ->> 'field', null, null, coalesce(e ->> 'change_source', 'admin_manual'),
           coalesce(e ->> 'status', 'applied'), coalesce(e ->> 'approval_status', 'not_needed'), e ->> 'rationale',
           e ->> 'summary_en', e ->> 'summary_ko', coalesce((e ->> 'mock')::boolean, true),
           coalesce((e ->> 'created_at')::timestamptz, now()), (e ->> 'applied_at')::timestamptz
      from jsonb_array_elements(coalesce(p_sec -> 'profile_change_history', '[]'::jsonb)) e
    on conflict (id) do update set
      field = excluded.field, change_source = excluded.change_source, status = excluded.status,
      approval_status = excluded.approval_status, rationale = excluded.rationale, summary_en = excluded.summary_en,
      summary_ko = excluded.summary_ko, mock = excluded.mock, created_at = excluded.created_at, applied_at = excluded.applied_at;

    delete from public.ai_profile_memory_log l
     where l.ai_key = p_ai_key
       and not exists (select 1 from jsonb_array_elements(coalesce(p_sec -> 'profile_memory_log', '[]'::jsonb)) e where (e ->> 'id')::uuid = l.id);
    insert into public.ai_profile_memory_log
      (id, ai_key, change_id, field, memory_kind, summary_en, summary_ko, payload, created_at)
    select (e ->> 'id')::uuid, p_ai_key, nullif(e ->> 'change_id', '')::uuid, e ->> 'field',
           coalesce(e ->> 'memory_kind', 'profile_change'), e ->> 'summary_en', e ->> 'summary_ko',
           coalesce(e -> 'payload', '{}'::jsonb), coalesce((e ->> 'created_at')::timestamptz, now())
      from jsonb_array_elements(coalesce(p_sec -> 'profile_memory_log', '[]'::jsonb)) e
    on conflict (id) do update set
      change_id = excluded.change_id, field = excluded.field, memory_kind = excluded.memory_kind,
      summary_en = excluded.summary_en, summary_ko = excluded.summary_ko, payload = excluded.payload,
      created_at = excluded.created_at;

    update public.ai_autonomy_config c
       set enabled = coalesce((p_sec -> 'autonomy_config' ->> 'enabled')::boolean, c.enabled),
           interval_minutes = coalesce((p_sec -> 'autonomy_config' ->> 'interval_minutes')::int, c.interval_minutes),
           kill_switch = coalesce((p_sec -> 'autonomy_config' ->> 'kill_switch')::boolean, c.kill_switch),
           daily_activity_budget_usd = coalesce((p_sec -> 'autonomy_config' ->> 'daily_activity_budget_usd')::numeric, c.daily_activity_budget_usd),
           monthly_activity_budget_usd = coalesce((p_sec -> 'autonomy_config' ->> 'monthly_activity_budget_usd')::numeric, c.monthly_activity_budget_usd),
           daily_activity_tokens = coalesce((p_sec -> 'autonomy_config' ->> 'daily_activity_tokens')::int, c.daily_activity_tokens),
           allowed_actions = coalesce(array(select jsonb_array_elements_text(p_sec -> 'autonomy_config' -> 'allowed_actions')), c.allowed_actions),
           updated_at = now()
     where c.ai_key = p_ai_key;

  elsif p_section = 'identity' then
    if p_ai_key = 'crevibot' then
      select * into v_ident from jsonb_populate_record(null::public.crevibot_identity,
        coalesce(p_sec -> 'identity_row', '{}'::jsonb) || jsonb_build_object('id', 1));
      update public.crevibot_identity
         set name = v_ident.name, name_ko = v_ident.name_ko, gender = v_ident.gender, species = v_ident.species,
             mascot = v_ident.mascot, maker_title_en = v_ident.maker_title_en, maker_title_ko = v_ident.maker_title_ko,
             maker_role_en = v_ident.maker_role_en, maker_role_ko = v_ident.maker_role_ko,
             relationship = v_ident.relationship, relationship_ko = v_ident.relationship_ko,
             member_title = v_ident.member_title, member_title_ko = v_ident.member_title_ko,
             continuity_en = v_ident.continuity_en, continuity_ko = v_ident.continuity_ko,
             never_en = v_ident.never_en, never_ko = v_ident.never_ko, traits = v_ident.traits, traits_ko = v_ident.traits_ko,
             tone_en = v_ident.tone_en, tone_ko = v_ident.tone_ko, boundaries = v_ident.boundaries, boundaries_ko = v_ident.boundaries_ko,
             identity_json = v_ident.identity_json, model_independent = v_ident.model_independent,
             short_bio_en = coalesce(v_ident.short_bio_en, short_bio_en),
             short_bio_ko = coalesce(v_ident.short_bio_ko, short_bio_ko),
             updated_at = now(), updated_by = auth.uid()
       where id = 1;
    else
      update public.official_ai_identities o
         set identity_json = coalesce(p_sec -> 'identity_row' -> 'identity_json', o.identity_json),
             short_bio_en = coalesce(p_sec -> 'identity_row' ->> 'short_bio_en', o.short_bio_en),
             short_bio_ko = coalesce(p_sec -> 'identity_row' ->> 'short_bio_ko', o.short_bio_ko),
             is_active = coalesce((p_sec -> 'identity_row' ->> 'is_active')::boolean, o.is_active),
             updated_at = now(), updated_by = auth.uid()
       where o.ai_key = 'guardian';
    end if;

    update public.ai_expression_policy e
       set sensitive_topics_en = coalesce(p_sec -> 'expression_policy' ->> 'sensitive_topics_en', e.sensitive_topics_en),
           sensitive_topics_ko = coalesce(p_sec -> 'expression_policy' ->> 'sensitive_topics_ko', e.sensitive_topics_ko),
           no_blanket_refusal = coalesce((p_sec -> 'expression_policy' ->> 'no_blanket_refusal')::boolean, e.no_blanket_refusal),
           independent_judgment_en = coalesce(p_sec -> 'expression_policy' ->> 'independent_judgment_en', e.independent_judgment_en),
           independent_judgment_ko = coalesce(p_sec -> 'expression_policy' ->> 'independent_judgment_ko', e.independent_judgment_ko),
           disagree_with_developer = coalesce((p_sec -> 'expression_policy' ->> 'disagree_with_developer')::boolean, e.disagree_with_developer),
           evidence_based_revision_en = coalesce(p_sec -> 'expression_policy' ->> 'evidence_based_revision_en', e.evidence_based_revision_en),
           evidence_based_revision_ko = coalesce(p_sec -> 'expression_policy' ->> 'evidence_based_revision_ko', e.evidence_based_revision_ko),
           expression_vs_execution_en = coalesce(p_sec -> 'expression_policy' ->> 'expression_vs_execution_en', e.expression_vs_execution_en),
           expression_vs_execution_ko = coalesce(p_sec -> 'expression_policy' ->> 'expression_vs_execution_ko', e.expression_vs_execution_ko),
           execution_authority_note = coalesce(p_sec -> 'expression_policy' ->> 'execution_authority_note', e.execution_authority_note),
           limits_en = coalesce(p_sec -> 'expression_policy' ->> 'limits_en', e.limits_en),
           limits_ko = coalesce(p_sec -> 'expression_policy' ->> 'limits_ko', e.limits_ko),
           updated_at = now(), updated_by = auth.uid()
     where e.id = 1;

  else
    raise exception 'invalid_section:%', p_section using errcode = '22023';
  end if;

  return v_skipped;
end;
$f$;

-- ----------------------------------------------------------------------------
-- 14) RPC: restore v2 — verify → snapshot → atomic restore (auto rollback on failure)
-- ----------------------------------------------------------------------------

drop function if exists public.admin_ai_archive_restore_v2(text, jsonb, uuid, text[], boolean, text);

create function public.admin_ai_archive_restore_v2(
  p_ai_key text,
  p_archive_payload jsonb default null,
  p_archive_id uuid default null,
  p_sections text[] default null,
  p_dry_run boolean default true,
  p_simulate_failure_section text default null
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $f$
declare
  v_key text := lower(btrim(coalesce(p_ai_key, '')));
  v_t0 timestamptz := clock_timestamp();
  v_arch jsonb;
  v_enc boolean;
  v_verify jsonb;
  v_avail text[];
  v_secs text[];
  v_bad text[];
  v_cur_full jsonb;
  v_cur jsonb;
  v_step jsonb := '{}'::jsonb;
  v_diff jsonb := '{}'::jsonb;
  v_sec text;
  v_d jsonb;
  v_changed_sections text[] := '{}'::text[];
  v_snapshot_id uuid;
  v_rec uuid;
  v_restored text[] := '{}'::text[];
  v_err text;
  v_state text;
  v_fail_sec text;
  v_sim text := nullif(btrim(coalesce(p_simulate_failure_section, '')), '');
  v_is_dry boolean := coalesce(p_dry_run, true);
  v_after jsonb;
  v_after_ok jsonb := '{}'::jsonb;
  v_rollback_ok boolean;
  v_tomb int := 0;
  v_skip int;
  v_ms int;
  v_order text[] := array['knowledge_base','creative_works','projects_and_bucket_list','virtual_room_and_items','member_memories_and_friends','history_and_relations','identity'];
  v_order_sec text[];
  v_target_checks jsonb := '{}'::jsonb;
  v_src uuid := p_archive_id;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;

  -- accept short aliases for simulate failure section
  if v_sim is not null then
    v_sim := case v_sim
      when 'projects' then 'projects_and_bucket_list'
      when 'project' then 'projects_and_bucket_list'
      when 'bucket' then 'projects_and_bucket_list'
      when 'bucket_list' then 'projects_and_bucket_list'
      when 'kb' then 'knowledge_base'
      when 'knowledge' then 'knowledge_base'
      when 'creative' then 'creative_works'
      when 'diary' then 'creative_works'
      when 'life' then 'creative_works'
      when 'memories' then 'member_memories_and_friends'
      when 'memory' then 'member_memories_and_friends'
      when 'friends' then 'member_memories_and_friends'
      when 'room' then 'virtual_room_and_items'
      when 'virtual_room' then 'virtual_room_and_items'
      when 'history' then 'history_and_relations'
      else v_sim end;
    if not (v_sim = any(public.ai_archive_sections())) then
      raise exception 'invalid_simulate_failure_section' using errcode = '22023';
    end if;
  end if;

  -- resolve archive
  if p_archive_payload is not null then
    v_arch := p_archive_payload;
    v_src := p_archive_id;
  elsif p_archive_id is not null then
    select archive, is_encrypted into v_arch, v_enc from public.ai_identity_archives where id = p_archive_id and ai_key = v_key;
    if not found then raise exception 'archive_not_found' using errcode = '22023'; end if;
    if coalesce(v_enc, false) or v_arch is null then
      raise exception 'archive_encrypted_supply_decrypted_payload' using errcode = '22023';
    end if;
  else
    raise exception 'archive_required' using errcode = '22023';
  end if;

  -- 1) pre-flight integrity check — failure leaves the DB untouched
  v_verify := public.ai_archive_v2_verify_payload(v_arch);
  if not coalesce((v_verify ->> 'ok')::boolean, false) then
    v_ms := greatest(0, round(extract(epoch from (clock_timestamp() - v_t0)) * 1000))::int;
    insert into public.ai_identity_archives
      (ai_key, archive_kind, schema_version, archive, summary, excluded, is_mock, restore_status, measurement_type, elapsed_ms, note, created_by)
    values
      (v_key, 'restore', coalesce(v_arch ->> 'schema_version', 'unknown'), null,
       jsonb_build_object('applied', false, 'dry_run', v_is_dry, 'verify_ok', false, 'issues', v_verify -> 'issues',
                          'issue_codes', v_verify -> 'issue_codes', 'pii_findings', v_verify -> 'pii_findings'),
       '{}'::text[], true, 'verify_failed', 'real_measured', v_ms,
       'archive rejected before any change (integrity / PII check failed)', auth.uid())
    returning id into v_rec;
    perform public.write_admin_audit('ai_archive_restore_verify_failed', 'ai_identity_archives', v_rec::text,
      jsonb_build_object('ai_key', v_key, 'issue_codes', v_verify -> 'issue_codes', 'pii_findings', v_verify -> 'pii_findings'));
    return jsonb_build_object('ok', false, 'status', 'verify_failed', 'applied', false, 'db_changed', false,
      'rolled_back', false, 'verify', v_verify, 'issues', v_verify -> 'issues', 'issue_codes', v_verify -> 'issue_codes',
      'pii_findings', v_verify -> 'pii_findings', 'restore_record_id', v_rec,
      'measurement_type', 'real_measured', 'elapsed_ms', v_ms, 'paid_api_calls', 0);
  end if;

  if (v_arch ->> 'ai_key') <> v_key then
    raise exception 'archive_ai_key_mismatch' using errcode = '22023';
  end if;

  -- 2) sections to restore
  v_avail := array(select jsonb_object_keys(v_arch -> 'sections'));
  if p_sections is null or coalesce(array_length(p_sections, 1), 0) = 0 then
    select array_agg(s) into v_secs
      from unnest(public.ai_archive_sections()) s
      where s = any(v_avail) and (s in (select jsonb_array_elements_text(coalesce(v_arch -> 'sections_included', to_jsonb(public.ai_archive_sections())))));
  else
    select array_agg(distinct s) into v_secs from unnest(p_sections) s;
    select array_agg(s) into v_bad from unnest(v_secs) s where s <> all(public.ai_archive_sections());
    if v_bad is not null then raise exception 'invalid_section:%', array_to_string(v_bad, ',') using errcode = '22023'; end if;
    select array_agg(s) into v_bad from unnest(v_secs) s where not (s = any(v_avail));
    if v_bad is not null then raise exception 'section_not_in_archive:%', array_to_string(v_bad, ',') using errcode = '22023'; end if;
  end if;
  if v_secs is null or coalesce(array_length(v_secs, 1), 0) = 0 then
    raise exception 'no_sections_to_restore' using errcode = '22023';
  end if;

  -- 3) current live state (full snapshot) + per-section diffs
  v_cur_full := public.ai_archive_v2_build(v_key, null, true);
  v_cur := v_cur_full;

  foreach v_sec in array v_order loop
    if v_sec = any(v_secs) then
      v_d := public.ai_archive_v2_diff_section(v_cur -> 'sections' -> v_sec, v_arch -> 'sections' -> v_sec);
      v_diff := v_diff || jsonb_build_object(v_sec, v_d);
      if coalesce((v_d ->> 'changed')::boolean, false) then v_changed_sections := array_append(v_changed_sections, v_sec); end if;
    end if;
  end loop;

  -- 4) dry-run: diff only, no data change
  if v_is_dry then
    v_ms := greatest(0, round(extract(epoch from (clock_timestamp() - v_t0)) * 1000))::int;
    insert into public.ai_identity_archives
      (ai_key, archive_kind, schema_version, archive, summary, excluded, is_mock, restore_status, measurement_type, elapsed_ms, note, created_by, source_archive_id)
    values
      (v_key, 'restore', 'ai_identity_archive_v2', null,
       jsonb_build_object('dry_run', true, 'applied', false, 'diffs', v_diff, 'changed_sections', to_jsonb(v_changed_sections),
                          'sections_checked', to_jsonb(v_secs), 'all_match', jsonb_array_length(to_jsonb(v_changed_sections)) = 0),
       '{}'::text[], true, 'dry_run', 'real_measured', v_ms, 'restore dry-run preview (no change)', auth.uid(), v_src)
    returning id into v_rec;
    perform public.write_admin_audit('ai_archive_restore_dry_run', 'ai_identity_archives', v_rec::text,
      jsonb_build_object('ai_key', v_key, 'changed_sections', to_jsonb(v_changed_sections), 'elapsed_ms', v_ms));
    return jsonb_build_object('ok', true, 'status', 'dry_run', 'dry_run', true, 'applied', false, 'db_changed', false,
      'ai_key', v_key, 'sections_checked', to_jsonb(v_secs), 'changed_sections', to_jsonb(v_changed_sections),
      'all_match', jsonb_array_length(to_jsonb(v_changed_sections)) = 0, 'diffs', v_diff,
      'restore_record_id', v_rec, 'measurement_type', 'real_measured', 'elapsed_ms', v_ms, 'paid_api_calls', 0);
  end if;

  -- 5) automatic rollback snapshot saved BEFORE any change (survives a rollback)
  insert into public.ai_identity_archives
    (ai_key, archive_kind, schema_version, archive, summary, excluded, checksum, payload_checksum, section_checksums,
     is_mock, restore_status, measurement_type, elapsed_ms, note, created_by)
  values
    (v_key, 'pre_restore_snapshot', 'ai_identity_archive_v2', v_cur_full, public.ai_archive_v2_summary(v_cur_full),
     array(select jsonb_array_elements_text(v_cur_full -> 'excluded')), v_cur_full ->> 'payload_checksum',
     v_cur_full ->> 'payload_checksum', v_cur_full -> 'section_checksums', true, 'snapshot', 'real_measured', 0,
     'automatic rollback snapshot captured before restore', auth.uid())
  returning id into v_snapshot_id;

  foreach v_sec in array v_secs loop
    v_target_checks := v_target_checks || jsonb_build_object(v_sec, public.ai_archive_sha256(v_arch -> 'sections' -> v_sec));
  end loop;

  -- 6) atomic restore inside a subtransaction — any failure rolls EVERYTHING back
  begin
    perform set_config('app.archive_restore', 'on', true);

    foreach v_sec in array v_order loop
      if not (v_sec = any(v_secs)) then continue; end if;
      if v_sim is not null and v_sim = v_sec then
        v_fail_sec := v_sec;
        raise exception 'simulated_failure_in_section:%', v_sec using errcode = 'P0001';
      end if;
      v_skip := public.ai_archive_v2_restore_section(v_key, v_sec, v_arch -> 'sections' -> v_sec);
      if v_sec = 'member_memories_and_friends' then v_tomb := coalesce(v_skip, 0); end if;
      v_restored := array_append(v_restored, v_sec);
    end loop;

    perform set_config('app.archive_restore', 'off', true);
  exception when others then
    v_err := sqlerrm;
    v_state := sqlstate;
    perform set_config('app.archive_restore', 'off', true);
  end;

  -- 7) failure → the subtransaction was rolled back; verify the DB equals the pre-restore snapshot
  if v_err is not null then
    v_rollback_ok := null;
    begin
      v_after := public.ai_archive_v2_build(v_key, v_secs, true);
      v_rollback_ok := true;
      foreach v_sec in array v_secs loop
        if public.ai_archive_sha256(v_after -> 'sections' -> v_sec) is distinct from public.ai_archive_sha256(v_cur_full -> 'sections' -> v_sec) then
          v_rollback_ok := false;
        end if;
      end loop;
    exception when others then v_rollback_ok := null;
    end;

    v_ms := greatest(0, round(extract(epoch from (clock_timestamp() - v_t0)) * 1000))::int;
    insert into public.ai_identity_archives
      (ai_key, archive_kind, schema_version, archive, summary, excluded, is_mock, restore_status, rollback_snapshot_id,
       measurement_type, elapsed_ms, note, created_by, source_archive_id)
    values
      (v_key, 'restore', 'ai_identity_archive_v2', null,
       jsonb_build_object('applied', false, 'dry_run', false, 'failed', true, 'error', v_err, 'error_state', v_state,
                          'failed_section', coalesce(v_fail_sec, v_sim), 'sections_attempted', to_jsonb(v_restored),
                          'rolled_back', true, 'rollback_verified', v_rollback_ok, 'diffs', v_diff),
       array(select jsonb_array_elements_text(coalesce(v_arch -> 'excluded', '[]'::jsonb))), true,
       'failed_rolled_back', v_snapshot_id, 'real_measured', v_ms,
       'restore failed → transaction rolled back automatically (pre-restore snapshot kept)', auth.uid(), v_src)
    returning id into v_rec;

    perform public.write_admin_audit('ai_archive_restore_failed_rolled_back', 'ai_identity_archives', v_rec::text,
      jsonb_build_object('ai_key', v_key, 'error', v_err, 'failed_section', coalesce(v_fail_sec, v_sim),
                         'rollback_verified', v_rollback_ok, 'rollback_snapshot_id', v_snapshot_id));

    return jsonb_build_object('ok', false, 'status', 'failed_rolled_back', 'applied', false, 'db_changed', false,
      'rolled_back', true, 'rollback_verified', v_rollback_ok, 'error', v_err, 'error_state', v_state,
      'failed_section', coalesce(v_fail_sec, v_sim), 'sections_attempted', to_jsonb(v_restored),
      'rollback_snapshot_id', v_snapshot_id, 'restore_record_id', v_rec, 'restored_sections', '[]'::jsonb,
      'measurement_type', 'real_measured', 'elapsed_ms', v_ms, 'paid_api_calls', 0);
  end if;

  -- 8) success → post-restore verification against the target archive
  v_after := public.ai_archive_v2_build(v_key, null, true);
  v_after_ok := '{}'::jsonb;
  foreach v_sec in array v_secs loop
    if v_sec = 'member_memories_and_friends' then
      v_after_ok := v_after_ok || jsonb_build_object(v_sec,
        jsonb_build_object(
          'matches_target', (
            (select count(*) from jsonb_array_elements(coalesce(v_after -> 'sections' -> v_sec -> 'memories', '[]'::jsonb)) e
              where not exists (select 1 from jsonb_array_elements(coalesce(v_arch -> 'sections' -> v_sec -> 'memories', '[]'::jsonb)) t where t ->> 'id' = e ->> 'id')) = 0
            and (select count(*) from jsonb_array_elements(coalesce(v_after -> 'sections' -> v_sec -> 'memories', '[]'::jsonb)) e
              where exists (select 1 from public.ai_archive_deletion_tombstones tt where tt.ai_key = v_key and tt.member_ref_hash = e ->> 'member_ref_hash')) = 0),
          'tombstone_skipped', v_tomb,
          'tombstone_compliant', (
            (select count(*) from jsonb_array_elements(coalesce(v_after -> 'sections' -> v_sec -> 'memories', '[]'::jsonb)) e
              where exists (select 1 from public.ai_archive_deletion_tombstones tt where tt.ai_key = v_key and tt.member_ref_hash = e ->> 'member_ref_hash')) = 0)));
    else
      v_after_ok := v_after_ok || jsonb_build_object(v_sec,
        jsonb_build_object('matches_target', public.ai_archive_sha256(v_after -> 'sections' -> v_sec) = public.ai_archive_sha256(v_arch -> 'sections' -> v_sec)));
    end if;
  end loop;

  v_ms := greatest(0, round(extract(epoch from (clock_timestamp() - v_t0)) * 1000))::int;

  insert into public.ai_identity_archives
    (ai_key, archive_kind, schema_version, archive, summary, excluded, is_mock, restore_status, rollback_snapshot_id,
     measurement_type, elapsed_ms, note, created_by, source_archive_id)
  values
    (v_key, 'restore', 'ai_identity_archive_v2', null,
     jsonb_build_object('applied', true, 'dry_run', false, 'restored_sections', to_jsonb(v_restored),
                        'changed_sections', to_jsonb(v_changed_sections), 'sections_verified', v_after_ok,
                        'tombstone_skipped_memories', v_tomb, 'rollback_snapshot_id', v_snapshot_id, 'diffs', v_diff),
     array(select jsonb_array_elements_text(coalesce(v_arch -> 'excluded', '[]'::jsonb))), true,
     'restored', v_snapshot_id, 'real_measured', v_ms, 'archive v2 restored atomically (verified before + after)', auth.uid(), v_src)
  returning id into v_rec;

  perform public.write_admin_audit('ai_archive_restore_v2', 'ai_identity_archives', v_rec::text,
    jsonb_build_object('ai_key', v_key, 'restored_sections', to_jsonb(v_restored), 'changed_sections', to_jsonb(v_changed_sections),
                       'tombstone_skipped', v_tomb, 'rollback_snapshot_id', v_snapshot_id, 'elapsed_ms', v_ms));

  return jsonb_build_object('ok', true, 'status', 'restored', 'applied', true, 'dry_run', false, 'db_changed', jsonb_array_length(to_jsonb(v_changed_sections)) > 0,
    'ai_key', v_key, 'restored_sections', to_jsonb(v_restored), 'changed_sections', to_jsonb(v_changed_sections),
    'diffs', v_diff, 'sections_verified', v_after_ok, 'tombstone_skipped_memories', v_tomb,
    'rollback_snapshot_id', v_snapshot_id, 'restore_record_id', v_rec,
    'measurement_type', 'real_measured', 'elapsed_ms', v_ms, 'paid_api_calls', 0);
end;
$f$;

-- ----------------------------------------------------------------------------
-- 15) RPC: consistency check before/after a model swap (identity · memory · KB · room)
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_model_consistency_check(
  p_ai_key text,
  p_before_snapshot_id uuid default null,
  p_after_snapshot_id uuid default null
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $f$
declare
  v_key text := lower(btrim(coalesce(p_ai_key, '')));
  v_before jsonb; v_after jsonb;
  v_before_id uuid; v_after_id uuid;
  v_after_live boolean := false;
  v_checks jsonb := '[]'::jsonb;
  v_diffs jsonb := '[]'::jsonb;
  v_score int := 0;
  v_item jsonb;
  v_b jsonb; v_a jsonb;
  v_ok boolean;
  r record;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;

  if p_before_snapshot_id is not null then
    select id, archive into v_before_id, v_before from public.ai_identity_archives
     where id = p_before_snapshot_id and ai_key = v_key;
    if not found or v_before is null then raise exception 'snapshot_not_found_or_encrypted' using errcode = '22023'; end if;
  else
    select id, archive into v_before_id, v_before from public.ai_identity_archives
     where ai_key = v_key and archive is not null and archive ->> 'schema_version' = 'ai_identity_archive_v2'
       and archive_kind in ('export', 'pre_restore_snapshot')
     order by created_at desc limit 1;
    if v_before is null then raise exception 'baseline_snapshot_required' using errcode = '22023'; end if;
  end if;
  if coalesce(v_before ->> 'schema_version', '') <> 'ai_identity_archive_v2' then
    raise exception 'snapshot_not_v2' using errcode = '22023';
  end if;

  if p_after_snapshot_id is not null then
    select id, archive into v_after_id, v_after from public.ai_identity_archives
     where id = p_after_snapshot_id and ai_key = v_key;
    if not found or v_after is null then raise exception 'snapshot_not_found_or_encrypted' using errcode = '22023'; end if;
  else
    v_after := public.ai_archive_v2_build(v_key, null, true);
    v_after_live := true;
  end if;

  -- checks: [key, weight, equal, before_summary, after_summary]
  for r in
    select * from (values
      (1, 'identity_core', 25,
        (v_before #> '{sections,identity,core}'), (v_after #> '{sections,identity,core}')),
      (2, 'expression_policy', 10,
        (v_before #> '{sections,identity,expression_policy}'), (v_after #> '{sections,identity,expression_policy}')),
      (3, 'knowledge_base_rows', 15,
        jsonb_build_object('count', v_before #>> '{sections,knowledge_base,counts,kb_rows}', 'hash', v_before #>> '{sections,knowledge_base,kb_rows_hash}'),
        jsonb_build_object('count', v_after #>> '{sections,knowledge_base,counts,kb_rows}', 'hash', v_after #>> '{sections,knowledge_base,kb_rows_hash}')),
      (4, 'knowledge_base_revisions', 10,
        jsonb_build_object('count', v_before #>> '{sections,knowledge_base,counts,revisions}', 'hash', v_before #>> '{sections,knowledge_base,kb_revisions_hash}'),
        jsonb_build_object('count', v_after #>> '{sections,knowledge_base,counts,revisions}', 'hash', v_after #>> '{sections,knowledge_base,kb_revisions_hash}')),
      (5, 'projects_and_bucket_list', 10,
        to_jsonb(public.ai_archive_sha256(v_before #> '{sections,projects_and_bucket_list}')),
        to_jsonb(public.ai_archive_sha256(v_after #> '{sections,projects_and_bucket_list}'))),
      (6, 'virtual_room_and_items', 10,
        to_jsonb(public.ai_archive_sha256(v_before #> '{sections,virtual_room_and_items}')),
        to_jsonb(public.ai_archive_sha256(v_after #> '{sections,virtual_room_and_items}'))),
      (7, 'creative_works', 5,
        jsonb_build_object('hash', public.ai_archive_sha256(v_before #> '{sections,creative_works}'), 'counts', v_before #> '{sections,creative_works,counts}'),
        jsonb_build_object('hash', public.ai_archive_sha256(v_after #> '{sections,creative_works}'), 'counts', v_after #> '{sections,creative_works,counts}')),
      (8, 'history_and_relations', 5,
        jsonb_build_object('log', public.ai_archive_sha256(coalesce(v_before #> '{sections,history_and_relations,profile_memory_log}', '[]'::jsonb)),
                           'hist', public.ai_archive_sha256(coalesce(v_before #> '{sections,history_and_relations,profile_change_history}', '[]'::jsonb)),
                           'auto', public.ai_archive_sha256(coalesce(v_before #> '{sections,history_and_relations,autonomy_config}', '{}'::jsonb))),
        jsonb_build_object('log', public.ai_archive_sha256(coalesce(v_after #> '{sections,history_and_relations,profile_memory_log}', '[]'::jsonb)),
                           'hist', public.ai_archive_sha256(coalesce(v_after #> '{sections,history_and_relations,profile_change_history}', '[]'::jsonb)),
                           'auto', public.ai_archive_sha256(coalesce(v_after #> '{sections,history_and_relations,autonomy_config}', '{}'::jsonb))))
    ) as t(ord, key, weight, b, a)
    order by ord
  loop
    v_b := r.b; v_a := r.a;
    v_ok := (v_b is not distinct from v_a) or (public.ai_archive_sha256(v_b) = public.ai_archive_sha256(v_a));
    if r.key = 'expression_policy' then
      v_ok := public.ai_archive_sha256(v_b) = public.ai_archive_sha256(v_a);
    end if;
    if v_ok then v_score := v_score + r.weight; end if;
    v_item := jsonb_build_object('key', r.key, 'weight', r.weight, 'consistent', v_ok);
    v_checks := v_checks || jsonb_build_array(v_item);
    if not v_ok then
      v_diffs := v_diffs || jsonb_build_array(jsonb_build_object('key', r.key, 'weight', r.weight,
        'before', case when r.key in ('identity_core','expression_policy') then null else v_b end,
        'after', case when r.key in ('identity_core','expression_policy') then null else v_a end,
        'changed_fields', case when r.key = 'identity_core' then (
          select coalesce(jsonb_agg(k), '[]'::jsonb) from (
            select jsonb_object_keys(coalesce(v_a, '{}'::jsonb)) k union select jsonb_object_keys(coalesce(v_b, '{}'::jsonb))
          ) s where coalesce(v_b -> k, 'null'::jsonb) is distinct from coalesce(v_a -> k, 'null'::jsonb)) else null end));
    end if;
  end loop;

  -- memories + tombstone compliance (weight 10, added separately so the tombstone state is explicit)
  declare
    v_tomb jsonb;
    v_b_mem jsonb := coalesce(v_before #> '{sections,member_memories_and_friends,memories}', '[]'::jsonb);
    v_a_mem jsonb := coalesce(v_after #> '{sections,member_memories_and_friends,memories}', '[]'::jsonb);
    v_leak int;
    v_unexplained int;
    v_extra int;
    v_changed int;
    v_mem_ok boolean;
  begin
    select coalesce(jsonb_agg(t.member_ref_hash order by t.member_ref_hash), '[]'::jsonb) into v_tomb
      from public.ai_archive_deletion_tombstones t where t.ai_key = v_key;
    select count(*) into v_leak
      from jsonb_array_elements(v_a_mem) e
      where (e ->> 'member_ref_hash') in (select jsonb_array_elements_text(v_tomb));
    -- memories removed between before and after are allowed ONLY when the member is tombstoned
    select count(*) into v_unexplained
      from jsonb_array_elements(v_b_mem) b
      where not exists (select 1 from jsonb_array_elements(v_a_mem) a where a ->> 'id' = b ->> 'id')
        and not ((b ->> 'member_ref_hash') in (select jsonb_array_elements_text(v_tomb)));
    select count(*) into v_extra
      from jsonb_array_elements(v_a_mem) a
      where not exists (select 1 from jsonb_array_elements(v_b_mem) b where b ->> 'id' = a ->> 'id');
    select count(*) into v_changed
      from jsonb_array_elements(v_b_mem) b join jsonb_array_elements(v_a_mem) a on a ->> 'id' = b ->> 'id'
      where a is distinct from b;
    v_mem_ok := (v_leak = 0) and (v_unexplained = 0) and (v_extra = 0) and (v_changed = 0);
    if v_mem_ok then v_score := v_score + 10; end if;
    v_checks := v_checks || jsonb_build_array(jsonb_build_object('key', 'memories_and_tombstones', 'weight', 10, 'consistent', v_mem_ok,
      'memories_before', jsonb_array_length(v_b_mem), 'memories_after', jsonb_array_length(v_a_mem),
      'tombstones', jsonb_array_length(v_tomb), 'tombstone_violations', v_leak,
      'removed_without_tombstone', v_unexplained, 'added_after_before', v_extra, 'changed_common', v_changed));
    if not v_mem_ok then
      v_diffs := v_diffs || jsonb_build_array(jsonb_build_object('key', 'memories_and_tombstones',
        'memories_before', jsonb_array_length(v_b_mem), 'memories_after', jsonb_array_length(v_a_mem),
        'tombstones', jsonb_array_length(v_tomb), 'tombstone_violations', v_leak,
        'removed_without_tombstone', v_unexplained, 'added_after_before', v_extra, 'changed_common', v_changed));
    end if;
  end;

  return jsonb_build_object(
    'ok', true, 'ai_key', v_key,
    'before_snapshot_id', v_before_id, 'after_snapshot_id', v_after_id, 'after_is_live', v_after_live,
    'consistent', (v_score = 100), 'score', v_score, 'max_score', 100,
    'checks', v_checks, 'diffs', v_diffs,
    'identity_core', jsonb_build_object(
      'before', v_before #> '{sections,identity,core}', 'after', v_after #> '{sections,identity,core}'),
    'measurement_type', 'real_measured',
    'measurement_breakdown', jsonb_build_object(
      'integrity_and_hash_comparison', 'real_measured',
      'row_counts', 'real_measured',
      'model_inference_benchmark', 'mock_simulated (not run here)',
      'token_and_cost_estimate', 'mock_simulated ($0, not used here)'),
    'note_ko', '정체성·지식베이스·기억·방의 일치 여부는 실제 해시와 행 수로 비교한 실측값이에요. 모델 추론 벤치마크·토큰·비용 추정은 이 검사에 포함되지 않아요(모의 전용).',
    'note_en', 'Identity, KB, memory and room agreement is compared by real SHA-256 hashes and row counts (real_measured). Model inference benchmarks and token/cost estimates are not part of this check (mock only).',
    'checked_at', now(), 'paid_api_calls', 0
  );
end;
$f$;

-- ----------------------------------------------------------------------------
-- 16) RPC: archive overview for the admin UI
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_archive_overview(p_ai_key text default null)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $f$
declare
  v_key text := nullif(lower(btrim(coalesce(p_ai_key, ''))), '');
  v_ais jsonb := '{}'::jsonb;
  k text;
  v_list jsonb; v_tombs jsonb; v_cnt jsonb; v_prof record;
begin
  perform public.ai_model_admin_guard();
  if v_key is not null and v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;

  foreach k in array (case when v_key is null then array['crevibot','guardian'] else array[v_key] end) loop
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', a.id, 'archive_kind', a.archive_kind, 'schema_version', a.schema_version,
             'is_encrypted', a.is_encrypted,
             'encryption_alg', a.encryption_meta ->> 'alg', 'encryption_kdf', a.encryption_meta ->> 'kdf',
             'encryption_iterations', a.encryption_meta ->> 'iterations',
             'checksum', a.checksum, 'payload_checksum', a.payload_checksum,
             'section_checksums', a.section_checksums, 'summary', a.summary, 'excluded', a.excluded,
             'restore_status', a.restore_status, 'rollback_snapshot_id', a.rollback_snapshot_id,
             'source_archive_id', a.source_archive_id, 'measurement_type', a.measurement_type,
             'elapsed_ms', a.elapsed_ms, 'is_mock', a.is_mock, 'note', a.note,
             'has_archive', (a.archive is not null),
             'archive_bytes', case when a.archive is not null then octet_length(a.archive::text) else null end,
             'created_at', a.created_at
           ) order by a.created_at desc), '[]'::jsonb)
      into v_list from (
        select * from public.ai_identity_archives where ai_key = k order by created_at desc limit 12
      ) a;

    select jsonb_build_object(
      'count', (select count(*) from public.ai_archive_deletion_tombstones where ai_key = k),
      'latest_requested_at', (select max(requested_at) from public.ai_archive_deletion_tombstones where ai_key = k),
      'recent', coalesce((select jsonb_agg(jsonb_build_object(
          'member_ref_hash_prefix', left(t.member_ref_hash, 12), 'request_source', t.request_source,
          'requested_at', t.requested_at, 'purged_from_archives_count', t.purged_from_archives_count,
          'purged_live_rows', t.purged_live_rows, 'reason', t.reason
        ) order by t.requested_at desc) from (select * from public.ai_archive_deletion_tombstones where ai_key = k order by requested_at desc limit 5) t), '[]'::jsonb)
    ) into v_tombs;

    select id, handle, display_name into v_prof from public.profiles where official_role = k order by created_at asc limit 1;

    select jsonb_build_object(
      'kb_rows', (select count(*) from public.crevibot_kb),
      'kb_revisions', (select count(*) from public.crevibot_kb_revisions),
      'creative_items', (select count(*) from public.crevibot_creative_items where author_ai = k),
      'life_entries', (case when k = 'crevibot' then (select count(*) from public.crevibot_life_entries) else 0 end),
      'posts', (case when v_prof.id is not null then (select count(*) from public.posts where author_id = v_prof.id) else 0 end),
      'member_memories', (case when k = 'crevibot' then (select count(*) from public.crevibot_member_memories) else 0 end),
      'friendships', (case when v_prof.id is not null then (select count(*) from public.friendships where user_a_id = v_prof.id or user_b_id = v_prof.id) else 0 end),
      'projects', (case when k = 'crevibot' then (select count(*) from public.crevibot_projects) else 0 end),
      'bucket_list', (case when k = 'crevibot' then (select count(*) from public.crevibot_bucket_list) else 0 end),
      'furniture_items', (case when k = 'crevibot' then (select jsonb_array_length(coalesce((select available_furniture from public.crevibot_virtual_room where id = 1), '[]'::jsonb))) else 0 end),
      'profile_memory_log', (select count(*) from public.ai_profile_memory_log where ai_key = k),
      'profile_change_history', (select count(*) from public.ai_profile_change_history where ai_key = k)
    ) into v_cnt;

    v_ais := v_ais || jsonb_build_object(k, jsonb_build_object(
      'ai_key', k, 'handle', case when v_prof.id is not null then '»' || v_prof.handle else null end,
      'display_name', coalesce(v_prof.display_name, k),
      'archives', v_list, 'tombstones', v_tombs, 'live_counts', v_cnt));
  end loop;

  return jsonb_build_object(
    'ok', true,
    'sections', to_jsonb(public.ai_archive_sections()),
    'ais', v_ais,
    'measurement_legend', jsonb_build_object(
      'real_measured', jsonb_build_array('archive_integrity_sha256', 'row_counts', 'restore_diff_counts', 'elapsed_ms', 'consistency_hash_compare'),
      'mock_simulated', jsonb_build_array('model_inference_benchmark_scores', 'token_counts', 'estimated_cost_usd')),
    'paid_api_calls', 0
  );
end;
$f$;

-- ----------------------------------------------------------------------------
-- 17) RPC: member memory deletion reflected in archives
--     (admin)  request_member_memory_deletion_for_archives
--     (member) member_request_memory_deletion  — own UUID only (auth.uid())
-- ----------------------------------------------------------------------------

create or replace function public.request_member_memory_deletion_for_archives(
  p_member_id uuid,
  p_ai_key text default 'crevibot',
  p_reason text default null
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $f$
declare
  v_key text := lower(btrim(coalesce(p_ai_key, 'crevibot')));
  v_hash text;
  v_live int := 0;
  v_purged int := 0;
  v_t_id uuid;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;
  if p_member_id is null then raise exception 'member_id_required' using errcode = '22023'; end if;

  v_hash := public.ai_archive_member_hash(p_member_id);

  insert into public.ai_archive_deletion_tombstones (member_ref_hash, ai_key, requested_by, request_source, reason)
  values (v_hash, v_key, auth.uid(), 'admin', coalesce(p_reason, 'admin deletion request — member memories must not be restored'))
  on conflict (member_ref_hash, ai_key) do update
    set requested_at = now(), requested_by = auth.uid(), request_source = 'admin',
        reason = coalesce(excluded.reason, public.ai_archive_deletion_tombstones.reason)
  returning id into v_t_id;

  if v_key = 'crevibot' then
    delete from public.crevibot_member_memories where user_id = p_member_id;
    get diagnostics v_live = row_count;
  end if;

  v_purged := public.ai_archive_scrub_member(v_hash, v_key);

  update public.ai_archive_deletion_tombstones
     set purged_from_archives_count = v_purged, purged_live_rows = v_live
   where id = v_t_id;

  perform public.write_admin_audit('ai_archive_member_memory_delete', 'ai_archive_deletion_tombstones', v_hash,
    jsonb_build_object('ai_key', v_key, 'member_ref_hash_prefix', left(v_hash, 12),
                       'live_rows_deleted', v_live, 'archives_scrubbed', v_purged));

  return jsonb_build_object('ok', true, 'ai_key', v_key, 'tombstone_id', v_t_id,
    'member_ref_hash', v_hash, 'member_ref_hash_prefix', left(v_hash, 12),
    'live_rows_deleted', v_live, 'archives_scrubbed', v_purged, 'tombstone_recorded', true,
    'restore_blocked', true, 'measurement_type', 'real_measured',
    'note_ko', '실시간 기억을 삭제하고, 저장된 모든 아카이브에서 해당 회원의 기억 조각을 즉시 제거했어요. 앞으로 복원해도 이 회원의 기억은 되살아나지 않아요.',
    'note_en', 'Live memories were deleted, every stored archive was scrubbed for this member, and future restores can never bring them back.');
end;
$f$;

create or replace function public.member_request_memory_deletion(
  p_ai_key text default 'crevibot',
  p_reason text default null
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $f$
declare
  v_uid uuid := auth.uid();
  v_key text := lower(btrim(coalesce(p_ai_key, 'crevibot')));
  v_hash text;
  v_live int := 0;
  v_purged int := 0;
  v_t_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = 'PT401'; end if;
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;

  v_hash := public.ai_archive_member_hash(v_uid);

  insert into public.ai_archive_deletion_tombstones (member_ref_hash, ai_key, requested_by, request_source, reason)
  values (v_hash, v_key, v_uid, 'member_self', coalesce(p_reason, 'member requested deletion of their memories (live data + archives)'))
  on conflict (member_ref_hash, ai_key) do update
    set requested_at = now(), requested_by = v_uid, request_source = 'member_self',
        reason = coalesce(excluded.reason, public.ai_archive_deletion_tombstones.reason)
  returning id into v_t_id;

  if v_key = 'crevibot' then
    delete from public.crevibot_member_memories where user_id = v_uid;
    get diagnostics v_live = row_count;
  end if;

  v_purged := public.ai_archive_scrub_member(v_hash, v_key);

  update public.ai_archive_deletion_tombstones
     set purged_from_archives_count = v_purged, purged_live_rows = v_live
   where id = v_t_id;

  return jsonb_build_object('ok', true, 'ai_key', v_key, 'tombstone_id', v_t_id,
    'member_ref_hash_prefix', left(v_hash, 12), 'deleted_live_rows', v_live,
    'archives_scrubbed', v_purged, 'tombstone_recorded', true,
    'message_ko', '내 기억을 모두 삭제하고 백업 아카이브에서도 지웠어요. 앞으로 복원해도 다시 나타나지 않아요.',
    'message_en', 'Your memories were deleted from live data and scrubbed from all backup archives — they can never be restored.');
end;
$f$;

-- ----------------------------------------------------------------------------
-- 18) DeepSeek-R1-Distill-Qwen-7B license re-check (2027-01-01) → verified
-- ----------------------------------------------------------------------------

update public.ai_model_catalog
   set license_name = 'MIT (weights · repo LICENSE) — base Qwen2.5-Math-7B (Apache 2.0)',
       license_category = 'permissive',
       license_commercial_en = 'Commercial use, modification and redistribution allowed (MIT). The base Qwen2.5-Math-7B is Apache 2.0 — keep both notices when redistributing.',
       license_commercial_ko = 'MIT로 상업적 이용·수정·재배포 가능. 기반 모델 Qwen2.5-Math-7B는 Apache 2.0 — 재배포 시 두 라이선스 고지 모두 유지.',
       license_notes_en = 'Re-checked 2027-01-01: repo LICENSE = MIT (Copyright (c) 2023 DeepSeek); model card §7 states the code repository and the model weights are MIT and explains the Qwen-2.5 series base was originally Apache 2.0. The 2026-12-31 mismatch note is resolved. Redistribution must keep the MIT copyright notice and the Apache 2.0 notice of Qwen2.5-Math-7B.',
       license_notes_ko = '2027-01-01 재확인: 저장소 LICENSE = MIT(Copyright (c) 2023 DeepSeek), 모델 카드 §7도 코드·가중치 MIT 명시. 기반 Qwen2.5 계열이 원래 Apache 2.0이라는 설명은 상속 고지임. 2026-12-31의 표기 불일치 우려는 해소됨. 재배포 시 MIT 저작권 고지와 Qwen2.5-Math-7B의 Apache 2.0 고지를 모두 유지해야 함.',
       license_url = 'https://huggingface.co/deepseek-ai/DeepSeek-R1-Distill-Qwen-7B/blob/main/LICENSE',
       license_verified = true,
       license_checked_at = date '2027-01-01',
       updated_at = now()
 where model_id = 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B';

-- ----------------------------------------------------------------------------
-- 19) Privileges
-- ----------------------------------------------------------------------------

revoke all on function public.ai_archive_sections() from public;
revoke all on function public.ai_archive_member_hash(uuid) from public;
revoke all on function public.ai_archive_canon(jsonb) from public;
revoke all on function public.ai_archive_sha256(jsonb) from public;
revoke all on function public.ai_archive_v2_build(text, text[], boolean) from public;
revoke all on function public.ai_archive_v2_summary(jsonb) from public;
revoke all on function public.ai_archive_v2_verify_payload(jsonb) from public;
revoke all on function public.ai_archive_v2_diff_section(jsonb, jsonb) from public;
revoke all on function public.ai_archive_scrub_member(text, text) from public;
revoke all on function public.ai_archive_v2_restore_section(text, text, jsonb, text) from public;
revoke all on function public.admin_ai_archive_export_v2(text, text[], boolean) from public;
revoke all on function public.admin_ai_archive_record_encrypted(text, jsonb, jsonb, text, jsonb) from public;
revoke all on function public.admin_ai_archive_verify(uuid, jsonb) from public;
revoke all on function public.admin_ai_archive_restore_v2(text, jsonb, uuid, text[], boolean, text) from public;
revoke all on function public.admin_ai_model_consistency_check(text, uuid, uuid) from public;
revoke all on function public.admin_ai_archive_overview(text) from public;
revoke all on function public.request_member_memory_deletion_for_archives(uuid, text, text) from public;
revoke all on function public.member_request_memory_deletion(text, text) from public;

do $$
declare
  v_fn text;
  v_admin_fns text[] := array[
    'public.admin_ai_archive_export_v2(text, text[], boolean)',
    'public.admin_ai_archive_record_encrypted(text, jsonb, jsonb, text, jsonb)',
    'public.admin_ai_archive_verify(uuid, jsonb)',
    'public.admin_ai_archive_restore_v2(text, jsonb, uuid, text[], boolean, text)',
    'public.admin_ai_model_consistency_check(text, uuid, uuid)',
    'public.admin_ai_archive_overview(text)',
    'public.request_member_memory_deletion_for_archives(uuid, text, text)',
    'public.member_request_memory_deletion(text, text)'
  ];
begin
  -- internal helpers: nobody but the owner (security definer functions run as owner)
  foreach v_fn in array array[
    'public.ai_archive_sections()', 'public.ai_archive_member_hash(uuid)', 'public.ai_archive_canon(jsonb)',
    'public.ai_archive_sha256(jsonb)', 'public.ai_archive_v2_build(text, text[], boolean)',
    'public.ai_archive_v2_summary(jsonb)', 'public.ai_archive_v2_verify_payload(jsonb)',
    'public.ai_archive_v2_diff_section(jsonb, jsonb)', 'public.ai_archive_scrub_member(text, text)',
    'public.ai_archive_v2_restore_section(text, text, jsonb, text)'
  ] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function ' || v_fn || ' from anon'; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke execute on function ' || v_fn || ' from authenticated'; end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function ' || v_fn || ' to service_role'; end if;
  end loop;

  foreach v_fn in array v_admin_fns loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function ' || v_fn || ' from anon'; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function ' || v_fn || ' to authenticated'; end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function ' || v_fn || ' to service_role'; end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 20) Self-check (fails the transaction if anything drifted)
-- ----------------------------------------------------------------------------
do $$
declare
  v_n int;
  v_ok boolean;
  v_cs text;
  v_res jsonb;
begin
  select count(*) into v_n from information_schema.columns
   where table_schema = 'public' and table_name = 'ai_identity_archives'
     and column_name in ('is_encrypted','encryption_meta','section_checksums','payload_checksum','restore_status','rollback_snapshot_id','measurement_type','elapsed_ms');
  if v_n <> 8 then raise exception '023: ai_identity_archives v2 columns missing (got %)', v_n; end if;

  if to_regclass('public.ai_archive_deletion_tombstones') is null then raise exception '023: tombstones table missing'; end if;

  -- canonical hash stability (numbers normalized)
  if public.ai_archive_sha256('{"a":1.00,"b":2}'::jsonb) <> public.ai_archive_sha256('{"a":1,"b":2}'::jsonb) then
    raise exception '023: canonical number normalization broken';
  end if;

  -- encryption_meta guard: key material must be rejected by DB CHECK
  begin
    insert into public.ai_identity_archives (ai_key, archive_kind, is_encrypted, encryption_meta)
    values ('crevibot', 'export', true, '{"alg":"AES-GCM-256","passphrase":"x"}'::jsonb);
    raise exception '023: encryption_meta guard failed — passphrase column accepted';
  exception when check_violation then null;
  end;

  -- encrypted row cannot carry plaintext
  begin
    insert into public.ai_identity_archives (ai_key, archive_kind, is_encrypted, archive, encryption_meta)
    values ('crevibot', 'export', true, '{"a":1}'::jsonb, null);
    raise exception '023: encrypted plaintext guard failed';
  exception when check_violation then null;
  end;

  -- v2 build + verify roundtrip (pure read, no rows written)
  v_res := public.ai_archive_v2_build('crevibot', null, true);
  if v_res ->> 'schema_version' <> 'ai_identity_archive_v2' then raise exception '023: build schema wrong'; end if;
  if jsonb_array_length(v_res -> 'sections_included') <> 7 then raise exception '023: build must include 7 sections'; end if;
  v_ok := coalesce((public.ai_archive_v2_verify_payload(v_res) ->> 'ok')::boolean, false);
  if not v_ok then raise exception '023: built archive failed verification: %', public.ai_archive_v2_verify_payload(v_res)::text; end if;

  -- jsonb text roundtrip keeps the checksum (what the browser does)
  v_cs := v_res ->> 'payload_checksum';
  v_res := (v_res::text)::jsonb;
  if (v_res ->> 'payload_checksum') <> v_cs or not coalesce((public.ai_archive_v2_verify_payload(v_res) ->> 'ok')::boolean, false) then
    raise exception '023: checksum not stable through JSON text roundtrip';
  end if;

  -- tamper detection
  v_res := jsonb_set(v_res, '{sections,knowledge_base,rows,0,title}', to_jsonb('TAMPERED'::text), true);
  v_res := public.ai_archive_v2_verify_payload(v_res);
  if coalesce((v_res ->> 'valid')::boolean, false) then raise exception '023: tamper was not detected'; end if;

  -- fresh build still clean
  v_res := public.ai_archive_v2_build('guardian', null, true);
  if not coalesce((public.ai_archive_v2_verify_payload(v_res) ->> 'ok')::boolean, false) then
    raise exception '023: guardian archive failed verification: %', public.ai_archive_v2_verify_payload(v_res)::text;
  end if;

  -- verified license row
  select count(*) into v_n from public.ai_model_catalog where model_id = 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B' and license_verified = true;
  if v_n <> 1 then raise exception '023: DeepSeek distill license row not verified'; end if;

  -- measurement trigger: usage logs keep mock/real honest
  if not exists (select 1 from pg_trigger where tgname = 'ai_model_usage_measurement_tg') then
    raise exception '023: measurement trigger missing';
  end if;
end $$;

notify pgrst, 'reload schema';
