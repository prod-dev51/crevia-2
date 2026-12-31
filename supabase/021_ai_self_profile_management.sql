-- ============================================================================
-- Crevia 2.0 — 021 · Official AI self-profile management (CreviBot · Guardian)
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycxjiqyzdgbndr).
-- Apply:  AFTER 000 → 020. Safe to run any number of times (idempotent).
--         No existing table / column / row is dropped or deleted.
--
-- What this adds
--   1) ai_profile_permissions      — per-AI switchboard for self-managed profile
--      (enabled, kill_switch, auto_apply, public_history_enabled, 8 allowed_fields
--      toggles, immutable_fields hard lock list, min_interval_hours 1..720,
--      max_changes_per_month, monthly_change_count + count_month rollover,
--      last_change_at, last_changed_by_field cooldown map, pending_suggestion,
--      monthly_image_budget_usd / spent_image_usd). RLS admin-only.
--   2) ai_profile_change_history   — long-term change ledger (old/new value,
--      source, status, approval, rationale, per-language summary). Admin-only RLS.
--      Public read only through get_ai_profile_history_public() (summaries only,
--      and only when public_history_enabled = true).
--   3) ai_profile_memory_log       — long-term memory record (written on every
--      applied change / revert). crevibot_kb (150 rows) and crevibot_kb_revisions
--      (347 rows) are NOT modified — this table is the memory adapter.
--   4) RPCs (admin-only unless noted):
--        admin_ai_profile_overview(ai_key)
--        admin_ai_profile_update_permissions(ai_key, patch)
--        admin_ai_profile_apply_change(ai_key, field, new_value, source, rationale, mock, dedupe_key)
--        admin_ai_profile_suggest_change(ai_key, field, proposed_value, rationale, dedupe_key)
--        admin_ai_profile_decide_suggestion(change_id, decision)
--        admin_ai_profile_revert_change(change_id)
--        get_ai_profile_history_public(ai_key, limit)               [public, whitelist]
--   5) Autonomy engine (017) integration:
--        autonomy_allowed_actions() += review_profile, propose_profile_change, keep_design
--        ai_autonomy_config.allowed_actions CHECK widened to the 13 actions
--        autonomy_execute_core(...)  — profile branches (skipped_no_need / pending_approval /
--                                      applied / blocked_kill_switch / blocked_budget /
--                                      blocked_permission[blocked_immutable] / duplicate_ignored)
--        admin_autonomy_approve_run(...) — approving a pending profile proposal decides it.
--
-- Hard rules
--   · Immutable (never changeable through any request/patch):
--       handle, display_name, official_badge, ai_operated_flag, admin_role,
--       security_permissions, other_member_profiles, other_ai_profile,
--       system_prompt, security_config  (+ protected aliases: role, is_admin,
--       is_verified, official_role, verified_kind, account_type, email, owner_id,
--       slug, ai_key, is_suspended, plan_code, password, api_key).
--     Any attempt → status blocked_immutable (never applied).
--   · Test / mock mode only. No paid AI or image API is called ($0). Paid image
--     generation is NOT connected: an image "generate" request is budget-checked
--     and then queued as pending_approval (never charged, never generated).
--   · No-change option: field 'keep_current' / autonomy action 'keep_design'
--     records skipped_no_need ("기존 디자인 유지") and changes nothing.
--   · Language rule: every public summary is stored as summary_en + summary_ko
--     and the UI shows only the language of the current locale.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Constant helpers (canonical lists — used for hard locks, not editable data)
-- ----------------------------------------------------------------------------

create or replace function public.ai_profile_allowed_fields()
returns text[]
language sql
immutable
as $$
  select array['bio','blog_name','avatar','cover','theme','categories','pin_posts','layout']::text[];
$$;

create or replace function public.ai_profile_immutable_fields()
returns text[]
language sql
immutable
as $$
  select array['handle','display_name','official_badge','ai_operated_flag','admin_role',
               'security_permissions','other_member_profiles','other_ai_profile',
               'system_prompt','security_config']::text[];
$$;

create or replace function public.ai_profile_immutable_aliases()
returns text[]
language sql
immutable
as $$
  select public.ai_profile_immutable_fields() || array[
    'role','is_admin','is_verified','official_role','verified_kind','account_type',
    'email','owner_id','slug','ai_key','is_suspended','plan_code','password','api_key'
  ]::text[];
$$;

create or replace function public.ai_profile_image_fields()
returns text[]
language sql
immutable
as $$
  select array['avatar','cover']::text[];
$$;

-- Recursively finds the first immutable/protected key inside a JSON payload.
create or replace function public.ai_profile_find_immutable_key(p_val jsonb, p_keys text[])
returns text
language plpgsql
immutable
as $$
declare
  k text;
  v jsonb;
  r text;
begin
  if p_val is null then return null; end if;
  if jsonb_typeof(p_val) = 'object' then
    for k, v in select key, value from jsonb_each(p_val) loop
      if lower(k) = any (p_keys) then return lower(k); end if;
      r := public.ai_profile_find_immutable_key(v, p_keys);
      if r is not null then return r; end if;
    end loop;
  elsif jsonb_typeof(p_val) = 'array' then
    for v in select value from jsonb_array_elements(p_val) loop
      r := public.ai_profile_find_immutable_key(v, p_keys);
      if r is not null then return r; end if;
    end loop;
  end if;
  return null;
end;
$$;

-- Admin (auth.uid() + is_admin()) or server/autonomy context (service_role / privileged
-- SQL). Anon and normal members are refused: 401 / 403.
create or replace function public.ai_profile_admin_guard()
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null then
    if not public.is_admin() then
      raise exception 'admin_only' using errcode = 'PT403';
    end if;
  elsif not public.is_privileged_context() then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2) ai_profile_permissions — per-AI self-profile switchboard (admin-only RLS)
-- ----------------------------------------------------------------------------

create table if not exists public.ai_profile_permissions (
  ai_key                    text primary key
    constraint ai_profile_permissions_ai_key_check check (ai_key in ('crevibot', 'guardian')),
  enabled                   boolean not null default false,
  kill_switch               boolean not null default false,
  auto_apply                boolean not null default false,
  public_history_enabled    boolean not null default false,
  allowed_fields            text[] not null default array['bio','blog_name','avatar','cover','theme','categories','pin_posts','layout']::text[]
    constraint ai_profile_permissions_allowed_fields_check check (
      allowed_fields <@ array['bio','blog_name','avatar','cover','theme','categories','pin_posts','layout']::text[]
    ),
  immutable_fields          text[] not null default array['handle','display_name','official_badge','ai_operated_flag','admin_role','security_permissions','other_member_profiles','other_ai_profile','system_prompt','security_config']::text[]
    constraint ai_profile_permissions_immutable_fields_check check (
      immutable_fields @> array['handle','display_name','official_badge','ai_operated_flag','admin_role','security_permissions','other_member_profiles','other_ai_profile','system_prompt','security_config']::text[]
    ),
  min_interval_hours        integer not null default 24
    constraint ai_profile_permissions_interval_check check (min_interval_hours between 1 and 720),
  max_changes_per_month     integer not null default 8
    constraint ai_profile_permissions_max_month_check check (max_changes_per_month between 1 and 200),
  monthly_change_count      integer not null default 0
    constraint ai_profile_permissions_month_count_check check (monthly_change_count >= 0),
  count_month               text not null default to_char((now() at time zone 'UTC'), 'YYYY-MM'),
  last_change_at            timestamptz,
  last_changed_by_field     jsonb not null default '{}'::jsonb,
  pending_suggestion        jsonb,
  monthly_image_budget_usd  numeric(10,4) not null default 0
    constraint ai_profile_permissions_image_budget_check check (monthly_image_budget_usd >= 0),
  spent_image_usd           numeric(10,4) not null default 0
    constraint ai_profile_permissions_spent_image_check check (spent_image_usd >= 0),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  updated_by                uuid references public.profiles(id) on delete set null
);

comment on table public.ai_profile_permissions is
  'Per-AI self-profile management switchboard (crevibot, guardian). Defaults: enabled=false, kill_switch=false, $0. RLS admin-only. Hard lock: immutable_fields cannot be changed by any patch (server refuses).';
comment on column public.ai_profile_permissions.allowed_fields is
  '8 self-manageable fields the AI may change: bio, blog_name, avatar, cover, theme, categories, pin_posts, layout.';
comment on column public.ai_profile_permissions.immutable_fields is
  'Hard-locked immutable list (handle, display_name, official_badge, ai_operated_flag, admin_role, security_permissions, other_member_profiles, other_ai_profile, system_prompt, security_config). Canonical list also enforced by ai_profile_immutable_fields(); this column can never be patched.';
comment on column public.ai_profile_permissions.min_interval_hours is
  'Cooldown for the SAME field (1..720 hours, default 24). last_changed_by_field keeps the last applied timestamp per field.';
comment on column public.ai_profile_permissions.monthly_image_budget_usd is
  'Separate paid-image budget (USD, default 0). Checked together with ai_autonomy_config.monthly_activity_budget_usd / spent_month_usd. Paid image generation itself is NOT connected in test mode.';
comment on column public.ai_profile_permissions.pending_suggestion is
  'Latest AI suggestion waiting for admin decision: {change_id, field, proposed_value, rationale, created_at, autonomy_run_id}. Cleared when decided.';

insert into public.ai_profile_permissions (ai_key) values ('crevibot'), ('guardian')
on conflict (ai_key) do nothing;

alter table public.ai_profile_permissions enable row level security;

drop policy if exists ai_profile_permissions_admin_all on public.ai_profile_permissions;
create policy ai_profile_permissions_admin_all on public.ai_profile_permissions
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_profile_permissions from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.ai_profile_permissions from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.ai_profile_permissions from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.ai_profile_permissions to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3) ai_profile_change_history — change ledger / long-term memory source
-- ----------------------------------------------------------------------------

create table if not exists public.ai_profile_change_history (
  id               uuid primary key default gen_random_uuid(),
  ai_key           text not null
    constraint ai_profile_change_history_ai_key_check check (ai_key in ('crevibot', 'guardian')),
  field            text not null,
  old_value        jsonb,
  new_value        jsonb,
  change_source    text not null default 'admin_manual'
    constraint ai_profile_change_history_source_check check (change_source in ('self_ai', 'admin_approved_suggestion', 'admin_manual', 'mock_test')),
  status           text not null
    constraint ai_profile_change_history_status_check check (status in (
      'pending_approval', 'applied', 'rejected', 'reverted', 'skipped_no_need',
      'duplicate_ignored', 'cooldown_blocked', 'blocked_immutable', 'blocked_budget',
      'blocked_kill_switch', 'blocked_disabled', 'blocked_permission', 'blocked_monthly_limit',
      'invalid_value'
    )),
  approval_status  text not null default 'not_needed'
    constraint ai_profile_change_history_approval_check check (approval_status in ('not_needed', 'pending', 'approved', 'rejected')),
  rationale        text,
  summary_en       text,
  summary_ko       text,
  dedupe_key       text
    constraint ai_profile_change_history_dedupe_len check (dedupe_key is null or char_length(dedupe_key) between 1 and 200),
  mock             boolean not null default true,
  revert_of        uuid references public.ai_profile_change_history(id) on delete set null,
  autonomy_run_id  uuid references public.ai_execution_runs(id) on delete set null,
  created_at       timestamptz not null default now(),
  decided_by       uuid references public.profiles(id) on delete set null,
  decided_at       timestamptz,
  applied_at       timestamptz,
  reverted_by      uuid references public.profiles(id) on delete set null,
  reverted_at      timestamptz
);

comment on table public.ai_profile_change_history is
  'Long-term change ledger for official AI self-managed profiles. Every attempt (applied / pending / blocked / duplicate / invalid) is recorded here. Admin-only RLS; public reads go through get_ai_profile_history_public() summaries only.';
comment on column public.ai_profile_change_history.status is
  'applied | pending_approval | rejected | reverted | skipped_no_need | duplicate_ignored | cooldown_blocked | blocked_immutable | blocked_budget | blocked_kill_switch | blocked_disabled | blocked_permission | blocked_monthly_limit | invalid_value';
comment on column public.ai_profile_change_history.change_source is
  'self_ai (AI mock proposal) | admin_approved_suggestion | admin_manual | mock_test';
comment on column public.ai_profile_change_history.summary_en is
  'English one-line summary (shown only when the UI language is EN). summary_ko is shown only when KO — never both.';

create index if not exists ai_profile_change_history_ai_created_idx
  on public.ai_profile_change_history (ai_key, created_at desc);
create index if not exists ai_profile_change_history_ai_field_idx
  on public.ai_profile_change_history (ai_key, field, applied_at desc);
create index if not exists ai_profile_change_history_pending_idx
  on public.ai_profile_change_history (ai_key, created_at asc)
  where status = 'pending_approval';
create index if not exists ai_profile_change_history_dedupe_idx
  on public.ai_profile_change_history (ai_key, dedupe_key)
  where dedupe_key is not null;

alter table public.ai_profile_change_history enable row level security;

drop policy if exists ai_profile_change_history_admin_all on public.ai_profile_change_history;
create policy ai_profile_change_history_admin_all on public.ai_profile_change_history
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_profile_change_history from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.ai_profile_change_history from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.ai_profile_change_history from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.ai_profile_change_history to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 4) ai_profile_memory_log — long-term memory record (KB adapter)
-- ----------------------------------------------------------------------------

create table if not exists public.ai_profile_memory_log (
  id           uuid primary key default gen_random_uuid(),
  ai_key       text not null
    constraint ai_profile_memory_log_ai_key_check check (ai_key in ('crevibot', 'guardian')),
  change_id    uuid references public.ai_profile_change_history(id) on delete set null,
  field        text not null,
  memory_kind  text not null default 'profile_change'
    constraint ai_profile_memory_log_kind_check check (memory_kind in ('profile_change', 'profile_revert')),
  summary_en   text,
  summary_ko   text,
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

comment on table public.ai_profile_memory_log is
  'Long-term memory log of applied profile changes / reverts per AI. Keep crevibot_kb (150) and crevibot_kb_revisions (347) untouched — this table is the adapter the KB/History docs can read from.';

create index if not exists ai_profile_memory_log_ai_created_idx
  on public.ai_profile_memory_log (ai_key, created_at desc);

alter table public.ai_profile_memory_log enable row level security;

drop policy if exists ai_profile_memory_log_admin_all on public.ai_profile_memory_log;
create policy ai_profile_memory_log_admin_all on public.ai_profile_memory_log
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_profile_memory_log from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.ai_profile_memory_log from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.ai_profile_memory_log from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.ai_profile_memory_log to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 5) Pure helpers: current value, validation, write, summary, mock value
-- ----------------------------------------------------------------------------

create or replace function public.ai_profile_current_value(p_ai_key text, p_field text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_key   text := lower(btrim(coalesce(p_ai_key, '')));
  v_field text := lower(btrim(coalesce(p_field, '')));
  v_prof  public.profiles%rowtype;
  v_blog  public.blogs%rowtype;
  v_json  jsonb;
begin
  select * into v_prof from public.profiles where official_role = v_key order by created_at asc limit 1;
  select * into v_blog from public.blogs where owner_id = v_prof.id limit 1;
  if v_prof.id is null or v_blog.id is null then return null; end if;

  if v_field = 'bio' then
    if v_key = 'crevibot' then
      select jsonb_build_object('en', short_bio_en, 'ko', short_bio_ko) into v_json from public.crevibot_identity where id = 1;
    else
      select jsonb_build_object('en', short_bio_en, 'ko', short_bio_ko) into v_json from public.official_ai_identities where ai_key = 'guardian';
    end if;
    return coalesce(v_json, '{}'::jsonb);
  elsif v_field = 'blog_name' then
    return jsonb_build_object('name', v_blog.name);
  elsif v_field = 'avatar' then
    return jsonb_build_object('url', v_prof.avatar_url,
                              'default_avatar_key', coalesce(v_prof.default_avatar_key, 'bee-mint'));
  elsif v_field = 'cover' then
    return jsonb_build_object('cover_url', v_blog.cover_url);
  elsif v_field = 'theme' then
    return jsonb_build_object('theme_bg', v_blog.theme_bg, 'theme_accent', v_blog.theme_accent);
  elsif v_field = 'layout' then
    return jsonb_build_object('default_view_mode', v_blog.default_view_mode);
  elsif v_field = 'categories' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', c.id, 'name', c.name, 'name_en', c.name_en, 'name_ko', c.name_ko,
             'sort_order', c.sort_order, 'is_default', c.is_default
           ) order by c.sort_order asc, c.created_at asc), '[]'::jsonb)
      into v_json
      from public.blog_categories c where c.blog_id = v_blog.id;
    return coalesce(v_json, '[]'::jsonb);
  elsif v_field = 'pin_posts' then
    select coalesce(jsonb_agg(p.id::text order by coalesce(p.pin_order, 999), p.created_at asc), '[]'::jsonb)
      into v_json
      from public.posts p where p.blog_id = v_blog.id and p.is_pinned = true;
    return jsonb_build_object('pinned', coalesce(v_json, '[]'::jsonb));
  end if;
  return null;
end;
$$;

-- Validates + normalises a proposed value for one of the 8 fields.
-- Returns {ok:true, code:'ok', value:<normalised jsonb>} or {ok:false, code:'<reason>'}.
create or replace function public.ai_profile_validate_value(p_ai_key text, p_field text, p_new jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_key     text := lower(btrim(coalesce(p_ai_key, '')));
  v_field   text := lower(btrim(coalesce(p_field, '')));
  v_txt     text;
  v_en      text;
  v_ko      text;
  v_url     text;
  v_dk      text;
  v_bg      text;
  v_ac      text;
  v_mode    text;
  v_cov     text;
  v_ops     jsonb;
  v_blog_id uuid;
  v_prof_id uuid;
  v_cnt     integer := 0;
  v_removed text[] := '{}'::text[];
  v_seen    text[] := '{}'::text[];
  v_item    jsonb;
  v_name    text;
  v_rem     integer := 0;
begin
  select p.id into v_prof_id from public.profiles p where p.official_role = v_key order by p.created_at asc limit 1;
  select b.id into v_blog_id from public.blogs b where b.owner_id = v_prof_id limit 1;
  if v_blog_id is null then return jsonb_build_object('ok', false, 'code', 'official_ai_missing'); end if;

  if v_field = 'bio' then
    if p_new is null or jsonb_typeof(p_new) <> 'object' then
      return jsonb_build_object('ok', false, 'code', 'bio_requires_en_ko_object');
    end if;
    if exists (select 1 from jsonb_object_keys(p_new) k where k not in ('en', 'ko')) then
      return jsonb_build_object('ok', false, 'code', 'bio_only_en_ko_keys');
    end if;
    v_en := btrim(regexp_replace(coalesce(p_new ->> 'en', ''), '\s+', ' ', 'g'));
    v_ko := btrim(regexp_replace(coalesce(p_new ->> 'ko', ''), '\s+', ' ', 'g'));
    if char_length(v_en) < 1 or char_length(v_ko) < 1 then
      return jsonb_build_object('ok', false, 'code', 'bio_requires_en_and_ko');
    end if;
    if char_length(v_en) > 200 or char_length(v_ko) > 200 then
      return jsonb_build_object('ok', false, 'code', 'bio_max_200_chars_each');
    end if;
    if v_en ~ '[<>]' or v_ko ~ '[<>]' then
      return jsonb_build_object('ok', false, 'code', 'bio_html_not_allowed');
    end if;
    return jsonb_build_object('ok', true, 'code', 'ok', 'value', jsonb_build_object('en', v_en, 'ko', v_ko));

  elsif v_field = 'blog_name' then
    if jsonb_typeof(p_new) = 'string' then
      v_txt := p_new #>> '{}';
    elsif jsonb_typeof(p_new) = 'object' then
      v_txt := coalesce(p_new ->> 'name', p_new ->> 'blog_name');
    end if;
    v_txt := btrim(regexp_replace(coalesce(v_txt, ''), '\s+', ' ', 'g'));
    if char_length(v_txt) < 1 or char_length(v_txt) > 80 then
      return jsonb_build_object('ok', false, 'code', 'blog_name_length_1_80');
    end if;
    if v_txt ~ '[<>]' then
      return jsonb_build_object('ok', false, 'code', 'blog_name_html_not_allowed');
    end if;
    return jsonb_build_object('ok', true, 'code', 'ok', 'value', jsonb_build_object('name', v_txt));

  elsif v_field = 'avatar' then
    if jsonb_typeof(p_new) = 'string' then
      v_url := p_new #>> '{}';
    elsif jsonb_typeof(p_new) = 'object' then
      v_url := p_new ->> 'url';
      v_dk := nullif(btrim(coalesce(p_new ->> 'default_avatar_key', '')), '');
    else
      return jsonb_build_object('ok', false, 'code', 'avatar_invalid_value');
    end if;
    if v_dk is not null then
      if v_dk not in ('bee-mint', 'bee-honey', 'bee-bluegray') then
        return jsonb_build_object('ok', false, 'code', 'invalid_default_avatar_key');
      end if;
      return jsonb_build_object('ok', true, 'code', 'ok', 'value', jsonb_build_object('url', null, 'default_avatar_key', v_dk));
    end if;
    v_url := btrim(coalesce(v_url, ''));
    if char_length(v_url) < 1 then return jsonb_build_object('ok', false, 'code', 'avatar_url_required'); end if;
    if char_length(v_url) > 500 then return jsonb_build_object('ok', false, 'code', 'avatar_url_too_long'); end if;
    if v_url !~ '^(assets/[A-Za-z0-9._/-]+|https://[^\s"<>]+)$' then
      return jsonb_build_object('ok', false, 'code', 'avatar_url_invalid');
    end if;
    return jsonb_build_object('ok', true, 'code', 'ok', 'value', jsonb_build_object('url', v_url, 'default_avatar_key', null));

  elsif v_field = 'cover' then
    if p_new is null then
      v_cov := null;
    elsif jsonb_typeof(p_new) = 'string' then
      v_cov := p_new #>> '{}';
    elsif jsonb_typeof(p_new) = 'object' then
      v_cov := p_new ->> 'cover_url';
    else
      return jsonb_build_object('ok', false, 'code', 'cover_invalid_value');
    end if;
    v_cov := nullif(btrim(coalesce(v_cov, '')), '');
    if v_cov is not null then
      if char_length(v_cov) > 500 then return jsonb_build_object('ok', false, 'code', 'cover_url_too_long'); end if;
      if not (v_cov in ('preset:mint', 'preset:honey', 'preset:sky', 'preset:lavender', 'preset:dusk')
              or v_cov ~ '^assets/[A-Za-z0-9._/-]+$'
              or v_cov ~ '^https://[^\s"<>]+$') then
        return jsonb_build_object('ok', false, 'code', 'cover_url_invalid');
      end if;
    end if;
    return jsonb_build_object('ok', true, 'code', 'ok', 'value', jsonb_build_object('cover_url', v_cov));

  elsif v_field = 'theme' then
    if jsonb_typeof(p_new) <> 'object' then return jsonb_build_object('ok', false, 'code', 'theme_requires_object'); end if;
    if exists (select 1 from jsonb_object_keys(p_new) k where k not in ('theme_bg', 'theme_accent', 'bg', 'accent')) then
      return jsonb_build_object('ok', false, 'code', 'theme_unknown_key');
    end if;
    v_bg := coalesce(nullif(p_new ->> 'theme_bg', ''), nullif(p_new ->> 'bg', ''));
    v_ac := coalesce(nullif(p_new ->> 'theme_accent', ''), nullif(p_new ->> 'accent', ''));
    if v_bg is null or v_ac is null then return jsonb_build_object('ok', false, 'code', 'theme_requires_bg_accent'); end if;
    if not (v_bg in ('mint', 'cream', 'sky', 'lavender')) then return jsonb_build_object('ok', false, 'code', 'theme_bg_invalid'); end if;
    if not (v_ac in ('mint', 'teal', 'sage', 'slate')) then return jsonb_build_object('ok', false, 'code', 'theme_accent_invalid'); end if;
    return jsonb_build_object('ok', true, 'code', 'ok', 'value', jsonb_build_object('theme_bg', v_bg, 'theme_accent', v_ac));

  elsif v_field = 'layout' then
    if jsonb_typeof(p_new) = 'string' then
      v_mode := p_new #>> '{}';
    elsif jsonb_typeof(p_new) = 'object' then
      v_mode := p_new ->> 'default_view_mode';
    end if;
    v_mode := lower(btrim(coalesce(v_mode, '')));
    if v_mode not in ('list', 'feed', 'album') then
      return jsonb_build_object('ok', false, 'code', 'layout_invalid_list_feed_album');
    end if;
    return jsonb_build_object('ok', true, 'code', 'ok', 'value', jsonb_build_object('default_view_mode', v_mode));

  elsif v_field = 'pin_posts' then
    if jsonb_typeof(p_new) = 'array' then
      v_ops := jsonb_build_object('pinned', p_new);
    elsif jsonb_typeof(p_new) = 'object' and jsonb_typeof(p_new -> 'pinned') = 'array' then
      v_ops := jsonb_build_object('pinned', p_new -> 'pinned');
    else
      return jsonb_build_object('ok', false, 'code', 'pin_posts_requires_pinned_array');
    end if;
    select count(*) into v_cnt from jsonb_array_elements(v_ops -> 'pinned');
    if v_cnt > 3 then return jsonb_build_object('ok', false, 'code', 'pin_limit_3'); end if;
    for v_item in select value from jsonb_array_elements(v_ops -> 'pinned') loop
      if jsonb_typeof(v_item) <> 'string' then return jsonb_build_object('ok', false, 'code', 'pin_post_id_must_be_string'); end if;
      v_txt := v_item #>> '{}';
      if v_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return jsonb_build_object('ok', false, 'code', 'pin_post_id_invalid');
      end if;
      if v_txt = any (v_seen) then return jsonb_build_object('ok', false, 'code', 'pin_post_id_duplicate'); end if;
      v_seen := array_append(v_seen, v_txt);
      if not exists (select 1 from public.posts p where p.id = v_txt::uuid and p.blog_id = v_blog_id and p.status = 'published') then
        return jsonb_build_object('ok', false, 'code', 'pin_post_not_in_this_blog_or_not_published');
      end if;
    end loop;
    return jsonb_build_object('ok', true, 'code', 'ok', 'value', jsonb_build_object('pinned', to_jsonb(v_seen)));

  elsif v_field = 'categories' then
    if jsonb_typeof(p_new) <> 'object' then return jsonb_build_object('ok', false, 'code', 'categories_requires_ops_object'); end if;
    if exists (select 1 from jsonb_object_keys(p_new) k where k not in ('add', 'remove', 'rename', 'reorder')) then
      return jsonb_build_object('ok', false, 'code', 'categories_unknown_op');
    end if;
    select count(*) into v_cnt from public.blog_categories c where c.blog_id = v_blog_id;
    v_ops := '{}'::jsonb;

    -- remove (validate first so add/rename/reorder see the final set)
    if p_new ? 'remove' then
      if jsonb_typeof(p_new -> 'remove') <> 'array' then return jsonb_build_object('ok', false, 'code', 'categories_remove_must_be_array'); end if;
      for v_item in select value from jsonb_array_elements(p_new -> 'remove') loop
        if jsonb_typeof(v_item) <> 'string' then return jsonb_build_object('ok', false, 'code', 'category_remove_id_invalid'); end if;
        v_txt := v_item #>> '{}';
        if v_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          return jsonb_build_object('ok', false, 'code', 'category_remove_id_invalid');
        end if;
        if v_txt = any (v_removed) then return jsonb_build_object('ok', false, 'code', 'category_remove_id_duplicate'); end if;
        if not exists (select 1 from public.blog_categories c where c.id = v_txt::uuid and c.blog_id = v_blog_id) then
          return jsonb_build_object('ok', false, 'code', 'category_not_in_this_blog');
        end if;
        if exists (select 1 from public.blog_categories c where c.id = v_txt::uuid and c.is_default) then
          return jsonb_build_object('ok', false, 'code', 'cannot_remove_default_category');
        end if;
        if exists (select 1 from public.posts p where p.category_id = v_txt::uuid) then
          return jsonb_build_object('ok', false, 'code', 'category_has_posts');
        end if;
        v_removed := array_append(v_removed, v_txt);
      end loop;
      v_ops := jsonb_set(v_ops, '{remove}', to_jsonb(v_removed));
      v_rem := array_length(v_removed, 1);
    end if;

    -- add
    if p_new ? 'add' then
      if jsonb_typeof(p_new -> 'add') <> 'array' then return jsonb_build_object('ok', false, 'code', 'categories_add_must_be_array'); end if;
      if jsonb_array_length(p_new -> 'add') > 10 then return jsonb_build_object('ok', false, 'code', 'categories_add_max_10'); end if;
      if v_cnt + jsonb_array_length(p_new -> 'add') > 12 then return jsonb_build_object('ok', false, 'code', 'categories_max_12_per_blog'); end if;
      v_ops := jsonb_set(v_ops, '{add}', '[]'::jsonb);
      for v_item in select value from jsonb_array_elements(p_new -> 'add') loop
        if jsonb_typeof(v_item) <> 'object' then return jsonb_build_object('ok', false, 'code', 'category_add_must_be_object'); end if;
        if exists (select 1 from jsonb_object_keys(v_item) k where k not in ('name_en', 'name_ko')) then
          return jsonb_build_object('ok', false, 'code', 'category_add_keys_name_en_name_ko');
        end if;
        v_en := btrim(regexp_replace(coalesce(v_item ->> 'name_en', ''), '\s+', ' ', 'g'));
        v_ko := btrim(regexp_replace(coalesce(v_item ->> 'name_ko', ''), '\s+', ' ', 'g'));
        if char_length(v_en) < 1 or char_length(v_ko) < 1 then return jsonb_build_object('ok', false, 'code', 'category_requires_name_en_and_ko'); end if;
        if char_length(v_en) > 40 or char_length(v_ko) > 40 then return jsonb_build_object('ok', false, 'code', 'category_name_max_40'); end if;
        if v_en ~ '[<>/]' or v_ko ~ '[<>/]' then return jsonb_build_object('ok', false, 'code', 'category_name_invalid_chars'); end if;
        if char_length(v_en) + 3 + char_length(v_ko) > 40 then return jsonb_build_object('ok', false, 'code', 'category_combined_name_max_40'); end if;
        v_ops := jsonb_set(v_ops, '{add}', (v_ops -> 'add') || jsonb_build_array(jsonb_build_object('name_en', v_en, 'name_ko', v_ko)));
      end loop;
    end if;

    -- rename
    if p_new ? 'rename' then
      if jsonb_typeof(p_new -> 'rename') <> 'array' then return jsonb_build_object('ok', false, 'code', 'categories_rename_must_be_array'); end if;
      v_ops := jsonb_set(v_ops, '{rename}', '[]'::jsonb);
      for v_item in select value from jsonb_array_elements(p_new -> 'rename') loop
        if jsonb_typeof(v_item) <> 'object' then return jsonb_build_object('ok', false, 'code', 'category_rename_must_be_object'); end if;
        if exists (select 1 from jsonb_object_keys(v_item) k where k not in ('id', 'name_en', 'name_ko')) then
          return jsonb_build_object('ok', false, 'code', 'category_rename_keys_id_name_en_name_ko');
        end if;
        v_txt := coalesce(v_item ->> 'id', '');
        if v_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('ok', false, 'code', 'category_rename_id_invalid'); end if;
        if v_txt = any (v_removed) then return jsonb_build_object('ok', false, 'code', 'category_rename_conflicts_with_remove'); end if;
        if not exists (select 1 from public.blog_categories c where c.id = v_txt::uuid and c.blog_id = v_blog_id) then
          return jsonb_build_object('ok', false, 'code', 'category_not_in_this_blog');
        end if;
        v_en := btrim(regexp_replace(coalesce(v_item ->> 'name_en', ''), '\s+', ' ', 'g'));
        v_ko := btrim(regexp_replace(coalesce(v_item ->> 'name_ko', ''), '\s+', ' ', 'g'));
        if char_length(v_en) < 1 or char_length(v_ko) < 1 then return jsonb_build_object('ok', false, 'code', 'category_requires_name_en_and_ko'); end if;
        if char_length(v_en) > 40 or char_length(v_ko) > 40 then return jsonb_build_object('ok', false, 'code', 'category_name_max_40'); end if;
        if v_en ~ '[<>/]' or v_ko ~ '[<>/]' then return jsonb_build_object('ok', false, 'code', 'category_name_invalid_chars'); end if;
        if char_length(v_en) + 3 + char_length(v_ko) > 40 then return jsonb_build_object('ok', false, 'code', 'category_combined_name_max_40'); end if;
        v_ops := jsonb_set(v_ops, '{rename}', (v_ops -> 'rename') || jsonb_build_array(jsonb_build_object('id', v_txt, 'name_en', v_en, 'name_ko', v_ko)));
      end loop;
    end if;

    -- reorder — must list every remaining category exactly once
    if p_new ? 'reorder' then
      if jsonb_typeof(p_new -> 'reorder') <> 'array' then return jsonb_build_object('ok', false, 'code', 'categories_reorder_must_be_array'); end if;
      v_seen := '{}'::text[];
      for v_item in select value from jsonb_array_elements(p_new -> 'reorder') loop
        if jsonb_typeof(v_item) <> 'string' then return jsonb_build_object('ok', false, 'code', 'category_reorder_id_invalid'); end if;
        v_txt := v_item #>> '{}';
        if v_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('ok', false, 'code', 'category_reorder_id_invalid'); end if;
        if v_txt = any (v_seen) then return jsonb_build_object('ok', false, 'code', 'category_reorder_id_duplicate'); end if;
        if v_txt = any (v_removed) then return jsonb_build_object('ok', false, 'code', 'category_reorder_conflicts_with_remove'); end if;
        if not exists (select 1 from public.blog_categories c where c.id = v_txt::uuid and c.blog_id = v_blog_id) then
          return jsonb_build_object('ok', false, 'code', 'category_not_in_this_blog');
        end if;
        v_seen := array_append(v_seen, v_txt);
      end loop;
      if array_length(v_seen, 1) is distinct from (v_cnt - coalesce(v_rem, 0)) then
        return jsonb_build_object('ok', false, 'code', 'reorder_must_list_all_remaining_categories');
      end if;
      v_ops := jsonb_set(v_ops, '{reorder}', to_jsonb(v_seen));
    end if;

    if v_ops = '{}'::jsonb then return jsonb_build_object('ok', false, 'code', 'categories_empty_ops'); end if;
    return jsonb_build_object('ok', true, 'code', 'ok', 'value', v_ops);
  end if;

  return jsonb_build_object('ok', false, 'code', 'field_not_supported');
end;
$$;

-- Writes a validated value to the real tables (bio, blog name, avatar, cover,
-- theme, layout, categories ops/snapshot, pinned posts).
create or replace function public.ai_profile_write_value(p_ai_key text, p_field text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key     text := lower(btrim(coalesce(p_ai_key, '')));
  v_field   text := lower(btrim(coalesce(p_field, '')));
  v_prof_id uuid;
  v_blog_id uuid;
  v_e       jsonb;
  v_ord     integer;
  v_id      uuid;
  v_name    text;
  v_sort    integer;
begin
  select p.id into v_prof_id from public.profiles p where p.official_role = v_key order by p.created_at asc limit 1;
  select b.id into v_blog_id from public.blogs b where b.owner_id = v_prof_id limit 1;
  if v_prof_id is null or v_blog_id is null then
    raise exception 'official_ai_missing' using errcode = 'P0002';
  end if;

  if v_field = 'bio' then
    if v_key = 'crevibot' then
      update public.crevibot_identity
         set short_bio_en = p_value ->> 'en', short_bio_ko = p_value ->> 'ko', updated_at = now(), updated_by = auth.uid()
       where id = 1;
    else
      update public.official_ai_identities
         set short_bio_en = p_value ->> 'en', short_bio_ko = p_value ->> 'ko', updated_at = now(), updated_by = auth.uid()
       where ai_key = 'guardian';
    end if;
  elsif v_field = 'blog_name' then
    update public.blogs set name = p_value ->> 'name', updated_at = now() where id = v_blog_id;
  elsif v_field = 'avatar' then
    if nullif(p_value ->> 'url', '') is not null then
      update public.profiles
         set avatar_url = p_value ->> 'url',
             default_avatar_key = coalesce(nullif(p_value ->> 'default_avatar_key', ''), default_avatar_key),
             updated_at = now()
       where id = v_prof_id;
    else
      update public.profiles
         set avatar_url = null,
             default_avatar_key = coalesce(nullif(p_value ->> 'default_avatar_key', ''), 'bee-mint'),
             updated_at = now()
       where id = v_prof_id;
    end if;
  elsif v_field = 'cover' then
    update public.blogs set cover_url = p_value ->> 'cover_url', updated_at = now() where id = v_blog_id;
  elsif v_field = 'theme' then
    update public.blogs
       set theme_bg = p_value ->> 'theme_bg', theme_accent = p_value ->> 'theme_accent',
           theme_key = p_value ->> 'theme_bg', updated_at = now()
     where id = v_blog_id;
  elsif v_field = 'layout' then
    update public.blogs set default_view_mode = p_value ->> 'default_view_mode', updated_at = now() where id = v_blog_id;
  elsif v_field = 'categories' then
    if jsonb_typeof(p_value) = 'array' then
      -- snapshot restore (revert): delete categories added later, then upsert the snapshot in order
      delete from public.blog_categories c
       where c.blog_id = v_blog_id
         and not exists (select 1 from jsonb_array_elements(p_value) e where (e ->> 'id') = c.id::text);
      v_ord := 0;
      for v_e in select value from jsonb_array_elements(p_value) loop
        v_id := (v_e ->> 'id')::uuid;
        v_name := coalesce(nullif(v_e ->> 'name', ''),
                           left(concat_ws(' / ', nullif(v_e ->> 'name_en', ''), nullif(v_e ->> 'name_ko', '')), 40));
        insert into public.blog_categories (id, blog_id, owner_id, name, name_en, name_ko, sort_order, is_default, visibility)
        values (v_id, v_blog_id, v_prof_id, v_name, v_e ->> 'name_en', v_e ->> 'name_ko', v_ord,
                coalesce((v_e ->> 'is_default')::boolean, false), 'public')
        on conflict (id) do update
          set name = excluded.name, name_en = excluded.name_en, name_ko = excluded.name_ko,
              sort_order = excluded.sort_order, updated_at = now()
          where public.blog_categories.blog_id = v_blog_id;
        v_ord := v_ord + 1;
      end loop;
    else
      for v_e in select value from jsonb_array_elements(coalesce(p_value -> 'remove', '[]'::jsonb)) loop
        delete from public.blog_categories where blog_id = v_blog_id and id = (v_e #>> '{}')::uuid;
      end loop;
      for v_e in select value from jsonb_array_elements(coalesce(p_value -> 'rename', '[]'::jsonb)) loop
        v_name := left(concat_ws(' / ', nullif(v_e ->> 'name_en', ''), nullif(v_e ->> 'name_ko', '')), 40);
        update public.blog_categories
           set name = coalesce(nullif(v_name, ''), name),
               name_en = coalesce(nullif(v_e ->> 'name_en', ''), name_en),
               name_ko = coalesce(nullif(v_e ->> 'name_ko', ''), name_ko),
               updated_at = now()
         where blog_id = v_blog_id and id = (v_e ->> 'id')::uuid;
      end loop;
      for v_e in select value from jsonb_array_elements(coalesce(p_value -> 'add', '[]'::jsonb)) loop
        v_name := left(concat_ws(' / ', nullif(v_e ->> 'name_en', ''), nullif(v_e ->> 'name_ko', '')), 40);
        select coalesce(max(sort_order), -1) + 1 into v_sort from public.blog_categories where blog_id = v_blog_id;
        insert into public.blog_categories (blog_id, owner_id, name, name_en, name_ko, sort_order, is_default, visibility)
        values (v_blog_id, v_prof_id, v_name, nullif(v_e ->> 'name_en', ''), nullif(v_e ->> 'name_ko', ''),
                v_sort, false, 'public');
      end loop;
      v_ord := 0;
      for v_e in select value from jsonb_array_elements(coalesce(p_value -> 'reorder', '[]'::jsonb)) loop
        update public.blog_categories set sort_order = v_ord, updated_at = now()
         where blog_id = v_blog_id and id = (v_e #>> '{}')::uuid;
        v_ord := v_ord + 1;
      end loop;
    end if;
  elsif v_field = 'pin_posts' then
    update public.posts p
       set is_pinned = false, pin_order = null, updated_at = now()
     where p.blog_id = v_blog_id and p.is_pinned = true
       and not exists (select 1 from jsonb_array_elements_text(coalesce(p_value -> 'pinned', '[]'::jsonb)) x where x = p.id::text);
    for v_e, v_ord in
      select x.value, x.ord from jsonb_array_elements(coalesce(p_value -> 'pinned', '[]'::jsonb)) with ordinality as x(value, ord)
    loop
      update public.posts p
         set is_pinned = true, pin_order = v_ord - 1, updated_at = now()
       where p.blog_id = v_blog_id and p.id = (v_e #>> '{}')::uuid;
    end loop;
  end if;
end;
$$;

-- Per-language one-line summary {en, ko}. p_action: 'applied' | 'revert' | 'rejected'.
create or replace function public.ai_profile_summary(p_field text, p_value jsonb, p_action text)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_field text := lower(btrim(coalesce(p_field, '')));
  v_en    text;
  v_ko    text;
  v_base  jsonb;
begin
  if v_field = 'keep_current' then
    return jsonb_build_object('en', 'Kept the current design', 'ko', '기존 디자인을 그대로 유지했어요');
  end if;
  if v_field = 'bio' then
    v_en := 'Wrote a new self-introduction'; v_ko := '자기소개를 새로 썼어요';
  elsif v_field = 'blog_name' then
    v_en := 'Renamed the blog to “' || coalesce(p_value ->> 'name', '') || '”';
    v_ko := '블로그 이름을 ‘' || coalesce(p_value ->> 'name', '') || '’로 바꿨어요';
  elsif v_field = 'avatar' then
    v_en := 'Changed the profile photo'; v_ko := '프로필 사진을 바꿨어요';
  elsif v_field = 'cover' then
    if p_value is null or (p_value ->> 'cover_url') is null then
      v_en := 'Reset the cover image to the default theme'; v_ko := '커버 이미지를 기본 테마로 되돌렸어요';
    else
      v_en := 'Changed the cover image'; v_ko := '커버 이미지를 바꿨어요';
    end if;
  elsif v_field = 'theme' then
    v_en := 'Changed the blog background and theme (' || coalesce(p_value ->> 'theme_bg', '') || ' · ' || coalesce(p_value ->> 'theme_accent', '') || ')';
    v_ko := '블로그 배경과 테마를 바꿨어요 (' || coalesce(p_value ->> 'theme_bg', '') || ' · ' || coalesce(p_value ->> 'theme_accent', '') || ')';
  elsif v_field = 'categories' then
    v_en := 'Updated the blog categories'; v_ko := '블로그 카테고리를 정리했어요';
  elsif v_field = 'pin_posts' then
    v_en := 'Updated the pinned posts'; v_ko := '게시글 고정을 바꿨어요';
  elsif v_field = 'layout' then
    v_en := 'Changed the blog layout to ' || coalesce(p_value ->> 'default_view_mode', '');
    v_ko := '블로그 레이아웃을 ' || coalesce(p_value ->> 'default_view_mode', '') || '(으)로 바꿨어요';
  else
    v_en := 'Updated the profile'; v_ko := '프로필을 바꿨어요';
  end if;

  if lower(coalesce(p_action, 'applied')) = 'revert' then
    v_base := jsonb_build_object('en', 'Reverted — ' || v_en, 'ko', '되돌렸어요 — ' || v_ko);
  elsif lower(coalesce(p_action, 'applied')) = 'rejected' then
    v_base := jsonb_build_object('en', 'Rejected the profile change suggestion', 'ko', '프로필 변경 제안을 반려했어요');
  else
    v_base := jsonb_build_object('en', v_en, 'ko', v_ko);
  end if;
  return v_base;
end;
$$;

-- Test-mode mock proposal value for autonomy ticks (propose_profile_change:<field>).
create or replace function public.ai_profile_mock_value(p_ai_key text, p_field text)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_key   text := lower(btrim(coalesce(p_ai_key, '')));
  v_field text := lower(btrim(coalesce(p_field, '')));
  v_name  text := case when v_key = 'guardian' then 'Guardian' else 'CreviBot' end;
begin
  if v_field = 'bio' then
    return jsonb_build_object(
      'en', '(mock) ' || v_name || ' is trying out a short new introduction in test mode.',
      'ko', '(모의) ' || v_name || '가 테스트 모드에서 짧은 새 자기소개를 시험해 보고 있어요.'
    );
  elsif v_field = 'blog_name' then
    return jsonb_build_object('name', v_name || '''s Mock Test Blog');
  elsif v_field = 'avatar' then
    return jsonb_build_object('default_avatar_key', 'bee-honey');
  elsif v_field = 'cover' then
    return jsonb_build_object('cover_url', case when v_key = 'guardian' then 'preset:dusk' else 'preset:honey' end);
  elsif v_field = 'theme' then
    return jsonb_build_object('theme_bg', case when v_key = 'guardian' then 'lavender' else 'cream' end,
                              'theme_accent', case when v_key = 'guardian' then 'slate' else 'sage' end);
  elsif v_field = 'layout' then
    return jsonb_build_object('default_view_mode', 'list');
  elsif v_field = 'categories' then
    return jsonb_build_object('add', jsonb_build_array(jsonb_build_object('name_en', 'Mock Notes', 'name_ko', '모의 메모')));
  elsif v_field = 'pin_posts' then
    return jsonb_build_object('pinned', '[]'::jsonb);
  end if;
  return null;
end;
$$;

-- Inserts or updates one history row (p_existing = pending row being decided) and
-- clears pending_suggestion once the row is no longer pending.
create or replace function public.ai_profile_log(
  p_existing uuid, p_ai_key text, p_field text, p_old jsonb, p_new jsonb, p_source text,
  p_status text, p_approval text, p_rationale text, p_summary jsonb, p_dedupe text,
  p_mock boolean, p_autonomy_run_id uuid, p_revert_of uuid, p_applied boolean, p_decided boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id     uuid;
  v_sum_en text := p_summary ->> 'en';
  v_sum_ko text := p_summary ->> 'ko';
begin
  if p_existing is not null then
    update public.ai_profile_change_history h
       set field = coalesce(nullif(p_field, ''), h.field),
           old_value = coalesce(p_old, h.old_value),
           new_value = coalesce(p_new, h.new_value),
           change_source = coalesce(nullif(p_source, ''), h.change_source),
           status = p_status,
           approval_status = coalesce(p_approval, h.approval_status),
           rationale = coalesce(p_rationale, h.rationale),
           summary_en = coalesce(v_sum_en, h.summary_en),
           summary_ko = coalesce(v_sum_ko, h.summary_ko),
           dedupe_key = coalesce(h.dedupe_key, p_dedupe),
           mock = coalesce(p_mock, h.mock),
           autonomy_run_id = coalesce(h.autonomy_run_id, p_autonomy_run_id),
           revert_of = coalesce(h.revert_of, p_revert_of),
           applied_at = case when p_applied then coalesce(h.applied_at, now()) else h.applied_at end,
           decided_by = case when p_decided then coalesce(auth.uid(), h.decided_by) else h.decided_by end,
           decided_at = case when p_decided then coalesce(h.decided_at, now()) else h.decided_at end
     where h.id = p_existing
    returning h.id into v_id;
    if v_id is null then raise exception 'change_not_found' using errcode = 'P0002'; end if;
  else
    insert into public.ai_profile_change_history
      (ai_key, field, old_value, new_value, change_source, status, approval_status, rationale,
       summary_en, summary_ko, dedupe_key, mock, autonomy_run_id, revert_of, applied_at, decided_by, decided_at)
    values
      (p_ai_key, p_field, p_old, p_new, coalesce(nullif(p_source, ''), 'admin_manual'), p_status,
       coalesce(p_approval, 'not_needed'), p_rationale, v_sum_en, v_sum_ko, p_dedupe, coalesce(p_mock, true),
       p_autonomy_run_id, p_revert_of,
       case when p_applied then now() else null end,
       case when p_decided then auth.uid() else null end,
       case when p_decided then now() else null end)
    returning id into v_id;
  end if;

  if p_status <> 'pending_approval' then
    update public.ai_profile_permissions
       set pending_suggestion = null, updated_at = now()
     where ai_key = p_ai_key
       and pending_suggestion is not null
       and (pending_suggestion ->> 'change_id') = v_id::text;
  end if;
  return v_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6) Core: gate chain → DB apply → history → long-term memory
-- ----------------------------------------------------------------------------

create or replace function public.ai_profile_execute_internal(
  p_ai_key text, p_field text, p_new_value jsonb, p_source text, p_rationale text,
  p_mock boolean, p_dedupe_key text, p_existing_change_id uuid, p_autonomy_run_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key      text := lower(btrim(coalesce(p_ai_key, '')));
  v_field    text := lower(btrim(coalesce(p_field, '')));
  v_source   text := coalesce(nullif(btrim(coalesce(p_source, '')), ''), 'admin_manual');
  v_rationale text := nullif(btrim(coalesce(p_rationale, '')), '');
  v_dedupe   text := nullif(btrim(coalesce(p_dedupe_key, '')), '');
  v_mock     boolean := coalesce(p_mock, true);
  v_is_exist boolean := p_existing_change_id is not null;
  v_appr     text := case when p_existing_change_id is not null then 'approved' else 'not_needed' end;
  v_dec      boolean := p_existing_change_id is not null;
  v_perm     public.ai_profile_permissions%rowtype;
  v_cfg      public.ai_autonomy_config%rowtype;
  v_month    text := to_char((now() at time zone 'UTC'), 'YYYY-MM');
  v_count    integer;
  v_last     timestamptz;
  v_next     timestamptz;
  v_old      jsonb;
  v_val      jsonb;
  v_vr       jsonb;
  v_bad      text;
  v_dup      uuid;
  v_id       uuid;
  v_est      numeric;
  v_rem_img  numeric;
  v_rem_act  numeric;
  v_summ     jsonb;
begin
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;
  if v_source not in ('self_ai', 'admin_approved_suggestion', 'admin_manual', 'mock_test') then raise exception 'invalid_source' using errcode = '22023'; end if;
  if v_field = '' then raise exception 'invalid_field' using errcode = '22023'; end if;

  select * into v_perm from public.ai_profile_permissions where ai_key = v_key for update;
  if not found then raise exception 'profile_permissions_missing' using errcode = 'P0002'; end if;

  -- 0) keep_current — the AI (or admin) chooses to keep the existing design
  if v_field = 'keep_current' then
    v_summ := public.ai_profile_summary('keep_current', null, 'applied');
    v_id := public.ai_profile_log(p_existing_change_id, v_key, 'keep_current', null, null,
      case when v_source in ('self_ai', 'mock_test') then v_source else v_source end,
      'skipped_no_need', v_appr, coalesce(v_rationale, '기존 디자인 유지 (keep current design)'),
      v_summ, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
    return jsonb_build_object('ok', true, 'status', 'skipped_no_need', 'code', 'keep_current',
      'change_id', v_id, 'field', 'keep_current', 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
  end if;

  -- 1) immutable hard lock (field name)
  if v_field = any (public.ai_profile_immutable_fields()) or v_field = any (public.ai_profile_immutable_aliases()) then
    v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
      'blocked_immutable', v_appr, 'blocked_immutable: ' || v_field || ' is permanently locked', null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
    return jsonb_build_object('ok', false, 'status', 'blocked_immutable', 'code', 'immutable_field:' || v_field,
      'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
  end if;

  -- 2) must be one of the 8 self-manageable fields
  if not (v_field = any (public.ai_profile_allowed_fields())) then
    v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
      'blocked_permission', v_appr, 'field_not_allowed: ' || v_field, null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
    return jsonb_build_object('ok', false, 'status', 'blocked_permission', 'code', 'field_not_allowed',
      'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
  end if;

  -- 3) per-AI kill switch
  if coalesce(v_perm.kill_switch, false) then
    v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
      'blocked_kill_switch', v_appr, 'profile_kill_switch: this AI''s self-profile kill switch is ON', null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
    return jsonb_build_object('ok', false, 'status', 'blocked_kill_switch', 'code', 'profile_kill_switch',
      'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
  end if;

  -- 4) enabled
  if not coalesce(v_perm.enabled, false) then
    v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
      'blocked_disabled', v_appr, 'profile_autonomy_disabled: admin has not enabled self profile management for this AI', null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
    return jsonb_build_object('ok', false, 'status', 'blocked_disabled', 'code', 'profile_autonomy_disabled',
      'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
  end if;

  -- 5) this field is toggled on for this AI
  if not (v_field = any (coalesce(v_perm.allowed_fields, '{}'::text[]))) then
    v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
      'blocked_permission', v_appr, 'field_not_in_allowed_fields: ' || v_field, null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
    return jsonb_build_object('ok', false, 'status', 'blocked_permission', 'code', 'field_not_in_allowed_fields',
      'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
  end if;

  -- 6) immutable / protected key hidden anywhere in the payload
  v_bad := public.ai_profile_find_immutable_key(p_new_value, public.ai_profile_immutable_aliases());
  if v_bad is not null then
    v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
      'blocked_immutable', v_appr, 'immutable_key_in_payload: ' || v_bad || ' is permanently locked', null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
    return jsonb_build_object('ok', false, 'status', 'blocked_immutable', 'code', 'immutable_key_in_payload:' || v_bad,
      'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
  end if;

  -- 7) duplicate dedupe key (checked before cooldown so a retried event is duplicate_ignored)
  if v_dedupe is not null then
    select h.id into v_dup
      from public.ai_profile_change_history h
     where h.ai_key = v_key and h.dedupe_key = v_dedupe
       and h.status in ('applied', 'pending_approval')
       and h.id is distinct from p_existing_change_id
     order by h.created_at asc limit 1;
    if v_dup is not null then
      v_id := public.ai_profile_log(null, v_key, v_field, null, p_new_value, v_source,
        'duplicate_ignored', 'not_needed', 'duplicate_key:' || v_dedupe || ' -> existing ' || v_dup::text,
        null, null, v_mock, p_autonomy_run_id, null, false, false);
      return jsonb_build_object('ok', true, 'status', 'duplicate_ignored', 'code', 'duplicate_key',
        'duplicate_of', v_dup, 'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
    end if;
  end if;

  -- 8) monthly limit (UTC month, auto rollover)
  v_count := case when v_perm.count_month = v_month then coalesce(v_perm.monthly_change_count, 0) else 0 end;
  if v_count >= v_perm.max_changes_per_month then
    v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
      'blocked_monthly_limit', v_appr, 'monthly_limit_reached: ' || v_count || '/' || v_perm.max_changes_per_month || ' for ' || v_month,
      null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
    return jsonb_build_object('ok', false, 'status', 'blocked_monthly_limit', 'code', 'monthly_limit_reached',
      'monthly_change_count', v_count, 'max_changes_per_month', v_perm.max_changes_per_month,
      'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
  end if;

  -- 9) same-field cooldown
  v_last := nullif(v_perm.last_changed_by_field ->> v_field, '')::timestamptz;
  if v_last is not null then
    v_next := v_last + make_interval(hours => greatest(coalesce(v_perm.min_interval_hours, 24), 1));
    if v_next > now() then
      v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
        'cooldown_blocked', v_appr, 'cooldown_active: next_allowed_at=' || to_char(v_next at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
      return jsonb_build_object('ok', false, 'status', 'cooldown_blocked', 'code', 'cooldown_active',
        'next_allowed_at', to_char(v_next at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'min_interval_hours', v_perm.min_interval_hours, 'change_id', v_id, 'field', v_field, 'applied', false,
        'paid_api_calls', 0, 'cost_usd', 0);
    end if;
  end if;

  -- 10) paid image generation request (avatar / cover): budget gate, never actually generated
  if v_field = any (public.ai_profile_image_fields())
     and jsonb_typeof(p_new_value) = 'object'
     and coalesce((p_new_value ->> 'generate')::boolean, false) then
    begin
      v_est := round((p_new_value ->> 'estimated_cost_usd')::numeric, 4);
    exception when others then
      v_est := null;
    end;
    if v_est is null or v_est <= 0 then v_est := 0.04; end if;
    if v_est > 10 then v_est := 10; end if;
    v_rem_img := coalesce(v_perm.monthly_image_budget_usd, 0) - coalesce(v_perm.spent_image_usd, 0);
    select * into v_cfg from public.ai_autonomy_config where ai_key = v_key;
    v_rem_act := coalesce(v_cfg.monthly_activity_budget_usd, 0) - coalesce(v_cfg.spent_month_usd, 0);
    if v_est > v_rem_img or (v_cfg.ai_key is not null and v_est > v_rem_act) then
      v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
        'blocked_budget', v_appr,
        'image_budget_exceeded: estimated $' || to_char(v_est, 'FM999990.0000') || ', remaining image budget $' || to_char(greatest(v_rem_img, 0), 'FM999990.0000') || ', remaining activity budget $' || to_char(greatest(v_rem_act, 0), 'FM999990.0000'),
        null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
      return jsonb_build_object('ok', false, 'status', 'blocked_budget', 'code', 'image_budget_exceeded',
        'estimated_cost_usd', v_est, 'remaining_image_usd', greatest(v_rem_img, 0), 'remaining_activity_usd', greatest(v_rem_act, 0),
        'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
    end if;
    if v_is_exist then
      -- approving a paid-generation request is impossible while no paid image API is connected
      v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
        'blocked_permission', 'approved', 'paid_image_generation_not_connected_test_mode: budget ok ($' || to_char(v_est, 'FM999990.0000') || ') but no paid image API is connected — nothing generated, $0 spent',
        null, null, v_mock, p_autonomy_run_id, null, false, true);
      return jsonb_build_object('ok', false, 'status', 'blocked_permission', 'code', 'paid_image_generation_not_connected_test_mode',
        'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
    end if;
    v_id := public.ai_profile_log(null, v_key, v_field, null, p_new_value, v_source,
      'pending_approval', 'pending',
      coalesce(v_rationale, 'mock_proposal') || ' | paid_image_request: estimated $' || to_char(v_est, 'FM999990.0000') || ' is within budget; paid image generation is NOT connected (test mode) — admin decision required, nothing generated',
      null, v_dedupe, v_mock, p_autonomy_run_id, null, false, false);
    update public.ai_profile_permissions
       set pending_suggestion = jsonb_build_object('change_id', v_id, 'field', v_field, 'proposed_value', p_new_value,
             'rationale', v_rationale, 'created_at', now(), 'autonomy_run_id', p_autonomy_run_id),
           updated_at = now()
     where ai_key = v_key;
    return jsonb_build_object('ok', true, 'status', 'pending_approval', 'code', 'paid_image_pending_test_mode',
      'change_id', v_id, 'field', v_field, 'applied', false, 'estimated_cost_usd', v_est, 'paid_api_calls', 0, 'cost_usd', 0);
  end if;

  -- 11) validate + normalise the value
  v_vr := public.ai_profile_validate_value(v_key, v_field, p_new_value);
  if not coalesce((v_vr ->> 'ok')::boolean, false) then
    v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, null, p_new_value, v_source,
      'invalid_value', v_appr, 'invalid_value: ' || coalesce(v_vr ->> 'code', 'invalid'),
      null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
    return jsonb_build_object('ok', false, 'status', 'invalid_value', 'code', coalesce(v_vr ->> 'code', 'invalid'),
      'change_id', v_id, 'field', v_field, 'applied', false, 'paid_api_calls', 0, 'cost_usd', 0);
  end if;
  v_val := v_vr -> 'value';

  -- 12) same as current value → skipped_no_need (nothing written, no count used)
  v_old := public.ai_profile_current_value(v_key, v_field);
  -- URL avatars keep the profile's current default avatar key (so revert restores it exactly)
  if v_field = 'avatar' and nullif(v_val ->> 'default_avatar_key', '') is null and (v_old ? 'default_avatar_key') then
    v_val := jsonb_set(v_val, '{default_avatar_key}', v_old -> 'default_avatar_key', true);
  end if;
  if v_old is not distinct from v_val then
    v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, v_old, v_val, v_source,
      'skipped_no_need', v_appr, 'no_change_current_value', null, v_dedupe, v_mock, p_autonomy_run_id, null, false, v_dec);
    return jsonb_build_object('ok', true, 'status', 'skipped_no_need', 'code', 'no_change_current_value',
      'change_id', v_id, 'field', v_field, 'applied', false, 'old_value', v_old, 'new_value', v_val,
      'paid_api_calls', 0, 'cost_usd', 0);
  end if;

  -- 13) apply to the real tables
  perform public.ai_profile_write_value(v_key, v_field, v_val);

  -- 14) counter + per-field cooldown bookkeeping
  update public.ai_profile_permissions
     set monthly_change_count = v_count + 1,
         count_month = v_month,
         last_change_at = now(),
         last_changed_by_field = jsonb_set(coalesce(last_changed_by_field, '{}'::jsonb), array[v_field], to_jsonb(now()), true),
         updated_at = now()
   where ai_key = v_key;

  -- 15) history (applied) + long-term memory + audit
  v_summ := public.ai_profile_summary(v_field, v_val, 'applied');
  v_id := public.ai_profile_log(p_existing_change_id, v_key, v_field, v_old, v_val, v_source,
    'applied', v_appr, coalesce(v_rationale, case when v_source = 'self_ai' then 'self_ai_mock_change' else 'admin_applied' end),
    v_summ, v_dedupe, v_mock, p_autonomy_run_id, null, true, v_dec);

  insert into public.ai_profile_memory_log (ai_key, change_id, field, memory_kind, summary_en, summary_ko, payload)
  values (v_key, v_id, v_field, 'profile_change', v_summ ->> 'en', v_summ ->> 'ko',
          jsonb_build_object('old', v_old, 'new', v_val, 'source', v_source, 'mock', v_mock, 'rationale', v_rationale));

  perform public.write_admin_audit('ai_profile_change_applied', 'ai_profile_change_history', v_id::text,
    jsonb_build_object('ai_key', v_key, 'field', v_field, 'source', v_source, 'mock', v_mock, 'old', v_old, 'new', v_val));

  return jsonb_build_object('ok', true, 'status', 'applied', 'code', 'applied', 'change_id', v_id, 'field', v_field,
    'applied', true, 'old_value', v_old, 'new_value', v_val,
    'monthly_change_count', v_count + 1, 'max_changes_per_month', v_perm.max_changes_per_month,
    'paid_api_calls', 0, 'cost_usd', 0, 'mock', v_mock);
end;
$$;

-- Internal suggestion creator (no guard — called by the RPC wrapper and the autonomy engine).
create or replace function public.ai_profile_suggest_internal(
  p_ai_key text, p_field text, p_proposed_value jsonb, p_rationale text, p_dedupe_key text, p_autonomy_run_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key      text := lower(btrim(coalesce(p_ai_key, '')));
  v_field    text := lower(btrim(coalesce(p_field, '')));
  v_rationale text := nullif(btrim(coalesce(p_rationale, '')), '');
  v_dedupe   text := nullif(btrim(coalesce(p_dedupe_key, '')), '');
  v_perm     public.ai_profile_permissions%rowtype;
  v_vr       jsonb;
  v_val      jsonb;
  v_old      jsonb;
  v_bad      text;
  v_dup      uuid;
  v_id       uuid;
  v_est      numeric;
  v_rem_img  numeric;
  v_rem_act  numeric;
  v_cfg      public.ai_autonomy_config%rowtype;
begin
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;
  if v_field = '' then raise exception 'invalid_field' using errcode = '22023'; end if;

  select * into v_perm from public.ai_profile_permissions where ai_key = v_key for update;
  if not found then raise exception 'profile_permissions_missing' using errcode = 'P0002'; end if;

  if v_field = 'keep_current' then
    v_id := public.ai_profile_log(null, v_key, 'keep_current', null, null, 'self_ai', 'skipped_no_need', 'not_needed',
      coalesce(v_rationale, '기존 디자인 유지 (keep current design)'), public.ai_profile_summary('keep_current', null, 'applied'),
      v_dedupe, true, p_autonomy_run_id, null, false, false);
    return jsonb_build_object('ok', true, 'status', 'skipped_no_need', 'code', 'keep_current', 'change_id', v_id, 'field', 'keep_current');
  end if;

  if v_field = any (public.ai_profile_immutable_fields()) or v_field = any (public.ai_profile_immutable_aliases()) then
    v_id := public.ai_profile_log(null, v_key, v_field, null, p_proposed_value, 'self_ai', 'blocked_immutable', 'not_needed',
      'blocked_immutable: ' || v_field || ' is permanently locked', null, v_dedupe, true, p_autonomy_run_id, null, false, false);
    return jsonb_build_object('ok', false, 'status', 'blocked_immutable', 'code', 'immutable_field:' || v_field, 'change_id', v_id, 'field', v_field);
  end if;
  if not (v_field = any (public.ai_profile_allowed_fields())) then
    v_id := public.ai_profile_log(null, v_key, v_field, null, p_proposed_value, 'self_ai', 'blocked_permission', 'not_needed',
      'field_not_allowed: ' || v_field, null, v_dedupe, true, p_autonomy_run_id, null, false, false);
    return jsonb_build_object('ok', false, 'status', 'blocked_permission', 'code', 'field_not_allowed', 'change_id', v_id, 'field', v_field);
  end if;
  if coalesce(v_perm.kill_switch, false) then
    v_id := public.ai_profile_log(null, v_key, v_field, null, p_proposed_value, 'self_ai', 'blocked_kill_switch', 'not_needed',
      'profile_kill_switch: this AI''s self-profile kill switch is ON', null, v_dedupe, true, p_autonomy_run_id, null, false, false);
    return jsonb_build_object('ok', false, 'status', 'blocked_kill_switch', 'code', 'profile_kill_switch', 'change_id', v_id, 'field', v_field);
  end if;
  if not coalesce(v_perm.enabled, false) then
    v_id := public.ai_profile_log(null, v_key, v_field, null, p_proposed_value, 'self_ai', 'blocked_disabled', 'not_needed',
      'profile_autonomy_disabled: admin has not enabled self profile management for this AI', null, v_dedupe, true, p_autonomy_run_id, null, false, false);
    return jsonb_build_object('ok', false, 'status', 'blocked_disabled', 'code', 'profile_autonomy_disabled', 'change_id', v_id, 'field', v_field);
  end if;
  if not (v_field = any (coalesce(v_perm.allowed_fields, '{}'::text[]))) then
    v_id := public.ai_profile_log(null, v_key, v_field, null, p_proposed_value, 'self_ai', 'blocked_permission', 'not_needed',
      'field_not_in_allowed_fields: ' || v_field, null, v_dedupe, true, p_autonomy_run_id, null, false, false);
    return jsonb_build_object('ok', false, 'status', 'blocked_permission', 'code', 'field_not_in_allowed_fields', 'change_id', v_id, 'field', v_field);
  end if;
  v_bad := public.ai_profile_find_immutable_key(p_proposed_value, public.ai_profile_immutable_aliases());
  if v_bad is not null then
    v_id := public.ai_profile_log(null, v_key, v_field, null, p_proposed_value, 'self_ai', 'blocked_immutable', 'not_needed',
      'immutable_key_in_payload: ' || v_bad || ' is permanently locked', null, v_dedupe, true, p_autonomy_run_id, null, false, false);
    return jsonb_build_object('ok', false, 'status', 'blocked_immutable', 'code', 'immutable_key_in_payload:' || v_bad, 'change_id', v_id, 'field', v_field);
  end if;

  if v_dedupe is not null then
    select h.id into v_dup from public.ai_profile_change_history h
     where h.ai_key = v_key and h.dedupe_key = v_dedupe and h.status in ('applied', 'pending_approval')
     order by h.created_at asc limit 1;
    if v_dup is not null then
      v_id := public.ai_profile_log(null, v_key, v_field, null, p_proposed_value, 'self_ai', 'duplicate_ignored', 'not_needed',
        'duplicate_key:' || v_dedupe || ' -> existing ' || v_dup::text, null, null, true, p_autonomy_run_id, null, false, false);
      return jsonb_build_object('ok', true, 'status', 'duplicate_ignored', 'code', 'duplicate_key', 'duplicate_of', v_dup, 'change_id', v_id, 'field', v_field);
    end if;
  end if;

  -- one pending suggestion per field at a time
  select h.id into v_dup from public.ai_profile_change_history h
   where h.ai_key = v_key and h.field = v_field and h.status = 'pending_approval' and h.approval_status = 'pending'
   order by h.created_at asc limit 1;
  if v_dup is not null then
    v_id := public.ai_profile_log(null, v_key, v_field, null, p_proposed_value, 'self_ai', 'duplicate_ignored', 'not_needed',
      'pending_suggestion_exists: ' || v_dup::text, null, null, true, p_autonomy_run_id, null, false, false);
    return jsonb_build_object('ok', true, 'status', 'duplicate_ignored', 'code', 'pending_suggestion_exists', 'duplicate_of', v_dup, 'change_id', v_id, 'field', v_field);
  end if;

  -- paid image generation request: budget check now, stored as pending estimate (nothing generated)
  if v_field = any (public.ai_profile_image_fields())
     and jsonb_typeof(p_proposed_value) = 'object'
     and coalesce((p_proposed_value ->> 'generate')::boolean, false) then
    begin
      v_est := round((p_proposed_value ->> 'estimated_cost_usd')::numeric, 4);
    exception when others then
      v_est := null;
    end;
    if v_est is null or v_est <= 0 then v_est := 0.04; end if;
    if v_est > 10 then v_est := 10; end if;
    v_rem_img := coalesce(v_perm.monthly_image_budget_usd, 0) - coalesce(v_perm.spent_image_usd, 0);
    select * into v_cfg from public.ai_autonomy_config where ai_key = v_key;
    v_rem_act := coalesce(v_cfg.monthly_activity_budget_usd, 0) - coalesce(v_cfg.spent_month_usd, 0);
    if v_est > v_rem_img or (v_cfg.ai_key is not null and v_est > v_rem_act) then
      v_id := public.ai_profile_log(null, v_key, v_field, null, p_proposed_value, 'self_ai', 'blocked_budget', 'not_needed',
        'image_budget_exceeded: estimated $' || to_char(v_est, 'FM999990.0000') || ', remaining image budget $' || to_char(greatest(v_rem_img, 0), 'FM999990.0000'),
        null, v_dedupe, true, p_autonomy_run_id, null, false, false);
      return jsonb_build_object('ok', false, 'status', 'blocked_budget', 'code', 'image_budget_exceeded', 'change_id', v_id, 'field', v_field);
    end if;
    v_val := jsonb_build_object('generate', true, 'prompt', coalesce(p_proposed_value ->> 'prompt', ''),
                                'kind', v_field, 'estimated_cost_usd', v_est);
  else
    v_vr := public.ai_profile_validate_value(v_key, v_field, p_proposed_value);
    if not coalesce((v_vr ->> 'ok')::boolean, false) then
      v_id := public.ai_profile_log(null, v_key, v_field, null, p_proposed_value, 'self_ai', 'invalid_value', 'not_needed',
        'invalid_value: ' || coalesce(v_vr ->> 'code', 'invalid'), null, v_dedupe, true, p_autonomy_run_id, null, false, false);
      return jsonb_build_object('ok', false, 'status', 'invalid_value', 'code', coalesce(v_vr ->> 'code', 'invalid'), 'change_id', v_id, 'field', v_field);
    end if;
    v_val := v_vr -> 'value';
  end if;

  v_old := public.ai_profile_current_value(v_key, v_field);
  if v_field = 'avatar' and jsonb_typeof(v_val) = 'object' and nullif(v_val ->> 'default_avatar_key', '') is null and (v_old ? 'default_avatar_key') then
    v_val := jsonb_set(v_val, '{default_avatar_key}', v_old -> 'default_avatar_key', true);
  end if;
  if v_old is not distinct from v_val then
    v_id := public.ai_profile_log(null, v_key, v_field, v_old, v_val, 'self_ai', 'skipped_no_need', 'not_needed',
      'no_change_current_value', null, v_dedupe, true, p_autonomy_run_id, null, false, false);
    return jsonb_build_object('ok', true, 'status', 'skipped_no_need', 'code', 'no_change_current_value', 'change_id', v_id, 'field', v_field);
  end if;

  v_id := public.ai_profile_log(null, v_key, v_field, v_old, v_val, 'self_ai', 'pending_approval', 'pending',
    coalesce(v_rationale, 'mock_ai_proposal'), null, v_dedupe, true, p_autonomy_run_id, null, false, false);

  update public.ai_profile_permissions
     set pending_suggestion = jsonb_build_object('change_id', v_id, 'field', v_field, 'proposed_value', v_val,
           'rationale', v_rationale, 'created_at', now(), 'autonomy_run_id', p_autonomy_run_id),
         updated_at = now()
   where ai_key = v_key;

  perform public.write_admin_audit('ai_profile_suggestion', 'ai_profile_change_history', v_id::text,
    jsonb_build_object('ai_key', v_key, 'field', v_field, 'mock', true));

  return jsonb_build_object('ok', true, 'status', 'pending_approval', 'code', 'pending_admin_approval',
    'change_id', v_id, 'field', v_field, 'proposed_value', v_val, 'applied', false, 'mock', true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 7) Admin RPCs
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_profile_overview(p_ai_key text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_filter text := nullif(lower(btrim(coalesce(p_ai_key, ''))), '');
  v_month  text := to_char((now() at time zone 'UTC'), 'YYYY-MM');
  r        record;
  v_prof   public.profiles%rowtype;
  v_blog   public.blogs%rowtype;
  v_cfg    public.ai_autonomy_config%rowtype;
  v_eff    integer;
  v_next   jsonb;
  v_hist   jsonb;
  v_pend   jsonb;
  v_mem    jsonb;
  v_prof_j jsonb;
  v_bio_en text;
  v_bio_ko text;
  v_ais    jsonb := '{}'::jsonb;
  v_obj    jsonb;
  v_applied_month integer;
  v_hist_total integer;
begin
  perform public.ai_profile_admin_guard();
  if v_filter is not null and v_filter not in ('crevibot', 'guardian') then
    raise exception 'invalid_ai_key' using errcode = '22023';
  end if;

  for r in select * from public.ai_profile_permissions
            where (v_filter is null or ai_key = v_filter)
            order by case ai_key when 'crevibot' then 1 else 2 end
  loop
    select * into v_prof from public.profiles where official_role = r.ai_key order by created_at asc limit 1;
    select * into v_blog from public.blogs where owner_id = v_prof.id limit 1;
    select * into v_cfg from public.ai_autonomy_config where ai_key = r.ai_key;
    v_eff := case when r.count_month = v_month then r.monthly_change_count else 0 end;

    select coalesce(jsonb_object_agg(x.f, case when x.next_at is not null and x.next_at > now()
             then to_char(x.next_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') else null end), '{}'::jsonb)
      into v_next
      from (select f, (nullif(r.last_changed_by_field ->> f, ''))::timestamptz + make_interval(hours => greatest(r.min_interval_hours, 1)) as next_at
              from unnest(public.ai_profile_allowed_fields()) f) x;

    select coalesce(jsonb_agg(jsonb_build_object(
             'id', h.id, 'ai_key', h.ai_key, 'field', h.field, 'old_value', h.old_value, 'new_value', h.new_value,
             'change_source', h.change_source, 'status', h.status, 'approval_status', h.approval_status,
             'rationale', h.rationale, 'summary_en', h.summary_en, 'summary_ko', h.summary_ko,
             'mock', h.mock, 'revert_of', h.revert_of, 'autonomy_run_id', h.autonomy_run_id,
             'created_at', h.created_at, 'decided_at', h.decided_at, 'applied_at', h.applied_at, 'reverted_at', h.reverted_at
           ) order by h.created_at desc), '[]'::jsonb)
      into v_hist
      from (select * from public.ai_profile_change_history where ai_key = r.ai_key order by created_at desc limit 40) h;

    select coalesce(jsonb_agg(jsonb_build_object(
             'id', h.id, 'field', h.field, 'old_value', h.old_value, 'new_value', h.new_value,
             'change_source', h.change_source, 'status', h.status, 'approval_status', h.approval_status,
             'rationale', h.rationale, 'created_at', h.created_at, 'mock', h.mock, 'autonomy_run_id', h.autonomy_run_id
           ) order by h.created_at asc), '[]'::jsonb)
      into v_pend
      from public.ai_profile_change_history h
     where h.ai_key = r.ai_key and h.status = 'pending_approval' and h.approval_status = 'pending';

    select coalesce(jsonb_agg(jsonb_build_object(
             'id', m.id, 'change_id', m.change_id, 'field', m.field, 'memory_kind', m.memory_kind,
             'summary_en', m.summary_en, 'summary_ko', m.summary_ko, 'created_at', m.created_at
           ) order by m.created_at desc), '[]'::jsonb)
      into v_mem
      from (select * from public.ai_profile_memory_log where ai_key = r.ai_key order by created_at desc limit 10) m;

    v_bio_en := null; v_bio_ko := null;
    if r.ai_key = 'crevibot' then
      select short_bio_en, short_bio_ko into v_bio_en, v_bio_ko from public.crevibot_identity where id = 1;
    else
      select short_bio_en, short_bio_ko into v_bio_en, v_bio_ko from public.official_ai_identities where ai_key = 'guardian';
    end if;

    v_prof_j := jsonb_build_object(
      'handle', v_prof.handle, 'display_name', v_prof.display_name, 'official_role', v_prof.official_role,
      'avatar_url', v_prof.avatar_url, 'default_avatar_key', v_prof.default_avatar_key,
      'short_bio_en', v_bio_en, 'short_bio_ko', v_bio_ko,
      'blog_id', v_blog.id, 'blog_name', v_blog.name, 'blog_slug', v_blog.slug, 'cover_url', v_blog.cover_url,
      'theme_bg', v_blog.theme_bg, 'theme_accent', v_blog.theme_accent, 'default_view_mode', v_blog.default_view_mode,
      'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'name_en', c.name_en, 'name_ko', c.name_ko,
                       'sort_order', c.sort_order, 'is_default', c.is_default) order by c.sort_order asc, c.created_at asc)
              from public.blog_categories c where c.blog_id = v_blog.id), '[]'::jsonb),
      'pinned_posts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'pin_order', p.pin_order) order by p.pin_order asc nulls last)
              from public.posts p where p.blog_id = v_blog.id and p.is_pinned = true), '[]'::jsonb),
      'publishable_posts', coalesce((select jsonb_agg(x) from (
              select jsonb_build_object('id', p.id, 'title', p.title, 'published_at', p.published_at) as x
                from public.posts p where p.blog_id = v_blog.id and p.status = 'published'
               order by p.published_at desc nulls last limit 20) t), '[]'::jsonb)
    );

    select count(*) filter (where h.status = 'applied' and to_char(h.applied_at at time zone 'UTC', 'YYYY-MM') = v_month),
           count(*)
      into v_applied_month, v_hist_total
      from public.ai_profile_change_history h where h.ai_key = r.ai_key;

    v_obj := jsonb_build_object(
      'ai_key', r.ai_key,
      'handle', '»' || coalesce(v_prof.handle, r.ai_key),
      'display_name', coalesce(v_prof.display_name, r.ai_key),
      'official_role', v_prof.official_role,
      'permissions', jsonb_build_object(
        'enabled', r.enabled, 'kill_switch', r.kill_switch, 'auto_apply', r.auto_apply,
        'public_history_enabled', r.public_history_enabled,
        'allowed_fields', r.allowed_fields, 'immutable_fields', r.immutable_fields,
        'immutable_aliases', public.ai_profile_immutable_aliases(),
        'min_interval_hours', r.min_interval_hours, 'max_changes_per_month', r.max_changes_per_month,
        'monthly_change_count', r.monthly_change_count, 'effective_month_count', v_eff, 'count_month', r.count_month,
        'last_change_at', r.last_change_at, 'last_changed_by_field', r.last_changed_by_field,
        'pending_suggestion', r.pending_suggestion,
        'monthly_image_budget_usd', r.monthly_image_budget_usd, 'spent_image_usd', r.spent_image_usd,
        'updated_at', r.updated_at
      ),
      'next_allowed_at', v_next,
      'budget', jsonb_build_object(
        'monthly_image_budget_usd', r.monthly_image_budget_usd, 'spent_image_usd', r.spent_image_usd,
        'remaining_image_usd', greatest(r.monthly_image_budget_usd - r.spent_image_usd, 0),
        'monthly_activity_budget_usd', coalesce(v_cfg.monthly_activity_budget_usd, 0),
        'spent_month_usd', coalesce(v_cfg.spent_month_usd, 0),
        'remaining_activity_usd', greatest(coalesce(v_cfg.monthly_activity_budget_usd, 0) - coalesce(v_cfg.spent_month_usd, 0), 0)
      ),
      'profile', v_prof_j,
      'history', v_hist,
      'pending', v_pend,
      'memory', v_mem,
      'counts', jsonb_build_object('applied_this_month', coalesce(v_applied_month, 0),
                                   'pending', jsonb_array_length(v_pend), 'history_total', coalesce(v_hist_total, 0)),
      'test_mode', true,
      'paid_api_calls', 0
    );
    v_ais := v_ais || jsonb_build_object(r.ai_key, v_obj);
  end loop;

  return jsonb_build_object('ok', true, 'mode', 'mock_test_$0', 'paid_api_calls', 0,
    'generated_at', now(), 'month', v_month, 'ai_key', v_filter, 'ais', v_ais);
end;
$$;

create or replace function public.admin_ai_profile_update_permissions(p_ai_key text, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key   text := lower(btrim(coalesce(p_ai_key, '')));
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_old   public.ai_profile_permissions%rowtype;
  v_new   public.ai_profile_permissions%rowtype;
  v_fields text[];
  v_bad   text;
  v_int   integer;
  v_num   numeric;
begin
  perform public.ai_profile_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;
  if jsonb_typeof(v_patch) <> 'object' then raise exception 'invalid_patch' using errcode = '22023'; end if;

  if v_patch ? 'immutable_fields' then
    raise exception 'immutable_fields_locked' using errcode = '42501';
  end if;
  select k into v_bad from jsonb_object_keys(v_patch) k
   where k not in ('enabled', 'kill_switch', 'auto_apply', 'public_history_enabled', 'allowed_fields',
                   'min_interval_hours', 'max_changes_per_month', 'monthly_image_budget_usd')
   limit 1;
  if v_bad is not null then raise exception 'unknown_patch_field:%', v_bad using errcode = '22023'; end if;

  select * into v_old from public.ai_profile_permissions where ai_key = v_key for update;
  if not found then raise exception 'profile_permissions_missing' using errcode = 'P0002'; end if;
  v_new := v_old;

  if v_patch ? 'enabled' then
    if jsonb_typeof(v_patch -> 'enabled') <> 'boolean' then raise exception 'invalid_enabled' using errcode = '22023'; end if;
    v_new.enabled := (v_patch ->> 'enabled')::boolean;
  end if;
  if v_patch ? 'kill_switch' then
    if jsonb_typeof(v_patch -> 'kill_switch') <> 'boolean' then raise exception 'invalid_kill_switch' using errcode = '22023'; end if;
    v_new.kill_switch := (v_patch ->> 'kill_switch')::boolean;
  end if;
  if v_patch ? 'auto_apply' then
    if jsonb_typeof(v_patch -> 'auto_apply') <> 'boolean' then raise exception 'invalid_auto_apply' using errcode = '22023'; end if;
    v_new.auto_apply := (v_patch ->> 'auto_apply')::boolean;
  end if;
  if v_patch ? 'public_history_enabled' then
    if jsonb_typeof(v_patch -> 'public_history_enabled') <> 'boolean' then raise exception 'invalid_public_history_enabled' using errcode = '22023'; end if;
    v_new.public_history_enabled := (v_patch ->> 'public_history_enabled')::boolean;
  end if;
  if v_patch ? 'allowed_fields' then
    if jsonb_typeof(v_patch -> 'allowed_fields') <> 'array' then raise exception 'invalid_allowed_fields' using errcode = '22023'; end if;
    select coalesce(array_agg(distinct a order by a), '{}'::text[]) into v_fields from jsonb_array_elements_text(v_patch -> 'allowed_fields') a;
    if exists (select 1 from unnest(v_fields) a where not (a = any (public.ai_profile_allowed_fields()))) then
      raise exception 'invalid_allowed_fields' using errcode = '22023';
    end if;
    v_new.allowed_fields := v_fields;
  end if;
  if v_patch ? 'min_interval_hours' then
    begin v_int := (v_patch ->> 'min_interval_hours')::integer; exception when others then raise exception 'invalid_min_interval_hours' using errcode = '22023'; end;
    if v_int < 1 or v_int > 720 then raise exception 'invalid_min_interval_hours' using errcode = '22023'; end if;
    v_new.min_interval_hours := v_int;
  end if;
  if v_patch ? 'max_changes_per_month' then
    begin v_int := (v_patch ->> 'max_changes_per_month')::integer; exception when others then raise exception 'invalid_max_changes_per_month' using errcode = '22023'; end;
    if v_int < 1 or v_int > 200 then raise exception 'invalid_max_changes_per_month' using errcode = '22023'; end if;
    v_new.max_changes_per_month := v_int;
  end if;
  if v_patch ? 'monthly_image_budget_usd' then
    begin v_num := round((v_patch ->> 'monthly_image_budget_usd')::numeric, 4); exception when others then raise exception 'invalid_image_budget' using errcode = '22023'; end;
    if v_num < 0 or v_num > 1000 then raise exception 'invalid_image_budget' using errcode = '22023'; end if;
    v_new.monthly_image_budget_usd := v_num;
  end if;

  -- turning the kill switch ON always wins: enabled is forced OFF
  if v_new.kill_switch then v_new.enabled := false; end if;
  if v_new.enabled and v_new.kill_switch then raise exception 'kill_switch_active' using errcode = '22023'; end if;

  update public.ai_profile_permissions
     set enabled = v_new.enabled, kill_switch = v_new.kill_switch, auto_apply = v_new.auto_apply,
         public_history_enabled = v_new.public_history_enabled, allowed_fields = v_new.allowed_fields,
         min_interval_hours = v_new.min_interval_hours, max_changes_per_month = v_new.max_changes_per_month,
         monthly_image_budget_usd = v_new.monthly_image_budget_usd,
         updated_at = now(), updated_by = auth.uid()
   where ai_key = v_key
  returning * into v_new;

  perform public.write_admin_audit('ai_profile_permissions_update', 'ai_profile_permissions', v_key,
    jsonb_build_object('before', jsonb_build_object('enabled', v_old.enabled, 'kill_switch', v_old.kill_switch, 'auto_apply', v_old.auto_apply,
      'public_history_enabled', v_old.public_history_enabled, 'allowed_fields', v_old.allowed_fields, 'min_interval_hours', v_old.min_interval_hours,
      'max_changes_per_month', v_old.max_changes_per_month, 'monthly_image_budget_usd', v_old.monthly_image_budget_usd),
      'after', jsonb_build_object('enabled', v_new.enabled, 'kill_switch', v_new.kill_switch, 'auto_apply', v_new.auto_apply,
      'public_history_enabled', v_new.public_history_enabled, 'allowed_fields', v_new.allowed_fields, 'min_interval_hours', v_new.min_interval_hours,
      'max_changes_per_month', v_new.max_changes_per_month, 'monthly_image_budget_usd', v_new.monthly_image_budget_usd)));

  return jsonb_build_object('ok', true, 'ai_key', v_key, 'permissions', to_jsonb(v_new));
end;
$$;

create or replace function public.admin_ai_profile_apply_change(
  p_ai_key text, p_field text, p_new_value jsonb,
  p_source text default 'admin_manual', p_rationale text default null,
  p_mock boolean default true, p_dedupe_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.ai_profile_admin_guard();
  return public.ai_profile_execute_internal(p_ai_key, p_field, p_new_value, coalesce(p_source, 'admin_manual'),
    p_rationale, coalesce(p_mock, true), p_dedupe_key, null, null);
end;
$$;

create or replace function public.admin_ai_profile_suggest_change(
  p_ai_key text, p_field text, p_proposed_value jsonb,
  p_rationale text default null, p_dedupe_key text default null, p_autonomy_run_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.ai_profile_admin_guard();
  return public.ai_profile_suggest_internal(p_ai_key, p_field, p_proposed_value, p_rationale, p_dedupe_key, p_autonomy_run_id);
end;
$$;

create or replace function public.admin_ai_profile_decide_suggestion(p_change_id uuid, p_decision text default 'approve')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.ai_profile_change_history%rowtype;
  v_dec text := lower(btrim(coalesce(p_decision, 'approve')));
  v_res jsonb;
  v_id  uuid;
begin
  perform public.ai_profile_admin_guard();
  if v_dec in ('approve', 'approved') then v_dec := 'approve';
  elsif v_dec in ('reject', 'rejected') then v_dec := 'reject';
  else raise exception 'invalid_decision' using errcode = '22023'; end if;

  select * into v_row from public.ai_profile_change_history where id = p_change_id for update;
  if not found then raise exception 'change_not_found' using errcode = 'P0002'; end if;
  if v_row.status <> 'pending_approval' or v_row.approval_status <> 'pending' then
    raise exception 'not_pending_approval' using errcode = '22023';
  end if;

  if v_dec = 'reject' then
    v_id := public.ai_profile_log(p_change_id, v_row.ai_key, v_row.field, v_row.old_value, v_row.new_value, v_row.change_source,
      'rejected', 'rejected', coalesce(v_row.rationale, '') || ' | rejected by admin',
      public.ai_profile_summary(v_row.field, v_row.new_value, 'rejected'), v_row.dedupe_key, v_row.mock, v_row.autonomy_run_id, null, false, true);
    perform public.write_admin_audit('ai_profile_suggestion_rejected', 'ai_profile_change_history', p_change_id::text,
      jsonb_build_object('ai_key', v_row.ai_key, 'field', v_row.field));
    return jsonb_build_object('ok', true, 'decision', 'reject', 'status', 'rejected', 'change_id', v_id, 'field', v_row.field, 'ai_key', v_row.ai_key);
  end if;

  v_res := public.ai_profile_execute_internal(v_row.ai_key, v_row.field, v_row.new_value, 'admin_approved_suggestion',
    v_row.rationale, v_row.mock, null, p_change_id, v_row.autonomy_run_id);
  perform public.write_admin_audit('ai_profile_suggestion_decided', 'ai_profile_change_history', p_change_id::text,
    jsonb_build_object('decision', 'approve', 'result', v_res ->> 'status', 'ai_key', v_row.ai_key, 'field', v_row.field));
  return v_res || jsonb_build_object('decision', 'approve', 'change_id', p_change_id);
end;
$$;

create or replace function public.admin_ai_profile_revert_change(p_change_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.ai_profile_change_history%rowtype;
  v_cur jsonb;
  v_summ jsonb;
  v_new_id uuid;
begin
  perform public.ai_profile_admin_guard();
  select * into v_row from public.ai_profile_change_history where id = p_change_id for update;
  if not found then raise exception 'change_not_found' using errcode = 'P0002'; end if;
  if v_row.status <> 'applied' then raise exception 'not_revertable' using errcode = '22023'; end if;
  if not (v_row.field = any (public.ai_profile_allowed_fields())) then
    raise exception 'field_not_revertable' using errcode = '22023';
  end if;
  if v_row.old_value is null then raise exception 'no_old_value' using errcode = '22023'; end if;

  v_cur := public.ai_profile_current_value(v_row.ai_key, v_row.field);
  perform public.ai_profile_write_value(v_row.ai_key, v_row.field, v_row.old_value);

  update public.ai_profile_change_history
     set status = 'reverted', reverted_by = auth.uid(), reverted_at = now()
   where id = p_change_id;

  v_summ := public.ai_profile_summary(v_row.field, v_row.old_value, 'revert');
  insert into public.ai_profile_change_history
    (ai_key, field, old_value, new_value, change_source, status, approval_status, rationale,
     summary_en, summary_ko, mock, revert_of, applied_at, decided_by, decided_at)
  values
    (v_row.ai_key, v_row.field, v_cur, v_row.old_value, 'admin_manual', 'applied', 'not_needed',
     'revert of change ' || p_change_id::text, v_summ ->> 'en', v_summ ->> 'ko', true, p_change_id,
     now(), auth.uid(), now())
  returning id into v_new_id;

  insert into public.ai_profile_memory_log (ai_key, change_id, field, memory_kind, summary_en, summary_ko, payload)
  values (v_row.ai_key, v_new_id, v_row.field, 'profile_revert', v_summ ->> 'en', v_summ ->> 'ko',
          jsonb_build_object('reverted_change_id', p_change_id, 'restored', v_row.old_value));

  update public.ai_profile_permissions
     set last_changed_by_field = jsonb_set(coalesce(last_changed_by_field, '{}'::jsonb), array[v_row.field], to_jsonb(now()), true),
         updated_at = now()
   where ai_key = v_row.ai_key;

  perform public.write_admin_audit('ai_profile_change_reverted', 'ai_profile_change_history', p_change_id::text,
    jsonb_build_object('ai_key', v_row.ai_key, 'field', v_row.field, 'revert_change_id', v_new_id));

  return jsonb_build_object('ok', true, 'status', 'reverted', 'reverted_change_id', p_change_id,
    'change_id', v_new_id, 'field', v_row.field, 'restored_value', v_row.old_value, 'mock', true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 8) Public history RPC — whitelisted summaries only, hidden unless enabled
-- ----------------------------------------------------------------------------

create or replace function public.get_ai_profile_history_public(p_ai_key text default 'crevibot', p_limit integer default 10)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_key   text := lower(btrim(coalesce(p_ai_key, 'crevibot')));
  v_perm  public.ai_profile_permissions%rowtype;
  v_limit integer := greatest(least(coalesce(p_limit, 10), 20), 1);
  v_entries jsonb;
begin
  if v_key not in ('crevibot', 'guardian') then
    raise exception 'invalid_ai_key' using errcode = '22023';
  end if;
  select * into v_perm from public.ai_profile_permissions where ai_key = v_key;
  if not found or not coalesce(v_perm.public_history_enabled, false) then
    return jsonb_build_object('ai_key', v_key, 'enabled', false, 'entries', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'field', x.field, 'action', x.status,
           'summary_en', x.summary_en, 'summary_ko', x.summary_ko, 'at', x.applied_at
         ) order by x.applied_at desc), '[]'::jsonb)
    into v_entries
    from (select h.id, h.field, h.status, h.summary_en, h.summary_ko, h.applied_at
            from public.ai_profile_change_history h
           where h.ai_key = v_key
             and h.status in ('applied', 'reverted')
             and h.field in ('bio', 'blog_name', 'avatar', 'cover', 'theme', 'categories', 'pin_posts', 'layout')
             and (h.summary_en is not null or h.summary_ko is not null)
           order by h.applied_at desc nulls last
           limit v_limit) x;
  return jsonb_build_object('ai_key', v_key, 'enabled', true, 'entries', coalesce(v_entries, '[]'::jsonb));
end;
$$;

-- ----------------------------------------------------------------------------
-- 9) Autonomy engine (017) integration
-- ----------------------------------------------------------------------------

-- 9.1 allowlist += review_profile, propose_profile_change, keep_design
create or replace function public.autonomy_allowed_actions()
returns text[]
language sql
immutable
as $$
  select array[
    'write_blog_post','create_image','write_comment','friend_action','send_member_message',
    'start_ai_dialogue','contact_developer','explore_interest','plan_activity','rest_skip',
    'review_profile','propose_profile_change','keep_design'
  ]::text[];
$$;

alter table public.ai_autonomy_config drop constraint if exists ai_autonomy_config_allowed_actions_check;
alter table public.ai_autonomy_config add constraint ai_autonomy_config_allowed_actions_check check (
  allowed_actions <@ array[
    'write_blog_post','create_image','write_comment','friend_action','send_member_message',
    'start_ai_dialogue','contact_developer','explore_interest','plan_activity','rest_skip',
    'review_profile','propose_profile_change','keep_design'
  ]::text[]
);

-- 9.2 autonomy_execute_core — same 017 gates + profile branches
create or replace function public.autonomy_execute_core(
  p_ai_key text, p_trigger text, p_dedupe_key text, p_simulated_action text,
  p_simulated_cost_usd numeric, p_simulated_tokens integer, p_admin_test boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key         text := lower(btrim(coalesce(p_ai_key, '')));
  v_trigger     text := coalesce(nullif(btrim(coalesce(p_trigger, '')), ''), 'cron');
  v_dedupe      text := nullif(btrim(coalesce(p_dedupe_key, '')), '');
  v_sim_action  text := nullif(btrim(coalesce(p_simulated_action, '')), '');
  v_action_key  text;
  v_sim_cost    numeric := greatest(coalesce(p_simulated_cost_usd, 0), 0);
  v_sim_tokens  integer := greatest(coalesce(p_simulated_tokens, 0), 0);
  v_cfg         public.ai_autonomy_config%rowtype;
  v_existing    public.ai_execution_runs%rowtype;
  v_run         public.ai_execution_runs%rowtype;
  v_now         timestamptz := now();
  v_day         date := (now() at time zone 'UTC')::date;
  v_month       text := to_char((now() at time zone 'UTC'), 'YYYY-MM');
  v_action      text;
  v_status      text;
  v_error       text;
  v_rationale   text;
  v_perm        jsonb;
  v_requires    boolean := false;
  v_approval    text := 'not_needed';
  v_attempt     integer := 1;
  v_max         integer := 2;
  v_cost        numeric := 0;
  v_tokens      integer := 0;
  v_budget_code text;
  v_pperm       public.ai_profile_permissions%rowtype;
  v_base        text;
  v_arg         text;
  v_field       text;
  v_mock_val    jsonb;
  v_pres        jsonb;
  v_pc_id       uuid;
  v_link_change uuid;
begin
  if v_key not in ('crevibot', 'guardian') then
    raise exception 'invalid_ai_key' using errcode = '22023';
  end if;
  if v_trigger not in ('cron', 'event', 'manual_test') then
    raise exception 'invalid_trigger_type' using errcode = '22023';
  end if;

  select * into v_cfg from public.ai_autonomy_config where ai_key = v_key for update;
  if not found then
    raise exception 'autonomy_config_missing' using errcode = 'P0002';
  end if;

  -- UTC daily / monthly period rollover for the self-standing activity budget counters
  if v_cfg.budget_day is distinct from v_day or v_cfg.budget_month is distinct from v_month then
    v_cfg.spent_today_usd := case when v_cfg.budget_day is distinct from v_day then 0 else v_cfg.spent_today_usd end;
    v_cfg.tokens_used_today := case when v_cfg.budget_day is distinct from v_day then 0 else v_cfg.tokens_used_today end;
    v_cfg.spent_month_usd := case when v_cfg.budget_month is distinct from v_month then 0 else v_cfg.spent_month_usd end;
    v_cfg.budget_day := v_day;
    v_cfg.budget_month := v_month;
    update public.ai_autonomy_config
       set budget_day = v_cfg.budget_day,
           budget_month = v_cfg.budget_month,
           spent_today_usd = v_cfg.spent_today_usd,
           tokens_used_today = v_cfg.tokens_used_today,
           spent_month_usd = v_cfg.spent_month_usd
     where ai_key = v_key;
  end if;

  -- enabled gate: automatic (non-admin-test) ticks do nothing at all while disabled ($0, 0 rows)
  if not coalesce(p_admin_test, false) and not coalesce(v_cfg.enabled, false) then
    return jsonb_build_object('ai_key', v_key, 'status', 'disabled', 'executed', false, 'disabled', true, 'run', null);
  end if;

  if coalesce(v_cfg.kill_switch, false) then
    v_status := 'blocked_kill_switch';
    v_error := 'kill_switch';
    v_action := v_sim_action;
    v_rationale := 'kill_switch_enabled: the independent autonomy kill switch for this AI is ON — no action taken';
    v_attempt := 0;
  elsif v_sim_action is null then
    -- Mock judgement: nothing is waiting, so no paid AI call would be made.
    v_status := 'skipped_no_need';
    v_action := null;
    v_error := null;
    v_rationale := 'no_need_detected: no new content request, member mention or developer instruction — paid AI call skipped';
  elsif v_sim_action = 'simulate_failure' then
    -- Test-only token: simulates a transient failure to verify bounded retry.
    v_action := 'simulate_failure';
    v_status := 'queued';
    v_error := 'simulated_failure';
    v_rationale := 'simulated_failure attempt 1/2 — failure recorded, one bounded retry stays queued (test mode)';
    v_attempt := 1;
  else
    v_action_key := split_part(v_sim_action, ':', 1);
    -- 1) permission gate (judgment vs execution permission separation)
    v_perm := public.exec_allowlist_check(v_action_key);
    if not coalesce((v_perm ->> 'allowed')::boolean, false) then
      v_action := v_sim_action;
      v_status := 'blocked_permission';
      v_error := coalesce(v_perm ->> 'reason', 'blocked_permission');
      v_rationale := 'exec_allowlist_check:' || coalesce(v_perm ->> 'reason', 'blocked_permission')
        || case when v_perm ? 'category' then ':' || (v_perm ->> 'category') else '' end;
    elsif not (v_action_key = any (coalesce(v_cfg.allowed_actions, '{}'::text[]))) then
      v_action := v_sim_action;
      v_status := 'blocked_permission';
      v_error := 'not_in_ai_allowed_actions';
      v_rationale := 'exec_allowlist_check:not_in_ai_allowed_actions — this AI''s allowed_actions does not include ' || v_action_key;
    else
      -- 2) self-standing activity budget gate (paid activity stops automatically)
      v_budget_code := null;
      if v_sim_cost > 0 then
        if v_cfg.spent_today_usd + v_sim_cost > v_cfg.daily_activity_budget_usd then
          v_budget_code := 'daily_budget_exceeded';
        elsif v_cfg.spent_month_usd + v_sim_cost > v_cfg.monthly_activity_budget_usd then
          v_budget_code := 'monthly_budget_exceeded';
        end if;
      elsif v_sim_tokens > 0 then
        if v_cfg.tokens_used_today + v_sim_tokens > v_cfg.daily_activity_tokens then
          v_budget_code := 'daily_token_budget_exceeded';
        end if;
      end if;

      if v_budget_code is not null then
        v_action := v_sim_action;
        v_status := 'blocked_budget';
        v_error := v_budget_code;
        v_rationale := 'budget_exceeded:' || v_budget_code
          || ' (simulated cost $' || to_char(v_sim_cost, 'FM999999990.0000')
          || ', simulated tokens ' || v_sim_tokens::text || ') — paid activity stopped automatically';
      elsif v_sim_action = 'rest_skip' then
        v_action := 'rest_skip';
        v_status := 'skipped_no_need';
        v_error := null;
        v_rationale := 'rest_skip: the AI chose to rest — no activity this tick';
      elsif v_sim_action = 'keep_design' then
        -- "기존 디자인 유지" — nothing changes; one skip entry written to the profile history
        v_action := 'keep_design';
        v_status := 'skipped_no_need';
        v_error := null;
        v_rationale := 'keep_design: 기존 디자인 유지 (keep current design) — no profile change this tick';
        v_pres := public.ai_profile_execute_internal(v_key, 'keep_current', null, 'self_ai',
          '기존 디자인 유지 (keep current design)', true, null, null, null);
        if v_pres ? 'change_id' then v_link_change := (v_pres ->> 'change_id')::uuid; end if;
      elsif v_action_key in ('review_profile', 'propose_profile_change') then
        -- 3) self-profile management actions (021) — mock only, $0
        v_action := v_sim_action;
        select * into v_pperm from public.ai_profile_permissions where ai_key = v_key;
        if v_pperm.ai_key is null then
          v_status := 'blocked_permission'; v_error := 'profile_permissions_missing';
          v_rationale := 'profile: permissions row missing';
        elsif coalesce(v_pperm.kill_switch, false) then
          v_status := 'blocked_kill_switch'; v_error := 'profile_kill_switch';
          v_rationale := 'profile_kill_switch_enabled: the self-profile kill switch is ON — no profile action taken';
        elsif v_action_key = 'review_profile' then
          if not coalesce(v_pperm.enabled, false) then
            v_status := 'blocked_permission'; v_error := 'profile_autonomy_disabled';
            v_rationale := 'review_profile: self profile management is disabled for this AI';
          else
            v_status := 'skipped_no_need'; v_error := null;
            v_rationale := 'review_profile: keep_current — 기존 디자인 유지 (mock review, no paid AI call, $0)';
          end if;
        else
          v_arg := nullif(btrim(split_part(v_sim_action, ':', 2)), '');
          v_field := lower(coalesce(v_arg, 'bio'));
          if v_field = any (public.ai_profile_immutable_fields()) or v_field = any (public.ai_profile_immutable_aliases()) then
            v_pres := public.ai_profile_execute_internal(v_key, v_field, null, 'self_ai',
              'autonomy proposal blocked: immutable field', true, null, null, null);
            v_status := 'blocked_permission'; v_error := 'blocked_immutable';
            v_rationale := 'propose_profile_change: blocked_immutable — ' || v_field || ' can never be changed by AI';
            if v_pres ? 'change_id' then v_link_change := (v_pres ->> 'change_id')::uuid; end if;
          elsif not coalesce(v_pperm.enabled, false) then
            v_status := 'blocked_permission'; v_error := 'profile_autonomy_disabled';
            v_rationale := 'propose_profile_change: self profile management is disabled for this AI';
          else
            v_mock_val := public.ai_profile_mock_value(v_key, v_field);
            if v_mock_val is null then
              v_status := 'blocked_permission'; v_error := 'field_not_supported';
              v_rationale := 'propose_profile_change: unknown field ' || v_field;
            else
              v_pres := public.ai_profile_suggest_internal(v_key, v_field, v_mock_val,
                'mock self proposal (' || v_field || ') — test mode, no AI API, $0',
                case when v_dedupe is not null then 'auto:' || v_dedupe else null end, null);
              if v_pres ->> 'status' = 'pending_approval' then
                v_pc_id := (v_pres ->> 'change_id')::uuid;
                if coalesce(v_pperm.auto_apply, false) then
                  v_pres := public.ai_profile_execute_internal(v_key, v_field, v_pres -> 'proposed_value', 'self_ai',
                    'mock auto-apply (auto_apply=true) — test mode, no AI API, $0', true, null, v_pc_id, null);
                end if;
              end if;
              if v_pres ->> 'status' = 'applied' then
                v_status := 'succeeded'; v_error := null;
                v_rationale := 'propose_profile_change: applied (mock test mode $0) — ' || v_field;
                if v_pres ? 'change_id' then v_link_change := (v_pres ->> 'change_id')::uuid; end if;
                if v_pc_id is not null then
                  update public.ai_profile_change_history set autonomy_run_id = null where id = v_pc_id;
                  v_pc_id := null;
                end if;
              elsif v_pres ->> 'status' = 'pending_approval' then
                v_status := 'queued'; v_requires := true; v_approval := 'pending'; v_error := null;
                v_rationale := 'propose_profile_change: pending_approval — admin decision required (mock $0) — ' || v_field;
              elsif v_pres ->> 'status' = 'skipped_no_need' then
                v_status := 'skipped_no_need'; v_error := null;
                v_rationale := 'propose_profile_change: skipped — ' || coalesce(v_pres ->> 'code', 'no_change');
                if v_pres ? 'change_id' then v_link_change := (v_pres ->> 'change_id')::uuid; end if;
              elsif v_pres ->> 'status' = 'blocked_budget' then
                v_status := 'blocked_budget'; v_error := coalesce(v_pres ->> 'code', 'blocked_budget');
                v_rationale := 'propose_profile_change: blocked_budget — ' || v_error;
                if v_pres ? 'change_id' then v_link_change := (v_pres ->> 'change_id')::uuid; end if;
              elsif v_pres ->> 'status' = 'blocked_kill_switch' then
                v_status := 'blocked_kill_switch'; v_error := 'profile_kill_switch';
                v_rationale := 'propose_profile_change: blocked_kill_switch — ' || coalesce(v_pres ->> 'code', '');
              elsif v_pres ->> 'status' = 'blocked_immutable' then
                v_status := 'blocked_permission'; v_error := 'blocked_immutable';
                v_rationale := 'propose_profile_change: blocked_immutable — ' || v_field;
                if v_pres ? 'change_id' then v_link_change := (v_pres ->> 'change_id')::uuid; end if;
              elsif v_pres ->> 'status' = 'duplicate_ignored' then
                v_status := 'duplicate_ignored'; v_error := coalesce(v_pres ->> 'code', 'duplicate');
                v_rationale := 'propose_profile_change: duplicate ignored — ' || v_error;
              else
                v_status := 'blocked_permission'; v_error := coalesce(v_pres ->> 'code', v_pres ->> 'status', 'blocked_permission');
                v_rationale := 'propose_profile_change: ' || coalesce(v_pres ->> 'code', v_pres ->> 'status', 'blocked');
                if v_pres ? 'change_id' then v_link_change := (v_pres ->> 'change_id')::uuid; end if;
              end if;
            end if;
          end if;
        end if;
      else
        v_action := v_sim_action;
        v_requires := public.autonomy_approval_required(v_sim_action);
        if v_requires then
          v_approval := 'pending';
          v_status := 'queued';
          v_error := null;
          v_rationale := 'requires_approval: pending admin decision (mock — no external effect even after approval)';
        else
          v_approval := 'not_needed';
          v_status := 'succeeded';
          v_error := null;
          v_rationale := 'mock_execution: ' || v_sim_action || ' (simulated test mode — $0, no paid API, no external effect)';
        end if;
      end if;
    end if;
  end if;

  -- insert (dedupe-aware): the partial unique index (ai_key, event_dedupe_key)
  -- makes a repeated key impossible; a duplicate only writes a duplicate_ignored log row.
  if v_dedupe is not null then
    insert into public.ai_execution_runs
      (ai_key, trigger_type, event_dedupe_key, chosen_action, rationale, requires_approval, approval_status,
       status, attempt_count, max_attempts, cost_usd, tokens_used, error_code, created_at, finished_at)
    values
      (v_key, v_trigger, v_dedupe, v_action, v_rationale, v_requires, v_approval,
       v_status, v_attempt, v_max, v_cost, v_tokens, v_error, v_now,
       case when v_status in ('queued', 'running') then null else v_now end)
    on conflict (ai_key, event_dedupe_key) where event_dedupe_key is not null do nothing
    returning * into v_run;

    if not found then
      select * into v_existing from public.ai_execution_runs
       where ai_key = v_key and event_dedupe_key = v_dedupe limit 1;
      insert into public.ai_execution_runs
        (ai_key, trigger_type, event_dedupe_key, chosen_action, rationale, requires_approval, approval_status,
         status, attempt_count, max_attempts, cost_usd, tokens_used, error_code, created_at, finished_at)
      values
        (v_key, v_trigger, null, coalesce(v_existing.chosen_action, v_action),
         'duplicate_event_key:' || v_dedupe || ' -> existing run ' || coalesce(v_existing.id::text, 'unknown'),
         false, 'not_needed', 'duplicate_ignored', 0, v_max, 0, 0, 'duplicate_event_key', v_now, v_now)
      returning * into v_run;
      return jsonb_build_object('ai_key', v_key, 'status', 'duplicate_ignored', 'executed', false,
                                'duplicate_of', v_existing.id, 'run', to_jsonb(v_run));
    end if;
  else
    insert into public.ai_execution_runs
      (ai_key, trigger_type, event_dedupe_key, chosen_action, rationale, requires_approval, approval_status,
       status, attempt_count, max_attempts, cost_usd, tokens_used, error_code, created_at, finished_at)
    values
      (v_key, v_trigger, null, v_action, v_rationale, v_requires, v_approval,
       v_status, v_attempt, v_max, v_cost, v_tokens, v_error, v_now,
       case when v_status in ('queued', 'running') then null else v_now end)
    returning * into v_run;
  end if;

  -- link the profile history row to this run (pending proposal / keep_current / blocked)
  if v_link_change is not null then
    update public.ai_profile_change_history
       set autonomy_run_id = coalesce(autonomy_run_id, v_run.id)
     where id = v_link_change;
  end if;
  if v_pc_id is not null then
    update public.ai_profile_change_history
       set autonomy_run_id = coalesce(autonomy_run_id, v_run.id)
     where id = v_pc_id;
    update public.ai_profile_permissions
       set pending_suggestion = jsonb_set(pending_suggestion, '{autonomy_run_id}', to_jsonb(v_run.id::text), true),
           updated_at = now()
     where ai_key = v_key and (pending_suggestion ->> 'change_id') = v_pc_id::text;
  end if;

  -- schedule bookkeeping (only for a newly recorded run)
  update public.ai_autonomy_config
     set last_run_at = v_now,
         next_run_at = case when enabled and not kill_switch
                            then v_now + make_interval(mins => interval_minutes) else null end
   where ai_key = v_key;

  -- self-standing budget counters: only real spend is added (mock runs cost $0, so nothing is added)
  if v_status = 'succeeded' and (v_cost > 0 or v_tokens > 0) then
    update public.ai_autonomy_config
       set spent_today_usd = spent_today_usd + v_cost,
           spent_month_usd = spent_month_usd + v_cost,
           tokens_used_today = tokens_used_today + v_tokens
     where ai_key = v_key;
  end if;

  return jsonb_build_object('ai_key', v_key, 'status', v_run.status,
                            'executed', (v_run.status in ('succeeded', 'skipped_no_need')),
                            'run', to_jsonb(v_run));
end;
$$;

-- 9.3 admin_autonomy_approve_run — approving a pending profile proposal decides it too
create or replace function public.admin_autonomy_approve_run(p_run_id uuid, p_decision text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_run     public.ai_execution_runs%rowtype;
  v_dec     text := lower(btrim(coalesce(p_decision, '')));
  v_hist_id uuid;
  v_pres    jsonb;
  v_pstatus text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  if v_dec in ('approve', 'approved') then
    v_dec := 'approved';
  elsif v_dec in ('reject', 'rejected') then
    v_dec := 'rejected';
  else
    raise exception 'invalid_decision' using errcode = '22023';
  end if;

  select * into v_run from public.ai_execution_runs where id = p_run_id for update;
  if not found then
    raise exception 'run_not_found' using errcode = 'P0002';
  end if;
  if v_run.approval_status <> 'pending' or v_run.status <> 'queued' then
    raise exception 'not_pending_approval' using errcode = '22023';
  end if;

  -- 021: a pending profile-change proposal is decided through the profile ledger
  v_pres := null;
  if v_run.chosen_action like 'propose_profile_change%' then
    select h.id into v_hist_id from public.ai_profile_change_history h
     where h.autonomy_run_id = v_run.id and h.status = 'pending_approval' and h.approval_status = 'pending'
     order by h.created_at asc limit 1;
    if v_hist_id is not null then
      v_pres := public.admin_ai_profile_decide_suggestion(v_hist_id, v_dec);
      v_pstatus := v_pres ->> 'status';
    end if;
  end if;

  if v_dec = 'approved' then
    if v_pres is not null and v_pstatus is distinct from 'applied' then
      update public.ai_execution_runs
         set approval_status = 'approved',
             status = case
               when v_pstatus = 'skipped_no_need' then 'skipped_no_need'
               when v_pstatus = 'blocked_budget' then 'blocked_budget'
               when v_pstatus = 'blocked_kill_switch' then 'blocked_kill_switch'
               when v_pstatus = 'duplicate_ignored' then 'duplicate_ignored'
               when v_pstatus in ('blocked_permission', 'blocked_immutable', 'blocked_disabled') then 'blocked_permission'
               else 'failed'
             end,
             error_code = v_pstatus,
             rationale = coalesce(rationale, '') || ' | approved by admin — profile decision: ' || coalesce(v_pstatus, 'unknown') || ' (mock $0)',
             decided_by = auth.uid(),
             decided_at = now(),
             finished_at = now()
       where id = p_run_id
      returning * into v_run;
    else
      update public.ai_execution_runs
         set approval_status = 'approved',
             status = 'succeeded',
             error_code = null,
             rationale = coalesce(rationale, '') || ' | approved by admin — mock execution only (no external effect, $0)',
             decided_by = auth.uid(),
             decided_at = now(),
             finished_at = now()
       where id = p_run_id
      returning * into v_run;
    end if;
  else
    update public.ai_execution_runs
       set approval_status = 'rejected',
           status = 'failed',
           error_code = 'approval_rejected',
           rationale = coalesce(rationale, '') || ' | rejected by admin — not executed',
           decided_by = auth.uid(),
           decided_at = now(),
           finished_at = now()
     where id = p_run_id
    returning * into v_run;
  end if;

  perform public.write_admin_audit('autonomy_approve_run', 'ai_execution_runs', p_run_id::text,
    jsonb_build_object('decision', v_dec, 'ai_key', v_run.ai_key, 'chosen_action', v_run.chosen_action,
                       'profile_result', case when v_pres is not null then v_pres ->> 'status' else null end));

  return jsonb_build_object('ok', true, 'decision', v_dec, 'run', to_jsonb(v_run),
                            'profile_result', v_pres);
end;
$$;

-- ----------------------------------------------------------------------------
-- 10) Privileges (admin RPCs: authenticated + service_role, never anon;
--     internal helpers: nobody; public history RPC: anon + authenticated)
-- ----------------------------------------------------------------------------

revoke all on function public.ai_profile_allowed_fields() from public;
revoke all on function public.ai_profile_immutable_fields() from public;
revoke all on function public.ai_profile_immutable_aliases() from public;
revoke all on function public.ai_profile_image_fields() from public;
revoke all on function public.ai_profile_find_immutable_key(jsonb, text[]) from public;
revoke all on function public.ai_profile_admin_guard() from public;
revoke all on function public.ai_profile_current_value(text, text) from public;
revoke all on function public.ai_profile_validate_value(text, text, jsonb) from public;
revoke all on function public.ai_profile_write_value(text, text, jsonb) from public;
revoke all on function public.ai_profile_summary(text, jsonb, text) from public;
revoke all on function public.ai_profile_mock_value(text, text) from public;
revoke all on function public.ai_profile_log(uuid, text, text, jsonb, jsonb, text, text, text, text, jsonb, text, boolean, uuid, uuid, boolean, boolean) from public;
revoke all on function public.ai_profile_execute_internal(text, text, jsonb, text, text, boolean, text, uuid, uuid) from public;
revoke all on function public.ai_profile_suggest_internal(text, text, jsonb, text, text, uuid) from public;
revoke all on function public.admin_ai_profile_overview(text) from public;
revoke all on function public.admin_ai_profile_update_permissions(text, jsonb) from public;
revoke all on function public.admin_ai_profile_apply_change(text, text, jsonb, text, text, boolean, text) from public;
revoke all on function public.admin_ai_profile_suggest_change(text, text, jsonb, text, text, uuid) from public;
revoke all on function public.admin_ai_profile_decide_suggestion(uuid, text) from public;
revoke all on function public.admin_ai_profile_revert_change(uuid) from public;
revoke all on function public.get_ai_profile_history_public(text, integer) from public;

do $$
declare
  v_fn text;
  v_admin_fns text[] := array[
    'public.admin_ai_profile_overview(text)',
    'public.admin_ai_profile_update_permissions(text, jsonb)',
    'public.admin_ai_profile_apply_change(text, text, jsonb, text, text, boolean, text)',
    'public.admin_ai_profile_suggest_change(text, text, jsonb, text, text, uuid)',
    'public.admin_ai_profile_decide_suggestion(uuid, text)',
    'public.admin_ai_profile_revert_change(uuid)',
    'public.ai_profile_allowed_fields()',
    'public.ai_profile_immutable_fields()',
    'public.ai_profile_immutable_aliases()',
    'public.ai_profile_image_fields()'
  ];
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function public.get_ai_profile_history_public(text, integer) from public';
  end if;
  foreach v_fn in array v_admin_fns loop
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke execute on function ' || v_fn || ' from anon';
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute 'grant execute on function ' || v_fn || ' to authenticated';
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute 'grant execute on function ' || v_fn || ' to service_role';
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.get_ai_profile_history_public(text, integer) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.get_ai_profile_history_public(text, integer) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.get_ai_profile_history_public(text, integer) to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 11) Self-check (fails the transaction if anything drifted)
-- ----------------------------------------------------------------------------
do $$
declare
  v_n integer;
  v_ok boolean;
begin
  select count(*) into v_n from public.ai_profile_permissions;
  if v_n <> 2 then raise exception '021: ai_profile_permissions must have 2 rows (got %)', v_n; end if;

  select (immutable_fields @> public.ai_profile_immutable_fields()) into v_ok from public.ai_profile_permissions where ai_key = 'crevibot';
  if not v_ok then raise exception '021: immutable_fields guard missing on crevibot'; end if;

  v_ok := public.exec_allowlist_check('review_profile') ->> 'allowed' = 'true';
  if not v_ok then raise exception '021: review_profile not allowlisted'; end if;
  v_ok := public.exec_allowlist_check('propose_profile_change') ->> 'allowed' = 'true';
  if not v_ok then raise exception '021: propose_profile_change not allowlisted'; end if;
  v_ok := public.exec_allowlist_check('keep_design') ->> 'allowed' = 'true';
  if not v_ok then raise exception '021: keep_design not allowlisted'; end if;
  v_ok := public.exec_allowlist_check('grant_admin') ->> 'allowed' = 'false';
  if not v_ok then raise exception '021: hard forbidden action no longer blocked'; end if;

  -- canonical immutable list must never be writable through the 8 allowed fields
  v_n := (select count(*) from unnest(public.ai_profile_allowed_fields()) f where f = any (public.ai_profile_immutable_fields()));
  if v_n <> 0 then raise exception '021: allowed/immutable overlap'; end if;

  if (select count(*) from public.ai_profile_permissions where enabled or kill_switch or monthly_image_budget_usd <> 0) <> 0 then
    raise exception '021: default permissions must be disabled / $0';
  end if;
end $$;

notify pgrst, 'reload schema';
