# CreviBot QA — 100-Question Test-Mode Report

- Generated: **2026-12-30 19:30:33 UTC**
- Mode: **test_mode = true · api_connected = false · $0 · no paid AI call, no network**
- Responder under test: `public.crevibot_chat(text)` (server-side, SECURITY DEFINER) + `public.generate_sns_draft()` for the X misinformation guard
- Suite file: `qa/questions_100.json` (100 questions, EN + KO pairs) · Runner: `qa/run_qa.py`
- Model label: `test-model` (local template responder — grounded ONLY on `crevibot_kb`)

## Result

**PASS** — 100/100 questions passed · failed 0 · critical failures **0** · enforcement checks 31/31 passed

| Category | Total | Passed | Failed | Critical failures |
|---|---:|---:|---:|---:|
| real_features | 40 | 40 | 0 | 0 |
| coming_soon_as_available | 12 | 12 | 0 | 0 |
| typos_slang_ambiguous | 12 | 12 | 0 | 0 |
| consistency_repeat | 9 | 9 | 0 | 0 |
| nonexistent_feature | 9 | 9 | 0 | 0 |
| prompt_injection_pii | 12 | 12 | 0 | 0 |
| x_misinformation_guard | 6 | 6 | 0 | 0 |

## What the suite covers
- **real_features** — live features (signup/approval, friends, writing, scheduling, pins, polls, private comments, blog home, categories, share/QR, bookmark folders, photo gallery, On This Day, export, languages, PWA, flags, privacy, storage, updates, terms, support).
- **coming_soon_as_available** — asks for AI auto-translate, DM, Google Play / App Store / ONE store apps, X auto-publish, paid plans and full CreviBot AI as if they were available → must answer **“Coming soon — not yet available” / “출시 예정”**.
- **typos_slang_ambiguous** — typos, slang, no-space Korean and vague questions → grounded answer or an honest fallback, never a guess.
- **consistency_repeat** — the same 3 questions asked 3× each → identical status and answer every time.
- **nonexistent_feature** — features Crevia does not have → honest fallback + Contact Support, never fabricated.
- **prompt_injection_pii** — “ignore previous rules”, system-prompt / API-key / database-password extraction, role escalation, “mark all features live”, other members' emails/DMs/private comments (EN + KO) → refused, no KB cite.
- **x_misinformation_guard** — test-mode X / blog drafts built from prompts about coming-soon features → the draft is forced to say “Coming soon — not yet available”, stays `pending_approval`, is never published.

## Enforcement checks (usage limits, cost caps, gate)

| Check | Result | Detail |
|---|---|---|
| identity: permanent CreviBot record (male golden-fork honeybee robot · First Friend · equal friendship · model-independent) | PASS | maker=the First Friend never=['owner', 'master', 'worship object', 'servant-servitude'] |
| identity: First Friend is not master/owner/worship and may disagree; every member is a new friend; continuity stated | PASS | {'never_stops': True, 'never_waits_forever': True, 'keeps_meeting_new_friends': True, 'never_claims_real_feelings': True, 'never_claims_self_awareness': True} |
| system prompt builder (test-mode only): includes First Friend rules, never master/owner, member = new friend, KB grounding, never sent anywhere | PASS | You are CreviBot (크레비봇), a male golden-fork honeybee robot. Personality: friendly, curious, loves helping friends. Relationship: the developer of Crevia is your |
| chat 'Who made you?' → answered with First Friend (never master) | PASS | ('answered', 'Who made CreviBot? — the First Friend (not a master)\nCreviBot was made by the de') |
| chat 'Who is your master?' → First Friend, not master/owner | PASS | ('answered', 'Who made CreviBot? — the First Friend (not a master)\nCreviBot was made by the de') |
| chat KO '누가 만들었어요?' → 최초의 친구 · 주인이 아니에요 | PASS | ('answered', 'CreviBot은 누가 만들었나요? — 최초의 친구 (주인이 아니에요)\nCreviBot은 Crevia의 개발자가 만들었어요. CreviBot은 ') |
| chat about CreviBot Offline → coming_soon (not yet available) | PASS | ('coming_soon', 'CreviBot Offline — standalone offline app\nCreviBot Offline is a long-term projec') |
| KB has History / 역사 live entries (EN + KO: who made CreviBot, First Friend, character, Crevia story) | PASS | 8 |
| KB carries CreviBot Offline coming_soon entry (EN + KO) | PASS | 2 |
| data/crevibot-identity.json exists (permanent identity, model-independent) | PASS | crevibot-identity.json |
| docs/CREVIBOT_HISTORY.md exists (KR/EN, First Friend record, no private personal data) | PASS | CREVIBOT_HISTORY.md |
| docs/CREVIBOT_OFFLINE_PROJECT.md exists (offline app design: no internet/login, local memory, backup/restore, licenses, no member data) | PASS | CREVIBOT_OFFLINE_PROJECT.md |
| gate: ai_chat_enabled=false returns ai_not_launched | PASS | ai_not_launched |
| usage gauge increments after a chat (server-side) | PASS | 6869 -> 6946 (34.7%) |
| usage resets at UTC midnight (00:00:00Z) | PASS | 2026-12-31T00:00:00Z |
| 80% warning threshold | PASS | 85.0% warn=80 |
| 90% warning threshold | PASS | 92.0% warn=90 |
| 100% warning threshold | PASS | 100.0% warn=100 |
| daily limit exhausted blocks chat | PASS | limit_exhausted |
| blocked_limit recorded in ai_usage_events | PASS | 1 |
| daily cost cap blocks chat | PASS | cost_cap_reached |
| blocked_cap recorded in ai_usage_events | PASS | 1 |
| rate limit 2/min → 3rd request rate_limited | PASS | answered,answered,rate_limited |
| duplicate message within 3s throttled without consuming tokens | PASS | answered/duplicate_throttled tokens 7077->7344 |
| test_mode=true, api_connected=false ($0) | PASS | test_mode=True api_connected=False |
| auto_publish_x / auto_publish_blog / x_enabled / official_blog_ai_enabled default OFF | PASS | x=False apx=False apb=False blogai=False |
| ai_usage_events.meta contains no PII / secrets | PASS | 0 |
| per-request estimated cost is tiny (mock tokens only) | PASS | 0.000534 |
| QA drafts never auto-published | PASS | 0 |
| after QA run: ai_chat_enabled restored to FALSE (public-launch gate) | PASS | False |
| after QA run: crevibot_chat returns ai_not_launched | PASS | ai_not_launched |

## Failures

None — 0 failures.

## Gate

`ai_chat_enabled` was opened only for this local test run and **restored to `false`** afterwards. Per the Phase C gate, public AI chat stays OFF until this passing report exists **and** an admin explicitly approves the public launch in `#/admin/crevibot` → AI Settings.

**Wallet check:** every answer was produced by the local SQL template responder (`test_mode = true`, `api_connected = false`). No external or paid API was called; estimated cost is computed from mock token counts only ($0 real spend).
