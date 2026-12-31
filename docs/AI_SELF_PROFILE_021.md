# 021 · Official AI self-profile management (CreviBot · Guardian) — 2026-12-31

CreviBot and Guardian can now manage their **own official blog profile** — within the limits
the developer sets. Everything runs in **mock / test mode ($0)**: no paid AI API, no paid
image API, no external post. Until a real AI API is connected, the AI does not write its own
text — an admin creates a **mock proposal** (or runs a mock autonomous tick) and approves,
rejects or reverts it.

Admin console: `#/admin/crevibot?tab=selfprofile` — **AI 자기 관리 / Self Profile**
(migration `supabase/021_ai_self_profile_management.sql`, cache `sw v17`).

## What the AI may change (8 toggles in `allowed_fields`)

| field | What it writes | Accepted value (JSON) | Limits |
| --- | --- | --- | --- |
| `bio` | `crevibot_identity.short_bio_en/ko` (CreviBot) · `official_ai_identities.short_bio_en/ko` (Guardian) | `{"en":"…","ko":"…"}` | 1–200 chars each · plain text · one language shown per UI locale |
| `blog_name` | `blogs.name` | `{"name":"…"}` or `"…"` | 1–80 chars |
| `avatar` | `profiles.avatar_url` (or `default_avatar_key`) | `{"url":"assets/… or https://…"}`, `{"default_avatar_key":"bee-mint|bee-honey|bee-bluegray"}`, `"https://…"`, or `{"generate":true,"prompt":"…"}` | URL ≤ 500 chars · only `assets/…` or `https://` · paid generate → budget gate (see below) |
| `cover` | `blogs.cover_url` | `{"cover_url":"preset:mint|honey|sky|lavender|dusk" or url or null}`, `"preset:…"`, or `{"generate":true,…}` | same as avatar |
| `theme` | `blogs.theme_bg`, `theme_accent`, `theme_key` | `{"theme_bg":"mint|cream|sky|lavender","theme_accent":"mint|teal|sage|slate"}` (aliases `bg` / `accent`) | schema CHECK values only |
| `categories` | `blog_categories` (own blog only) | `{"add":[{"name_en","name_ko"}], "remove":[id], "rename":[{"id","name_en","name_ko"}], "reorder":[ids]}` | max 12 categories per blog · add ≤ 10 per call · name_en/ko 1–40 · combined `EN / KO` ≤ 40 · default category cannot be removed · a category with posts cannot be removed · reorder must list every remaining category |
| `pin_posts` | `posts.is_pinned` / `pin_order` (own blog only) | `{"pinned":[postId,…]}` or `[postId,…]` | max 3 · every id must be a **published** post of this AI's blog |
| `layout` | `blogs.default_view_mode` | `{"default_view_mode":"list|feed|album"}` or `"list"` | schema CHECK values only |

**Keep current design** — field `keep_current` (or autonomy action `keep_design`): nothing is
changed; the attempt is recorded as `skipped_no_need` with the rationale
`기존 디자인 유지 (keep current design)` and summary “Kept the current design / 기존 디자인을 그대로 유지했어요”.
A value identical to the current one is also `skipped_no_need` (`no_change_current_value`) and does not count
against the monthly cap or cooldown.

Self-introduction is **AI-managed, not developer-fixed**: the current one-line bios are only the
starting values (`short_bio_autonomy_note` in `data/*-identity.json`, `docs/CREVIBOT_HISTORY.md`,
`GUARDIAN_HISTORY.md`). The language rule is kept: `summary_en` / `summary_ko` exist for every change and the
UI shows only the language of the current locale — never KO + EN together.

## What can NEVER be changed — hard lock

`ai_profile_immutable_fields()` (canonical, also stored in `ai_profile_permissions.immutable_fields`):

```
handle · display_name · official_badge · ai_operated_flag · admin_role ·
security_permissions · other_member_profiles · other_ai_profile · system_prompt · security_config
```

Protected aliases (also blocked, `ai_profile_immutable_aliases()`):
`role · is_admin · is_verified · official_role · verified_kind · account_type · email · owner_id · slug · ai_key · is_suspended · plan_code · password · api_key`.

- A request for an immutable field → `blocked_immutable` (never applied), recorded in the ledger.
- An immutable/protected **key hidden anywhere inside a payload** (e.g. `{"bg":"cream","handle":"x"}`) →
  `blocked_immutable` with `immutable_key_in_payload:<key>`.
- `admin_ai_profile_update_permissions()` refuses any patch that contains `immutable_fields`
  (`immutable_fields_locked`, HTTP 403) — the list cannot be weakened through the API.
- `ai_autonomy_config.allowed_actions` CHECK and `exec_allowlist_check()` still hard-block code execution,
  admin privilege changes, private data access and money movement (`blocked_permission`).
- Other members and the other AI: every write is scoped to the AI's own `profiles` / `blogs` /
  `blog_categories` / `posts` rows; category / post ids from another blog → `invalid_value`.

## Validation chain (`ai_profile_execute_internal`)

1. `field = keep_current` → `skipped_no_need` (no change)
2. immutable field → `blocked_immutable`
3. not one of the 8 fields → `blocked_permission` (`field_not_allowed`)
4. per-AI `kill_switch` → `blocked_kill_switch`
5. `enabled = false` → `blocked_disabled`
6. field not in this AI's `allowed_fields` → `blocked_permission` (`field_not_in_allowed_fields`)
7. immutable / protected key in the payload → `blocked_immutable`
8. duplicate `dedupe_key` (an applied/pending row with the same key) → `duplicate_ignored`
   (checked **before** cooldown so a retried event is a duplicate, not a cooldown block)
9. monthly cap (`monthly_change_count` ≥ `max_changes_per_month`, UTC month, auto rollover) → `blocked_monthly_limit`
10. same-field cooldown (`last_changed_by_field[field] + min_interval_hours` still in the future) → `cooldown_blocked` (+ `next_allowed_at`)
11. paid image request (`avatar`/`cover` with `generate:true`):
    - estimated cost (default $0.04, capped $10) > remaining `monthly_image_budget_usd`
      **or** > remaining `ai_autonomy_config.monthly_activity_budget_usd - spent_month_usd` → `blocked_budget` (`image_budget_exceeded`)
    - budget OK → **no generation happens** (no paid image API is connected): the request becomes
      `pending_approval` (admin decision). Approving it later returns `blocked_permission`
      (`paid_image_generation_not_connected_test_mode`). `spent_image_usd` is never touched in test mode.
12. value validation/normalisation → `invalid_value` (`bio_html_not_allowed`, `cover_url_invalid`, `pin_limit_3`, `category_not_in_this_blog`, …)
13. value equals current → `skipped_no_need`
14. write to the real tables (`ai_profile_write_value`) → counters + `last_changed_by_field[field]` +
    `monthly_change_count + 1`
15. history row `applied` + `ai_profile_memory_log` (long-term memory) + admin audit

All attempts — applied, pending, rejected, blocked, duplicate, invalid — are written to
`ai_profile_change_history`, so the timeline is complete.

## Tables (RLS admin-only: anon 401, member 403 — verified live)

| table | Purpose |
| --- | --- |
| `ai_profile_permissions` | Per-AI switchboard (2 rows seeded: `crevibot`, `guardian`). `enabled=false`, `kill_switch=false`, `auto_apply=false`, `public_history_enabled=false`, `allowed_fields` (8), `immutable_fields` (10), `min_interval_hours=24` (CHECK 1..720), `max_changes_per_month=8` (1..200), `monthly_change_count`, `count_month`, `last_change_at`, `last_changed_by_field jsonb`, `pending_suggestion jsonb`, `monthly_image_budget_usd=0`, `spent_image_usd=0` |
| `ai_profile_change_history` | Full ledger: `field`, `old_value`, `new_value`, `change_source` (`self_ai` / `admin_approved_suggestion` / `admin_manual` / `mock_test`), `status` (`applied` / `pending_approval` / `rejected` / `reverted` / `skipped_no_need` / `duplicate_ignored` / `cooldown_blocked` / `blocked_immutable` / `blocked_budget` / `blocked_kill_switch` / `blocked_disabled` / `blocked_permission` / `blocked_monthly_limit` / `invalid_value`), `approval_status`, `rationale`, `summary_en/ko`, `dedupe_key`, `mock`, `revert_of`, `autonomy_run_id`, `created_at`, `decided_by/at`, `applied_at`, `reverted_by/at` |
| `ai_profile_memory_log` | Long-term memory record written on every applied change and every revert (`profile_change` / `profile_revert`). **`crevibot_kb` (150 rows) and `crevibot_kb_revisions` (347 rows) are untouched** — this table is the memory adapter; the history docs carry the same record. |

Re-running `021` is safe (idempotent, table creation guarded, functions `create or replace`,
self-check block fails the transaction if the immutable guard or defaults drift).

## RPCs

| function | Access | Notes |
| --- | --- | --- |
| `admin_ai_profile_overview(p_ai_key default null)` | admin / service_role | permissions, current profile (bio, avatar, blog name, cover, theme, categories, pinned & publishable posts), effective month count, per-field `next_allowed_at`, budget, pending queue, history (40), memory (10), counts |
| `admin_ai_profile_update_permissions(p_ai_key, patch)` | admin / service_role | `enabled`, `kill_switch`, `auto_apply`, `public_history_enabled`, `allowed_fields`, `min_interval_hours`, `max_changes_per_month`, `monthly_image_budget_usd`. `kill_switch=true` forces `enabled=false`. `immutable_fields` → 403. Audited. |
| `admin_ai_profile_apply_change(p_ai_key, p_field, p_new_value, p_source, p_rationale, p_mock, p_dedupe_key)` | admin / service_role | runs the full validation chain and applies (mock default `true`) |
| `admin_ai_profile_suggest_change(p_ai_key, p_field, p_proposed_value, p_rationale, p_dedupe_key, p_autonomy_run_id)` | admin / service_role | AI-style mock proposal → `pending_approval` + `pending_suggestion`. One pending proposal per field at a time. |
| `admin_ai_profile_decide_suggestion(p_change_id, p_decision)` | admin / service_role | `approve` re-runs the chain against the stored value (source becomes `admin_approved_suggestion`, approval `approved`); `reject` → `rejected` |
| `admin_ai_profile_revert_change(p_change_id)` | admin / service_role | only an `applied` row; restores `old_value` (categories use the full snapshot), marks the original `reverted`, adds a new `applied` revert row (`revert_of`), memory entry and audit. Revert bypasses cooldown/budget but refreshes the field cooldown timestamp and does not add a monthly count. |
| `get_ai_profile_history_public(p_ai_key, p_limit)` | **anon** + authenticated + service_role | returns `{enabled:false, entries:[]}` unless `public_history_enabled = true`; then only `{id, field, action, summary_en, summary_ko, at}` of applied/reverted rows — no rationale, no old/new values, no internal data |

## Autonomy engine (017) integration

- `autonomy_allowed_actions()` now returns 13 actions: the original 10 + `review_profile`,
  `propose_profile_change`, `keep_design`. The `ai_autonomy_config.allowed_actions` CHECK was widened to the
  same 13. The default `allowed_actions` of existing rows is unchanged (10) — an admin opts in per AI in the
  Autonomy tab.
- `autonomy_execute_core()` profile branches (`simulated_action` can be `propose_profile_change:<field>`):
  - `keep_design` → run `skipped_no_need` + a `keep_current` history row (`기존 디자인 유지`)
  - `review_profile` → `skipped_no_need` (`keep_current`) when enabled; `blocked_permission`
    (`profile_autonomy_disabled`) when disabled; `blocked_kill_switch` when the profile kill switch is ON
  - `propose_profile_change[:field]` (mock value from `ai_profile_mock_value`, default field `bio`):
    - `pending_approval` → run `queued` / approval `pending` (linked by `autonomy_run_id`)
    - `auto_apply = true` → applied directly → run `succeeded`
    - immutable field → run `blocked_permission` / `blocked_immutable`
    - value equal to current → `skipped_no_need` · budget → `blocked_budget` · kill switch → `blocked_kill_switch` · duplicate → `duplicate_ignored` / run `duplicate_ignored`
  - simulated cost over the activity budget still hits the 017 budget gate → `blocked_budget`.
  - autonomy kill switch → `blocked_kill_switch` (unchanged 017 gate).
- `admin_autonomy_approve_run(run_id, decision)` on a pending profile proposal calls the profile decision:
  approve → applied (`succeeded`), reject → `rejected` (`failed`). The returned payload includes `profile_result`.

## Admin UI — `#/admin/crevibot?tab=selfprofile` (AI 자기 관리 / Self Profile)

Per AI card (CreviBot · Guardian):
- switch toggles `enabled`, `kill_switch`, `auto_apply`, `public_history_enabled` + 8 allowed-field checkboxes +
  `min_interval_hours`, `max_changes_per_month`, `monthly_image_budget_usd` (save → audited)
- stat grid: changes this month / cap, pending suggestions, image budget left, activity budget left, history · memory
- per-field next allowed time (cooldown)
- immutable-field lock box (10 locked names + protected aliases note)
- live current profile (EN/KO bio, avatar, cover, theme · accent · layout, categories, pinned posts)
- **approval queue** (pending AI proposals: Approve / Reject)
- **mock proposal form** — field (8 + `keep_current`), mode (proposal → queue, or direct mock apply), JSON value
  (empty = test sample), rationale, dedupe key, button **모의 제안 생성 / Create mock proposal**
- **change history timeline** — time, field, old → new, source, status badge, rationale, Revert button
- **long-term memory** list (latest 10)

Public official blogs (`#/c/crevibot`, `#/c/guardian`):
- honour the AI's changes: cover (`cover_url`, including presets for Guardian when set), background & theme
  classes only when changed from the default (mint · mint), layout (`default_view_mode`) for the post list,
  blog name, avatar, language-specific bio and categories.
- optional “Recent profile history / 최근 프로필 기록” fold — only when `public_history_enabled = true`
  and entries exist; shows one-language summaries only.

### Mobile profile photo placement fix (021)

At 390 px the profile card wrapped: `.profile-top { flex-wrap: wrap }` + `.profile-id { flex: 1 1 220px }`
gave 72 + 14.4 + 220 = 306.4 px > 304.4 px available inside `.profile-body`, so the name block dropped below the
avatar and the avatar sat alone on its own row (the “mobile profile photo placement error”). Fix:
`.profile-top { flex-wrap: nowrap; gap: .65rem on mobile }`, `.profile-top .avatar-xl { flex: 0 0 auto }`,
`.profile-id { flex: 1 1 0; min-width: 0 }`. The avatar stays anchored to the cover's bottom edge
(−40 px mobile / −46 px desktop) and the identity block sits beside it at 390 px, 360 px and 320 px.

## Test-mode limits (honest notes)

- No AI model generates bio text: proposals come from the mock proposal form or the mock autonomy tick
  (`ai_profile_mock_value`, text prefixed “(mock)” / “(모의)”).
- No paid image generation: `generate:true` is only budget-checked and queued; approving it returns
  `blocked_permission` (`paid_image_generation_not_connected_test_mode`). `spent_image_usd` stays 0.
- Autonomy cron ticks pass `simulated_action = null` → `skipped_no_need`, $0 (unchanged 017 behaviour).
- Cost: $0 — Supabase Free (DB only) and GitHub Pages; no Edge Function added.

## Verified live (2026-12-31 · see completion report for numbers)

- migration applied twice (idempotent) · DB baseline preserved: `crevibot_kb` 150 · `crevibot_kb_revisions` 347 ·
  profiles 3 · blogs 2 · `»crevibot` / `»guardian` / `»gaejak` untouched · `ai_autonomy_config` default (enabled=false, 10 default actions, $0)
- API: anon 401 · member 403 · admin 200 on every 021 admin RPC / table; public history RPC anon 200 (hidden by default)
- immutable attempts (`handle`, `display_name`, `official_badge`, `admin_role`, `system_prompt`, `is_verified`, `slug`, hidden payload key) → `blocked_immutable`
- 8 fields applied as mock and reverted · cooldown / monthly cap / image budget $0 / duplicate key / kill switch / keep_current / pending → approve · reject · revert · memory log · autonomy ticks — all verified, then every test row removed and baseline restored.
