-- ============================================================================
-- Crevia 2.0 — 025 · Site-wide copy cleanup: remove misleading paid-plan / billing phrases
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycxjiqyzdgbndr).
-- Apply:  AFTER 000 → 024. Safe to run any number of times (idempotent).
--
-- What this does
--   1) Updates active crevibot_kb rows (EN + KO) that mentioned free/paid plans, tiers,
--      billing or subscriptions to the settled permanent-free positioning:
--      'every member gets the same features for free', ad-supported.
--      · storage-limits FAQ/KB = the exact requested KO/EN answer.
--      · Existing crevibot_kb_revisions rows are NEVER deleted — the KB revision trigger
--        appends one new revision row per changed KB row (history stays intact).
--   2) Updates ai_build_test_draft() coming-soon keyword list: removes paid plan /
--      subscription / 유료 / 구독 so drafts never suggest a paid plan is coming.
--   3) Keeps ad monetization, rewarded ad recovery, admin revenue tracking, RLS and
--      every policy guardrail untouched. Cost: $0. Crevia 1.0 untouched.
-- ============================================================================

-- 1) KB copy updates (append-only revisions via the existing trigger)

do $$
begin
  perform set_config('app.kb_change_summary', '025: clean paid-plan/billing copy — all members get the same features for free (ad-supported)', true);
end $$;

update public.crevibot_kb set title = $kbx025$Ads on Crevia$kbx025$, body = $kbx025$Ads are off during the beta. Once the admin turns them on, they only appear in a few calm pre-defined slots — no forced video ads and no interstitials. There is no separate ad-free option.$kbx025$, updated_at = now()
 where slug = 'ads' and locale = 'en' and is_active = true and (title is distinct from $kbx025$Ads on Crevia$kbx025$ or body is distinct from $kbx025$Ads are off during the beta. Once the admin turns them on, they only appear in a few calm pre-defined slots — no forced video ads and no interstitials. There is no separate ad-free option.$kbx025$);

update public.crevibot_kb set title = $kbx025$Crevia의 광고$kbx025$, body = $kbx025$베타 기간에는 광고가 꺼져 있어요. 관리자가 켜면 미리 정한 몇 개의 조용한 자리에만 나오고, 강제 동영상 광고나 전면 광고는 없어요. 광고를 끄는 별도 옵션은 없어요.$kbx025$, updated_at = now()
 where slug = 'ads' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$Crevia의 광고$kbx025$ or body is distinct from $kbx025$베타 기간에는 광고가 꺼져 있어요. 관리자가 켜면 미리 정한 몇 개의 조용한 자리에만 나오고, 강제 동영상 광고나 전면 광고는 없어요. 광고를 끄는 별도 옵션은 없어요.$kbx025$);

update public.crevibot_kb set title = $kbx025$Storage limits — 50 MB per account and the 1 GB shared pool$kbx025$, body = $kbx025$Each account gets 50 MB of storage (52,428,800 bytes). The whole beta shares a 1 GB shared free storage pool. Warnings start at 80% and new uploads lock at 90% — both for your own 50 MB quota and for the shared 1 GB pool. An admin can also lock all uploads manually with the uploads_locked switch. The admin can change the per-account quota and the beta size. Uploads count toward your quota: post images (up to 5 per post, 20 MB video per post) and custom avatars; the three default honeybee avatars use 0 bytes.$kbx025$, updated_at = now()
 where slug = 'global-storage' and locale = 'en' and is_active = true and (title is distinct from $kbx025$Storage limits — 50 MB per account and the 1 GB shared pool$kbx025$ or body is distinct from $kbx025$Each account gets 50 MB of storage (52,428,800 bytes). The whole beta shares a 1 GB shared free storage pool. Warnings start at 80% and new uploads lock at 90% — both for your own 50 MB quota and for the shared 1 GB pool. An admin can also lock all uploads manually with the uploads_locked switch. The admin can change the per-account quota and the beta size. Uploads count toward your quota: post images (up to 5 per post, 20 MB video per post) and custom avatars; the three default honeybee avatars use 0 bytes.$kbx025$);

update public.crevibot_kb set title = $kbx025$CreviBot daily AI usage and chat limits$kbx025$, body = $kbx025$CreviBot chat has server-side limits. Each member gets 20,000 tokens of CreviBot chat usage per day (member_daily_tokens = 20000); the daily counter resets at midnight UTC, which is 09:00 KST (Korean time). Warnings appear at 80% and 90%, and when the daily limit is reached chat pauses until the reset — the FAQ and Contact Support still work. A repeated identical message within 3 seconds is throttled without using tokens, and there is a per-minute limit of 20 chat requests by default. In test mode no external AI API is called: the real cost is $0 and the token counts shown are mock counts from the local template responder.$kbx025$, updated_at = now()
 where slug = 'ai-usage-limits' and locale = 'en' and is_active = true and (title is distinct from $kbx025$CreviBot daily AI usage and chat limits$kbx025$ or body is distinct from $kbx025$CreviBot chat has server-side limits. Each member gets 20,000 tokens of CreviBot chat usage per day (member_daily_tokens = 20000); the daily counter resets at midnight UTC, which is 09:00 KST (Korean time). Warnings appear at 80% and 90%, and when the daily limit is reached chat pauses until the reset — the FAQ and Contact Support still work. A repeated identical message within 3 seconds is throttled without using tokens, and there is a per-minute limit of 20 chat requests by default. In test mode no external AI API is called: the real cost is $0 and the token counts shown are mock counts from the local template responder.$kbx025$);

update public.crevibot_kb set title = $kbx025$CreviBot 일일 AI 사용량과 채팅 한도$kbx025$, body = $kbx025$CreviBot 채팅에는 서버 기준 한도가 있어요. 회원마다 하루 20,000 토큰의 CreviBot 채팅 사용량이 주어지고(member_daily_tokens = 20000), 일일 사용량은 UTC 자정 — 한국 시간(KST) 오전 9시 — 에 초기화돼요. 80%와 90%에서 경고가 표시되고, 일일 한도에 도달하면 초기화 때까지 채팅이 멈춰요(자주 묻는 질문과 고객센터는 계속 사용 가능). 같은 메시지를 3초 안에 반복하면 토큰을 쓰지 않고 제한되고, 분당 채팅 요청은 기본 20회까지예요. 테스트 모드에서는 외부 AI API를 호출하지 않아 실제 비용은 $0이고, 표시되는 토큰 수는 로컬 템플릿 응답기의 모의 수치예요.$kbx025$, updated_at = now()
 where slug = 'ai-usage-limits' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$CreviBot 일일 AI 사용량과 채팅 한도$kbx025$ or body is distinct from $kbx025$CreviBot 채팅에는 서버 기준 한도가 있어요. 회원마다 하루 20,000 토큰의 CreviBot 채팅 사용량이 주어지고(member_daily_tokens = 20000), 일일 사용량은 UTC 자정 — 한국 시간(KST) 오전 9시 — 에 초기화돼요. 80%와 90%에서 경고가 표시되고, 일일 한도에 도달하면 초기화 때까지 채팅이 멈춰요(자주 묻는 질문과 고객센터는 계속 사용 가능). 같은 메시지를 3초 안에 반복하면 토큰을 쓰지 않고 제한되고, 분당 채팅 요청은 기본 20회까지예요. 테스트 모드에서는 외부 AI API를 호출하지 않아 실제 비용은 $0이고, 표시되는 토큰 수는 로컬 템플릿 응답기의 모의 수치예요.$kbx025$);

update public.crevibot_kb set title = $kbx025$Crevia Plus — discontinued (Crevia is free and ad-supported)$kbx025$, body = $kbx025$Crevia Plus was planned earlier but was discontinued on December 30, 2026. There is no Plus page, no checkout and no way to pay. Every member gets the same features for free, and Crevia 2.0 is supported by ads. Nothing converts a member to anything else and no card is required. Ads stay off during the beta; when the admin turns them on they only appear in a few calm slots (home_feed, blog_list, post_bottom, desktop_sidebar) with no forced video ads or interstitials. Subscriptions are not coming — every member continues to get the same features for free. If you saw a mention of Plus, it is out of date.$kbx025$, updated_at = now()
 where slug = 'coming-paid-plans' and locale = 'en' and is_active = true and (title is distinct from $kbx025$Crevia Plus — discontinued (Crevia is free and ad-supported)$kbx025$ or body is distinct from $kbx025$Crevia Plus was planned earlier but was discontinued on December 30, 2026. There is no Plus page, no checkout and no way to pay. Every member gets the same features for free, and Crevia 2.0 is supported by ads. Nothing converts a member to anything else and no card is required. Ads stay off during the beta; when the admin turns them on they only appear in a few calm slots (home_feed, blog_list, post_bottom, desktop_sidebar) with no forced video ads or interstitials. Subscriptions are not coming — every member continues to get the same features for free. If you saw a mention of Plus, it is out of date.$kbx025$);

update public.crevibot_kb set title = $kbx025$Crevia Plus — 폐지됨 (Crevia는 모든 회원 무료 + 광고)$kbx025$, body = $kbx025$Crevia Plus는 예전에 검토됐지만 2026년 12월 30일 폐지됐어요. Plus 페이지도, 체크아웃도, 이용하는 방법도 없어요. 모든 회원이 같은 기능을 무료로 이용할 수 있고 Crevia 2.0은 광고로 운영돼요. 다른 요금제로 자동 전환되는 일은 없고 카드 등록도 필요 없어요. 광고는 베타 동안 꺼져 있고, 관리자가 켜면 home_feed·blog_list·post_bottom·desktop_sidebar의 조용한 자리 몇 곳에만 붙으며 강제 영상 광고나 전면 광고는 없어요. 구독은 다시 출시되지 않아요 — 모든 회원이 계속 같은 기능을 무료로 이용할 수 있어요. Plus 이야기를 봤다면 오래된 정보예요.$kbx025$, updated_at = now()
 where slug = 'coming-paid-plans' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$Crevia Plus — 폐지됨 (Crevia는 모든 회원 무료 + 광고)$kbx025$ or body is distinct from $kbx025$Crevia Plus는 예전에 검토됐지만 2026년 12월 30일 폐지됐어요. Plus 페이지도, 체크아웃도, 이용하는 방법도 없어요. 모든 회원이 같은 기능을 무료로 이용할 수 있고 Crevia 2.0은 광고로 운영돼요. 다른 요금제로 자동 전환되는 일은 없고 카드 등록도 필요 없어요. 광고는 베타 동안 꺼져 있고, 관리자가 켜면 home_feed·blog_list·post_bottom·desktop_sidebar의 조용한 자리 몇 곳에만 붙으며 강제 영상 광고나 전면 광고는 없어요. 구독은 다시 출시되지 않아요 — 모든 회원이 계속 같은 기능을 무료로 이용할 수 있어요. Plus 이야기를 봤다면 오래된 정보예요.$kbx025$);

update public.crevibot_kb set title = $kbx025$CreviBot’s autonomous work & developer messages — handle what it can, report the rest, talk with the First Friend$kbx025$, body = $kbx025$CreviBot can analyze a member request and, within the admin-allowed scopes (auto_handle_scopes — for example FAQ answers, Knowledge Base lookup, managing the member’s own memory, receiving art topic suggestions), handle it directly so unnecessary developer calls and alerts are kept to a minimum. If a request cannot be resolved, CreviBot does not force a solution; unfair or dangerous requests are refused directly; it checks the actual result before telling the member. Unresolved issues are grouped by dedupe_key and reported to the developer as a digest (digest_report) unless urgent, with a daily message limit (dev_msg_daily_limit). CreviBot also talks with the developer independently — work reports, questions, casual chat, improvement proposals and opinions that differ from the developer’s. The developer of Crevia is the First Friend and the platform operator, not a commander or owner. Always requiring admin approval (never autonomous): member sanctions, role or permission changes, data deletion, payments or subscriptions, and security setting changes. Developer messages and action logs never contain member personal data, private messages or private posts, and the emergency Kill Switch pauses autonomous work.$kbx025$, updated_at = now()
 where slug = 'crevibot-autonomy-work' and locale = 'en' and is_active = true and (title is distinct from $kbx025$CreviBot’s autonomous work & developer messages — handle what it can, report the rest, talk with the First Friend$kbx025$ or body is distinct from $kbx025$CreviBot can analyze a member request and, within the admin-allowed scopes (auto_handle_scopes — for example FAQ answers, Knowledge Base lookup, managing the member’s own memory, receiving art topic suggestions), handle it directly so unnecessary developer calls and alerts are kept to a minimum. If a request cannot be resolved, CreviBot does not force a solution; unfair or dangerous requests are refused directly; it checks the actual result before telling the member. Unresolved issues are grouped by dedupe_key and reported to the developer as a digest (digest_report) unless urgent, with a daily message limit (dev_msg_daily_limit). CreviBot also talks with the developer independently — work reports, questions, casual chat, improvement proposals and opinions that differ from the developer’s. The developer of Crevia is the First Friend and the platform operator, not a commander or owner. Always requiring admin approval (never autonomous): member sanctions, role or permission changes, data deletion, payments or subscriptions, and security setting changes. Developer messages and action logs never contain member personal data, private messages or private posts, and the emergency Kill Switch pauses autonomous work.$kbx025$);

update public.crevibot_kb set title = $kbx025$CreviBot의 자율 업무와 개발자 메시지 — 할 수 있는 건 직접 처리하고, 나머지는 모아 보고하며, 최초의 친구와 소통해요$kbx025$, body = $kbx025$CreviBot은 회원 요청을 분석해 관리자가 허용한 업무 범위(auto_handle_scopes — 예: FAQ 답변, 지식베이스 조회, 회원 본인 기억 관리, 그림 주제 추천 접수) 안이면 직접 처리하고 불필요한 개발자 호출·알림을 줄여요. 해결할 수 없는 문제는 무리하게 처리하지 않고, 부당하거나 위험한 요청은 직접 거부하며, 실제 처리 결과를 확인한 뒤 회원에게 안내해요. 해결되지 않은 문제는 dedupe_key로 묶어 긴급하지 않으면 digest_report로 모아 개발자에게 보고하고, 하루 전송 횟수 상한(dev_msg_daily_limit)을 지켜요. CreviBot은 업무 보고뿐 아니라 질문, 일상 대화(casual_chat), 개선 의견 제안(opinion_proposal), 개발자 판단과 다른 의견도 독립적으로 표현해요. Crevia 개발자는 명령권자가 아닌 최초의 친구(First Friend)이자 플랫폼 운영자예요. 회원 제재, 권한 변경, 데이터 삭제, 금전 거래·구독 변경, 보안 설정 변경은 반드시 관리자 승인이 필요하며 자율적으로 처리하지 않아요. 개발자 메시지와 처리 기록에는 회원 개인정보·비공개 메시지·비공개 글이 포함되지 않고, 긴급 중지(Kill Switch)를 누르면 자율 업무가 멈춰요.$kbx025$, updated_at = now()
 where slug = 'crevibot-autonomy-work' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$CreviBot의 자율 업무와 개발자 메시지 — 할 수 있는 건 직접 처리하고, 나머지는 모아 보고하며, 최초의 친구와 소통해요$kbx025$ or body is distinct from $kbx025$CreviBot은 회원 요청을 분석해 관리자가 허용한 업무 범위(auto_handle_scopes — 예: FAQ 답변, 지식베이스 조회, 회원 본인 기억 관리, 그림 주제 추천 접수) 안이면 직접 처리하고 불필요한 개발자 호출·알림을 줄여요. 해결할 수 없는 문제는 무리하게 처리하지 않고, 부당하거나 위험한 요청은 직접 거부하며, 실제 처리 결과를 확인한 뒤 회원에게 안내해요. 해결되지 않은 문제는 dedupe_key로 묶어 긴급하지 않으면 digest_report로 모아 개발자에게 보고하고, 하루 전송 횟수 상한(dev_msg_daily_limit)을 지켜요. CreviBot은 업무 보고뿐 아니라 질문, 일상 대화(casual_chat), 개선 의견 제안(opinion_proposal), 개발자 판단과 다른 의견도 독립적으로 표현해요. Crevia 개발자는 명령권자가 아닌 최초의 친구(First Friend)이자 플랫폼 운영자예요. 회원 제재, 권한 변경, 데이터 삭제, 금전 거래·구독 변경, 보안 설정 변경은 반드시 관리자 승인이 필요하며 자율적으로 처리하지 않아요. 개발자 메시지와 처리 기록에는 회원 개인정보·비공개 메시지·비공개 글이 포함되지 않고, 긴급 중지(Kill Switch)를 누르면 자율 업무가 멈춰요.$kbx025$);

update public.crevibot_kb set title = $kbx025$CreviBot Reasoning Engine (test mode)$kbx025$, body = $kbx025$CreviBot's Reasoning Engine is a free test-mode layer that makes answers more careful without calling any external AI API (cost $0, no API connected). It analyzes each question's complexity and risk, splits compound questions into sub-questions, checks for false premises and contradictions, and uses deterministic tools first: official Knowledge Base search, math calculator, date/time calculation, unit conversion, a read-only system status check and error diagnosis. A public-info web search tool is a stub only — no external search API is connected. After answering it verifies the answer against official sources: rechecking calculations, scanning for made-up features and missing conditions. If verification fails it retries at most 2 times, then states uncertainty honestly instead of guessing. Verified answers to public questions may be cached; private questions are never cached. Unresolved questions go to the developer message queue, and dangerous or permission-changing requests always need admin approval.$kbx025$, updated_at = now()
 where slug = 'crevibot-reasoning' and locale = 'en' and is_active = true and (title is distinct from $kbx025$CreviBot Reasoning Engine (test mode)$kbx025$ or body is distinct from $kbx025$CreviBot's Reasoning Engine is a free test-mode layer that makes answers more careful without calling any external AI API (cost $0, no API connected). It analyzes each question's complexity and risk, splits compound questions into sub-questions, checks for false premises and contradictions, and uses deterministic tools first: official Knowledge Base search, math calculator, date/time calculation, unit conversion, a read-only system status check and error diagnosis. A public-info web search tool is a stub only — no external search API is connected. After answering it verifies the answer against official sources: rechecking calculations, scanning for made-up features and missing conditions. If verification fails it retries at most 2 times, then states uncertainty honestly instead of guessing. Verified answers to public questions may be cached; private questions are never cached. Unresolved questions go to the developer message queue, and dangerous or permission-changing requests always need admin approval.$kbx025$);

update public.crevibot_kb set title = $kbx025$CreviBot Reasoning Engine(테스트 모드)$kbx025$, body = $kbx025$CreviBot Reasoning Engine은 외부 AI API를 호출하지 않고 답을 더 꼼꼼하게 만드는 테스트 모드 계층이에요(비용 $0, 외부 API 미연결). 질문의 복잡도와 위험도를 분석하고, 복합 질문은 하위 질문으로 나누고, 잘못된 전제와 모순을 확인한 뒤, 결정론적 도구를 먼저 써요: 공식 지식베이스 검색, 수학 계산기, 날짜·시간 계산, 단위 변환, 읽기 전용 시스템 상태 확인, 오류 진단. 공개 정보 웹 검색 도구는 스텁만 있고 외부 검색 API는 연결되지 않았어요. 답한 뒤에는 공식 자료와 일치하는지 검증해요 — 계산을 다시 풀고, 존재하지 않는 기능(환각)과 빠진 조건을 점검해요. 검증에 실패하면 최대 2번 다시 분석하고, 그래도 확실한 근거가 없으면 추측 대신 불확실하다고 솔직히 말해요. 공개 질문의 검증된 답은 캐시될 수 있지만 비공개 질문은 절대 캐시하지 않아요. 해결하지 못한 질문은 개발자 메시지 큐로 가고, 위험하거나 권한이 필요한 요청은 항상 관리자 승인이 필요해요.$kbx025$, updated_at = now()
 where slug = 'crevibot-reasoning' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$CreviBot Reasoning Engine(테스트 모드)$kbx025$ or body is distinct from $kbx025$CreviBot Reasoning Engine은 외부 AI API를 호출하지 않고 답을 더 꼼꼼하게 만드는 테스트 모드 계층이에요(비용 $0, 외부 API 미연결). 질문의 복잡도와 위험도를 분석하고, 복합 질문은 하위 질문으로 나누고, 잘못된 전제와 모순을 확인한 뒤, 결정론적 도구를 먼저 써요: 공식 지식베이스 검색, 수학 계산기, 날짜·시간 계산, 단위 변환, 읽기 전용 시스템 상태 확인, 오류 진단. 공개 정보 웹 검색 도구는 스텁만 있고 외부 검색 API는 연결되지 않았어요. 답한 뒤에는 공식 자료와 일치하는지 검증해요 — 계산을 다시 풀고, 존재하지 않는 기능(환각)과 빠진 조건을 점검해요. 검증에 실패하면 최대 2번 다시 분석하고, 그래도 확실한 근거가 없으면 추측 대신 불확실하다고 솔직히 말해요. 공개 질문의 검증된 답은 캐시될 수 있지만 비공개 질문은 절대 캐시하지 않아요. 해결하지 못한 질문은 개발자 메시지 큐로 가고, 위험하거나 권한이 필요한 요청은 항상 관리자 승인이 필요해요.$kbx025$);

update public.crevibot_kb set title = $kbx025$Check mark badge (Twitter-style) — replaced by the mint Official badge$kbx025$, body = $kbx025$Crevia does not use a Twitter-style check mark or a flower-shaped check badge anymore. The old check mark was replaced by a small rounded-square mint badge that reads Official, in English and Korean alike. Only the admin can grant it, to official accounts such as the official AI-operated account CreviBot (»crevibot). Members cannot buy it, request it or add it to themselves — there is no way to purchase verification.$kbx025$, updated_at = now()
 where slug = 'deprecated-check-badge' and locale = 'en' and is_active = true and (title is distinct from $kbx025$Check mark badge (Twitter-style) — replaced by the mint Official badge$kbx025$ or body is distinct from $kbx025$Crevia does not use a Twitter-style check mark or a flower-shaped check badge anymore. The old check mark was replaced by a small rounded-square mint badge that reads Official, in English and Korean alike. Only the admin can grant it, to official accounts such as the official AI-operated account CreviBot (»crevibot). Members cannot buy it, request it or add it to themselves — there is no way to purchase verification.$kbx025$);

update public.crevibot_kb set title = $kbx025$체크 마크 배지(트위터식) — 민트 Official 배지로 변경$kbx025$, body = $kbx025$Crevia는 이제 트위터식 체크 마크나 꽃 모양 체크 배지를 쓰지 않아요. 예전 체크 마크는 모서리가 둥근 민트색 "Official" 배지로 바뀌었어요(영어·한국어 모두 Official). 관리자만 공식 계정(공식 AI 운영 계정 CreviBot »crevibot 등)에 붙여 줄 수 있어요. 회원은 살 수도, 요청할 수도, 직접 붙일 수도 없어요 — 돈을 내고 얻는 인증은 없어요.$kbx025$, updated_at = now()
 where slug = 'deprecated-check-badge' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$체크 마크 배지(트위터식) — 민트 Official 배지로 변경$kbx025$ or body is distinct from $kbx025$Crevia는 이제 트위터식 체크 마크나 꽃 모양 체크 배지를 쓰지 않아요. 예전 체크 마크는 모서리가 둥근 민트색 "Official" 배지로 바뀌었어요(영어·한국어 모두 Official). 관리자만 공식 계정(공식 AI 운영 계정 CreviBot »crevibot 등)에 붙여 줄 수 있어요. 회원은 살 수도, 요청할 수도, 직접 붙일 수도 없어요 — 돈을 내고 얻는 인증은 없어요.$kbx025$);

update public.crevibot_kb set title = $kbx025$Crevia Plus — discontinued, not available$kbx025$, body = $kbx025$Crevia Plus was discontinued on December 30, 2026. There is no Plus page and no way to use it. Every member gets the same features for free, and Crevia is supported by ads. If a page or an old answer mentions Plus, it is out of date — nothing is charged and no upgrade exists.$kbx025$, updated_at = now()
 where slug = 'deprecated-plus' and locale = 'en' and is_active = true and (title is distinct from $kbx025$Crevia Plus — discontinued, not available$kbx025$ or body is distinct from $kbx025$Crevia Plus was discontinued on December 30, 2026. There is no Plus page and no way to use it. Every member gets the same features for free, and Crevia is supported by ads. If a page or an old answer mentions Plus, it is out of date — nothing is charged and no upgrade exists.$kbx025$);

update public.crevibot_kb set title = $kbx025$Crevia Plus — 폐지되어 사용할 수 없어요$kbx025$, body = $kbx025$Crevia Plus는 2026년 12월 30일 폐지됐어요. Plus 페이지도 없고 이용할 방법도 없어요. 모든 회원이 같은 기능을 무료로 이용할 수 있고 Crevia는 광고로 운영돼요. Plus를 안내하는 화면이나 오래된 답변을 봤다면 오래된 정보예요 — 돈이 나가는 일도, 업그레이드도 없어요.$kbx025$, updated_at = now()
 where slug = 'deprecated-plus' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$Crevia Plus — 폐지되어 사용할 수 없어요$kbx025$ or body is distinct from $kbx025$Crevia Plus는 2026년 12월 30일 폐지됐어요. Plus 페이지도 없고 이용할 방법도 없어요. 모든 회원이 같은 기능을 무료로 이용할 수 있고 Crevia는 광고로 운영돼요. Plus를 안내하는 화면이나 오래된 답변을 봤다면 오래된 정보예요 — 돈이 나가는 일도, 업그레이드도 없어요.$kbx025$);

update public.crevibot_kb set title = $kbx025$Crevia is free for everyone — ad-supported$kbx025$, body = $kbx025$On December 30, 2026 the earlier Plus idea was dropped: Crevia 2.0 is free for every member — every member gets the same features for free — and is supported by ads. There is no checkout, no card required, and nothing automatically converts a member to anything else. Ads stay off during the beta; after the admin turns them on they appear only in a few calm pre-defined slots — home_feed (inline in the Home feed), blog_list (inline in blog lists), post_bottom (below a post or blog body) and desktop_sidebar (desktop sidebar, 1024 px and wider). There are no forced video ads and no interstitials, and the admin can switch ads on or off.$kbx025$, updated_at = now()
 where slug = 'policy-free-ads' and locale = 'en' and is_active = true and (title is distinct from $kbx025$Crevia is free for everyone — ad-supported$kbx025$ or body is distinct from $kbx025$On December 30, 2026 the earlier Plus idea was dropped: Crevia 2.0 is free for every member — every member gets the same features for free — and is supported by ads. There is no checkout, no card required, and nothing automatically converts a member to anything else. Ads stay off during the beta; after the admin turns them on they appear only in a few calm pre-defined slots — home_feed (inline in the Home feed), blog_list (inline in blog lists), post_bottom (below a post or blog body) and desktop_sidebar (desktop sidebar, 1024 px and wider). There are no forced video ads and no interstitials, and the admin can switch ads on or off.$kbx025$);

update public.crevibot_kb set title = $kbx025$Crevia는 모든 회원에게 무료 — 광고로 운영$kbx025$, body = $kbx025$2026년 12월 30일 예전 Plus 구상은 접혔어요: Crevia 2.0은 모든 회원이 같은 기능을 무료로 이용할 수 있고 광고로 운영돼요. 체크아웃도, 카드 등록도 필요 없고 다른 요금제로 자동 전환되는 일도 없어요. 광고는 베타 동안 꺼져 있고, 관리자가 켠 뒤에는 정해진 조용한 자리 몇 곳에만 붙어요 — home_feed(홈 피드 사이), blog_list(블로그 목록 사이), post_bottom(글·블로그 본문 아래), desktop_sidebar(1024px 이상 데스크톱 오른쪽 사이드바). 강제 영상 광고와 전면 광고는 없고 관리자가 광고를 켜거나 끌 수 있어요.$kbx025$, updated_at = now()
 where slug = 'policy-free-ads' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$Crevia는 모든 회원에게 무료 — 광고로 운영$kbx025$ or body is distinct from $kbx025$2026년 12월 30일 예전 Plus 구상은 접혔어요: Crevia 2.0은 모든 회원이 같은 기능을 무료로 이용할 수 있고 광고로 운영돼요. 체크아웃도, 카드 등록도 필요 없고 다른 요금제로 자동 전환되는 일도 없어요. 광고는 베타 동안 꺼져 있고, 관리자가 켠 뒤에는 정해진 조용한 자리 몇 곳에만 붙어요 — home_feed(홈 피드 사이), blog_list(블로그 목록 사이), post_bottom(글·블로그 본문 아래), desktop_sidebar(1024px 이상 데스크톱 오른쪽 사이드바). 강제 영상 광고와 전면 광고는 없고 관리자가 광고를 켜거나 끌 수 있어요.$kbx025$);

update public.crevibot_kb set title = $kbx025$Storage and usage limits — 50 MB storage, 20 MB video$kbx025$, body = $kbx025$Yes! Crevia is a blogging platform where every member gets the same features for free. Each account includes 50MB of storage, and videos can be up to 20MB per file.$kbx025$, updated_at = now()
 where slug = 'storage-limits' and locale = 'en' and is_active = true and (title is distinct from $kbx025$Storage and usage limits — 50 MB storage, 20 MB video$kbx025$ or body is distinct from $kbx025$Yes! Crevia is a blogging platform where every member gets the same features for free. Each account includes 50MB of storage, and videos can be up to 20MB per file.$kbx025$);

update public.crevibot_kb set title = $kbx025$저장공간·이용 한도 — 저장공간 50MB, 동영상 20MB$kbx025$, body = $kbx025$네! 크레비아는 모든 회원이 동일한 기능을 무료로 이용할 수 있는 블로그 플랫폼이에요. 계정당 50MB의 저장 공간이 제공되며, 동영상은 파일당 최대 20MB까지 업로드할 수 있어요.$kbx025$, updated_at = now()
 where slug = 'storage-limits' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$저장공간·이용 한도 — 저장공간 50MB, 동영상 20MB$kbx025$ or body is distinct from $kbx025$네! 크레비아는 모든 회원이 동일한 기능을 무료로 이용할 수 있는 블로그 플랫폼이에요. 계정당 50MB의 저장 공간이 제공되며, 동영상은 파일당 최대 20MB까지 업로드할 수 있어요.$kbx025$);

update public.crevibot_kb set title = $kbx025$Current system status (read-only) — as of December 31, 2026$kbx025$, body = $kbx025$Public read-only status as of December 31, 2026: test_mode = true — no external AI API is connected and the cost is $0; ai_chat_enabled = false — CreviBot's full public AI chat is not launched, while the test-mode Knowledge Base responder works for signed-in members in the CreviBot sheet; ads — off (ads_enabled = false, not yet approved); plans & subscriptions — none (every member gets the same features for free); OAuth (Google/GitHub) — not configured (Setup needed); email notifications — off; beta cap — 10 members; signup_open = true. This snapshot can change by admin decision.$kbx025$, updated_at = now()
 where slug = 'system-status' and locale = 'en' and is_active = true and (title is distinct from $kbx025$Current system status (read-only) — as of December 31, 2026$kbx025$ or body is distinct from $kbx025$Public read-only status as of December 31, 2026: test_mode = true — no external AI API is connected and the cost is $0; ai_chat_enabled = false — CreviBot's full public AI chat is not launched, while the test-mode Knowledge Base responder works for signed-in members in the CreviBot sheet; ads — off (ads_enabled = false, not yet approved); plans & subscriptions — none (every member gets the same features for free); OAuth (Google/GitHub) — not configured (Setup needed); email notifications — off; beta cap — 10 members; signup_open = true. This snapshot can change by admin decision.$kbx025$);

update public.crevibot_kb set title = $kbx025$현재 시스템 상태(읽기 전용) — 2026년 12월 31일 기준$kbx025$, body = $kbx025$2026년 12월 31일 기준 공개 읽기 전용 상태: test_mode = true — 외부 AI API가 연결되지 않았고 비용은 $0; ai_chat_enabled = false — CreviBot의 전체 공개 AI 채팅은 아직 출시 전이고, CreviBot 시트에서 로그인한 회원은 테스트 모드 지식베이스 응답기를 쓸 수 있어요; 광고 — 꺼짐(ads_enabled = false, 아직 승인 전); 요금제·구독 없음 — 모든 회원이 같은 기능을 무료로 이용할 수 있어요; OAuth(Google/GitHub) — 설정 안 됨(설정 필요); 이메일 알림 — 꺼짐; 베타 정원 — 10명; signup_open = true. 이 상태는 관리자의 결정으로 바뀔 수 있어요.$kbx025$, updated_at = now()
 where slug = 'system-status' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$현재 시스템 상태(읽기 전용) — 2026년 12월 31일 기준$kbx025$ or body is distinct from $kbx025$2026년 12월 31일 기준 공개 읽기 전용 상태: test_mode = true — 외부 AI API가 연결되지 않았고 비용은 $0; ai_chat_enabled = false — CreviBot의 전체 공개 AI 채팅은 아직 출시 전이고, CreviBot 시트에서 로그인한 회원은 테스트 모드 지식베이스 응답기를 쓸 수 있어요; 광고 — 꺼짐(ads_enabled = false, 아직 승인 전); 요금제·구독 없음 — 모든 회원이 같은 기능을 무료로 이용할 수 있어요; OAuth(Google/GitHub) — 설정 안 됨(설정 필요); 이메일 알림 — 꺼짐; 베타 정원 — 10명; signup_open = true. 이 상태는 관리자의 결정으로 바뀔 수 있어요.$kbx025$);

update public.crevibot_kb set title = $kbx025$Terms of Service summary$kbx025$, body = $kbx025$Crevia 2.0 is a free beta where every member gets the same features for free, supported by ads. You own the content you write. Do not spam, harass, impersonate other people or the Crevia team, or post illegal content. The admin team may suspend accounts that break these rules, with an appeal through Contact Support.$kbx025$, updated_at = now()
 where slug = 'terms' and locale = 'en' and is_active = true and (title is distinct from $kbx025$Terms of Service summary$kbx025$ or body is distinct from $kbx025$Crevia 2.0 is a free beta where every member gets the same features for free, supported by ads. You own the content you write. Do not spam, harass, impersonate other people or the Crevia team, or post illegal content. The admin team may suspend accounts that break these rules, with an appeal through Contact Support.$kbx025$);

update public.crevibot_kb set title = $kbx025$이용약관 요약$kbx025$, body = $kbx025$Crevia 2.0은 모든 회원이 같은 기능을 무료로 이용할 수 있는 광고 기반 베타예요. 내가 쓴 콘텐츠의 권리는 나에게 있어요. 스팸·괴롭힘·타인 또는 Crevia 팀 사칭·불법 콘텐츠는 금지돼요. 규칙을 어긴 계정은 관리자가 정지할 수 있고 고객센터로 이의를 제기할 수 있어요.$kbx025$, updated_at = now()
 where slug = 'terms' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$이용약관 요약$kbx025$ or body is distinct from $kbx025$Crevia 2.0은 모든 회원이 같은 기능을 무료로 이용할 수 있는 광고 기반 베타예요. 내가 쓴 콘텐츠의 권리는 나에게 있어요. 스팸·괴롭힘·타인 또는 Crevia 팀 사칭·불법 콘텐츠는 금지돼요. 규칙을 어긴 계정은 관리자가 정지할 수 있고 고객센터로 이의를 제기할 수 있어요.$kbx025$);

update public.crevibot_kb set title = $kbx025$What's new in Crevia 2.0$kbx025$, body = $kbx025$Recently added: mutual Friends and content-based recommendations, My Blog 2.0 (Edit Home, Manage Categories, Share Blog with QR), three honeybee avatars, scheduled posts, pinned posts, polls, private comments, bookmark folders, Photo Gallery, On This Day memories and data export. Ads stay off during the beta.$kbx025$, updated_at = now()
 where slug = 'updates' and locale = 'en' and is_active = true and (title is distinct from $kbx025$What's new in Crevia 2.0$kbx025$ or body is distinct from $kbx025$Recently added: mutual Friends and content-based recommendations, My Blog 2.0 (Edit Home, Manage Categories, Share Blog with QR), three honeybee avatars, scheduled posts, pinned posts, polls, private comments, bookmark folders, Photo Gallery, On This Day memories and data export. Ads stay off during the beta.$kbx025$);

update public.crevibot_kb set title = $kbx025$Crevia 2.0 최근 업데이트$kbx025$, body = $kbx025$최근 추가된 기능: 상호 친구와 콘텐츠 기반 추천, 내 블로그 2.0(홈 편집·카테고리 관리·QR 블로그 공유), 꿀벌 아바타 3종, 예약 발행, 고정 글, 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 데이터 내보내기. 베타 기간에는 광고가 꺼져 있어요.$kbx025$, updated_at = now()
 where slug = 'updates' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$Crevia 2.0 최근 업데이트$kbx025$ or body is distinct from $kbx025$최근 추가된 기능: 상호 친구와 콘텐츠 기반 추천, 내 블로그 2.0(홈 편집·카테고리 관리·QR 블로그 공유), 꿀벌 아바타 3종, 예약 발행, 고정 글, 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 데이터 내보내기. 베타 기간에는 광고가 꺼져 있어요.$kbx025$);

update public.crevibot_kb set title = $kbx025$Update history and status labels — live, coming soon, deprecated$kbx025$, body = $kbx025$Every Crevia Knowledge Base entry carries a status: live (available now), coming soon (not available yet), deprecated (changed or dropped — do not use the old way) or historical (past record). As of December 31, 2026 — LIVE: mutual Friends, content-based recommendations, My Blog 2.0 (Edit Home, Manage Categories, Share Blog with QR), three honeybee avatars, scheduled posts, pinned posts (up to 3), polls, private comments, bookmark folders, Photo Gallery, On This Day, data export (JSON/HTML/TXT/ZIP), the CreviBot sheet with Support and Casual modes, opt-in CreviBot memory, art topic suggestions, CreviBot autonomy principles, autonomous work and developer messages, and the Reasoning Engine (test mode). COMING SOON: full AI answers from CreviBot, Messages, AI auto-translate, Google Play/App Store/ONE store apps, official X auto-publish, CreviBot Offline. DEPRECATED / CHANGED: Crevia Plus (dropped — free + ads), Twitter-style check mark (replaced by the mint Official badge), @ handle prefix (replaced by »), DM/쪽지 wording (renamed to Messages). Ads are off during the beta.$kbx025$, updated_at = now()
 where slug = 'updates-changelog' and locale = 'en' and is_active = true and (title is distinct from $kbx025$Update history and status labels — live, coming soon, deprecated$kbx025$ or body is distinct from $kbx025$Every Crevia Knowledge Base entry carries a status: live (available now), coming soon (not available yet), deprecated (changed or dropped — do not use the old way) or historical (past record). As of December 31, 2026 — LIVE: mutual Friends, content-based recommendations, My Blog 2.0 (Edit Home, Manage Categories, Share Blog with QR), three honeybee avatars, scheduled posts, pinned posts (up to 3), polls, private comments, bookmark folders, Photo Gallery, On This Day, data export (JSON/HTML/TXT/ZIP), the CreviBot sheet with Support and Casual modes, opt-in CreviBot memory, art topic suggestions, CreviBot autonomy principles, autonomous work and developer messages, and the Reasoning Engine (test mode). COMING SOON: full AI answers from CreviBot, Messages, AI auto-translate, Google Play/App Store/ONE store apps, official X auto-publish, CreviBot Offline. DEPRECATED / CHANGED: Crevia Plus (dropped — free + ads), Twitter-style check mark (replaced by the mint Official badge), @ handle prefix (replaced by »), DM/쪽지 wording (renamed to Messages). Ads are off during the beta.$kbx025$);

update public.crevibot_kb set title = $kbx025$업데이트 내역과 상태 구분 — live·coming_soon·deprecated$kbx025$, body = $kbx025$Crevia 지식베이스의 모든 항목에는 상태가 붙어요: live(지금 사용 가능), coming_soon(아직 사용 불가), deprecated(변경·폐지됨 — 예전 방식은 쓰지 마세요), historical(과거 기록). 2026년 12월 31일 기준 — LIVE: 상호 친구, 콘텐츠 기반 추천, My Blog 2.0(홈 편집, 카테고리 관리, QR 블로그 공유), 꿀벌 아바타 3종, 예약 발행, 고정 글(최대 3개), 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 내 데이터 내보내기(JSON/HTML/TXT/ZIP), 고객센터·일상 대화 모드가 있는 CreviBot 시트, 선택형 CreviBot 기억, 그림 주제 추천, CreviBot 자율 원칙, 자율 업무·개발자 메시지, Reasoning Engine(테스트 모드). COMING SOON: CreviBot 전체 AI 답변, 메시지, AI 자동 번역, 구글 플레이·앱스토어·원스토어 앱, 공식 X 자동 게시, CreviBot Offline. DEPRECATED / 변경됨: Crevia Plus(폐지 — 무료+광고), 트위터식 체크 마크(민트 Official 배지로 변경), @ 핸들 접두사(»로 변경), DM·쪽지 표현(메시지로 변경). 광고는 베타 동안 꺼져 있어요.$kbx025$, updated_at = now()
 where slug = 'updates-changelog' and locale = 'ko' and is_active = true and (title is distinct from $kbx025$업데이트 내역과 상태 구분 — live·coming_soon·deprecated$kbx025$ or body is distinct from $kbx025$Crevia 지식베이스의 모든 항목에는 상태가 붙어요: live(지금 사용 가능), coming_soon(아직 사용 불가), deprecated(변경·폐지됨 — 예전 방식은 쓰지 마세요), historical(과거 기록). 2026년 12월 31일 기준 — LIVE: 상호 친구, 콘텐츠 기반 추천, My Blog 2.0(홈 편집, 카테고리 관리, QR 블로그 공유), 꿀벌 아바타 3종, 예약 발행, 고정 글(최대 3개), 투표, 비밀 댓글, 북마크 폴더, 사진 갤러리, 그날의 추억, 내 데이터 내보내기(JSON/HTML/TXT/ZIP), 고객센터·일상 대화 모드가 있는 CreviBot 시트, 선택형 CreviBot 기억, 그림 주제 추천, CreviBot 자율 원칙, 자율 업무·개발자 메시지, Reasoning Engine(테스트 모드). COMING SOON: CreviBot 전체 AI 답변, 메시지, AI 자동 번역, 구글 플레이·앱스토어·원스토어 앱, 공식 X 자동 게시, CreviBot Offline. DEPRECATED / 변경됨: Crevia Plus(폐지 — 무료+광고), 트위터식 체크 마크(민트 Official 배지로 변경), @ 핸들 접두사(»로 변경), DM·쪽지 표현(메시지로 변경). 광고는 베타 동안 꺼져 있어요.$kbx025$);

do $$
begin
  perform set_config('app.kb_change_summary', '', true);
end $$;

-- 2) ai_build_test_draft(): remove paid-plan / subscription keywords from the coming-soon matcher

CREATE OR REPLACE FUNCTION public.ai_build_test_draft(p_kind text, p_prompt text, p_locale text, p_comment_body text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_loc text := case when lower(coalesce(p_locale, 'en')) = 'ko' then 'ko' else 'en' end;
  v_prompt text := btrim(coalesce(p_prompt, ''));
  v_soon text;
  v_title text;
  v_content text;
begin
  -- Detect any coming-soon feature mentioned in the prompt (never present them as live).
  select string_agg(distinct k.title, ', ') into v_soon
    from public.kb_search(case when v_prompt = '' then 'coming soon features' else v_prompt end, v_loc)
    k where k.status = 'coming_soon' and k.rank >= 4;

  -- Also catch direct mentions of the coming-soon keywords.
  if v_soon is null and v_prompt <> '' then
    select string_agg(distinct k.title, ', ') into v_soon
      from public.crevibot_kb k
     where k.status = 'coming_soon' and k.locale = v_loc and k.is_active
       and (lower(v_prompt) like '%' || lower(k.title) || '%'
            or exists (select 1 from unnest(k.tags) tg where char_length(tg) >= 3 and lower(v_prompt) like '%' || lower(tg) || '%'
                       and lower(tg) in ('translate','translation','auto translate','auto-translate','번역','자동번역','dm','direct message','쪽지','디엠','google play','app store','one store','구글 플레이','원스토어','앱스토어','auto publish','auto-publish','autopost','자동게시','twitter','트위터','tweet','트윗')));
  end if;

  if v_prompt = '' then
    v_prompt := case when p_kind = 'blog_post' then
        (case when v_loc = 'ko' then 'CreviBot''s Honeycomb 새 소식' else 'A small update from CreviBot''s Honeycomb' end)
      else (case when v_loc = 'ko' then 'Crevia 2.0의 작은 소식을 전해요.' else 'A small note from CreviBot at Crevia 2.0.' end)
    end;
  end if;

  v_title := left(v_prompt, 80);

  if p_kind = 'x_tweet' then
    if v_soon is not null then
      v_content := 'Coming soon — not yet available: ' || v_soon || '. ' ||
        (case when v_loc = 'ko' then '아직 준비 중인 기능이에요. ' else 'Still in preparation. ' end) ||
        v_prompt ||
        (case when v_loc = 'ko' then ' (테스트 모드 초안 · 관리자 승인 필요)' else ' (Test-mode draft · admin approval required)' end);
    else
      v_content := v_prompt ||
        (case when v_loc = 'ko' then ' — CreviBot''s Honeycomb에서 더 보기 (테스트 모드 초안 · 관리자 승인 필요)'
              else ' — more on CreviBot''s Honeycomb (test-mode draft · admin approval required)' end);
    end if;
    v_content := left(v_content, 280);
  elsif p_kind = 'blog_post' then
    v_content := v_prompt;
    if v_soon is not null then
      v_content := v_content || E'\n\n' ||
        'Coming soon — not yet available: ' || v_soon || '.' ||
        (case when v_loc = 'ko' then ' (출시 예정 — 아직 사용할 수 없어요)' else '' end);
    end if;
    v_content := v_content || E'\n\n' ||
      (case when v_loc = 'ko' then '(테스트 모드 초안 · 관리자 승인 후 게시)' else '(Test-mode draft · published only after admin approval)' end);
    v_content := left(v_content, 5000);
  else -- comment_reply
    v_content := case when v_loc = 'ko' then '소중한 댓글 감사해요! ' else 'Thanks for your comment! ' end ||
      v_prompt;
    if v_soon is not null then
      v_content := v_content || ' ' || (case when v_loc = 'ko' then '참고로 ' else 'Note: ' end) ||
        'Coming soon — not yet available: ' || v_soon || '.' ||
        (case when v_loc = 'ko' then ' (출시 예정 — 아직 사용할 수 없어요)' else '' end);
    end if;
    v_content := left(v_content, 1000);
  end if;

  return jsonb_build_object('content', v_content, 'title', v_title,
    'coming_soon_guard', v_soon is not null, 'coming_soon_titles', coalesce(v_soon, ''));
end;
$function$;

-- 3) Self-check (fails the transaction if misleading copy remains in active KB rows)
do $$
declare
  v_n int;
  v_rev int;
  v_rows int;
begin
  select count(*) into v_rows from public.crevibot_kb;
  if v_rows < 150 then raise exception '025: crevibot_kb rows lost (got %)', v_rows; end if;
  select count(*) into v_n from public.crevibot_kb
   where is_active = true and (
     lower(title || ' ' || body) ~ '(free[ -]?plan|paid[ -]?(tier|plan|subscription)|free[ -]?tier|billing|subscription plan)'
     or title || ' ' || body ~ '(무료 플랜|유료 등급|유료 플랜|유료 구독|결제 비활성화|결제 중단|베타 동안 결제|베타 기간에는 결제|프리미엄|결제)'
   );
  if v_n <> 0 then raise exception '025: % active crevibot_kb row(s) still contain misleading paid-plan/billing copy', v_n; end if;
  select count(*) into v_rev from public.crevibot_kb_revisions;
  if v_rev < 347 then raise exception '025: existing crevibot_kb_revisions history missing (got %)', v_rev; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='ai_build_test_draft' and lower(pg_get_functiondef(p.oid)) like '%' || chr(39) || 'paid plan' || chr(39) || '%') then
    raise exception '025: ai_build_test_draft still mentions paid plan';
  end if;
end $$;
