-- =============================================================================
-- Crevia 2.0 — 006 · Display Language vs Content Languages + Post Language
-- -----------------------------------------------------------------------------
-- Idempotent migration (safe to run twice or more on the same database).
-- Runs AFTER 000 → 001 → 002 → 003 → 004 → 005. Zero paid APIs, zero seed data.
--
-- What this adds
--   1. posts.language — a clean, constrained post content-language code:
--        en | ko | ja | zh | fr | de | es | other   (default 'en')
--      The column already existed in 000 with a loose BCP-47 regex; 006
--      normalizes existing values to the small ISO-2 set (anything outside the
--      7 supported content languages becomes 'other') and swaps the regex
--      CHECK for the strict content-language CHECK constraint.
--      NOTE: this is the post's language — completely INDEPENDENT of the
--      author's public country flag (country_code).
--   2. Content-language helpers:
--        content_language_codes() → ['en','ko','ja','zh','fr','de','es']
--        valid_content_language(text) → boolean
--   3. get_home_feed v3 — same signature (p_tab text, p_limit int) and SAME
--      return columns as 005 (100% backward compatible):
--        · Reads the signed-in member's preferences from
--          profiles.user_preferences -> 'content_languages'
--          (array of codes, or ['all'] / missing / [] = no language priority).
--        · Recommended: when the member picked specific content languages,
--          posts written in those languages are PRIORITIZED (ranked first)
--          across every country; posts in other languages still follow after
--          them, so nothing is hidden and EVERY language stays browseable.
--          Language-matched rows without an interest match carry
--          reason_kind = 'language_match'.
--        · Friends / Popular / Latest: unchanged — never language-filtered.
--        · Search / Explore run client-side over the public blogs list and are
--          never language-filtered either.
--        · All 005 guards stay intact: friends-only / private category posts
--          never leak into Recommended/Popular/Latest, blocked/muted/dismissed
--          and own posts stay excluded, category visibility (005) is honored.
--
-- Display Language (UI locale: en/ko, future locales) is a separate client +
-- profiles.user_preferences.language setting and is NOT touched here.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. posts.language — constrained content language code (idempotent)
-- -----------------------------------------------------------------------------
alter table public.posts
  add column if not exists language text;

-- Swap the loose 000 BCP-47 regex check for the strict content-language check.
-- The old regex check is dropped BEFORE normalization so values like 'other'
-- can be written ('zz-ZZ' → 'other').
alter table public.posts
  drop constraint if exists posts_language_check;

update public.posts
   set language = 'en'
 where language is null or btrim(language) = '';

-- Normalize any legacy / BCP-47 value to the small ISO-2 set ('en-US' → 'en',
-- anything outside the 7 supported content languages → 'other').
update public.posts
   set language = case
         when lower(split_part(btrim(language), '-', 1)) in ('en', 'ko', 'ja', 'zh', 'fr', 'de', 'es')
           then lower(split_part(btrim(language), '-', 1))
         else 'other'
       end
 where language not in ('en', 'ko', 'ja', 'zh', 'fr', 'de', 'es', 'other');

alter table public.posts
  alter column language set default 'en';
alter table public.posts
  alter column language set not null;

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'posts_language_code_check'
                    and conrelid = 'public.posts'::regclass) then
    alter table public.posts
      add constraint posts_language_code_check
      check (language in ('en', 'ko', 'ja', 'zh', 'fr', 'de', 'es', 'other'));
  end if;
end $$;

comment on column public.posts.language is
  'Post content language code: en | ko | ja | zh | fr | de | es | other (default en). Independent of the author''s public country flag. Used only to prioritize matching content_languages in the Recommended feed; Latest/Search always stay unfiltered.';

create index if not exists posts_language_idx
  on public.posts (language) where status = 'published';

-- -----------------------------------------------------------------------------
-- 2. Content-language helpers
-- -----------------------------------------------------------------------------
create or replace function public.content_language_codes()
returns text[]
language sql
immutable
as $$
  select array['en', 'ko', 'ja', 'zh', 'fr', 'de', 'es']::text[];
$$;

create or replace function public.valid_content_language(p text)
returns boolean
language sql
immutable
as $$
  select p is not null and lower(btrim(p)) = any (array['en', 'ko', 'ja', 'zh', 'fr', 'de', 'es']);
$$;

comment on function public.content_language_codes() is
  'Content languages (reading / recommendation languages) supported by Crevia 2.0. Separate from the Display Language (UI locale) and from country flags.';
comment on function public.valid_content_language(text) is
  'True when the value is one of the 7 supported content language codes (en, ko, ja, zh, fr, de, es).';

revoke all on function public.content_language_codes() from public;
revoke all on function public.valid_content_language(text) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.content_language_codes() to authenticated';
    execute 'grant execute on function public.valid_content_language(text) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.content_language_codes() to anon';
    execute 'grant execute on function public.valid_content_language(text) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.content_language_codes() to service_role';
    execute 'grant execute on function public.valid_content_language(text) to service_role';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 3. get_home_feed v3 — content-language prioritization in Recommended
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

-- End of 006.
