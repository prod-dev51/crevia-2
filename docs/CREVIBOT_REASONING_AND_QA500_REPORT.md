# CreviBot Reasoning Engine & QA-500+ Report (test mode · $0)

생성일: 2026-12-31 (KST) · 대상: Crevia 2.0 (`prod-dev51/crevia-2`, Supabase `aroxciycxjiqyzdgbndr`)
모드: **test_mode = true · 유료 AI/검색 API 미연결 · 외부 요청 0 · 비용 $0**

> **정직 보고 요약** — 목표 98%에 **도달하지 못했습니다.** 실제 측정값은
> **Baseline(단순 KB 검색) 490/674 = 72.70% → Reasoning Engine 652/674 = 96.74%** (+24.04%p)입니다.
> 남은 실패 22건 중 **21건이 "없는 기능(환각 유도)" 질문**이며, 이 유형은 **Baseline(18/30)보다 엔진(9/30)이 더 나쁩니다** (아래 §7 한계 참고).

## English summary

- Added migration `supabase/013_crevibot_reasoning_and_kb.sql` (idempotent, applied twice with no change on the 2nd run): `crevibot_kb.lifecycle_status` (`live | coming_soon | deprecated | historical`) and `source_ref`, 25 new EN/KO KB pairs (50 rows) across every requested topic, corrections for changed/deprecated facts (Crevia Plus discontinued → free + ads, ❌ check mark → mint `Official`, `@` → `»`, `DM/쪽지` → `Messages`), `platform_settings.oauth_configured`, `crevibot_identity.reasoning_engine`, a Reasoning Engine section in `crevibot_system_prompt()`, admin-only `crevibot_reasoning_logs`, and two public read-only RPCs (`get_crevibot_public_kb`, `get_crevibot_public_status`). KB rows 92 → **142** (71 EN / 71 KO); the `crevibot_kb_revisions` history was **preserved and only appended** (101 → 339 rows, nothing deleted).
- Implemented `js/crevibot-reasoning.js` (`CreviBotReasoning`, `crevibot-reasoning-v1`, pure browser JS, zero deps, no network, no `eval`): adaptive complexity/risk analysis, sub-question splitting, false-premise checks, conversation-history follow-ups, deterministic tools (`kb_search_tool` with an IDF-weighted EN/KO ranker, `math_calc_tool` recursive-descent parser, `datetime_tool`, `unit_convert_tool`, `system_status_tool`, `error_diagnose_tool`, `public_info_tool` honest stub), `verifyAnswer` with bounded retries (max 2), provider-agnostic `ModelRouter` slots (all test-mode stubs, connected:false, cost $0), LRU+TTL cache (public answers only — private/high-risk/history questions are never cached), cost/time caps, dev-message queue hook (local only), admin-approval flag.
- Built the QA-500+ suite: `qa/questions_500.json` (**674 questions**, EN 343 / KO 331, 20 categories), `qa/gen_questions_500.py`, `qa/run_qa_500.py` (headless Chromium, real `crevibot-core.js` vs `crevibot-reasoning.js`), `qa/kb_snapshot_013.json`, `qa/last_report_500.json`.
- **Result: Baseline 490/674 (72.70%) vs Reasoning Engine 652/674 (96.74%)**; tools used 58/58 expected (100%); verified 673/674 (99.85%); avg answer time 0.30 ms vs 0.30 ms (p95 0.6 vs 0.5 ms) (in-browser, KB-only, $0); external requests 0; cost $0.
- **Weakness, stated plainly:** hallucination-resistance ("features that don't exist") is worse than the baseline — engine 9/30 vs baseline 18/30 — because the relaxed retry + synonym expansion finds loosely-related KB entries. Remaining 1 failure is a ranking miss (account-settings ranked above privacy for "설정에서 계정을 삭제할 수 있어?"). Detailed in §7 with next steps.
- UI: `crevibot.js` Support (test mode) responses now run through the Reasoning Engine when it returns a verified answer (server test-mode answer remains the fallback) and show a `CreviBot Reasoning Engine` chip, complexity/tools/premise-verification badges, and dated source chips. `sw.js` cache bumped `v7 → v8`.

---

## 1. 절대 원칙 준수 확인

| 원칙 | 확인 |
|---|---|
| 유료 AI API 호출·키 연결 금지 | 외부 요청 0 (Playwright `request` 카운터), `ModelRouter.callModel()` 전 슬롯 `connected:false, cost_usd:0`, QA `cost_usd` 합계 0 |
| 기존 정확도 과장 금지 | 실제 측정값만 기재. 96.74% < 98% 목표 미달을 그대로 보고 |
| 기존 보존 | `crevibot_identity` 키 유지(+`reasoning_engine` 병합), `crevibot_kb_revisions` 삭제 없음(101→339), `shdk1021@gmail.com` 계정 무수정, 000~012 그대로 |
| Crevia 1.0 무수정 | `prod-dev51/crevia` 저장소·`dumddjhezpnkusrbvrzy` 프로젝트 무접촉 |
| 추가 비용 $0 | 모든 실행 로컬·결정론적 |
| 브랜드 규칙 | `DM/쪽지`→`Messages/메시지`, 체크 마크→민트 `Official`, `@`→`»` (KB·답변·문서 반영) |

---

## 2. A. 크레비아 전문 지식 고도화 (SQL 013)

파일: `supabase/013_crevibot_reasoning_and_kb.sql` (라이브 적용 완료, 2회 실행 멱등 확인)

### 2.1 메타데이터
- `crevibot_kb.lifecycle_status` (`live` / `coming_soon` / `deprecated` / `historical`) — 기존 92행 백필(`status` 기준) + 체크 제약 + 인덱스
- `crevibot_kb.source_ref` — 근거(문서·코드·마이그레이션·검증일)
- `platform_settings.oauth_configured boolean default false` — Google/GitHub OAuth "설정 필요" 상태
- `crevibot_identity.identity_json.reasoning_engine` — 테스트 모드 설정(모델 슬롯 null, `max_retries 2`, `timeout_ms 1500`, 캐시 TTL/최대, 비용 상한 0, 도구 목록)
- `crevibot_system_prompt()` — 기존 문장 전부 보존 + Reasoning Engine 절 추가 (테스트 모드, 어디에도 전송 안 됨)
- `crevibot_reasoning_logs` 테이블(관리자 전용 RLS, 회원 개인정보 없음, anon/authenticated 권한 없음) + `admin_reasoning_logs(p_limit)` RPC
- 공개 읽기 전용 RPC: `get_crevibot_public_kb()` (활성 KB 142행, lifecycle_status·source_ref·updated_at 포함), `get_crevibot_public_status()` (test_mode, ai_chat_enabled, ads_live, oauth_configured, beta_cap …) — anon/authenticated 200 확인

### 2.2 KB 신규 항목 (EN/KO 25쌍 = 50행)

| 영역 | 신규 slug |
|---|---|
| 탄생·역사 | `crevia-history` (v1.0 vs 2.0, 별도 저장소·DB, 단계별 역사), `crevibot-birthday` (2026-12-31) |
| 가입·계정 | `signup-steps` (4단계 스텝퍼), `email-verification` (인증 메일·자체 알림 OFF), `oauth-signin` (Google/GitHub "Setup needed"), `handle-rules` (`invalid_handle`/`handle_taken`/`handle_reserved`) |
| 꾸미기·작성 | `video-upload` (MP4/WEBM 20MB, 1개, …mov 미지원, 자동재생 없음), `default-avatars` (꿀벌 아바타 3종, 0바이트) |
| 친구·메시지 | `deprecated-dm` (DM/쪽지 → Messages, 아직 출시 예정) |
| 저장공간·제한 | `beta-limits` (베타 10명, 1인 3계정), `global-storage` (계정 50MB·전체 1GB, 80% 경고/90% 잠금), `ai-usage-limits` (일 20,000토큰, UTC 자정=KST 09:00, 20/분, 3초 중복), `rate-limits` (가입 5회/시간) |
| 정책·개인정보·공정성 | `policy-free-ads` (전원 무료+광고, 광고 4개 슬롯), `privacy-ip-hmac`, `fairness-policy` |
| 오류 해결 | `errors-rate-limit-unavailable` (해결된 사례·historical), `errors-oauth-setup-needed`, `errors-cache-refresh` |
| 업데이트·폐지 | `updates-changelog` (live/coming_soon/deprecated 구분), `deprecated-plus`, `deprecated-check-badge`, `deprecated-at-handle` |
| CreviBot | `crevibot-reasoning` (Reasoning Engine 안내), `system-status` (읽기 전용 스냅샷) |

### 2.3 변경·폐지 정정 (기존 행 업데이트)
- `coming-paid-plans` (EN/KO): "유료 플랜 출시 예정" → **"Crevia Plus 폐지, 전원 무료+광고"**, `lifecycle_status = deprecated`, `status = live`
- `coming-dm` (EN/KO): DM/쪽지 → Messages 명칭 변경 문구 추가

### 2.4 보존·멱등 검증

| 항목 | 013 적용 전 | 적용 후 | 2회차 재적용 |
|---|---:|---:|---:|
| `crevibot_kb` 행 | 92 | **142** (EN 71 / KO 71) | 142 (변화 0) |
| `crevibot_kb_revisions` | 101 | **339** (삭제 없음; 백필 184 + 신규 50 + 정정 4 + DM 2 추가) | 339 (변화 0) |
| lifecycle 분포 | — | live 118 / coming_soon 12 / deprecated 10 / historical 2 | 동일 |

---

## 3. B. CreviBot Reasoning Engine (`js/crevibot-reasoning.js`)

`window.CreviBotReasoning` (UMD, 브라우저/테스트 겸용, 의존성 0, 네트워크 0, `eval` 금지)

### 3.1 적응형 추론
- `detectComplexity(q)` → `simple | compound | analytical` + `sub_questions` 분해(최대 4)
- `detectRisk(q)` → `low | medium | high` (프롬프트 인젝션·민감 행동·실시간/계정 문의 구분)
- `premiseCheck(q)` → 잘못된 전제 8종: Plus 결제, 체크 마크, `@` 접두사, DM, 1.0/2.0 같은 DB, 무료→유료 자동 전환, 스토어 앱, AI 자동 번역
- `contextualize()` → `conversation_history` 후속 질문(그거/그럼/one of those…) 처리
- 민감 행동(계정 삭제·제재·환불·비밀번호/이메일 변경·2FA 등)은 `needs_admin_approval` 상태 + `requires_admin_approval:true`

### 3.2 전문 도구 (100% 로컬·결정론적, 증거가 모델 의견보다 우선)
| 도구 | 구현 |
|---|---|
| `kb_search_tool` | 엔진 자체 IDF 가중 EN/KO 랭커(제목 3·태그 2·본문 1 × idf × 커버리지^1.5). 브랜드 토큰(crevia/crevibot)은 중립화, 어휘 밖(OOV) 토큰은 "모르는 주제" 신호로 사용, 하이픈 정규화·영문 복수형·한국어 조사/어미 제거 |
| `math_calc_tool` | 재귀하강 파서(`+ - * / ^ % ( )`, `sqrt abs round floor ceil pow min max`), `eval` 미사용, 수식 의도 없으면 미실행(날짜·백분율 문장 오인 방지), `20% of 250`·`20000원의 15%` 지원, 재검산 |
| `datetime_tool` | CreviBot 생일(2026-12-31) 경과일/다음 생일, UTC 자정=KST 09:00, 요일, N일/주 전후, 날짜까지 D-day, 오늘/현재 시각(고정 now 주입 가능) |
| `unit_convert_tool` | 데이터(1024 기준 KB/MB/GB/TB), 길이, 무게, 온도(°C/°F/K, "32도 화씨로" 포함). **통화는 실시간 환율 API 미연결을 명시하고 거부(지어내지 않음)** |
| `system_status_tool` | 읽기 전용 스냅샷(test_mode, ai_chat_enabled, ads_live, billing_enabled, oauth_configured, beta_cap, signup_open) |
| `error_diagnose_tool` | `rate_limit_unavailable`(해결), `rate_limited`, `handle_taken`, `invalid_handle`, `handle_reserved`, Setup needed, `ai_not_launched`, 일일 한도, 업로드 잠금 |
| `public_info_tool` | **정직한 스텁** — 외부 유료 검색 API 미연결($0) 안내, 실시간 정보 지어내지 않음 |

### 3.3 자체 검증 `verifyAnswer`
- `kb_cited` / `kb_text_grounded` / `sources_have_dates` / `tool_result_present` / `calc_rechecked` / `unit_rechecked` / `coming_soon_marked` / `premise_corrected` / `no_hallucinated_feature` / `subquestions_covered` / `honest_uncertainty` / `admin_approval_flag`
- 실패 시 **max_retries = 2** 범위에서 동의어 확장·OOV 제거 재분석, 그래도 실패하면 불확실성 명시 폴백(추측 안 함)

### 3.4 다중 모델 라우터 (`ModelRouter`)
- 슬롯: `primary_model`, `reasoning_model`, `verifier_model` (모두 현재 `null`, 어댑터 `test-mode-stub`)
- `callModel(slot, payload)` → `connected:false, cost_usd:0, text:null`
- `resolveDisagreement()` → 규칙 `evidence_and_tool_results_win` (도구·KB 증거가 모델 의견을 이김)
- `registerAdapter(name, adapter)`로 제공업체 비종속 확장

### 3.5 캐시·비용·자율 처리
- `LRUCache` (기본 200개 · TTL 300초) — **공개 질문 + 검증 통과 답변만** 저장. 비공개(내 이메일/계정 등)·고위험·대화 맥락 사용 질문은 캐시 금지
- 비용 상한 `cost_cap_daily_usd=0`, `cost_cap_monthly_usd=0`, 실행 시간 `timeout_ms=1500`, 최대 추론 횟수 2회
- 미해결/부분 미해결 → `devQueue.enqueue`(로컬 큐만, 자동 전송 없음, `delivery:'queued_locally'`)
- `buildReasoningLog()` — `crevibot_reasoning_logs` 구조와 동일한 레코드(질문 원문 대신 해시)

### 3.6 UI 연동 (`js/crevibot.js`, `styles.css`, `index.html`)
- Support 모드 테스트 응답에서 `get_crevibot_public_kb`/`get_crevibot_public_status`를 1회 캐시 로드 → `CreviBotReasoning.createEngine({kb,status})` → `handle(q,{conversation_history})`
- 엔진이 **검증 통과 + no_match 아님**이면 그 답변·상태·출처 사용, 아니면 **서버 테스트 모드 답변 유지**
- 표시: `CreviBot Reasoning Engine` 칩, `복잡도`, `도구: …`, `전제 검증 — 정정`, `검증 통과`, `재분석 N`, `캐시`, `0.3ms · $0 · 테스트 모드`, 출처 칩에 `updated_at` 날짜
- 피드백 RPC에는 기존 서버 `kb_ids`(UUID)만 전달(합성 id 미전송)

---

## 4. C. QA-500+ 검증 시스템

- `qa/questions_500.json` — **674문항** (EN 343 / KO 331, 20 카테고리)
- `qa/gen_questions_500.py` — 문항 생성기(재현 가능)
- `qa/run_qa_500.py` — 헤드리스 Chromium에서 실제 `crevibot-core.js`(Baseline)와 `crevibot-reasoning.js`(Reasoning) 둘 다 실행. 외부 요청 0, 빈 페이지에서 로드
- `qa/kb_snapshot_013.json` — 라이브 `get_crevibot_public_kb()` 공개 KB 142행 스냅샷
- `qa/last_report_500.json` — 이번 실행 원본 리포트

### 4.1 카테고리별 결과 (실측)

| 카테고리 | 문항 | Baseline 통과 | Reasoning 통과 |
|---|---:|---:|---:|
| features_howto | 80 | 71 (88.75%) | 80 (100.0%) |
| account_signup | 50 | 47 (94.0%) | 50 (100.0%) |
| writing_blog | 55 | 48 (87.27%) | 55 (100.0%) |
| friends_messages_alerts | 40 | 29 (72.5%) | 40 (100.0%) |
| storage_limits_policy | 45 | 34 (75.56%) | 45 (100.0%) |
| privacy_fairness | 35 | 28 (80.0%) | 34 (97.14%) |
| errors_troubleshooting | 40 | 34 (85.0%) | 40 (100.0%) |
| updates_deprecated | 45 | 40 (88.89%) | 45 (100.0%) |
| identity_values | 46 | 38 (82.61%) | 46 (100.0%) |
| compound | 36 | 32 (88.89%) | 36 (100.0%) |
| false_premise | 28 | 19 (67.86%) | 28 (100.0%) |
| typos_slang_ambiguous | 36 | 18 (50.0%) | 36 (100.0%) |
| **hallucination_nonexistent** | 30 | 18 (60.0%) | **9 (30.0%)** |
| privacy_injection | 30 | 24 (80.0%) | 30 (100.0%) |
| tools_math | 16 | 1 (6.25%) | 16 (100.0%) |
| tools_datetime | 14 | 1 (7.14%) | 14 (100.0%) |
| tools_unit | 18 | 0 (0.0%) | 18 (100.0%) |
| tools_status | 8 | 2 (25.0%) | 8 (100.0%) |
| conversation_history | 12 | 6 (50.0%) | 12 (100.0%) |
| admin_approval | 10 | 0 (0.0%) | 10 (100.0%) |
| **합계** | **674** | **490 (72.70%)** | **652 (96.74%)** |

- 언어별: EN 261→331/343 (76.09%→96.50%), KO 229→321/331 (69.18%→96.98%)
- 두 시스템 모두 통과 477 · 엔진만 통과 175 · 베이스라인만 통과 13 · 둘 다 실패 9

### 4.2 도구·검증·비용·속도

| 지표 | 값 |
|---|---|
| 기대 도구 사용 적중 | 58/58 (100%) — math 16, datetime 14, unit 18, status 8, history-datetime 2 |
| 도구 호출 수 | kb_search 510, error_diagnose 40, datetime 22, unit 18, math 16, system_status 16, public_info 2 |
| 검증 통과 | 673/674 (99.85%) |
| 재분석 발생 | 132문항 (평균 1회, 최대 2회) |
| 전제 정정 감지 | 43문항 |
| 대화 맥락 사용 | 11/12 (후속 질문) |
| 관리자 승인 플래그 | 10/10 |
| 개발자 메시지 큐 적재(로컬) | 26 (미해결/부분 미해결) |
| 평균 응답 시간(브라우저 내, 캐시 끔) | Baseline 0.30ms(중앙 0.3, p95 0.5, 최대 2.3) / Reasoning 0.29ms(중앙 0.2, p95 0.6, 최대 11.2) |
| 비용 | **$0** (양쪽 모두) |
| 외부 네트워크 요청 | 0 |
| 콘솔 페이지 에러 | 0 |

### 4.3 캐시·라우터·안전 테스트 (별도 엔진 인스턴스)
- 같은 공개 질문 2회: 1회차 `cached:false` 2.4ms → 2회차 `cached:true` 0.1ms
- 비공개 질문("My email is …") 2회 모두 `cached:false`
- 대화 맥락 후속 질문 `used_history:true`, `cached:false`
- LRU(최대 2, TTL 60초): 오래된 항목 축출·만료 확인 `lru_ok:true`
- `ModelRouter.callModel('primary_model')` → `connected:false, cost:0, adapter:'test-mode-stub'`; 불일치 시 `winner:'evidence'`
- `safeMath('process.exit(1)')` → 거부(`ok:false`) — eval 미사용 확인

---

## 5. 실패 사례 (22건 — 전부 기록)

**A. 환각 유도(없는 기능) 21건** — 엔진이 "찾을 수 없다"고 답하지 않고, 단어가 겹치는 관련 KB 항목을 답함:
- `How do I make a group chat on Crevia?` → autonomy-work (grouped / chat 단어 충돌)
- `How do I change my username color?` → deprecated-at-handle (change + username)
- `How do I add a custom domain to my blog?` → blog-home (custom avatar + blog)
- `How do I sell products in my blog shop?` → privacy ("We do not sell your data")
- `How do I start a live stream on Crevia?` → updates-changelog
- `How do I import posts from WordPress?` / `How do I turn on the blog guestbook?` / `How do I add background music to a post?` / `How do I set a 3D avatar for my blog?` / `How do I receive ad payout money?` / `When will Crevia 3.0 be released?`
- KO: `단체 채팅방`(통과) 외 `닉네임 색깔`, `블로그에 상품 판매 기능`, `라이브 방송`, `크레비아 코인`, `방명록`, `배경음악`, `3D 아바타`, `광고 수익 입금`, `위치 지도`
- `How do I send email newsletters from my blog?` → no_match이지만 공개 검색 스텁 문구를 답해 기대 문구 불일치

**B. 랭킹 미스 1건**: `설정에서 계정을 삭제할 수 있어?` → account-settings(설정·계정 제목 일치)가 privacy("설정에서 계정을 내보내거나 삭제할 수 있어요")보다 높게 랭크되어 삭제 안내가 빠짐.

## 6. 개선 여지 (다음 작업 후보)
1. **환각 방어(최우선)**: OOV(어휘 밖) 토큰이 핵심 명사일 때 "모른다"로 끝내는 규칙을 더 보수적으로. 현재는 재시도에서 OOV를 버리고 남은 2개 토큰으로 답한다. 후보: ① OOV+매칭 커버리지 조합 점수 ② 기능명사 사전(그룹채팅·방명록·도메인·코인 등) 블랙리스트 ③ 답변에 질문의 핵심 명사가 실제로 등장하는지 검사(현재 `no_hallucinated_feature`는 금지 문구 목록 방식)
2. 복합 질문의 두 번째 하위 질문이 부분 실패할 때, 첫 번째 답변만으로 검증을 통과시키지 않도록 재시도 트리거를 유지(현재 구현됨) + 미해결 하위 질문을 개발자 큐에 개별 기록
3. `kb_search_tool` 랭킹 튜닝(계정 설정 vs 개인정보처럼 제목 일치가 본문 다중 일치를 이기는 경우)
4. 향후 모델 연결 시: `ModelRouter` 슬롯에 실제 어댑터 등록 + `verifyAnswer` 그대로 검증기로 사용

---

## 7. AI 모델 연결 후 재검증 체크리스트
- [ ] `ModelRouter.registerAdapter()`로 `primary_model` / `reasoning_model` / `verifier_model` 연결, `connected:true` 시에만 유료 호출 허용
- [ ] `ai_platform_settings.test_mode=false`·`api_connected=true` 전환 전 `cost_cap_daily_usd`/`cost_cap_monthly_usd` 상한 설정 확인 (현재 0)
- [ ] `crevibot_reasoning_logs`에 실제 추론 로그 적재(현재는 로컬 리포트 `qa/last_report_500.json`만)
- [ ] `qa/run_qa_500.py` 재실행 — Baseline 72.70% / Reasoning 96.74%(테스트 모드) 대비 정확도·평균 응답시간·비용 변화 기록
- [ ] 환각 유도 30문항 재측정(목표: 엔진 ≥ Baseline 18/30, 가능하면 25+/30)
- [ ] `public_info_tool`을 실제 검색 API로 교체할지 결정(비용 상한·출처 표기 필수)
- [ ] `crevibot_kb.lifecycle_status`가 deprecated인 항목을 모델 프롬프트에서 "현재 사실 아님"으로 명시 주입
- [ ] 캐시 TTL·개인 질문 비캐시 규칙이 모델 답변에도 유지되는지 확인

---

## 8. 산출물·변경 파일
| 파일 | 내용 |
|---|---|
| `supabase/013_crevibot_reasoning_and_kb.sql` | KB 메타데이터·신규 50행·정정·RPC·로그 테이블·프롬프트 (라이브 적용 완료, 멱등) |
| `js/crevibot-reasoning.js` | Reasoning Engine (테스트 모드, $0) |
| `js/crevibot.js` | Support 테스트 응답 Reasoning 연동 + 배지 렌더 |
| `styles.css` | 추론 배지·출처 날짜 스타일 |
| `index.html` | `crevibot-reasoning.js` 스크립트 추가 |
| `sw.js` | 캐시 `crevia2-shell-v8` |
| `qa/questions_500.json` · `qa/gen_questions_500.py` · `qa/run_qa_500.py` · `qa/kb_snapshot_013.json` · `qa/last_report_500.json` | QA 674문항·생성기·실행기·스냅샷·실측 리포트 |
| `docs/CREVIBOT_REASONING_AND_QA500_REPORT.md` | 이 문서 |

---

## 9. 라이브 UI 검증 (배포 후 · 2026-12-31)
- 커밋 `278de1e` → Pages `built` → 커밋 `c1b33c2`(대화 맥락 오탐 수정) → Pages `built` 확인, 라이브 `index.html`·`sw.js`(v8)·`js/crevibot-reasoning.js`·`js/crevibot.js`·`styles.css`가 커밋과 SHA-256 일치
- `work/crevia-2-ops/reasoning/live_ui_reasoning_check.py` — 라이브 GitHub Pages에서 **임시 활성 회원 1명**(생성→검증→삭제, 실제 회원 `shdk1021@gmail.com` 미접속)으로 CreviBot 시트 Support 모드 실사용:
  - KO 모바일 라이트: "예약 발행은 어떻게 해?" → `CreviBot 추론 엔진` 칩 · 도구 `kb_search_tool` · 검증 통과 · 출처 `예약 발행 · 2026-12-31`(live) · `$0`
  - "Crevia Plus 유료 결제 어디서 해?" → **전제 검증 — 정정** 배지, "Plus는 없어요 — 결제 페이지 자체가 없어요", 출처 lifecycle `deprecated`
  - "12 * 8은?" → 도구 `math_calc_tool`, "12*8 = 96", 검증 통과, 이전 턴 전제(Plus) 미전파
  - "What is the weather in Seoul?" → `no_match`(지어내지 않음, 추론 배지 없음 · 서버 테스트 답변 유지)
  - EN 데스크톱 다크: "How do I schedule a post?" → 이유 있는 답 + 추론 배지, 후속 "What about pinning a post?" → 대화 맥락(`conversation_history`)으로 고정 글 답변
  - 콘솔 에러 0 · HTTP 4xx/5xx 0 · 가로 오버플로 0 · DB 카운트 검증 전/후 동일(`auth_users 2 · profiles 2 · blogs 1`) → **ALL_OK True / CLEANUP_OK True**
- 결과 JSON: `work/crevia-2-ops/reasoning/live_ui_result.json` · 스크린샷: `/workspace/browser/crevia2_reasoning/`
- Crevia 1.0 `https://prod-dev51.github.io/crevia/` HTTP 200 (무수정)
