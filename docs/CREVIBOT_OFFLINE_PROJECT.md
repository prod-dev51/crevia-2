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
| 2 | `.cvbot` backup / restore / migration format | Planned |
| 3 | Open-weight small LLM adapter (license-reviewed) with the identity system prompt | Planned — waits for device performance maturity |
| 4 | Mobile (Android first) shell + optional PWA-like offline install | Planned |

## 6. Privacy · 개인정보

- Offline conversations stay on the device. Nothing is uploaded. · 오프라인 대화는 기기에만 있고 업로드되지 않아요.
- Backups are files the user owns; passphrase encryption is optional but recommended. · 백업 파일은 사용자 소유이며 암호문 암호화를 선택(권장)할 수 있어요.
- The bundled public knowledge is the same content shown on Crevia 2.0 — no member data is bundled. · 포함되는 공개 지식은 Crevia 2.0에 공개된 내용과 같고 회원 데이터는 포함되지 않아요.

## 7. In-product mention · 앱 내 안내

The CreviBot Knowledge Base carries one `coming_soon` entry — **"CreviBot Offline — standalone offline app"** (EN + KO) — so test-mode CreviBot honestly answers **"Coming soon — not yet available"** when someone asks about an offline app.
