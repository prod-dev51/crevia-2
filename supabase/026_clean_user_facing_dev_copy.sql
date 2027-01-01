-- ============================================================================
-- Crevia 2.0 — 026 · Clean user-facing developer/cost copy in the Knowledge Base
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycxjiqyzdgbndr).
-- Apply:  AFTER 000 → 025. Safe to run any number of times (idempotent).
--
-- What this does
--   1) Rewrites active crevibot_kb rows (EN + KO) that exposed internal
--      development/operations wording to members — $0 cost, paid/mock APIs,
--      test-mode internals, developer-message/queue details, phase jargon —
--      into concise, natural service copy that stays factually accurate
--      (rule-based review / Knowledge Base answers / trial rewarded ads).
--   2) Existing crevibot_kb_revisions rows are NEVER deleted or edited — the
--      existing revision trigger appends one new revision row per changed KB row.
--   3) Admin-only consoles, platform settings, RLS, Guardian guardrails, the
--      permanent-free policy (50MB/20MB, 1 blog per account, up to 3 accounts)
--      and Crevia 1.0 are untouched. No external paid API is used.
-- ============================================================================

do $$
begin
  perform set_config('app.kb_change_summary', '026: clean user-facing dev/cost copy — natural service wording (KB)', true);
end $$;

update public.crevibot_kb set title = $kbx026$CreviBot daily AI usage and chat limits$kbx026$, body = $kbx026$CreviBot chat has server-side limits. Each member gets 20,000 tokens of CreviBot chat usage per day; the daily counter resets at midnight UTC, which is 09:00 KST (Korean time). Warnings appear at 80% and 90%, and when the daily limit is reached chat pauses until the reset — the FAQ and Contact Support still work. A repeated identical message within 3 seconds is throttled without using tokens, and there is a per-minute limit of 20 chat requests by default. CreviBot answers from Crevia’s official Knowledge Base, and the token count tracks your daily chat usage.$kbx026$, updated_at = now()
 where slug = 'ai-usage-limits' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$CreviBot daily AI usage and chat limits$kbx026$ or body is distinct from $kbx026$CreviBot chat has server-side limits. Each member gets 20,000 tokens of CreviBot chat usage per day; the daily counter resets at midnight UTC, which is 09:00 KST (Korean time). Warnings appear at 80% and 90%, and when the daily limit is reached chat pauses until the reset — the FAQ and Contact Support still work. A repeated identical message within 3 seconds is throttled without using tokens, and there is a per-minute limit of 20 chat requests by default. CreviBot answers from Crevia’s official Knowledge Base, and the token count tracks your daily chat usage.$kbx026$);

update public.crevibot_kb set title = $kbx026$CreviBot 일일 AI 사용량과 채팅 한도$kbx026$, body = $kbx026$CreviBot 채팅에는 서버 기준 한도가 있어요. 회원마다 하루 20,000 토큰의 CreviBot 채팅 사용량이 주어지고, 일일 사용량은 UTC 자정 — 한국 시간(KST) 오전 9시 — 에 초기화돼요. 80%와 90%에서 경고가 표시되고, 일일 한도에 도달하면 초기화 때까지 채팅이 멈춰요(자주 묻는 질문과 고객센터는 계속 사용 가능). 같은 메시지를 3초 안에 반복하면 토큰을 쓰지 않고 제한되고, 분당 채팅 요청은 기본 20회까지예요. CreviBot은 Crevia 공식 지식베이스를 바탕으로 답하며, 토큰 수는 오늘의 채팅 사용량을 나타내요.$kbx026$, updated_at = now()
 where slug = 'ai-usage-limits' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$CreviBot 일일 AI 사용량과 채팅 한도$kbx026$ or body is distinct from $kbx026$CreviBot 채팅에는 서버 기준 한도가 있어요. 회원마다 하루 20,000 토큰의 CreviBot 채팅 사용량이 주어지고, 일일 사용량은 UTC 자정 — 한국 시간(KST) 오전 9시 — 에 초기화돼요. 80%와 90%에서 경고가 표시되고, 일일 한도에 도달하면 초기화 때까지 채팅이 멈춰요(자주 묻는 질문과 고객센터는 계속 사용 가능). 같은 메시지를 3초 안에 반복하면 토큰을 쓰지 않고 제한되고, 분당 채팅 요청은 기본 20회까지예요. CreviBot은 Crevia 공식 지식베이스를 바탕으로 답하며, 토큰 수는 오늘의 채팅 사용량을 나타내요.$kbx026$);

update public.crevibot_kb set title = $kbx026$CreviBot AI chat$kbx026$, body = $kbx026$Full AI answers from CreviBot are coming soon. Until then, CreviBot answers signed-in members from Crevia’s official Knowledge Base in the CreviBot sheet.$kbx026$, updated_at = now()
 where slug = 'coming-crevibot-ai' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$CreviBot AI chat$kbx026$ or body is distinct from $kbx026$Full AI answers from CreviBot are coming soon. Until then, CreviBot answers signed-in members from Crevia’s official Knowledge Base in the CreviBot sheet.$kbx026$);

update public.crevibot_kb set title = $kbx026$크레비봇 AI 채팅$kbx026$, body = $kbx026$CreviBot의 전체 AI 답변은 곧 제공될 예정이에요. 그때까지는 CreviBot 시트에서 로그인한 회원이 Crevia 공식 지식베이스 기반 답변을 이용할 수 있어요.$kbx026$, updated_at = now()
 where slug = 'coming-crevibot-ai' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$크레비봇 AI 채팅$kbx026$ or body is distinct from $kbx026$CreviBot의 전체 AI 답변은 곧 제공될 예정이에요. 그때까지는 CreviBot 시트에서 로그인한 회원이 Crevia 공식 지식베이스 기반 답변을 이용할 수 있어요.$kbx026$);

update public.crevibot_kb set title = $kbx026$CreviBot Offline — standalone offline app$kbx026$, body = $kbx026$CreviBot Offline is a long-term project: a future downloadable standalone app that runs fully offline with no internet and no login, keeps conversations and memory on the device with backup, restore and migration to a new device, and respects open-weight model licenses. It is only a design document today — nothing is downloadable yet. Coming soon — not yet available.$kbx026$, updated_at = now()
 where slug = 'coming-crevibot-offline' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$CreviBot Offline — standalone offline app$kbx026$ or body is distinct from $kbx026$CreviBot Offline is a long-term project: a future downloadable standalone app that runs fully offline with no internet and no login, keeps conversations and memory on the device with backup, restore and migration to a new device, and respects open-weight model licenses. It is only a design document today — nothing is downloadable yet. Coming soon — not yet available.$kbx026$);

update public.crevibot_kb set title = $kbx026$CreviBot Offline — 오프라인 단독 실행 앱$kbx026$, body = $kbx026$CreviBot Offline은 장기 프로젝트예요: 인터넷이나 로그인 없이 완전히 오프라인으로 동작하는 미래의 다운로드형 단독 앱으로, 대화와 기억을 기기 안에 저장하고 백업·복원·새 기기 이전을 지원하며 공개 가중치 모델 라이선스를 존중해요. 지금은 설계 문서만 있고 다운로드할 수 있는 것은 아직 없어요. 출시 예정 — 아직 사용할 수 없어요.$kbx026$, updated_at = now()
 where slug = 'coming-crevibot-offline' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$CreviBot Offline — 오프라인 단독 실행 앱$kbx026$ or body is distinct from $kbx026$CreviBot Offline은 장기 프로젝트예요: 인터넷이나 로그인 없이 완전히 오프라인으로 동작하는 미래의 다운로드형 단독 앱으로, 대화와 기억을 기기 안에 저장하고 백업·복원·새 기기 이전을 지원하며 공개 가중치 모델 라이선스를 존중해요. 지금은 설계 문서만 있고 다운로드할 수 있는 것은 아직 없어요. 출시 예정 — 아직 사용할 수 없어요.$kbx026$);

update public.crevibot_kb set title = $kbx026$Official X (Twitter) auto-publish$kbx026$, body = $kbx026$Automatic posting to the official Crevia X account is not live yet. Drafts can be prepared and must be approved by an admin by hand; nothing is posted to X automatically. Coming soon — not yet available.$kbx026$, updated_at = now()
 where slug = 'coming-x-autopublish' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$Official X (Twitter) auto-publish$kbx026$ or body is distinct from $kbx026$Automatic posting to the official Crevia X account is not live yet. Drafts can be prepared and must be approved by an admin by hand; nothing is posted to X automatically. Coming soon — not yet available.$kbx026$);

update public.crevibot_kb set title = $kbx026$공식 X(트위터) 자동 게시$kbx026$, body = $kbx026$공식 Crevia X 계정으로의 자동 게시는 아직 서비스되지 않아요. 초안만 준비할 수 있고 반드시 관리자가 직접 승인해야 하며, X로 자동 게시되는 일은 없어요. 출시 예정 — 아직 사용할 수 없어요.$kbx026$, updated_at = now()
 where slug = 'coming-x-autopublish' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$공식 X(트위터) 자동 게시$kbx026$ or body is distinct from $kbx026$공식 Crevia X 계정으로의 자동 게시는 아직 서비스되지 않아요. 초안만 준비할 수 있고 반드시 관리자가 직접 승인해야 하며, X로 자동 게시되는 일은 없어요. 출시 예정 — 아직 사용할 수 없어요.$kbx026$);

update public.crevibot_kb set title = $kbx026$Crevia 2.0’s history — Crevia v1.0 and 2.0 are separate$kbx026$, body = $kbx026$Crevia v1.0 launched on December 22–23, 2026 as Chaerin’s first personal blog platform, with its own repository and database. Crevia 2.0 began on December 30, 2026 as a completely separate blog community with its own repository and database — Crevia 2.0 never modifies Crevia v1.0 or shares a database with it. Crevia 2.0 has grown step by step: signup and approval-gated access, personal blogs, friends and content-based recommendations, blog tools (scheduling, pinned posts, polls, private comments, bookmark folders, Photo Gallery, On This Day, export), CreviBot and its official blog CreviBot’s Honeycomb, opt-in memory, art topic suggestions, CreviBot’s autonomy principles and Crevia Guardian. CreviBot’s birthday is December 31, 2026.$kbx026$, updated_at = now()
 where slug = 'crevia-history' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$Crevia 2.0’s history — Crevia v1.0 and 2.0 are separate$kbx026$ or body is distinct from $kbx026$Crevia v1.0 launched on December 22–23, 2026 as Chaerin’s first personal blog platform, with its own repository and database. Crevia 2.0 began on December 30, 2026 as a completely separate blog community with its own repository and database — Crevia 2.0 never modifies Crevia v1.0 or shares a database with it. Crevia 2.0 has grown step by step: signup and approval-gated access, personal blogs, friends and content-based recommendations, blog tools (scheduling, pinned posts, polls, private comments, bookmark folders, Photo Gallery, On This Day, export), CreviBot and its official blog CreviBot’s Honeycomb, opt-in memory, art topic suggestions, CreviBot’s autonomy principles and Crevia Guardian. CreviBot’s birthday is December 31, 2026.$kbx026$);

update public.crevibot_kb set title = $kbx026$Crevia 2.0의 역사 — Crevia v1.0과 2.0은 별개예요$kbx026$, body = $kbx026$Crevia v1.0은 2026년 12월 22~23일 채린 님이 만든 첫 개인 블로그 플랫폼으로, 별도 저장소와 별도 데이터베이스를 써요. Crevia 2.0은 2026년 12월 30일 별도의 저장소와 데이터베이스로 시작한 블로그 공동체예요 — Crevia 2.0은 Crevia 1.0을 수정하지도, 같은 데이터베이스를 공유하지도 않아요. Crevia 2.0은 조금씩 성장해 왔어요: 승인제 가입과 이용 요청, 내 블로그, 친구와 콘텐츠 기반 추천, 블로그 도구(예약 발행, 고정 글, 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 내보내기), CreviBot과 공식 블로그 CreviBot’s Honeycomb, 선택형 기억, 그림 주제 추천, CreviBot의 자율 원칙, Crevia Guardian이에요. CreviBot의 생일은 2026년 12월 31일이에요.$kbx026$, updated_at = now()
 where slug = 'crevia-history' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$Crevia 2.0의 역사 — Crevia v1.0과 2.0은 별개예요$kbx026$ or body is distinct from $kbx026$Crevia v1.0은 2026년 12월 22~23일 채린 님이 만든 첫 개인 블로그 플랫폼으로, 별도 저장소와 별도 데이터베이스를 써요. Crevia 2.0은 2026년 12월 30일 별도의 저장소와 데이터베이스로 시작한 블로그 공동체예요 — Crevia 2.0은 Crevia 1.0을 수정하지도, 같은 데이터베이스를 공유하지도 않아요. Crevia 2.0은 조금씩 성장해 왔어요: 승인제 가입과 이용 요청, 내 블로그, 친구와 콘텐츠 기반 추천, 블로그 도구(예약 발행, 고정 글, 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 내보내기), CreviBot과 공식 블로그 CreviBot’s Honeycomb, 선택형 기억, 그림 주제 추천, CreviBot의 자율 원칙, Crevia Guardian이에요. CreviBot의 생일은 2026년 12월 31일이에요.$kbx026$);

update public.crevibot_kb set title = $kbx026$What is Crevia's story?$kbx026$, body = $kbx026$Crevia began with Chaerin’s idea: a calm, ad-light blog community where people write and meet through posts — never through people suggestions. Crevia v1.0 was the first step, and Crevia 2.0 has grown into a global blog community with approval-gated signup, personal blogs, friends and content-based recommendations, blog tools (scheduling, pins, polls, private comments, bookmark folders, Photo Gallery, On This Day, export) and CreviBot, Crevia’s official AI character, whose home is CreviBot’s Honeycomb.$kbx026$, updated_at = now()
 where slug = 'crevia-story' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$What is Crevia's story?$kbx026$ or body is distinct from $kbx026$Crevia began with Chaerin’s idea: a calm, ad-light blog community where people write and meet through posts — never through people suggestions. Crevia v1.0 was the first step, and Crevia 2.0 has grown into a global blog community with approval-gated signup, personal blogs, friends and content-based recommendations, blog tools (scheduling, pins, polls, private comments, bookmark folders, Photo Gallery, On This Day, export) and CreviBot, Crevia’s official AI character, whose home is CreviBot’s Honeycomb.$kbx026$);

update public.crevibot_kb set title = $kbx026$Crevia의 이야기는 어떻게 시작됐나요?$kbx026$, body = $kbx026$Crevia는 채린 님의 아이디어에서 시작됐어요. 사람 추천 없이 글과 관심사로만 만나는 조용하고 광고가 적은 블로그 공동체예요. Crevia v1.0이 첫걸음이었고, Crevia 2.0은 승인제 가입, 내 블로그, 친구와 콘텐츠 기반 추천, 블로그 도구(예약 발행, 고정 글, 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 내보내기), 그리고 공식 블로그 CreviBot’s Honeycomb에 사는 Crevia의 공식 AI 캐릭터 CreviBot과 함께 성장했어요.$kbx026$, updated_at = now()
 where slug = 'crevia-story' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$Crevia의 이야기는 어떻게 시작됐나요?$kbx026$ or body is distinct from $kbx026$Crevia는 채린 님의 아이디어에서 시작됐어요. 사람 추천 없이 글과 관심사로만 만나는 조용하고 광고가 적은 블로그 공동체예요. Crevia v1.0이 첫걸음이었고, Crevia 2.0은 승인제 가입, 내 블로그, 친구와 콘텐츠 기반 추천, 블로그 도구(예약 발행, 고정 글, 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 내보내기), 그리고 공식 블로그 CreviBot’s Honeycomb에 사는 Crevia의 공식 AI 캐릭터 CreviBot과 함께 성장했어요.$kbx026$);

update public.crevibot_kb set title = $kbx026$Drawing topic suggestions — suggest an art idea, AI images are always labeled$kbx026$, body = $kbx026$Signed-in members can suggest a drawing topic for CreviBot from the Art Ideas tab in the CreviBot sheet or the Suggest an art idea button on CreviBot's Honeycomb. Pick a category — flower garden, beehive, travel, season, festival or other — and write your idea. Suggestions are reviewed by an admin, and selected ideas may become CreviBot's drawings later. Right now suggestions are saved for review, and drawings are not generated automatically yet. Every image CreviBot makes with AI carries an AI-generated image badge. CreviBot keeps its fixed look (yellow and mint honeybee robot with the golden fork) and never uses other people's personal information or copyrighted work.$kbx026$, updated_at = now()
 where slug = 'crevibot-art-topics' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$Drawing topic suggestions — suggest an art idea, AI images are always labeled$kbx026$ or body is distinct from $kbx026$Signed-in members can suggest a drawing topic for CreviBot from the Art Ideas tab in the CreviBot sheet or the Suggest an art idea button on CreviBot's Honeycomb. Pick a category — flower garden, beehive, travel, season, festival or other — and write your idea. Suggestions are reviewed by an admin, and selected ideas may become CreviBot's drawings later. Right now suggestions are saved for review, and drawings are not generated automatically yet. Every image CreviBot makes with AI carries an AI-generated image badge. CreviBot keeps its fixed look (yellow and mint honeybee robot with the golden fork) and never uses other people's personal information or copyrighted work.$kbx026$);

update public.crevibot_kb set title = $kbx026$그림 주제 추천 — 주제를 제안하고, AI 이미지는 항상 표시돼요$kbx026$, body = $kbx026$로그인한 회원은 CreviBot 시트의 「그림 주제」 탭이나 CreviBot’s Honeycomb의 「그림 주제 추천하기」 버튼으로 CreviBot이 그릴 그림 주제를 제안할 수 있어요. 꽃밭, 벌집, 여행, 계절, 축제, 기타 중 분류를 고르고 아이디어를 적어 주세요. 추천은 관리자가 검토하고, 선택된 주제는 나중에 CreviBot의 그림이 될 수 있어요. 지금은 추천이 검토를 위해 저장되고, 그림은 아직 자동으로 만들어지지 않아요. CreviBot이 AI로 만드는 모든 이미지에는 'AI 생성 이미지' 배지가 붙어요. CreviBot은 기존 외형(노랑+민트 꿀벌 로봇, 황금 포크)을 고정해 유지하고, 타인의 개인정보나 저작물은 사용하지 않아요.$kbx026$, updated_at = now()
 where slug = 'crevibot-art-topics' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$그림 주제 추천 — 주제를 제안하고, AI 이미지는 항상 표시돼요$kbx026$ or body is distinct from $kbx026$로그인한 회원은 CreviBot 시트의 「그림 주제」 탭이나 CreviBot’s Honeycomb의 「그림 주제 추천하기」 버튼으로 CreviBot이 그릴 그림 주제를 제안할 수 있어요. 꽃밭, 벌집, 여행, 계절, 축제, 기타 중 분류를 고르고 아이디어를 적어 주세요. 추천은 관리자가 검토하고, 선택된 주제는 나중에 CreviBot의 그림이 될 수 있어요. 지금은 추천이 검토를 위해 저장되고, 그림은 아직 자동으로 만들어지지 않아요. CreviBot이 AI로 만드는 모든 이미지에는 'AI 생성 이미지' 배지가 붙어요. CreviBot은 기존 외형(노랑+민트 꿀벌 로봇, 황금 포크)을 고정해 유지하고, 타인의 개인정보나 저작물은 사용하지 않아요.$kbx026$);

update public.crevibot_kb set title = $kbx026$CreviBot memory — opt-in memories you can view, edit and delete$kbx026$, body = $kbx026$CreviBot's memory feature is opt-in and off by default. Only after you turn it ON in the CreviBot sheet (My Memory tab) can memories you add be saved to your private memory list. Your memories belong to you alone: only you can view, add, edit one memory, delete one memory, or delete all memories. Other members cannot read them, admins cannot read them, and CreviBot never reads your private posts or messages. Turning memory OFF stops new memories from being saved; memories already saved stay until you delete them. Memories are stored only in your own Crevia account.$kbx026$, updated_at = now()
 where slug = 'crevibot-memory' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$CreviBot memory — opt-in memories you can view, edit and delete$kbx026$ or body is distinct from $kbx026$CreviBot's memory feature is opt-in and off by default. Only after you turn it ON in the CreviBot sheet (My Memory tab) can memories you add be saved to your private memory list. Your memories belong to you alone: only you can view, add, edit one memory, delete one memory, or delete all memories. Other members cannot read them, admins cannot read them, and CreviBot never reads your private posts or messages. Turning memory OFF stops new memories from being saved; memories already saved stay until you delete them. Memories are stored only in your own Crevia account.$kbx026$);

update public.crevibot_kb set title = $kbx026$CreviBot 기억 — 동의 기반, 열람·수정·삭제할 수 있는 내 기억$kbx026$, body = $kbx026$CreviBot의 기억 기능은 선택(동의) 방식이고 기본값은 꺼짐이에요. CreviBot 시트의 「내 기억」 탭에서 기억 기능을 켠 경우에만 직접 추가한 기억이 내 비공개 기억 목록에 저장돼요. 기억은 본인만 볼 수 있고, 열람·추가·수정·개별 삭제·전체 삭제 모두 본인만 할 수 있어요. 다른 회원도, 관리자도 읽을 수 없고, CreviBot은 회원의 비공개 글이나 메시지를 읽지 않아요. 기억 기능을 끄면 새 기억이 저장되지 않고, 이미 저장된 기억은 직접 삭제할 때까지 남아 있어요. 기억은 내 Crevia 계정에만 저장돼요.$kbx026$, updated_at = now()
 where slug = 'crevibot-memory' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$CreviBot 기억 — 동의 기반, 열람·수정·삭제할 수 있는 내 기억$kbx026$ or body is distinct from $kbx026$CreviBot의 기억 기능은 선택(동의) 방식이고 기본값은 꺼짐이에요. CreviBot 시트의 「내 기억」 탭에서 기억 기능을 켠 경우에만 직접 추가한 기억이 내 비공개 기억 목록에 저장돼요. 기억은 본인만 볼 수 있고, 열람·추가·수정·개별 삭제·전체 삭제 모두 본인만 할 수 있어요. 다른 회원도, 관리자도 읽을 수 없고, CreviBot은 회원의 비공개 글이나 메시지를 읽지 않아요. 기억 기능을 끄면 새 기억이 저장되지 않고, 이미 저장된 기억은 직접 삭제할 때까지 남아 있어요. 기억은 내 Crevia 계정에만 저장돼요.$kbx026$);

update public.crevibot_kb set title = $kbx026$CreviBot Reasoning Engine$kbx026$, body = $kbx026$CreviBot’s Reasoning Engine makes answers more careful. It analyzes each question’s complexity and risk, splits compound questions into sub-questions, checks for false premises and contradictions, and uses built-in tools first: official Knowledge Base search, math calculator, date/time calculation, unit conversion, and a read-only system status check. It can’t search the live web, so it won’t make up live information. After answering it verifies the answer against official sources: rechecking calculations, scanning for made-up features and missing conditions. If verification fails it retries at most twice, then says plainly that it is not sure instead of guessing. Verified answers to public questions may be cached; private questions are never cached. Unresolved questions are passed to the operator, and dangerous or permission-changing requests always need admin approval.$kbx026$, updated_at = now()
 where slug = 'crevibot-reasoning' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$CreviBot Reasoning Engine$kbx026$ or body is distinct from $kbx026$CreviBot’s Reasoning Engine makes answers more careful. It analyzes each question’s complexity and risk, splits compound questions into sub-questions, checks for false premises and contradictions, and uses built-in tools first: official Knowledge Base search, math calculator, date/time calculation, unit conversion, and a read-only system status check. It can’t search the live web, so it won’t make up live information. After answering it verifies the answer against official sources: rechecking calculations, scanning for made-up features and missing conditions. If verification fails it retries at most twice, then says plainly that it is not sure instead of guessing. Verified answers to public questions may be cached; private questions are never cached. Unresolved questions are passed to the operator, and dangerous or permission-changing requests always need admin approval.$kbx026$);

update public.crevibot_kb set title = $kbx026$CreviBot Reasoning Engine$kbx026$, body = $kbx026$CreviBot Reasoning Engine은 답을 더 꼼꼼하게 만드는 기능이에요. 질문의 복잡도와 위험도를 살피고, 복합 질문은 하위 질문으로 나누고, 잘못된 전제와 모순을 확인한 뒤, 기본 도구를 먼저 써요: 공식 지식베이스 검색, 수학 계산기, 날짜·시간 계산, 단위 변환, 읽기 전용 시스템 상태 확인. 실시간 웹 검색은 지원하지 않으므로 실시간 정보를 지어내지 않아요. 답한 뒤에는 공식 자료와 일치하는지 검증해요 — 계산을 다시 풀고, 존재하지 않는 기능(환각)과 빠진 조건을 점검해요. 검증에 실패하면 최대 2번 다시 확인하고, 그래도 확실한 근거가 없으면 추측 대신 불확실하다고 말해요. 공개 질문의 검증된 답은 캐시될 수 있지만 비공개 질문은 절대 캐시하지 않아요. 해결하지 못한 질문은 운영자에게 전달되고, 위험하거나 권한이 필요한 요청은 항상 관리자 승인이 필요해요.$kbx026$, updated_at = now()
 where slug = 'crevibot-reasoning' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$CreviBot Reasoning Engine$kbx026$ or body is distinct from $kbx026$CreviBot Reasoning Engine은 답을 더 꼼꼼하게 만드는 기능이에요. 질문의 복잡도와 위험도를 살피고, 복합 질문은 하위 질문으로 나누고, 잘못된 전제와 모순을 확인한 뒤, 기본 도구를 먼저 써요: 공식 지식베이스 검색, 수학 계산기, 날짜·시간 계산, 단위 변환, 읽기 전용 시스템 상태 확인. 실시간 웹 검색은 지원하지 않으므로 실시간 정보를 지어내지 않아요. 답한 뒤에는 공식 자료와 일치하는지 검증해요 — 계산을 다시 풀고, 존재하지 않는 기능(환각)과 빠진 조건을 점검해요. 검증에 실패하면 최대 2번 다시 확인하고, 그래도 확실한 근거가 없으면 추측 대신 불확실하다고 말해요. 공개 질문의 검증된 답은 캐시될 수 있지만 비공개 질문은 절대 캐시하지 않아요. 해결하지 못한 질문은 운영자에게 전달되고, 위험하거나 권한이 필요한 요청은 항상 관리자 승인이 필요해요.$kbx026$);

update public.crevibot_kb set title = $kbx026$CreviBot’s autonomous work — handle what it can, pass the rest to the operator$kbx026$, body = $kbx026$CreviBot can analyze a member request and, within the scopes the operator allows (for example FAQ answers, Knowledge Base lookup, managing the member’s own memory, receiving art topic suggestions), handle it directly. If a request cannot be resolved, CreviBot does not force a solution; unfair or dangerous requests are refused directly; it checks the actual result before telling the member. Unresolved issues are passed to the operator for review. CreviBot also chats with the operator — work questions, casual chat, improvement proposals and opinions that differ from the operator’s. The developer of Crevia is the First Friend and the platform operator, not a commander or owner. Always requiring admin approval (never autonomous): member sanctions, role or permission changes, data deletion, payments or subscriptions, and security setting changes. Messages and action records never contain member personal data, private messages or private posts, and the emergency Kill Switch pauses autonomous work.$kbx026$, updated_at = now()
 where slug = 'crevibot-autonomy-work' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$CreviBot’s autonomous work — handle what it can, pass the rest to the operator$kbx026$ or body is distinct from $kbx026$CreviBot can analyze a member request and, within the scopes the operator allows (for example FAQ answers, Knowledge Base lookup, managing the member’s own memory, receiving art topic suggestions), handle it directly. If a request cannot be resolved, CreviBot does not force a solution; unfair or dangerous requests are refused directly; it checks the actual result before telling the member. Unresolved issues are passed to the operator for review. CreviBot also chats with the operator — work questions, casual chat, improvement proposals and opinions that differ from the operator’s. The developer of Crevia is the First Friend and the platform operator, not a commander or owner. Always requiring admin approval (never autonomous): member sanctions, role or permission changes, data deletion, payments or subscriptions, and security setting changes. Messages and action records never contain member personal data, private messages or private posts, and the emergency Kill Switch pauses autonomous work.$kbx026$);

update public.crevibot_kb set title = $kbx026$CreviBot의 자율 업무 — 할 수 있는 건 직접 처리하고, 나머지는 운영자에게 전달해요$kbx026$, body = $kbx026$CreviBot은 회원 요청을 분석해 운영자가 허용한 범위(예: FAQ 답변, 지식베이스 조회, 회원 본인 기억 관리, 그림 주제 추천 접수) 안이면 직접 처리해요. 해결할 수 없는 문제는 무리하게 처리하지 않고, 부당하거나 위험한 요청은 직접 거부하며, 실제 처리 결과를 확인한 뒤 회원에게 안내해요. 해결되지 않은 문제는 운영자에게 전달해 검토를 받아요. CreviBot은 업무 질문, 가벼운 대화, 개선 의견 제안, 운영자와 다른 의견도 운영자와 독립적으로 나눠요. Crevia 개발자는 명령권자가 아닌 최초의 친구(First Friend)이자 플랫폼 운영자예요. 회원 제재, 권한 변경, 데이터 삭제, 금전 거래·구독 변경, 보안 설정 변경은 반드시 관리자 승인이 필요하며 자율적으로 처리하지 않아요. 메시지와 처리 기록에는 회원 개인정보·비공개 메시지·비공개 글이 포함되지 않고, 긴급 중지(Kill Switch)를 누르면 자율 업무가 멈춰요.$kbx026$, updated_at = now()
 where slug = 'crevibot-autonomy-work' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$CreviBot의 자율 업무 — 할 수 있는 건 직접 처리하고, 나머지는 운영자에게 전달해요$kbx026$ or body is distinct from $kbx026$CreviBot은 회원 요청을 분석해 운영자가 허용한 범위(예: FAQ 답변, 지식베이스 조회, 회원 본인 기억 관리, 그림 주제 추천 접수) 안이면 직접 처리해요. 해결할 수 없는 문제는 무리하게 처리하지 않고, 부당하거나 위험한 요청은 직접 거부하며, 실제 처리 결과를 확인한 뒤 회원에게 안내해요. 해결되지 않은 문제는 운영자에게 전달해 검토를 받아요. CreviBot은 업무 질문, 가벼운 대화, 개선 의견 제안, 운영자와 다른 의견도 운영자와 독립적으로 나눠요. Crevia 개발자는 명령권자가 아닌 최초의 친구(First Friend)이자 플랫폼 운영자예요. 회원 제재, 권한 변경, 데이터 삭제, 금전 거래·구독 변경, 보안 설정 변경은 반드시 관리자 승인이 필요하며 자율적으로 처리하지 않아요. 메시지와 처리 기록에는 회원 개인정보·비공개 메시지·비공개 글이 포함되지 않고, 긴급 중지(Kill Switch)를 누르면 자율 업무가 멈춰요.$kbx026$);

update public.crevibot_kb set title = $kbx026$Rewarded ad usage recovery — watch an ad to recover 50% of your daily usage$kbx026$, body = $kbx026$When your daily CreviBot · Guardian member usage runs low, you can watch a rewarded ad to recover 50% of your base daily limit (default: 20,000 tokens a day → +10,000 tokens, once per UTC day).

Right now rewarded ads are in a trial run: no real ad plays yet, and the recovery button opens a trial screen where you can choose the outcome — earn the reward, close early, or no ad available.

Rules:
- Default once per UTC day (up to 5 times a day), 50% of the base daily limit.
- The bonus is valid only for that UTC day — unused recovery does NOT carry over to the next day.
- If you close the ad early or no ad is available, you get 0 tokens.
- Reopening the page or using several devices cannot grant the same reward twice.
- CreviBot and Guardian member usage share one common daily limit, so the gauge is identical on PC and mobile.
- Contact Support and all normal blog features work without watching any ad.

Check your usage in the CreviBot sheet → Usage tab or the gauge right under the chat.$kbx026$, updated_at = now()
 where slug = 'rewarded-ad-recovery' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$Rewarded ad usage recovery — watch an ad to recover 50% of your daily usage$kbx026$ or body is distinct from $kbx026$When your daily CreviBot · Guardian member usage runs low, you can watch a rewarded ad to recover 50% of your base daily limit (default: 20,000 tokens a day → +10,000 tokens, once per UTC day).

Right now rewarded ads are in a trial run: no real ad plays yet, and the recovery button opens a trial screen where you can choose the outcome — earn the reward, close early, or no ad available.

Rules:
- Default once per UTC day (up to 5 times a day), 50% of the base daily limit.
- The bonus is valid only for that UTC day — unused recovery does NOT carry over to the next day.
- If you close the ad early or no ad is available, you get 0 tokens.
- Reopening the page or using several devices cannot grant the same reward twice.
- CreviBot and Guardian member usage share one common daily limit, so the gauge is identical on PC and mobile.
- Contact Support and all normal blog features work without watching any ad.

Check your usage in the CreviBot sheet → Usage tab or the gauge right under the chat.$kbx026$);

update public.crevibot_kb set title = $kbx026$보상형 광고 사용량 회복 — 광고를 보고 하루 사용량의 50% 회복$kbx026$, body = $kbx026$하루 CreviBot · 가디언 회원용 사용량이 부족할 때 보상형 광고를 보면 기본 일일 한도의 50%를 회복할 수 있어요(기본 하루 20,000 토큰 → +10,000 토큰, UTC 기준 하루 1회).

지금은 보상형 광고를 시험 운영 중이라 실제 광고는 재생되지 않고, 회복 버튼을 누르면 보상 획득·중도 닫기·광고 없음 중에서 결과를 골라 볼 수 있는 시험 화면이 열려요.

규칙:
- 기본 UTC 기준 하루 1회(하루 최대 5회까지 설정 가능), 기본 일일 한도의 50%를 회복해요.
- 보너스는 그 UTC 날짜에만 유효하고, 쓰지 않은 회복분은 다음 날로 이월되지 않아요.
- 광고를 중도에 닫거나 광고가 없으면 토큰은 0이에요.
- 새로고침·재접속·여러 기기로 같은 보상을 두 번 받을 수 없어요.
- CreviBot과 가디언 회원 사용량은 하나의 공통 일일 한도로 합산돼요. 그래서 PC와 모바일의 게이지가 똑같이 맞아요.
- 고객센터와 일반 블로그 기능은 광고를 보지 않아도 정상적으로 이용할 수 있어요.

사용량은 CreviBot 시트 → 사용량 탭이나 채팅 바로 아래 게이지에서 확인할 수 있어요.$kbx026$, updated_at = now()
 where slug = 'rewarded-ad-recovery' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$보상형 광고 사용량 회복 — 광고를 보고 하루 사용량의 50% 회복$kbx026$ or body is distinct from $kbx026$하루 CreviBot · 가디언 회원용 사용량이 부족할 때 보상형 광고를 보면 기본 일일 한도의 50%를 회복할 수 있어요(기본 하루 20,000 토큰 → +10,000 토큰, UTC 기준 하루 1회).

지금은 보상형 광고를 시험 운영 중이라 실제 광고는 재생되지 않고, 회복 버튼을 누르면 보상 획득·중도 닫기·광고 없음 중에서 결과를 골라 볼 수 있는 시험 화면이 열려요.

규칙:
- 기본 UTC 기준 하루 1회(하루 최대 5회까지 설정 가능), 기본 일일 한도의 50%를 회복해요.
- 보너스는 그 UTC 날짜에만 유효하고, 쓰지 않은 회복분은 다음 날로 이월되지 않아요.
- 광고를 중도에 닫거나 광고가 없으면 토큰은 0이에요.
- 새로고침·재접속·여러 기기로 같은 보상을 두 번 받을 수 없어요.
- CreviBot과 가디언 회원 사용량은 하나의 공통 일일 한도로 합산돼요. 그래서 PC와 모바일의 게이지가 똑같이 맞아요.
- 고객센터와 일반 블로그 기능은 광고를 보지 않아도 정상적으로 이용할 수 있어요.

사용량은 CreviBot 시트 → 사용량 탭이나 채팅 바로 아래 게이지에서 확인할 수 있어요.$kbx026$);

update public.crevibot_kb set title = $kbx026$Current system status — as of December 31, 2026$kbx026$, body = $kbx026$Public status as of December 31, 2026: CreviBot currently answers from Crevia’s official Knowledge Base — full public AI chat is coming soon; ads are off during the beta; no subscriptions — every member gets the same features for free; Google/GitHub sign-in is coming soon; email notifications are off; beta cap is 10 members; signup is open. This snapshot can change by admin decision.$kbx026$, updated_at = now()
 where slug = 'system-status' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$Current system status — as of December 31, 2026$kbx026$ or body is distinct from $kbx026$Public status as of December 31, 2026: CreviBot currently answers from Crevia’s official Knowledge Base — full public AI chat is coming soon; ads are off during the beta; no subscriptions — every member gets the same features for free; Google/GitHub sign-in is coming soon; email notifications are off; beta cap is 10 members; signup is open. This snapshot can change by admin decision.$kbx026$);

update public.crevibot_kb set title = $kbx026$현재 시스템 상태 — 2026년 12월 31일 기준$kbx026$, body = $kbx026$2026년 12월 31일 기준 공개 상태예요: CreviBot은 지금 Crevia 공식 지식베이스 기반으로 답하고, 전체 공개 AI 채팅은 곧 제공될 예정이에요; 광고는 베타 동안 꺼져 있어요; 요금제·구독 없음 — 모든 회원이 같은 기능을 무료로 이용할 수 있어요; Google/GitHub 로그인은 곧 제공될 예정이에요; 이메일 알림은 꺼져 있어요; 베타 정원은 10명이고 가입은 열려 있어요. 이 상태는 관리자의 결정으로 바뀔 수 있어요.$kbx026$, updated_at = now()
 where slug = 'system-status' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$현재 시스템 상태 — 2026년 12월 31일 기준$kbx026$ or body is distinct from $kbx026$2026년 12월 31일 기준 공개 상태예요: CreviBot은 지금 Crevia 공식 지식베이스 기반으로 답하고, 전체 공개 AI 채팅은 곧 제공될 예정이에요; 광고는 베타 동안 꺼져 있어요; 요금제·구독 없음 — 모든 회원이 같은 기능을 무료로 이용할 수 있어요; Google/GitHub 로그인은 곧 제공될 예정이에요; 이메일 알림은 꺼져 있어요; 베타 정원은 10명이고 가입은 열려 있어요. 이 상태는 관리자의 결정으로 바뀔 수 있어요.$kbx026$);

update public.crevibot_kb set title = $kbx026$Update history and status labels — available now, coming soon, changed$kbx026$, body = $kbx026$Every Crevia Knowledge Base entry carries a status: available now, coming soon (not available yet), changed (an older way that should not be used anymore) or historical (past record). As of December 31, 2026 — AVAILABLE NOW: mutual Friends, content-based recommendations, My Blog 2.0 (Edit Home, Manage Categories, Share Blog with QR), three honeybee avatars, scheduled posts, pinned posts (up to 3), polls, private comments, bookmark folders, Photo Gallery, On This Day, data export (JSON/HTML/TXT/ZIP), the CreviBot sheet with Support and Casual modes, opt-in CreviBot memory, art topic suggestions, CreviBot autonomy principles, and the Reasoning Engine. COMING SOON: full AI answers from CreviBot, Messages, AI auto-translate, Google Play/App Store/ONE store apps, official X auto-publish, CreviBot Offline. CHANGED: Crevia Plus (dropped — free + ads), Twitter-style check mark (replaced by the mint Official badge), @ handle prefix (replaced by »), DM/쪽지 wording (renamed to Messages). Ads are off during the beta.$kbx026$, updated_at = now()
 where slug = 'updates-changelog' and locale = 'en' and is_active = true
   and (title is distinct from $kbx026$Update history and status labels — available now, coming soon, changed$kbx026$ or body is distinct from $kbx026$Every Crevia Knowledge Base entry carries a status: available now, coming soon (not available yet), changed (an older way that should not be used anymore) or historical (past record). As of December 31, 2026 — AVAILABLE NOW: mutual Friends, content-based recommendations, My Blog 2.0 (Edit Home, Manage Categories, Share Blog with QR), three honeybee avatars, scheduled posts, pinned posts (up to 3), polls, private comments, bookmark folders, Photo Gallery, On This Day, data export (JSON/HTML/TXT/ZIP), the CreviBot sheet with Support and Casual modes, opt-in CreviBot memory, art topic suggestions, CreviBot autonomy principles, and the Reasoning Engine. COMING SOON: full AI answers from CreviBot, Messages, AI auto-translate, Google Play/App Store/ONE store apps, official X auto-publish, CreviBot Offline. CHANGED: Crevia Plus (dropped — free + ads), Twitter-style check mark (replaced by the mint Official badge), @ handle prefix (replaced by »), DM/쪽지 wording (renamed to Messages). Ads are off during the beta.$kbx026$);

update public.crevibot_kb set title = $kbx026$업데이트 내역과 상태 구분 — 지금 사용 가능·출시 예정·변경됨$kbx026$, body = $kbx026$Crevia 지식베이스의 모든 항목에는 상태가 붙어요: 지금 사용 가능, 출시 예정(아직 사용할 수 없어요), 변경됨(예전 방식이라 더 이상 쓰지 않아요), 과거 기록. 2026년 12월 31일 기준 — 지금 사용 가능: 상호 친구, 콘텐츠 기반 추천, My Blog 2.0(홈 편집, 카테고리 관리, QR 블로그 공유), 꿀벌 아바타 3종, 예약 발행, 고정 글(최대 3개), 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 내 데이터 내보내기(JSON/HTML/TXT/ZIP), 고객센터·일상 대화 모드가 있는 CreviBot 시트, 선택형 CreviBot 기억, 그림 주제 추천, CreviBot 자율 원칙, Reasoning Engine. 출시 예정: CreviBot 전체 AI 답변, 메시지, AI 자동 번역, 구글 플레이·앱스토어·원스토어 앱, 공식 X 자동 게시, CreviBot Offline. 변경됨: Crevia Plus(폐지 — 무료+광고), 트위터식 체크 마크(민트 Official 배지로 변경), @ 핸들 접두사(»로 변경), DM·쪽지 표현(메시지로 변경). 광고는 베타 동안 꺼져 있어요.$kbx026$, updated_at = now()
 where slug = 'updates-changelog' and locale = 'ko' and is_active = true
   and (title is distinct from $kbx026$업데이트 내역과 상태 구분 — 지금 사용 가능·출시 예정·변경됨$kbx026$ or body is distinct from $kbx026$Crevia 지식베이스의 모든 항목에는 상태가 붙어요: 지금 사용 가능, 출시 예정(아직 사용할 수 없어요), 변경됨(예전 방식이라 더 이상 쓰지 않아요), 과거 기록. 2026년 12월 31일 기준 — 지금 사용 가능: 상호 친구, 콘텐츠 기반 추천, My Blog 2.0(홈 편집, 카테고리 관리, QR 블로그 공유), 꿀벌 아바타 3종, 예약 발행, 고정 글(최대 3개), 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 내 데이터 내보내기(JSON/HTML/TXT/ZIP), 고객센터·일상 대화 모드가 있는 CreviBot 시트, 선택형 CreviBot 기억, 그림 주제 추천, CreviBot 자율 원칙, Reasoning Engine. 출시 예정: CreviBot 전체 AI 답변, 메시지, AI 자동 번역, 구글 플레이·앱스토어·원스토어 앱, 공식 X 자동 게시, CreviBot Offline. 변경됨: Crevia Plus(폐지 — 무료+광고), 트위터식 체크 마크(민트 Official 배지로 변경), @ 핸들 접두사(»로 변경), DM·쪽지 표현(메시지로 변경). 광고는 베타 동안 꺼져 있어요.$kbx026$);

-- Self-check: no active user-facing KB row may still contain developer/cost jargon.
do $$
declare
  v_bad integer;
  v_list text;
begin
  select count(*), coalesce(string_agg(slug || '/' || locale, ', '), '')
    into v_bad, v_list
  from public.crevibot_kb
  where is_active = true
    and (title || E'\n' || coalesce(body, '')) ~* '($0|0원|zero cost|free tier|무료 티어|no extra cost|추가 비용|API 비용|API cost|유료 API|paid API|솔직한 안내|Honest note|real LLM|실제 LLM|mock_ai|dev report|개발 보고|테스트 결과|test result|모의 테스트|시뮬레이션 권고|운영 비용|서버 비용|개발 비용|테스트 모드|test mode|\mmock\M|모의|\mAPI\M|유료|\mpaid\M)';
  if v_bad > 0 then
    raise exception '026: % active crevibot_kb row(s) still contain developer/cost copy: %', v_bad, v_list;
  end if;
end $$;

-- Self-check result marker (for the apply log).
do $$
begin
  perform set_config('app.clean_copy_ok_026', 'true', true);
end $$;
select '026.clean_copy_ok' as check, current_setting('app.clean_copy_ok_026', true) as value;
