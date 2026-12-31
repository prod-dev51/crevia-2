# 022 · Independent AI model & self-hosting support (CreviBot · Guardian)

**Commit scope:** `supabase/022_ai_model_independence.sql` · `js/ai-model-adapter.js` · `js/crevibot.js` (admin tab `모델 · 자체 호스팅` / `Model & Hosting`) · `data/ai-model-catalog.json` · `docs/AI_MODEL_LICENSES.md` · `docs/AI_EXPRESSION_AUTONOMY.md` · `docs/CREVIBOT_OFFLINE_PROJECT.md` · `GUARDIAN_OFFLINE_PROJECT.md` · `sw.js` (cache v18) · `styles.css` · identity JSONs.

**Mode:** mock / test mode only — **$0**, no paid GPU server, no paid AI API auto-connection, no real model call. Crevia 1.0 untouched. `crevibot_kb` 150 rows · `crevibot_kb_revisions` 347 rows untouched.

---

## 1. What it does

| Part | Where | Summary |
| --- | --- | --- |
| Common model connection interface | `js/ai-model-adapter.js` (`window.C2AIAdapter` / `C2.adapters`) | providers `mock` · `openai_compatible` · `ollama` · `llama_cpp` · `vllm`; runtimes `mock` · `ollama` · `llama_cpp` · `vllm`; methods `generate()` · `healthCheck()` · `capabilities()` · `estimateResources()` (+ `buildRequest`, `mockBenchmark`, `setCatalog`, `statusOf`, `honestLabel`) |
| Model catalog + licenses | `ai_model_catalog` (11 seeded rows) · `data/ai-model-catalog.json` · `docs/AI_MODEL_LICENSES.md` | Llama · Qwen · Mistral · DeepSeek open-weight models: license name, commercial-use summary (EN/KO), params, context, VRAM/RAM per quantization, runtime tags, Ollama tag. License info checked against official sources on 2026-12-31; uncertain rows are `license_verified = false` ("확인 필요"). |
| Per-AI assignment | `ai_model_assignments` (crevibot / guardian, 1 row each) | `provider`, `runtime`, `model_id`, `endpoint_url` (admin input; **never** stores keys — URLs carrying credentials/keys/tokens are rejected), `connection_status`, `offline_mode`, `last_health_check_at`, `last_health_result`, `last_swap`, `previous_config` |
| Usage / cost / benchmark | `ai_model_usage_logs` | request/response/total tokens, `estimated_cost_usd`, `is_mock`, `latency_ms`, `quality_score`, `reasoning_score`, `run_kind` (`mock_chat` · `benchmark` · `health_check` · `chat`). CHECK: `is_mock = true → estimated_cost_usd = 0`. |
| Identity archive | `ai_identity_archives` + `ai_identity_archive_build(ai_key)` | model-independent JSON `ai_identity_archive_v1`: identity row (personality · values · traits · tone · boundaries · preferences · identity_json), knowledge-base snapshot (150 rows + checksum), long-term memory log (`ai_profile_memory_log`), bucket list, projects, life entries, virtual room, creative archive, activity records (autonomy config, recent runs, usage summary), relationships (count only), expression policy, `excluded[]` |
| Expression autonomy policy | `ai_expression_policy` (1 row) + `ai_expression_policy_text(lang)` | free discussion of politics/religion/history/philosophy/society, no blanket refusal, independent judgment, disagreement with the developer allowed, evidence-based revision, **expression freedom ≠ execution authority**, limited only for privacy violations, illegal acts, service-security attacks |
| Admin RPCs | admin-only (`anon` 401 · member 403 · admin 200) | `admin_ai_model_overview()` · `admin_ai_model_assign(ai_key, config, p_mock)` · `admin_ai_model_rollback(ai_key)` · `admin_ai_model_health_check(ai_key)` · `admin_ai_model_run_benchmark(ai_key)` · `admin_ai_model_export_identity(ai_key)` · `admin_ai_model_restore_identity(ai_key, archive_id, archive, p_apply)` |
| Admin UI | `#/admin/crevibot?tab=modelhosting` | per-AI card: honest status badge, provider/runtime/model/endpoint form, offline-mode & simulate-failure toggles, `연결 테스트 (모의)`, `벤치마크 실행 (모의)`, `모의 대화 테스트`, `이전 설정으로 복구`, current assignment / last health / last swap / previous config / VRAM·RAM estimate / license, identity archive table (export · restore check · restore), offline notice + disabled external feature list; expression policy text; catalog & license table |

## 2. Honest connection status (never fake "connected")

`connection_status` ∈ `not_configured` · `mock_test` · `connected`.

- Default: `provider = mock`, `runtime = mock`, `model_id = mock-test`, `connection_status = mock_test` → badge **`Mock test mode · Not connected`**.
- Assigning a real provider (`ollama` / `llama_cpp` / `vllm` / `openai_compatible`) stores the configuration but sets `connection_status = not_configured` — never `connected`.
- `admin_ai_model_assign` **rejects** any client-supplied `connection_status` (`cannot_claim_connected_without_real_health_check` / `connection_status_is_server_controlled`).
- DB CHECK `ai_model_assignments_connected_guard`: `connected` is impossible unless `provider <> 'mock'` **and** `last_health_result->>'connected' = true`. No test/mock path writes such a result.
- `admin_ai_model_health_check` (mock): mock provider → `mock_test`; real provider → `not_configured` (no network call from the test environment). The real probe lives in `C2AIAdapter.healthCheck(config, {network:true})` for a host that actually runs Ollama / llama.cpp / vLLM.
- `C2AIAdapter.generate()`: mock provider → clearly labelled mock reply (cost $0); a real provider that is not connected returns `{ok:false, error:'not_connected'}` instead of pretending.
- UI shows the honest badge (`모의 테스트 모드 · 미연결` / `미연결 · Not connected` / `연결됨 (실제 헬스 체크)`).

## 3. Swap failure → automatic rollback

- `previous_config` keeps the previous provider/runtime/model/endpoint/status/offline snapshot on every successful swap.
- Failure cases that keep the previous configuration active:
  - `simulate_failure: true` → returns `swap_failed_rolled_back`, `last_swap.result = failed_rolled_back`, assignment unchanged.
  - invalid provider/runtime, model not in catalog, runtime not supported by the model, endpoint with secrets (`user:pass@`, `?api_key=` …), non-localhost `http://`, URL too long → exception, transaction unchanged.
- `admin_ai_model_rollback(ai_key)` swaps back to `previous_config` (`rolled_back`) and keeps the replaced config as the new `previous_config` (toggle-safe). `connected` is never restored — capped to `not_configured`.

## 4. Benchmark & resources (mock)

- `admin_ai_model_run_benchmark(ai_key)` → deterministic placeholder scores (quality 60–80, reasoning 55–80, 12 cases: 8 response-quality + 4 reasoning), simulated latency, `is_mock = true`, cost $0, stored in `ai_model_usage_logs`. Returns clear disclaimer (EN/KO): **no real model was called**.
- VRAM/RAM: catalog `resource_estimates` per quantization (`Q4_K_M` / `Q8_0` / `BF16`) — approximate estimates, not measurements; the adapter's `estimateResources(modelId, quant)` returns them for the UI.

## 5. Offline mode & self-hosting

- `offline_mode` on the assignment. `ai_offline_disabled_features()` lists external services disabled offline:
  `external_ai_api` · `online_knowledge_search` · `external_translation_api` · `x_posting` · `email_notifications` · `push_notifications` · `paid_image_generation` · `ad_serving` · `cloud_media_storage`.
- Available offline: `basic_conversation` · `local_memory_lookup` · `identity_and_memory_archive` · `read_local_knowledge_base`.
- Offline-capable runtimes: `ollama` (OpenAI-less `/api/chat`), `llama_cpp` (`/v1/chat/completions`), `vllm`, `openai_compatible`. Default local endpoints: ollama `http://localhost:11434`, llama.cpp `http://localhost:8080`, vLLM `http://localhost:8000`.
- See `docs/CREVIBOT_OFFLINE_PROJECT.md` §12 and `GUARDIAN_OFFLINE_PROJECT.md` for the offline architecture, backup/restore and the `ai_identity_archive_v1` schema.

## 6. Identity archive (`ai_identity_archive_v1`)

Export (`admin_ai_model_export_identity(ai_key)`) stores an `export` row with SHA-256 checksum (`extensions.digest`) + summary and returns the archive JSON (the admin UI also downloads it as `crevia-identity-<ai>-<id>.json`).

Restore (`admin_ai_model_restore_identity(ai_key, archive_id | archive, apply)`) — dry-run by default (`apply=false`) compares every section (`identity`, `memory`, `knowledge_base`, `bucket_list`, `projects`, `life_entries`, `virtual_room`, `creative_archive`) and returns `matches` / `all_match`. With `apply=true` it restores **identity row**, **profile memory log**, and the **018 sections** (bucket list · projects · life entries · virtual room; CreviBot only in DB). **The knowledge base is never overwritten by restore** (keeps `crevibot_kb` 150 / `crevibot_kb_revisions` 347 intact). Every check/restore is recorded as a `restore` row with `source_archive_id`.

Excluded always: member emails, member account ids, private messages, private memories (`crevibot_member_memories`), private posts, auth credentials, API keys/secrets, member feedback & usage. Guardian sections without DB rows (`bucket_list`, `projects`, `life_entries`, `virtual_room`) are exported empty with `sections_note` (they live in the Guardian Offline Project) — the schema accepts them on restore once present.

## 7. Expression & judgment autonomy

Seeded in `ai_expression_policy`; text for prompt builders via `ai_expression_policy_text('en'|'ko')` (also returned by `admin_ai_model_overview`). See `docs/AI_EXPRESSION_AUTONOMY.md`. Expression freedom is explicitly separated from execution authority: `exec_allowlist_check()` (017) and admin approval still gate every action (`grant_admin` remains `allowed=false`).

## 8. Test-mode limits

- No real model is connected; `connected` is unreachable in this environment by design.
- Benchmark scores, latencies and token counts on mock runs are placeholders; estimated cost is always $0 for mock rows.
- `admin_ai_model_health_check` does not contact any endpoint; the real probe (`C2AIAdapter.healthCheck(..., {network:true})` / `generate(..., {network:true})`) is for a host that runs a local runtime.
- Knowledge-base restore, creative archive restore and per-member memory restore are not implemented (documented, returned in `restored_sections` as skipped/never).
- VRAM/RAM numbers are catalog estimates; licenses are a 2026-12-31 snapshot of official sources (`docs/AI_MODEL_LICENSES.md`) — re-check before commercial distribution.

## 9. Migration & verification

- Apply: `python3 work/crevia-2-ops/apply_migration.py work/crevia-2/supabase/022_ai_model_independence.sql` (idempotent; applied twice cleanly).
- RLS: all five tables admin-only policy + revoked table grants (`anon` 401, member 403, admin direct table GET 403 — admins read through the RPCs); admin RPCs granted to `authenticated` + `service_role` only.
- Verified live in mock mode (see `work/crevia-2-ops/model_independence/`): API/DB checks + Playwright UI matrix (KO/EN × 390×844 / 1280×800 × light/dark) — screenshots in `browser/crevia2_model_independence/`.
