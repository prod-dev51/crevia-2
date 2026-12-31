-- ============================================================================
-- Crevia 2.0 — 024 · Crevia Guardian Signup / Blog-Application Review Delegation
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycxjiqyzdgbndr).
-- Apply:  AFTER 000 → 023. Safe to run any number of times (idempotent).
--         No existing table / column / row is dropped or deleted.
--
-- What this adds
--   1) guardian_review_policy (singleton) — admin-only policy & kill switch:
--        auto_review_enabled (default true), review_mode ('rule_based' default,
--        optional 'mock_ai_advisory'), max_auto_approve_per_hour,
--        ip_burst_hold_threshold, vpn_action = 'hold' (never reject),
--        foreign_country_action ('hold' | 'flag_only'), home_country_code,
--        captcha_provider ('none' default → logged as not_configured),
--        country_only_never_reject / ip_only_never_reject (locked true),
--        policy_version, updated_by, updated_at.
--   2) guardian_signup_reviews — append-only review log per signup request:
--        review_engine ('rule_based' | 'mock_ai' | 'admin_override'),
--        decision ('approved' | 'held' | 'rejected'), applied flag
--        (mock_ai advisory rows are applied = false and NEVER change a request),
--        policy_version, risk_score, signals jsonb, reason_code / reason_ko /
--        reason_en, ai_note (null unless mock_ai), reviewed_by, created_at.
--   3) signup_request_appeals — applicant appeals for held / rejected requests:
--        one active pending appeal per request, admin response + resolution.
--   4) signup_requests.status gains 'held'; one-active-request index and
--        submit_signup_request() treat pending + held the same (no double submit).
--   5) RPCs:
--        · guardian_evaluate_signup_request(p_request_id)  [service_role / admin]
--        · get_guardian_review_public_info()               [anon + authenticated]
--        · get_my_guardian_review(p_request_id)            [authenticated owner]
--        · submit_signup_appeal(p_request_id, p_message)   [authenticated owner]
--        · admin_get_guardian_review_overview()            [admin only]
--        · admin_update_guardian_review_policy(p_patch)    [admin only]
--        · admin_override_signup_review(...)               [admin only]
--        · admin_resolve_signup_appeal(...)                [admin only]
--   6) Hard policy (enforced in DB check constraints, trigger guards and code):
--        · IP, VPN/proxy and country code alone can NEVER reject a request.
--          They may only hold it (held) for additional verification / review.
--        · AI / Guardian contexts cannot modify review policies or permissions:
--          guardian_review_policy is admin-only (RLS + trigger + no grants),
--          and the »guardian account is role 'user' (not admin).
--        · Honest labeling: rule-based review is recorded as 'rule_based';
--          mock AI advisory is a separate, simulated row ('mock_ai', applied=false)
--          and no real AI model is connected. Cost: $0.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) guardian_review_policy — singleton policy + kill switch
-- ----------------------------------------------------------------------------

create table if not exists public.guardian_review_policy (
  id                         smallint primary key default 1 check (id = 1),
  auto_review_enabled        boolean not null default true,
  review_mode                text not null default 'rule_based'
                               check (review_mode in ('rule_based', 'mock_ai_advisory')),
  max_auto_approve_per_hour  integer not null default 20 check (max_auto_approve_per_hour >= 0 and max_auto_approve_per_hour <= 500),
  ip_burst_hold_threshold    integer not null default 3  check (ip_burst_hold_threshold >= 1 and ip_burst_hold_threshold <= 100),
  vpn_action                 text not null default 'hold' check (vpn_action = 'hold'),
  foreign_country_action     text not null default 'hold' check (foreign_country_action in ('hold', 'flag_only')),
  home_country_code          text not null default 'KR' check (home_country_code ~ '^[A-Z]{2}$'),
  captcha_provider           text not null default 'none'
                               check (captcha_provider in ('none', 'hcaptcha', 'turnstile', 'recaptcha_v2')),
  country_only_never_reject  boolean not null default true check (country_only_never_reject = true),
  ip_only_never_reject       boolean not null default true check (ip_only_never_reject = true),
  policy_version             integer not null default 1 check (policy_version >= 1),
  notes                      text not null default 'Server-side rule-based review only ($0). No real AI model is connected; mock_ai advisory is simulated and never applied.'
                               check (char_length(notes) <= 1000),
  updated_by                 uuid references public.profiles(id) on delete set null,
  updated_at                 timestamptz not null default now()
);

comment on table public.guardian_review_policy is
  'Singleton review policy for Crevia Guardian signup review (id=1). Admin-only (RLS + trigger guard + no authenticated table grants). vpn_action can only be hold and country/ip_only_never_reject are locked true — IP, VPN or country alone can never reject.';
comment on column public.guardian_review_policy.review_mode is
  'rule_based = rule-based server review only (default). mock_ai_advisory = additionally logs a clearly labelled simulated advisory row (applied=false, never changes the decision). No real LLM is called.';
comment on column public.guardian_review_policy.captcha_provider is
  'none = CAPTCHA not configured → logged as not_configured and not enforced. Any real provider → a recent passed captcha_event is required (otherwise held).';

insert into public.guardian_review_policy (id) values (1) on conflict (id) do nothing;

-- Guard trigger: policy table can only be changed by an admin or trusted server context,
-- and the hard guardrails can never be turned off.
create or replace function public.guardian_review_policy_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not (public.is_privileged_context() or public.is_admin()) then
    raise exception 'admin_only: guardian_review_policy is admin-managed' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    if new.country_only_never_reject is distinct from true
       or new.ip_only_never_reject is distinct from true
       or new.vpn_action is distinct from 'hold' then
      raise exception 'policy_guardrail_immutable' using errcode = '42501';
    end if;
    if new.policy_version < old.policy_version then
      raise exception 'policy_version_cannot_decrease' using errcode = 'P0001';
    end if;
    new.updated_at := now();
  elsif tg_op = 'INSERT' then
    if new.country_only_never_reject is distinct from true
       or new.ip_only_never_reject is distinct from true
       or new.vpn_action is distinct from 'hold' then
      raise exception 'policy_guardrail_immutable' using errcode = '42501';
    end if;
    new.updated_at := now();
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists guardian_review_policy_guard on public.guardian_review_policy;
create trigger guardian_review_policy_guard
  before insert or update or delete on public.guardian_review_policy
  for each row execute function public.guardian_review_policy_guard();

alter table public.guardian_review_policy enable row level security;

drop policy if exists guardian_review_policy_admin_all on public.guardian_review_policy;
create policy guardian_review_policy_admin_all on public.guardian_review_policy
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.guardian_review_policy from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.guardian_review_policy from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table public.guardian_review_policy from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant select on table public.guardian_review_policy to service_role'; end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2) guardian_signup_reviews — append-only review log (honest engine labels)
-- ----------------------------------------------------------------------------

create table if not exists public.guardian_signup_reviews (
  id             uuid primary key default gen_random_uuid(),
  request_id     uuid not null references public.signup_requests(id) on delete cascade,
  user_id        uuid not null references public.profiles(id) on delete cascade,
  review_engine  text not null check (review_engine in ('rule_based', 'mock_ai', 'admin_override')),
  policy_version integer not null default 1 check (policy_version >= 1),
  decision       text not null check (decision in ('approved', 'held', 'rejected')),
  applied        boolean not null default true,
  risk_score     integer not null default 0 check (risk_score >= 0 and risk_score <= 100),
  signals        jsonb not null default '{}'::jsonb,
  reason_code    text not null default 'auto_approved',
  reason_ko      text not null default '',
  reason_en      text not null default '',
  ai_note        text,
  reviewed_by    uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now()
);

comment on table public.guardian_signup_reviews is
  'Append-only review log for signup requests. review_engine honestly labels who decided: rule_based (server-side rules, $0), mock_ai (simulated advisory only — applied=false, never changes a request, ai_note explains), admin_override (human admin). Applicants can read only their own safe summary columns via RLS + column grants; signals/risk_score are admin-only.';

create index if not exists guardian_signup_reviews_request_idx on public.guardian_signup_reviews(request_id, created_at desc);
create index if not exists guardian_signup_reviews_user_idx on public.guardian_signup_reviews(user_id, created_at desc);
create index if not exists guardian_signup_reviews_engine_idx on public.guardian_signup_reviews(review_engine, decision, created_at desc);

-- Append-only: no UPDATE through any API; DELETE only in a privileged/server context.
create or replace function public.guardian_signup_reviews_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'guardian_review_append_only' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' and not public.is_privileged_context() then
    raise exception 'guardian_review_append_only' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists guardian_signup_reviews_guard on public.guardian_signup_reviews;
create trigger guardian_signup_reviews_guard
  before update or delete on public.guardian_signup_reviews
  for each row execute function public.guardian_signup_reviews_guard();

alter table public.guardian_signup_reviews enable row level security;

drop policy if exists guardian_signup_reviews_select_own_or_admin on public.guardian_signup_reviews;
create policy guardian_signup_reviews_select_own_or_admin on public.guardian_signup_reviews
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

do $$
begin
  execute 'revoke all on table public.guardian_signup_reviews from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.guardian_signup_reviews from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.guardian_signup_reviews from authenticated';
    -- Column-level SELECT: only the applicant-safe summary columns (never signals, risk_score, reviewed_by).
    execute 'grant select (id, request_id, user_id, review_engine, policy_version, decision, applied, reason_code, reason_ko, reason_en, ai_note, created_at) on table public.guardian_signup_reviews to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select on table public.guardian_signup_reviews to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3) signup_request_appeals — appeal flow for held / rejected applicants
-- ----------------------------------------------------------------------------

create table if not exists public.signup_request_appeals (
  id             uuid primary key default gen_random_uuid(),
  request_id     uuid not null references public.signup_requests(id) on delete cascade,
  user_id        uuid not null references public.profiles(id) on delete cascade,
  message        text not null check (char_length(message) between 10 and 2000),
  status         text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  admin_response text check (admin_response is null or char_length(admin_response) <= 2000),
  resolved_by    uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  resolved_at    timestamptz
);

comment on table public.signup_request_appeals is
  'Applicant appeals for a held or rejected signup request. One active pending appeal per request (partial unique index). Submitted only through submit_signup_appeal(); resolved only by an admin through admin_resolve_signup_appeal().';

create index if not exists signup_request_appeals_request_idx on public.signup_request_appeals(request_id, created_at desc);
create index if not exists signup_request_appeals_status_idx on public.signup_request_appeals(status, created_at desc);
drop index if exists public.signup_request_appeals_one_pending;
create unique index signup_request_appeals_one_pending
  on public.signup_request_appeals(request_id) where status = 'pending';

alter table public.signup_request_appeals enable row level security;

drop policy if exists signup_request_appeals_select_own_or_admin on public.signup_request_appeals;
create policy signup_request_appeals_select_own_or_admin on public.signup_request_appeals
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

do $$
begin
  execute 'revoke all on table public.signup_request_appeals from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.signup_request_appeals from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.signup_request_appeals from authenticated';
    execute 'grant select on table public.signup_request_appeals to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select on table public.signup_request_appeals to service_role';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 4) signup_requests.status gains 'held' + one-active-request index / RPC
-- ----------------------------------------------------------------------------

do $$
declare
  v_def text;
begin
  select pg_get_constraintdef(c.oid) into v_def
    from pg_constraint c
   where c.conrelid = 'public.signup_requests'::regclass
     and c.conname = 'signup_requests_status_check';
  if v_def is null or position('held' in v_def) = 0 then
    execute 'alter table public.signup_requests drop constraint if exists signup_requests_status_check';
    execute 'alter table public.signup_requests add constraint signup_requests_status_check check (status in (''pending'',''held'',''approved'',''rejected'',''withdrawn''))';
  end if;
end $$;

-- One active (pending or held) request per user — a held applicant cannot double-submit.
drop index if exists public.signup_requests_one_pending_per_user;
create unique index signup_requests_one_pending_per_user
  on public.signup_requests(user_id) where status in ('pending', 'held');

-- 4.1 submit_signup_request — same as 000, except an existing 'held' request also blocks a duplicate.
create or replace function public.submit_signup_request(
  p_requested_handle text,
  p_display_name text default null,
  p_reason text default null,
  p_ip_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_ps public.platform_settings%rowtype;
  v_handle text;
  v_related integer;
  v_dup boolean;
  v_over boolean;
  v_req_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;
  if v_prof.status in ('suspended','banned','deleted') then
    raise exception 'account_suspended' using errcode = '42501';
  end if;
  if exists (select 1 from public.blogs where owner_id = v_uid) then
    raise exception 'already_has_blog' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.signup_requests where user_id = v_uid and status in ('pending','held')) then
    raise exception 'signup_request_already_pending' using errcode = 'P0001';
  end if;
  if p_ip_hash is null or char_length(p_ip_hash) < 16 then
    raise exception 'ip_hash_required' using errcode = 'P0001';
  end if;

  v_handle := lower(nullif(trim(coalesce(p_requested_handle, '')), ''));
  if v_handle is not null then
    if v_handle !~ '^[a-z0-9_]{3,24}$' then
      raise exception 'invalid_handle' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.profiles where handle = v_handle and id <> v_uid) then
      raise exception 'handle_taken' using errcode = 'P0001';
    end if;
  end if;

  select * into v_ps from public.platform_settings where id = 1;
  if not coalesce(v_ps.signup_open, true) then
    raise exception 'signup_closed' using errcode = 'P0001';
  end if;

  -- Same-IP-hash correlation is a WARNING signal only, never proof of same person.
  select count(distinct user_id) into v_related
    from public.signup_requests
   where ip_hash = p_ip_hash
     and user_id <> v_uid
     and status in ('pending','held','approved');

  v_dup := v_related > 0;
  v_over := (v_related + 1) > v_ps.max_accounts_per_person;

  insert into public.signup_requests (
    user_id, email, requested_handle, display_name, reason,
    ip_hash, ip_duplicate_flag, ip_related_request_count, ip_over_account_limit
  ) values (
    v_uid, v_prof.email, v_handle,
    coalesce(nullif(trim(coalesce(p_display_name, '')), ''), v_prof.display_name),
    nullif(left(trim(coalesce(p_reason, '')), 1000), ''),
    p_ip_hash, v_dup, v_related, v_over
  ) returning id into v_req_id;

  return jsonb_build_object(
    'request_id', v_req_id,
    'status', 'pending',
    'ip_duplicate_flag', v_dup,
    'ip_related_request_count', v_related,
    'ip_over_account_limit', v_over,
    'max_accounts_per_person', v_ps.max_accounts_per_person
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 5) Reason text catalog (user-friendly EN / KO)
-- ----------------------------------------------------------------------------

create or replace function public.guardian_reason_text(p_code text, p_lang text, p_handle text default null)
returns text
language sql
immutable
as $$
  select case when lower(coalesce(p_lang,'en')) = 'ko' then
    case p_code
      when 'auto_approved' then '간단한 규칙 기반 자동 심사를 통과해 승인되었어요. 이제 블로그를 만들 수 있어요.'
      when 'missing_required_fields' then '핸들이나 표시 이름 같은 필수 정보가 비어 있어요. 정보를 보완하거나 이의를 신청해 주세요.'
      when 'email_not_verified' then '이메일 인증이 아직 끝나지 않았어요. 받은편지함의 인증 링크를 누른 뒤 이의를 신청해 주세요.'
      when 'captcha_required' then '요청을 승인하기 전에 자동화 방지(CAPTCHA) 확인이 필요해요.'
      when 'signup_closed' then '현재 신규 가입이 닫혀 있어요. 요청이 보류 상태로 남아요.'
      when 'handle_taken' then '요청한 핸들 ' || coalesce('»' || p_handle || ' ', '') || '은(는) 이미 다른 계정에서 사용 중이에요. 다른 핸들을 고르거나 이의를 신청해 주세요.'
      when 'duplicate_request' then '이 계정에 이미 진행 중인 승인 요청이 있어요.'
      when 'duplicate_email' then '같은 이메일을 쓰는 다른 계정이나 요청이 있어요 — 추가 확인이 필요해요.'
      when 'burst_signup_pattern' then '짧은 시간에 같은 네트워크에서 여러 가입 요청이 있었어요. 단순 신호일 뿐이며, 개발자가 확인하거나 이의를 신청할 수 있어요.'
      when 'shared_ip_account_limit' then '이 네트워크에서 허용된 계정 수 상한에 도달했어요. 개발자의 공유 네트워크 예외 승인이 필요해요.'
      when 'vpn_flagged' then 'VPN 또는 프록시 연결이 감지됐어요. VPN·IP만으로는 절대 거절하지 않아요 — 추가 확인만 요청드려요.'
      when 'foreign_country_additional_check' then '접속 국가가 서비스 주요 지역과 달라요. 국가만으로는 절대 거절하지 않아요 — 추가 확인만 요청드려요.'
      when 'beta_capacity_full' then '베타 정원이 가득 찼어요. 자리가 나거나 개발자가 확인할 때까지 요청이 보류 상태로 남아요.'
      when 'auto_approve_hourly_limit' then '시간당 자동 승인 한도에 도달해 개발자가 확인할 예정이에요.'
      when 'reserved_or_impersonation_handle' then '요청한 핸들이나 표시 이름에 예약된 이름 또는 공식 브랜드 이름이 들어 있어요. 그대로는 승인할 수 없어요 — 다른 핸들을 고르거나 이의를 신청해 주세요.'
      when 'admin_override' then '관리자가 심사 결정을 직접 수정했어요.'
      when 'mock_ai_advisory' then '모의 AI 권고(시뮬레이션 — 실제 AI 모델 호출 없음, $0): 참고용이며 결정에는 적용되지 않았어요.'
      else '추가 확인이 필요해요. 이의를 신청하면 개발자가 직접 확인해요.'
    end
  else
    case p_code
      when 'auto_approved' then 'Approved automatically by Crevia Guardian’s server-side rule-based review. You can create your blog now.'
      when 'missing_required_fields' then 'Some required details (handle or display name) are missing. Please add them or send an appeal.'
      when 'email_not_verified' then 'Your email address isn’t verified yet. Open the verification link in your inbox, then send an appeal.'
      when 'captcha_required' then 'Additional bot-prevention verification (CAPTCHA) is required before this request can be approved.'
      when 'signup_closed' then 'New signups are currently closed. Your request stays on hold for now.'
      when 'handle_taken' then 'The requested handle ' || coalesce('»' || p_handle || ' ', '') || 'is already in use by another account. Choose a different handle or send an appeal.'
      when 'duplicate_request' then 'An earlier active request already exists for this account.'
      when 'duplicate_email' then 'Another account or request already uses this email address — a quick additional verification is needed.'
      when 'burst_signup_pattern' then 'Several signup requests came from the same network in a short time. This is only a signal, not an accusation — a developer will review, or you can send an appeal.'
      when 'shared_ip_account_limit' then 'This network already has the maximum number of accounts allowed per person. A shared-network exception from the developer is needed.'
      when 'vpn_flagged' then 'A VPN or proxy connection was detected. VPN/IP alone never rejects a request — this only asks for additional verification.'
      when 'foreign_country_additional_check' then 'Your connection country differs from the main service region. Country alone never rejects a request — this only asks for additional verification.'
      when 'beta_capacity_full' then 'The beta is currently full (member cap reached). Your request stays on hold until a seat opens or a developer reviews it.'
      when 'auto_approve_hourly_limit' then 'The hourly automatic approval limit was reached, so a developer will review this request.'
      when 'reserved_or_impersonation_handle' then 'The requested handle or display name uses a reserved or official brand name. This can’t be approved as-is — choose a different handle or send an appeal.'
      when 'admin_override' then 'An administrator directly updated this review decision.'
      when 'mock_ai_advisory' then 'Mock AI advisory (simulated — no real AI model call, $0): reference only, never applied to the decision.'
      else 'Additional verification is needed. Send an appeal and a developer will review your request directly.'
    end
  end;
$$;

-- ----------------------------------------------------------------------------
-- 6) Internal approval helper — mirrors approve_signup_request() exactly,
--    except reviewed_by is the given reviewer (Guardian official account or admin).
-- ----------------------------------------------------------------------------

create or replace function public.guardian_apply_signup_approval(
  p_request_id uuid,
  p_reviewer uuid,
  p_note text default null,
  p_allow_shared_ip boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req public.signup_requests%rowtype;
  v_active integer;
  v_handle text;
  v_slug text;
  v_name text;
  v_blog_id uuid;
  v_existing uuid;
begin
  select * into v_req from public.signup_requests where id = p_request_id for update;
  if not found then
    raise exception 'signup_request_not_found' using errcode = 'P0001';
  end if;

  if v_req.status = 'approved' then
    select id into v_existing from public.blogs where owner_id = v_req.user_id;
    return v_existing;
  end if;

  if v_req.ip_over_account_limit
     and not (v_req.ip_exception_approved or coalesce(p_allow_shared_ip, false)) then
    raise exception 'ip_account_limit_exceeded_requires_exception' using errcode = 'P0001';
  end if;

  -- Same beta seat cap as approve_signup_request / enforce_beta_member_cap (human members only).
  select count(*) into v_active
    from public.profiles
   where status = 'active' and role = 'user'
     and coalesce(account_type, 'human') = 'human'
     and id <> v_req.user_id;
  declare
    v_cap integer;
  begin
    select max_beta_members into v_cap from public.platform_settings where id = 1;
    if v_active >= coalesce(v_cap, 0) then
      raise exception 'beta_member_cap_reached: % active beta members (limit %)', v_active, coalesce(v_cap, 0)
        using errcode = 'P0001';
    end if;
  end;

  select coalesce(nullif(v_req.requested_handle, ''), p.handle, 'user_' || substr(replace(v_req.user_id::text, '-', ''), 1, 8))
    into v_handle
    from public.profiles p where p.id = v_req.user_id;

  if exists (select 1 from public.profiles where handle = v_handle and id <> v_req.user_id) then
    v_handle := v_handle || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
  end if;

  perform set_config('app.internal_write', 'on', true);
  update public.profiles
     set status = 'active',
         handle = coalesce(handle, v_handle),
         display_name = coalesce(nullif(v_req.display_name, ''), nullif(display_name, ''), v_handle)
   where id = v_req.user_id;
  perform set_config('app.internal_write', 'off', true);

  v_name := coalesce(nullif(v_req.display_name, ''), nullif((select display_name from public.profiles where id = v_req.user_id), ''), '@' || v_handle);
  v_slug := regexp_replace(lower(coalesce(nullif(v_req.requested_handle, ''), v_handle)), '[^a-z0-9-]', '-', 'g');
  v_slug := trim(both '-' from v_slug);
  if char_length(v_slug) < 3 then
    v_slug := 'blog-' || substr(replace(v_req.user_id::text, '-', ''), 1, 8);
  end if;
  v_slug := left(v_slug, 26);
  while exists (select 1 from public.blogs where slug = v_slug) loop
    v_slug := left(v_slug, 26) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
  end loop;

  insert into public.blogs (owner_id, name, slug, tagline)
  values (v_req.user_id, left(v_name, 80), v_slug, 'My Crevia space')
  returning id into v_blog_id;

  update public.signup_requests
     set status = 'approved',
         admin_note = coalesce(nullif(p_note, ''), admin_note),
         reviewed_by = coalesce(p_reviewer, auth.uid()),
         reviewed_at = now(),
         ip_exception_approved = ip_exception_approved or coalesce(p_allow_shared_ip, false),
         ip_exception_note = case when p_allow_shared_ip
                                  then coalesce(nullif(p_note, ''), ip_exception_note)
                                  else ip_exception_note end
   where id = p_request_id;

  perform public.notify_user(
    v_req.user_id, 'signup_request',
    'Your Crevia 2.0 beta account was approved',
    'Your blog is ready. Welcome to Crevia 2.0!',
    '/my-blog',
    jsonb_build_object('request_id', p_request_id, 'blog_id', v_blog_id)
  );

  return v_blog_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7) guardian_evaluate_signup_request(p_request_id)
--    Rule-based server review under the locked singleton policy.
--    EXECUTE: service_role (Edge Function) + authenticated (admin-only inside).
-- ----------------------------------------------------------------------------

create or replace function public.guardian_evaluate_signup_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pol public.guardian_review_policy%rowtype;
  v_req public.signup_requests%rowtype;
  v_prof public.profiles%rowtype;
  v_ps public.platform_settings%rowtype;
  v_email_confirmed timestamptz;
  v_handle text;
  v_display text;
  v_email_verified boolean;
  v_captcha_enforced boolean;
  v_captcha_status text;
  v_reserved boolean;
  v_impersonation boolean;
  v_handle_taken boolean;
  v_dup_req boolean;
  v_dup_email boolean;
  v_ip_window integer;
  v_burst boolean;
  v_vpn boolean;
  v_country text;
  v_country_status text;
  v_foreign boolean;
  v_missing_handle boolean;
  v_missing_display boolean;
  v_signup_open boolean;
  v_active_human integer;
  v_cap integer;
  v_cap_reached boolean;
  v_approved_hour integer;
  v_hourly_limit boolean;
  v_decision text := 'approved';
  v_reason_code text := 'auto_approved';
  v_reason_ko text;
  v_reason_en text;
  v_score integer := 0;
  v_signals jsonb;
  v_review_id uuid;
  v_advisory_id uuid;
  v_blog_id uuid;
  v_reviewer uuid;
  v_last public.guardian_signup_reviews%rowtype;
  v_lang text;
  v_req_status text;
begin
  if not (public.is_privileged_context() or public.is_admin()) then
    raise exception 'admin_or_service_role_only' using errcode = '42501';
  end if;

  select * into v_pol from public.guardian_review_policy where id = 1;
  if not found then
    insert into public.guardian_review_policy (id) values (1) on conflict (id) do nothing;
    select * into v_pol from public.guardian_review_policy where id = 1;
  end if;

  select * into v_req from public.signup_requests where id = p_request_id for update;
  if not found then
    raise exception 'signup_request_not_found' using errcode = 'P0001';
  end if;

  -- Idempotent: only a pending request is evaluated. Anything else returns its existing outcome.
  if v_req.status <> 'pending' then
    select * into v_last from public.guardian_signup_reviews
     where request_id = p_request_id and applied = true
       and review_engine in ('rule_based', 'admin_override')
     order by created_at desc limit 1;
    return jsonb_build_object(
      'ok', true, 'already_decided', true, 'paused', false,
      'request_id', p_request_id, 'request_status', v_req.status,
      'decision', coalesce(v_last.decision, v_req.status),
      'review_engine', v_last.review_engine,
      'reason_code', v_last.reason_code,
      'reason_ko', v_last.reason_ko, 'reason_en', v_last.reason_en,
      'policy_version', v_pol.policy_version, 'review_mode', v_pol.review_mode,
      'auto_review_enabled', v_pol.auto_review_enabled,
      'applied', true, 'advisory_id', null, 'blog_id', null
    );
  end if;

  -- Kill switch: auto-review paused → request stays pending for manual developer review.
  if not coalesce(v_pol.auto_review_enabled, true) then
    return jsonb_build_object(
      'ok', true, 'already_decided', false, 'paused', true,
      'request_id', p_request_id, 'request_status', v_req.status,
      'decision', null, 'review_engine', null,
      'reason_code', 'auto_review_paused',
      'reason_ko', '자동 심사가 관리자에 의해 일시 중지됐어요. 개발자가 직접 확인한 뒤 결정해요.',
      'reason_en', 'Automatic review is paused by the admin. A developer will review this request manually.',
      'policy_version', v_pol.policy_version, 'review_mode', v_pol.review_mode,
      'auto_review_enabled', false, 'applied', false, 'advisory_id', null, 'blog_id', null
    );
  end if;

  select * into v_prof from public.profiles where id = v_req.user_id;
  select * into v_ps from public.platform_settings where id = 1;
  select u.email_confirmed_at into v_email_confirmed from auth.users u where u.id = v_req.user_id;

  v_lang := case when lower(coalesce(v_prof.language_code, 'en')) = 'ko' then 'ko' else 'en' end;
  v_email_verified := v_email_confirmed is not null;
  v_handle := lower(nullif(trim(coalesce(v_req.requested_handle, '')), ''));
  v_display := trim(coalesce(v_req.display_name, v_prof.display_name, ''));

  v_missing_handle := v_handle is null;
  v_missing_display := v_display = '';
  v_reserved := v_handle is not null and exists (select 1 from public.handle_reserved r where r.handle = v_handle);
  v_impersonation := v_display <> '' and v_display ~* '(crevibot|crevia[ _-]?official|crevia[ _-]?guardian|crevi[ _-]?guardian)';
  v_handle_taken := v_handle is not null and exists (select 1 from public.profiles p where p.id <> v_req.user_id and p.handle = v_handle);
  v_dup_req := exists (select 1 from public.signup_requests r where r.id <> v_req.id and r.user_id = v_req.user_id and r.status in ('pending', 'held', 'approved'));
  v_dup_email := exists (select 1 from public.profiles p where p.id <> v_req.user_id and lower(p.email) = lower(v_req.email))
    or exists (select 1 from public.signup_requests r where r.id <> v_req.id and r.user_id <> v_req.user_id and lower(r.email) = lower(v_req.email) and r.status in ('pending', 'held', 'approved'));

  if v_req.ip_hash is not null then
    select count(*) into v_ip_window from public.signup_requests r
     where r.ip_hash = v_req.ip_hash and r.created_at >= now() - interval '1 hour';
  else
    v_ip_window := 1;
  end if;
  v_burst := coalesce(v_ip_window, 0) >= greatest(coalesce(v_pol.ip_burst_hold_threshold, 3), 1);

  v_captcha_enforced := coalesce(v_pol.captcha_provider, 'none') <> 'none';
  if not v_captcha_enforced then
    v_captcha_status := 'not_configured';
  elsif exists (
    select 1 from public.captcha_events ce
     where ce.outcome = 'passed' and ce.trigger_reason = 'signup'
       and ce.created_at >= now() - interval '7 days'
  ) then
    v_captcha_status := 'passed';
  else
    v_captcha_status := 'required';
  end if;

  v_vpn := coalesce(v_prof.country_status, 'unverified') = 'vpn_flagged';
  v_country := v_prof.country_code;
  v_country_status := coalesce(v_prof.country_status, 'unverified');
  v_foreign := v_country is not null and v_country <> v_pol.home_country_code;
  v_signup_open := coalesce(v_ps.signup_open, true);

  select count(*) into v_active_human from public.profiles p
   where p.status = 'active' and p.role = 'user'
     and coalesce(p.account_type, 'human') = 'human'
     and p.id <> v_req.user_id;
  v_cap := coalesce(v_ps.max_beta_members, 0);
  v_cap_reached := v_active_human >= v_cap;

  select count(*) into v_approved_hour from public.guardian_signup_reviews gr
   where gr.review_engine = 'rule_based' and gr.applied = true and gr.decision = 'approved'
     and gr.created_at >= now() - interval '1 hour';
  v_hourly_limit := v_approved_hour >= greatest(coalesce(v_pol.max_auto_approve_per_hour, 20), 0);

  -- Decision order. Hard policy: IP / VPN / country alone NEVER reject — they only hold.
  if v_reserved or v_impersonation then
    v_decision := 'rejected'; v_reason_code := 'reserved_or_impersonation_handle';
  elsif v_missing_handle or v_missing_display then
    v_decision := 'held'; v_reason_code := 'missing_required_fields';
  elsif not v_email_verified then
    v_decision := 'held'; v_reason_code := 'email_not_verified';
  elsif v_captcha_status = 'required' then
    v_decision := 'held'; v_reason_code := 'captcha_required';
  elsif not v_signup_open then
    v_decision := 'held'; v_reason_code := 'signup_closed';
  elsif v_dup_req then
    v_decision := 'held'; v_reason_code := 'duplicate_request';
  elsif v_handle_taken then
    v_decision := 'held'; v_reason_code := 'handle_taken';
  elsif v_dup_email then
    v_decision := 'held'; v_reason_code := 'duplicate_email';
  elsif v_burst then
    v_decision := 'held'; v_reason_code := 'burst_signup_pattern';
  elsif coalesce(v_req.ip_over_account_limit, false) then
    v_decision := 'held'; v_reason_code := 'shared_ip_account_limit';
  elsif v_vpn then
    v_decision := 'held'; v_reason_code := 'vpn_flagged';
  elsif v_foreign and coalesce(v_pol.foreign_country_action, 'hold') = 'hold' then
    v_decision := 'held'; v_reason_code := 'foreign_country_additional_check';
  elsif v_cap_reached then
    v_decision := 'held'; v_reason_code := 'beta_capacity_full';
  elsif v_hourly_limit then
    v_decision := 'held'; v_reason_code := 'auto_approve_hourly_limit';
  else
    v_decision := 'approved'; v_reason_code := 'auto_approved';
  end if;

  v_score := least(100,
      (case when not v_email_verified then 30 else 0 end)
    + (case when v_vpn then 25 else 0 end)
    + (case when v_foreign then 15 else 0 end)
    + (case when v_burst then 20 else 0 end)
    + (case when v_dup_req or v_dup_email then 20 else 0 end)
    + (case when v_handle_taken then 15 else 0 end)
    + (case when v_missing_handle or v_missing_display then 15 else 0 end)
    + (case when v_reserved or v_impersonation then 60 else 0 end)
    + (case when v_cap_reached then 5 else 0 end)
    + (case when v_hourly_limit then 5 else 0 end)
    + (case when v_captcha_status = 'required' then 10 else 0 end));

  v_signals := jsonb_build_object(
    'email_verified', v_email_verified,
    'captcha_status', v_captcha_status,
    'captcha_enforced', v_captcha_enforced,
    'captcha_provider', v_pol.captcha_provider,
    'duplicate_check', jsonb_build_object(
      'handle_taken', v_handle_taken,
      'duplicate_pending_request', v_dup_req,
      'duplicate_email', v_dup_email
    ),
    'rate_limit', jsonb_build_object(
      'ip_hash_requests_1h', coalesce(v_ip_window, 0),
      'threshold', v_pol.ip_burst_hold_threshold,
      'burst', v_burst,
      'ip_duplicate_flag', coalesce(v_req.ip_duplicate_flag, false),
      'ip_related_request_count', coalesce(v_req.ip_related_request_count, 0),
      'ip_over_account_limit', coalesce(v_req.ip_over_account_limit, false)
    ),
    'vpn_flagged', v_vpn,
    'country_code', v_country,
    'country_status', v_country_status,
    'foreign_country', v_foreign,
    'home_country_code', v_pol.home_country_code,
    'handle_safety', jsonb_build_object(
      'reserved', v_reserved,
      'impersonation', v_impersonation,
      'handle_taken', v_handle_taken
    ),
    'missing_fields', jsonb_build_object(
      'requested_handle', v_missing_handle,
      'display_name', v_missing_display
    ),
    'beta_capacity', jsonb_build_object(
      'active_human_members', v_active_human,
      'max_beta_members', v_cap,
      'cap_reached', v_cap_reached
    ),
    'signup_open', v_signup_open,
    'auto_approve_hourly', jsonb_build_object(
      'approved_last_hour', v_approved_hour,
      'max_per_hour', v_pol.max_auto_approve_per_hour,
      'limit_reached', v_hourly_limit
    ),
    'policy_guards', jsonb_build_object(
      'country_only_never_reject', true,
      'ip_only_never_reject', true,
      'vpn_action', 'hold'
    )
  );

  v_reason_ko := public.guardian_reason_text(v_reason_code, 'ko', v_handle);
  v_reason_en := public.guardian_reason_text(v_reason_code, 'en', v_handle);
  v_reviewer := public.guardian_official_id();
  if not exists (select 1 from public.profiles where id = v_reviewer) then
    v_reviewer := null;
  end if;

  if v_decision = 'approved' then
    v_blog_id := public.guardian_apply_signup_approval(p_request_id, v_reviewer, v_reason_en, false);
  elsif v_decision = 'held' then
    update public.signup_requests
       set status = 'held', reviewed_by = v_reviewer, reviewed_at = now(),
           admin_note = nullif(v_reason_en, '')
     where id = p_request_id;
    perform public.notify_user(
      v_req.user_id, 'signup_request',
      'Your Crevia 2.0 request is on hold for verification',
      case when v_lang = 'ko' then v_reason_ko else v_reason_en end,
      '/held',
      jsonb_build_object('request_id', p_request_id, 'reason_code', v_reason_code, 'engine', 'rule_based')
    );
  else
    update public.signup_requests
       set status = 'rejected', reviewed_by = v_reviewer, reviewed_at = now(),
           admin_note = nullif(case when v_lang = 'ko' then v_reason_ko else v_reason_en end, '')
     where id = p_request_id;
    perform public.notify_user(
      v_req.user_id, 'signup_request',
      'Your Crevia 2.0 beta request was not approved',
      case when v_lang = 'ko' then v_reason_ko else v_reason_en end,
      '/rejected',
      jsonb_build_object('request_id', p_request_id, 'reason_code', v_reason_code, 'engine', 'rule_based')
    );
  end if;

  insert into public.guardian_signup_reviews (
    request_id, user_id, review_engine, policy_version, decision, applied, risk_score,
    signals, reason_code, reason_ko, reason_en, ai_note, reviewed_by
  ) values (
    p_request_id, v_req.user_id, 'rule_based', v_pol.policy_version, v_decision, true, v_score,
    v_signals, v_reason_code, v_reason_ko, v_reason_en, null, v_reviewer
  ) returning id into v_review_id;

  -- Optional, clearly separated mock AI advisory row. Simulated — never applied.
  if v_pol.review_mode = 'mock_ai_advisory' then
    insert into public.guardian_signup_reviews (
      request_id, user_id, review_engine, policy_version, decision, applied, risk_score,
      signals, reason_code, reason_ko, reason_en, ai_note, reviewed_by
    ) values (
      p_request_id, v_req.user_id, 'mock_ai', v_pol.policy_version,
      case when v_score >= 20 then 'held' else 'approved' end, false, v_score,
      jsonb_build_object('simulated', true, 'source', 'mock_ai_advisory', 'rule_decision', v_decision, 'rule_reason_code', v_reason_code),
      'mock_ai_advisory',
      public.guardian_reason_text('mock_ai_advisory', 'ko'),
      public.guardian_reason_text('mock_ai_advisory', 'en'),
      'MOCK AI ADVISORY (simulated; no real AI model call; cost $0; applied=false). Suggestion only — the rule-based decision "' || v_decision || '" (' || v_reason_code || ') remains the applied decision.',
      v_reviewer
    ) returning id into v_advisory_id;
  end if;

  select status into v_req_status from public.signup_requests where id = p_request_id;

  perform public.write_admin_audit(
    'guardian.signup.review', 'signup_request', p_request_id::text,
    jsonb_build_object('decision', v_decision, 'review_engine', 'rule_based',
      'reason_code', v_reason_code, 'risk_score', v_score,
      'policy_version', v_pol.policy_version, 'review_mode', v_pol.review_mode,
      'review_id', v_review_id, 'advisory_id', v_advisory_id, 'blog_id', v_blog_id,
      'user_id', v_req.user_id)
  );

  return jsonb_build_object(
    'ok', true, 'already_decided', false, 'paused', false,
    'request_id', p_request_id, 'request_status', v_req_status,
    'decision', v_decision, 'review_engine', 'rule_based',
    'reason_code', v_reason_code, 'reason_ko', v_reason_ko, 'reason_en', v_reason_en,
    'risk_score', v_score, 'signals', v_signals,
    'policy_version', v_pol.policy_version, 'review_mode', v_pol.review_mode,
    'auto_review_enabled', true, 'applied', true,
    'review_id', v_review_id, 'advisory_id', v_advisory_id, 'blog_id', v_blog_id
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 8) Public info + own review summary + appeal submission
-- ----------------------------------------------------------------------------

create or replace function public.get_guardian_review_public_info()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_pol public.guardian_review_policy%rowtype;
begin
  select * into v_pol from public.guardian_review_policy where id = 1;
  if not found then
    return jsonb_build_object('available', false, 'auto_review_enabled', false, 'review_mode', 'rule_based', 'policy_version', 0);
  end if;
  return jsonb_build_object(
    'available', true,
    'auto_review_enabled', v_pol.auto_review_enabled,
    'review_mode', v_pol.review_mode,
    'policy_version', v_pol.policy_version,
    'captcha_provider', v_pol.captcha_provider,
    'captcha_enforced', v_pol.captcha_provider <> 'none',
    'home_country_code', v_pol.home_country_code,
    'guards', jsonb_build_object(
      'country_only_never_reject', true,
      'ip_only_never_reject', true,
      'vpn_action', 'hold'
    ),
    'ai_model_connected', false,
    'cost_usd', 0,
    'updated_at', v_pol.updated_at
  );
end;
$$;

create or replace function public.get_my_guardian_review(p_request_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.signup_requests%rowtype;
  v_rev public.guardian_signup_reviews%rowtype;
  v_adv public.guardian_signup_reviews%rowtype;
  v_appeals jsonb;
  v_has_rev boolean := false;
  v_has_adv boolean := false;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  if p_request_id is not null then
    select * into v_req from public.signup_requests where id = p_request_id and user_id = v_uid;
  else
    select * into v_req from public.signup_requests where user_id = v_uid order by created_at desc limit 1;
  end if;

  if not found then
    return jsonb_build_object('ok', true, 'public_info', public.get_guardian_review_public_info(), 'request', null, 'review', null, 'advisory', null, 'appeals', '[]'::jsonb);
  end if;

  select * into v_rev from public.guardian_signup_reviews
   where request_id = v_req.id and applied = true
     and review_engine in ('rule_based', 'admin_override')
   order by created_at desc limit 1;
  v_has_rev := found;

  select * into v_adv from public.guardian_signup_reviews
   where request_id = v_req.id and review_engine = 'mock_ai' and applied = false
   order by created_at desc limit 1;
  v_has_adv := found;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'message', a.message, 'status', a.status,
      'admin_response', a.admin_response, 'created_at', a.created_at, 'resolved_at', a.resolved_at
    ) order by a.created_at desc), '[]'::jsonb)
    into v_appeals
    from public.signup_request_appeals a
   where a.request_id = v_req.id and a.user_id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'public_info', public.get_guardian_review_public_info(),
    'request', jsonb_build_object(
      'id', v_req.id, 'status', v_req.status,
      'requested_handle', v_req.requested_handle, 'display_name', v_req.display_name,
      'created_at', v_req.created_at, 'reviewed_at', v_req.reviewed_at,
      'admin_note', v_req.admin_note
    ),
    'review', case when v_has_rev then jsonb_build_object(
      'decision', v_rev.decision, 'review_engine', v_rev.review_engine,
      'policy_version', v_rev.policy_version, 'reason_code', v_rev.reason_code,
      'reason_ko', v_rev.reason_ko, 'reason_en', v_rev.reason_en,
      'ai_note', v_rev.ai_note, 'created_at', v_rev.created_at
    ) else null end,
    'advisory', case when v_has_adv then jsonb_build_object(
      'decision', v_adv.decision, 'review_engine', v_adv.review_engine, 'applied', false,
      'reason_ko', v_adv.reason_ko, 'reason_en', v_adv.reason_en,
      'ai_note', v_adv.ai_note, 'created_at', v_adv.created_at
    ) else null end,
    'appeals', v_appeals
  );
end;
$$;

create or replace function public.submit_signup_appeal(p_request_id uuid, p_message text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.signup_requests%rowtype;
  v_msg text := trim(coalesce(p_message, ''));
  v_id uuid;
  v_created timestamptz;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if char_length(v_msg) < 10 or char_length(v_msg) > 2000 then
    raise exception 'appeal_message_length' using errcode = 'P0001';
  end if;

  select * into v_req from public.signup_requests where id = p_request_id for update;
  if not found then
    raise exception 'signup_request_not_found' using errcode = 'P0001';
  end if;
  if v_req.user_id <> v_uid then
    raise exception 'not_request_owner' using errcode = '42501';
  end if;
  if v_req.status not in ('held', 'rejected') then
    raise exception 'appeal_not_allowed:%', v_req.status using errcode = 'P0001';
  end if;
  if exists (select 1 from public.signup_request_appeals a where a.request_id = p_request_id and a.status = 'pending') then
    raise exception 'appeal_already_pending' using errcode = 'P0001';
  end if;

  insert into public.signup_request_appeals (request_id, user_id, message)
  values (p_request_id, v_uid, v_msg)
  returning id, created_at into v_id, v_created;

  perform public.notify_admins(
    'signup_request',
    'New signup appeal',
    format('%s sent an appeal for request %s (status: %s)', v_req.email, p_request_id, v_req.status),
    '/admin/guardian',
    jsonb_build_object('kind', 'signup_appeal', 'appeal_id', v_id, 'request_id', p_request_id, 'user_id', v_uid)
  );

  return jsonb_build_object('ok', true, 'appeal_id', v_id, 'request_id', p_request_id, 'status', 'pending', 'created_at', v_created);
end;
$$;

-- ----------------------------------------------------------------------------
-- 9) Admin RPCs — overview, policy update (kill switch), override, appeal resolve
-- ----------------------------------------------------------------------------

create or replace function public.admin_get_guardian_review_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_pol public.guardian_review_policy%rowtype;
  v_requests jsonb;
  v_reviews jsonb;
  v_appeals jsonb;
  v_stats jsonb;
  v_limits jsonb;
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;

  select * into v_pol from public.guardian_review_policy where id = 1;

  select coalesce(jsonb_agg(x order by created_at desc), '[]'::jsonb) into v_requests from (
    select jsonb_build_object(
      'id', r.id, 'user_id', r.user_id, 'email', r.email,
      'requested_handle', r.requested_handle, 'display_name', r.display_name,
      'reason', r.reason, 'status', r.status,
      'ip_duplicate_flag', r.ip_duplicate_flag,
      'ip_related_request_count', r.ip_related_request_count,
      'ip_over_account_limit', r.ip_over_account_limit,
      'ip_exception_approved', r.ip_exception_approved,
      'admin_note', r.admin_note, 'reviewed_at', r.reviewed_at,
      'created_at', r.created_at,
      'profile', jsonb_build_object(
        'email', p.email, 'handle', p.handle, 'display_name', p.display_name,
        'status', p.status, 'language_code', p.language_code,
        'country_code', p.country_code, 'country_status', p.country_status
      ),
      'review', (
        select jsonb_build_object(
          'id', gr.id, 'review_engine', gr.review_engine, 'decision', gr.decision,
          'applied', gr.applied, 'policy_version', gr.policy_version,
          'risk_score', gr.risk_score, 'signals', gr.signals,
          'reason_code', gr.reason_code, 'reason_ko', gr.reason_ko, 'reason_en', gr.reason_en,
          'ai_note', gr.ai_note, 'created_at', gr.created_at
        )
        from public.guardian_signup_reviews gr
        where gr.request_id = r.id and gr.applied = true
          and gr.review_engine in ('rule_based', 'admin_override')
        order by gr.created_at desc limit 1
      ),
      'advisory', (
        select jsonb_build_object(
          'id', gr.id, 'review_engine', gr.review_engine, 'decision', gr.decision,
          'applied', gr.applied, 'reason_ko', gr.reason_ko, 'reason_en', gr.reason_en,
          'ai_note', gr.ai_note, 'created_at', gr.created_at
        )
        from public.guardian_signup_reviews gr
        where gr.request_id = r.id and gr.review_engine = 'mock_ai'
        order by gr.created_at desc limit 1
      ),
      'appeal_pending', exists (select 1 from public.signup_request_appeals a where a.request_id = r.id and a.status = 'pending'),
      'appeal_count', (select count(*) from public.signup_request_appeals a where a.request_id = r.id)
    ) as x, r.created_at as created_at
    from public.signup_requests r
    left join public.profiles p on p.id = r.user_id
    order by r.created_at desc
    limit 150
  ) s;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', gr.id, 'request_id', gr.request_id, 'user_id', gr.user_id,
      'review_engine', gr.review_engine, 'policy_version', gr.policy_version,
      'decision', gr.decision, 'applied', gr.applied, 'risk_score', gr.risk_score,
      'signals', gr.signals, 'reason_code', gr.reason_code,
      'reason_ko', gr.reason_ko, 'reason_en', gr.reason_en,
      'ai_note', gr.ai_note, 'reviewed_by', gr.reviewed_by, 'created_at', gr.created_at
    ) order by gr.created_at desc), '[]'::jsonb)
    into v_reviews
    from (select * from public.guardian_signup_reviews order by created_at desc limit 120) gr;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'request_id', a.request_id, 'user_id', a.user_id,
      'email', r.email, 'requested_handle', r.requested_handle,
      'request_status', r.status, 'message', a.message, 'status', a.status,
      'admin_response', a.admin_response, 'resolved_by', a.resolved_by,
      'created_at', a.created_at, 'resolved_at', a.resolved_at
    ) order by a.created_at desc), '[]'::jsonb)
    into v_appeals
    from (select * from public.signup_request_appeals order by created_at desc limit 120) a
    left join public.signup_requests r on r.id = a.request_id;

  select jsonb_build_object(
      'pending', (select count(*) from public.signup_requests where status = 'pending'),
      'held', (select count(*) from public.signup_requests where status = 'held'),
      'approved', (select count(*) from public.signup_requests where status = 'approved'),
      'rejected', (select count(*) from public.signup_requests where status = 'rejected'),
      'auto_approved_24h', (select count(*) from public.guardian_signup_reviews where review_engine = 'rule_based' and applied = true and decision = 'approved' and created_at >= now() - interval '24 hours'),
      'held_24h', (select count(*) from public.guardian_signup_reviews where applied = true and decision = 'held' and created_at >= now() - interval '24 hours'),
      'appeals_pending', (select count(*) from public.signup_request_appeals where status = 'pending'),
      'reviews_by_engine', jsonb_build_object(
        'rule_based', (select count(*) from public.guardian_signup_reviews where review_engine = 'rule_based'),
        'mock_ai', (select count(*) from public.guardian_signup_reviews where review_engine = 'mock_ai'),
        'admin_override', (select count(*) from public.guardian_signup_reviews where review_engine = 'admin_override')
      )
    ) into v_stats;

  select jsonb_build_object(
      'active_human_members', (select count(*) from public.profiles where status = 'active' and role = 'user' and coalesce(account_type, 'human') = 'human'),
      'max_beta_members', (select max_beta_members from public.platform_settings where id = 1),
      'signup_open', (select signup_open from public.platform_settings where id = 1)
    ) into v_limits;

  return jsonb_build_object(
    'ok', true,
    'policy', to_jsonb(v_pol),
    'public_info', public.get_guardian_review_public_info(),
    'stats', v_stats,
    'limits', v_limits,
    'requests', v_requests,
    'reviews', v_reviews,
    'appeals', v_appeals,
    'generated_at', now()
  );
end;
$$;

create or replace function public.admin_update_guardian_review_policy(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old public.guardian_review_policy%rowtype;
  v_new public.guardian_review_policy%rowtype;
  v_keys text[];
  v_k text;
  v_before jsonb;
  v_changed boolean := false;
  v_allowed text[] := array['auto_review_enabled','review_mode','max_auto_approve_per_hour','ip_burst_hold_threshold','vpn_action','foreign_country_action','home_country_code','captcha_provider','notes'];
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_patch' using errcode = 'P0001';
  end if;

  select * into v_old from public.guardian_review_policy where id = 1 for update;
  if not found then
    insert into public.guardian_review_policy (id) values (1) on conflict (id) do nothing;
    select * into v_old from public.guardian_review_policy where id = 1 for update;
  end if;

  v_keys := array(select jsonb_object_keys(p_patch));
  foreach v_k in array v_keys loop
    if not (v_k = any(v_allowed)) then
      raise exception 'policy_field_not_allowed:%', v_k using errcode = '42501';
    end if;
  end loop;

  v_new := v_old;

  if p_patch ? 'auto_review_enabled' then
    if jsonb_typeof(p_patch->'auto_review_enabled') <> 'boolean' then raise exception 'invalid_policy_value:auto_review_enabled' using errcode = 'P0001'; end if;
    v_new.auto_review_enabled := (p_patch->>'auto_review_enabled')::boolean;
  end if;
  if p_patch ? 'review_mode' then
    v_new.review_mode := p_patch->>'review_mode';
    if v_new.review_mode not in ('rule_based', 'mock_ai_advisory') then raise exception 'invalid_policy_value:review_mode' using errcode = 'P0001'; end if;
  end if;
  if p_patch ? 'max_auto_approve_per_hour' then
    if jsonb_typeof(p_patch->'max_auto_approve_per_hour') <> 'number' then raise exception 'invalid_policy_value:max_auto_approve_per_hour' using errcode = 'P0001'; end if;
    v_new.max_auto_approve_per_hour := (p_patch->>'max_auto_approve_per_hour')::integer;
    if v_new.max_auto_approve_per_hour < 0 or v_new.max_auto_approve_per_hour > 500 then raise exception 'invalid_policy_value:max_auto_approve_per_hour' using errcode = 'P0001'; end if;
  end if;
  if p_patch ? 'ip_burst_hold_threshold' then
    if jsonb_typeof(p_patch->'ip_burst_hold_threshold') <> 'number' then raise exception 'invalid_policy_value:ip_burst_hold_threshold' using errcode = 'P0001'; end if;
    v_new.ip_burst_hold_threshold := (p_patch->>'ip_burst_hold_threshold')::integer;
    if v_new.ip_burst_hold_threshold < 1 or v_new.ip_burst_hold_threshold > 100 then raise exception 'invalid_policy_value:ip_burst_hold_threshold' using errcode = 'P0001'; end if;
  end if;
  if p_patch ? 'vpn_action' then
    if (p_patch->>'vpn_action') is distinct from 'hold' then
      raise exception 'policy_guardrail_immutable:vpn_action_must_hold' using errcode = '42501';
    end if;
    v_new.vpn_action := 'hold';
  end if;
  if p_patch ? 'foreign_country_action' then
    v_new.foreign_country_action := p_patch->>'foreign_country_action';
    if v_new.foreign_country_action not in ('hold', 'flag_only') then raise exception 'invalid_policy_value:foreign_country_action' using errcode = 'P0001'; end if;
  end if;
  if p_patch ? 'home_country_code' then
    v_new.home_country_code := upper(trim(coalesce(p_patch->>'home_country_code', '')));
    if v_new.home_country_code !~ '^[A-Z]{2}$' then raise exception 'invalid_policy_value:home_country_code' using errcode = 'P0001'; end if;
  end if;
  if p_patch ? 'captcha_provider' then
    v_new.captcha_provider := p_patch->>'captcha_provider';
    if v_new.captcha_provider not in ('none', 'hcaptcha', 'turnstile', 'recaptcha_v2') then raise exception 'invalid_policy_value:captcha_provider' using errcode = 'P0001'; end if;
  end if;
  if p_patch ? 'notes' then
    v_new.notes := left(coalesce(p_patch->>'notes', ''), 1000);
  end if;

  v_changed := (v_new.auto_review_enabled is distinct from v_old.auto_review_enabled)
    or (v_new.review_mode is distinct from v_old.review_mode)
    or (v_new.max_auto_approve_per_hour is distinct from v_old.max_auto_approve_per_hour)
    or (v_new.ip_burst_hold_threshold is distinct from v_old.ip_burst_hold_threshold)
    or (v_new.foreign_country_action is distinct from v_old.foreign_country_action)
    or (v_new.home_country_code is distinct from v_old.home_country_code)
    or (v_new.captcha_provider is distinct from v_old.captcha_provider)
    or (v_new.notes is distinct from v_old.notes);

  if v_changed then
    v_before := to_jsonb(v_old);
    v_new.policy_version := v_old.policy_version + 1;
    v_new.updated_by := auth.uid();
    v_new.updated_at := now();

    update public.guardian_review_policy set
      auto_review_enabled = v_new.auto_review_enabled,
      review_mode = v_new.review_mode,
      max_auto_approve_per_hour = v_new.max_auto_approve_per_hour,
      ip_burst_hold_threshold = v_new.ip_burst_hold_threshold,
      vpn_action = 'hold',
      foreign_country_action = v_new.foreign_country_action,
      home_country_code = v_new.home_country_code,
      captcha_provider = v_new.captcha_provider,
      policy_version = v_new.policy_version,
      notes = v_new.notes,
      updated_by = v_new.updated_by,
      updated_at = v_new.updated_at
    where id = 1
    returning * into v_new;

    perform public.write_admin_audit(
      case when v_old.auto_review_enabled is distinct from v_new.auto_review_enabled and v_new.auto_review_enabled = false
           then 'guardian.auto_review.paused'
           when v_old.auto_review_enabled is distinct from v_new.auto_review_enabled and v_new.auto_review_enabled = true
           then 'guardian.auto_review.resumed'
           else 'guardian.policy.update' end,
      'guardian_review_policy', '1',
      jsonb_build_object('patch', p_patch, 'before', v_before, 'after', to_jsonb(v_new))
    );
  end if;

  return jsonb_build_object('ok', true, 'changed', v_changed, 'policy', to_jsonb(v_new));
exception
  when check_violation then
    raise exception 'invalid_policy_value:%', sqlerrm using errcode = 'P0001';
end;
$$;

-- Internal: apply an admin decision (override or accepted-appeal outcome) on a signup request.
create or replace function public.guardian_admin_apply_decision(
  p_request_id uuid,
  p_decision text,
  p_reason_ko text,
  p_reason_en text,
  p_allow_shared_ip boolean,
  p_source text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req public.signup_requests%rowtype;
  v_prof public.profiles%rowtype;
  v_pol public.guardian_review_policy%rowtype;
  v_reason_ko text := nullif(trim(coalesce(p_reason_ko, '')), '');
  v_reason_en text := nullif(trim(coalesce(p_reason_en, '')), '');
  v_review_id uuid;
  v_blog_id uuid;
  v_req_status text;
  v_lang text;
  v_body text;
  v_note text;
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'held', 'rejected') then
    raise exception 'invalid_decision:%', coalesce(p_decision, 'null') using errcode = 'P0001';
  end if;

  select * into v_pol from public.guardian_review_policy where id = 1;
  select * into v_req from public.signup_requests where id = p_request_id for update;
  if not found then
    raise exception 'signup_request_not_found' using errcode = 'P0001';
  end if;
  select * into v_prof from public.profiles where id = v_req.user_id;
  v_lang := case when lower(coalesce(v_prof.language_code, 'en')) = 'ko' then 'ko' else 'en' end;

  if v_req.status = 'approved' then
    if p_decision = 'approved' then
      return jsonb_build_object('ok', true, 'unchanged', true, 'request_status', 'approved',
        'decision', 'approved', 'review_engine', 'admin_override', 'review_id', null);
    end if;
    raise exception 'already_approved_use_member_controls' using errcode = 'P0001';
  end if;

  if v_reason_en is null then
    v_reason_en := case p_decision
      when 'approved' then 'Approved after an administrator review.'
      when 'held' then 'Held for additional verification by an administrator.'
      else 'Not approved after an administrator review.'
    end;
  end if;
  if v_reason_ko is null then
    v_reason_ko := case p_decision
      when 'approved' then '관리자 검토 후 승인되었어요.'
      when 'held' then '관리자가 추가 확인을 위해 보류했어요.'
      else '관리자 검토 후 승인되지 않았어요.'
    end;
  end if;

  v_body := case when v_lang = 'ko' then v_reason_ko else v_reason_en end;
  v_note := nullif(left(v_body, 500), '');

  if p_decision = 'approved' then
    v_blog_id := public.guardian_apply_signup_approval(p_request_id, auth.uid(), v_note, coalesce(p_allow_shared_ip, false));
  elsif p_decision = 'held' then
    update public.signup_requests
       set status = 'held', reviewed_by = auth.uid(), reviewed_at = now(), admin_note = v_note
     where id = p_request_id;
    perform public.notify_user(
      v_req.user_id, 'signup_request',
      'Your Crevia 2.0 request is on hold for verification',
      v_body, '/held',
      jsonb_build_object('request_id', p_request_id, 'engine', 'admin_override', 'source', p_source)
    );
  else
    update public.signup_requests
       set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), admin_note = v_note
     where id = p_request_id;
    perform public.notify_user(
      v_req.user_id, 'signup_request',
      'Your Crevia 2.0 beta request was not approved',
      v_body, '/rejected',
      jsonb_build_object('request_id', p_request_id, 'engine', 'admin_override', 'source', p_source)
    );
  end if;

  insert into public.guardian_signup_reviews (
    request_id, user_id, review_engine, policy_version, decision, applied, risk_score,
    signals, reason_code, reason_ko, reason_en, ai_note, reviewed_by
  ) values (
    p_request_id, v_req.user_id, 'admin_override', coalesce(v_pol.policy_version, 1), p_decision, true, 0,
    jsonb_build_object('override', true, 'source', p_source, 'admin_id', auth.uid(),
                       'previous_request_status', v_req.status, 'allow_shared_ip', coalesce(p_allow_shared_ip, false)),
    'admin_override', v_reason_ko, v_reason_en, null, auth.uid()
  ) returning id into v_review_id;

  select status into v_req_status from public.signup_requests where id = p_request_id;

  perform public.write_admin_audit(
    case when p_source = 'appeal' then 'guardian.review.appeal_decision' else 'guardian.review.override' end,
    'signup_request', p_request_id::text,
    jsonb_build_object('decision', p_decision, 'review_engine', 'admin_override',
      'reason_ko', v_reason_ko, 'reason_en', v_reason_en, 'source', p_source,
      'previous_status', v_req.status, 'new_status', v_req_status,
      'allow_shared_ip', coalesce(p_allow_shared_ip, false),
      'review_id', v_review_id, 'blog_id', v_blog_id, 'user_id', v_req.user_id)
  );

  return jsonb_build_object('ok', true, 'unchanged', false, 'request_id', p_request_id,
    'request_status', v_req_status, 'decision', p_decision, 'review_engine', 'admin_override',
    'reason_ko', v_reason_ko, 'reason_en', v_reason_en,
    'review_id', v_review_id, 'blog_id', v_blog_id, 'source', p_source);
end;
$$;

create or replace function public.admin_override_signup_review(
  p_request_id uuid,
  p_decision text,
  p_reason_ko text default null,
  p_reason_en text default null,
  p_allow_shared_ip boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  return public.guardian_admin_apply_decision(p_request_id, p_decision, p_reason_ko, p_reason_en, coalesce(p_allow_shared_ip, false), 'override');
end;
$$;

create or replace function public.admin_resolve_signup_appeal(
  p_appeal_id uuid,
  p_status text,
  p_admin_response text default null,
  p_new_decision text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_app public.signup_request_appeals%rowtype;
  v_req public.signup_requests%rowtype;
  v_resp text := nullif(trim(coalesce(p_admin_response, '')), '');
  v_dec text := nullif(trim(coalesce(p_new_decision, '')), '');
  v_result jsonb := null;
  v_req_status text;
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('accepted', 'declined') then
    raise exception 'invalid_appeal_status:%', coalesce(p_status, 'null') using errcode = 'P0001';
  end if;
  if v_resp is not null and char_length(v_resp) > 2000 then
    raise exception 'appeal_response_too_long' using errcode = 'P0001';
  end if;

  select * into v_app from public.signup_request_appeals where id = p_appeal_id for update;
  if not found then
    raise exception 'appeal_not_found' using errcode = 'P0001';
  end if;
  if v_app.status <> 'pending' then
    raise exception 'appeal_not_pending:%', v_app.status using errcode = 'P0001';
  end if;

  select * into v_req from public.signup_requests where id = v_app.request_id for update;
  if not found then
    raise exception 'signup_request_not_found' using errcode = 'P0001';
  end if;

  if p_status = 'accepted' then
    if v_dec is null then v_dec := 'approved'; end if;
    if v_dec not in ('approved', 'held', 'rejected') then
      raise exception 'invalid_decision:%', v_dec using errcode = 'P0001';
    end if;
    v_result := public.guardian_admin_apply_decision(
      v_app.request_id, v_dec,
      coalesce(v_resp, '이의 신청이 받아들여졌어요. 심사 결정이 업데이트되었어요.'),
      coalesce(v_resp, 'Your appeal was accepted and the review decision was updated.'),
      false, 'appeal'
    );
  else
    if v_dec is not null and v_dec not in ('approved', 'held', 'rejected') then
      raise exception 'invalid_decision:%', v_dec using errcode = 'P0001';
    end if;
    if v_dec is not null then
      v_result := public.guardian_admin_apply_decision(
        v_app.request_id, v_dec,
        coalesce(v_resp, '이의 신청을 검토한 뒤 심사 결정을 업데이트했어요.'),
        coalesce(v_resp, 'Your appeal was reviewed and the review decision was updated.'),
        false, 'appeal'
      );
    end if;
  end if;

  update public.signup_request_appeals
     set status = p_status,
         admin_response = v_resp,
         resolved_by = auth.uid(),
         resolved_at = now()
   where id = p_appeal_id;

  select status into v_req_status from public.signup_requests where id = v_app.request_id;

  perform public.notify_user(
    v_app.user_id, 'signup_request',
    case when p_status = 'accepted' then 'Your Crevia 2.0 signup appeal was accepted'
         else 'Your Crevia 2.0 signup appeal was reviewed' end,
    coalesce(v_resp, case when p_status = 'accepted' then 'Your appeal was accepted.' else 'Your appeal was reviewed; the current decision stands.' end),
    case v_req_status when 'approved' then '/my-blog' when 'held' then '/held' when 'rejected' then '/rejected' else '/request' end,
    jsonb_build_object('appeal_id', p_appeal_id, 'request_id', v_app.request_id, 'status', p_status, 'request_status', v_req_status)
  );

  perform public.write_admin_audit(
    'guardian.appeal.resolve', 'signup_request_appeal', p_appeal_id::text,
    jsonb_build_object('appeal_id', p_appeal_id, 'request_id', v_app.request_id,
      'user_id', v_app.user_id, 'status', p_status, 'new_decision', v_dec,
      'admin_response', v_resp, 'request_status', v_req_status, 'result', v_result)
  );

  return jsonb_build_object('ok', true, 'appeal_id', p_appeal_id, 'status', p_status,
    'request_id', v_app.request_id, 'request_status', v_req_status,
    'admin_response', v_resp, 'new_decision', v_dec, 'decision_result', v_result);
end;
$$;

-- ----------------------------------------------------------------------------
-- 10) Privileges — least privilege
-- ----------------------------------------------------------------------------

revoke all on function public.guardian_review_policy_guard() from public;
revoke all on function public.guardian_signup_reviews_guard() from public;
revoke all on function public.guardian_reason_text(text, text, text) from public;
revoke all on function public.guardian_apply_signup_approval(uuid, uuid, text, boolean) from public;
revoke all on function public.guardian_admin_apply_decision(uuid, text, text, text, boolean, text) from public;
revoke all on function public.guardian_evaluate_signup_request(uuid) from public;
revoke all on function public.get_guardian_review_public_info() from public;
revoke all on function public.get_my_guardian_review(uuid) from public;
revoke all on function public.submit_signup_appeal(uuid, text) from public;
revoke all on function public.admin_get_guardian_review_overview() from public;
revoke all on function public.admin_update_guardian_review_policy(jsonb) from public;
revoke all on function public.admin_override_signup_review(uuid, text, text, text, boolean) from public;
revoke all on function public.admin_resolve_signup_appeal(uuid, text, text, text) from public;
revoke all on function public.submit_signup_request(text, text, text, text) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function public.guardian_review_policy_guard() from anon';
    execute 'revoke execute on function public.guardian_signup_reviews_guard() from anon';
    execute 'revoke execute on function public.guardian_reason_text(text, text, text) from anon';
    execute 'revoke execute on function public.guardian_apply_signup_approval(uuid, uuid, text, boolean) from anon';
    execute 'revoke execute on function public.guardian_admin_apply_decision(uuid, text, text, text, boolean, text) from anon';
    execute 'revoke execute on function public.guardian_evaluate_signup_request(uuid) from anon';
    execute 'revoke execute on function public.get_my_guardian_review(uuid) from anon';
    execute 'revoke execute on function public.submit_signup_appeal(uuid, text) from anon';
    execute 'revoke execute on function public.admin_get_guardian_review_overview() from anon';
    execute 'revoke execute on function public.admin_update_guardian_review_policy(jsonb) from anon';
    execute 'revoke execute on function public.admin_override_signup_review(uuid, text, text, text, boolean) from anon';
    execute 'revoke execute on function public.admin_resolve_signup_appeal(uuid, text, text, text) from anon';
    -- Public, non-sensitive review-mode info (drives honest guidance text on login / signup / request screens).
    execute 'grant execute on function public.get_guardian_review_public_info() to anon';
  end if;

  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke execute on function public.guardian_review_policy_guard() from authenticated';
    execute 'revoke execute on function public.guardian_signup_reviews_guard() from authenticated';
    execute 'revoke execute on function public.guardian_reason_text(text, text, text) from authenticated';
    execute 'revoke execute on function public.guardian_apply_signup_approval(uuid, uuid, text, boolean) from authenticated';
    execute 'revoke execute on function public.guardian_admin_apply_decision(uuid, text, text, text, boolean, text) from authenticated';
    -- Callable by authenticated, but each one enforces is_admin() / ownership inside.
    execute 'grant execute on function public.guardian_evaluate_signup_request(uuid) to authenticated';
    execute 'grant execute on function public.get_guardian_review_public_info() to authenticated';
    execute 'grant execute on function public.get_my_guardian_review(uuid) to authenticated';
    execute 'grant execute on function public.submit_signup_appeal(uuid, text) to authenticated';
    execute 'grant execute on function public.admin_get_guardian_review_overview() to authenticated';
    execute 'grant execute on function public.admin_update_guardian_review_policy(jsonb) to authenticated';
    execute 'grant execute on function public.admin_override_signup_review(uuid, text, text, text, boolean) to authenticated';
    execute 'grant execute on function public.admin_resolve_signup_appeal(uuid, text, text, text) to authenticated';
    execute 'grant execute on function public.submit_signup_request(text, text, text, text) to authenticated';
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.guardian_evaluate_signup_request(uuid) to service_role';
    execute 'grant execute on function public.get_guardian_review_public_info() to service_role';
    execute 'grant execute on function public.submit_signup_request(text, text, text, text) to service_role';
  end if;
end $$;

comment on function public.guardian_evaluate_signup_request(uuid) is
  'Crevia Guardian signup review (024). Server-side rule-based review under the locked guardian_review_policy; writes an append-only guardian_signup_reviews row (review_engine=rule_based; optional separate mock_ai advisory with applied=false). Hard policy: IP/VPN/country alone never reject — only hold. EXECUTE: service_role + authenticated (admin-only inside). $0, no real AI model.';
comment on function public.admin_update_guardian_review_policy(jsonb) is
  'Admin-only (is_admin()) policy + kill-switch update. Auto-review can be paused immediately with {"auto_review_enabled": false}. Guardrails (vpn_action=hold, country/ip_only_never_reject=true) can never be turned off.';
comment on function public.admin_override_signup_review(uuid, text, text, text, boolean) is
  'Admin-only override of any pending/held/rejected signup decision (approved | held | rejected) with EN/KO reason. Writes an admin_override review row + audit log and notifies the applicant.';
comment on function public.admin_resolve_signup_appeal(uuid, text, text, text) is
  'Admin-only appeal resolution (accepted | declined). Accepting defaults the new decision to approved (or applies p_new_decision). Writes admin_override review row + audit log and notifies the applicant.';
comment on function public.submit_signup_appeal(uuid, text) is
  'Applicant appeal for their own held/rejected request. One active pending appeal per request (partial unique index + check).';

-- ----------------------------------------------------------------------------
-- 11) Self-check — fails (rolling back the transaction) if anything drifted
-- ----------------------------------------------------------------------------

do $$
declare
  v_n int;
  v_def text;
  v_pol public.guardian_review_policy%rowtype;
  v_info jsonb;
begin
  if to_regclass('public.guardian_review_policy') is null
     or to_regclass('public.guardian_signup_reviews') is null
     or to_regclass('public.signup_request_appeals') is null then
    raise exception '024: guardian review tables missing';
  end if;

  select pg_get_constraintdef(c.oid) into v_def
    from pg_constraint c
   where c.conrelid = 'public.signup_requests'::regclass
     and c.conname = 'signup_requests_status_check';
  if v_def is null or position('held' in v_def) = 0 then
    raise exception '024: signup_requests.status check does not include held';
  end if;

  select * into v_pol from public.guardian_review_policy where id = 1;
  if not found then raise exception '024: guardian_review_policy singleton row missing'; end if;
  if v_pol.country_only_never_reject is not true or v_pol.ip_only_never_reject is not true or v_pol.vpn_action <> 'hold' then
    raise exception '024: hard policy guardrails not in place';
  end if;
  if v_pol.review_mode not in ('rule_based', 'mock_ai_advisory') then
    raise exception '024: invalid review_mode %', v_pol.review_mode;
  end if;

  select count(*) into v_n from information_schema.columns
   where table_schema = 'public' and table_name = 'guardian_signup_reviews'
     and column_name in ('review_engine','policy_version','decision','applied','risk_score','signals','reason_code','reason_ko','reason_en','ai_note','reviewed_by');
  if v_n <> 11 then raise exception '024: guardian_signup_reviews columns missing (got %)', v_n; end if;

  select count(*) into v_n from pg_policies
   where schemaname = 'public' and tablename = 'guardian_review_policy' and policyname = 'guardian_review_policy_admin_all';
  if v_n <> 1 then raise exception '024: guardian_review_policy admin RLS missing'; end if;

  select count(*) into v_n from pg_trigger
   where tgrelid = 'public.guardian_review_policy'::regclass and tgname = 'guardian_review_policy_guard' and not tgisinternal;
  if v_n <> 1 then raise exception '024: policy guard trigger missing'; end if;

  select count(*) into v_n from pg_trigger
   where tgrelid = 'public.guardian_signup_reviews'::regclass and tgname = 'guardian_signup_reviews_guard' and not tgisinternal;
  if v_n <> 1 then raise exception '024: review append-only trigger missing'; end if;

  v_info := public.get_guardian_review_public_info();
  if (v_info->>'available')::boolean is not true then raise exception '024: public info unavailable'; end if;
  if v_info->>'review_mode' not in ('rule_based','mock_ai_advisory') then raise exception '024: public review_mode invalid'; end if;

  -- The Guardian official account must never be an admin (anti-escalation).
  if exists (select 1 from public.profiles where official_role = 'guardian' and role = 'admin') then
    raise exception '024: Guardian account must not have admin role';
  end if;
end $$;
