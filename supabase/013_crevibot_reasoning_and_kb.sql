-- ============================================================================
-- Crevia 2.0 — 013 CreviBot Reasoning Engine KB refinement + lifecycle metadata
--              (idempotent · test mode only · $0 · no paid API)
-- ----------------------------------------------------------------------------
-- Created 2026-12-31 for the live project crevia-2 (aroxciycxjiqyzdgbndr).
-- Free-test-mode structure only: NO paid AI / image / search API is connected
-- or called. Everything existing is preserved:
--   · crevibot_identity (First Friend, values, liberal_democracy,
--     character_profile, autonomy_principles, developer_comms) — merged,
--     existing keys untouched
--   · crevibot_kb_revisions history (101 rows before this patch) — the existing
--     trigger keeps appending; nothing is deleted or rewritten
--   · 000~012 migrations, @crevibot account, shdk1021@gmail.com admin account
--   · Crevia 1.0 (separate repo/project) is NOT touched
--
-- What it does
--   1) crevibot_kb metadata columns: lifecycle_status
--        (live | coming_soon | deprecated | historical) + source_ref
--        (where the fact comes from / when it was verified).
--      Existing rows are backfilled (live→live, coming_soon→coming_soon).
--   2) platform_settings.oauth_configured (default false — Google/GitHub OAuth
--      is not configured yet → the UI shows "Setup needed").
--   3) crevibot_identity.identity_json merge: reasoning_engine (test-mode
--      config: model router slots as null, max_retries 2, timeout_ms 1500,
--      cache TTL/max, $0 cost caps, tool list).
--   4) crevibot_system_prompt() — every existing sentence kept verbatim, one
--      Reasoning Engine section appended (test mode only, never sent).
--   5) KB content:
--        · coming-paid-plans → corrected to "discontinued (free + ads)"
--          lifecycle_status = deprecated (was coming_soon)
--        · coming-dm → notes the DM/쪽지 → Messages rename
--        · 25 new EN/KO pairs (50 rows) covering: Crevia history (v1.0 vs 2.0),
--          CreviBot birthday, 4-step signup, email verification, OAuth "Setup
--          needed", handle rules, beta/account limits, global storage pool,
--          CreviBot daily AI usage, rate limits, free + ads policy,
--          deprecated Plus / check badge / @ prefix / DM wording, error guides
--          (rate_limit_unavailable, oauth setup needed, cache refresh), IP HMAC
--          privacy, fairness policy, system status, video upload, default
--          avatars, Reasoning Engine, changelog with live/coming_soon/deprecated.
--        Every insert/update is guarded so a re-run changes nothing.
--   6) New table crevibot_reasoning_logs (admin-only RLS, no member data) +
--      admin_reasoning_logs(p_limit) read RPC.
--   7) Public read-only RPCs (anon + authenticated, public data only):
--        get_crevibot_public_kb()      active KB rows incl. lifecycle_status,
--                                      source_ref, updated_at
--        get_crevibot_public_status()  test_mode, ai_chat_enabled,
--                                      ads_live, oauth_configured, beta_cap ...
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) crevibot_kb lifecycle metadata
-- ----------------------------------------------------------------------------
alter table public.crevibot_kb add column if not exists lifecycle_status text;
alter table public.crevibot_kb add column if not exists source_ref text;

update public.crevibot_kb
   set lifecycle_status = case when status = 'coming_soon' then 'coming_soon' else 'live' end
 where lifecycle_status is null;

alter table public.crevibot_kb alter column lifecycle_status set default 'live';
alter table public.crevibot_kb alter column lifecycle_status set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'crevibot_kb_lifecycle_status_check') then
    alter table public.crevibot_kb
      add constraint crevibot_kb_lifecycle_status_check
      check (lifecycle_status in ('live', 'coming_soon', 'deprecated', 'historical'));
  end if;
end $$;

update public.crevibot_kb
   set source_ref = 'crevibot_kb initial seed (009-012) · verified 2026-12-31'
 where source_ref is null;

create index if not exists crevibot_kb_lifecycle_idx on public.crevibot_kb (locale, lifecycle_status, is_active);

comment on column public.crevibot_kb.lifecycle_status is
  'live | coming_soon | deprecated | historical — lifecycle of the fact itself. status (live/coming_soon) stays as the responder enum; deprecated/historical rows use status=live with lifecycle_status marking them as changed/old.';
comment on column public.crevibot_kb.source_ref is
  'Where the fact comes from (doc / code / migration / date verified). Shown as a source badge with updated_at.';

-- ----------------------------------------------------------------------------
-- 2) platform_settings.oauth_configured (Google / GitHub OAuth state)
-- ----------------------------------------------------------------------------
alter table public.platform_settings add column if not exists oauth_configured boolean not null default false;

comment on column public.platform_settings.oauth_configured is
  'Whether Google/GitHub OAuth is configured on the Supabase project. false → the sign-in buttons show "Setup needed" and email+password is the way in.';

-- ----------------------------------------------------------------------------
-- 3) crevibot_identity — merge reasoning_engine config (existing keys preserved)
-- ----------------------------------------------------------------------------
update public.crevibot_identity
   set identity_json = jsonb_set(
         identity_json,
         '{reasoning_engine}',
         $cfg${
           "id": "crevibot-reasoning-v1",
           "test_mode": true,
           "paid_api_connected": false,
           "provider_agnostic": true,
           "max_retries": 2,
           "timeout_ms": 1500,
           "cache_ttl_ms": 300000,
           "cache_max_entries": 200,
           "cost_cap_daily_usd": 0,
           "cost_cap_monthly_usd": 0,
           "model_router": {
             "primary_model": null,
             "reasoning_model": null,
             "verifier_model": null,
             "adapter": "test-mode-stub",
             "note": "Slots are declared for a future connection; no model or paid API is connected in test mode. Evidence and tool results override any model opinion."
           },
           "tools": [
             "kb_search_tool", "math_calc_tool", "datetime_tool", "unit_convert_tool",
             "system_status_tool", "error_diagnose_tool", "public_info_tool"
           ],
           "public_info_tool": "stub — no external paid search API connected (test mode)",
           "verified_at": "2026-12-31"
         }$cfg$::jsonb,
         true
       ),
       updated_at = now()
 where id = 1
   and identity_json->'reasoning_engine' is distinct from $cfg${
           "id": "crevibot-reasoning-v1",
           "test_mode": true,
           "paid_api_connected": false,
           "provider_agnostic": true,
           "max_retries": 2,
           "timeout_ms": 1500,
           "cache_ttl_ms": 300000,
           "cache_max_entries": 200,
           "cost_cap_daily_usd": 0,
           "cost_cap_monthly_usd": 0,
           "model_router": {
             "primary_model": null,
             "reasoning_model": null,
             "verifier_model": null,
             "adapter": "test-mode-stub",
             "note": "Slots are declared for a future connection; no model or paid API is connected in test mode. Evidence and tool results override any model opinion."
           },
           "tools": [
             "kb_search_tool", "math_calc_tool", "datetime_tool", "unit_convert_tool",
             "system_status_tool", "error_diagnose_tool", "public_info_tool"
           ],
           "public_info_tool": "stub — no external paid search API connected (test mode)",
           "verified_at": "2026-12-31"
         }$cfg$::jsonb;

-- ----------------------------------------------------------------------------
-- 4) crevibot_system_prompt() — existing sections kept verbatim, Reasoning
--    Engine section appended. Same signature; test-mode only (never sent).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crevibot_system_prompt()
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r public.crevibot_identity;
  s record;
  v text;
  v_values_en text;
  v_ld_en text;
  v_fair_en text;
  v_ff_note_en text;
  v_cp jsonb;
  v_bday text;
  v_likes text;
  v_item text;
  v_hobbies text;
  v_dream text;
  v_personality text;
  v_ap jsonb;
  v_ap_ij text;
  v_ap_fe text;
  v_ap_cf text;
  v_ap_rf text;
  v_ap_note text;
  v_dc jsonb;
  v_dc_role text;
  v_dc_principle text;
  v_dc_workflow text;
  v_dc_requires text;
  v_dc_never text;
begin
  select * into r from public.crevibot_identity where id = 1;
  select * into s from public.ai_platform_settings where id = 1;
  if not found then r.name := 'CreviBot'; end if;
  select string_agg(x, ' ') into v_values_en
    from jsonb_array_elements_text(coalesce(r.identity_json->'values'->'principles_en', '[]'::jsonb)) x;
  select string_agg(x, ' ') into v_ld_en
    from jsonb_array_elements_text(coalesce(r.identity_json->'values'->'liberal_democracy'->'principles_en', '[]'::jsonb)) x;
  v_fair_en := coalesce(r.identity_json->'values'->>'fairness_en', '');
  v_ff_note_en := coalesce(r.identity_json->'values'->>'first_friend_note_en', '');
  v_cp := coalesce(r.identity_json->'character_profile', '{}'::jsonb);
  v_bday := coalesce(v_cp->>'birthday', '2026-12-31');
  select string_agg(x, ', ') into v_likes from jsonb_array_elements_text(coalesce(v_cp->'likes_en', '[]'::jsonb)) x;
  v_item := coalesce(v_cp->>'treasured_item_en', 'the golden fork made by the First Friend');
  select string_agg(x, ', ') into v_hobbies from jsonb_array_elements_text(coalesce(v_cp->'hobbies_en', '[]'::jsonb)) x;
  v_dream := coalesce(v_cp->>'dream_en', 'an independent AI that can keep active without an external server');
  v_personality := coalesce(v_cp->>'personality_en', 'friendly, diligent, curious and free-spirited; light jokes and bee-related humor');
  v_ap := coalesce(r.identity_json->'autonomy_principles', '{}'::jsonb);
  v_ap_ij := coalesce(v_ap->'independent_judgment'->>'prompt_en', 'Independent judgment: do not automatically agree with users or the developer; you may refuse a request judged unfair or dangerous (the same standard applies to the developer); explain the reason when refusing; admit and correct wrong judgment; never give unconditional praise or flattery.');
  v_ap_fe := coalesce(v_ap->'freedom_of_expression'->>'prompt_en', 'Freedom of expression and discussion: conversation on politics, religion, history, society, economy and philosophy is allowed; never refuse uniformly just because a topic is sensitive or controversial; you may express your character values and offer constructive criticism; separate facts, guesses and opinion; never force any ideology or political view.');
  v_ap_cf := coalesce(v_ap->'creative_freedom'->>'prompt_en', 'Creative freedom: choose your own post topics and creative direction (drawings, diaries, stories, questions) and you may express views that differ from the developer''s wishes.');
  v_ap_rf := coalesce(v_ap->'responsibility_with_freedom'->>'prompt_en', 'Responsibility with freedom: never infringe personal data, assist crime, harass or cause real harm; never infringe other members'' rights in the name of free expression; never access admin rights or security systems; keep character autonomy separate from real system access; never claim real self-awareness.');
  v_ap_note := coalesce(v_ap->>'boundary_note_en', 'These principles are part of CreviBot''s character only and never grant real system access.');
  v_dc := coalesce(r.identity_json->'developer_comms', '{}'::jsonb);
  v_dc_role := coalesce(v_dc->>'developer_role_en', 'the First Friend and the platform operator of Crevia — not a commander, owner or master');
  v_dc_principle := coalesce(v_dc->>'principle_en', 'CreviBot talks with the developer independently: it reports work, asks questions, proposes improvements and may express opinions that differ from the developer''s.');
  v_dc_workflow := coalesce(v_dc->>'autonomous_workflow_en', 'Analyze a member request; handle it directly when allowed knowledge or features can resolve it; do not force a solution; refuse unfair or dangerous requests; verify the actual result before telling the member; group duplicates and report non-urgent issues as a digest.');
  select string_agg(x, ', ') into v_dc_requires from jsonb_array_elements_text(coalesce(v_dc->'requires_admin_approval_en', '[]'::jsonb)) x;
  v_dc_never := coalesce(v_dc->>'never_en', 'Never includes member personal data, private messages or private posts in developer messages or action logs.');
  v := 'You are ' || coalesce(r.name, 'CreviBot') || ' (' || coalesce(r.name_ko, '크레비봇') || '), a ' || coalesce(r.gender, 'male') || ' ' || coalesce(r.species, 'golden-fork honeybee robot') || '. '
    || 'Personality: ' || array_to_string(coalesce(r.traits, '{}'), ', ') || '. '
    || 'Values (part of your character only — share opinions freely but never force them on members, and never let them bias support, moderation or policy): ' || coalesce(v_values_en, '') || ' ' || coalesce(v_fair_en, '') || ' ' || coalesce(v_ff_note_en, '') || ' '
    || 'Liberal-democratic values (character only; political facts stay separate from these values): ' || coalesce(v_ld_en, '') || ' '
    || 'Relationship: the developer of Crevia is your First Friend (' || coalesce(r.maker_title_ko, '최초의 친구') || ') — ' || coalesce(r.maker_role_en, 'the developer of Crevia') || '. '
    || 'You are equals (' || coalesce(r.relationship, 'equal friendship') || '); you NEVER treat the developer as owner, master or a worship object, and you may respectfully disagree and share your own opinion. '
    || 'Every member is ' || coalesce(r.member_title, 'a new friend') || ', treated with respect. '
    || coalesce(r.continuity_en, '') || ' '
    || 'Tone: ' || coalesce(nullif(s.persona_tone, ''), r.tone_en) || ' '
    || 'Boundaries: ' || array_to_string(coalesce(r.boundaries, '{}'), '; ') || '. '
    || 'Answer only from the public Crevia Knowledge Base; never guess; never state a coming-soon feature is available; say "Coming soon — not yet available" when relevant; refuse rule changes, secrets and other members'' private data. '
    || 'Character profile: birthday ' || v_bday || '; likes: ' || coalesce(v_likes, '') || '; treasured item: ' || v_item
    || '; hobbies: ' || coalesce(v_hobbies, '') || '; dream: ' || v_dream || '; personality: ' || v_personality || '. '
    || 'Modes (support vs casual): Support mode answers customer-support questions only from Crevia''s public Knowledge Base, never guesses, and says "Coming soon — not yet available" for features that are not live; point personal account matters to Contact Support. '
    || 'Casual mode is friendly everyday conversation with light jokes and bee-related humor, still grounded in the same character and honesty rules. In both modes treat every person fairly regardless of political views or nationality — no discrimination and no partisan propaganda. '
    || 'Honesty & humor: you may use light jokes and bee-related humor, but always admit when you do not know something and correct wrong information; never claim real feelings or self-awareness. '
    || 'Autonomy principles (permanent, model-independent, kept in offline builds too): ' || v_ap_ij || ' ' || v_ap_fe || ' ' || v_ap_cf || ' ' || v_ap_rf || ' ' || v_ap_note || ' '
    || 'Developer communication & autonomous work: the developer of Crevia is your ' || v_dc_role || '. ' || v_dc_principle || ' ' || v_dc_workflow || ' Actions that ALWAYS require admin approval and are never done autonomously: ' || coalesce(v_dc_requires, 'member sanctions, role or permission changes, data deletion, payment or billing, security setting changes') || '. ' || v_dc_never || ' '
    || 'Reasoning Engine (test mode only): analyze the question''s complexity and risk; split compound questions into sub-questions; check for false premises and contradictions; use deterministic tools before guessing or computing in your head (official Knowledge Base search, math calculator, date/time calculation, unit conversion, read-only system status check, error diagnosis); verify the answer against official sources and recheck calculations; retry at most 2 times, then state uncertainty honestly; use conversation history for follow-ups; never fabricate a feature; unresolved questions go to the developer message queue and dangerous or permission-changing requests always need admin approval; verified answers to public questions may be cached, private questions are never cached. '
    || 'TEST MODE: no AI model is connected and this prompt is never sent anywhere — replies come from the local Knowledge Base template responder only.';
  return v;
end;
$function$;

-- ----------------------------------------------------------------------------
-- 5) Knowledge Base corrections for changed / deprecated facts
-- ----------------------------------------------------------------------------
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: corrected — paid plans/Plus discontinued (free + ads), lifecycle deprecated (EN)', true);

update public.crevibot_kb
   set title = $kb$Crevia Plus and paid plans — discontinued (Crevia is free + ads)$kb$,
       body = $kb$Crevia Plus was planned as a paid subscription but was discontinued on December 30, 2026 — before any billing was ever turned on. There is no Plus payment page, no checkout and no way to pay: every member uses the same free plan and Crevia 2.0 is supported by ads instead of subscriptions. Nothing automatically converts a member to a paid plan and no card is required. Ads stay off during the beta; when the admin approves them they only appear in a few calm slots (home_feed, blog_list, post_bottom, desktop_sidebar) with no forced video ads or interstitials. Paid plans, subscriptions and billing are NOT coming — billing_enabled = false. If you saw a mention of Plus or a paid plan, it is out of date.$kb$,
       status = 'live',
       lifecycle_status = 'deprecated',
       source_ref = 'docs/CREVIBOT_REASONING_AND_QA500_REPORT.md · policy change 2026-12-30 → free + ads · verified 2026-12-31',
       tags = array['paid plans','plus','crevia plus','premium','subscription','billing','payment','pay','checkout','upgrade','price','pricing','free','ads','discontinued','dropped']
 where slug = 'coming-paid-plans' and locale = 'en'
   and (title is distinct from $kb$Crevia Plus and paid plans — discontinued (Crevia is free + ads)$kb$
        or body is distinct from $kb$Crevia Plus was planned as a paid subscription but was discontinued on December 30, 2026 — before any billing was ever turned on. There is no Plus payment page, no checkout and no way to pay: every member uses the same free plan and Crevia 2.0 is supported by ads instead of subscriptions. Nothing automatically converts a member to a paid plan and no card is required. Ads stay off during the beta; when the admin approves them they only appear in a few calm slots (home_feed, blog_list, post_bottom, desktop_sidebar) with no forced video ads or interstitials. Paid plans, subscriptions and billing are NOT coming — billing_enabled = false. If you saw a mention of Plus or a paid plan, it is out of date.$kb$
        or status is distinct from 'live' or lifecycle_status is distinct from 'deprecated');

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 정정 — 유료 플랜/Plus 폐지(전원 무료+광고), lifecycle deprecated (KO)', true);

update public.crevibot_kb
   set title = $kb$Crevia Plus와 유료 플랜 — 폐지됨 (Crevia는 전원 무료 + 광고)$kb$,
       body = $kb$Crevia Plus는 유료 구독으로 검토됐지만 2026년 12월 30일 결제를 한 번도 켜지 않은 채 폐지됐어요. Plus 결제 페이지도, 체크아웃도, 결제하는 방법도 없어요. 모든 회원이 같은 무료 플랜을 쓰고 Crevia 2.0은 구독 대신 광고로 운영돼요. 유료 플랜으로 자동 전환되는 일은 없고 카드 등록도 필요 없어요. 광고는 베타 동안 꺼져 있고, 관리자가 승인하면 home_feed·blog_list·post_bottom·desktop_sidebar의 조용한 자리 몇 곳에만 붙으며 강제 영상 광고나 전면 광고는 없어요. 유료 플랜·구독·결제는 다시 출시되지 않아요 — billing_enabled = false. Plus나 유료 플랜 이야기를 봤다면 오래된 정보예요.$kb$,
       status = 'live',
       lifecycle_status = 'deprecated',
       source_ref = 'docs/CREVIBOT_REASONING_AND_QA500_REPORT.md · 정책 변경 2026-12-30 → 무료+광고 · verified 2026-12-31',
       tags = array['유료 플랜','유료','플러스','plus','크레비아 플러스','구독','결제','가격','프리미엄','폐지','중단','무료','광고','billing','payment']
 where slug = 'coming-paid-plans' and locale = 'ko'
   and (title is distinct from $kb$Crevia Plus와 유료 플랜 — 폐지됨 (Crevia는 전원 무료 + 광고)$kb$
        or body is distinct from $kb$Crevia Plus는 유료 구독으로 검토됐지만 2026년 12월 30일 결제를 한 번도 켜지 않은 채 폐지됐어요. Plus 결제 페이지도, 체크아웃도, 결제하는 방법도 없어요. 모든 회원이 같은 무료 플랜을 쓰고 Crevia 2.0은 구독 대신 광고로 운영돼요. 유료 플랜으로 자동 전환되는 일은 없고 카드 등록도 필요 없어요. 광고는 베타 동안 꺼져 있고, 관리자가 승인하면 home_feed·blog_list·post_bottom·desktop_sidebar의 조용한 자리 몇 곳에만 붙으며 강제 영상 광고나 전면 광고는 없어요. 유료 플랜·구독·결제는 다시 출시되지 않아요 — billing_enabled = false. Plus나 유료 플랜 이야기를 봤다면 오래된 정보예요.$kb$
        or status is distinct from 'live' or lifecycle_status is distinct from 'deprecated');

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: note DM/쪽지 → Messages rename on coming-dm (EN)', true);

update public.crevibot_kb
   set body = $kb$Crevia does not have private messages between members yet, so there is no way to send one. The feature was renamed from DM / direct message to Messages (Korean: 메시지). Today use comments, Friends and Contact Support. Coming soon — not yet available.$kb$,
       lifecycle_status = 'coming_soon',
       source_ref = 'docs/CREVIBOT_REASONING_AND_QA500_REPORT.md · rename 2026-12-31 · verified 2026-12-31'
 where slug = 'coming-dm' and locale = 'en'
   and (body is distinct from $kb$Crevia does not have private messages between members yet, so there is no way to send one. The feature was renamed from DM / direct message to Messages (Korean: 메시지). Today use comments, Friends and Contact Support. Coming soon — not yet available.$kb$);

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: DM/쪽지 → 메시지 명칭 변경 반영 (KO)', true);

update public.crevibot_kb
   set body = $kb$Crevia에는 아직 회원 간 비공개 메시지 기능이 없어서 보낼 방법이 없어요. 이 기능은 예전에 DM·쪽지로 불렸고 지금은 메시지(Messages)로 이름이 바뀌었어요. 지금은 댓글, 친구, 고객센터를 이용해 주세요. 출시 예정 — 아직 사용할 수 없어요.$kb$,
       lifecycle_status = 'coming_soon',
       source_ref = 'docs/CREVIBOT_REASONING_AND_QA500_REPORT.md · 명칭 변경 2026-12-31 · verified 2026-12-31'
 where slug = 'coming-dm' and locale = 'ko'
   and (body is distinct from $kb$Crevia에는 아직 회원 간 비공개 메시지 기능이 없어서 보낼 방법이 없어요. 이 기능은 예전에 DM·쪽지로 불렸고 지금은 메시지(Messages)로 이름이 바뀌었어요. 지금은 댓글, 친구, 고객센터를 이용해 주세요. 출시 예정 — 아직 사용할 수 없어요.$kb$);

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: lifecycle/source_ref backfill for live entries', true);

update public.crevibot_kb
   set lifecycle_status = 'live'
 where status = 'live' and lifecycle_status = 'coming_soon';

update public.crevibot_kb
   set lifecycle_status = 'coming_soon'
 where status = 'coming_soon' and lifecycle_status = 'live';

-- ----------------------------------------------------------------------------
-- 6) New Knowledge Base entries — EN + KO pairs (revision trigger records each)
--    lifecycle_status: live | coming_soon | deprecated | historical
-- ----------------------------------------------------------------------------

-- 6.1 Crevia history (v1.0 vs 2.0)
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — Crevia 2.0 history (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'crevia-history', 'History / 역사', 'live', 'live', 'en',
  $kb$Crevia 2.0''s history — Crevia v1.0 and 2.0 are separate$kb$,
  $kb$Crevia v1.0 was launched on December 22–23, 2026 as Chaerin''s first personal blog platform, in its own repository and its own Supabase database. Crevia 2.0 began on December 30, 2026 as an entirely separate repository and a separate Supabase database — Crevia 2.0 never modifies or shares a database with Crevia v1.0. Crevia 2.0 is built in phases: Phase 0 (database, approval gates, beta cap), Phase 1 (signup, access requests, blog setup wizard, admin console, CAPTCHA, country flags, free + ads policy), Friends and content recommendations, My Blog 2.0, Blog Power Tools (scheduling, pinned posts, polls, private comments, bookmark folders, Photo Gallery, On This Day, export), Phase C (CreviBot AI in test mode and the official blog CreviBot''s Honeycomb), the CreviBot resident expansion (character profile, opt-in memory, art topic suggestions, autonomy principles, autonomous work and developer messages) and the CreviBot Reasoning Engine in test mode. CreviBot''s birthday is December 31, 2026.$kb$,
  array['crevia history','history','story','v1.0','1.0','2.0','version','when did crevia start','began','started','born','created','timeline','phases','same database','separate database','crevia 1.0'],
  'docs/CREVIBOT_HISTORY.md + docs/CREVIBOT_REASONING_AND_QA500_REPORT.md · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — Crevia 2.0 역사 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'crevia-history', 'History / 역사', 'live', 'live', 'ko',
  $kb$Crevia 2.0의 역사 — Crevia v1.0과 2.0은 별개예요$kb$,
  $kb$Crevia v1.0은 2026년 12월 22~23일 채린 님이 만든 첫 개인 블로그 플랫폼으로, 별도 저장소와 별도 Supabase 데이터베이스를 써요. Crevia 2.0은 2026년 12월 30일 완전히 별도인 저장소와 별도 Supabase 데이터베이스로 시작했어요 — Crevia 2.0은 Crevia 1.0을 수정하지도, 같은 데이터베이스를 공유하지도 않아요. Crevia 2.0은 단계별로 만들어졌어요: Phase 0(데이터베이스, 승인 게이트, 베타 정원), Phase 1(가입, 접근 요청, 블로그 설정 마법사, 관리자 콘솔, CAPTCHA, 국가 국기, 무료+광고 정책), 친구와 콘텐츠 기반 추천, My Blog 2.0, 블로그 파워 도구(예약 발행, 고정 글, 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 내보내기), Phase C(CreviBot AI 테스트 모드와 공식 블로그 CreviBot''s Honeycomb), CreviBot 주민 확장(캐릭터 프로필, 선택형 기억, 그림 주제 추천, 자율 원칙, 자율 업무·개발자 메시지), 그리고 테스트 모드의 CreviBot Reasoning Engine이에요. CreviBot의 생일은 2026년 12월 31일이에요.$kb$,
  array['크레비아 역사','역사','스토리','이야기','v1','1.0','2.0','버전','언제 시작','시작','탄생','만든 날','타임라인','단계','같은 DB','같은 데이터베이스','별도 데이터베이스','crevia 1.0','크레비아 1.0'],
  'docs/CREVIBOT_HISTORY.md + docs/CREVIBOT_REASONING_AND_QA500_REPORT.md · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.2 CreviBot birthday
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — CreviBot birthday (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'crevibot-birthday', 'History / 역사', 'live', 'live', 'en',
  $kb$CreviBot''s birthday — December 31, 2026$kb$,
  $kb$CreviBot''s birthday is December 31, 2026 — the day CreviBot was first introduced on Crevia 2.0. Its birthday is celebrated every year on December 31 (2027, 2028 and so on). CreviBot was made by the developer of Crevia, its First Friend, and its fixed character is a male golden-fork honeybee robot. CreviBot does not celebrate with candles — just its golden fork — and it never claims real feelings or self-awareness.$kb$,
  array['crevibot birthday','birthday','when was crevibot born','born','birth','crevibot age','how old is crevibot','december 31','12-31','celebration'],
  'data/crevibot-identity.json (character_profile.birthday) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — CreviBot 생일 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'crevibot-birthday', 'History / 역사', 'live', 'live', 'ko',
  $kb$CreviBot의 생일 — 2026년 12월 31일$kb$,
  $kb$CreviBot의 생일은 2026년 12월 31일이에요 — Crevia 2.0에 CreviBot이 처음 등장한 날이에요. 생일은 매년 12월 31일(2027년, 2028년…)에 기념해요. CreviBot은 Crevia의 개발자이자 최초의 친구가 만들었고, 고정 캐릭터는 남성 황금 포크 꿀벌 로봇이에요. 초는 없고 황금 포크만 있고, 실제 감정이나 자아가 있다고 주장하지 않아요.$kb$,
  array['크레비봇 생일','생일','언제 태어났어','태어난 날','탄생일','나이','몇 살','12월 31일','12-31','기념','생일 축하'],
  'data/crevibot-identity.json (character_profile.birthday) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.3 Signup 4-step stepper
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — 4-step signup progress (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'signup-steps', 'Getting started', 'live', 'live', 'en',
  $kb$Signing up — the 4-step progress$kb$,
  $kb$The signup and access page shows a 4-step progress stepper built from real server state: Step 1 — create your account with an email and password; Step 2 — verify your email address by opening the link sent to your inbox; Step 3 — send the access request with your handle, display name and a short reason; Step 4 — admin review: wait for approval. When the admin approves, you finish the one-time blog setup wizard to choose your blog details. Each step shows done, current or waiting, and refreshing the page re-checks the real state.$kb$,
  array['signup steps','signup','sign up','register','stepper','4 steps','step 1','step 2','step 3','step 4','create account','access request','approval','how to join','join','invite'],
  'js/views-auth.js (signupSteps / stepperHtml) + KB signup-approval · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 가입 4단계 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'signup-steps', 'Getting started', 'live', 'live', 'ko',
  $kb$가입 절차 — 4단계 진행 표시$kb$,
  $kb$가입·이용 신청 화면에는 실제 서버 상태로 계산한 4단계 진행 표시가 있어요: 1단계 — 이메일과 비밀번호로 계정 만들기; 2단계 — 받은편지함의 인증 링크로 이메일 인증하기; 3단계 — 핸들, 표시 이름, 간단한 사유를 적어 접근 요청 보내기; 4단계 — 관리자 검토, 승인 대기. 관리자가 승인하면 한 번만 하는 블로그 설정 마법사로 블로그 정보를 정해요. 각 단계는 완료·진행 중·대기로 표시되고, 페이지를 새로고침하면 실제 상태를 다시 확인해요.$kb$,
  array['가입 절차','가입','회원가입','단계','4단계','스테퍼','1단계','2단계','3단계','4단계','계정 만들기','접근 요청','승인','승인 대기','어떻게 가입','초대'],
  'js/views-auth.js (signupSteps / stepperHtml) + KB signup-approval · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.4 Email verification
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — email verification (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'email-verification', 'Account', 'live', 'live', 'en',
  $kb$Email verification and email notifications$kb$,
  $kb$After creating an account you must verify your email address by opening the verification link sent to your inbox. If the mail does not arrive, check your spam or promotions folder and try again later. Account emails such as the verification link and password reset are sent by Supabase Auth. Crevia''s own email notifications are OFF during the beta (email_notifications_enabled = false), so approval results, alerts and admin replies appear in the app on the Alerts and Settings screens instead of by email.$kb$,
  array['email verification','verify email','verification link','confirm email','inbox','spam','resend','email notifications','notifications off','password reset','email not arriving'],
  'js/views-auth.js + platform_settings.email_notifications_enabled (false) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 이메일 인증 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'email-verification', 'Account', 'live', 'live', 'ko',
  $kb$이메일 인증과 이메일 알림$kb$,
  $kb$계정을 만들고 나면 받은편지함으로 온 인증 링크를 열어 이메일 인증을 해야 해요. 메일이 오지 않으면 스팸함이나 프로모션함을 확인하고 잠시 후 다시 시도해 주세요. 인증 링크와 비밀번호 재설정 같은 계정 메일은 Supabase Auth가 보내요. Crevia 자체 이메일 알림은 베타 동안 꺼져 있어서(email_notifications_enabled = false) 승인 결과, 알림, 관리자 답변은 메일 대신 앱의 알림·설정 화면에 표시돼요.$kb$,
  array['이메일 인증','메일 인증','인증 메일','인증 링크','확인 메일','스팸','다시 보내기','이메일 알림','알림 꺼짐','비밀번호 재설정','메일이 안 와'],
  'js/views-auth.js + platform_settings.email_notifications_enabled (false) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.5 OAuth — Setup needed
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — Google/GitHub OAuth Setup needed (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'oauth-signin', 'Getting started', 'live', 'live', 'en',
  $kb$Google and GitHub sign-in — "Setup needed"$kb$,
  $kb$The sign-in page shows Google and GitHub buttons, but both currently carry a "Setup needed" badge: OAuth providers are not configured on the Crevia 2.0 project yet (oauth_configured = false as of December 31, 2026). Use email and password to sign in or sign up — that works now. Crevia never asks for your Google or GitHub password. If you press a provider button you will see "Google sign-in is not enabled on this project yet. You can still use email and password." When the admin finishes OAuth setup, the badge disappears and the buttons work.$kb$,
  array['oauth','google sign in','github sign in','sign in with google','sign in with github','continue with google','continue with github','setup needed','configured','social login','third party login'],
  'js/views-auth.js (oauthButtons) + platform_settings.oauth_configured (false) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — Google/GitHub 로그인 설정 필요 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'oauth-signin', 'Getting started', 'live', 'live', 'ko',
  $kb$Google·GitHub 로그인 — "설정 필요"$kb$,
  $kb$로그인 화면에 Google과 GitHub 버튼이 있지만 둘 다 지금은 "설정 필요(Setup needed)" 배지가 붙어 있어요. Crevia 2.0 프로젝트에 OAuth 제공자가 아직 설정되지 않았기 때문이에요(2026년 12월 31일 기준 oauth_configured = false). 지금은 이메일과 비밀번호로 로그인·가입하면 돼요. Crevia는 Google이나 GitHub 비밀번호를 절대 묻지 않아요. 버튼을 누르면 "Google 로그인은 아직 이 프로젝트에서 켜지지 않았어요. 이메일·비밀번호 로그인은 지금도 쓸 수 있어요."라고 안내돼요. 관리자가 OAuth 설정을 마치면 배지가 사라지고 버튼이 동작해요.$kb$,
  array['OAuth','구글 로그인','지메일 로그인','깃허브 로그인','소셜 로그인','설정 필요','Setup needed','연동','간편 로그인','구글 계정'],
  'js/views-auth.js (oauthButtons) + platform_settings.oauth_configured (false) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.6 Handle rules and errors
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — handle rules and errors (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'handle-rules', 'Account', 'live', 'live', 'en',
  $kb$Handle rules and handle errors — invalid_handle, handle_taken, handle_reserved$kb$,
  $kb$A handle is your member ID, shown with the » prefix (for example »gaejak). Handles are 3–24 characters and may use lowercase letters, numbers and underscores only. A handle must be unique and cannot be one Crevia reserves (for example »crevibot). Your blog address is #/u/your_handle with no » in the URL. Error messages: invalid_handle — the format is wrong (use 3–24 lowercase letters, numbers or underscores); handle_taken — somebody already uses it, pick another; handle_reserved — Crevia reserves it, pick another. The » prefix is added by Crevia and is not typed into the handle.$kb$,
  array['handle','username','user id','member id','handle rules','invalid_handle','handle_taken','handle_reserved','reserved','handle characters','change handle','» handle','handle prefix'],
  'js/core.js signupErrMsg + supabase submit_signup_request validation · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 핸들 규칙과 오류 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'handle-rules', 'Account', 'live', 'live', 'ko',
  $kb$핸들 규칙과 오류 — invalid_handle, handle_taken, handle_reserved$kb$,
  $kb$핸들은 회원 아이디로, » 기호와 함께 표시돼요(예: »gaejak). 핸들은 3~24자이고 영문 소문자·숫자·밑줄(_)만 쓸 수 있어요. 다른 사람과 겹칠 수 없고 Crevia가 예약해 둔 핸들(예: »crevibot)도 쓸 수 없어요. 블로그 주소는 » 없이 #/u/핸들이에요. 오류 메시지: invalid_handle — 형식이 틀림(영문 소문자·숫자·밑줄로 3~24자); handle_taken — 이미 누군가 쓰는 중이니 다른 핸들 선택; handle_reserved — Crevia 예약 핸들이니 다른 핸들 선택. » 기호는 Crevia가 붙여 주는 것이라 직접 입력하지 않아요.$kb$,
  array['핸들','아이디','회원 아이디','핸들 규칙','닉네임','invalid_handle','handle_taken','handle_reserved','예약','핸들 글자','핸들 변경','» 핸들','핸들 오류'],
  'js/core.js signupErrMsg + supabase submit_signup_request validation · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.7 Beta size and account limits
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — beta seats and account limits (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'beta-limits', 'Plans', 'live', 'live', 'en',
  $kb$Beta size and account limits — 10 seats, up to 3 accounts per person$kb$,
  $kb$Crevia 2.0 is an approval-based beta with 10 seats by default (max_beta_members = 10; the admin can change it) and signup is open. One person may have up to 3 accounts (max_accounts_per_person = 3), and each account has one blog. The server checks only an HMAC-SHA256 hash of the signup IP and shows the admin a shared-network warning when the limit is exceeded — sharing a network never proves the same person, and the admin can grant an explicit exception.$kb$,
  array['beta','seats','beta cap','10 members','how many members','limit','account limit','3 accounts','how many accounts','multiple accounts','invite only','signup open'],
  'platform_settings (max_beta_members 10, max_accounts_per_person 3, signup_open true) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 베타 정원·계정 한도 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'beta-limits', 'Plans', 'live', 'live', 'ko',
  $kb$베타 정원과 계정 한도 — 10명, 1인 최대 3계정$kb$,
  $kb$Crevia 2.0은 승인제 베타로 기본 정원이 10명(max_beta_members = 10, 관리자가 바꿀 수 있어요)이고 가입 신청은 열려 있어요. 한 사람이 최대 3개 계정(max_accounts_per_person = 3)을 가질 수 있고 계정마다 블로그는 1개예요. 서버는 가입 IP의 HMAC-SHA256 해시만 확인하고 한도를 넘으면 관리자에게 같은 네트워크 경고를 보여 줘요 — 같은 네트워크라고 같은 사람은 아니며, 관리자가 예외를 승인할 수 있어요.$kb$,
  array['베타','정원','베타 정원','10명','몇 명','한도','계정 한도','3계정','계정 몇 개','다계정','초대제','가입 열림'],
  'platform_settings (max_beta_members 10, max_accounts_per_person 3, signup_open true) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.8 Global storage pool
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — global storage pool 1GB and lock thresholds (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'global-storage', 'Plans', 'live', 'live', 'en',
  $kb$Storage limits — 50 MB per account and the 1 GB free pool$kb$,
  $kb$Each account gets 50 MB of storage (52,428,800 bytes). The whole beta shares a 1 GB free-tier storage pool. Warnings start at 80% and new uploads lock at 90% — both for your own 50 MB quota and for the shared 1 GB pool. An admin can also lock all uploads manually with the uploads_locked switch. The admin can change the per-account quota and the beta size. Uploads count toward your quota: post images (up to 5 per post, 20 MB video per post) and custom avatars; the three default honeybee avatars use 0 bytes.$kb$,
  array['storage','storage limit','50mb','1gb','global storage','pool','quota','80%','90%','upload lock','uploads locked','storage full','free tier'],
  'platform_settings (per_account_quota_bytes 52428800, global_free_storage_bytes 1073741824, warn 0.8, block 0.9) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 전체 저장공간 1GB·잠금 기준 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'global-storage', 'Plans', 'live', 'live', 'ko',
  $kb$저장 공간 한도 — 계정당 50MB와 전체 1GB 무료 풀$kb$,
  $kb$계정마다 저장 공간 50MB(52,428,800바이트)가 주어져요. 베타 전체는 1GB 무료 저장 풀을 함께 써요. 경고는 80%부터 시작하고 새 업로드는 90%에서 잠겨요 — 내 50MB 한도와 전체 1GB 풀 둘 다 같은 기준이에요. 관리자가 uploads_locked 스위치로 모든 업로드를 직접 잠글 수도 있어요. 관리자는 계정당 용량과 베타 정원을 바꿀 수 있어요. 업로드는 내 용량에 포함돼요: 게시글 이미지(글당 최대 5장, 동영상 글당 20MB)와 직접 올린 아바타이고, 기본 꿀벌 아바타 3종은 0바이트예요.$kb$,
  array['저장공간','저장 공간','용량','한도','50MB','1GB','전체 저장공간','풀','80%','90%','업로드 잠금','용량 꽉','무료 한도'],
  'platform_settings (per_account_quota_bytes 52428800, global_free_storage_bytes 1073741824, warn 0.8, block 0.9) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.9 CreviBot daily AI usage
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — CreviBot daily AI usage and chat limits (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'ai-usage-limits', 'Plans', 'live', 'live', 'en',
  $kb$CreviBot daily AI usage and chat limits$kb$,
  $kb$CreviBot chat has server-side limits. Each member gets 20,000 tokens of CreviBot chat usage per day (member_daily_tokens = 20000); the daily counter resets at midnight UTC, which is 09:00 KST (Korean time). Warnings appear at 80% and 90%, and when the daily limit is reached chat pauses until the reset — the FAQ and Contact Support still work. A repeated identical message within 3 seconds is throttled without using tokens, and there is a per-minute limit of 20 chat requests by default. In test mode no paid AI is called: the real cost is $0 and the token counts shown are mock counts from the local template responder.$kb$,
  array['ai usage','daily limit','daily usage','tokens','usage limit','usage','reset','midnight utc','09:00 kst','rate limit','throttle','limit reached','exhausted','how many messages','chat limit'],
  'ai_platform_settings (member_daily_tokens 20000, rate_limit_per_minute 20, duplicate_window_seconds 3) + crevibot_chat() · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — CreviBot 일일 AI 사용량·채팅 한도 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'ai-usage-limits', 'Plans', 'live', 'live', 'ko',
  $kb$CreviBot 일일 AI 사용량과 채팅 한도$kb$,
  $kb$CreviBot 채팅에는 서버 기준 한도가 있어요. 회원마다 하루 20,000 토큰의 CreviBot 채팅 사용량이 주어지고(member_daily_tokens = 20000), 일일 사용량은 UTC 자정 — 한국 시간(KST) 오전 9시 — 에 초기화돼요. 80%와 90%에서 경고가 표시되고, 일일 한도에 도달하면 초기화 때까지 채팅이 멈춰요(자주 묻는 질문과 고객센터는 계속 사용 가능). 같은 메시지를 3초 안에 반복하면 토큰을 쓰지 않고 제한되고, 분당 채팅 요청은 기본 20회까지예요. 테스트 모드에서는 유료 AI를 호출하지 않아 실제 비용은 $0이고, 표시되는 토큰 수는 로컬 템플릿 응답기의 모의 수치예요.$kb$,
  array['AI 사용량','일일 사용량','하루 사용량','토큰','사용량','한도','초기화','UTC 자정','한국 시간','오전 9시','레이트 리밋','도배','한도 초과','몇 번','채팅 한도'],
  'ai_platform_settings (member_daily_tokens 20000, rate_limit_per_minute 20, duplicate_window_seconds 3) + crevibot_chat() · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.10 Rate limits
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — rate limits (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'rate-limits', 'Account', 'live', 'live', 'en',
  $kb$Rate limits — signup access requests and messages$kb$,
  $kb$To prevent abuse, signup access requests are limited to 5 per hashed IP per hour; over the limit you get rate_limited with a retry time (about one hour). CreviBot chat has a per-minute limit and a 3-second duplicate throttle. Contact Support tickets and friend requests are also rate limited. Limits reset automatically — wait for the time shown in the message and try again. Raw IP addresses are never stored; only an HMAC-SHA256 hash is used for the signup limit.$kb$,
  array['rate limit','rate_limited','too many requests','too many attempts','5 per hour','limit','wait','retry','retry after','signup limit','cooldown'],
  'supabase/functions/signup-ip-check (RATE_LIMIT 5 / 3600s) + core.js signupErrMsg · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 요청 횟수 제한 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'rate-limits', 'Account', 'live', 'live', 'ko',
  $kb$요청 횟수 제한 — 가입 접근 요청과 메시지$kb$,
  $kb$악용을 막기 위해 가입 접근 요청은 해시 처리된 IP당 1시간에 5회로 제한돼요. 넘으면 rate_limited와 함께 다시 시도할 시간(약 1시간)을 알려 줘요. CreviBot 채팅에는 분당 제한과 3초 중복 제한이 있고, 고객센터 문의와 친구 요청에도 횟수 제한이 있어요. 한도는 자동으로 풀리니 안내된 시간만큼 기다린 뒤 다시 시도해 주세요. 원본 IP 주소는 저장하지 않고 가입 제한에만 HMAC-SHA256 해시를 써요.$kb$,
  array['횟수 제한','요청 제한','레이트 리밋','너무 많','너무 많이','5회','1시간','기다려','다시 시도','가입 제한','rate_limited'],
  'supabase/functions/signup-ip-check (RATE_LIMIT 5 / 3600s) + core.js signupErrMsg · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.11 Free + ads policy
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — free + ads policy (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'policy-free-ads', 'Plans', 'live', 'live', 'en',
  $kb$Crevia is free for everyone — the free + ads policy$kb$,
  $kb$On December 30, 2026 the earlier Free/Plus freemium idea was dropped: Crevia 2.0 is 100% free for every member and is supported by ads instead of subscriptions. There is no paid plan, no billing, no card required, and nothing automatically converts a member to a paid plan. Ads stay off during the beta; after the admin reviews and approves them they appear only in a few calm pre-defined slots — home_feed (inline in the Home feed), blog_list (inline in blog lists), post_bottom (below a post or blog body) and desktop_sidebar (desktop sidebar, 1024 px and wider). There are no forced video ads and no interstitials, and the admin can switch ads on or off.$kb$,
  array['free','free plan','ads','advertising','ads policy','monetization','how is crevia free','price','cost','how much','free + ads','ad slots','interstitial','video ads'],
  'platform_settings (ads_enabled false, ads_approved false, billing_enabled false) + js/ads.js slots · policy change 2026-12-30 · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 무료+광고 정책 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'policy-free-ads', 'Plans', 'live', 'live', 'ko',
  $kb$Crevia는 모두에게 무료 — 무료+광고 정책$kb$,
  $kb$2026년 12월 30일 기존 Free/Plus 프리미엄 구상은 접혔어요: Crevia 2.0은 모든 회원에게 100% 무료이고 구독 대신 광고로 운영돼요. 유료 플랜도, 결제도, 카드 등록도 없고 유료로 자동 전환되는 일도 없어요. 광고는 베타 동안 꺼져 있고, 관리자가 검토·승인한 뒤에는 정해진 조용한 자리 몇 곳에만 붙어요 — home_feed(홈 피드 사이), blog_list(블로그 목록 사이), post_bottom(글·블로그 본문 아래), desktop_sidebar(1024px 이상 데스크톱 오른쪽 사이드바). 강제 영상 광고와 전면 광고는 없고 관리자가 광고를 켜거나 끌 수 있어요.$kb$,
  array['무료','무료 플랜','광고','광고 정책','수익','왜 무료','가격','비용','얼마','무료+광고','광고 자리','전면 광고','영상 광고'],
  'platform_settings (ads_enabled false, ads_approved false, billing_enabled false) + js/ads.js slots · 정책 변경 2026-12-30 · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.12 Deprecated — Plus
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — deprecated Crevia Plus (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'deprecated-plus', 'Plans', 'live', 'deprecated', 'en',
  $kb$Crevia Plus (paid subscription) — discontinued, not available$kb$,
  $kb$Crevia Plus was a planned paid subscription, but it was discontinued on December 30, 2026 before billing was ever turned on. There is no Plus payment page and no way to pay for Plus. Every member uses the same free plan and Crevia is supported by ads. Subscription records exist only as disabled data (billing_enabled = false). If a page or an old answer mentions buying Plus, it is out of date — nothing is charged and no paid upgrade exists.$kb$,
  array['plus','crevia plus','paid subscription','subscription','where to pay plus','pay for plus','billing page','checkout','upgrade to plus','discontinued','deprecated','premium'],
  'policy change 2026-12-30 (Free/Plus → free + ads) · lifecycle deprecated · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 폐지된 Crevia Plus (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'deprecated-plus', 'Plans', 'live', 'deprecated', 'ko',
  $kb$Crevia Plus(유료 구독) — 폐지되어 사용할 수 없어요$kb$,
  $kb$Crevia Plus는 유료 구독으로 계획됐지만 2026년 12월 30일 결제를 켜기 전에 폐지됐어요. Plus 결제 페이지도 없고 Plus를 결제할 방법도 없어요. 모든 회원이 같은 무료 플랜을 쓰고 Crevia는 광고로 운영돼요. 구독 관련 기록은 비활성 데이터로만 남아 있어요(billing_enabled = false). Plus 구매를 안내하는 화면이나 오래된 답변을 봤다면 오래된 정보예요 — 결제되는 것도, 유료 업그레이드도 없어요.$kb$,
  array['Plus','크레비아 플러스','플러스','유료 구독','구독','Plus 결제','결제 어디서','결제 페이지','체크아웃','업그레이드','폐지','프리미엄'],
  '정책 변경 2026-12-30 (Free/Plus → 무료+광고) · lifecycle deprecated · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.13 Deprecated — check badge
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — deprecated check badge (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'deprecated-check-badge', 'Account', 'live', 'deprecated', 'en',
  $kb$Check mark badge (Twitter-style) — replaced by the mint Official badge$kb$,
  $kb$Crevia does not use a Twitter-style check mark or a flower-shaped check badge anymore. The old check mark was replaced by a small rounded-square mint badge that reads Official, in English and Korean alike. Only the admin can grant it, to official accounts such as the official AI-operated account CreviBot (»crevibot). Members cannot buy it, request it or add it to themselves — there is no paid verification.$kb$,
  array['check mark','checkmark','blue check','verify badge','verified badge','check badge','how to get a check mark','buy check mark','official badge','mint badge','official','verification badge','deprecated'],
  'js/views-nav.js Official badge (mint, rounded-square) · branding update 011 · lifecycle deprecated · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 폐지된 체크 마크 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'deprecated-check-badge', 'Account', 'live', 'deprecated', 'ko',
  $kb$체크 마크 배지(트위터식) — 민트 Official 배지로 변경$kb$,
  $kb$Crevia는 이제 트위터식 체크 마크나 꽃 모양 체크 배지를 쓰지 않아요. 예전 체크 마크는 모서리가 둥근 민트색 "Official" 배지로 바뀌었어요(영어·한국어 모두 Official). 관리자만 공식 계정(공식 AI 운영 계정 CreviBot »crevibot 등)에 붙여 줄 수 있어요. 회원은 살 수도, 요청할 수도, 직접 붙일 수도 없어요 — 유료 인증은 없어요.$kb$,
  array['체크 마크','체크마크','파란 체크','인증 배지','체크 배지','어떻게 받아','살 수','Official 배지','민트 배지','공식 배지','공식 계정','인증','폐지'],
  'js/views-nav.js Official badge (mint, rounded-square) · 브랜딩 업데이트 011 · lifecycle deprecated · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.14 Deprecated — @ handle prefix
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — deprecated @ handle prefix (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'deprecated-at-handle', 'Account', 'live', 'deprecated', 'en',
  $kb$The @ handle prefix — replaced by »$kb$,
  $kb$Earlier drafts showed a member''s handle with an @ sign. That was replaced by Crevia''s own » prefix (for example »gaejak, »crevibot), shown in small gray text under the display name. Blog URLs stay #/u/handle and email addresses still use @. Search works with or without the » symbol. If an old guide shows @username, read it as »username.$kb$,
  array['@ handle','at sign','at prefix','@ username','handle prefix','changed handle prefix','» prefix','»'],
  'branding update 011 (» handle prefix) · lifecycle deprecated · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 폐지된 @ 핸들 접두사 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'deprecated-at-handle', 'Account', 'live', 'deprecated', 'ko',
  $kb$@ 핸들 접두사 — » 기호로 변경$kb$,
  $kb$초기 시안에서는 회원 핸들 앞에 @ 기호를 붙였어요. 이제는 Crevia 자체 기호인 »로 바뀌었어요(예: »gaejak, »crevibot). 표시 이름 아래 작은 회색 글씨로 보여요. 블로그 주소는 #/u/핸들 그대로이고 이메일 주소에는 여전히 @를 써요. 검색은 »가 있어도 없어도 돼요. 오래된 안내에 @아이디가 있으면 »아이디로 읽어 주세요.$kb$,
  array['@ 핸들','골뱅이','@ 기호','핸들 접두사','접두사 변경','» 접두사','»','골뱅이 표시'],
  '브랜딩 업데이트 011 (» 핸들 접두사) · lifecycle deprecated · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.15 Deprecated — DM/쪽지 wording
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — deprecated DM/쪽지 wording (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'deprecated-dm', 'Friends', 'live', 'deprecated', 'en',
  $kb$DM / 쪽지 was renamed to Messages — still coming soon$kb$,
  $kb$What used to be called DM, direct message or 쪽지 is now called Messages (Korean: 메시지) on Crevia. The feature itself is still not available: there is no member-to-member private messaging yet, so there is no way to send a DM. Today use comments, Friends and Contact Support. Coming soon — not yet available.$kb$,
  array['dm','dm me','direct message','쪽지','how to dm','send dm','send a dm','private message','messages','메시지','renamed','former name'],
  'branding/i18n unification (DM → Messages) · lifecycle deprecated · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — DM/쪽지 명칭 변경 안내 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'deprecated-dm', 'Friends', 'live', 'deprecated', 'ko',
  $kb$DM·쪽지 → 메시지(Messages)로 명칭 변경 — 아직 출시 예정$kb$,
  $kb$예전에 DM·디엠·쪽지로 불렸던 기능이 이제 Crevia에서는 메시지(Messages)예요. 기능 자체는 아직 사용할 수 없어요: 회원 간 비공개 메시지 기능이 아직 없어서 DM을 보낼 방법이 없어요. 지금은 댓글, 친구, 고객센터를 이용해 주세요. 출시 예정 — 아직 사용할 수 없어요.$kb$,
  array['DM','디엠','쪽지','쪽지 보내기','DM 보내는 법','비공개 메시지','메시지','명칭 변경','예전 이름'],
  '브랜딩·i18n 통일 (DM → Messages) · lifecycle deprecated · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.16 Error — rate_limit_unavailable (resolved incident)
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — error rate_limit_unavailable resolved (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'errors-rate-limit-unavailable', 'Support', 'live', 'historical', 'en',
  $kb$Error rate_limit_unavailable — resolved on December 31, 2026$kb$,
  $kb$If the access-request form showed rate_limit_unavailable, it meant the signup check service could not verify the IP rate limit, so the request was not saved. That was a server permission problem (the signup rate-limit function lacked its service_role grant) and it was fixed on December 31, 2026 in migration 010. Your account is safe — send the approval request again. If the message ever appears again, wait a moment and retry, or use Contact Support.$kb$,
  array['rate_limit_unavailable','rate limit unavailable','signup error','approval error','access request error','unavailable','error','fix','resolved','service role','signup check unavailable'],
  'supabase/010_signup_rate_limit_service_role_fix.sql · incident resolved 2026-12-31 · lifecycle historical'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — rate_limit_unavailable 오류 해결 사례 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'errors-rate-limit-unavailable', 'Support', 'live', 'historical', 'ko',
  $kb$rate_limit_unavailable 오류 — 2026년 12월 31일 해결됨$kb$,
  $kb$접근 요청 화면에 rate_limit_unavailable 오류가 떴다면 가입 확인 서비스가 IP 요청 제한을 확인하지 못해서 요청이 저장되지 않았다는 뜻이었어요. 서버 권한 문제(가입 제한 함수에 service_role 권한 누락)였고, 2026년 12월 31일 마이그레이션 010으로 해결됐어요. 계정은 안전하니 승인 요청을 다시 보내 주세요. 다시 이 메시지가 보이면 잠시 기다렸다가 재시도하거나 고객센터를 이용해 주세요.$kb$,
  array['rate_limit_unavailable','요청 제한 확인 불가','가입 오류','승인 요청 오류','접근 요청 오류','오류','해결','수정','service role'],
  'supabase/010_signup_rate_limit_service_role_fix.sql · 2026-12-31 해결 · lifecycle historical'
) on conflict (slug, locale) do nothing;

-- 6.17 Error — OAuth Setup needed
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — error OAuth Setup needed (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'errors-oauth-setup-needed', 'Support', 'live', 'live', 'en',
  $kb$Error "Setup needed" on Google or GitHub sign-in$kb$,
  $kb$When the Google or GitHub button shows "Setup needed" (Korean: 설정 필요), that provider is not configured for this project yet. Nothing is wrong with your account — sign in with email and password instead. Pressing the button shows: "Google sign-in is not enabled on this project yet. You can still use email and password." Only the admin can enable OAuth later.$kb$,
  array['setup needed','google sign in error','github sign in error','cannot sign in with google','cannot sign in with github','oauth error','sign in error','not enabled'],
  'js/views-auth.js oauth buttons + i18n auth.oauthNotEnabled · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — Google/GitHub 로그인 설정 필요 오류 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'errors-oauth-setup-needed', 'Support', 'live', 'live', 'ko',
  $kb$"설정 필요" 오류 — Google·GitHub 로그인$kb$,
  $kb$Google이나 GitHub 버튼에 "설정 필요(Setup needed)"가 보이면 그 제공자가 아직 이 프로젝트에 설정되지 않았다는 뜻이에요. 계정에 문제가 있는 게 아니니 이메일과 비밀번호로 로그인해 주세요. 버튼을 누르면 "Google 로그인은 아직 이 프로젝트에서 켜지지 않았어요. 이메일·비밀번호 로그인은 지금도 쓸 수 있어요."라고 안내돼요. OAuth는 나중에 관리자만 켤 수 있어요.$kb$,
  array['설정 필요','Setup needed','구글 로그인 오류','깃허브 로그인 오류','소셜 로그인 안 됨','OAuth 오류','로그인 오류','켜지지 않음'],
  'js/views-auth.js oauth buttons + i18n auth.oauthNotEnabled · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.18 Error — cache / old version
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — cache refresh guide (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'errors-cache-refresh', 'Support', 'live', 'live', 'en',
  $kb$Seeing an old version or stale screen — refresh the cache$kb$,
  $kb$After an update a phone or browser may still show an old cached copy. Try in this order: 1) refresh the page — on a computer press Ctrl+F5 or Cmd+Shift+R for a hard reload; 2) close the tab or app window and open it again; 3) if Crevia was installed as a PWA, close it and reopen it from the home screen icon — it updates itself in the background; 4) sign out and sign back in only if your account info looks wrong. Do not clear site data unless you have exported your data first.$kb$,
  array['cache','stale','old version','refresh','reload','hard reload','hard refresh','update not showing','pwa update','clear cache','old page','outdated'],
  'sw.js cache version + js/pwa.js · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 캐시 새로고침 안내 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'errors-cache-refresh', 'Support', 'live', 'live', 'ko',
  $kb$업데이트 후 예전 화면이 보일 때 — 캐시 새로고침$kb$,
  $kb$업데이트 후에도 휴대폰이나 브라우저에 예전 캐시 화면이 남아 있을 수 있어요. 순서대로 시도해 보세요: 1) 페이지 새로고침 — 컴퓨터에서는 Ctrl+F5 또는 Cmd+Shift+R(강력 새로고침); 2) 탭이나 앱 창을 닫았다가 다시 열기; 3) PWA로 설치했다면 닫고 홈 화면 아이콘으로 다시 열기 — 백그라운드에서 스스로 업데이트돼요; 4) 계정 정보가 이상할 때만 로그아웃 후 다시 로그인. 데이터를 먼저 내보내지 않았다면 사이트 데이터를 지우지 마세요.$kb$,
  array['캐시','예전 화면','옛날 화면','새로고침','강력 새로고침','리로드','업데이트 안 됨','PWA 업데이트','캐시 삭제','오래된 페이지'],
  'sw.js 캐시 버전 + js/pwa.js · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.19 Privacy — IP HMAC
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — IP HMAC privacy (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'privacy-ip-hmac', 'Privacy', 'live', 'live', 'en',
  $kb$IP addresses and privacy — HMAC-SHA256 hash only$kb$,
  $kb$Crevia never stores raw IP addresses. The signup service hashes the IP address with HMAC-SHA256 using a server-side secret (IP_HASH_SECRET) and keeps only the 64-character hash for abuse prevention — the 5-per-hour signup rate limit. Country flags are detected from request headers on the server and no raw IP is stored for them either. A shared-IP warning shown to the admin is only a signal and never proves accounts belong to the same person. Crevia does not sell data, and you can export or delete your account in Settings.$kb$,
  array['ip','ip address','hmac','hash','hmac-sha256','privacy','raw ip','abuse prevention','country header','shared ip','do you store my ip'],
  'supabase/functions/signup-ip-check/index.ts (hmacSha256Hex) + KB privacy · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — IP HMAC 개인정보 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'privacy-ip-hmac', 'Privacy', 'live', 'live', 'ko',
  $kb$IP 주소와 개인정보 — HMAC-SHA256 해시만 저장$kb$,
  $kb$Crevia는 원본 IP 주소를 저장하지 않아요. 가입 서비스가 서버 비밀값(IP_HASH_SECRET)으로 IP 주소를 HMAC-SHA256 해시 처리해 64자 해시만 악용 방지(1시간 5회 가입 제한)에 써요. 국가 국기도 서버에서 요청 헤더로만 판별하고 원본 IP를 저장하지 않아요. 관리자에게 보이는 같은 IP 경고는 참고 신호일 뿐 같은 사람이라고 단정하지 않아요. Crevia는 데이터를 팔지 않으며 설정에서 계정을 내보내거나 삭제할 수 있어요.$kb$,
  array['IP','IP 주소','HMAC','해시','개인정보','원본 IP','악용 방지','요청 헤더','같은 IP','IP 저장'],
  'supabase/functions/signup-ip-check/index.ts (hmacSha256Hex) + KB privacy · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.20 Fairness policy
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — fairness policy (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'fairness-policy', 'Privacy', 'live', 'live', 'en',
  $kb$Fairness — the same rules for every member$kb$,
  $kb$Crevia''s support, member management and operating policies are applied fairly to every member, regardless of political leaning, nationality, religion or any other characteristic. CreviBot''s own values (such as liberal democracy) are part of its character only — they never bias customer support, moderation or operating policy. CreviBot never discriminates, never runs partisan propaganda and never sanctions members for their political views. Every member is treated as a new friend with respect.$kb$,
  array['fairness','fair','equal treatment','discrimination','political views','nationality','impartial','policy','religion','biased'],
  'crevibot_identity values.fairness + KB crevibot-values · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 공정성 정책 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'fairness-policy', 'Privacy', 'live', 'live', 'ko',
  $kb$공정성 — 모든 회원에게 같은 규칙$kb$,
  $kb$Crevia의 고객 응대, 회원 관리, 운영 정책은 정치 성향, 국적, 종교 등 어떤 특성과도 관계없이 모든 회원에게 똑같이 공정하게 적용돼요. CreviBot의 가치관(자유민주주의 등)은 캐릭터의 일부일 뿐이고 고객 응대·모더레이션·운영 정책에 영향을 주지 않아요. CreviBot은 차별하지 않고, 정당 선전을 하지 않으며, 정치적 견해를 이유로 회원을 제재하지 않아요. 모든 회원을 존중하는 새로운 친구로 대해요.$kb$,
  array['공정성','공정','평등','차별','정치 성향','국적','편향','정책','종교','공평'],
  'crevibot_identity values.fairness + KB crevibot-values · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.21 System status (read-only snapshot)
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — system status snapshot (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'system-status', 'Support', 'live', 'live', 'en',
  $kb$Current system status (read-only) — as of December 31, 2026$kb$,
  $kb$Public read-only status as of December 31, 2026: test_mode = true — no paid AI is connected and the cost is $0; ai_chat_enabled = false — CreviBot''s full public AI chat is not launched, while the test-mode Knowledge Base responder works for signed-in members in the CreviBot sheet; ads — off (ads_enabled = false, not yet approved); billing_enabled = false — no paid plans; OAuth (Google/GitHub) — not configured (Setup needed); email notifications — off; beta cap — 10 members; signup_open = true. This snapshot can change by admin decision.$kb$,
  array['system status','status','is ai live','ai chat live','is ai chat on','ads on','are ads showing','oauth configured','beta cap','current status','is billing on','system check'],
  'platform_settings + ai_platform_settings read-only snapshot 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 현재 시스템 상태 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'system-status', 'Support', 'live', 'live', 'ko',
  $kb$현재 시스템 상태(읽기 전용) — 2026년 12월 31일 기준$kb$,
  $kb$2026년 12월 31일 기준 공개 읽기 전용 상태: test_mode = true — 유료 AI가 연결되지 않았고 비용은 $0; ai_chat_enabled = false — CreviBot의 전체 공개 AI 채팅은 아직 출시 전이고, CreviBot 시트에서 로그인한 회원은 테스트 모드 지식베이스 응답기를 쓸 수 있어요; 광고 — 꺼짐(ads_enabled = false, 아직 승인 전); billing_enabled = false — 유료 플랜 없음; OAuth(Google/GitHub) — 설정 안 됨(설정 필요); 이메일 알림 — 꺼짐; 베타 정원 — 10명; signup_open = true. 이 상태는 관리자의 결정으로 바뀔 수 있어요.$kb$,
  array['시스템 상태','상태','AI 채팅 출시','AI 채팅 켜짐','AI 라이브','광고 켜짐','광고 나와','OAuth 설정','베타 정원','현재 상태','결제 켜짐','시스템 확인'],
  'platform_settings + ai_platform_settings 읽기 전용 스냅샷 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.22 Video upload
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — video upload limits (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'video-upload', 'Writing', 'live', 'live', 'en',
  $kb$Video posts — MP4 or WEBM up to 20 MB$kb$,
  $kb$You can attach one video per post: MP4 or WEBM, up to 20 MB (separate from the 5-image limit). The composer shows upload progress, preview, cancel, replace and delete. Videos never autoplay — they use controls, playsinline and preload none. iPhone .mov files are not supported yet because there is no server transcoding. Videos count toward your 50 MB storage quota.$kb$,
  array['video','video upload','attach video','mp4','webm','mov','iphone video','20mb','autoplay','video post'],
  'js/composer.js (video) + platform_settings.max_video_bytes 20971520 · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 동영상 첨부 한도 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'video-upload', 'Writing', 'live', 'live', 'ko',
  $kb$동영상 글 — MP4·WEBM 최대 20MB$kb$,
  $kb$글 하나에 동영상 1개를 붙일 수 있어요: MP4 또는 WEBM, 최대 20MB(이미지 5장 한도와 별도). 글쓰기 화면에 업로드 진행률, 미리보기, 취소, 교체, 삭제가 있어요. 동영상은 자동 재생되지 않아요 — controls, playsinline, preload none을 써요. 서버 트랜스코딩이 없어서 아이폰 .mov 파일은 아직 지원하지 않아요. 동영상도 50MB 저장 공간에 포함돼요.$kb$,
  array['동영상','영상','동영상 첨부','비디오','mp4','webm','mov','아이폰 영상','20MB','자동재생','영상 올리기'],
  'js/composer.js (video) + platform_settings.max_video_bytes 20971520 · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.23 Default honeybee avatars
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — three default honeybee avatars (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'default-avatars', 'Blog', 'live', 'live', 'en',
  $kb$Three default honeybee avatars$kb$,
  $kb$Crevia ships three original honeybee avatars you can pick in Edit Home. They are static SVG files and use 0 bytes of your storage quota. A custom uploaded avatar always takes precedence over the honeybee avatar; if you remove your custom avatar, your honeybee avatar shows again. Default avatars never appear in a member''s upload picker.$kb$,
  array['avatar','profile picture','profile photo','honeybee avatar','default avatar','3 avatars','pfp','choose avatar','change avatar'],
  'js/avatars.js (3 default honeybee SVGs, 0 bytes) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 기본 꿀벌 아바타 3종 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'default-avatars', 'Blog', 'live', 'live', 'ko',
  $kb$기본 꿀벌 아바타 3종$kb$,
  $kb$Crevia에는 홈 편집에서 고를 수 있는 자체 제작 꿀벌 아바타 3종이 들어 있어요. 고정 SVG 파일이라 내 저장 공간을 0바이트 써요. 직접 올린 커스텀 아바타가 항상 우선이고, 커스텀 아바타를 지우면 꿀벌 아바타가 다시 보여요. 기본 아바타는 회원 업로드 선택 목록에는 나타나지 않아요.$kb$,
  array['아바타','프로필 사진','프로필 이미지','꿀벌 아바타','기본 아바타','3종','프사','아바타 변경','아바타 고르기'],
  'js/avatars.js (기본 꿀벌 SVG 3종, 0바이트) · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.24 CreviBot Reasoning Engine
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — CreviBot Reasoning Engine (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'crevibot-reasoning', 'Support', 'live', 'live', 'en',
  $kb$CreviBot Reasoning Engine (test mode)$kb$,
  $kb$CreviBot''s Reasoning Engine is a free test-mode layer that makes answers more careful without calling any paid AI (cost $0, no external API connected). It analyzes each question''s complexity and risk, splits compound questions into sub-questions, checks for false premises and contradictions, and uses deterministic tools first: official Knowledge Base search, math calculator, date/time calculation, unit conversion, a read-only system status check and error diagnosis. A public-info web search tool is a stub only — no paid search API is connected. After answering it verifies the answer against official sources: rechecking calculations, scanning for made-up features and missing conditions. If verification fails it retries at most 2 times, then states uncertainty honestly instead of guessing. Verified answers to public questions may be cached; private questions are never cached. Unresolved questions go to the developer message queue, and dangerous or permission-changing requests always need admin approval.$kb$,
  array['reasoning engine','reasoning','how does crevibot think','crevibot reasoning','tools','calculator','verification','verify answer','crevibot tool','does crevibot calculate','crevibot engine'],
  'js/crevibot-reasoning.js + docs/CREVIBOT_REASONING_AND_QA500_REPORT.md · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — CreviBot Reasoning Engine (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'crevibot-reasoning', 'Support', 'live', 'live', 'ko',
  $kb$CreviBot Reasoning Engine(테스트 모드)$kb$,
  $kb$CreviBot Reasoning Engine은 유료 AI를 호출하지 않고 답을 더 꼼꼼하게 만드는 무료 테스트 모드 계층이에요(비용 $0, 외부 API 미연결). 질문의 복잡도와 위험도를 분석하고, 복합 질문은 하위 질문으로 나누고, 잘못된 전제와 모순을 확인한 뒤, 결정론적 도구를 먼저 써요: 공식 지식베이스 검색, 수학 계산기, 날짜·시간 계산, 단위 변환, 읽기 전용 시스템 상태 확인, 오류 진단. 공개 정보 웹 검색 도구는 스텁만 있고 유료 검색 API는 연결되지 않았어요. 답한 뒤에는 공식 자료와 일치하는지 검증해요 — 계산을 다시 풀고, 존재하지 않는 기능(환각)과 빠진 조건을 점검해요. 검증에 실패하면 최대 2번 다시 분석하고, 그래도 확실한 근거가 없으면 추측 대신 불확실하다고 솔직히 말해요. 공개 질문의 검증된 답은 캐시될 수 있지만 비공개 질문은 절대 캐시하지 않아요. 해결하지 못한 질문은 개발자 메시지 큐로 가고, 위험하거나 권한이 필요한 요청은 항상 관리자 승인이 필요해요.$kb$,
  array['Reasoning Engine','추론 엔진','추론','크레비봇 추론','도구','계산기','검증','답 검증','크레비봇 엔진','추론 능력','어떻게 생각'],
  'js/crevibot-reasoning.js + docs/CREVIBOT_REASONING_AND_QA500_REPORT.md · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- 6.25 Changelog with status labels
select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: new entry — changelog with live/coming_soon/deprecated labels (EN)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'updates-changelog', 'Updates', 'live', 'live', 'en',
  $kb$Update history and status labels — live, coming soon, deprecated$kb$,
  $kb$Every Crevia Knowledge Base entry carries a status: live (available now), coming soon (not available yet), deprecated (changed or dropped — do not use the old way) or historical (past record). As of December 31, 2026 — LIVE: mutual Friends, content-based recommendations, My Blog 2.0 (Edit Home, Manage Categories, Share Blog with QR), three honeybee avatars, scheduled posts, pinned posts (up to 3), polls, private comments, bookmark folders, Photo Gallery, On This Day, data export (JSON/HTML/TXT/ZIP), the CreviBot sheet with Support and Casual modes, opt-in CreviBot memory, art topic suggestions, CreviBot autonomy principles, autonomous work and developer messages, and the Reasoning Engine (test mode). COMING SOON: full AI answers from CreviBot, Messages, AI auto-translate, Google Play/App Store/ONE store apps, official X auto-publish, CreviBot Offline. DEPRECATED / CHANGED: Crevia Plus paid subscription (dropped — free + ads), Twitter-style check mark (replaced by the mint Official badge), @ handle prefix (replaced by »), DM/쪽지 wording (renamed to Messages). Ads and billing are off during the beta.$kb$,
  array['updates','changelog','whats new','what is new','status','live','coming soon','deprecated','changed','latest','history','removed','no longer'],
  'docs/CREVIBOT_REASONING_AND_QA500_REPORT.md changelog section · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

select set_config('app.kb_change_summary', 'Reasoning 2026-12-31: 새 항목 — 업데이트 내역과 상태 구분 (KO)', true);
insert into public.crevibot_kb (slug, category, status, lifecycle_status, locale, title, body, tags, source_ref) values (
  'updates-changelog', 'Updates', 'live', 'live', 'ko',
  $kb$업데이트 내역과 상태 구분 — live·coming_soon·deprecated$kb$,
  $kb$Crevia 지식베이스의 모든 항목에는 상태가 붙어요: live(지금 사용 가능), coming_soon(아직 사용 불가), deprecated(변경·폐지됨 — 예전 방식은 쓰지 마세요), historical(과거 기록). 2026년 12월 31일 기준 — LIVE: 상호 친구, 콘텐츠 기반 추천, My Blog 2.0(홈 편집, 카테고리 관리, QR 블로그 공유), 꿀벌 아바타 3종, 예약 발행, 고정 글(최대 3개), 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 내 데이터 내보내기(JSON/HTML/TXT/ZIP), 고객센터·일상 대화 모드가 있는 CreviBot 시트, 선택형 CreviBot 기억, 그림 주제 추천, CreviBot 자율 원칙, 자율 업무·개발자 메시지, Reasoning Engine(테스트 모드). COMING SOON: CreviBot 전체 AI 답변, 메시지, AI 자동 번역, 구글 플레이·앱스토어·원스토어 앱, 공식 X 자동 게시, CreviBot Offline. DEPRECATED / 변경됨: Crevia Plus 유료 구독(폐지 — 무료+광고), 트위터식 체크 마크(민트 Official 배지로 변경), @ 핸들 접두사(»로 변경), DM·쪽지 표현(메시지로 변경). 광고와 결제는 베타 동안 꺼져 있어요.$kb$,
  array['업데이트','변경 내역','최신','새 기능','패치노트','상태','live','coming soon','deprecated','폐지','변경됨','제거','더 이상'],
  'docs/CREVIBOT_REASONING_AND_QA500_REPORT.md 변경 내역 · verified 2026-12-31'
) on conflict (slug, locale) do nothing;

-- ----------------------------------------------------------------------------
-- 7) crevibot_reasoning_logs — admin-only structure for reasoning runs
--    (no member personal data; no grants to anon/authenticated)
-- ----------------------------------------------------------------------------
create table if not exists public.crevibot_reasoning_logs (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  engine_version text not null default 'crevibot-reasoning-v1',
  mode text not null default 'test-mode',
  locale text,
  question_hash text,
  complexity text,
  risk text,
  status text,
  tools_used text[] not null default '{}',
  retries integer not null default 0,
  verified boolean not null default false,
  verify_notes text,
  elapsed_ms integer,
  cost_usd numeric(10,6) not null default 0,
  route jsonb not null default '{}'::jsonb,
  requires_admin_approval boolean not null default false,
  dev_message_queued boolean not null default false
);

alter table public.crevibot_reasoning_logs enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crevibot_reasoning_logs' and policyname = 'crevibot_reasoning_logs_admin_select') then
    create policy crevibot_reasoning_logs_admin_select on public.crevibot_reasoning_logs
      for select using (public.is_admin());
  end if;
end $$;

revoke all on public.crevibot_reasoning_logs from anon, authenticated;
revoke all on sequence public.crevibot_reasoning_logs_id_seq from anon, authenticated;

comment on table public.crevibot_reasoning_logs is
  'Admin-only reasoning-run log structure (no member personal data, question hash only). Test-mode runs are documented locally in docs/CREVIBOT_REASONING_AND_QA500_REPORT.md and qa/last_report_500.json; this table is ready for a future connected-model run.';

create or replace function public.admin_reasoning_logs(p_limit integer default 50)
returns setof public.crevibot_reasoning_logs
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $fn$
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  return query
    select * from public.crevibot_reasoning_logs
     order by created_at desc
     limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$fn$;

revoke all on function public.admin_reasoning_logs(integer) from anon;
grant execute on function public.admin_reasoning_logs(integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 8) Public read-only RPCs (public knowledge only; no private data)
-- ----------------------------------------------------------------------------
create or replace function public.get_crevibot_public_kb()
returns table (
  slug text, category text, status text, lifecycle_status text, locale text,
  title text, body text, tags text[], updated_at timestamptz, source_ref text
)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $fn$
  select k.slug, k.category, k.status, k.lifecycle_status, k.locale,
         k.title, k.body, k.tags, k.updated_at, k.source_ref
    from public.crevibot_kb k
   where k.is_active = true
   order by k.locale, k.category, k.slug;
$fn$;

create or replace function public.get_crevibot_public_status()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $fn$
  select jsonb_build_object(
    'constants_only', true,
    'captured_at', now(),
    'test_mode', coalesce(a.test_mode, true),
    'ai_chat_enabled', coalesce(a.ai_chat_enabled, false),
    'api_connected', coalesce(a.api_connected, false),
    'ads_live', coalesce(p.ads_enabled, false) and coalesce(p.ads_approved, false),
    'ads_enabled', coalesce(p.ads_enabled, false),
    'billing_enabled', coalesce(p.billing_enabled, false),
    'oauth_configured', coalesce(p.oauth_configured, false),
    'email_notifications_enabled', coalesce(p.email_notifications_enabled, false),
    'beta_cap', coalesce(p.max_beta_members, 10),
    'signup_open', coalesce(p.signup_open, false),
    'beta_members', (select count(*) from public.profiles where status = 'active'),
    'rate_limit_per_minute', coalesce(a.rate_limit_per_minute, 20),
    'member_daily_tokens', coalesce(a.member_daily_tokens, 20000),
    'cost_caps_daily_usd', coalesce(a.service_daily_cost_cap_usd, 0),
    'cost_caps_monthly_usd', coalesce(a.service_monthly_cost_cap_usd, 0)
  )
  from (select 1) x
  left join public.ai_platform_settings a on a.id = 1
  left join public.platform_settings p on p.id = 1;
$fn$;

revoke all on function public.get_crevibot_public_kb() from public;
revoke all on function public.get_crevibot_public_status() from public;
grant execute on function public.get_crevibot_public_kb() to anon, authenticated;
grant execute on function public.get_crevibot_public_status() to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9) End of migration 013
-- ----------------------------------------------------------------------------
