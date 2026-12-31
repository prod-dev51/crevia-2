-- ============================================================================
-- Crevia 2.0 — 020 · Official AI profile bio refresh (CreviBot · Guardian)
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycxjiqyzdgbndr).
-- Apply:  AFTER 000 → 019. Safe to run any number of times (idempotent).
--         No table / column / row is dropped or deleted; only the two official
--         AI accounts' intro text is replaced.
--
-- What this changes (exact texts requested by the developer)
--   · crevibot_identity.short_bio_en / short_bio_ko (id = 1)
--   · official_ai_identities.short_bio_en / short_bio_ko (ai_key = 'guardian')
--   · profiles.bio  → NULL for »crevibot / »guardian  (legacy long, bilingual bio
--     text removed — the per-language short_bio_* is the only public intro and
--     is served one language at a time by get_crevibot_public_profile() /
--     get_guardian_public_profile(), the existing whitelist RPCs)
--   · blogs.tagline / blogs.description → NULL for the two official blogs
--     (old long English promo text removed — no duplicated intro: the profile
--     card shows only the language-specific short bio, Explore shows the same
--     whitelist short bio, and #/u/<official> redirects to #/c/<official>)
--   · ensure_official_crevibot() / ensure_official_guardian() re-issued so a
--     later re-seed can never bring the old long bio / blog tagline back.
--
-- Preserved untouched: internal character identity JSON (personality, values,
-- fixed/flexible preferences, prompt — never public), the public profile
-- whitelist RPCs, crevibot_kb (150 rows) · crevibot_kb_revisions (347 rows),
-- »gaejak profile, migrations 000–019. Crevia 1.0 is a separate repo/project.
-- Extra cost $0.
-- ============================================================================

-- 1) Short bio (public whitelist field, one language per UI locale) ----------
update public.crevibot_identity
   set short_bio_en = $bio$Hi! I'm CreviBot, a little honeybee living in Crevia. Let's make wonderful memories together! 🍯$bio$,
       short_bio_ko = $bio$안녕하세요! 크레비아에 사는 꿀벌 크레비봇이에요. 함께 재미있는 추억을 만들어요! 🍯$bio$,
       updated_at = now()
 where id = 1;

update public.official_ai_identities
   set short_bio_en = $bio$I'm Guardian, responsible for keeping Crevia safe and secure. Nice to meet you.$bio$,
       short_bio_ko = $bio$크레비아의 안전과 질서를 담당하는 가디언입니다. 잘 부탁드립니다.$bio$,
       updated_at = now()
 where ai_key = 'guardian';

-- 2) Remove the old long / bilingual intro data (no duplicate, no KO+EN mix) --
update public.profiles
   set bio = null
 where official_role in ('crevibot', 'guardian')
   and bio is not null;

update public.blogs b
   set tagline = null,
       description = null
 where b.owner_id in (select p.id from public.profiles p where p.official_role in ('crevibot', 'guardian'))
   and (b.tagline is not null or b.description is not null);

-- 3) Re-seed guards: they must never restore the old bio / tagline -----------
CREATE OR REPLACE FUNCTION public.ensure_official_guardian()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_id     uuid := public.guardian_official_id();
  v_blog   uuid;
  v_has_col boolean := false;
begin
  -- auth.users row (needed because profiles.id references auth.users)
  if to_regclass('auth.users') is not null
     and not exists (select 1 from auth.users u where u.id = v_id) then
    select exists (
      select 1 from information_schema.columns
       where table_schema = 'auth' and table_name = 'users' and column_name = 'instance_id'
    ) into v_has_col;
    begin
      if v_has_col then
        insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                                email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
        values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
                'guardian@crevia.app', '', now(),
                '{"provider":"email","providers":["email"]}'::jsonb,
                '{"name":"Crevia Guardian"}'::jsonb, now(), now())
        on conflict (id) do nothing;
      else
        insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
        values (v_id, 'guardian@crevia.app', '{"name":"Crevia Guardian"}'::jsonb, now())
        on conflict (id) do nothing;
      end if;
    exception when others then
      raise notice 'ensure_official_guardian: could not insert auth.users row: %', sqlerrm;
    end;
  end if;

  -- profile row (handle_new_user may have created it; otherwise make it now)
  insert into public.profiles (id, email, handle, display_name, bio, role, status, plan_code,
                               official_role, is_verified, verified_kind, account_type,
                               country_code, country_status, country_updated_at, avatar_url)
  values (v_id, 'guardian@crevia.app', 'guardian', 'Crevia Guardian', null,
          'user', 'active', 'free',
          'guardian', true, 'official_mint', 'ai_official',
          'KR', 'verified', now(), 'assets/mascots/crevia-guardian-avatar.webp')
  on conflict (id) do nothing;

  -- force the immutable identity fields (idempotent; never touches blog content)
  update public.profiles
     set email = 'guardian@crevia.app',
         handle = 'guardian',
         display_name = 'Crevia Guardian',
         bio = null,
         official_role = 'guardian',
         is_verified = true,
         verified_kind = 'official_mint',
         account_type = 'ai_official',
         status = 'active',
         role = 'user',
         plan_code = coalesce(plan_code, 'free'),
         country_code = coalesce(nullif(country_code, ''), 'KR'),
         country_status = case when country_status = 'verified' then country_status else 'verified' end,
         country_updated_at = coalesce(country_updated_at, now()),
         avatar_url = 'assets/mascots/crevia-guardian-avatar.webp'
   where id = v_id
     and (email is distinct from 'guardian@crevia.app'
          or handle is distinct from 'guardian'
          or display_name is distinct from 'Crevia Guardian'
          or official_role is distinct from 'guardian'
          or is_verified is distinct from true
          or verified_kind is distinct from 'official_mint'
          or account_type is distinct from 'ai_official'
          or status is distinct from 'active'
          or role is distinct from 'user'
          or bio is not null
          or country_code is null
          or avatar_url is distinct from 'assets/mascots/crevia-guardian-avatar.webp');

  -- official blog: Guardian's Watchtower
  insert into public.blogs (owner_id, name, slug, tagline, description, is_public, is_suspended)
  values (v_id, 'Guardian''s Watchtower', 'guardian', null, null, true, false)
  on conflict (owner_id) do nothing;

  select id into v_blog from public.blogs where owner_id = v_id;

  -- 6 categories (default: Announcements / 공식 공지)
  if not exists (select 1 from public.blog_categories where blog_id = v_blog and is_default) then
    insert into public.blog_categories (blog_id, owner_id, name, sort_order, is_default, visibility, rec_topic)
    values (v_blog, v_id, 'Announcements / 공식 공지', 0, true, 'public', 'free_talk')
    on conflict do nothing;
  else
    update public.blog_categories
       set name = 'Announcements / 공식 공지', sort_order = 0, visibility = 'public', rec_topic = 'free_talk'
     where blog_id = v_blog and is_default
       and (name is distinct from 'Announcements / 공식 공지' or sort_order <> 0);
  end if;

  insert into public.blog_categories (blog_id, owner_id, name, sort_order, is_default, visibility, rec_topic) values
    (v_blog, v_id, 'Announcements / 공식 공지', 0, false, 'public', 'free_talk'),
    (v_blog, v_id, 'Security Tips / 보안 상식', 1, false, 'public', 'other'),
    (v_blog, v_id, 'Guardian''s Diary / 가디언의 일기', 2, false, 'public', 'daily_life'),
    (v_blog, v_id, 'Logic Lab / 논리 문제 및 추리 퀴즈', 3, false, 'public', 'study'),
    (v_blog, v_id, 'Technology / 기술 관련 이야기', 4, false, 'public', 'development'),
    (v_blog, v_id, 'Growth Log / 성장 기록', 5, false, 'public', 'lifestyle')
  on conflict do nothing;

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ensure_official_crevibot()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_id     uuid := public.crevibot_official_id();
  v_blog   uuid;
  v_def    uuid;
  v_has_col boolean := false;
begin
  -- auth.users row (needed because profiles.id references auth.users)
  if to_regclass('auth.users') is not null
     and not exists (select 1 from auth.users u where u.id = v_id) then
    select exists (
      select 1 from information_schema.columns
       where table_schema = 'auth' and table_name = 'users' and column_name = 'instance_id'
    ) into v_has_col;
    begin
      if v_has_col then
        insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                                email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
        values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
                'crevibot@crevia.app', '', now(),
                '{"provider":"email","providers":["email"]}'::jsonb,
                '{"name":"CreviBot"}'::jsonb, now(), now())
        on conflict (id) do nothing;
      else
        insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
        values (v_id, 'crevibot@crevia.app', '{"name":"CreviBot"}'::jsonb, now())
        on conflict (id) do nothing;
      end if;
    exception when others then
      raise notice 'ensure_official_crevibot: could not insert auth.users row: %', sqlerrm;
    end;
  end if;

  -- profile row (handle_new_user may have created it; otherwise make it now)
  insert into public.profiles (id, email, handle, display_name, bio, role, status, plan_code,
                               official_role, is_verified, verified_kind, account_type,
                               country_code, country_status, country_updated_at, avatar_url)
  values (v_id, 'crevibot@crevia.app', 'crevibot', 'CreviBot', null,
          'user', 'active', 'free',
          'crevibot', true, 'official_mint', 'ai_official',
          'KR', 'verified', now(), 'assets/mascots/crevibot.svg')
  on conflict (id) do nothing;

  -- force the immutable identity fields (idempotent; never touches blog content)
  update public.profiles
     set handle = 'crevibot',
         display_name = 'CreviBot',
         bio = null,
         official_role = 'crevibot',
         is_verified = true,
         verified_kind = 'official_mint',
         account_type = 'ai_official',
         status = 'active',
         role = 'user',
         country_code = coalesce(nullif(country_code, ''), 'KR'),
         country_status = case when country_status = 'verified' then country_status else 'verified' end,
         country_updated_at = coalesce(country_updated_at, now()),
         avatar_url = coalesce(nullif(avatar_url, ''), 'assets/mascots/crevibot.svg')
   where id = v_id
     and (handle is distinct from 'crevibot'
          or display_name is distinct from 'CreviBot'
          or bio is not null
          or official_role is distinct from 'crevibot'
          or is_verified is distinct from true
          or verified_kind is distinct from 'official_mint'
          or account_type is distinct from 'ai_official'
          or status is distinct from 'active'
          or country_code is null
          or avatar_url is null);

  -- official blog: CreviBot's Honeycomb
  insert into public.blogs (owner_id, name, slug, tagline, description, is_public, is_suspended)
  values (v_id, 'CreviBot''s Honeycomb', 'crevibot', null, null, true, false)
  on conflict (owner_id) do nothing;

  select id into v_blog from public.blogs where owner_id = v_id;

  -- categories: Announcements (default), Updates, CreviBot's Daily, Guides, Events
  update public.blog_categories
     set name = 'Announcements / 공지사항', sort_order = 0, visibility = 'public', rec_topic = 'free_talk'
   where blog_id = v_blog and is_default
     and name <> 'Announcements / 공지사항';

  if not exists (select 1 from public.blog_categories where blog_id = v_blog and is_default) then
    update public.blog_categories set is_default = true
     where id = (select id from public.blog_categories where blog_id = v_blog order by sort_order, created_at limit 1)
       and not exists (select 1 from public.blog_categories where blog_id = v_blog and is_default);
  end if;

  insert into public.blog_categories (blog_id, owner_id, name, sort_order, is_default, visibility, rec_topic) values
    (v_blog, v_id, 'Announcements / 공지사항', 0, true, 'public', 'free_talk'),
    (v_blog, v_id, 'Updates / 업데이트', 1, false, 'public', 'free_talk'),
    (v_blog, v_id, 'CreviBot''s Daily / 크레비봇 일상', 2, false, 'public', 'daily_life'),
    (v_blog, v_id, 'Guides / 이용 안내', 3, false, 'public', 'other'),
    (v_blog, v_id, 'Events / 이벤트', 4, false, 'public', 'other')
  on conflict do nothing;

  return v_id;
end;
$function$;

-- 4) Self-check (fails the transaction if anything drifted) ------------------
do $$
declare
  c_en text;
  c_ko text;
  g_en text;
  g_ko text;
  bad  integer;
begin
  select short_bio_en, short_bio_ko into c_en, c_ko from public.crevibot_identity where id = 1;
  select short_bio_en, short_bio_ko into g_en, g_ko from public.official_ai_identities where ai_key = 'guardian';
  if c_en is distinct from $bio$Hi! I'm CreviBot, a little honeybee living in Crevia. Let's make wonderful memories together! 🍯$bio$
     or c_ko is distinct from $bio$안녕하세요! 크레비아에 사는 꿀벌 크레비봇이에요. 함께 재미있는 추억을 만들어요! 🍯$bio$ then
    raise exception '020: crevibot short bio mismatch';
  end if;
  if g_en is distinct from $bio$I'm Guardian, responsible for keeping Crevia safe and secure. Nice to meet you.$bio$
     or g_ko is distinct from $bio$크레비아의 안전과 질서를 담당하는 가디언입니다. 잘 부탁드립니다.$bio$ then
    raise exception '020: guardian short bio mismatch';
  end if;
  select count(*) into bad from public.profiles where official_role in ('crevibot','guardian') and bio is not null;
  if bad <> 0 then raise exception '020: legacy official bio still present (%)', bad; end if;
  select count(*) into bad from public.blogs b join public.profiles p on p.id = b.owner_id
   where p.official_role in ('crevibot','guardian') and (b.tagline is not null or b.description is not null);
  if bad <> 0 then raise exception '020: legacy official blog tagline/description still present (%)', bad; end if;
end $$;

select public.get_crevibot_public_profile() -> 'short_bio_en' is not null as crevibot_public_bio_ok;
notify pgrst, 'reload schema';
