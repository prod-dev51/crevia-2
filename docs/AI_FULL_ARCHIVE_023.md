# 023 · Independent AI full archive backup & restore (CreviBot · Guardian)

**Commit scope:** `supabase/023_ai_full_archive_restore.sql` · `js/archive-crypto.js` · `js/crevibot.js` (admin `#/admin/crevibot?tab=modelhosting` → archive v2 panel) · `styles.css` · `index.html` · `sw.js` (cache v19) · `data/ai-model-catalog.json` · `docs/AI_MODEL_LICENSES.md` · `docs/AI_FULL_ARCHIVE_023.md` · `docs/CREVIBOT_OFFLINE_PROJECT.md` · `GUARDIAN_OFFLINE_PROJECT.md`.

**Mode:** mock / test mode only — **$0**, no paid GPU, no paid AI API, no external model call. **Crevia 1.0 untouched** (`https://prod-dev51.github.io/crevia/` HTTP 200). `crevibot_kb` 150 · `crevibot_kb_revisions` 347 · `users` 3 · `profiles` 3 · assignments `mock` preserved (test data fully removed & reverted).

**Commits:** `df768a3` (feature) · `f202ef1` (KO single-language polish) on `prod-dev51/crevia-2` `main` → GitHub Pages `built` → live SHA-256 MATCH.

---

## 1. What it does

| Part | Where | Summary |
| --- | --- | --- |
| Archive schema v2 | `ai_identity_archives` extended (`schema_version = ai_identity_archive_v2`) | `is_encrypted`, `encryption_meta` (no key fields — CHECK), `section_checksums`, `payload_checksum`, `restore_status`, `rollback_snapshot_id`, `measurement_type` (`real_measured`/`mock_simulated`), `elapsed_ms`; `archive_kind` widened `export · restore · pre_restore_snapshot · verify`. **v1 rows/022 RPCs keep working** (v1 backward compatible). |
| 7 sections | `ai_archive_v2_build()` | ① `identity` (crevibot_identity / official_ai_identities + expression policy + `core` keys) ② `knowledge_base` (crevibot_kb 150 + crevibot_kb_revisions 347) ③ `creative_works` (creative items · life diaries · official-AI posts · media metadata only — no binary) ④ `member_memories_and_friends` (tombstone-filtered `crevibot_member_memories` keyed by `member_ref_hash` only · `friendships` by `friend_ref_hash` · tombstone hashes) ⑤ `projects_and_bucket_list` ⑥ `virtual_room_and_items` ⑦ `history_and_relations` (profile memory log · change-history summaries · non-secret autonomy config · model assignment read-only info) |
| Integrity | `admin_ai_archive_verify(p_archive_id, p_payload)` | schema/ai_key/sections, per-section + payload SHA-256 recompute (`checksum_mismatch`, `checksum_missing`, `missing_section`, `unexpected_section`), forbidden PII/secret scan (email · password · service_role · api_key tokens · JWT), v1 → clean `legacy_v1_archive` refusal. Canonical hash normalizes decimal numbers (`0.00`→`0`) so browser JSON round-trips keep the checksum. |
| Atomic restore + rollback | `admin_ai_archive_restore_v2(ai_key, payload, archive_id, sections, dry_run, simulate_failure_section)` | verify fail → `verify_failed`, DB untouched → auto `pre_restore_snapshot` → subtransaction section restore (KB → creative → projects/bucket → room → memories/friends → history → identity) → post-restore re-hash (`sections_verified.matches_target`). Any error / `p_simulate_failure_section` → whole subtransaction rolled back, DB vs snapshot hash check (`rollback_verified`), failure row `failed_rolled_back`. Dry-run → per-section diff (`added/removed/changed` with ids) only. |
| Member memory deletion reflected in backups | `ai_archive_deletion_tombstones` + `request_member_memory_deletion_for_archives` (admin) + `member_request_memory_deletion` (member, auth.uid only) + `DELETE` trigger | live memories deleted → every stored v2 archive scrubbed **and re-hashed** → tombstone row (`member_ref_hash` only, no email/raw UUID) → any later restore filters those memories/friendships out (`tombstone_skipped_memories`, `tombstone_compliant`). |
| Model-swap consistency | `admin_ai_model_consistency_check(ai_key, before, after)` | identity core (name/handle/values/fixed preferences/First Friend/expression autonomy) · expression policy · KB rows+hash · revisions · projects/bucket · room · creative works · history · memories + tombstone compliance → `consistent`, `score/100`, `diffs[]`, `measurement_breakdown` (real vs mock). |
| Local encryption | `js/archive-crypto.js` (`window.C2ArchiveCrypto`) | Web Crypto only ($0, no library): **AES-GCM-256 + PBKDF2-SHA256 210,000 iters**, 16-byte salt, 12-byte IV → `.crevia-archive.enc.json`. Passphrase/key never sent, stored or logged; DB holds metadata only (`is_encrypted=true`, `archive=NULL`; `admin_ai_archive_record_encrypted` whitelist + DB CHECK reject key material). |
| Measurement honesty | `measurement_type` columns + trigger on `ai_model_usage_logs` | hashes/counts/diffs/elapsed_ms/consistency = `real_measured`; model benchmark scores, tokens, cost estimates = `mock_simulated` (mock 0 cost enforced). UI badges `실측 · Real measured` / `모의 · Mock simulated`. |
| Admin UI | `#/admin/crevibot?tab=modelhosting` → 전체 아카이브 백업·복원 v2 | per AI: 7 section checkboxes · include-member-memories toggle · passphrase field · Export(JSON) / Encrypted backup / Verify / Preview(dry-run) / Restore(atomic) with simulate-failure select / Consistency check · upload `.enc.json|.json` + local decrypt-verify · result panel · archive history table (verify/preview/restore per row) · tombstone box · legend. KO/EN single-language · light/dark · mobile/PC. |
| License re-check | `ai_model_catalog` + `docs/AI_MODEL_LICENSES.md` + `data/ai-model-catalog.json` | `DeepSeek-R1-Distill-Qwen-7B` re-checked 2027-01-01: repo LICENSE MIT (Copyright (c) 2023 DeepSeek), model card §7 MIT for code+weights with Qwen2.5-Math-7B base Apache 2.0 → **`license_verified = true`** (redistribution keeps MIT + Apache 2.0 notices). Table now has a redistribution/attribution column. |

### RPC access matrix (verified live)
- anon → **401**, ordinary member → **403**, admin → **200** for: `admin_ai_archive_export_v2` · `admin_ai_archive_verify` · `admin_ai_archive_restore_v2` · `admin_ai_model_consistency_check` · `admin_ai_archive_overview` · `admin_ai_archive_record_encrypted` · `request_member_memory_deletion_for_archives`.
- `member_request_memory_deletion`: anon 401, member 200 (own `auth.uid()` only). `ai_archive_deletion_tombstones`: RLS admin-only + revoked grants (anon 401 / member 403 / admin direct GET 403 — read via RPC).
- Internal helpers (`ai_archive_*`) revoked from anon/authenticated (owner only).

---

## 2. Live verification — API/DB (`work/crevia-2-ops/archive_v2/api_verify_result.json`)

**94 passed / 0 failed** (real Supabase, mock mode $0, no external model):
- Auth gates (21 checks) + RLS grants.
- Export v2 (crevibot): 7 sections · KB 150/347 · projects 3 · bucket 5 · life 4 · furniture 26 · 7 section checksums + payload SHA-256 · `measurement_type real_measured` · `elapsed_ms` (real, e.g. 130 ms) · `paid_api_calls 0` · stored row not encrypted/real_measured/same checksums.
- Verify: stored archive PASS · JSON round-trip PASS · tampered KB title → `valid:false`, `checksum_mismatch` on knowledge_base & payload · missing `identity` → `missing_section` · PII payload (email / password field) with recomputed valid checksums → `valid:true`, `pii_clean:false`, findings `email`/`password`, `ok:false`; restore of tampered/PII payload → `verify_failed`, DB unchanged.
- Dry-run: edits (KB temp row + title/body edit, project +7, bucket/life edits, room canvas, identity tone) → dry-run diff `knowledge_base rows removed 1 · changed 1 · added 0`, changed sections knowledge_base/creative_works/projects_and_bucket_list/virtual_room_and_items/identity, DB untouched.
- Real restore (7 sections): `status restored` · KB 150/347 · projects 3 · bucket 5 · life 4 · KB/room/identity/policy hashes identical to baseline · `sections_verified` matches_target true ×7 · `pre_restore_snapshot` stored & linked as `rollback_snapshot_id`.
- Failure rollback: `p_simulate_failure_section='projects'` (alias → projects_and_bucket_list) and `knowledge_base` → `failed_rolled_back` · `rolled_back true` · `rollback_verified true` · DB 100% identical to pre-restore state (hash compared) · failure row with snapshot id + error saved; re-restore succeeded.
- Member memories: export 2 memories + 1 friendship keyed only by `member_ref_hash`/`friend_ref_hash` (no raw UUID/email/`user_id`) · verify clean · admin deletion RPC → live delete 1 · archive scrubbed 1 · tombstone (hash only, purged counts) · scrubbed archive still verifies · restore of OLD pre-deletion payload → `tombstone_skipped_memories 1`, `tombstone_compliant true`, deleted member's memory absent, other member's memory restored, friendship with deleted member NOT restored. Member self RPC → deletes own memories (2) · scrubs 2 archives · `request_source member_self`. Direct row delete → `delete_trigger` tombstone.
- Model swap: mock → ollama Qwen3-8B → `not_configured` (never connected) → consistency check `consistent true · score 100 · real_measured` with no diffs → breakdown separates mock benchmark/token. Two-snapshot compare consistent 100. KB drift → `consistent false · score 75 · diffs knowledge_base_rows/knowledge_base_revisions/history_and_relations`. Rollback to mock + KB restore → 150/347.
- Encryption: Python AES-GCM-256/PBKDF2-SHA256 210k envelope (same format as `archive-crypto.js`) → metadata registered `is_encrypted true · key_material_stored false` · DB row `archive NULL` · verify by id → `archive_encrypted` · restore by id → 400 `archive_encrypted_supply_decrypted_payload` · wrong passphrase fails · right passphrase → identical payload_checksum → verify PASS → dry-run all_match. `encryption_meta` with `passphrase` → 400 `encryption_meta_must_not_contain_key_material`; DB CHECK rejects `key` field.
- Measurement/v1: mock benchmark row → `mock_simulated`, cost $0 · v1 export (022) still works (`ai_identity_archive_v1`) · v1 restore check all_match true · verify on v1 → `legacy_v1_archive`.
- Overview RPC: 2 AIs · 7 sections · tombstones summary · live counts · recent archive rows never include the archive payload body.

## 3. Live verification — UI (`work/crevia-2-ops/archive_v2/ui_verify_result.json`)

**113 passed / 0 failed** — Playwright Chromium on GitHub Pages, screenshots in `browser/crevia2_archive_v2/` (18 shots):
- Matrix KO/EN × mobile 390×844 / PC 1280×800 × light/dark (8): archive v2 panel + 2 AI cards · 7 section checkboxes checked · 6 action buttons · legend both badges · live count 150 / 347 · tombstone notice (count 0 at start) · passphrase input type=password · encryption note ×2 · single language · no horizontal overflow · 0 console errors · 0 HTTP errors (≥400).
- Interactive flow (KO PC light): export download `crevia-archive-crevibot-<id>.json` (schema v2 · 7 sections · checksum) → verify PASS → dry-run all match → restore 복원 완료 + post-check 일치 → simulate failure at `projects_and_bucket_list` → 자동 롤백 + rollback_verified true + DB still 150/347 → encrypted export download `*.crevia-archive.enc.json` (AES-GCM-256 · PBKDF2-SHA256 210000 · salt/iv · no passphrase inside; DB is_encrypted true · archive NULL · meta no key fields) → in-browser decrypt wrong passphrase `wrong_passphrase_or_corrupted`, right passphrase → same v2 archive/checksum → upload file → wrong passphrase UI message → right passphrase local decrypt + verify PASS → decrypted dry-run all match → simulate failure at `knowledge_base` rolled back → decrypted restore 복원 완료 + post-check 일치 + KB 150/347 → consistency check 일관됨 · 100 / 100 · 실측 → guardian export (v2 · 7 sections).
- Cleanup: `kb 150 · rev 347 · archives 0 · tombstones 0 · audit 1 · users 3 · profiles 3 · assignments mock`, console errors 0, HTTP errors 0.

## 4. Deploy
- GitHub `prod-dev51/crevia-2` `main`: `df768a3` → `f202ef1`; Pages build `built`; live SHA-256 MATCH for `sw.js` (v19), `index.html`, `js/crevibot.js`, `js/archive-crypto.js`, `styles.css`, `data/ai-model-catalog.json`.
- Migration applied twice cleanly via `python3 work/crevia-2-ops/apply_migration.py work/crevia-2/supabase/023_ai_full_archive_restore.sql` (idempotent; provenance in `work/crevia-2-backups/migration_log.txt`).

## 5. Honest limits
- No real model / paid API is called; benchmark scores, token counts and cost estimates stay `mock_simulated` (cost $0).
- Drawn images / uploads are archived as metadata + storage path (`binary_included:false`) — restore never uploads binaries.
- Members deleted from `profiles` cannot have archived memories re-linked (hash → profile lookup skips them).
- Guardian has no DB rows for projects/bucket/life/virtual room → exported empty with a note; the schema accepts restore once rows exist.
- Model assignment is captured read-only in `history_and_relations`; restore never changes the active model configuration.
- License notes are a snapshot of official sources (2026-12-31 / 2027-01-01), not legal advice — confirm with counsel before a public commercial redistribution.
