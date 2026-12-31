-- ============================================================================
-- Crevia 2.0 — 016 · AI profile privacy (server-side whitelist) + profile
--              simplification data + 7-language content translation system
--              (idempotent · free test mode only · $0 · no paid API calls)
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycxjiqyzdgbndr).
-- Apply:  AFTER 000 → 015. Safe to run twice or more; nothing is dropped or
--         deleted destructively.
--
-- Preserved untouched (NEVER deleted or rewritten):
--   · crevibot_identity (identity_json keys kept verbatim; only new nullable
--     columns short_bio_en / short_bio_ko are added and filled once)
--   · official_ai_identities (ai_key = guardian identity_json untouched)
--   · crevibot_kb (150 rows) and crevibot_kb_revisions (347 rows)
--   · official accounts »crevibot / »guardian and »gaejak (admin)
--   · Crevia 1.0 (separate repo / separate Supabase project) is NOT touched.
--
-- What this changes / adds
--   1) Public AI profile RPCs become a STRICT server-side whitelist:
--        get_crevibot_public_profile() / get_guardian_public_profile() return
--        ONLY: handle, display_name, avatar_url, official_role, is_verified,
--        verified_kind, country_code, blog_name, blog_slug, short_bio_en,
--        short_bio_ko, categories[{name_en,name_ko,slug,post_count}],
--        is_ai_official.
--      Removed from the public response (now server-side private):
--        detailed personality, values (incl. liberal democracy), fixed/flexible
--        preferences (incl. broccoli), birthday / treasured item / hobbies /
--        dream, deadpan humor, character_profile, autonomy_modes, image
--        consistency, public_scope / security details, relationships.
--   2) admin_get_ai_full_profile(p_ai_key) — admin-only full viewer for
--      #/admin/crevibot: is_admin() verified; anon → HTTP 401 (PT401),
--      signed-in non-admin → HTTP 403 (PT403), admin → 200 with every
--      preserved detail (identity_json, preferences, system prompt, KB counts).
--   3) blog_categories gain name_en / name_ko (backfilled from the legacy
--      "EN / KO" names) so each category is shown in ONE language only,
--      chosen by the UI language. The legacy `name` column is kept as-is.
--   4) Content translation system (7 languages: ko, en, ja, zh, fr, de, es):
--        · user_translation_prefs  (per-member target_translation_lang,
--          separate from the UI display language)
--        · content_translations    (entity_type post|comment|blog_bio|
--          ai_creative, UNIQUE(entity_type, entity_id, target_lang),
--          source_hash for staleness, provider author_manual|api_pending|
--          external_api — only author_manual rows can be written here)
--        · translation_settings    (admin-only single row; API connection
--          remains false / provider none / $0 caps — no API is called)
--      RLS: translations of public content are readable by anyone; private /
--      friends-only content translations follow the source content's access
--      rules; only the content author (or admin for ai_creative) can add,
--      edit or delete an author_manual translation.
--      RPCs: get_content_translations · upsert_my_translation ·
--            delete_my_translation · get_my_translation_prefs ·
--            set_my_translation_lang · get_translation_status ·
--            admin_translation_settings_get · admin_translation_settings_update
--      Staleness: a trigger on posts / comments / blogs / crevibot_creative_
--      items marks translations stale when the source text changes; the read
--      RPC also compares source_hash live.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) blog_categories — EN / KO name separation (one language per UI locale)
-- ----------------------------------------------------------------------------

alter table public.blog_categories
  add column if not exists name_en text,
  add column if not exists name_ko text;

comment on column public.blog_categories.name_en is
  'English category name shown when the UI language is EN. Legacy `name` stays for compatibility.';
comment on column public.blog_categories.name_ko is
  'Korean category name shown when the UI language is KO. Legacy `name` stays for compatibility.';

create or replace function public.blog_category_slug(p_name_en text, p_id uuid)
returns text
language sql
stable
as $$
  select coalesce(
    nullif(btrim(regexp_replace(regexp_replace(lower(coalesce(p_name_en, '')), '[''’]', '', 'g'), '[^a-z0-9]+', '-', 'g'), '-'), ''),
    'category-' || left(coalesce(p_id::text, '00000000'), 8)
  );
$$;

create or replace function public.blog_categories_sync_names()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.name_en is null and new.name_ko is null then
      if position(' / ' in coalesce(new.name, '')) > 0 then
        new.name_en := btrim(split_part(new.name, ' / ', 1));
        new.name_ko := btrim(substr(new.name, position(' / ' in new.name) + 3));
      else
        new.name_en := new.name;
        new.name_ko := new.name;
      end if;
    else
      new.name_en := coalesce(nullif(btrim(new.name_en), ''), nullif(btrim(new.name_ko), ''), new.name);
      new.name_ko := coalesce(nullif(btrim(new.name_ko), ''), nullif(btrim(new.name_en), ''), new.name);
    end if;
  elsif tg_op = 'UPDATE' then
    if new.name is distinct from old.name
       and new.name_en is not distinct from old.name_en
       and new.name_ko is not distinct from old.name_ko then
      if position(' / ' in coalesce(new.name, '')) > 0 then
        new.name_en := btrim(split_part(new.name, ' / ', 1));
        new.name_ko := btrim(substr(new.name, position(' / ' in new.name) + 3));
      else
        new.name_en := new.name;
        new.name_ko := new.name;
      end if;
    else
      new.name_en := coalesce(nullif(btrim(new.name_en), ''), nullif(btrim(new.name_ko), ''), new.name);
      new.name_ko := coalesce(nullif(btrim(new.name_ko), ''), nullif(btrim(new.name_en), ''), new.name);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists blog_categories_sync_names on public.blog_categories;
create trigger blog_categories_sync_names
  before insert or update on public.blog_categories
  for each row execute function public.blog_categories_sync_names();

-- Backfill: split legacy "English / 한국어" names; single-language names copy to both.
update public.blog_categories
   set name_en = btrim(split_part(name, ' / ', 1)),
       name_ko = btrim(substr(name, position(' / ' in name) + 3))
 where (name_en is null or name_ko is null)
   and position(' / ' in coalesce(name, '')) > 0
   and substr(name, position(' / ' in name) + 3) ~ '[가-힣]';

update public.blog_categories
   set name_en = coalesce(name_en, name),
       name_ko = coalesce(name_ko, name)
 where name_en is null or name_ko is null;

-- ----------------------------------------------------------------------------
-- 2) Official AI short bios (one line per UI language) — added, never deleted
-- ----------------------------------------------------------------------------

alter table public.crevibot_identity
  add column if not exists short_bio_en text,
  add column if not exists short_bio_ko text;
alter table public.official_ai_identities
  add column if not exists short_bio_en text,
  add column if not exists short_bio_ko text;

update public.crevibot_identity
   set short_bio_en = coalesce(nullif(btrim(short_bio_en), ''),
         'Crevia’s official AI helper — public announcements, updates and little notes from the honeycomb.'),
       short_bio_ko = coalesce(nullif(btrim(short_bio_ko), ''),
         'Crevia 공식 AI 도우미 — 공지와 업데이트, 벌집의 소소한 이야기를 전해요.')
 where id = 1
   and (nullif(btrim(short_bio_en), '') is null or nullif(btrim(short_bio_ko), '') is null);

update public.official_ai_identities
   set short_bio_en = coalesce(nullif(btrim(short_bio_en), ''),
         'Crevia’s official AI security character — public security tips, logic puzzles and notes from the Watchtower.'),
       short_bio_ko = coalesce(nullif(btrim(short_bio_ko), ''),
         'Crevia 공식 AI 보안 캐릭터 — 보안 상식과 논리 퍼즐, 망루의 기록을 전해요.')
 where ai_key = 'guardian'
   and (nullif(btrim(short_bio_en), '') is null or nullif(btrim(short_bio_ko), '') is null);

-- ----------------------------------------------------------------------------
-- 3) Public official-AI profile RPCs — STRICT whitelist (simplified profile)
-- ----------------------------------------------------------------------------

create or replace function public.official_ai_public_json(
  p_handle text, p_short_bio_en text, p_short_bio_ko text
) returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select jsonb_build_object(
       'handle', p.handle,
       'display_name', p.display_name,
       'avatar_url', p.avatar_url,
       'official_role', p.official_role,
       'is_verified', coalesce(p.is_verified, false),
       'verified_kind', p.verified_kind,
       'country_code', p.country_code,
       'blog_name', b.name,
       'blog_slug', b.slug,
       'short_bio_en', p_short_bio_en,
       'short_bio_ko', p_short_bio_ko,
       'categories', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'name_en', coalesce(nullif(c.name_en, ''), c.name),
                   'name_ko', coalesce(nullif(c.name_ko, ''), c.name),
                   'slug', public.blog_category_slug(coalesce(nullif(c.name_en, ''), c.name), c.id),
                   'post_count', (
                     select count(*) from public.posts po
                      where po.category_id = c.id and po.status = 'published' and po.visibility = 'public'
                   )
                 ) order by c.sort_order asc, c.created_at asc)
          from public.blog_categories c where c.blog_id = b.id
       ), '[]'::jsonb),
       'is_ai_official', (coalesce(p.account_type, '') = 'ai_official')
     )
     from public.profiles p
     left join public.blogs b on b.owner_id = p.id
     where p.handle = p_handle and coalesce(p.official_role, '') in ('crevibot', 'guardian')
     limit 1),
    '{}'::jsonb
  );
$$;

create or replace function public.get_crevibot_public_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_handle text;
  v_en text;
  v_ko text;
begin
  select coalesce(p.handle, 'crevibot'), ci.short_bio_en, ci.short_bio_ko
    into v_handle, v_en, v_ko
    from public.profiles p
    left join public.crevibot_identity ci on ci.id = 1
   where coalesce(p.official_role, '') = 'crevibot'
   order by p.created_at asc
   limit 1;
  if v_handle is null then return '{}'::jsonb; end if;
  return public.official_ai_public_json(v_handle, v_en, v_ko);
end;
$$;

create or replace function public.get_guardian_public_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_handle text;
  v_en text;
  v_ko text;
begin
  select coalesce(p.handle, 'guardian'), o.short_bio_en, o.short_bio_ko
    into v_handle, v_en, v_ko
    from public.profiles p
    left join public.official_ai_identities o on o.ai_key = 'guardian' and o.is_active = true
   where coalesce(p.official_role, '') = 'guardian'
   order by p.created_at asc
   limit 1;
  if v_handle is null then return '{}'::jsonb; end if;
  return public.official_ai_public_json(v_handle, v_en, v_ko);
end;
$$;

-- ----------------------------------------------------------------------------
-- 4) Admin-only full AI profile viewer (all preserved details)
-- ----------------------------------------------------------------------------

create or replace function public.admin_get_ai_full_profile(p_ai_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_key text := lower(coalesce(btrim(p_ai_key), ''));
  v_prof public.profiles%rowtype;
  v_blog jsonb;
  v_cats jsonb;
  v_identity jsonb;
  v_extra jsonb := '{}'::jsonb;
  v_prompt text := '';
  v_kb integer := 0;
  v_kbrev integer := 0;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  if v_key not in ('crevibot', 'guardian') then
    raise exception 'invalid_ai_key' using errcode = '22023';
  end if;

  select * into v_prof from public.profiles
   where coalesce(official_role, '') = v_key
   order by created_at asc limit 1;
  if v_prof.id is null then
    return jsonb_build_object('ai_key', v_key, 'found', false);
  end if;

  select to_jsonb(b) into v_blog from public.blogs b where b.owner_id = v_prof.id limit 1;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'name', c.name, 'name_en', c.name_en, 'name_ko', c.name_ko,
           'sort_order', c.sort_order, 'is_default', c.is_default,
           'visibility', c.visibility, 'rec_topic', c.rec_topic
         ) order by c.sort_order asc), '[]'::jsonb) into v_cats
    from public.blog_categories c where c.blog_id = (v_blog->>'id')::uuid;

  if v_key = 'guardian' then
    select o.identity_json into v_identity from public.official_ai_identities o where o.ai_key = 'guardian';
    select jsonb_build_object(
             'ai_key', o.ai_key, 'official_account_id', o.official_account_id,
             'short_bio_en', o.short_bio_en, 'short_bio_ko', o.short_bio_ko,
             'is_active', o.is_active, 'updated_at', o.updated_at
           ) into v_extra
      from public.official_ai_identities o where o.ai_key = 'guardian';
  else
    select ci.identity_json into v_identity from public.crevibot_identity ci where ci.id = 1;
    select jsonb_build_object(
             'name', ci.name, 'name_ko', ci.name_ko, 'gender', ci.gender, 'species', ci.species,
             'mascot', ci.mascot, 'traits', ci.traits, 'traits_ko', ci.traits_ko,
             'values', ci.identity_json->'values',
             'tone_en', ci.tone_en, 'tone_ko', ci.tone_ko,
             'boundaries', ci.boundaries, 'boundaries_ko', ci.boundaries_ko,
             'short_bio_en', ci.short_bio_en, 'short_bio_ko', ci.short_bio_ko,
             'model_independent', ci.model_independent, 'updated_at', ci.updated_at
           ) into v_extra
      from public.crevibot_identity ci where ci.id = 1;
  end if;

  begin
    v_prompt := coalesce(public.crevibot_system_prompt(), '');
  exception when others then
    v_prompt := '';
  end;

  select count(*) into v_kb from public.crevibot_kb;
  select count(*) into v_kbrev from public.crevibot_kb_revisions;

  return jsonb_build_object(
    'ai_key', v_key,
    'found', true,
    'profile', to_jsonb(v_prof),
    'blog', coalesce(v_blog, '{}'::jsonb),
    'categories', coalesce(v_cats, '[]'::jsonb),
    'identity_meta', coalesce(v_extra, '{}'::jsonb),
    'identity_json', coalesce(v_identity, '{}'::jsonb),
    'system_prompt', v_prompt,
    'kb_counts', jsonb_build_object('kb_rows', v_kb, 'kb_revision_rows', v_kbrev),
    'generated_at', now()
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 5) Content translation system
-- ----------------------------------------------------------------------------

-- 5.1 Per-member target translation language (separate from display language)
create table if not exists public.user_translation_prefs (
  user_id               uuid primary key references public.profiles(id) on delete cascade,
  target_translation_lang text not null default 'en'
    constraint user_translation_prefs_lang_check
    check (target_translation_lang in ('ko','en','ja','zh','fr','de','es')),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

comment on table public.user_translation_prefs is
  'Per-member content translation target language (7 languages). Separate from the UI display language (profiles.user_preferences.language). Own-row RLS only.';

alter table public.user_translation_prefs enable row level security;

drop policy if exists user_translation_prefs_select_own on public.user_translation_prefs;
create policy user_translation_prefs_select_own on public.user_translation_prefs
  for select to authenticated using (user_id = auth.uid());
drop policy if exists user_translation_prefs_insert_own on public.user_translation_prefs;
create policy user_translation_prefs_insert_own on public.user_translation_prefs
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists user_translation_prefs_update_own on public.user_translation_prefs;
create policy user_translation_prefs_update_own on public.user_translation_prefs
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists user_translation_prefs_delete_own on public.user_translation_prefs;
create policy user_translation_prefs_delete_own on public.user_translation_prefs
  for delete to authenticated using (user_id = auth.uid());

do $$
begin
  execute 'revoke all on table public.user_translation_prefs from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.user_translation_prefs from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select, insert, update, delete on table public.user_translation_prefs to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.user_translation_prefs to service_role';
  end if;
end $$;

-- 5.2 Translation cache table
create table if not exists public.content_translations (
  id                uuid primary key default gen_random_uuid(),
  entity_type       text not null
    constraint content_translations_entity_type_check
    check (entity_type in ('post','comment','blog_bio','ai_creative')),
  entity_id         uuid not null,
  target_lang       text not null
    constraint content_translations_target_lang_check
    check (target_lang in ('ko','en','ja','zh','fr','de','es')),
  source_lang       text,
  source_hash       text,
  translated_title  text check (translated_title is null or char_length(translated_title) <= 300),
  translated_body   text check (translated_body is null or char_length(translated_body) <= 20000),
  provider          text not null default 'author_manual'
    constraint content_translations_provider_check
    check (provider in ('author_manual','api_pending','external_api')),
  is_author_provided boolean not null default false,
  status            text not null default 'ready'
    constraint content_translations_status_check
    check (status in ('ready','stale')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint content_translations_unique unique (entity_type, entity_id, target_lang),
  constraint content_translations_not_empty check (
    coalesce(translated_title, '') <> '' or coalesce(translated_body, '') <> ''
  )
);

comment on table public.content_translations is
  'Cached translations of public/private content per target language (7 languages). One row per (entity_type, entity_id, target_lang) so the same public content is never translated twice. Only author_manual rows can be written by members (the content author); no external translation API is connected (provider external_api / api_pending are reserved). source_hash marks a row stale when the source text changes.';

create index if not exists content_translations_entity_idx on public.content_translations (entity_type, entity_id);
create index if not exists content_translations_target_idx on public.content_translations (target_lang);

alter table public.content_translations enable row level security;

-- 5.3 Access helpers (source-content parity)
create or replace function public.content_translation_readable(p_entity_type text, p_entity_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v boolean := false;
begin
  if p_entity_id is null then return false; end if;
  if p_entity_type = 'post' then
    select exists (
      select 1 from public.posts po
       where po.id = p_entity_id and (
         public.is_admin()
         or po.author_id = auth.uid()
         or (po.status = 'published' and po.visibility = 'public' and public.blog_is_public(po.blog_id)
             and public.profile_is_active(po.author_id)
             and public.blog_category_is_readable(po.category_id)
             and (auth.uid() is null or not public.is_blocked_pair(auth.uid(), po.author_id)))
         or (po.status = 'published' and po.visibility = 'followers' and auth.uid() is not null
             and public.are_friends(auth.uid(), po.author_id) and public.blog_is_public(po.blog_id)
             and public.profile_is_active(po.author_id)
             and public.blog_category_is_readable(po.category_id)
             and not public.is_blocked_pair(auth.uid(), po.author_id))
       )
    ) into v;
  elsif p_entity_type = 'comment' then
    select exists (
      select 1 from public.comments c
       where c.id = p_entity_id and (
         public.is_admin()
         or c.author_id = auth.uid()
         or (not c.is_hidden and not c.is_private and public.post_is_public(c.post_id))
         or (auth.uid() is not null and public.is_post_author(c.post_id) and not c.is_private)
       )
    ) into v;
  elsif p_entity_type = 'blog_bio' then
    select exists (
      select 1 from public.blogs b
       where b.id = p_entity_id and (
         public.is_admin() or b.owner_id = auth.uid() or public.blog_is_public(b.id)
       )
    ) into v;
  elsif p_entity_type = 'ai_creative' then
    select exists (
      select 1 from public.crevibot_creative_items ci
       where ci.id = p_entity_id and (
         public.is_admin() or (ci.status = 'published' and ci.is_public = true)
       )
    ) into v;
  end if;
  return coalesce(v, false);
end;
$$;

create or replace function public.content_translation_owned(p_entity_type text, p_entity_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v boolean := false;
begin
  if auth.uid() is null or p_entity_id is null then return false; end if;
  if p_entity_type = 'post' then
    select exists (select 1 from public.posts p where p.id = p_entity_id and p.author_id = auth.uid()) into v;
  elsif p_entity_type = 'comment' then
    select exists (select 1 from public.comments c where c.id = p_entity_id and c.author_id = auth.uid()) into v;
  elsif p_entity_type = 'blog_bio' then
    select exists (select 1 from public.blogs b where b.id = p_entity_id and b.owner_id = auth.uid()) into v;
  elsif p_entity_type = 'ai_creative' then
    v := public.is_admin();
  end if;
  return coalesce(v, false);
end;
$$;

-- 5.4 Source snapshot (source language + hash) and live hash
create or replace function public.content_translation_source(p_entity_type text, p_entity_id uuid)
returns table (source_lang text, source_hash text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  source_lang := null;
  source_hash := null;
  if p_entity_type = 'post' then
    select p.language, md5(coalesce(p.title, '') || E'\n' || coalesce(p.content, ''))
      into source_lang, source_hash
      from public.posts p where p.id = p_entity_id;
  elsif p_entity_type = 'comment' then
    select case
             when coalesce(c.content, '') ~ '[가-힣]' then 'ko'
             when coalesce(c.content, '') ~ '[ぁ-んァ-ン]' then 'ja'
             when coalesce(c.content, '') ~ '[一-龥]' then 'zh'
             else 'en' end,
           md5(coalesce(c.content, ''))
      into source_lang, source_hash
      from public.comments c where c.id = p_entity_id;
  elsif p_entity_type = 'blog_bio' then
    select b.default_language,
           md5(coalesce(b.name, '') || E'\n' || coalesce(b.tagline, '') || E'\n' || coalesce(b.description, ''))
      into source_lang, source_hash
      from public.blogs b where b.id = p_entity_id;
  elsif p_entity_type = 'ai_creative' then
    select case
             when coalesce(ci.title, '') || ' ' || coalesce(ci.body, '') ~ '[가-힣]' then 'ko'
             else 'en' end,
           md5(coalesce(ci.title, '') || E'\n' || coalesce(ci.body, ''))
      into source_lang, source_hash
      from public.crevibot_creative_items ci where ci.id = p_entity_id;
  end if;
  return next;
end;
$$;

create or replace function public.content_translation_current_hash(p_entity_type text, p_entity_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v text := null;
begin
  if p_entity_type = 'post' then
    select md5(coalesce(p.title, '') || E'\n' || coalesce(p.content, '')) into v from public.posts p where p.id = p_entity_id;
  elsif p_entity_type = 'comment' then
    select md5(coalesce(c.content, '')) into v from public.comments c where c.id = p_entity_id;
  elsif p_entity_type = 'blog_bio' then
    select md5(coalesce(b.name, '') || E'\n' || coalesce(b.tagline, '') || E'\n' || coalesce(b.description, '')) into v from public.blogs b where b.id = p_entity_id;
  elsif p_entity_type = 'ai_creative' then
    select md5(coalesce(ci.title, '') || E'\n' || coalesce(ci.body, '')) into v from public.crevibot_creative_items ci where ci.id = p_entity_id;
  end if;
  return v;
end;
$$;

-- 5.5 RLS policies — public content readable, private follows source access;
--     only the content author writes (author_manual only)
drop policy if exists content_translations_select_readable on public.content_translations;
create policy content_translations_select_readable on public.content_translations
  for select to anon, authenticated
  using (public.content_translation_readable(entity_type, entity_id));

drop policy if exists content_translations_insert_own on public.content_translations;
create policy content_translations_insert_own on public.content_translations
  for insert to authenticated
  with check (public.content_translation_owned(entity_type, entity_id)
              and provider = 'author_manual' and is_author_provided = true);

drop policy if exists content_translations_update_own on public.content_translations;
create policy content_translations_update_own on public.content_translations
  for update to authenticated
  using (public.content_translation_owned(entity_type, entity_id))
  with check (public.content_translation_owned(entity_type, entity_id)
              and provider = 'author_manual' and is_author_provided = true);

drop policy if exists content_translations_delete_own on public.content_translations;
create policy content_translations_delete_own on public.content_translations
  for delete to authenticated
  using (public.content_translation_owned(entity_type, entity_id));

do $$
begin
  execute 'revoke all on table public.content_translations from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.content_translations from anon';
    execute 'grant select on table public.content_translations to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select, insert, update, delete on table public.content_translations to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.content_translations to service_role';
  end if;
end $$;

-- 5.6 BEFORE INSERT/UPDATE guard — forces author_manual, computes source hash,
--     resets status to ready on translation edits. Pure status flips (stale
--     marking) pass through untouched.
create or replace function public.content_translations_before_write()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_src record;
begin
  if tg_op = 'UPDATE'
     and new.provider is not distinct from old.provider
     and new.is_author_provided is not distinct from old.is_author_provided
     and new.translated_title is not distinct from old.translated_title
     and new.translated_body is not distinct from old.translated_body
     and new.target_lang is not distinct from old.target_lang
     and new.source_hash is not distinct from old.source_hash
     and new.source_lang is not distinct from old.source_lang then
    -- stale-marking or other status-only change
    return new;
  end if;

  if new.entity_type not in ('post','comment','blog_bio','ai_creative') then
    raise exception 'invalid_entity_type' using errcode = '22023';
  end if;
  if new.target_lang not in ('ko','en','ja','zh','fr','de','es') then
    raise exception 'invalid_target_lang' using errcode = '22023';
  end if;
  if coalesce(new.translated_title, '') = '' and coalesce(new.translated_body, '') = '' then
    raise exception 'empty_translation' using errcode = '22023';
  end if;
  if char_length(coalesce(new.translated_title, '')) > 300 or char_length(coalesce(new.translated_body, '')) > 20000 then
    raise exception 'translation_too_long' using errcode = '22023';
  end if;

  if not public.is_privileged_context() then
    if not public.content_translation_owned(new.entity_type, new.entity_id) then
      raise exception 'not_owner' using errcode = 'PT403';
    end if;
    new.provider := 'author_manual';
    new.is_author_provided := true;
  end if;

  select * into v_src from public.content_translation_source(new.entity_type, new.entity_id);
  if v_src is null or v_src.source_hash is null then
    raise exception 'translation_entity_not_found' using errcode = 'P0002';
  end if;
  new.source_lang := v_src.source_lang;
  new.source_hash := v_src.source_hash;
  new.status := 'ready';
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists content_translations_before_write on public.content_translations;
create trigger content_translations_before_write
  before insert or update on public.content_translations
  for each row execute function public.content_translations_before_write();

-- 5.7 Source-edit → stale marking (only when the hashed source text changes)
create or replace function public.content_translations_mark_stale()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_type text;
  v_hash text;
begin
  if tg_table_name = 'posts' then
    v_type := 'post';
    v_hash := md5(coalesce(new.title, '') || E'\n' || coalesce(new.content, ''));
  elsif tg_table_name = 'comments' then
    v_type := 'comment';
    v_hash := md5(coalesce(new.content, ''));
  elsif tg_table_name = 'blogs' then
    v_type := 'blog_bio';
    v_hash := md5(coalesce(new.name, '') || E'\n' || coalesce(new.tagline, '') || E'\n' || coalesce(new.description, ''));
  elsif tg_table_name = 'crevibot_creative_items' then
    v_type := 'ai_creative';
    v_hash := md5(coalesce(new.title, '') || E'\n' || coalesce(new.body, ''));
  else
    return new;
  end if;

  update public.content_translations
     set status = 'stale'
   where entity_type = v_type
     and entity_id = new.id
     and status = 'ready'
     and source_hash is distinct from v_hash;
  return new;
end;
$$;

drop trigger if exists content_translations_mark_stale_posts on public.posts;
create trigger content_translations_mark_stale_posts
  after update of title, content, language on public.posts
  for each row execute function public.content_translations_mark_stale();

drop trigger if exists content_translations_mark_stale_comments on public.comments;
create trigger content_translations_mark_stale_comments
  after update of content on public.comments
  for each row execute function public.content_translations_mark_stale();

drop trigger if exists content_translations_mark_stale_blogs on public.blogs;
create trigger content_translations_mark_stale_blogs
  after update of name, tagline, description, default_language on public.blogs
  for each row execute function public.content_translations_mark_stale();

drop trigger if exists content_translations_mark_stale_ai_creative on public.crevibot_creative_items;
create trigger content_translations_mark_stale_ai_creative
  after update of title, body on public.crevibot_creative_items
  for each row execute function public.content_translations_mark_stale();

-- 5.8 Read RPC — only translations whose source content the caller may read
create or replace function public.get_content_translations(p_entity_type text, p_entity_ids uuid[] default '{}'::uuid[])
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'entity_type', t.entity_type,
      'entity_id', t.entity_id,
      'target_lang', t.target_lang,
      'source_lang', t.source_lang,
      'translated_title', t.translated_title,
      'translated_body', t.translated_body,
      'provider', t.provider,
      'is_author_provided', t.is_author_provided,
      'status', case
                  when t.source_hash is not distinct from public.content_translation_current_hash(t.entity_type, t.entity_id)
                  then t.status else 'stale' end,
      'updated_at', t.updated_at
    ) order by t.entity_id, t.target_lang), '[]'::jsonb)
    from (
      select * from public.content_translations ct
       where ct.entity_type = p_entity_type
         and ct.entity_id = any(coalesce(p_entity_ids, '{}'::uuid[]))
       limit 200
    ) t
   where public.content_translation_readable(t.entity_type, t.entity_id);
$$;

-- 5.9 Author manual translation write / delete RPCs
create or replace function public.upsert_my_translation(
  p_entity_type text,
  p_entity_id uuid,
  p_target_lang text,
  p_translated_title text default null,
  p_translated_body text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lang text := lower(coalesce(btrim(p_target_lang), ''));
  v_title text := nullif(btrim(coalesce(p_translated_title, '')), '');
  v_body text := nullif(p_translated_body, '');
  v_src record;
  v_row public.content_translations;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if coalesce(p_entity_type, '') not in ('post','comment','blog_bio','ai_creative') then
    raise exception 'invalid_entity_type' using errcode = '22023';
  end if;
  if v_lang not in ('ko','en','ja','zh','fr','de','es') then
    raise exception 'invalid_target_lang' using errcode = '22023';
  end if;
  if not public.content_translation_owned(p_entity_type, p_entity_id) then
    raise exception 'not_owner' using errcode = 'PT403';
  end if;
  if coalesce(v_title, '') = '' and coalesce(btrim(v_body), '') = '' then
    raise exception 'empty_translation' using errcode = '22023';
  end if;
  if char_length(coalesce(v_title, '')) > 300 or char_length(coalesce(v_body, '')) > 20000 then
    raise exception 'translation_too_long' using errcode = '22023';
  end if;
  select * into v_src from public.content_translation_source(p_entity_type, p_entity_id);
  if v_src is null or v_src.source_hash is null then
    raise exception 'translation_entity_not_found' using errcode = 'P0002';
  end if;

  insert into public.content_translations as ct (
    entity_type, entity_id, target_lang, source_lang, source_hash,
    translated_title, translated_body, provider, is_author_provided, status
  ) values (
    p_entity_type, p_entity_id, v_lang, v_src.source_lang, v_src.source_hash,
    v_title, v_body, 'author_manual', true, 'ready'
  )
  on conflict (entity_type, entity_id, target_lang) do update
    set translated_title = excluded.translated_title,
        translated_body = excluded.translated_body,
        source_lang = excluded.source_lang,
        source_hash = excluded.source_hash,
        provider = 'author_manual',
        is_author_provided = true,
        status = 'ready',
        updated_at = now()
  returning * into v_row;

  return jsonb_build_object(
    'ok', true, 'id', v_row.id, 'entity_type', v_row.entity_type, 'entity_id', v_row.entity_id,
    'target_lang', v_row.target_lang, 'provider', v_row.provider, 'is_author_provided', v_row.is_author_provided,
    'status', v_row.status, 'source_lang', v_row.source_lang, 'source_hash', v_row.source_hash,
    'updated_at', v_row.updated_at
  );
end;
$$;

create or replace function public.delete_my_translation(
  p_entity_type text,
  p_entity_id uuid,
  p_target_lang text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lang text := lower(coalesce(btrim(p_target_lang), ''));
  v_n integer := 0;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.content_translation_owned(p_entity_type, p_entity_id) then
    raise exception 'not_owner' using errcode = 'PT403';
  end if;
  delete from public.content_translations
   where entity_type = p_entity_type and entity_id = p_entity_id and target_lang = v_lang;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'deleted', v_n > 0, 'count', v_n);
end;
$$;

-- 5.10 Member translation language prefs RPCs
create or replace function public.get_my_translation_prefs()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v public.user_translation_prefs;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  select * into v from public.user_translation_prefs where user_id = auth.uid();
  return jsonb_build_object(
    'target_translation_lang', coalesce(v.target_translation_lang, 'en'),
    'saved', (v.user_id is not null),
    'updated_at', v.updated_at
  );
end;
$$;

create or replace function public.set_my_translation_lang(p_lang text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lang text := lower(coalesce(btrim(p_lang), ''));
  v_row public.user_translation_prefs;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if v_lang not in ('ko','en','ja','zh','fr','de','es') then
    raise exception 'invalid_target_lang' using errcode = '22023';
  end if;
  insert into public.user_translation_prefs (user_id, target_translation_lang)
  values (auth.uid(), v_lang)
  on conflict (user_id) do update
    set target_translation_lang = excluded.target_translation_lang, updated_at = now()
  returning * into v_row;
  return jsonb_build_object('ok', true, 'target_translation_lang', v_row.target_translation_lang, 'updated_at', v_row.updated_at);
end;
$$;

-- 5.11 Translation settings (admin-only; honest not-connected default, $0 caps)
create table if not exists public.translation_settings (
  id                                 smallint primary key default 1 check (id = 1),
  translation_api_connected          boolean not null default false,
  translation_provider               text not null default 'none'
    constraint translation_settings_provider_check
    check (translation_provider in ('none','deepl','google','papago','openai','custom')),
  translation_daily_limit            integer not null default 0
    constraint translation_settings_daily_limit_check check (translation_daily_limit >= 0),
  translation_monthly_cost_cap_usd   numeric(10,2) not null default 0
    constraint translation_settings_monthly_cap_check check (translation_monthly_cost_cap_usd >= 0),
  translation_cost_spent_usd         numeric(12,4) not null default 0
    constraint translation_settings_spent_check check (translation_cost_spent_usd >= 0),
  updated_at                         timestamptz not null default now(),
  updated_by                         uuid references public.profiles(id) on delete set null
);

comment on table public.translation_settings is
  'Admin-only translation API settings (single row). Default: API NOT connected (false), provider none, daily limit 0, monthly cost cap $0, cost spent $0. No external translation API is called from this project.';

insert into public.translation_settings (id) values (1) on conflict (id) do nothing;

alter table public.translation_settings enable row level security;

drop policy if exists translation_settings_admin_all on public.translation_settings;
create policy translation_settings_admin_all on public.translation_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.translation_settings from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.translation_settings from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select, insert, update on table public.translation_settings to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.translation_settings to service_role';
  end if;
end $$;

-- Public, non-sensitive status (used by the UI for honest messages only)
create or replace function public.get_translation_status()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'api_connected', coalesce(s.translation_api_connected, false),
    'provider', coalesce(s.translation_provider, 'none'),
    'daily_limit', coalesce(s.translation_daily_limit, 0),
    'monthly_cost_cap_usd', coalesce(s.translation_monthly_cost_cap_usd, 0),
    'cost_spent_usd', coalesce(s.translation_cost_spent_usd, 0),
    'external_api_implemented', false,
    'status', case when coalesce(s.translation_api_connected, false) then 'connected' else 'not_connected' end
  ) from public.translation_settings s where s.id = 1;
$$;

create or replace function public.admin_translation_settings_get()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v public.translation_settings;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  select * into v from public.translation_settings where id = 1;
  return jsonb_build_object(
    'translation_api_connected', coalesce(v.translation_api_connected, false),
    'translation_provider', coalesce(v.translation_provider, 'none'),
    'translation_daily_limit', coalesce(v.translation_daily_limit, 0),
    'translation_monthly_cost_cap_usd', coalesce(v.translation_monthly_cost_cap_usd, 0),
    'translation_cost_spent_usd', coalesce(v.translation_cost_spent_usd, 0),
    'external_api_implemented', false,
    'updated_at', v.updated_at,
    'updated_by', v.updated_by,
    'providers', jsonb_build_array('none','deepl','google','papago','openai','custom'),
    'languages', jsonb_build_array('ko','en','ja','zh','fr','de','es')
  );
end;
$$;

create or replace function public.admin_translation_settings_update(
  p_api_connected boolean default null,
  p_provider text default null,
  p_daily_limit integer default null,
  p_monthly_cost_cap_usd numeric default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.translation_settings;
  v_provider text;
  v_daily integer;
  v_cap numeric;
  v_connected boolean;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  select * into v from public.translation_settings where id = 1 for update;
  if not found then
    insert into public.translation_settings (id) values (1) on conflict (id) do nothing;
    select * into v from public.translation_settings where id = 1 for update;
  end if;

  v_provider := coalesce(nullif(lower(btrim(p_provider)), ''), v.translation_provider, 'none');
  v_daily := coalesce(p_daily_limit, v.translation_daily_limit, 0);
  v_cap := coalesce(p_monthly_cost_cap_usd, v.translation_monthly_cost_cap_usd, 0);
  v_connected := coalesce(p_api_connected, v.translation_api_connected, false);

  if v_provider not in ('none','deepl','google','papago','openai','custom') then
    raise exception 'invalid_translation_provider' using errcode = '22023';
  end if;
  if v_daily < 0 or v_daily > 100000 then
    raise exception 'invalid_translation_daily_limit' using errcode = '22023';
  end if;
  if v_cap < 0 or v_cap > 1000 then
    raise exception 'invalid_translation_cost_cap' using errcode = '22023';
  end if;
  -- Honest guard: no external translation API is integrated in this project,
  -- so the connection flag can never be turned ON (no fake translations).
  if v_connected then
    raise exception 'translation_api_not_implemented' using errcode = 'P0001';
  end if;

  update public.translation_settings
     set translation_api_connected = false,
         translation_provider = v_provider,
         translation_daily_limit = v_daily,
         translation_monthly_cost_cap_usd = v_cap,
         updated_at = now(),
         updated_by = auth.uid()
   where id = 1;

  begin
    perform public.write_admin_audit(
      'translation_settings_update', 'translation_settings', '1',
      jsonb_build_object('provider', v_provider, 'daily_limit', v_daily, 'monthly_cost_cap_usd', v_cap, 'api_connected', false)
    );
  exception when others then
    null;
  end;

  select * into v from public.translation_settings where id = 1;
  return jsonb_build_object(
    'ok', true,
    'translation_api_connected', v.translation_api_connected,
    'translation_provider', v.translation_provider,
    'translation_daily_limit', v.translation_daily_limit,
    'translation_monthly_cost_cap_usd', v.translation_monthly_cost_cap_usd,
    'translation_cost_spent_usd', v.translation_cost_spent_usd,
    'updated_at', v.updated_at
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 6) Function grants
-- ----------------------------------------------------------------------------
revoke all on function public.official_ai_public_json(text, text, text) from public;
revoke all on function public.get_crevibot_public_profile() from public;
revoke all on function public.get_guardian_public_profile() from public;
revoke all on function public.admin_get_ai_full_profile(text) from public;
revoke all on function public.content_translation_readable(text, uuid) from public;
revoke all on function public.content_translation_owned(text, uuid) from public;
revoke all on function public.content_translation_source(text, uuid) from public;
revoke all on function public.content_translation_current_hash(text, uuid) from public;
revoke all on function public.get_content_translations(text, uuid[]) from public;
revoke all on function public.upsert_my_translation(text, uuid, text, text, text) from public;
revoke all on function public.delete_my_translation(text, uuid, text) from public;
revoke all on function public.get_my_translation_prefs() from public;
revoke all on function public.set_my_translation_lang(text) from public;
revoke all on function public.get_translation_status() from public;
revoke all on function public.admin_translation_settings_get() from public;
revoke all on function public.admin_translation_settings_update(boolean, text, integer, numeric) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.get_crevibot_public_profile() to anon';
    execute 'grant execute on function public.get_guardian_public_profile() to anon';
    execute 'grant execute on function public.get_content_translations(text, uuid[]) to anon';
    execute 'grant execute on function public.get_translation_status() to anon';
    execute 'revoke execute on function public.admin_get_ai_full_profile(text) from anon';
    execute 'revoke execute on function public.admin_translation_settings_get() from anon';
    execute 'revoke execute on function public.admin_translation_settings_update(boolean, text, integer, numeric) from anon';
    execute 'revoke execute on function public.upsert_my_translation(text, uuid, text, text, text) from anon';
    execute 'revoke execute on function public.delete_my_translation(text, uuid, text) from anon';
    execute 'revoke execute on function public.get_my_translation_prefs() from anon';
    execute 'revoke execute on function public.set_my_translation_lang(text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.get_crevibot_public_profile() to authenticated';
    execute 'grant execute on function public.get_guardian_public_profile() to authenticated';
    execute 'grant execute on function public.get_content_translations(text, uuid[]) to authenticated';
    execute 'grant execute on function public.get_translation_status() to authenticated';
    execute 'grant execute on function public.admin_get_ai_full_profile(text) to authenticated';
    execute 'grant execute on function public.admin_translation_settings_get() to authenticated';
    execute 'grant execute on function public.admin_translation_settings_update(boolean, text, integer, numeric) to authenticated';
    execute 'grant execute on function public.upsert_my_translation(text, uuid, text, text, text) to authenticated';
    execute 'grant execute on function public.delete_my_translation(text, uuid, text) to authenticated';
    execute 'grant execute on function public.get_my_translation_prefs() to authenticated';
    execute 'grant execute on function public.set_my_translation_lang(text) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.admin_get_ai_full_profile(text) to service_role';
    execute 'grant execute on function public.get_content_translations(text, uuid[]) to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 7) End of migration 016
-- ----------------------------------------------------------------------------
