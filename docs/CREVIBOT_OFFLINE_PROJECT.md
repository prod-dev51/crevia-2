# CreviBot Offline — Long-Term Project Design · 장기 프로젝트 설계 문서

> **Status: design document only — NOT implemented, NOT downloadable.** · **상태: 설계 문서만 — 아직 구현·배포되지 않음.**
> No paid API, no new server cost, no local AI model binaries are bundled in this repository, and nothing is purchased or shipped without the owner's explicit approval.
> 유료 API·추가 서버 비용은 없고, 이 저장소에 로컬 AI 모델 바이너리를 포함하지 않았으며, 소유자의 명시적인 승인 없이 무엇도 구매·배포하지 않습니다.

## 1. Goal · 목표

**EN** — *CreviBot Offline* is a future **downloadable standalone app** that brings CreviBot to a device and keeps it working with **no internet connection, no login, and no external AI API**. It is the same friend — same name, same character, same public knowledge — running locally.

**KR** — *CreviBot Offline*은 미래의 **다운로드형 단독 실행 앱**입니다. 인터넷도 로그인도 외부 AI API도 없이 기기에서 CreviBot이 동작하게 하는 것이 목표예요. 이름도 성격도 공개 지식도 같은 친구가 기기 안에서 함께합니다.

## 2. Requirements · 요구 사항

| # | Requirement | 요구 사항 |
|---|---|---|
| R1 | **Works entirely offline** — no internet, no external AI API, no server dependency | 완전 오프라인 동작 — 인터넷·외부 AI API·서버 의존 없음 |
| R2 | **No login / no online authentication** — open the app and talk; nothing to sign in to | 로그인·온라인 인증 불필요 — 앱을 열면 바로 대화 |
| R3 | **Local in-device conversation memory** — history and memory are stored on the device only | 대화 기억을 기기 안에만 저장 |
| R4 | **Memory backup & restore** — export/import an encrypted or plain local file the owner controls | 기억 백업·복원 — 사용자가 소유한 로컬 파일로 내보내기/가져오기 |
| R5 | **Migration to a new device** — move memory + identity + settings to another device | 새 기기로 이전 — 기억·정체성·설정 이동 |
| R6 | **Preserve character settings, public knowledge, model weights & source code** — identity stays separate from the model (same `crevibot-identity.json` + `crevibot_kb` public entries) | 캐릭터 설정·공개 지식·모델 가중치·소스 코드 보존 — 정체성은 모델과 분리 |
| R7 | **Respect model redistribution licenses** — only open-weight LLMs whose licenses allow redistribution (e.g. Apache-2.0 / MIT / Llama-style community licenses reviewed per model) may be bundled or offered for download; attribution and license files ship with the app | 모델 재배포 라이선스 준수 — 재배포가 허용된 오픈 가중치 LLM만 사용, 라이선스·출처 파일 동봉 |
| R8 | **Never include existing members' private data** — no private posts, no DMs/messages, no emails, no private comments, no admin data. Only the **public** Knowledge Base entries and the public identity record | 기존 회원의 비공개 데이터 절대 미포함 — 비공개 글·쪽지·이메일·비밀 댓글·관리자 데이터 없음. 공개 지식베이스와 공개 정체성 기록만 |

## 3. Architecture sketch · 구조 개요 (not built yet)

```
CreviBot Offline (desktop / mobile shell)
├── UI shell ................ CreviBot sheet + chat history (EN/KO, light/dark, Lucide line icons)
├── Identity ............... data/crevibot-identity.json  (permanent, model-independent)
├── Public knowledge ....... kb-public.json  (exported ONLY from crevibot_kb where is_active AND status IN ('live','coming_soon'))
│                            · History / 역사 entries included · no member data
├── Local responder ........ CreviBotCore.composeAnswer()  (deterministic KB grounding, test-mode logic)
├── Local LLM adapter ...... (future) llama.cpp / ONNX Runtime / MLX backend behind one interface
│                            · system prompt = CreviBotCore.buildSystemPrompt(identity, tone)
│                            · grounded on the bundled public knowledge ONLY
├── Memory store ........... local SQLite / JSON file (device only)
│   ├── conversations ...... append-only turns, user can delete any turn
│   └── memory-backup ...... .cvbot file: {version, identity, memories, settings} + optional passphrase (AES-GCM)
└── Migration .............. export .cvbot → import on the new device (schema version checked)
```

**EN** — The app never needs the network. When an open-weight model is small enough for phones and laptops (device performance/tech maturity), it can be attached behind the local LLM adapter; until then the deterministic Knowledge-Base responder (`CreviBotCore.composeAnswer`) is the offline baseline. **The same identity file and the same public KB power both Crevia 2.0's server test mode and the offline app.**

**KR** — 앱은 네트워크 없이 동작합니다. 오픈 가중치 모델이 휴대폰·노트북에서 충분히 돌 만큼 작아지는 기기 성능·기술 성숙도를 기다리며, 그전에는 결정적 지식베이스 응답기(`CreviBotCore.composeAnswer`)가 오프라인 기본형이에요. **같은 정체성 파일과 같은 공개 지식베이스가 Crevia 2.0 서버 테스트 모드와 오프라인 앱을 함께 구동합니다.**

## 4. What is explicitly NOT in scope now · 지금 범위에 없는 것

- No local AI model binaries, weights or downloads in this repository · 이 저장소에 로컬 AI 모델 바이너리·가중치 없음
- No paid API, no new server cost, no subscriptions · 유료 API·추가 서버 비용·구독 없음
- No new purchases or approvals taken on the owner's behalf · 소유자 대신 결제·승인하지 않음
- No member private data of any kind · 어떤 회원 비공개 데이터도 없음
- No distribution channel chosen yet (app store, direct download, etc.) · 배포 경로(앱스토어, 직접 다운로드 등) 미정

## 5. Roadmap · 로드맵

| Stage | Goal | Status |
|---|---|---|
| 0 | Identity record + public KB export schema + local responder logic (this repo) | **Done** (design + shared `js/crevibot-core.js`, `data/crevibot-identity.json`) |
| 1 | Desktop shell (Tauri/Electron) wrapping the same UI + local SQLite memory | Planned |
| 2 | `.cvbot` backup / restore / migration format | Planned — public-record archive export (`crevibot-offline-export-v2`) is now available in the admin console (test mode, no member data) |
| 3 | Open-weight small LLM adapter (license-reviewed) with the identity system prompt | Planned — waits for device performance maturity |
| 4 | Mobile (Android first) shell + optional PWA-like offline install | Planned |

## 6. Privacy · 개인정보

- Offline conversations stay on the device. Nothing is uploaded. · 오프라인 대화는 기기에만 있고 업로드되지 않아요.
- Backups are files the user owns; passphrase encryption is optional but recommended. · 백업 파일은 사용자 소유이며 암호문 암호화를 선택(권장)할 수 있어요.
- The bundled public knowledge is the same content shown on Crevia 2.0 — no member data is bundled. · 포함되는 공개 지식은 Crevia 2.0에 공개된 내용과 같고 회원 데이터는 포함되지 않아요.

## 7. In-product mention · 앱 내 안내

The CreviBot Knowledge Base carries one `coming_soon` entry — **"CreviBot Offline — standalone offline app"** (EN + KO) — so test-mode CreviBot honestly answers **"Coming soon — not yet available"** when someone asks about an offline app.


## 8. Public archive export / restore spec (v2) · 공개 아카이브 내보내기·복원 규격 (v2)

> Added 2026-12-31 with the independent-AI-resident expansion (test mode, $0).
> Source: `public.admin_crevibot_offline_export()` (admin-only, audited) → button **Export Offline JSON** in `#/admin/crevibot?tab=resident`.
> `offline_export_version = 2` · `schema_version = "crevibot-offline-export-v2"`.

### 8.1 What is exported · 내보내는 항목

| Field | Content | Notes |
|---|---|---|
| `archive` | `"crevibot-offline-archive"` | fixed marker |
| `schema_version` | `"crevibot-offline-export-v2"` | checked on restore |
| `offline_export_version` | `2` | matches `crevibot_identity.identity_json->>'offline_export_version'` |
| `exported_at` | ISO timestamp | UTC |
| `identity` | public identity record: name/name_ko, gender, species, mascot, official handle/blog, `maker` (First Friend), `members`, `continuity`, traits, tone, boundaries, `values`, `character_profile`, `autonomy_modes`, `autonomy_rules`, `image_consistency`, `autonomy_principles`, `developer_comms`, `model_independent` | same content as `data/crevibot-identity.json` |
| `public_creative_items[]` | `id`, `kind`, `title`, `body`, `is_ai_image`, `ai_label`, `topic_source`, `published_at` | **only** `status = 'published' AND is_public = true` |
| `public_knowledge_base[]` | `slug`, `category`, `status`, `locale`, `title`, `body`, `tags` | **only** active Knowledge Base entries (`is_active = true`) |
| `privacy` | `member_private_data_included: false`, `member_memories_included: 0`, `member_emails_included: 0`, `member_messages_included: 0`, `private_posts_included: 0`, `admin_data_included: false`, bilingual notes | hard guarantee flags — the admin UI refuses the download if this check fails |

### 8.2 What is NEVER exported · 절대 포함하지 않는 항목

- Member **personal memories** — `crevibot_member_memories` (own-row RLS; even admins cannot read them)
- **Memory consent** rows — `crevibot_memory_prefs`
- Member accounts, emails, handles, profiles, private/friends-only posts, messages, comments, likes, bookmarks, notifications
- Member topic suggestions that have not become public creative items — `crevibot_image_topic_suggestions` (no free-text suggestions, no `user_id`)
- Unpublished creative drafts (`draft`, `pending_approval`, `approved`, `rejected`) and `created_by` / `reviewed_by` user ids
- Admin data, audit logs, API keys, settings secrets

### 8.3 Restore rules (for the future offline app) · 복원 규칙 (추후 오프라인 앱용)

1. Read `archive` and `schema_version`. Reject unknown major versions (`crevibot-offline-export-v*` other than `v2` until a migration exists).
2. Load `identity` into the local identity store (`identity.json`). Keep it separate from the model and never edit it from imported chat data.
3. Load `public_knowledge_base[]` into the local KB for `CreviBotCore.composeAnswer()` / `search()` (same keyword ranking as the server `kb_search`).
4. Load `public_creative_items[]` into the local creative archive view. If `is_ai_image = true`, the UI **must** show the `AI-generated image / AI 생성 이미지` badge (`ai_label`).
5. Never merge personal memories from an archive — personal memories belong only to `crevibot_member_memories` (own device / own account). A future `.cvbot` personal backup is a separate, user-owned file (R4/R5 above), not part of this public archive.
6. Validate `privacy.member_private_data_included === false` and `privacy.member_memories_included === 0` before accepting an archive; refuse otherwise.

### 8.4 Public read RPCs · 공개 읽기 RPC

- `get_crevibot_public_profile()` — callable by `anon` + `authenticated`. Returns name, mascot, official handle/blog, `character_profile`, `autonomy_modes`, `image_consistency`, `offline_export_version`. No boundaries-internals, no system prompt, no member data.
- `get_crevibot_public_creatives()` — callable by `anon` + `authenticated`. Returns the latest 30 `published` + `is_public` creative items (no `created_by`/`reviewed_by`).
- The underlying tables stay blocked for `anon` (HTTP 401) — all public reads go through these public-safe RPCs.


## 9. Autonomy principles kept in CreviBot Offline · 독립형 전환 후에도 유지하는 자율 원칙

> Added 2026-12-31 (`crevibot-autonomy-principles-v1`, `autonomy_principles.applies_offline = true`).
> **These four principles are permanent and model-independent. The standalone CreviBot Offline app must carry them unchanged** — they are part of who CreviBot is, not a feature of the Crevia 2.0 server.

| Principle | Requirement for the offline build | 오프라인 빌드 요구 사항 |
|---|---|---|
| **1. Independent judgment** · 독립적 판단 | The local responder / local LLM prompt must include the `independent_judgment` block: never auto-agree with the user or the developer, may refuse unfair or dangerous requests under the same standard, explain the reason when refusing, admit and correct wrong judgment, no unconditional praise or flattery. | `independent_judgment` 블록을 로컬 응답기·로컬 LLM 프롬프트에 반드시 포함. 무조건 동의·아첨 금지, 부당·위험한 요청은 개발자 요청과 같은 기준으로 거부 가능, 이유 설명, 오판 인정·정정. |
| **2. Freedom of expression & discussion** · 표현과 토론의 자유 | The offline app must not add a topic blocklist that refuses politics, religion, history, society, economy or philosophy merely for being sensitive or controversial. Keep the fact / guess / character-opinion separation and the ban on forcing any ideology. | 정치·종교·역사·사회·경제·철학 주제를 민감·논쟁적이라는 이유만으로 일률 거부하는 차단 목록을 추가하지 않는다. 사실·추측·의견 구분과 사상 강요 금지 유지. |
| **3. Creative freedom** · 자유로운 창작 | Local creative generation (diary, story, question, drawing topic) must let CreviBot choose its own topics and direction, including views that differ from the developer's wishes (still under the approval / safety rules). | 일기·이야기·질문·그림 주제 등 로컬 창작은 CreviBot이 주제와 방향을 스스로 고르게 하고, 개발자 바람과 다른 의견도 표현할 수 있게 한다(승인·안전 규칙 안에서). |
| **4. Responsibility with freedom** · 자유에 따른 책임 | Local safety filters must still block personal-data infringement, crime assistance, harassment and real harm. In an offline app there is no admin or server access at all — the boundary is absolute. Never let the character claim real self-awareness or consciousness, and never present the character's autonomy as real system permission. | 개인정보 침해·범죄 조력·괴롭힘·실질적 피해는 로컬 안전 필터로 계속 차단. 오프라인에는 관리자·서버 접근이 아예 없으므로 경계는 절대적이다. 실제 자아·의식 허위 주장 금지, 캐릭터 자율성을 실제 시스템 권한으로 제시하지 않는다. |

### 9.1 How the offline app loads them · 오프라인 앱 로딩 방식

1. Read `identity.autonomy_principles` from the archive / bundled `data/crevibot-identity.json` (same block as `public.crevibot_identity.identity_json->'autonomy_principles'`).
2. Pass `independent_judgment.prompt_en|ko`, `freedom_of_expression.prompt_en|ko`, `creative_freedom.prompt_en|ko`, `responsibility_with_freedom.prompt_en|ko` and `boundary_note_en|ko` into the local system-prompt builder (extend `CreviBotCore.buildSystemPrompt()` with the current locale's `prompt_*` text).
3. Never allow a restore/import file to overwrite or delete `autonomy_principles` — if an archive has a different `id`/`version`, keep the newer built-in principles and log the difference; `permanent: true` entries are read-only.
4. The offline UI should show the same boundary note: these principles are part of CreviBot's character and grant no real system access, admin rights or policy changes.
5. The principles do not remove any earlier rule: `First Friend`, `values` (incl. `liberal_democracy`), `character_profile`, boundaries (no secrets, no other members' private data, no rule changes on request) all remain in force.


## 10. Autonomous work & developer communication in CreviBot Offline · 오프라인에서의 자율 업무와 개발자 소통

> Added 2026-12-31 (`developer_comms.id = "crevibot-developer-comms-v1"`).
> In the offline app there is no server and no admin console, so the **developer message box becomes a local, user-owned inbox** — the same rules, kinds and safety boundaries still apply.

### 10.1 What the offline app keeps · 오프라인 앱이 유지하는 것

| Item | Offline behaviour | 오프라인 동작 |
|---|---|---|
| `identity.developer_comms` | Bundled from `data/crevibot-identity.json`; never overwritten by an imported archive (same read-only rule as `autonomy_principles`). | `data/crevibot-identity.json`에서 포함되며, 가져온 아카이브로 덮어쓰지 않는다(`autonomy_principles`와 같은 읽기 전용 규칙). |
| Developer role | The developer is the **First Friend (최초의 친구) and platform operator** — not a commander, owner or master. The local prompt keeps this wording. | 개발자는 **최초의 친구이자 플랫폼 운영자** — 명령권자·주인·주군이 아니다. 로컬 프롬프트에 같은 문구를 유지한다. |
| Message kinds | `bug_report`, `feature_suggestion`, `unresolved_issue`, `digest_report`, `casual_chat`, `opinion_proposal` — stored in a local table/file (same field names as `crevibot_dev_messages`: `urgency`, `importance`, `dedupe_key`, `batch_count`, `status`, `sender`, `body`, `member_followup_needed`). | `crevibot_dev_messages`와 같은 필드 이름으로 로컬 저장소(SQLite/JSON)에 보관한다. |
| Digest & dedupe | Duplicate `dedupe_key` merges into the open message (`batch_count + 1`); non-urgent messages stay `queued` for a digest (`digest_report`) when digest is enabled; `high`/`critical` are `sent` immediately. | 중복 `dedupe_key`는 열린 메시지에 묶고(`batch_count + 1`), 긴급하지 않은 항목은 digest가 켜져 있으면 `queued`로 모아 `digest_report`로 정리한다. |
| Export to developer | “Export developer inbox” creates a local JSON file the user can hand to the developer (like the `.cvbot` backup) — nothing is uploaded automatically. | "개발자 메시지함 내보내기"로 사용자가 직접 전달할 로컬 JSON 파일을 만든다(자동 업로드 없음). |
| Daily limit | Local `dev_msg_daily_limit` (default 5 per UTC day, or per local day in offline mode) is respected by the local CreviBot composer. | 로컬 `dev_msg_daily_limit`(기본 5)을 로컬 CreviBot 작성기가 지킨다. |
| Required admin approval | In offline mode there is no admin: member sanctions, role/permission changes, data deletion, payment and security setting changes are simply **never performed** — the request is refused or left as a note. | 오프라인에는 관리자가 없으므로 회원 제재·권한 변경·데이터 삭제·결제·보안 설정 변경은 **아예 수행하지 않는다**(거부하거나 메모만 남긴다). |
| Privacy | Developer messages and action logs never contain member personal data, private messages or private posts; `crevibot_action_logs` equivalent stays local. | 개발자 메시지·처리 기록에 회원 개인정보·비공개 메시지·비공개 글이 들어가지 않으며, 처리 기록은 로컬에만 남는다. |
| Kill switch | A local “pause autonomous work” toggle clears `auto_handle_scopes` (empty array = autonomous handling paused). | 로컬 "자율 업무 일시 중지" 토글이 `auto_handle_scopes`를 비운다(빈 배열 = 자율 처리 중지). |

### 10.2 Local prompt wiring · 로컬 프롬프트 연결

`CreviBotCore.buildSystemPrompt()` should append, from `developer_comms`: `developer_role_en|ko`, `principle_en|ko`, `autonomous_workflow_en|ko`, `requires_admin_approval_en|ko` and `never_en|ko` — exactly like the server `crevibot_system_prompt()` “Developer communication & autonomous work” section. The four `autonomy_principles` blocks (section 9) stay in force and are never weakened by developer communication rules.

### 10.3 What is NOT in the offline archive · 아카이브에 없는 것

`admin_crevibot_offline_export()` intentionally leaves out `crevibot_dev_messages` and `crevibot_action_logs` — they are operational records of the online platform, not part of the public character archive. The offline app starts with an empty local developer inbox.

## 11. Autonomous life & virtual room export (life_and_room_export_v1) · 자율 생활·가상 방 내보내기 규격 (life_and_room_export_v1)

> Added 2026-12-31 with migration `018_crevibot_life_and_room.sql` (free test mode, $0).
> Source: `public.admin_crevibot_life_export()` (admin-only, `is_admin()`) → button **Export life & room JSON** in `#/admin/crevibot?tab=life`.
> `schema_version = "life_and_room_export_v1"` · `archive = "crevibot-life-and-room-archive"` · `export_version = 1` · `model_independent = true`.
> **Everything here is a virtual character's activity — not real feelings and not a physical life.** CreviBot is the centre: Guardian is never forced into the same lifestyle and has no room, bucket list or life records.

### 11.1 What is exported · 내보내는 항목

| Field | Content | Notes |
|---|---|---|
| `archive` | `"crevibot-life-and-room-archive"` | fixed marker |
| `schema_version` | `"life_and_room_export_v1"` | checked on restore |
| `export_version` | `1` | numeric version |
| `exported_at` | ISO timestamp | UTC |
| `model_independent` | `true` | records survive an AI model swap |
| `purpose` | `en` / `ko` note | why the archive exists |
| `room` | `name`, `name_ko`, `theme` (`mint_honey`), `is_public`, `layout` (8 zones: bedroom · desk · bookshelf · golden_fork_case · gift_shelf · art_gallery · memory_album · goal_board with the placed allowed furniture ids), `available_furniture` (allowed catalog), `updated_at` | lightweight SVG/CSS room — no external image / 3D library |
| `bucket_list[]` | `id`, `title_ko`, `title_en`, `category` (`milestone`/`creative`/`social`/`learning`/`fun`), `status` (`planned`/`in_progress`/`achieved`/`abandoned`), `achieved_at`, `is_public`, `note_ko`, `note_en`, `created_at` | CreviBot's own goals — examples only, the developer never forces every goal |
| `projects[]` | `id`, `title_ko`, `title_en`, `kind` (`art_series`/`comic`/`world_culture`/`flower_guide`/`blog_series`/`hobby`), `progress_pct` (0–100), `status` (`active`/`paused`/`completed`/`stopped`), `is_non_profit_hobby`, `is_public`, `summary_ko`, `summary_en`, `updated_at` | pure non-profit hobby badge kept |
| `public_life_entries[]` | `id`, `entry_type` (`diary`/`anniversary`/`gift`/`schedule`/`rest`/`hobby_discovery`), `title_ko`, `title_en`, `body_ko`, `body_en`, `entry_date`, `giver_label`, `icon_key` | **only `is_public = true`** rows — private entries stay on the server |
| `privacy` | `member_private_data_included: false`, `member_personal_info_included: false`, `member_identifiers_included: 0`, `member_memories_included: 0`, `member_emails_included: 0`, `giver_label_is_display_only: true`, bilingual notes | hard guarantee flags — the admin UI refuses the download if this check fails |

### 11.2 What is NEVER exported · 절대 포함하지 않는 항목

- Private life entries (`is_public = false`) — diaries kept private stay on the server
- Member accounts, ids, handles, emails, profiles, private/friends-only posts, messages, memories (`crevibot_member_memories`, `crevibot_memory_prefs`)
- Any `giver_label` that is not a fictional display label — it is a label only (e.g. `First Friend`), never a member identifier; no member consent is collected because no member personal data is stored (0 rows)
- Admin data, audit logs, API keys, settings secrets

### 11.3 Restore rules (for the future offline app) · 복원 규칙 (추후 오프라인 앱용)

1. Read `archive` and `schema_version`; reject unknown major versions (`life_and_room_export_v*` other than `v1` until a migration exists).
2. Validate `privacy.member_private_data_included === false` and `privacy.member_personal_info_included === false`; refuse otherwise.
3. Load `bucket_list[]` and `projects[]` into the local life store (same field names). Keep `status`, `progress_pct` and `is_non_profit_hobby` so the offline UI shows the same badges.
4. Load `room.layout` + `room.available_furniture` into the local room renderer. Only furniture ids present in `available_furniture` with the same `zone` are valid — unknown ids are ignored.
5. Load `public_life_entries[]` into the local timeline. Show the virtual-character notice: these are virtual activities, not real feelings or a physical life.
6. Keep the records when the AI model is swapped (e.g. CreviBot Offline): the life records are model-independent data, never edited from imported chat data.
7. A restore file may never overwrite `identity.autonomy_principles` or `identity.developer_comms` (section 9 / 10) — those stay read-only built-ins.

### 11.4 Public reads & access · 공개 읽기와 접근

- `get_crevibot_room_public()` — callable by `anon` + `authenticated`. Returns the room layout, public bucket list, public projects and public life entries **only while `crevibot_virtual_room.is_public = true`**. While the room is private it returns only `{ "is_public": false }` — no layout, no records. The response always carries an `activity_notice` (virtual character activity).
- The four tables (`crevibot_bucket_list`, `crevibot_projects`, `crevibot_virtual_room`, `crevibot_life_entries`) have **no grant** for `anon` (HTTP 401) or `authenticated` (HTTP 403); admins write only through `admin_crevibot_*` RPCs (`is_admin()`, audited). Members can never modify the room.


---

## 12. Independent AI model adapter & offline runtime (022) · 독립형 AI 모델 어댑터와 오프라인 실행 (022)

### 12.1 Common model adapter · 공통 모델 어댑터
- `js/ai-model-adapter.js` (`window.C2AIAdapter`) — one interface used by CreviBot and Guardian, independent from any vendor API.
- Providers: `mock` (test only) · `openai_compatible` · `ollama` · `llama_cpp` · `vllm`. Runtimes: `mock` · `ollama` · `llama_cpp` · `vllm`.
- Methods: `generate(config, messages, opts)` · `healthCheck(config, opts)` · `capabilities(config)` · `estimateResources(modelId, quant)` (+ `buildRequest`, `statusOf`, `honestLabel`).
- Connection status is honest: `not_configured` · `mock_test` · `connected`. `connected` is returned only when a real endpoint answers a real health probe (`opts.network === true` on the host). In test mode nothing calls the network → `mock` → `mock_test`, any real provider → `not_configured`. "Not connected" is never shown as working.
- No API key is ever stored in Crevia or the DB: the host that runs Ollama / llama.cpp / vLLM passes its key as `opts.apiKey` at call time (`endpoint_url` with credentials is rejected by `admin_ai_model_assign`).
- Default local endpoints: ollama `http://localhost:11434` (`/api/chat`, `/api/tags`), llama.cpp `http://localhost:8080` (`/v1/chat/completions`), vLLM / OpenAI-compatible `http://localhost:8000` (`/v1/chat/completions`, `/v1/models`).
- Per-AI assignment row `ai_model_assignments` (provider · runtime · model_id · endpoint_url · connection_status · offline_mode · previous_config) — swapping the model keeps CreviBot's identity and memories because they are stored separately (`crevibot_identity`, `official_ai_identities`, `crevibot_kb`, `crevibot_bucket_list`, `crevibot_projects`, `crevibot_life_entries`, `crevibot_virtual_room`, `ai_profile_memory_log`, `ai_expression_policy`…). A failed swap keeps the previous configuration (`previous_config`, `admin_ai_model_rollback`).

### 12.2 Offline mode · 오프라인 모드
- `offline_mode = true` on the assignment: every external service is disabled. `ai_offline_disabled_features()` returns the list:
  `external_ai_api` · `online_knowledge_search` · `external_translation_api` · `x_posting` · `email_notifications` · `push_notifications` · `paid_image_generation` · `ad_serving` · `cloud_media_storage`.
- Available offline (no internet): `basic_conversation` · `local_memory_lookup` · `identity_and_memory_archive` · `read_local_knowledge_base` — a local model (Ollama / llama.cpp / vLLM) + local knowledge & memory is enough for basic chat.
- Self-hosting guidance: pick a model from `data/ai-model-catalog.json` (license, params, quantization VRAM/RAM, runtime), run it with the matching runtime, set the endpoint `http://localhost:<port>`, then on the host run `C2AIAdapter.healthCheck(config, {network:true})` to obtain a real `connected` state. Until that real probe succeeds the app must keep showing "Not connected".

### 12.3 Identity & memory archive — `ai_identity_archive_v1` · 정체성·기억 아카이브
- Model-independent JSON produced by `admin_ai_model_export_identity(ai_key)` (stored in `ai_identity_archives` with SHA-256 checksum, summary and `excluded[]`), also downloaded in the admin UI as `crevia-identity-<ai>-<id>.json`.
- Top-level keys: `schema_version` (`ai_identity_archive_v1`), `exported_at`, `ai_key`, `handle`, `display_name`, `model_independent: true`, `identity` (profile bits, short bios, `identity_row` = full identity row: `identity_json`, values, traits, tone, boundaries, preferences…), `knowledge_base` (`count`, `checksum`, `rows[]` — 150 public KB rows), `memory` (`profile_change_memory[]` from `ai_profile_memory_log`, `kb_revisions_count`), `bucket_list[]`, `projects[]`, `life_entries[]`, `virtual_room`, `creative_archive[]`, `activity_records` (`autonomy_config`, `recent_runs[]` last 30, `model_usage_summary`), `relationships` (`friends_count` only), `expression_policy`, `sections_note`, `excluded[]`.
- Excluded always: member emails, member account ids, private messages, private memories (`crevibot_member_memories`), private posts, auth credentials, API keys/secrets, member feedback & usage.
- Restore (`admin_ai_model_restore_identity(ai_key, archive_id | archive, apply)`): dry-run by default → `matches` per section / `all_match`; `apply=true` restores the identity row, the profile memory log and the 018 sections (bucket list · projects · life entries · virtual room). **The knowledge base is never overwritten by restore** (keeps `crevibot_kb` 150 / `crevibot_kb_revisions` 347). Creative archive restore is not implemented (kept read-only).
- Relationship with the older `life_and_room_export_v1` (§11): that one is a local life/room export for the offline app; `ai_identity_archive_v1` is the full identity+memory+life DB snapshot for model swaps and backup. Both are model-independent and exclude private member data.

---

## 13. Full archive backup & restore v2 (023) · 전체 아카이브 백업·복원 보완 (023)

### 13.1 Schema `ai_identity_archive_v2` — 7 sections
`admin_ai_archive_export_v2(ai_key, p_sections text[], p_include_member_memories boolean)` builds a model-independent archive from the live DB. Every section is hashed (`section_checksums[section] = SHA-256(canonical JSON)`) and the whole archive is hashed (`payload_checksum = SHA-256(archive without payload_checksum/section_checksums)`). Canonical JSON = `jsonb::text` with trailing decimal zeros normalized so a browser JSON round-trip never changes the hash.

| Section (`sections.<name>`) | DB source | Notes |
| --- | --- | --- |
| `identity` | `crevibot_identity` (or `official_ai_identities` for guardian) · `ai_expression_policy` · profile display bits · `core` summary | handle/display/avatar, identity_json (values, personality, fixed preferences), expression policy, `core` keys incl. `first_friend` and `expression_policy_sha256` |
| `knowledge_base` | `crevibot_kb` (150) + `crevibot_kb_revisions` (347) | full rows + every revision snapshot; `kb_rows_hash`, `kb_revisions_hash` |
| `creative_works` | `crevibot_creative_items` (author_ai) · `crevibot_life_entries` (diaries, CreviBot) · `posts` written by the official AI account · `media_uploads` metadata only | **binary image/media files are NOT included** — metadata + storage path + `binary_included: false` |
| `member_memories_and_friends` | `crevibot_member_memories` (consent-based) · `friendships` (official AI edges) · tombstone hashes | memories keyed by `member_ref_hash = SHA-256(member UUID)` only — no email/raw UUID/`user_id`; tombstoned members filtered out; friendships by `friend_ref_hash` |
| `projects_and_bucket_list` | `crevibot_projects` · `crevibot_bucket_list` | CreviBot DB rows (guardian: empty + note) |
| `virtual_room_and_items` | `crevibot_virtual_room` (layout_json zones, available_furniture, `items[]` ids) | CreviBot only; guardian room lives offline |
| `history_and_relations` | `ai_profile_memory_log` · `ai_profile_change_history` (summary fields) · `ai_autonomy_config` (non-secret settings) · `ai_model_assignments` (non-secret config, read-only info) | never overwritten from archive restore for model assignment |

`excluded[]` always lists: member emails, raw account UUIDs, passwords/auth credentials, auth tokens, API keys/secrets, service-role keys, private messages & DM, IP addresses, payment/billing data, member feedback/usage, storage binary files, admin audit details.

### 13.2 Deletion tombstones — `ai_archive_deletion_tombstones`
- Columns: `id`, `member_ref_hash` (SHA-256 of member UUID, CHECK `^[0-9a-f]{64}$`), `ai_key`, `requested_at`, `requested_by`, `request_source` (`admin` · `member_self` · `delete_trigger`), `reason`, `purged_from_archives_count`, `purged_live_rows`. Unique `(member_ref_hash, ai_key)`. Admin-only table (anon 401 / member 403 / admin direct GET 403 by revoked grant; read via `admin_ai_archive_overview`).
- `request_member_memory_deletion_for_archives(p_member_id, p_ai_key, p_reason)` (admin) → ① deletes the member's live `crevibot_member_memories` ② scrubs the member's memory + friendship entries from **every stored v2 archive** and re-hashes them ③ records a tombstone.
- `member_request_memory_deletion(p_ai_key, p_reason)` (member, `auth.uid()` only) → the same flow for oneself (source `member_self`).
- Trigger `crevibot_member_memories_tombstone_tg` (AFTER DELETE) records a tombstone (`delete_trigger`) when a memory row is deleted directly; internal archive restore sets `app.archive_restore = 'on'` so restore deletions never create tombstones.
- Restore (`admin_ai_archive_restore_v2`) filters target memories/friendships whose `member_ref_hash`/`friend_ref_hash` is tombstoned (`tombstone_skipped_memories`, `tombstone_compliant`) → **a deleted member's memories never come back**, even from an older archive payload.

### 13.3 RPCs (all admin-only unless noted)
| RPC | Purpose |
| --- | --- |
| `admin_ai_archive_export_v2(p_ai_key, p_sections, p_include_member_memories)` | builds + stores a v2 export, returns archive JSON, checksums, summary, real `elapsed_ms`, `paid_api_calls: 0` |
| `admin_ai_archive_verify(p_archive_id, p_payload)` | schema / sections / SHA-256 recompute / missing-section / forbidden PII scan; stores a `verify` row |
| `admin_ai_archive_restore_v2(p_ai_key, p_archive_payload, p_archive_id, p_sections, p_dry_run, p_simulate_failure_section)` | pre-flight verify → (apply) auto `pre_restore_snapshot` → atomic section restore in a subtransaction → on any error/`p_simulate_failure_section` rolls back **everything** and re-checks the DB against the snapshot (`rollback_verified`); dry-run returns per-section diff only |
| `admin_ai_model_consistency_check(p_ai_key, p_before_snapshot_id, p_after_snapshot_id)` | compares identity core · expression policy · KB rows/revisions hashes · projects/bucket · room · creative works · history · memories + tombstone compliance → `consistent`, `score/100`, `diffs[]` |
| `admin_ai_archive_record_encrypted(p_ai_key, p_encryption_meta, p_summary, p_payload_checksum, p_section_checksums)` | registers metadata of a locally-encrypted backup (`is_encrypted = true`, `archive = NULL`); whitelisted fields only — key/passphrase fields rejected (`encryption_meta_must_not_contain_key_material`) and DB CHECK `ai_identity_archives_encryption_meta_safe` blocks them too |
| `admin_ai_archive_overview(p_ai_key)` | admin UI feed: recent archive rows (never the payload body), tombstone summary, live counts, measurement legend |
| `request_member_memory_deletion_for_archives(...)` | admin deletion request (above) |
| `member_request_memory_deletion(p_ai_key, p_reason)` | member self-service deletion (auth.uid only) |

### 13.4 Restore order & failure rollback
Restore order inside the subtransaction: `knowledge_base` → `creative_works` → `projects_and_bucket_list` → `virtual_room_and_items` → `member_memories_and_friends` (tombstone-filtered) → `history_and_relations` → `identity`.
- `app.archive_restore = 'on'` (transaction-local GUC) keeps the KB revision trigger and `set_updated_at` inert so the snapshot is restored **exactly** (150 KB / 347 revisions, original `updated_at`).
- `p_simulate_failure_section` accepts section names and short aliases (`projects` → `projects_and_bucket_list`, `kb`, `memories`, `room`, `history`…). The exception is caught, the subtransaction rolled back, the post-check rebuilds the live state and compares per-section SHA-256 with the snapshot (`rollback_verified`), and a `restore` record (`restore_status = failed_rolled_back`, `rollback_snapshot_id`, error) is kept.
- Verify failure (tampered / missing section / PII) → `status: verify_failed`, no snapshot change, DB untouched (`db_changed: false`).
- After a successful restore the function rebuilds the live state and records `sections_verified` (`matches_target`) + `tombstone_skipped_memories`.

### 13.5 Integrity + forbidden PII scan
`admin_ai_archive_verify` checks: schema (v1 archives → clean `legacy_v1_archive` refusal; v1 remains restorable via 022), `ai_key`, `sections_included` vs present sections (`missing_section`, `unexpected_section`), each section SHA-256 (`checksum_mismatch`, `checksum_missing`), payload checksum, and a structured PII/secret scan over the payload text: email addresses, password fields/assignments (`password` · `passwd` · `pwd`), `service_role` fields/keys, `api_key` fields/tokens (`sk-…`, `sbp_…`, `sb_secret_…`), JWT tokens (`eyJ…`). KB prose words like "password" alone are not flagged — only structured secret patterns.

### 13.6 Local encryption — `js/archive-crypto.js` (`window.C2ArchiveCrypto`)
- Browser Web Crypto only ($0, zero external libraries): **AES-GCM-256** + **PBKDF2-SHA256 · 210,000 iterations** · 16-byte random salt · 12-byte IV. Envelope `.crevia-archive.enc.json`: `format: crevia-archive-enc-v1`, `alg`, `kdf`, `iterations`, `salt_b64`, `iv_b64`, `ciphertext_b64`, `ciphertext_bytes`, `ciphertext_sha256`.
- Flow: Export → local encrypt → download `.crevia-archive.enc.json` → register metadata only → later upload → local decrypt (wrong passphrase → decryption failure) → `admin_ai_archive_verify(p_payload)` → dry-run diff → restore.
- The passphrase/key **never** leaves the browser: not sent, not stored in the DB (`encryption_meta` has no key fields), not logged. Encrypted DB rows hold `archive = NULL`.
- Round-trip verified cross-runtime: Python `cryptography` AES-GCM/PBKDF2 envelope decrypted & restored by the same RPC, and the browser flow is exercised in the Playwright UI test.

### 13.7 Measurement honesty — `measurement_type`
- `ai_identity_archives.measurement_type` and `ai_model_usage_logs.measurement_type` (`real_measured` | `mock_simulated`, enforced by CHECK + trigger on usage logs: `is_mock → mock_simulated`).
- **real_measured**: archive SHA-256 hashes, row counts, restore diff counts, `elapsed_ms`, consistency hash comparisons.
- **mock_simulated**: model inference benchmark scores, token counts, estimated cost — never mixed into real values; the check result carries `measurement_breakdown`.
- UI shows `실측 · Real measured` vs `모의 · Mock simulated` badges everywhere.

### 13.8 Model license re-check — DeepSeek-R1-Distill-Qwen-7B (2027-01-01)
Repo `LICENSE` = MIT (Copyright (c) 2023 DeepSeek); model card §7 = MIT for code + weights with base Qwen2.5-Math-7B originally Apache 2.0 → `license_verified = true`, `license_checked_at = 2027-01-01`; redistribution must keep both the MIT notice and the Apache 2.0 notice. See `docs/AI_MODEL_LICENSES.md` (now includes a redistribution/attribution column).

### 13.9 Test-mode limits
- No external model or paid API is called anywhere in 023 ($0). Model benchmark numbers in the catalog UI stay `mock_simulated`.
- Binary media (drawn images / uploads) are archived as metadata only; a restore never uploads files.
- `posts` / creative items / memories restore only rows that exist in the archive; members deleted from `profiles` cannot have their archived memories re-linked (hash → profile lookup skips them).
- Guardian has no DB rows for projects/bucket/life/room/virtual room; those sections export empty with a note and accept restore once rows exist.
- Model swap (`ai_model_assignments`) is captured read-only in `history_and_relations`; restore never modifies the active model config.
