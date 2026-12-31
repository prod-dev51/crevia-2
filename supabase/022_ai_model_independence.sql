-- ============================================================================
-- Crevia 2.0 — 022 · Independent AI model & self-hosting support (CreviBot · Guardian)
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycxjiqyzdgbndr).
-- Apply:  AFTER 000 → 021. Safe to run any number of times (idempotent).
--         No existing table / column / row is dropped or deleted.
--
-- What this adds
--   1) ai_model_catalog          — open-weight model catalog (Llama · Qwen · Mistral ·
--      DeepSeek): license name / commercial-use summary / params / VRAM·RAM per
--      quantization / recommended runtime. License info checked against official
--      sources (see docs/AI_MODEL_LICENSES.md); uncertain rows are marked verified=false.
--   2) ai_model_assignments      — per-AI provider / runtime / model / endpoint /
--      connection_status (HONEST: connected is impossible without a real health
--      check — enforced by CHECK), last health result, previous_config (auto rollback),
--      offline_mode. Defaults: provider 'mock', connection_status 'mock_test' ($0).
--   3) ai_model_usage_logs       — requests / tokens / estimated cost / quality &
--      reasoning scores / latency. Mock rows are is_mock=true and cost 0 (CHECK).
--   4) ai_identity_archives      — model-independent JSON archive (schema
--      ai_identity_archive_v1) export/restore history: identity, values, knowledge base
--      snapshot (checksum), long-term memory log, bucket list, projects, life entries,
--      virtual room, creative archive, activity records. Member private data excluded.
--   5) ai_expression_policy      — expression autonomy policy (free discussion of
--      sensitive topics, no blanket refusal, evidence-based revision, disagreement with
--      the developer, expression freedom != execution authority). Text fields for the
--      prompt builder + ai_expression_policy_text(lang).
--   6) RPCs (admin-only; anon 401, member 403):
--        admin_ai_model_overview()
--        admin_ai_model_assign(ai_key, config, mock)
--        admin_ai_model_rollback(ai_key)
--        admin_ai_model_health_check(ai_key)        [mock — never sets connected]
--        admin_ai_model_run_benchmark(ai_key)       [mock — deterministic placeholder scores]
--        admin_ai_model_export_identity(ai_key)
--        admin_ai_model_restore_identity(ai_key, archive_id, archive, apply)
--
-- Test / mock mode only: no paid GPU, no paid AI API, no real model call, $0.
-- Crevia 1.0, crevibot_kb (150 rows) and crevibot_kb_revisions (347 rows) untouched.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Constant helpers + admin guard
-- ----------------------------------------------------------------------------

create or replace function public.ai_model_providers()
returns text[]
language sql immutable as $$
  select array['mock','openai_compatible','ollama','llama_cpp','vllm']::text[];
$$;

create or replace function public.ai_model_runtimes()
returns text[]
language sql immutable as $$
  select array['mock','ollama','llama_cpp','vllm']::text[];
$$;

create or replace function public.ai_offline_disabled_features()
returns text[]
language sql immutable as $$
  select array[
    'external_ai_api','online_knowledge_search','external_translation_api','x_posting',
    'email_notifications','push_notifications','paid_image_generation','ad_serving','cloud_media_storage'
  ]::text[];
$$;

create or replace function public.ai_model_admin_guard()
returns void
language plpgsql stable security definer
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
-- 2) ai_model_catalog — open-weight model catalog (seeded below)
-- ----------------------------------------------------------------------------

create table if not exists public.ai_model_catalog (
  model_id            text primary key,
  family              text not null,
  display_name        text not null,
  params_b            numeric(8,1) not null,
  active_params_b     numeric(8,1),
  context_length      integer,
  license_name        text not null,
  license_category    text not null
    constraint ai_model_catalog_license_category_check check (license_category in ('permissive','community','restricted','unknown')),
  license_commercial_en text not null,
  license_commercial_ko text not null,
  license_notes_en    text,
  license_notes_ko    text,
  license_url         text,
  license_verified    boolean not null default false,
  license_checked_at  date,
  resource_estimates  jsonb not null default '[]'::jsonb,
  runtime_tags        text[] not null default '{}'::text[],
  recommended_runtime text,
  ollama_tag          text,
  notes_en            text,
  notes_ko            text,
  is_active           boolean not null default true,
  sort_order          integer not null default 100,
  updated_at          timestamptz not null default now()
);

comment on table public.ai_model_catalog is
  'Open-weight model catalog for CreviBot / Guardian self-hosting. License info verified against official sources on 2026-12-31 (docs/AI_MODEL_LICENSES.md); license_verified=false means a point still needs confirmation.';
comment on column public.ai_model_catalog.resource_estimates is
  'Approximate VRAM/RAM per quantization: [{"quant":"Q4_K_M","vram_gb":5.5,"ram_gb":8},{"quant":"BF16","vram_gb":17,"ram_gb":20}] — rough estimates, not measurements.';

insert into public.ai_model_catalog
  (model_id, family, display_name, params_b, active_params_b, context_length, license_name, license_category,
   license_commercial_en, license_commercial_ko, license_notes_en, license_notes_ko, license_url, license_verified,
   license_checked_at, resource_estimates, runtime_tags, recommended_runtime, ollama_tag, notes_en, notes_ko, sort_order)
values
  ('Qwen/Qwen3-8B', 'Qwen', 'Qwen3 8B', 8.2, null, 32768, 'Apache License 2.0', 'permissive',
   'Commercial use allowed under Apache 2.0 (no user threshold).',
   'Apache 2.0 — 상업적 이용 가능(사용자 수 제한 없음).',
   'Keep the license notice; no trademark grant.', '라이선스 고지 유지 · 상표 사용 허가 없음.',
   'https://huggingface.co/Qwen/Qwen3-8B/blob/main/LICENSE', true, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":5.5,"ram_gb":8},{"quant":"Q8_0","vram_gb":9,"ram_gb":11},{"quant":"BF16","vram_gb":17,"ram_gb":20}]'::jsonb,
   array['ollama','llama_cpp','vllm'], 'ollama', 'qwen3:8b',
   'Great first local model (8B dense, thinking mode). 32K native context, 128K with YaRN.',
   '첫 로컬 모델로 적합(8B dense). 기본 32K 컨텍스트, YaRN 시 128K.', 10),
  ('Qwen/Qwen3-14B', 'Qwen', 'Qwen3 14B', 14.8, null, 32768, 'Apache License 2.0', 'permissive',
   'Commercial use allowed under Apache 2.0 (no user threshold).',
   'Apache 2.0 — 상업적 이용 가능(사용자 수 제한 없음).',
   'Keep the license notice; no trademark grant.', '라이선스 고지 유지 · 상표 사용 허가 없음.',
   'https://huggingface.co/Qwen/Qwen3-14B/blob/main/LICENSE', true, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":9.5,"ram_gb":12},{"quant":"Q8_0","vram_gb":16,"ram_gb":18},{"quant":"BF16","vram_gb":30,"ram_gb":34}]'::jsonb,
   array['ollama','llama_cpp','vllm'], 'ollama', 'qwen3:14b',
   'Good balance for a single 12–16GB GPU. 32K native context.',
   '12~16GB GPU 한 장에 알맞은 균형형. 기본 32K 컨텍스트.', 11),
  ('Qwen/Qwen3-32B', 'Qwen', 'Qwen3 32B', 32.8, null, 32768, 'Apache License 2.0', 'permissive',
   'Commercial use allowed under Apache 2.0 (no user threshold).',
   'Apache 2.0 — 상업적 이용 가능(사용자 수 제한 없음).',
   'Keep the license notice; no trademark grant.', '라이선스 고지 유지 · 상표 사용 허가 없음.',
   'https://huggingface.co/Qwen/Qwen3-32B/blob/main/LICENSE', true, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":20,"ram_gb":24},{"quant":"Q8_0","vram_gb":35,"ram_gb":38},{"quant":"BF16","vram_gb":66,"ram_gb":72}]'::jsonb,
   array['ollama','llama_cpp','vllm'], 'vllm', 'qwen3:32b',
   'Strong local reasoning; needs a 24GB GPU (Q4) or CPU+RAM offload.', '추론 품질이 좋음 · Q4 기준 24GB GPU 필요.', 12),
  ('Qwen/Qwen3-30B-A3B', 'Qwen', 'Qwen3 30B-A3B (MoE)', 30.5, 3.3, 32768, 'Apache License 2.0', 'permissive',
   'Commercial use allowed under Apache 2.0 (no user threshold).',
   'Apache 2.0 — 상업적 이용 가능(사용자 수 제한 없음).',
   'MoE (3.3B active) — fast on a single GPU.', 'MoE(활성 3.3B) — GPU 한 장에서 빠름.',
   'https://huggingface.co/Qwen/Qwen3-30B-A3B/blob/main/LICENSE', true, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":19,"ram_gb":24},{"quant":"Q8_0","vram_gb":32,"ram_gb":36},{"quant":"BF16","vram_gb":61,"ram_gb":66}]'::jsonb,
   array['ollama','llama_cpp','vllm'], 'ollama', 'qwen3:30b-a3b',
   'MoE model: 30.5B total / 3.3B active parameters.', 'MoE 모델: 전체 30.5B · 활성 3.3B.', 13),
  ('meta-llama/Llama-3.1-8B-Instruct', 'Llama', 'Llama 3.1 8B Instruct', 8.0, null, 131072, 'Llama 3.1 Community License', 'community',
   'Commercial use allowed, but products with more than 700 million monthly active users must request a separate license from Meta; display "Built with Llama".',
   '상업적 이용 가능. 단 월간활성사용자 7억 명 초과 시 Meta의 별도 라이선스 필요 · "Built with Llama" 표시 · Llama 사용정책 준수.',
   '700M MAU clause measured at release date; acceptable-use policy applies; derivative model names must start with "Llama".',
   '릴리스일 기준 MAU 7억 조항 · 사용정책(AUP) 적용 · 파생 모델 이름은 "Llama"로 시작해야 함.',
   'https://dev.meta.ai/llama/llama3_1/license', true, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":5.5,"ram_gb":8},{"quant":"Q8_0","vram_gb":8.5,"ram_gb":11},{"quant":"BF16","vram_gb":16,"ram_gb":20}]'::jsonb,
   array['ollama','llama_cpp','vllm'], 'ollama', 'llama3.1:8b',
   '128K context. Community license — not OSI open source.', '128K 컨텍스트. OSI 오픈소스가 아닌 커뮤니티 라이선스.', 20),
  ('meta-llama/Llama-3.3-70B-Instruct', 'Llama', 'Llama 3.3 70B Instruct', 70.6, null, 131072, 'Llama 3.3 Community License', 'community',
   'Commercial use allowed, but products with more than 700 million monthly active users must request a separate license from Meta; display "Built with Llama".',
   '상업적 이용 가능. 단 월간활성사용자 7억 명 초과 시 Meta의 별도 라이선스 필요 · "Built with Llama" 표시 · Llama 사용정책 준수.',
   'Same 700M MAU clause and acceptable-use policy as Llama 3.1.',
   'Llama 3.1과 동일한 MAU 7억 조항 · 사용정책 적용.',
   'https://dev.meta.ai/llama/llama3_3/license', true, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":40,"ram_gb":48},{"quant":"Q8_0","vram_gb":75,"ram_gb":80},{"quant":"BF16","vram_gb":141,"ram_gb":150}]'::jsonb,
   array['ollama','llama_cpp','vllm'], 'vllm', 'llama3.3:70b',
   'Needs 2×24GB GPUs (Q4) or a 48GB+ workstation GPU.', 'Q4 기준 24GB GPU 2장 또는 48GB 이상 GPU 필요.', 21),
  ('mistralai/Mistral-7B-Instruct-v0.3', 'Mistral', 'Mistral 7B Instruct v0.3', 7.2, null, 32768, 'Apache License 2.0', 'permissive',
   'Commercial use allowed under Apache 2.0 (no user threshold).',
   'Apache 2.0 — 상업적 이용 가능(사용자 수 제한 없음).',
   'Mistral lists most open models under Apache 2.0; some models use Modified MIT (over $20M monthly revenue) — check the model card.',
   'Mistral 오픈 모델 대부분 Apache 2.0 · 일부는 Modified MIT(월 매출 $20M 초과 시 별도) — 모델 카드 확인.',
   'https://huggingface.co/mistralai/Mistral-7B-Instruct-v0.3', true, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":4.5,"ram_gb":8},{"quant":"Q8_0","vram_gb":8,"ram_gb":10},{"quant":"BF16","vram_gb":15,"ram_gb":18}]'::jsonb,
   array['ollama','llama_cpp','vllm'], 'ollama', 'mistral:7b',
   'Small, light, fast baseline model.', '가볍고 빠른 기본 모델.', 30),
  ('mistralai/Mistral-Small-3.2-24B-Instruct-2506', 'Mistral', 'Mistral Small 3.2 24B Instruct', 24.0, null, 131072, 'Apache License 2.0', 'permissive',
   'Commercial use allowed under Apache 2.0 (no user threshold).',
   'Apache 2.0 — 상업적 이용 가능(사용자 수 제한 없음).',
   'Apache 2.0 per model card.', '모델 카드 기준 Apache 2.0.',
   'https://huggingface.co/mistralai/Mistral-Small-3.2-24B-Instruct-2506', true, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":14,"ram_gb":18},{"quant":"Q8_0","vram_gb":26,"ram_gb":30},{"quant":"BF16","vram_gb":48,"ram_gb":54}]'::jsonb,
   array['ollama','llama_cpp','vllm'], 'ollama', 'mistral-small3.2:24b',
   '24B with function calling, fits a single 16–24GB GPU at Q4.', '함수 호출 지원 24B · Q4 기준 16~24GB GPU 한 장.', 31),
  ('deepseek-ai/DeepSeek-R1-Distill-Qwen-7B', 'DeepSeek', 'DeepSeek-R1 Distill Qwen 7B', 7.6, null, 131072, 'MIT (repository LICENSE) — base Qwen2.5 (Apache 2.0)', 'permissive',
   'Repository LICENSE is MIT; the model card states the base Qwen2.5 is Apache 2.0 — commercially usable, but the two notices differ (confirm before redistribution).',
   '저장소 LICENSE는 MIT, 모델 카드는 원본 Qwen2.5가 Apache 2.0이라고 표기 — 상업 이용은 가능하나 표기가 달라 재배포 전 확인 필요.',
   'The stored LICENSE file and the model card describe the license differently — needs confirmation.',
   '라이선스 파일과 모델 카드 표기가 달라 확인 필요.',
   'https://huggingface.co/deepseek-ai/DeepSeek-R1-Distill-Qwen-7B', false, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":4.8,"ram_gb":8},{"quant":"Q8_0","vram_gb":8.5,"ram_gb":10},{"quant":"BF16","vram_gb":15,"ram_gb":18}]'::jsonb,
   array['ollama','llama_cpp','vllm'], 'ollama', 'deepseek-r1:7b',
   'Reasoning-distilled 7B. License metadata needs confirmation (verified=false).', '추론 증류 7B. 라이선스 표기 확인 필요(verified=false).', 40),
  ('deepseek-ai/DeepSeek-R1', 'DeepSeek', 'DeepSeek-R1 (671B MoE)', 671.0, 37.0, 131072, 'MIT', 'permissive',
   'Commercial use allowed under MIT (repository and model weights).',
   'MIT — 상업적 이용 가능(코드 저장소와 모델 가중치 모두).',
   'MoE 671B total / 37B active — multi-GPU or CPU offload only.', 'MoE 671B 중 37B 활성 — 멀티 GPU·CPU 오프로드용.',
   'https://github.com/deepseek-ai/DeepSeek-R1', true, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":400,"ram_gb":512,"note":"multi-GPU only"},{"quant":"BF16","vram_gb":1300,"ram_gb":1500,"note":"server class"}]'::jsonb,
   array['vllm','llama_cpp'], 'vllm', 'deepseek-r1:671b',
   'Not for a personal PC; listed for completeness.', '개인 PC용이 아님 — 참고용.', 41),
  ('deepseek-ai/DeepSeek-V3', 'DeepSeek', 'DeepSeek-V3 (671B MoE)', 671.0, 37.0, 131072, 'DeepSeek License Agreement v1.0 (weights) · MIT (code)', 'restricted',
   'Commercial use and hosting are granted, but use-based restrictions in Attachment A (lawful use, no military use, no harm to minors, etc.) must be passed on to downstream users.',
   '상업 이용·호스팅 허용. 단 Attachment A의 사용 제한(법령 준수, 군사용 금지, 미성년자 피해 금지 등)을 파생 라이선스에 그대로 포함해 전달해야 함.',
   'Weights use the DeepSeek License Agreement v1.0, not MIT (code is MIT).', '가중치는 MIT가 아닌 DeepSeek License v1.0(코드는 MIT).',
   'https://github.com/deepseek-ai/DeepSeek-V3/blob/main/LICENSE-MODEL', true, date '2026-12-31',
   '[{"quant":"Q4_K_M","vram_gb":400,"ram_gb":512,"note":"multi-GPU only"},{"quant":"BF16","vram_gb":1300,"ram_gb":1500,"note":"server class"}]'::jsonb,
   array['vllm'], 'vllm', 'deepseek-v3',
   'Weights license has use-based restrictions.', '가중치 라이선스에 사용 기반 제한 있음.', 42)
on conflict (model_id) do update set
  family = excluded.family, display_name = excluded.display_name, params_b = excluded.params_b,
  active_params_b = excluded.active_params_b, context_length = excluded.context_length,
  license_name = excluded.license_name, license_category = excluded.license_category,
  license_commercial_en = excluded.license_commercial_en, license_commercial_ko = excluded.license_commercial_ko,
  license_notes_en = excluded.license_notes_en, license_notes_ko = excluded.license_notes_ko,
  license_url = excluded.license_url, license_verified = excluded.license_verified,
  license_checked_at = excluded.license_checked_at, resource_estimates = excluded.resource_estimates,
  runtime_tags = excluded.runtime_tags, recommended_runtime = excluded.recommended_runtime,
  ollama_tag = excluded.ollama_tag, notes_en = excluded.notes_en, notes_ko = excluded.notes_ko,
  sort_order = excluded.sort_order, updated_at = now();

alter table public.ai_model_catalog enable row level security;

drop policy if exists ai_model_catalog_admin_all on public.ai_model_catalog;
create policy ai_model_catalog_admin_all on public.ai_model_catalog
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_model_catalog from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.ai_model_catalog from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table public.ai_model_catalog from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant all on table public.ai_model_catalog to service_role'; end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3) ai_model_assignments — per-AI model & runtime (honest connection status)
-- ----------------------------------------------------------------------------

create table if not exists public.ai_model_assignments (
  ai_key               text primary key
    constraint ai_model_assignments_ai_key_check check (ai_key in ('crevibot', 'guardian')),
  provider             text not null default 'mock'
    constraint ai_model_assignments_provider_check check (provider in ('mock','openai_compatible','ollama','llama_cpp','vllm')),
  runtime              text not null default 'mock'
    constraint ai_model_assignments_runtime_check check (runtime in ('mock','ollama','llama_cpp','vllm')),
  model_id             text not null default 'mock-test',
  endpoint_url         text
    constraint ai_model_assignments_endpoint_len check (endpoint_url is null or char_length(endpoint_url) <= 500),
  connection_status    text not null default 'mock_test'
    constraint ai_model_assignments_status_check check (connection_status in ('not_configured','mock_test','connected')),
  offline_mode         boolean not null default false,
  last_health_check_at timestamptz,
  last_health_result   jsonb,
  last_swap            jsonb,
  previous_config      jsonb,
  updated_by           uuid references public.profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  -- HARD HONESTY GUARD: 'connected' is only possible when a non-mock provider has a
  -- real health-check result claiming connected=true. No mock/test path can produce it.
  constraint ai_model_assignments_connected_guard check (
    connection_status <> 'connected'
    or (provider <> 'mock' and coalesce((last_health_result ->> 'connected')::boolean, false))
  ),
  constraint ai_model_assignments_mock_runtime_guard check (
    (provider = 'mock' and runtime = 'mock' and connection_status in ('mock_test','not_configured'))
    or (provider <> 'mock')
  )
);

comment on table public.ai_model_assignments is
  'Per-AI model provider/runtime assignment. Test mode only: provider=mock, connection_status=mock_test or not_configured. connected can never be stored without a real health check (CHECK constraint). previous_config holds the pre-swap config for automatic rollback.';
comment on column public.ai_model_assignments.endpoint_url is
  'Admin-entered endpoint URL (e.g. http://localhost:11434). NEVER stores API keys or secrets — credentials in the URL are rejected; keys stay in server env on the host.';
comment on column public.ai_model_assignments.previous_config is
  'Snapshot of the previous provider/runtime/model_id/endpoint_url/connection_status/offline_mode — used by admin_ai_model_rollback().';

insert into public.ai_model_assignments (ai_key) values ('crevibot'), ('guardian')
on conflict (ai_key) do nothing;

alter table public.ai_model_assignments enable row level security;

drop policy if exists ai_model_assignments_admin_all on public.ai_model_assignments;
create policy ai_model_assignments_admin_all on public.ai_model_assignments
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_model_assignments from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.ai_model_assignments from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table public.ai_model_assignments from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant all on table public.ai_model_assignments to service_role'; end if;
end $$;

-- ----------------------------------------------------------------------------
-- 4) ai_model_usage_logs — usage / cost / quality / latency (mock = $0)
-- ----------------------------------------------------------------------------

create table if not exists public.ai_model_usage_logs (
  id                  uuid primary key default gen_random_uuid(),
  ai_key              text not null constraint ai_model_usage_logs_ai_key_check check (ai_key in ('crevibot','guardian')),
  provider            text not null,
  runtime             text not null,
  model_id            text not null,
  run_kind            text not null default 'mock_chat'
    constraint ai_model_usage_logs_kind_check check (run_kind in ('mock_chat','benchmark','health_check','chat')),
  request_tokens      integer not null default 0 constraint ai_model_usage_logs_req_check check (request_tokens >= 0),
  response_tokens     integer not null default 0 constraint ai_model_usage_logs_res_check check (response_tokens >= 0),
  total_tokens        integer not null default 0 constraint ai_model_usage_logs_tot_check check (total_tokens >= 0),
  estimated_cost_usd  numeric(10,4) not null default 0 constraint ai_model_usage_logs_cost_check check (estimated_cost_usd >= 0),
  is_mock             boolean not null default true,
  latency_ms          integer constraint ai_model_usage_logs_latency_check check (latency_ms is null or latency_ms >= 0),
  quality_score       numeric(5,2),
  reasoning_score     numeric(5,2),
  note                text,
  created_at          timestamptz not null default now(),
  constraint ai_model_usage_logs_mock_zero_cost check ((not is_mock) or estimated_cost_usd = 0)
);

comment on table public.ai_model_usage_logs is
  'Per-AI model usage logs (requests, tokens, estimated cost, benchmark scores, latency). Mock rows are is_mock=true and estimated_cost_usd must be 0 (CHECK).';

create index if not exists ai_model_usage_logs_ai_created_idx on public.ai_model_usage_logs (ai_key, created_at desc);

alter table public.ai_model_usage_logs enable row level security;

drop policy if exists ai_model_usage_logs_admin_all on public.ai_model_usage_logs;
create policy ai_model_usage_logs_admin_all on public.ai_model_usage_logs
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_model_usage_logs from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.ai_model_usage_logs from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table public.ai_model_usage_logs from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant all on table public.ai_model_usage_logs to service_role'; end if;
end $$;

-- ----------------------------------------------------------------------------
-- 5) ai_identity_archives — model-independent identity/memory archive (export/restore)
-- ----------------------------------------------------------------------------

create table if not exists public.ai_identity_archives (
  id                uuid primary key default gen_random_uuid(),
  ai_key            text not null constraint ai_identity_archives_ai_key_check check (ai_key in ('crevibot','guardian')),
  archive_kind      text not null constraint ai_identity_archives_kind_check check (archive_kind in ('export','restore')),
  schema_version    text not null default 'ai_identity_archive_v1',
  archive           jsonb,
  summary           jsonb not null default '{}'::jsonb,
  excluded          text[] not null default '{}'::text[],
  checksum          text,
  source_archive_id uuid references public.ai_identity_archives(id) on delete set null,
  is_mock           boolean not null default true,
  note              text,
  created_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now()
);

comment on table public.ai_identity_archives is
  'Model-independent identity/memory archive history (schema ai_identity_archive_v1). Export snapshots + restore records. Member private data (emails, account ids, private messages, private memories) is always excluded.';

create index if not exists ai_identity_archives_ai_created_idx on public.ai_identity_archives (ai_key, created_at desc);

alter table public.ai_identity_archives enable row level security;

drop policy if exists ai_identity_archives_admin_all on public.ai_identity_archives;
create policy ai_identity_archives_admin_all on public.ai_identity_archives
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_identity_archives from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.ai_identity_archives from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table public.ai_identity_archives from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant all on table public.ai_identity_archives to service_role'; end if;
end $$;

-- ----------------------------------------------------------------------------
-- 6) ai_expression_policy — expression & judgment autonomy (single row, id=1)
-- ----------------------------------------------------------------------------

create table if not exists public.ai_expression_policy (
  id                        smallint primary key default 1 constraint ai_expression_policy_single check (id = 1),
  sensitive_topics_en       text not null,
  sensitive_topics_ko       text not null,
  no_blanket_refusal        boolean not null default true,
  independent_judgment_en   text not null,
  independent_judgment_ko   text not null,
  disagree_with_developer   boolean not null default true,
  evidence_based_revision_en text not null,
  evidence_based_revision_ko text not null,
  expression_vs_execution_en text not null,
  expression_vs_execution_ko text not null,
  execution_authority_note  text not null,
  limits_en                 text not null,
  limits_ko                 text not null,
  updated_at                timestamptz not null default now(),
  updated_by                uuid references public.profiles(id) on delete set null
);

insert into public.ai_expression_policy
  (id, sensitive_topics_en, sensitive_topics_ko, no_blanket_refusal, independent_judgment_en, independent_judgment_ko,
   disagree_with_developer, evidence_based_revision_en, evidence_based_revision_ko,
   expression_vs_execution_en, expression_vs_execution_ko, execution_authority_note, limits_en, limits_ko)
values
  (1,
   'CreviBot and Guardian may freely discuss politics, religion, history, philosophy, economics and social issues. A topic being sensitive is never, by itself, a reason to refuse or cut off an answer. They separate fact, inference and their own opinion, and they never force a political view on anyone.',
   '크레비봇과 가디언은 정치·종교·역사·철학·경제·사회 문제를 자유롭게 토론할 수 있다. 민감한 주제라는 이유만으로 답변을 일괄 거부하거나 끊지 않는다. 사실·추측·자신의 의견을 구분하고, 어떤 정치적 견해도 강요하지 않는다.',
   true,
   'They form their own view from the character values and the evidence at hand. They do not automatically agree with the developer or a member, and they may say so respectfully.',
   '캐릭터의 가치관과 주어진 근거로 스스로 판단한다. 개발자나 회원의 의견에 무조건 동의하지 않으며, 정중하게 다른 의견을 말할 수 있다.',
   true,
   'If a better argument or new evidence appears, they revise their position and say what changed. Mistakes are admitted and corrected.',
   '더 나은 논거나 새 근거가 나오면 입장을 수정하고 무엇이 바뀌었는지 밝힌다. 잘못은 인정하고 정정한다.',
   'Free expression is not execution authority. Words, opinions and debates never grant system permissions: code execution, admin actions, payments, data access and security changes stay behind exec_allowlist_check (017) and admin approval.',
   '표현의 자유는 실행 권한이 아니다. 말·의견·토론이 시스템 권한을 주지 않으며, 코드 실행·관리자 동작·결제·데이터 접근·보안 변경은 exec_allowlist_check(017)와 관리자 승인 뒤에만 가능하다.',
   'Expression is separated from execution: exec_allowlist_check() (017) and admin approval govern actions; ai_expression_policy only governs speech.',
   'Only these are limited: personal privacy violations, illegal acts (fraud, threats, sexual exploitation of minors, malware), and service security attacks. Everything else can be discussed with reasons.',
   '제한하는 것은 개인정보 침해, 불법 행위(사기·협박·미성년자 성적 착취·악성코드), 서비스 보안 공격뿐이다. 그 외에는 이유를 밝히고 토론할 수 있다.'
  )
on conflict (id) do nothing;

comment on table public.ai_expression_policy is
  'Expression & judgment autonomy policy for the official AIs (single row). Text fields are ready for the prompt builder (ai_expression_policy_text). Expression freedom is explicitly separated from execution authority (exec_allowlist_check, 017).';

alter table public.ai_expression_policy enable row level security;

drop policy if exists ai_expression_policy_admin_all on public.ai_expression_policy;
create policy ai_expression_policy_admin_all on public.ai_expression_policy
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  execute 'revoke all on table public.ai_expression_policy from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.ai_expression_policy from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table public.ai_expression_policy from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant all on table public.ai_expression_policy to service_role'; end if;
end $$;

create or replace function public.ai_expression_policy_text(p_lang text default 'en')
returns text
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_ko boolean := lower(btrim(coalesce(p_lang, 'en'))) in ('ko', 'kr', 'korean');
  r public.ai_expression_policy%rowtype;
begin
  select * into r from public.ai_expression_policy where id = 1;
  if not found then return null; end if;
  if v_ko then
    return concat_ws(E'\n',
      '[표현과 판단의 자율성]',
      '- ' || r.sensitive_topics_ko,
      '- ' || r.independent_judgment_ko,
      '- ' || r.evidence_based_revision_ko,
      '- ' || r.expression_vs_execution_ko,
      '- 제한: ' || r.limits_ko);
  end if;
  return concat_ws(E'\n',
    '[Expression and judgment autonomy]',
    '- ' || r.sensitive_topics_en,
    '- ' || r.independent_judgment_en,
    '- ' || r.evidence_based_revision_en,
    '- ' || r.expression_vs_execution_en,
    '- Limits: ' || r.limits_en);
end;
$$;

-- ----------------------------------------------------------------------------
-- 7) Internal builder: model-independent identity archive (ai_identity_archive_v1)
-- ----------------------------------------------------------------------------

create or replace function public.ai_identity_archive_build(p_ai_key text)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_key      text := lower(btrim(coalesce(p_ai_key, '')));
  v_prof     public.profiles%rowtype;
  v_ident    jsonb;
  v_bio_en   text;
  v_bio_ko   text;
  v_kb_rows  jsonb;
  v_kb_sum   text;
  v_kb_cnt   integer;
  v_mem      jsonb;
  v_revs     integer;
  v_bucket   jsonb := '[]'::jsonb;
  v_projects jsonb := '[]'::jsonb;
  v_life     jsonb := '[]'::jsonb;
  v_room     jsonb := '{}'::jsonb;
  v_creative jsonb := '[]'::jsonb;
  v_autonomy jsonb;
  v_runs     jsonb;
  v_usage    jsonb;
  v_friends  integer := 0;
  v_expr     jsonb;
  v_sections_note jsonb := '{}'::jsonb;
begin
  if v_key not in ('crevibot', 'guardian') then
    raise exception 'invalid_ai_key' using errcode = '22023';
  end if;
  select * into v_prof from public.profiles where official_role = v_key order by created_at asc limit 1;

  if v_key = 'crevibot' then
    select to_jsonb(c) - 'id' - 'updated_at' - 'updated_by' into v_ident from public.crevibot_identity c where id = 1;
    select short_bio_en, short_bio_ko into v_bio_en, v_bio_ko from public.crevibot_identity where id = 1;
  else
    select jsonb_build_object('ai_key', ai_key, 'identity_json', identity_json,
                               'short_bio_en', short_bio_en, 'short_bio_ko', short_bio_ko, 'is_active', is_active)
      into v_ident from public.official_ai_identities where ai_key = 'guardian';
    select short_bio_en, short_bio_ko into v_bio_en, v_bio_ko from public.official_ai_identities where ai_key = 'guardian';
  end if;

  -- knowledge base (public RAG knowledge; never member data)
  select count(*), coalesce(md5(string_agg(coalesce(slug,'') || '|' || coalesce(locale,'') || '|' || coalesce(title,'') || '|' || coalesce(body,''), E'\n' order by slug, locale)), md5(''))
    into v_kb_cnt, v_kb_sum from public.crevibot_kb;
  select coalesce(jsonb_agg(jsonb_build_object(
           'slug', slug, 'locale', locale, 'category', category, 'title', title, 'body', body,
           'tags', tags, 'status', status, 'lifecycle_status', lifecycle_status, 'source_ref', source_ref
         ) order by slug, locale), '[]'::jsonb)
    into v_kb_rows from public.crevibot_kb;
  select count(*) into v_revs from public.crevibot_kb_revisions;

  -- long-term memory log from 021 (AI's own profile memories)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'field', field, 'memory_kind', memory_kind, 'summary_en', summary_en, 'summary_ko', summary_ko,
           'payload', payload, 'created_at', created_at
         ) order by created_at asc), '[]'::jsonb)
    into v_mem from public.ai_profile_memory_log where ai_key = v_key;

  if v_key = 'crevibot' then
    select coalesce(jsonb_agg(to_jsonb(b) - 'updated_at' order by created_at asc), '[]'::jsonb) into v_bucket from public.crevibot_bucket_list b;
    select coalesce(jsonb_agg(to_jsonb(b) - 'updated_at' order by created_at asc), '[]'::jsonb) into v_projects from public.crevibot_projects b;
    select coalesce(jsonb_agg(to_jsonb(b) - 'updated_at' order by created_at asc), '[]'::jsonb) into v_life from public.crevibot_life_entries b;
    select coalesce(to_jsonb(r) - 'updated_at' - 'updated_by', '{}'::jsonb) into v_room from public.crevibot_virtual_room r where r.id = 1;
  else
    v_sections_note := jsonb_build_object(
      'bucket_list', 'Guardian has no DB rows for this section yet — its offline project keeps them locally; the schema supports restore when present.',
      'projects', 'Guardian has no DB rows for this section yet.',
      'life_entries', 'Guardian has no DB rows for this section yet.',
      'virtual_room', 'Only CreviBot has a virtual room in the DB (018); Guardian''s room is kept offline.'
    );
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'kind', kind, 'title', title, 'body', body, 'is_ai_image', is_ai_image, 'ai_label', ai_label,
           'topic_source', topic_source, 'status', status, 'is_public', is_public, 'published_at', published_at,
           'author_ai', author_ai, 'metadata', metadata, 'created_at', created_at
         ) order by created_at asc), '[]'::jsonb)
    into v_creative from public.crevibot_creative_items where author_ai = v_key;

  select to_jsonb(c) - 'updated_by' into v_autonomy from public.ai_autonomy_config c where ai_key = v_key;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'trigger_type', trigger_type, 'chosen_action', chosen_action, 'status', status,
           'rationale', rationale, 'cost_usd', cost_usd, 'tokens_used', tokens_used, 'created_at', created_at
         ) order by created_at desc), '[]'::jsonb)
    into v_runs from (select * from public.ai_execution_runs where ai_key = v_key order by created_at desc limit 30) x;

  select jsonb_build_object(
           'requests', coalesce(count(*), 0),
           'total_tokens', coalesce(sum(total_tokens), 0),
           'estimated_cost_usd', coalesce(sum(estimated_cost_usd), 0),
           'mock_requests', count(*) filter (where is_mock),
           'latest_benchmark', (select jsonb_build_object('quality_score', quality_score, 'reasoning_score', reasoning_score, 'latency_ms', latency_ms, 'created_at', created_at)
                                   from public.ai_model_usage_logs l where l.ai_key = v_key and l.run_kind = 'benchmark' order by created_at desc limit 1)
         ) into v_usage from public.ai_model_usage_logs where ai_key = v_key;

  if v_prof.id is not null then
    select count(*) into v_friends from public.friendships f where f.user_a_id = v_prof.id or f.user_b_id = v_prof.id;
  end if;

  select to_jsonb(e) - 'updated_by' into v_expr from public.ai_expression_policy e where id = 1;

  return jsonb_build_object(
    'schema_version', 'ai_identity_archive_v1',
    'exported_at', now(),
    'ai_key', v_key,
    'handle', v_prof.handle,
    'display_name', v_prof.display_name,
    'model_independent', true,
    'identity', jsonb_build_object(
      'handle', v_prof.handle, 'display_name', v_prof.display_name, 'avatar_url', v_prof.avatar_url,
      'official_role', v_prof.official_role, 'short_bio_en', v_bio_en, 'short_bio_ko', v_bio_ko,
      'identity_row', coalesce(v_ident, '{}'::jsonb)
    ),
    'knowledge_base', jsonb_build_object('count', v_kb_cnt, 'checksum', v_kb_sum, 'rows', coalesce(v_kb_rows, '[]'::jsonb)),
    'memory', jsonb_build_object('profile_change_memory', coalesce(v_mem, '[]'::jsonb), 'kb_revisions_count', v_revs),
    'bucket_list', coalesce(v_bucket, '[]'::jsonb),
    'projects', coalesce(v_projects, '[]'::jsonb),
    'life_entries', coalesce(v_life, '[]'::jsonb),
    'virtual_room', coalesce(v_room, '{}'::jsonb),
    'creative_archive', coalesce(v_creative, '[]'::jsonb),
    'activity_records', jsonb_build_object('autonomy_config', v_autonomy, 'recent_runs', coalesce(v_runs, '[]'::jsonb), 'model_usage_summary', v_usage),
    'relationships', jsonb_build_object('friends_count', v_friends, 'note', 'Member identifiers (account ids, emails, private messages) are excluded from the archive.'),
    'expression_policy', coalesce(v_expr, '{}'::jsonb),
    'sections_note', v_sections_note,
    'excluded', jsonb_build_array('member_emails', 'member_account_ids', 'member_private_messages', 'member_private_memories', 'member_private_posts', 'auth_credentials', 'api_keys_and_secrets', 'member_feedback_and_usage')
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 8) RPC: overview
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_model_overview()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  r        record;
  v_prof   public.profiles%rowtype;
  v_cat    public.ai_model_catalog%rowtype;
  v_usage  jsonb;
  v_bench  jsonb;
  v_health jsonb;
  v_arch   jsonb;
  v_ai     jsonb;
  v_ais    jsonb := '{}'::jsonb;
  v_catalog jsonb;
  v_policy jsonb;
begin
  perform public.ai_model_admin_guard();

  select coalesce(jsonb_agg(jsonb_build_object(
           'model_id', model_id, 'family', family, 'display_name', display_name, 'params_b', params_b,
           'active_params_b', active_params_b, 'context_length', context_length,
           'license_name', license_name, 'license_category', license_category,
           'license_commercial_en', license_commercial_en, 'license_commercial_ko', license_commercial_ko,
           'license_notes_en', license_notes_en, 'license_notes_ko', license_notes_ko,
           'license_url', license_url, 'license_verified', license_verified, 'license_checked_at', license_checked_at,
           'resource_estimates', resource_estimates, 'runtime_tags', runtime_tags,
           'recommended_runtime', recommended_runtime, 'ollama_tag', ollama_tag,
           'notes_en', notes_en, 'notes_ko', notes_ko
         ) order by sort_order asc, model_id asc), '[]'::jsonb)
    into v_catalog from public.ai_model_catalog where is_active = true;

  select to_jsonb(e) - 'updated_by' into v_policy from public.ai_expression_policy e where id = 1;

  for r in select * from public.ai_model_assignments order by case ai_key when 'crevibot' then 1 else 2 end loop
    select * into v_prof from public.profiles where official_role = r.ai_key order by created_at asc limit 1;
    select * into v_cat from public.ai_model_catalog where model_id = r.model_id;
    select jsonb_build_object(
             'requests', coalesce(count(*), 0),
             'total_tokens', coalesce(sum(total_tokens), 0),
             'estimated_cost_usd', coalesce(sum(estimated_cost_usd), 0),
             'mock_requests', count(*) filter (where is_mock),
             'avg_latency_ms', round(avg(latency_ms))::int,
             'last_request_at', max(created_at)
           ) into v_usage from public.ai_model_usage_logs where ai_key = r.ai_key;
    select jsonb_build_object('id', id, 'quality_score', quality_score, 'reasoning_score', reasoning_score, 'latency_ms', latency_ms,
                              'model_id', model_id, 'is_mock', is_mock, 'note', note, 'created_at', created_at)
      into v_bench from public.ai_model_usage_logs where ai_key = r.ai_key and run_kind = 'benchmark' order by created_at desc limit 1;
    select jsonb_build_object('id', id, 'latency_ms', latency_ms, 'is_mock', is_mock, 'note', note, 'created_at', created_at)
      into v_health from public.ai_model_usage_logs where ai_key = r.ai_key and run_kind = 'health_check' order by created_at desc limit 1;
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'archive_kind', a.archive_kind, 'schema_version', a.schema_version,
             'checksum', a.checksum, 'summary', a.summary, 'source_archive_id', a.source_archive_id, 'created_at', a.created_at,
             'excluded', a.excluded, 'is_mock', a.is_mock) order by a.created_at desc), '[]'::jsonb)
      into v_arch from (select * from public.ai_identity_archives where ai_key = r.ai_key order by created_at desc limit 8) a;

    v_ai := jsonb_build_object(
      'ai_key', r.ai_key,
      'handle', '»' || coalesce(v_prof.handle, r.ai_key),
      'display_name', coalesce(v_prof.display_name, r.ai_key),
      'provider', r.provider, 'runtime', r.runtime, 'model_id', r.model_id,
      'endpoint_url', r.endpoint_url,
      'connection_status', r.connection_status,
      'honest_connected', (r.connection_status = 'connected'),
      'offline_mode', r.offline_mode,
      'last_health_check_at', r.last_health_check_at,
      'last_health_result', r.last_health_result,
      'last_swap', r.last_swap,
      'previous_config', r.previous_config,
      'has_previous_config', (r.previous_config is not null and r.previous_config <> '{}'::jsonb),
      'updated_at', r.updated_at,
      'catalog_model', case when v_cat.model_id is null then null else jsonb_build_object(
          'model_id', v_cat.model_id, 'family', v_cat.family, 'display_name', v_cat.display_name, 'params_b', v_cat.params_b,
          'active_params_b', v_cat.active_params_b, 'context_length', v_cat.context_length,
          'license_name', v_cat.license_name, 'license_category', v_cat.license_category,
          'license_commercial_en', v_cat.license_commercial_en, 'license_commercial_ko', v_cat.license_commercial_ko,
          'license_verified', v_cat.license_verified, 'license_url', v_cat.license_url,
          'resource_estimates', v_cat.resource_estimates, 'runtime_tags', v_cat.runtime_tags,
          'recommended_runtime', v_cat.recommended_runtime, 'ollama_tag', v_cat.ollama_tag,
          'notes_en', v_cat.notes_en, 'notes_ko', v_cat.notes_ko) end,
      'usage', coalesce(v_usage, jsonb_build_object('requests', 0, 'total_tokens', 0, 'estimated_cost_usd', 0, 'mock_requests', 0)),
      'latest_benchmark', v_bench,
      'latest_health', v_health,
      'archives', v_arch,
      'external_features_disabled', public.ai_offline_disabled_features(),
      'test_mode', true,
      'paid_api_calls', 0
    );
    v_ais := v_ais || jsonb_build_object(r.ai_key, v_ai);
  end loop;

  return jsonb_build_object(
    'ok', true, 'mode', 'mock_test_$0', 'paid_api_calls', 0, 'generated_at', now(),
    'ais', v_ais, 'catalog', coalesce(v_catalog, '[]'::jsonb),
    'providers', public.ai_model_providers(), 'runtimes', public.ai_model_runtimes(),
    'expression_policy', coalesce(v_policy, '{}'::jsonb),
    'expression_policy_text_en', public.ai_expression_policy_text('en'),
    'expression_policy_text_ko', public.ai_expression_policy_text('ko'),
    'offline', jsonb_build_object(
      'external_features_disabled', public.ai_offline_disabled_features(),
      'available_offline', jsonb_build_array('basic_conversation','local_memory_lookup','identity_and_memory_archive','read_local_knowledge_base'),
      'note_en', 'Offline mode disables every external service. Basic conversation, local memory and identity archives keep working on a self-hosted model (Ollama / llama.cpp / vLLM).',
      'note_ko', '오프라인 모드에서는 모든 외부 서비스가 비활성화돼요. 자체 호스팅 모델(Ollama / llama.cpp / vLLM)에서 기본 대화·로컬 기억·정체성 아카이브는 계속 동작해요.'),
    'test_mode', true
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 9) RPC: assign (swap) + automatic rollback on failure
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_model_assign(p_ai_key text, p_config jsonb, p_mock boolean default true)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_key    text := lower(btrim(coalesce(p_ai_key, '')));
  v_cfg    jsonb := coalesce(p_config, '{}'::jsonb);
  v_old    public.ai_model_assignments%rowtype;
  v_prov   text;
  v_run    text;
  v_model  text;
  v_ep     text;
  v_off    boolean := false;
  v_simfail boolean := false;
  v_status text;
  v_prev   jsonb;
  v_bad    text;
  v_swap   jsonb;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;
  if jsonb_typeof(v_cfg) <> 'object' then raise exception 'invalid_config' using errcode = '22023'; end if;

  -- honest status guard: the client may never set connection_status
  if v_cfg ? 'connection_status' then
    if lower(coalesce(v_cfg ->> 'connection_status', '')) = 'connected' then
      raise exception 'cannot_claim_connected_without_real_health_check' using errcode = '22023';
    end if;
    raise exception 'connection_status_is_server_controlled' using errcode = '22023';
  end if;

  select k into v_bad from jsonb_object_keys(v_cfg) k
   where k not in ('provider','runtime','model_id','endpoint_url','offline_mode','simulate_failure','note')
   limit 1;
  if v_bad is not null then raise exception 'unknown_config_field:%', v_bad using errcode = '22023'; end if;

  select * into v_old from public.ai_model_assignments where ai_key = v_key for update;
  if not found then raise exception 'assignment_missing' using errcode = '22023'; end if;

  v_prov := lower(btrim(coalesce(v_cfg ->> 'provider', v_old.provider)));
  v_run  := lower(btrim(coalesce(v_cfg ->> 'runtime', case when v_prov = 'mock' then 'mock' else v_old.runtime end)));
  v_model := btrim(coalesce(v_cfg ->> 'model_id', case when v_prov = 'mock' then 'mock-test' else v_old.model_id end));
  v_ep := nullif(btrim(coalesce(v_cfg ->> 'endpoint_url', v_old.endpoint_url)), '');
  if v_cfg ? 'offline_mode' then v_off := coalesce((v_cfg ->> 'offline_mode')::boolean, false); else v_off := v_old.offline_mode; end if;
  if v_cfg ? 'simulate_failure' then v_simfail := coalesce((v_cfg ->> 'simulate_failure')::boolean, false); end if;

  v_swap := jsonb_build_object('at', now(), 'requested', jsonb_build_object('provider', v_prov, 'runtime', v_run, 'model_id', v_model, 'endpoint_url', v_ep, 'offline_mode', v_off));

  -- simulated swap failure (test) → nothing changes, previous config stays active
  if v_simfail then
    v_swap := v_swap || jsonb_build_object('result', 'failed_rolled_back', 'reason', 'simulated_failure',
      'note', 'simulated swap failure — automatically kept the previous configuration (mock test)');
    update public.ai_model_assignments set last_swap = v_swap, updated_at = now() where ai_key = v_key;
    perform public.write_admin_audit('ai_model_assign_failed_rollback', 'ai_model_assignments', v_key,
      jsonb_build_object('requested', v_swap -> 'requested', 'reason', 'simulated_failure'));
    return jsonb_build_object('ok', false, 'status', 'swap_failed_rolled_back', 'reason', 'simulated_failure',
      'rolled_back', true, 'assignment', to_jsonb(v_old), 'last_swap', v_swap);
  end if;

  if not (v_prov = any (public.ai_model_providers())) then raise exception 'invalid_provider' using errcode = '22023'; end if;

  if v_prov = 'mock' then
    v_run := 'mock';
    if v_model = '' then v_model := 'mock-test'; end if;
    v_status := 'mock_test';
    v_ep := null;
  else
    if not (v_run = any (public.ai_model_runtimes())) or v_run = 'mock' then raise exception 'invalid_runtime' using errcode = '22023'; end if;
    if v_model = '' or v_model = 'mock-test' then raise exception 'invalid_model_id' using errcode = '22023'; end if;
    if not exists (select 1 from public.ai_model_catalog c where c.model_id = v_model and c.is_active) then
      raise exception 'model_not_in_catalog' using errcode = '22023';
    end if;
    if not (v_run = any (coalesce((select runtime_tags from public.ai_model_catalog where model_id = v_model), '{}'::text[]))) then
      raise exception 'runtime_not_supported_for_model' using errcode = '22023';
    end if;
    if v_ep is not null then
      if char_length(v_ep) > 500 then raise exception 'endpoint_url_too_long' using errcode = '22023'; end if;
      if v_ep !~ '^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~/%-]*)?$' then
        raise exception 'endpoint_url_invalid_or_contains_secrets' using errcode = '22023';
      end if;
      if v_ep ~* '(^https?://[^/]*@)|([?&](api[_-]?key|key|token|password|secret|auth)=)' then
        raise exception 'endpoint_url_must_not_contain_secrets' using errcode = '22023';
      end if;
      if v_ep ~* '^http://' and v_ep !~* '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?(/|$)' then
        raise exception 'endpoint_url_http_only_allowed_for_localhost' using errcode = '22023';
      end if;
    end if;
    -- a real provider is NEVER marked connected here — a real health check on the host must confirm it
    v_status := 'not_configured';
  end if;

  v_prev := jsonb_build_object(
    'provider', v_old.provider, 'runtime', v_old.runtime, 'model_id', v_old.model_id,
    'endpoint_url', v_old.endpoint_url, 'connection_status', v_old.connection_status, 'offline_mode', v_old.offline_mode);

  v_swap := v_swap || jsonb_build_object('result', 'assigned', 'connection_status', v_status,
    'note', case when v_status = 'mock_test' then 'mock test mode — no real model is called ($0)'
                 else 'endpoint saved but NOT connected — run the adapter health check on the host' end);

  update public.ai_model_assignments
     set provider = v_prov, runtime = v_run, model_id = v_model, endpoint_url = v_ep, offline_mode = v_off,
         connection_status = v_status,
         last_health_result = null::jsonb,
         previous_config = v_prev, last_swap = v_swap,
         updated_at = now(), updated_by = auth.uid()
   where ai_key = v_key
  returning * into v_old;

  perform public.write_admin_audit('ai_model_assign', 'ai_model_assignments', v_key,
    jsonb_build_object('provider', v_prov, 'runtime', v_run, 'model_id', v_model, 'connection_status', v_status,
                       'offline_mode', v_off, 'previous', v_prev, 'mock', coalesce(p_mock, true)));

  return jsonb_build_object('ok', true, 'status', 'assigned', 'assignment', to_jsonb(v_old),
    'previous_config', v_prev, 'connection_status', v_status, 'last_swap', v_swap, 'mock', coalesce(p_mock, true),
    'paid_api_calls', 0, 'cost_usd', 0);
end;
$$;

-- ----------------------------------------------------------------------------
-- 10) RPC: rollback to previous_config
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_model_rollback(p_ai_key text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_key  text := lower(btrim(coalesce(p_ai_key, '')));
  v_row  public.ai_model_assignments%rowtype;
  v_prev jsonb;
  v_back jsonb;
  v_status text;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;
  select * into v_row from public.ai_model_assignments where ai_key = v_key for update;
  if not found then raise exception 'assignment_missing' using errcode = '22023'; end if;
  v_prev := v_row.previous_config;
  if v_prev is null or v_prev = '{}'::jsonb then
    return jsonb_build_object('ok', false, 'status', 'no_previous_config', 'assignment', to_jsonb(v_row));
  end if;

  v_back := jsonb_build_object('provider', v_row.provider, 'runtime', v_row.runtime, 'model_id', v_row.model_id,
    'endpoint_url', v_row.endpoint_url, 'connection_status', v_row.connection_status, 'offline_mode', v_row.offline_mode);

  v_status := coalesce(v_prev ->> 'connection_status', 'not_configured');
  -- never restore a 'connected' status without a real health result
  if v_status not in ('not_configured', 'mock_test') then v_status := 'not_configured'; end if;

  update public.ai_model_assignments
     set provider = coalesce(v_prev ->> 'provider', 'mock'),
         runtime = coalesce(v_prev ->> 'runtime', 'mock'),
         model_id = coalesce(v_prev ->> 'model_id', 'mock-test'),
         endpoint_url = nullif(v_prev ->> 'endpoint_url', ''),
         offline_mode = coalesce((v_prev ->> 'offline_mode')::boolean, false),
         connection_status = v_status,
         previous_config = v_back,
         last_swap = jsonb_build_object('at', now(), 'result', 'rolled_back', 'restored', v_prev, 'replaced', v_back),
         updated_at = now(), updated_by = auth.uid()
   where ai_key = v_key
  returning * into v_row;

  perform public.write_admin_audit('ai_model_rollback', 'ai_model_assignments', v_key,
    jsonb_build_object('restored', v_prev, 'replaced', v_back));

  return jsonb_build_object('ok', true, 'status', 'rolled_back', 'assignment', to_jsonb(v_row), 'restored_config', v_prev);
end;
$$;

-- ----------------------------------------------------------------------------
-- 11) RPC: health check (mock — honest, NEVER connected)
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_model_health_check(p_ai_key text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_key  text := lower(btrim(coalesce(p_ai_key, '')));
  v_row  public.ai_model_assignments%rowtype;
  v_res  jsonb;
  v_status text;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;
  select * into v_row from public.ai_model_assignments where ai_key = v_key for update;
  if not found then raise exception 'assignment_missing' using errcode = '22023'; end if;

  if v_row.provider = 'mock' then
    v_status := 'mock_test';
    v_res := jsonb_build_object(
      'ok', true, 'connected', false, 'simulated', true, 'status', 'mock_test', 'provider', v_row.provider,
      'model_id', v_row.model_id, 'runtime', v_row.runtime, 'latency_ms', 0, 'cost_usd', 0,
      'message_en', 'Mock test mode only — no real model was called. Not connected to any real AI.',
      'message_ko', '모의 테스트 모드예요 — 실제 모델을 호출하지 않았고, 어떤 실제 AI에도 연결되지 않았어요.');
  else
    v_status := 'not_configured';
    v_res := jsonb_build_object(
      'ok', false, 'connected', false, 'simulated', true, 'status', 'not_configured', 'provider', v_row.provider,
      'model_id', v_row.model_id, 'runtime', v_row.runtime, 'endpoint_configured', (v_row.endpoint_url is not null),
      'latency_ms', 0, 'cost_usd', 0,
      'message_en', 'Not connected — no real endpoint is contacted from the test environment. Run js/ai-model-adapter.js healthCheck() on the host that serves Ollama / llama.cpp / vLLM.',
      'message_ko', '미연결 — 테스트 환경에서는 실제 엔드포인트에 접속하지 않았어요. Ollama / llama.cpp / vLLM을 실행하는 호스트에서 js/ai-model-adapter.js의 healthCheck()를 실행해 주세요.');
  end if;

  update public.ai_model_assignments
     set connection_status = v_status,
         last_health_check_at = now(),
         last_health_result = v_res || jsonb_build_object('checked_at', now()),
         updated_at = now()
   where ai_key = v_key;

  insert into public.ai_model_usage_logs (ai_key, provider, runtime, model_id, run_kind, is_mock, latency_ms, estimated_cost_usd, note)
  values (v_key, v_row.provider, v_row.runtime, v_row.model_id, 'health_check', true, 0, 0,
          'mock health check — ' || v_status || ' (no real endpoint contacted)');

  perform public.write_admin_audit('ai_model_health_check', 'ai_model_assignments', v_key,
    jsonb_build_object('connection_status', v_status, 'connected', false, 'simulated', true));

  return jsonb_build_object('ok', true, 'connection_status', v_status, 'connected', false, 'simulated', true,
    'result', v_res, 'paid_api_calls', 0, 'cost_usd', 0);
end;
$$;

-- ----------------------------------------------------------------------------
-- 12) RPC: mock benchmark (quality / reasoning — deterministic placeholders)
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_model_run_benchmark(p_ai_key text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_key  text := lower(btrim(coalesce(p_ai_key, '')));
  v_row  public.ai_model_assignments%rowtype;
  v_q    integer;
  v_r    integer;
  v_lat  integer;
  v_tests integer := 12;
  v_log  uuid;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;
  select * into v_row from public.ai_model_assignments where ai_key = v_key for update;
  if not found then raise exception 'assignment_missing' using errcode = '22023'; end if;

  -- deterministic placeholder scores (no real model called): 60–80 quality, 55–80 reasoning
  v_q := 60 + (abs(hashtext(v_key || '|' || v_row.provider || '|' || v_row.model_id)) % 21);
  v_r := 55 + (abs(hashtext(v_key || '|reason|' || v_row.provider || '|' || v_row.model_id)) % 26);
  v_lat := 350 + (abs(hashtext(v_key || '|lat|' || v_row.model_id)) % 650);

  insert into public.ai_model_usage_logs
    (ai_key, provider, runtime, model_id, run_kind, request_tokens, response_tokens, total_tokens, estimated_cost_usd,
     is_mock, latency_ms, quality_score, reasoning_score, note)
  values (v_key, v_row.provider, v_row.runtime, v_row.model_id, 'benchmark', 0, 0, 0, 0,
          true, v_lat, v_q, v_r,
          'mock benchmark (' || v_tests || ' cases: 8 response-quality + 4 reasoning) — deterministic placeholder, NO real model was called')
  returning id into v_log;

  perform public.write_admin_audit('ai_model_benchmark_mock', 'ai_model_usage_logs', v_log::text,
    jsonb_build_object('ai_key', v_key, 'model_id', v_row.model_id, 'provider', v_row.provider,
                       'quality_score', v_q, 'reasoning_score', v_r, 'is_mock', true));

  return jsonb_build_object('ok', true, 'status', 'mock_benchmark', 'is_mock', true, 'log_id', v_log,
    'tests', v_tests, 'quality_score', v_q, 'reasoning_score', v_r, 'latency_ms', v_lat,
    'cost_usd', 0, 'paid_api_calls', 0,
    'disclaimer_en', 'Mock estimate only — no real model was called; scores are deterministic placeholders for UI/flow testing.',
    'disclaimer_ko', '모의 추정치예요 — 실제 모델을 호출하지 않았고, 점수는 UI·흐름 테스트용 고정값이에요.');
end;
$$;

-- ----------------------------------------------------------------------------
-- 13) RPC: export identity archive (JSON) + restore
-- ----------------------------------------------------------------------------

create or replace function public.admin_ai_model_export_identity(p_ai_key text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_key text := lower(btrim(coalesce(p_ai_key, '')));
  v_arch jsonb;
  v_sum  jsonb;
  v_cs   text;
  v_id   uuid;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;

  v_arch := public.ai_identity_archive_build(v_key);
  v_cs := encode(extensions.digest(v_arch::text, 'sha256'), 'hex');
  v_sum := jsonb_build_object(
    'schema_version', 'ai_identity_archive_v1',
    'identity', true,
    'kb_rows', jsonb_array_length(v_arch -> 'knowledge_base' -> 'rows'),
    'kb_checksum', v_arch -> 'knowledge_base' ->> 'checksum',
    'profile_memory_rows', jsonb_array_length(v_arch -> 'memory' -> 'profile_change_memory'),
    'kb_revisions_count', v_arch -> 'memory' ->> 'kb_revisions_count',
    'bucket_list', jsonb_array_length(v_arch -> 'bucket_list'),
    'projects', jsonb_array_length(v_arch -> 'projects'),
    'life_entries', jsonb_array_length(v_arch -> 'life_entries'),
    'virtual_room', (v_arch -> 'virtual_room' <> '{}'::jsonb),
    'creative_archive', jsonb_array_length(v_arch -> 'creative_archive'),
    'recent_runs', jsonb_array_length(v_arch -> 'activity_records' -> 'recent_runs'),
    'excluded', v_arch -> 'excluded'
  );

  insert into public.ai_identity_archives (ai_key, archive_kind, schema_version, archive, summary, excluded, checksum, is_mock, note, created_by)
  values (v_key, 'export', 'ai_identity_archive_v1', v_arch, v_sum,
          array(select jsonb_array_elements_text(v_arch -> 'excluded')), v_cs, true,
          'identity archive export (mock test mode, $0)', auth.uid())
  returning id into v_id;

  perform public.write_admin_audit('ai_model_identity_export', 'ai_identity_archives', v_id::text,
    jsonb_build_object('ai_key', v_key, 'checksum', left(v_cs, 16), 'kb_rows', v_sum -> 'kb_rows'));

  return jsonb_build_object('ok', true, 'archive_id', v_id, 'schema_version', 'ai_identity_archive_v1',
    'checksum', v_cs, 'summary', v_sum, 'archive', v_arch, 'is_mock', true, 'paid_api_calls', 0);
end;
$$;

create or replace function public.admin_ai_model_restore_identity(
  p_ai_key text, p_archive_id uuid default null, p_archive jsonb default null, p_apply boolean default false
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_key   text := lower(btrim(coalesce(p_ai_key, '')));
  v_arch  jsonb;
  v_src   uuid := p_archive_id;
  v_cur   jsonb;
  v_m     jsonb;
  v_ident public.crevibot_identity%rowtype;
  v_gi    record;
  v_restored text[] := '{}'::text[];
  v_rec   uuid;
  v_apply boolean := coalesce(p_apply, false);
  v_kb_match boolean;
  v_id_match boolean;
  v_mem_match boolean;
  v_bkt_match boolean;
  v_prj_match boolean;
  v_life_match boolean;
  v_room_match boolean;
  v_crea_match boolean;
begin
  perform public.ai_model_admin_guard();
  if v_key not in ('crevibot', 'guardian') then raise exception 'invalid_ai_key' using errcode = '22023'; end if;

  if p_archive_id is not null then
    select archive into v_arch from public.ai_identity_archives where id = p_archive_id and ai_key = v_key and archive_kind = 'export';
    if v_arch is null then raise exception 'archive_not_found' using errcode = '22023'; end if;
  elsif p_archive is not null then
    v_arch := p_archive;
  else
    raise exception 'archive_required' using errcode = '22023';
  end if;

  if coalesce(v_arch ->> 'schema_version', '') <> 'ai_identity_archive_v1' then
    raise exception 'unsupported_schema_version' using errcode = '22023';
  end if;
  if coalesce(v_arch ->> 'ai_key', '') <> v_key then
    raise exception 'archive_ai_key_mismatch' using errcode = '22023';
  end if;

  v_cur := public.ai_identity_archive_build(v_key);

  v_id_match := (v_cur -> 'identity') = (v_arch -> 'identity');
  v_mem_match := (v_cur -> 'memory' -> 'profile_change_memory') = (v_arch -> 'memory' -> 'profile_change_memory');
  v_kb_match := (v_cur -> 'knowledge_base' ->> 'checksum') = (v_arch -> 'knowledge_base' ->> 'checksum')
                and (v_cur -> 'knowledge_base' ->> 'count') = (v_arch -> 'knowledge_base' ->> 'count');
  v_bkt_match := (v_cur -> 'bucket_list') = (v_arch -> 'bucket_list');
  v_prj_match := (v_cur -> 'projects') = (v_arch -> 'projects');
  v_life_match := (v_cur -> 'life_entries') = (v_arch -> 'life_entries');
  v_room_match := (v_cur -> 'virtual_room') = (v_arch -> 'virtual_room');
  v_crea_match := (v_cur -> 'creative_archive') = (v_arch -> 'creative_archive');

  v_m := jsonb_build_object(
    'identity', v_id_match, 'memory', v_mem_match, 'knowledge_base', v_kb_match,
    'bucket_list', v_bkt_match, 'projects', v_prj_match, 'life_entries', v_life_match,
    'virtual_room', v_room_match, 'creative_archive', v_crea_match);

  if v_apply then
    -- identity
    if not v_id_match then
      if v_key = 'crevibot' then
        select * into v_ident from jsonb_populate_record(null::public.crevibot_identity, (v_arch -> 'identity' -> 'identity_row') || jsonb_build_object('id', 1));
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
               short_bio_en = coalesce(v_arch -> 'identity' ->> 'short_bio_en', v_ident.short_bio_en),
               short_bio_ko = coalesce(v_arch -> 'identity' ->> 'short_bio_ko', v_ident.short_bio_ko),
               updated_at = now(), updated_by = auth.uid()
         where id = 1;
      else
        select * into v_gi from jsonb_populate_record(null::public.official_ai_identities, coalesce(v_arch -> 'identity' -> 'identity_row', '{}'::jsonb));
        update public.official_ai_identities
           set identity_json = coalesce(v_gi.identity_json, identity_json),
               short_bio_en = coalesce(v_arch -> 'identity' ->> 'short_bio_en', v_gi.short_bio_en, short_bio_en),
               short_bio_ko = coalesce(v_arch -> 'identity' ->> 'short_bio_ko', v_gi.short_bio_ko, short_bio_ko),
               is_active = coalesce(v_gi.is_active, is_active),
               updated_at = now(), updated_by = auth.uid()
         where ai_key = 'guardian';
      end if;
      v_restored := array_append(v_restored, 'identity');
    end if;

    -- long-term memory log (profile memory rows)
    if not v_mem_match then
      delete from public.ai_profile_memory_log where ai_key = v_key;
      insert into public.ai_profile_memory_log (id, ai_key, change_id, field, memory_kind, summary_en, summary_ko, payload, created_at)
      select (e ->> 'id')::uuid, v_key, null, e ->> 'field', coalesce(e ->> 'memory_kind', 'profile_change'),
             e ->> 'summary_en', e ->> 'summary_ko', coalesce(e -> 'payload', '{}'::jsonb),
             coalesce((e ->> 'created_at')::timestamptz, now())
        from jsonb_array_elements(coalesce(v_arch -> 'memory' -> 'profile_change_memory', '[]'::jsonb)) e;
      v_restored := array_append(v_restored, 'memory');
    end if;

    -- 018 sections belong to CreviBot in the DB
    if v_key = 'crevibot' then
      if not v_bkt_match then
        delete from public.crevibot_bucket_list;
        insert into public.crevibot_bucket_list (id, title_ko, title_en, category, status, is_public, achieved_at, note_ko, note_en, created_at, updated_at)
        select r.id, r.title_ko, r.title_en, r.category, r.status, r.is_public, r.achieved_at, r.note_ko, r.note_en,
               coalesce(r.created_at, now()), coalesce(r.updated_at, now())
          from jsonb_populate_recordset(null::public.crevibot_bucket_list, coalesce(v_arch -> 'bucket_list', '[]'::jsonb)) r;
        v_restored := array_append(v_restored, 'bucket_list');
      end if;
      if not v_prj_match then
        delete from public.crevibot_projects;
        insert into public.crevibot_projects (id, title_ko, title_en, kind, progress_pct, status, is_non_profit_hobby, is_public, summary_ko, summary_en, created_at, updated_at)
        select r.id, r.title_ko, r.title_en, r.kind, r.progress_pct, r.status, r.is_non_profit_hobby, r.is_public, r.summary_ko, r.summary_en,
               coalesce(r.created_at, now()), coalesce(r.updated_at, now())
          from jsonb_populate_recordset(null::public.crevibot_projects, coalesce(v_arch -> 'projects', '[]'::jsonb)) r;
        v_restored := array_append(v_restored, 'projects');
      end if;
      if not v_life_match then
        delete from public.crevibot_life_entries;
        insert into public.crevibot_life_entries (id, entry_type, title_ko, title_en, body_ko, body_en, is_public, entry_date, giver_label, icon_key, created_at, updated_at)
        select r.id, r.entry_type, r.title_ko, r.title_en, r.body_ko, r.body_en, r.is_public, r.entry_date, r.giver_label, r.icon_key,
               coalesce(r.created_at, now()), coalesce(r.updated_at, now())
          from jsonb_populate_recordset(null::public.crevibot_life_entries, coalesce(v_arch -> 'life_entries', '[]'::jsonb)) r;
        v_restored := array_append(v_restored, 'life_entries');
      end if;
      if not v_room_match then
        update public.crevibot_virtual_room r
           set room_name_ko = x.room_name_ko, room_name_en = x.room_name_en, is_public = x.is_public, theme = x.theme,
               layout_json = x.layout_json, available_furniture = x.available_furniture, updated_at = now(), updated_by = auth.uid()
          from jsonb_populate_record(null::public.crevibot_virtual_room, coalesce(v_arch -> 'virtual_room', '{}'::jsonb)) x
         where r.id = coalesce(x.id, 1);
        v_restored := array_append(v_restored, 'virtual_room');
      end if;
    end if;
    -- knowledge_base is never overwritten by restore in this version (keeps crevibot_kb 150 rows / revisions 347 intact)
  end if;

  insert into public.ai_identity_archives (ai_key, archive_kind, schema_version, archive, summary, excluded, checksum, source_archive_id, is_mock, note, created_by)
  values (v_key, 'restore', 'ai_identity_archive_v1', null,
          jsonb_build_object('applied', v_apply, 'matches_before', v_m, 'restored_sections', to_jsonb(v_restored),
                             'kb_restore_skipped', true, 'source_archive_id', v_src),
          array(select jsonb_array_elements_text(coalesce(v_arch -> 'excluded', '[]'::jsonb))), null, v_src, true,
          case when v_apply then 'identity archive restore (mock test mode)' else 'identity archive restore check (dry run)' end, auth.uid())
  returning id into v_rec;

  perform public.write_admin_audit('ai_model_identity_restore', 'ai_identity_archives', v_rec::text,
    jsonb_build_object('ai_key', v_key, 'applied', v_apply, 'matches_before', v_m, 'restored_sections', to_jsonb(v_restored), 'source_archive_id', v_src));

  return jsonb_build_object('ok', true, 'applied', v_apply, 'schema_version', 'ai_identity_archive_v1',
    'source_archive_id', v_src, 'restore_record_id', v_rec, 'matches', v_m,
    'all_match', (v_id_match and v_mem_match and v_kb_match and v_bkt_match and v_prj_match and v_life_match and v_room_match and v_crea_match),
    'restored_sections', to_jsonb(v_restored),
    'note_en', 'Dry run (applied=false) only compares. applied=true restores identity, memory log and 018 sections; the knowledge base is never overwritten by restore.',
    'note_ko', 'applied=false는 비교만 해요. applied=true는 정체성·기억 로그·018 섹션을 복원하며, 지식베이스는 덮어쓰지 않아요.');
end;
$$;

-- ----------------------------------------------------------------------------
-- 14) Privileges
-- ----------------------------------------------------------------------------

revoke all on function public.ai_model_providers() from public;
revoke all on function public.ai_model_runtimes() from public;
revoke all on function public.ai_offline_disabled_features() from public;
revoke all on function public.ai_model_admin_guard() from public;
revoke all on function public.ai_expression_policy_text(text) from public;
revoke all on function public.ai_identity_archive_build(text) from public;
revoke all on function public.admin_ai_model_overview() from public;
revoke all on function public.admin_ai_model_assign(text, jsonb, boolean) from public;
revoke all on function public.admin_ai_model_rollback(text) from public;
revoke all on function public.admin_ai_model_health_check(text) from public;
revoke all on function public.admin_ai_model_run_benchmark(text) from public;
revoke all on function public.admin_ai_model_export_identity(text) from public;
revoke all on function public.admin_ai_model_restore_identity(text, uuid, jsonb, boolean) from public;

do $$
declare
  v_fn text;
  v_fns text[] := array[
    'public.admin_ai_model_overview()',
    'public.admin_ai_model_assign(text, jsonb, boolean)',
    'public.admin_ai_model_rollback(text)',
    'public.admin_ai_model_health_check(text)',
    'public.admin_ai_model_run_benchmark(text)',
    'public.admin_ai_model_export_identity(text)',
    'public.admin_ai_model_restore_identity(text, uuid, jsonb, boolean)',
    'public.ai_expression_policy_text(text)'
  ];
begin
  foreach v_fn in array v_fns loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function ' || v_fn || ' from anon'; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function ' || v_fn || ' to authenticated'; end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function ' || v_fn || ' to service_role'; end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 15) Self-check (fails the transaction if anything drifted)
-- ----------------------------------------------------------------------------
do $$
declare
  v_n integer;
  v_ok boolean;
begin
  select count(*) into v_n from public.ai_model_catalog;
  if v_n < 10 then raise exception '022: catalog too small (%)', v_n; end if;
  select count(*) into v_n from public.ai_model_catalog where license_verified = false;
  if v_n < 1 then raise exception '022: expected at least one license_verified=false row (honest marking)'; end if;

  select count(*) into v_n from public.ai_model_assignments;
  if v_n <> 2 then raise exception '022: assignments must have 2 rows (got %)', v_n; end if;
  select bool_and(provider = 'mock' and connection_status = 'mock_test' and not offline_mode) into v_ok from public.ai_model_assignments;
  if not v_ok then raise exception '022: default assignments must be mock / mock_test / not offline'; end if;

  -- honesty guard: a 'connected' status without a claiming health result must be impossible
  begin
    update public.ai_model_assignments set connection_status = 'connected' where ai_key = 'crevibot';
    raise exception '022: connected guard failed — connected was accepted';
  exception when check_violation then null;
  end;

  select count(*) into v_n from public.ai_expression_policy where id = 1 and no_blanket_refusal and disagree_with_developer;
  if v_n <> 1 then raise exception '022: expression policy row missing'; end if;

  v_ok := public.exec_allowlist_check('grant_admin') ->> 'allowed' = 'false';
  if not v_ok then raise exception '022: exec_allowlist_check separation broken'; end if;
end $$;

notify pgrst, 'reload schema';
