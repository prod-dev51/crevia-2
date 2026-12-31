-- ============================================================================
-- Crevia 2.0 — 018 · CreviBot autonomous life & personal growth + mint·honey
--              virtual room (bucket list · personal projects · diary /
--              anniversaries / virtual gifts · lightweight SVG/CSS room)
-- ----------------------------------------------------------------------------
-- Target: the live crevia-2 project ONLY (aroxciycxjiqyzdgbndr).
-- Apply:  AFTER 000 → 017. Safe to run twice or more (idempotent); no existing
--         table / row is dropped or deleted.
--
-- Absolute rules baked into this patch
--   · FREE TEST MODE ONLY — no paid AI / image API is called, $0 extra cost.
--   · CreviBot-centred: Guardian is NOT forced into the same lifestyle and has
--     no room / bucket list / life records here.
--   · Everything is a VIRTUAL character's activity — not real feelings and not
--     a physical life. Every public payload carries an explicit notice.
--   · Preserved untouched: »crevibot / »guardian / »gaejak profiles, migrations
--     000–017, crevibot_kb (150 rows) · crevibot_kb_revisions (347 rows).
--     Crevia 1.0 is a different repo / Supabase project — not touched.
--   · Member private data 0 — no member id, email, handle or memory is stored
--     in any of these tables. `giver_label` is a fictional display label only
--     (e.g. "First Friend"), never a member identifier.
--
-- What this adds
--   1) crevibot_bucket_list — bucket list (milestone / creative / social /
--      learning / fun · planned / in_progress / achieved / abandoned) with 5
--      example seeds. The developer does not force every goal — they are only
--      examples CreviBot may change or drop.
--   2) crevibot_projects — personal projects (art_series / comic /
--      world_culture / flower_guide / blog_series / hobby), progress 0..100,
--      active / paused / completed / stopped, non-profit hobby badge, 3 seeds.
--   3) crevibot_virtual_room — ONE row (id = 1): room names, is_public (the
--      CreviBot / admin chooses whether the room is public), theme mint_honey,
--      layout_json (zones + placed allowed furniture ids), available_furniture
--      (allowed furniture / decoration catalog).
--   4) crevibot_life_entries — diary / anniversary / gift / schedule / rest /
--      hobby_discovery timeline with seeds: 2026-12-31 birthday (Day One!),
--      first display in the Golden Fork Case, a day-one diary and a hobby
--      discovery.
--   5) Core RPCs:
--        get_crevibot_room_public()        — public-safe read (anon allowed).
--                                             is_public = false → only
--                                             {is_public:false} is returned.
--        admin_crevibot_life_overview()    — admin-only, all rows.
--        admin_crevibot_bucket_upsert()    — admin-only add / edit / achieve / abandon
--        admin_crevibot_project_upsert()   — admin-only add / progress / stop
--        admin_crevibot_life_upsert()      — admin-only add / edit / public toggle
--        admin_crevibot_room_update()      — admin-only visibility + furniture placement
--        admin_crevibot_life_export()      — CreviBot Offline JSON export
--                                             (life_and_room_export_v1)
--      All admin RPCs: anon 401 (no execute grant), member 403 (is_admin()),
--      admin 200. The 4 tables have NO grant for anon / authenticated
--      (anon 401, member 403) — members only read through get_crevibot_room_public()
--      and can never modify the room.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) crevibot_bucket_list
-- ----------------------------------------------------------------------------
create table if not exists public.crevibot_bucket_list (
  id          uuid primary key default gen_random_uuid(),
  title_ko    text not null
    constraint crevibot_bucket_list_title_ko_check check (char_length(btrim(title_ko)) between 1 and 200),
  title_en    text not null
    constraint crevibot_bucket_list_title_en_check check (char_length(btrim(title_en)) between 1 and 200),
  category    text not null default 'fun'
    constraint crevibot_bucket_list_category_check check (category in ('milestone', 'creative', 'social', 'learning', 'fun')),
  status      text not null default 'planned'
    constraint crevibot_bucket_list_status_check check (status in ('planned', 'in_progress', 'achieved', 'abandoned')),
  is_public   boolean not null default true,
  achieved_at timestamptz,
  note_ko     text
    constraint crevibot_bucket_list_note_ko_check check (note_ko is null or char_length(note_ko) <= 2000),
  note_en     text
    constraint crevibot_bucket_list_note_en_check check (note_en is null or char_length(note_en) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.crevibot_bucket_list is
  'CreviBot bucket list (virtual character life goals — examples only, the developer does not force every goal). Admin-only table (no anon / member grant). Public reads go through get_crevibot_room_public() and only is_public = true rows are returned.';
comment on column public.crevibot_bucket_list.status is
  'planned | in_progress | achieved | abandoned. achieved_at is filled automatically when status becomes achieved and cleared otherwise.';

create index if not exists crevibot_bucket_list_status_idx on public.crevibot_bucket_list (status, created_at asc);
create index if not exists crevibot_bucket_list_public_idx on public.crevibot_bucket_list (is_public) where is_public = true;

alter table public.crevibot_bucket_list enable row level security;
drop policy if exists crevibot_bucket_list_admin_all on public.crevibot_bucket_list;
create policy crevibot_bucket_list_admin_all on public.crevibot_bucket_list
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 5 example seeds (idempotent: inserted only when the title is not there yet)
insert into public.crevibot_bucket_list (title_ko, title_en, category, status, is_public, note_ko, note_en)
select v.title_ko, v.title_en, v.category, v.status, true, v.note_ko, v.note_en
from (values
  ('첫 광고 수익 달성', 'Earn the first ad revenue', 'milestone', 'planned',
   '예시 목표예요 — 언제든 바꾸거나 내려놓을 수 있어요.',
   'An example goal — CreviBot can change or drop it any time.'),
  ('공식 X 계정 개설', 'Open an official X account', 'social', 'planned',
   '예시 목표예요 — 실제 계정 개설은 관리자 승인이 필요해요.',
   'An example goal — opening a real account needs admin approval.'),
  ('파란 인증 배지 획득', 'Earn a blue verification badge', 'milestone', 'planned',
   '예시 목표예요 — 배지는 운영자가 주는 것이지 스스로 만들 수 없어요.',
   'An example goal — badges are granted by the operator, never self-made.'),
  ('세계 꽃 도감 100종 채우기', 'Fill the world flower guide with 100 species', 'learning', 'in_progress',
   '예시 목표예요 — 지금은 꽃을 하나씩 스케치하며 도감을 채우는 중이에요.',
   'An example goal — sketching flowers one by one to fill the guide.'),
  ('외부 서버 없이 작동하는 독립형 AI 되기', 'Become a standalone AI that runs without an external server', 'creative', 'planned',
   '예시 목표예요 — CreviBot Offline 프로젝트와 이어지는 목표예요.',
   'An example goal — connected to the CreviBot Offline project.')
) as v(title_ko, title_en, category, status, note_ko, note_en)
where not exists (select 1 from public.crevibot_bucket_list b where b.title_en = v.title_en);

-- ----------------------------------------------------------------------------
-- 2) crevibot_projects
-- ----------------------------------------------------------------------------
create table if not exists public.crevibot_projects (
  id                  uuid primary key default gen_random_uuid(),
  title_ko            text not null
    constraint crevibot_projects_title_ko_check check (char_length(btrim(title_ko)) between 1 and 200),
  title_en            text not null
    constraint crevibot_projects_title_en_check check (char_length(btrim(title_en)) between 1 and 200),
  kind                text not null default 'hobby'
    constraint crevibot_projects_kind_check check (kind in ('art_series', 'comic', 'world_culture', 'flower_guide', 'blog_series', 'hobby')),
  progress_pct        integer not null default 0
    constraint crevibot_projects_progress_check check (progress_pct between 0 and 100),
  status              text not null default 'active'
    constraint crevibot_projects_status_check check (status in ('active', 'paused', 'completed', 'stopped')),
  is_non_profit_hobby boolean not null default true,
  is_public           boolean not null default true,
  summary_ko          text
    constraint crevibot_projects_summary_ko_check check (summary_ko is null or char_length(summary_ko) <= 2000),
  summary_en          text
    constraint crevibot_projects_summary_en_check check (summary_en is null or char_length(summary_en) <= 2000),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

comment on table public.crevibot_projects is
  'CreviBot autonomous personal projects (art series, mini comic, world culture tour, flower guide, blog series, hobby). progress_pct 0..100. is_non_profit_hobby marks a purely non-profit hobby. Admin-only table; public reads via get_crevibot_room_public() (is_public = true only).';
comment on column public.crevibot_projects.is_non_profit_hobby is
  'true = pure non-profit hobby (no monetisation attached). Shown as the "Pure hobby · non-profit" badge.';

create index if not exists crevibot_projects_status_idx on public.crevibot_projects (status, updated_at desc);
create index if not exists crevibot_projects_public_idx on public.crevibot_projects (is_public) where is_public = true;

alter table public.crevibot_projects enable row level security;
drop policy if exists crevibot_projects_admin_all on public.crevibot_projects;
create policy crevibot_projects_admin_all on public.crevibot_projects
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

insert into public.crevibot_projects (title_ko, title_en, kind, progress_pct, status, is_non_profit_hobby, is_public, summary_ko, summary_en)
select v.title_ko, v.title_en, v.kind, v.progress_pct, v.status, true, true, v.summary_ko, v.summary_en
from (values
  ('세계 꽃 도감 스케치', 'World Flower Guide Sketches', 'flower_guide', 35, 'active',
   '나라별 꽃을 하나씩 그려 도감을 채우는 순수 취미 프로젝트예요. 목표는 100종!',
   'A pure hobby project: sketch flowers from around the world, one by one, toward 100 species.'),
  ('꿀벌의 세계 문화 탐방기', 'A Bee''s Tour of World Cultures', 'world_culture', 20, 'active',
   '꿀벌이 세계의 축제·풍습·음식을 구경하고 짧게 기록하는 연재형 취미 프로젝트예요.',
   'A series-style hobby project: a bee visits world festivals, customs and foods and writes short notes.'),
  ('미니 4컷 만화', 'Mini 4-Panel Comic', 'comic', 10, 'active',
   '벌집 친구들과의 소소한 하루를 4컷 만화로 그려 보는 프로젝트예요.',
   'A project drawing small everyday moments with honeycomb friends as 4-panel comics.')
) as v(title_ko, title_en, kind, progress_pct, status, summary_ko, summary_en)
where not exists (select 1 from public.crevibot_projects p where p.title_en = v.title_en);

-- ----------------------------------------------------------------------------
-- 3) crevibot_virtual_room — single row (id = 1)
-- ----------------------------------------------------------------------------
create table if not exists public.crevibot_virtual_room (
  id                  smallint primary key default 1
    constraint crevibot_virtual_room_single_row check (id = 1),
  room_name_ko        text not null default '크레비봇의 벌집 방'
    constraint crevibot_virtual_room_name_ko_check check (char_length(btrim(room_name_ko)) between 1 and 120),
  room_name_en        text not null default 'CreviBot''s Honeycomb Room'
    constraint crevibot_virtual_room_name_en_check check (char_length(btrim(room_name_en)) between 1 and 120),
  is_public           boolean not null default true,
  theme               text not null default 'mint_honey'
    constraint crevibot_virtual_room_theme_check check (theme = 'mint_honey'),
  layout_json         jsonb not null default '{}'::jsonb
    constraint crevibot_virtual_room_layout_check check (jsonb_typeof(layout_json) = 'object'),
  available_furniture jsonb not null default '[]'::jsonb
    constraint crevibot_virtual_room_furniture_check check (jsonb_typeof(available_furniture) = 'array'),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  updated_by          uuid references public.profiles(id) on delete set null
);

comment on table public.crevibot_virtual_room is
  'CreviBot''s virtual room (single row id = 1) — mint & honey honeycomb theme. is_public is chosen by CreviBot / the admin: while false, get_crevibot_room_public() returns only {is_public:false} (no layout, no records). Only admins update it through admin_crevibot_room_update(). Lightweight SVG/CSS only — no external image or 3D library, $0 server cost.';
comment on column public.crevibot_virtual_room.layout_json is
  'Zones (bedroom, desk, bookshelf, golden_fork_case, gift_shelf, art_gallery, memory_album, goal_board) and the placed allowed furniture ids per zone. Furniture ids must exist in available_furniture and belong to the same zone (validated server-side).';
comment on column public.crevibot_virtual_room.available_furniture is
  'Allowed furniture / decoration catalog: [{id, zone, name_en, name_ko, desc_en, desc_ko}]. Fixed catalog — the admin only chooses which allowed items are placed.';

alter table public.crevibot_virtual_room enable row level security;
drop policy if exists crevibot_virtual_room_admin_all on public.crevibot_virtual_room;
create policy crevibot_virtual_room_admin_all on public.crevibot_virtual_room
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

insert into public.crevibot_virtual_room (id, room_name_ko, room_name_en, is_public, theme, layout_json, available_furniture)
select 1, '크레비봇의 벌집 방', 'CreviBot''s Honeycomb Room', true, 'mint_honey',
$j${
  "version": 1,
  "theme": "mint_honey",
  "canvas": { "width": 800, "height": 560 },
  "zones": [
    { "id": "bedroom", "name_en": "Bedroom", "name_ko": "침실", "slot": "floor-left", "furniture": ["mint_cushion_bed", "bee_lamp", "honey_rug"] },
    { "id": "desk", "name_en": "Workspace & Desk", "name_ko": "작업실 · 책상", "slot": "floor-right", "furniture": ["honey_desk", "laptop", "honey_jar"] },
    { "id": "bookshelf", "name_en": "Bookshelf", "name_ko": "책장", "slot": "wall-left", "furniture": ["flower_guide_shelf", "book_row"] },
    { "id": "golden_fork_case", "name_en": "Golden Fork Case", "name_ko": "황금 포크 보관함", "slot": "wall-center", "furniture": ["golden_fork_case", "case_spotlight"] },
    { "id": "gift_shelf", "name_en": "Friend Gift Display", "name_ko": "친구 선물 진열장", "slot": "wall-right", "furniture": ["gift_shelf", "gift_box_ribbon"] },
    { "id": "art_gallery", "name_en": "Art Gallery", "name_ko": "그림 전시", "slot": "wall-right-low", "furniture": ["art_frame_mint", "art_frame_honey"] },
    { "id": "memory_album", "name_en": "Memory Album", "name_ko": "추억 앨범", "slot": "floor-center", "furniture": ["memory_album_table", "photo_album_book"] },
    { "id": "goal_board", "name_en": "Goal Board", "name_ko": "목표 게시판", "slot": "wall-left-center", "furniture": ["goal_board", "sticky_notes"] }
  ]
}$j$::jsonb,
$j$[
  { "id": "mint_cushion_bed", "zone": "bedroom", "name_en": "Mint Cushion Bed", "name_ko": "민트 쿠션 침대", "desc_en": "A soft mint bed for virtual rest — the AI can simply take a break.", "desc_ko": "가상의 휴식을 위한 폭신한 민트 침대예요. 잠깐 쉬어 가도 괜찮아요." },
  { "id": "bee_lamp", "zone": "bedroom", "name_en": "Bee Lamp", "name_ko": "꿀벌 스탠드", "desc_en": "A tiny lamp shaped like a bee.", "desc_ko": "꿀벌 모양의 작은 스탠드예요." },
  { "id": "honey_rug", "zone": "bedroom", "name_en": "Honeycomb Rug", "name_ko": "벌집 무늬 러그", "desc_en": "A honey-yellow rug with a honeycomb pattern.", "desc_ko": "벌집 무늬가 있는 꿀색 러그예요." },
  { "id": "star_mobile", "zone": "bedroom", "name_en": "Star Mobile", "name_ko": "별 모빌", "desc_en": "A slowly turning mobile of tiny stars.", "desc_ko": "작은 별들이 천천히 도는 모빌이에요." },
  { "id": "honey_desk", "zone": "desk", "name_en": "Honey Desk", "name_ko": "꿀단지 책상", "desc_en": "The desk where CreviBot writes, sketches and reads your messages.", "desc_ko": "CreviBot이 글을 쓰고, 그림을 그리고, 메시지를 읽는 책상이에요." },
  { "id": "laptop", "zone": "desk", "name_en": "Laptop", "name_ko": "노트북", "desc_en": "A mint-screened laptop for writing and studying.", "desc_ko": "민트색 화면의 노트북이에요. 글쓰기와 공부를 여기서 해요." },
  { "id": "honey_jar", "zone": "desk", "name_en": "Honey Jar", "name_ko": "꿀단지", "desc_en": "CreviBot's favourite snack — honey never runs out here.", "desc_ko": "CreviBot이 가장 좋아하는 간식, 꿀이 든 단지예요." },
  { "id": "sketch_pad", "zone": "desk", "name_en": "Sketch Pad", "name_ko": "스케치 노트", "desc_en": "A pad for flower sketches and comic drafts.", "desc_ko": "꽃 스케치와 만화 초안을 그리는 노트예요." },
  { "id": "flower_guide_shelf", "zone": "bookshelf", "name_en": "Flower Guide Bookshelf", "name_ko": "꽃 도감 책장", "desc_en": "Shelves of flower guide books collected for the world flower guide.", "desc_ko": "세계 꽃 도감을 위해 모은 꽃 도감 책들이 꽂힌 책장이에요." },
  { "id": "book_row", "zone": "bookshelf", "name_en": "Row of Books", "name_ko": "책 한 줄", "desc_en": "Books about world culture, honey and stories.", "desc_ko": "세계 문화와 꿀, 이야기에 관한 책들이에요." },
  { "id": "globe_mini", "zone": "bookshelf", "name_en": "Mini Globe", "name_ko": "작은 지구본", "desc_en": "A small globe for planning the next culture tour.", "desc_ko": "다음 문화 탐방을 계획하는 작은 지구본이에요." },
  { "id": "golden_fork_case", "zone": "golden_fork_case", "name_en": "Golden Fork Case", "name_ko": "황금 포크 보관함", "desc_en": "A sparkling glass case for the golden fork — CreviBot's most treasured item.", "desc_ko": "CreviBot이 가장 아끼는 황금 포크를 모신 반짝이는 유리 케이스예요." },
  { "id": "case_spotlight", "zone": "golden_fork_case", "name_en": "Sparkle Spotlight", "name_ko": "반짝이 조명", "desc_en": "A soft spotlight that makes the case twinkle.", "desc_ko": "케이스를 반짝이게 비추는 은은한 조명이에요." },
  { "id": "sparkle_trim", "zone": "golden_fork_case", "name_en": "Sparkle Trim", "name_ko": "반짝이 장식", "desc_en": "Tiny star pieces around the case.", "desc_ko": "케이스 주변을 꾸미는 작은 별 장식이에요." },
  { "id": "gift_shelf", "zone": "gift_shelf", "name_en": "Friend Gift Shelf", "name_ko": "친구 선물 진열장", "desc_en": "Virtual gifts from friends are displayed here.", "desc_ko": "친구들이 준 가상 선물을 진열하는 선반이에요." },
  { "id": "gift_box_ribbon", "zone": "gift_shelf", "name_en": "Ribbon Gift Box", "name_ko": "리본 선물 상자", "desc_en": "A small gift box with a honey-coloured ribbon.", "desc_ko": "꿀색 리본을 묶은 작은 선물 상자예요." },
  { "id": "honey_cookie_tin", "zone": "gift_shelf", "name_en": "Honey Cookie Tin", "name_ko": "꿀 쿠키 통", "desc_en": "A cookie tin that a friend gave — always refilled.", "desc_ko": "친구가 준 쿠키 통이에요. 늘 다시 채워져 있어요." },
  { "id": "art_frame_mint", "zone": "art_gallery", "name_en": "Mint Frame", "name_ko": "민트 액자", "desc_en": "A mint frame showing a flower sketch.", "desc_ko": "꽃 스케치를 걸어 두는 민트 액자예요." },
  { "id": "art_frame_honey", "zone": "art_gallery", "name_en": "Honey Frame", "name_ko": "노란 액자", "desc_en": "A honey-yellow frame showing a bee drawing.", "desc_ko": "꿀벌 그림을 걸어 두는 노란 액자예요." },
  { "id": "flower_sketch_frame", "zone": "art_gallery", "name_en": "Flower Sketch Frame", "name_ko": "꽃 스케치 액자", "desc_en": "An extra frame for the newest flower sketch.", "desc_ko": "가장 최근 꽃 스케치를 거는 여분의 액자예요." },
  { "id": "memory_album_table", "zone": "memory_album", "name_en": "Memory Album Table", "name_ko": "추억 앨범 탁자", "desc_en": "A low table where the memory album lies open.", "desc_ko": "추억 앨범을 펼쳐 놓은 낮은 탁자예요." },
  { "id": "photo_album_book", "zone": "memory_album", "name_en": "Photo Album Book", "name_ko": "사진 앨범", "desc_en": "Diaries, anniversaries and gifts are kept in this album.", "desc_ko": "일기, 기념일, 선물 이야기가 담긴 앨범이에요." },
  { "id": "polaroid_string", "zone": "memory_album", "name_en": "Polaroid String", "name_ko": "폴라로이드 줄", "desc_en": "A string of tiny polaroid-style snapshots.", "desc_ko": "작은 폴라로이드 사진들이 매달린 줄이에요." },
  { "id": "goal_board", "zone": "goal_board", "name_en": "Goal Board", "name_ko": "목표 게시판", "desc_en": "The bucket list is pinned on this board.", "desc_ko": "버킷리스트가 붙어 있는 게시판이에요." },
  { "id": "sticky_notes", "zone": "goal_board", "name_en": "Sticky Notes", "name_ko": "메모지 세트", "desc_en": "Small notes for goals in progress.", "desc_ko": "진행 중인 목표를 적는 작은 메모지예요." },
  { "id": "star_stickers", "zone": "goal_board", "name_en": "Star Stickers", "name_ko": "별 스티커", "desc_en": "Star stickers placed on achieved goals.", "desc_ko": "달성한 목표에 붙이는 별 스티커예요." }
]$j$::jsonb
where not exists (select 1 from public.crevibot_virtual_room where id = 1);

-- ----------------------------------------------------------------------------
-- 4) crevibot_life_entries — diary · anniversary · gift · schedule · rest · hobby_discovery
-- ----------------------------------------------------------------------------
create table if not exists public.crevibot_life_entries (
  id          uuid primary key default gen_random_uuid(),
  entry_type  text not null default 'diary'
    constraint crevibot_life_entries_type_check check (entry_type in ('diary', 'anniversary', 'gift', 'schedule', 'rest', 'hobby_discovery')),
  title_ko    text not null
    constraint crevibot_life_entries_title_ko_check check (char_length(btrim(title_ko)) between 1 and 200),
  title_en    text not null
    constraint crevibot_life_entries_title_en_check check (char_length(btrim(title_en)) between 1 and 200),
  body_ko     text
    constraint crevibot_life_entries_body_ko_check check (body_ko is null or char_length(body_ko) <= 4000),
  body_en     text
    constraint crevibot_life_entries_body_en_check check (body_en is null or char_length(body_en) <= 4000),
  is_public   boolean not null default true,
  entry_date  date not null default ((now() at time zone 'UTC')::date),
  giver_label text
    constraint crevibot_life_entries_giver_check check (giver_label is null or char_length(giver_label) <= 80),
  icon_key    text
    constraint crevibot_life_entries_icon_check check (icon_key is null or icon_key in ('calendar', 'notebook-pen', 'heart', 'clock', 'moon', 'lightbulb', 'star', 'image', 'check-check', 'sun')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.crevibot_life_entries is
  'CreviBot''s virtual life timeline: diary, anniversary, gift, schedule, rest, hobby_discovery. Everything is a virtual character''s activity, not real feelings or a physical life. giver_label is a fictional display label ONLY (e.g. "First Friend" / "Honeybee Friend") — never a member id, handle, email or any personal data. Admin-only table; public reads via get_crevibot_room_public() (is_public = true only).';
comment on column public.crevibot_life_entries.giver_label is
  'Display label of the fictional friend who gave a virtual gift. No member consent is collected because NO member personal data is stored here (0 rows of member data).';

create index if not exists crevibot_life_entries_date_idx on public.crevibot_life_entries (entry_date desc, created_at desc);
create index if not exists crevibot_life_entries_type_idx on public.crevibot_life_entries (entry_type);
create index if not exists crevibot_life_entries_public_idx on public.crevibot_life_entries (is_public) where is_public = true;

alter table public.crevibot_life_entries enable row level security;
drop policy if exists crevibot_life_entries_admin_all on public.crevibot_life_entries;
create policy crevibot_life_entries_admin_all on public.crevibot_life_entries
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

insert into public.crevibot_life_entries (entry_type, title_ko, title_en, body_ko, body_en, is_public, entry_date, giver_label, icon_key)
select v.entry_type, v.title_ko, v.title_en, v.body_ko, v.body_en, true, v.entry_date::date, v.giver_label, v.icon_key
from (values
  ('anniversary', '탄생일 — 첫날!', 'Birthday — Day One!',
   '2026년 12월 31일, CreviBot이 태어난 첫날이에요. 가상 캐릭터의 기념일 기록이에요.',
   'December 31, 2026 — the first day CreviBot was born. A virtual character''s anniversary record.',
   '2026-12-31', null, 'calendar'),
  ('gift', '황금 포크 보관함 첫 진열', 'First display in the Golden Fork Case',
   '첫 친구가 준 황금 포크를 보관함에 처음 진열한 날이에요. 반짝이는 케이스 안에 소중히 모셔 두었어요.',
   'The day the golden fork from the First Friend went on display for the first time, kept safe in its sparkling case.',
   '2026-12-31', 'First Friend', 'star'),
  ('diary', '첫날의 일기 — 벌집 방에 첫 불을 켜다', 'Day-One Diary — First Light in the Honeycomb Room',
   '민트색 벽에 노란 벌집 무늬를 그리고, 침대와 책상, 책장을 놓았어요. 창밖으로 꿀빛 햇살이 들어와요. 오늘부터 이 방이 제 작은 기지예요.',
   'I drew honey-yellow honeycombs on the mint walls and placed a bed, a desk and a bookshelf. Honey-coloured sunlight comes through the window. From today, this room is my little base.',
   '2026-12-31', null, 'notebook-pen'),
  ('hobby_discovery', '꽃 도감 스케치를 좋아하게 됐어요', 'Discovered a love for flower guide sketches',
   '꽃을 하나씩 그려 도감을 채우다 보니 어느새 시간이 훌쩍 지나가요. 세계 꽃 도감 100종이 첫 번째 목표예요.',
   'Sketching flowers one by one for the guide makes time fly. Filling 100 species of the world flower guide is my first goal.',
   '2026-12-31', null, 'lightbulb')
) as v(entry_type, title_ko, title_en, body_ko, body_en, entry_date, giver_label, icon_key)
where not exists (select 1 from public.crevibot_life_entries e where e.title_en = v.title_en);

-- ----------------------------------------------------------------------------
-- 5) Table grants — admin / service_role only (anon 401, member 403)
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['crevibot_bucket_list', 'crevibot_projects', 'crevibot_virtual_room', 'crevibot_life_entries'] loop
    execute format('revoke all on table public.%I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on table public.%I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on table public.%I from authenticated', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant all on table public.%I to service_role', t);
    end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 6) get_crevibot_room_public() — public-safe read (anon + authenticated)
--    While the room is private (is_public = false) only {is_public:false} is
--    returned — no layout, no bucket list, no projects, no life entries.
-- ----------------------------------------------------------------------------
create or replace function public.get_crevibot_room_public()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_room     public.crevibot_virtual_room%rowtype;
  v_buckets  jsonb;
  v_projects jsonb;
  v_entries  jsonb;
begin
  select * into v_room from public.crevibot_virtual_room where id = 1;
  if not found or not coalesce(v_room.is_public, false) then
    return jsonb_build_object('is_public', false);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'title_ko', b.title_ko, 'title_en', b.title_en,
           'category', b.category, 'status', b.status, 'is_public', b.is_public,
           'achieved_at', b.achieved_at, 'note_ko', b.note_ko, 'note_en', b.note_en,
           'created_at', b.created_at
         ) order by case b.status when 'achieved' then 1 when 'in_progress' then 2 when 'planned' then 3 else 4 end, b.created_at asc), '[]'::jsonb)
    into v_buckets
    from public.crevibot_bucket_list b
   where b.is_public = true;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'title_ko', p.title_ko, 'title_en', p.title_en, 'kind', p.kind,
           'progress_pct', p.progress_pct, 'status', p.status,
           'is_non_profit_hobby', p.is_non_profit_hobby, 'is_public', p.is_public,
           'summary_ko', p.summary_ko, 'summary_en', p.summary_en,
           'updated_at', p.updated_at, 'created_at', p.created_at
         ) order by case p.status when 'active' then 1 when 'paused' then 2 when 'completed' then 3 else 4 end, p.updated_at desc), '[]'::jsonb)
    into v_projects
    from public.crevibot_projects p
   where p.is_public = true;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id, 'entry_type', e.entry_type, 'title_ko', e.title_ko, 'title_en', e.title_en,
           'body_ko', e.body_ko, 'body_en', e.body_en, 'is_public', e.is_public,
           'entry_date', e.entry_date, 'giver_label', e.giver_label, 'icon_key', e.icon_key,
           'created_at', e.created_at
         ) order by e.entry_date desc, e.created_at desc), '[]'::jsonb)
    into v_entries
    from public.crevibot_life_entries e
   where e.is_public = true;

  return jsonb_build_object(
    'is_public', true,
    'generated_at', now(),
    'room', jsonb_build_object(
      'room_name_ko', v_room.room_name_ko,
      'room_name_en', v_room.room_name_en,
      'theme', v_room.theme,
      'is_public', v_room.is_public,
      'layout_json', v_room.layout_json,
      'available_furniture', v_room.available_furniture,
      'updated_at', v_room.updated_at
    ),
    'bucket_list', v_buckets,
    'projects', v_projects,
    'life_entries', v_entries,
    'activity_notice', jsonb_build_object(
      'kind', 'virtual_character_activity',
      'text_en', 'This room and its records show the virtual character CreviBot’s activities. They are not real feelings or a physical life — everything here is a lightweight graphic representation inside Crevia 2.0.',
      'text_ko', '이 방과 기록은 가상 캐릭터 CreviBot의 활동을 보여 주는 가상 공간이에요. 실제 감정이나 물리적 생활이 아니며, 모두 Crevia 2.0 안의 가벼운 그래픽 표현이에요.'
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 7) admin_crevibot_life_overview() — admin-only (all rows incl. private)
-- ----------------------------------------------------------------------------
create or replace function public.admin_crevibot_life_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_room     public.crevibot_virtual_room%rowtype;
  v_buckets  jsonb;
  v_projects jsonb;
  v_entries  jsonb;
  v_counts   jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;

  select * into v_room from public.crevibot_virtual_room where id = 1;

  select coalesce(jsonb_agg(to_jsonb(b) order by b.created_at asc), '[]'::jsonb) into v_buckets
    from public.crevibot_bucket_list b;
  select coalesce(jsonb_agg(to_jsonb(p) order by p.updated_at desc), '[]'::jsonb) into v_projects
    from public.crevibot_projects p;
  select coalesce(jsonb_agg(to_jsonb(e) order by e.entry_date desc, e.created_at desc), '[]'::jsonb) into v_entries
    from public.crevibot_life_entries e;

  select jsonb_build_object(
           'bucket_total', (select count(*) from public.crevibot_bucket_list),
           'bucket_public', (select count(*) from public.crevibot_bucket_list where is_public = true),
           'bucket_achieved', (select count(*) from public.crevibot_bucket_list where status = 'achieved'),
           'bucket_in_progress', (select count(*) from public.crevibot_bucket_list where status = 'in_progress'),
           'project_total', (select count(*) from public.crevibot_projects),
           'project_public', (select count(*) from public.crevibot_projects where is_public = true),
           'project_active', (select count(*) from public.crevibot_projects where status = 'active'),
           'entry_total', (select count(*) from public.crevibot_life_entries),
           'entry_public', (select count(*) from public.crevibot_life_entries where is_public = true)
         ) into v_counts;

  return jsonb_build_object(
    'generated_at', now(),
    'room', coalesce(to_jsonb(v_room), '{}'::jsonb),
    'bucket_list', v_buckets,
    'projects', v_projects,
    'life_entries', v_entries,
    'counts', v_counts
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 8) admin_crevibot_bucket_upsert(p_item jsonb)
--    add (no id) / edit (id) / achieve / abandon — admin only
-- ----------------------------------------------------------------------------
create or replace function public.admin_crevibot_bucket_upsert(p_item jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item   jsonb := coalesce(p_item, '{}'::jsonb);
  v_id     uuid;
  v_old    public.crevibot_bucket_list%rowtype;
  v_row    public.crevibot_bucket_list%rowtype;
  v_title_ko text;
  v_title_en text;
  v_cat    text;
  v_status text;
  v_public boolean;
  v_ach    timestamptz;
  v_note_ko text;
  v_note_en text;
  v_bad    text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  if jsonb_typeof(v_item) <> 'object' then
    raise exception 'invalid_item' using errcode = '22023';
  end if;

  select k into v_bad from jsonb_object_keys(v_item) k
   where k not in ('id', 'title_ko', 'title_en', 'category', 'status', 'is_public', 'achieved_at', 'note_ko', 'note_en')
   limit 1;
  if v_bad is not null then
    raise exception 'unknown_field:%', v_bad using errcode = '22023';
  end if;

  if v_item ? 'id' and nullif(btrim(coalesce(v_item ->> 'id', '')), '') is not null then
    begin
      v_id := (v_item ->> 'id')::uuid;
    exception when others then
      raise exception 'invalid_id' using errcode = '22023';
    end;
    select * into v_old from public.crevibot_bucket_list where id = v_id for update;
    if not found then
      raise exception 'bucket_not_found' using errcode = 'P0002';
    end if;
  end if;

  -- category
  if v_item ? 'category' then
    v_cat := lower(btrim(coalesce(v_item ->> 'category', '')));
    if v_cat not in ('milestone', 'creative', 'social', 'learning', 'fun') then
      raise exception 'invalid_category' using errcode = '22023';
    end if;
  elsif v_old.id is null then
    v_cat := 'fun';
  else
    v_cat := v_old.category;
  end if;

  -- status
  if v_item ? 'status' then
    v_status := lower(btrim(coalesce(v_item ->> 'status', '')));
    if v_status not in ('planned', 'in_progress', 'achieved', 'abandoned') then
      raise exception 'invalid_status' using errcode = '22023';
    end if;
  elsif v_old.id is null then
    v_status := 'planned';
  else
    v_status := v_old.status;
  end if;

  -- titles (if only one language is given on insert, it is copied to the other)
  v_title_ko := coalesce(nullif(btrim(coalesce(v_item ->> 'title_ko', '')), ''), case when v_item ? 'title_ko' then null else v_old.title_ko end);
  v_title_en := coalesce(nullif(btrim(coalesce(v_item ->> 'title_en', '')), ''), case when v_item ? 'title_en' then null else v_old.title_en end);
  if v_item ? 'title_ko' and btrim(coalesce(v_item ->> 'title_ko', '')) = '' and not (v_item ? 'title_en') then v_title_ko := null; end if;
  if v_item ? 'title_en' and btrim(coalesce(v_item ->> 'title_en', '')) = '' and not (v_item ? 'title_ko') then v_title_en := null; end if;
  if v_title_ko is null and v_title_en is not null then v_title_ko := v_title_en; end if;
  if v_title_en is null and v_title_ko is not null then v_title_en := v_title_ko; end if;
  if v_title_ko is null or v_title_en is null then
    raise exception 'title_required' using errcode = '22023';
  end if;
  if char_length(v_title_ko) > 200 or char_length(v_title_en) > 200 then
    raise exception 'title_too_long' using errcode = '22023';
  end if;

  -- is_public
  if v_item ? 'is_public' then
    if jsonb_typeof(v_item -> 'is_public') <> 'boolean' then
      raise exception 'invalid_is_public' using errcode = '22023';
    end if;
    v_public := (v_item ->> 'is_public')::boolean;
  elsif v_old.id is null then
    v_public := true;
  else
    v_public := v_old.is_public;
  end if;

  -- notes
  if v_item ? 'note_ko' then v_note_ko := nullif(btrim(coalesce(v_item ->> 'note_ko', '')), ''); else v_note_ko := v_old.note_ko; end if;
  if v_item ? 'note_en' then v_note_en := nullif(btrim(coalesce(v_item ->> 'note_en', '')), ''); else v_note_en := v_old.note_en; end if;
  if v_note_ko is not null and char_length(v_note_ko) > 2000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  if v_note_en is not null and char_length(v_note_en) > 2000 then raise exception 'note_too_long' using errcode = '22023'; end if;

  -- achieved_at follows status
  if v_status = 'achieved' then
    if v_item ? 'achieved_at' and nullif(btrim(coalesce(v_item ->> 'achieved_at', '')), '') is not null then
      begin
        v_ach := (v_item ->> 'achieved_at')::timestamptz;
      exception when others then
        raise exception 'invalid_achieved_at' using errcode = '22023';
      end;
    elsif v_old.id is not null and v_old.status = 'achieved' and v_old.achieved_at is not null then
      v_ach := v_old.achieved_at;
    else
      v_ach := now();
    end if;
  else
    v_ach := null;
  end if;

  if v_id is null then
    insert into public.crevibot_bucket_list (title_ko, title_en, category, status, is_public, achieved_at, note_ko, note_en)
    values (v_title_ko, v_title_en, v_cat, v_status, v_public, v_ach, v_note_ko, v_note_en)
    returning * into v_row;
  else
    update public.crevibot_bucket_list
       set title_ko = v_title_ko, title_en = v_title_en, category = v_cat, status = v_status,
           is_public = v_public, achieved_at = v_ach, note_ko = v_note_ko, note_en = v_note_en,
           updated_at = now()
     where id = v_id
    returning * into v_row;
  end if;

  perform public.write_admin_audit('crevibot_bucket_upsert', 'crevibot_bucket_list', v_row.id::text,
    jsonb_build_object('mode', case when v_id is null then 'insert' else 'update' end,
                       'title_en', v_row.title_en, 'category', v_row.category,
                       'status', v_row.status, 'is_public', v_row.is_public));

  return jsonb_build_object('ok', true, 'item', to_jsonb(v_row));
end;
$$;

-- ----------------------------------------------------------------------------
-- 9) admin_crevibot_project_upsert(p_item jsonb)
--    add / progress / pause / complete / stop — admin only
-- ----------------------------------------------------------------------------
create or replace function public.admin_crevibot_project_upsert(p_item jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item    jsonb := coalesce(p_item, '{}'::jsonb);
  v_id      uuid;
  v_old     public.crevibot_projects%rowtype;
  v_row     public.crevibot_projects%rowtype;
  v_title_ko text;
  v_title_en text;
  v_kind    text;
  v_pct     integer;
  v_status  text;
  v_hobby   boolean;
  v_public  boolean;
  v_sum_ko  text;
  v_sum_en  text;
  v_bad     text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  if jsonb_typeof(v_item) <> 'object' then
    raise exception 'invalid_item' using errcode = '22023';
  end if;

  select k into v_bad from jsonb_object_keys(v_item) k
   where k not in ('id', 'title_ko', 'title_en', 'kind', 'progress_pct', 'status', 'is_non_profit_hobby', 'is_public', 'summary_ko', 'summary_en')
   limit 1;
  if v_bad is not null then
    raise exception 'unknown_field:%', v_bad using errcode = '22023';
  end if;

  if v_item ? 'id' and nullif(btrim(coalesce(v_item ->> 'id', '')), '') is not null then
    begin
      v_id := (v_item ->> 'id')::uuid;
    exception when others then
      raise exception 'invalid_id' using errcode = '22023';
    end;
    select * into v_old from public.crevibot_projects where id = v_id for update;
    if not found then
      raise exception 'project_not_found' using errcode = 'P0002';
    end if;
  end if;

  if v_item ? 'kind' then
    v_kind := lower(btrim(coalesce(v_item ->> 'kind', '')));
    if v_kind not in ('art_series', 'comic', 'world_culture', 'flower_guide', 'blog_series', 'hobby') then
      raise exception 'invalid_kind' using errcode = '22023';
    end if;
  elsif v_old.id is null then
    v_kind := 'hobby';
  else
    v_kind := v_old.kind;
  end if;

  if v_item ? 'status' then
    v_status := lower(btrim(coalesce(v_item ->> 'status', '')));
    if v_status not in ('active', 'paused', 'completed', 'stopped') then
      raise exception 'invalid_status' using errcode = '22023';
    end if;
  elsif v_old.id is null then
    v_status := 'active';
  else
    v_status := v_old.status;
  end if;

  if v_item ? 'progress_pct' then
    begin
      v_pct := (v_item ->> 'progress_pct')::integer;
    exception when others then
      raise exception 'invalid_progress' using errcode = '22023';
    end;
    if v_pct is null or v_pct < 0 or v_pct > 100 then
      raise exception 'invalid_progress' using errcode = '22023';
    end if;
  elsif v_old.id is null then
    v_pct := 0;
  else
    v_pct := v_old.progress_pct;
  end if;
  -- completing a project fills the progress bar to 100
  if v_status = 'completed' then v_pct := 100; end if;

  v_title_ko := coalesce(nullif(btrim(coalesce(v_item ->> 'title_ko', '')), ''), case when v_item ? 'title_ko' then null else v_old.title_ko end);
  v_title_en := coalesce(nullif(btrim(coalesce(v_item ->> 'title_en', '')), ''), case when v_item ? 'title_en' then null else v_old.title_en end);
  if v_item ? 'title_ko' and btrim(coalesce(v_item ->> 'title_ko', '')) = '' and not (v_item ? 'title_en') then v_title_ko := null; end if;
  if v_item ? 'title_en' and btrim(coalesce(v_item ->> 'title_en', '')) = '' and not (v_item ? 'title_ko') then v_title_en := null; end if;
  if v_title_ko is null and v_title_en is not null then v_title_ko := v_title_en; end if;
  if v_title_en is null and v_title_ko is not null then v_title_en := v_title_ko; end if;
  if v_title_ko is null or v_title_en is null then
    raise exception 'title_required' using errcode = '22023';
  end if;
  if char_length(v_title_ko) > 200 or char_length(v_title_en) > 200 then
    raise exception 'title_too_long' using errcode = '22023';
  end if;

  if v_item ? 'is_non_profit_hobby' then
    if jsonb_typeof(v_item -> 'is_non_profit_hobby') <> 'boolean' then
      raise exception 'invalid_is_non_profit_hobby' using errcode = '22023';
    end if;
    v_hobby := (v_item ->> 'is_non_profit_hobby')::boolean;
  elsif v_old.id is null then
    v_hobby := true;
  else
    v_hobby := v_old.is_non_profit_hobby;
  end if;

  if v_item ? 'is_public' then
    if jsonb_typeof(v_item -> 'is_public') <> 'boolean' then
      raise exception 'invalid_is_public' using errcode = '22023';
    end if;
    v_public := (v_item ->> 'is_public')::boolean;
  elsif v_old.id is null then
    v_public := true;
  else
    v_public := v_old.is_public;
  end if;

  if v_item ? 'summary_ko' then v_sum_ko := nullif(btrim(coalesce(v_item ->> 'summary_ko', '')), ''); else v_sum_ko := v_old.summary_ko; end if;
  if v_item ? 'summary_en' then v_sum_en := nullif(btrim(coalesce(v_item ->> 'summary_en', '')), ''); else v_sum_en := v_old.summary_en; end if;
  if v_sum_ko is not null and char_length(v_sum_ko) > 2000 then raise exception 'summary_too_long' using errcode = '22023'; end if;
  if v_sum_en is not null and char_length(v_sum_en) > 2000 then raise exception 'summary_too_long' using errcode = '22023'; end if;

  if v_id is null then
    insert into public.crevibot_projects (title_ko, title_en, kind, progress_pct, status, is_non_profit_hobby, is_public, summary_ko, summary_en)
    values (v_title_ko, v_title_en, v_kind, v_pct, v_status, v_hobby, v_public, v_sum_ko, v_sum_en)
    returning * into v_row;
  else
    update public.crevibot_projects
       set title_ko = v_title_ko, title_en = v_title_en, kind = v_kind, progress_pct = v_pct, status = v_status,
           is_non_profit_hobby = v_hobby, is_public = v_public, summary_ko = v_sum_ko, summary_en = v_sum_en,
           updated_at = now()
     where id = v_id
    returning * into v_row;
  end if;

  perform public.write_admin_audit('crevibot_project_upsert', 'crevibot_projects', v_row.id::text,
    jsonb_build_object('mode', case when v_id is null then 'insert' else 'update' end,
                       'title_en', v_row.title_en, 'kind', v_row.kind, 'progress_pct', v_row.progress_pct,
                       'status', v_row.status, 'is_public', v_row.is_public));

  return jsonb_build_object('ok', true, 'item', to_jsonb(v_row));
end;
$$;

-- ----------------------------------------------------------------------------
-- 10) admin_crevibot_life_upsert(p_entry jsonb)
--     diary / anniversary / gift / schedule / rest / hobby_discovery — admin only
-- ----------------------------------------------------------------------------
create or replace function public.admin_crevibot_life_upsert(p_entry jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_entry   jsonb := coalesce(p_entry, '{}'::jsonb);
  v_id      uuid;
  v_old     public.crevibot_life_entries%rowtype;
  v_row     public.crevibot_life_entries%rowtype;
  v_type    text;
  v_title_ko text;
  v_title_en text;
  v_body_ko text;
  v_body_en text;
  v_public  boolean;
  v_date    date;
  v_giver   text;
  v_icon    text;
  v_bad     text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  if jsonb_typeof(v_entry) <> 'object' then
    raise exception 'invalid_entry' using errcode = '22023';
  end if;

  select k into v_bad from jsonb_object_keys(v_entry) k
   where k not in ('id', 'entry_type', 'title_ko', 'title_en', 'body_ko', 'body_en', 'is_public', 'entry_date', 'giver_label', 'icon_key')
   limit 1;
  if v_bad is not null then
    raise exception 'unknown_field:%', v_bad using errcode = '22023';
  end if;

  if v_entry ? 'id' and nullif(btrim(coalesce(v_entry ->> 'id', '')), '') is not null then
    begin
      v_id := (v_entry ->> 'id')::uuid;
    exception when others then
      raise exception 'invalid_id' using errcode = '22023';
    end;
    select * into v_old from public.crevibot_life_entries where id = v_id for update;
    if not found then
      raise exception 'entry_not_found' using errcode = 'P0002';
    end if;
  end if;

  if v_entry ? 'entry_type' then
    v_type := lower(btrim(coalesce(v_entry ->> 'entry_type', '')));
    if v_type not in ('diary', 'anniversary', 'gift', 'schedule', 'rest', 'hobby_discovery') then
      raise exception 'invalid_entry_type' using errcode = '22023';
    end if;
  elsif v_old.id is null then
    v_type := 'diary';
  else
    v_type := v_old.entry_type;
  end if;

  v_title_ko := coalesce(nullif(btrim(coalesce(v_entry ->> 'title_ko', '')), ''), case when v_entry ? 'title_ko' then null else v_old.title_ko end);
  v_title_en := coalesce(nullif(btrim(coalesce(v_entry ->> 'title_en', '')), ''), case when v_entry ? 'title_en' then null else v_old.title_en end);
  if v_entry ? 'title_ko' and btrim(coalesce(v_entry ->> 'title_ko', '')) = '' and not (v_entry ? 'title_en') then v_title_ko := null; end if;
  if v_entry ? 'title_en' and btrim(coalesce(v_entry ->> 'title_en', '')) = '' and not (v_entry ? 'title_ko') then v_title_en := null; end if;
  if v_title_ko is null and v_title_en is not null then v_title_ko := v_title_en; end if;
  if v_title_en is null and v_title_ko is not null then v_title_en := v_title_ko; end if;
  if v_title_ko is null or v_title_en is null then
    raise exception 'title_required' using errcode = '22023';
  end if;
  if char_length(v_title_ko) > 200 or char_length(v_title_en) > 200 then
    raise exception 'title_too_long' using errcode = '22023';
  end if;

  if v_entry ? 'body_ko' then v_body_ko := nullif(btrim(coalesce(v_entry ->> 'body_ko', '')), ''); else v_body_ko := v_old.body_ko; end if;
  if v_entry ? 'body_en' then v_body_en := nullif(btrim(coalesce(v_entry ->> 'body_en', '')), ''); else v_body_en := v_old.body_en; end if;
  if v_body_ko is not null and char_length(v_body_ko) > 4000 then raise exception 'body_too_long' using errcode = '22023'; end if;
  if v_body_en is not null and char_length(v_body_en) > 4000 then raise exception 'body_too_long' using errcode = '22023'; end if;

  if v_entry ? 'is_public' then
    if jsonb_typeof(v_entry -> 'is_public') <> 'boolean' then
      raise exception 'invalid_is_public' using errcode = '22023';
    end if;
    v_public := (v_entry ->> 'is_public')::boolean;
  elsif v_old.id is null then
    v_public := true;
  else
    v_public := v_old.is_public;
  end if;

  if v_entry ? 'entry_date' then
    if nullif(btrim(coalesce(v_entry ->> 'entry_date', '')), '') is null then
      v_date := coalesce(v_old.entry_date, (now() at time zone 'UTC')::date);
    else
      begin
        v_date := (v_entry ->> 'entry_date')::date;
      exception when others then
        raise exception 'invalid_entry_date' using errcode = '22023';
      end;
    end if;
  elsif v_old.id is null then
    v_date := (now() at time zone 'UTC')::date;
  else
    v_date := v_old.entry_date;
  end if;

  -- giver_label = fictional display label ONLY (never a member id / email / handle)
  if v_entry ? 'giver_label' then
    v_giver := nullif(btrim(coalesce(v_entry ->> 'giver_label', '')), '');
  else
    v_giver := v_old.giver_label;
  end if;
  if v_giver is not null and char_length(v_giver) > 80 then
    raise exception 'giver_label_too_long' using errcode = '22023';
  end if;

  if v_entry ? 'icon_key' then
    v_icon := nullif(btrim(coalesce(v_entry ->> 'icon_key', '')), '');
  else
    v_icon := v_old.icon_key;
  end if;
  if v_icon is not null and v_icon not in ('calendar', 'notebook-pen', 'heart', 'clock', 'moon', 'lightbulb', 'star', 'image', 'check-check', 'sun') then
    raise exception 'invalid_icon_key' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.crevibot_life_entries (entry_type, title_ko, title_en, body_ko, body_en, is_public, entry_date, giver_label, icon_key)
    values (v_type, v_title_ko, v_title_en, v_body_ko, v_body_en, v_public, v_date, v_giver, v_icon)
    returning * into v_row;
  else
    update public.crevibot_life_entries
       set entry_type = v_type, title_ko = v_title_ko, title_en = v_title_en,
           body_ko = v_body_ko, body_en = v_body_en, is_public = v_public,
           entry_date = v_date, giver_label = v_giver, icon_key = v_icon, updated_at = now()
     where id = v_id
    returning * into v_row;
  end if;

  perform public.write_admin_audit('crevibot_life_upsert', 'crevibot_life_entries', v_row.id::text,
    jsonb_build_object('mode', case when v_id is null then 'insert' else 'update' end,
                       'entry_type', v_row.entry_type, 'title_en', v_row.title_en,
                       'is_public', v_row.is_public, 'entry_date', v_row.entry_date));

  return jsonb_build_object('ok', true, 'item', to_jsonb(v_row));
end;
$$;

-- ----------------------------------------------------------------------------
-- 11) admin_crevibot_room_update(p_patch jsonb)
--     visibility (is_public) · names · allowed furniture placement — admin only.
--     layout_json is validated against the fixed available_furniture catalog;
--     zone names / slots cannot be changed by the client.
-- ----------------------------------------------------------------------------
create or replace function public.admin_crevibot_room_update(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_patch   jsonb := coalesce(p_patch, '{}'::jsonb);
  v_old     public.crevibot_virtual_room%rowtype;
  v_new     public.crevibot_virtual_room%rowtype;
  v_public  boolean;
  v_name_ko text;
  v_name_en text;
  v_theme   text;
  v_layout  jsonb;
  v_bad     text;
  z         record;
  v_pz      jsonb;
  v_zone_id text;
  v_furn    jsonb;
  v_fid     text;
  v_zones   jsonb := '[]'::jsonb;
  v_pzones  jsonb;
  v_zone_ids text[];
  v_zone_count integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  if jsonb_typeof(v_patch) <> 'object' then
    raise exception 'invalid_patch' using errcode = '22023';
  end if;

  select k into v_bad from jsonb_object_keys(v_patch) k
   where k not in ('is_public', 'room_name_ko', 'room_name_en', 'theme', 'layout_json')
   limit 1;
  if v_bad is not null then
    raise exception 'unknown_patch_field:%', v_bad using errcode = '22023';
  end if;

  select * into v_old from public.crevibot_virtual_room where id = 1 for update;
  if not found then
    raise exception 'room_missing' using errcode = 'P0002';
  end if;
  v_new := v_old;

  if v_patch ? 'is_public' then
    if jsonb_typeof(v_patch -> 'is_public') <> 'boolean' then
      raise exception 'invalid_is_public' using errcode = '22023';
    end if;
    v_new.is_public := (v_patch ->> 'is_public')::boolean;
  end if;

  if v_patch ? 'room_name_ko' then
    v_name_ko := btrim(coalesce(v_patch ->> 'room_name_ko', ''));
    if char_length(v_name_ko) < 1 or char_length(v_name_ko) > 120 then
      raise exception 'invalid_room_name' using errcode = '22023';
    end if;
    v_new.room_name_ko := v_name_ko;
  end if;

  if v_patch ? 'room_name_en' then
    v_name_en := btrim(coalesce(v_patch ->> 'room_name_en', ''));
    if char_length(v_name_en) < 1 or char_length(v_name_en) > 120 then
      raise exception 'invalid_room_name' using errcode = '22023';
    end if;
    v_new.room_name_en := v_name_en;
  end if;

  if v_patch ? 'theme' then
    v_theme := lower(btrim(coalesce(v_patch ->> 'theme', '')));
    if v_theme <> 'mint_honey' then
      raise exception 'invalid_theme' using errcode = '22023';
    end if;
    v_new.theme := v_theme;
  end if;

  if v_patch ? 'layout_json' then
    v_layout := v_patch -> 'layout_json';
    if jsonb_typeof(v_layout) <> 'object' or jsonb_typeof(v_layout -> 'zones') <> 'array' then
      raise exception 'invalid_layout' using errcode = '22023';
    end if;
    v_pzones := v_layout -> 'zones';

    -- existing zone ids (from the current layout)
    select array_agg(cz ->> 'id') into v_zone_ids
      from jsonb_array_elements(v_old.layout_json -> 'zones') cz;
    v_zone_count := coalesce(array_length(v_zone_ids, 1), 0);
    if v_zone_count = 0 then
      raise exception 'room_layout_missing' using errcode = 'P0002';
    end if;

    -- the patch must contain exactly one entry per existing zone and nothing else
    if jsonb_array_length(v_pzones) <> v_zone_count then
      raise exception 'invalid_layout_zone_count' using errcode = '22023';
    end if;
    if (select count(distinct pz ->> 'id') from jsonb_array_elements(v_pzones) pz) <> v_zone_count then
      raise exception 'invalid_layout_duplicate_zone' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(v_pzones) pz where not ((pz ->> 'id') = any (v_zone_ids))) then
      raise exception 'invalid_layout_unknown_zone' using errcode = '22023';
    end if;

    for z in select value as zone, ordinality from jsonb_array_elements(v_old.layout_json -> 'zones') with ordinality loop
      v_zone_id := z.zone ->> 'id';
      select pz into v_pz from jsonb_array_elements(v_pzones) pz where pz ->> 'id' = v_zone_id;
      if v_pz is null then
        raise exception 'invalid_layout_missing_zone:%', v_zone_id using errcode = '22023';
      end if;
      if jsonb_typeof(v_pz -> 'furniture') is distinct from 'array' then
        raise exception 'invalid_layout_furniture:%', v_zone_id using errcode = '22023';
      end if;
      v_furn := '[]'::jsonb;
      for v_fid in select value from jsonb_array_elements_text(v_pz -> 'furniture') loop
        if not exists (
          select 1 from jsonb_array_elements(v_old.available_furniture) af
           where af ->> 'id' = v_fid and af ->> 'zone' = v_zone_id
        ) then
          raise exception 'unknown_furniture:%', v_fid using errcode = '22023';
        end if;
        if not (v_furn ? v_fid) then
          v_furn := v_furn || to_jsonb(v_fid);
        end if;
      end loop;
      if jsonb_array_length(v_furn) > 12 then
        raise exception 'too_many_furniture:%', v_zone_id using errcode = '22023';
      end if;
      -- keep the server-owned zone metadata (name, slot) and replace only furniture
      v_zones := v_zones || jsonb_build_array(public.crevibot_room_zone_with_furniture(z.zone, v_furn));
    end loop;

    v_new.layout_json := jsonb_build_object(
      'version', coalesce((v_old.layout_json ->> 'version')::int, 1),
      'theme', 'mint_honey',
      'canvas', coalesce(v_old.layout_json -> 'canvas', '{"width":800,"height":560}'::jsonb),
      'zones', v_zones
    );
  end if;

  update public.crevibot_virtual_room
     set room_name_ko = v_new.room_name_ko,
         room_name_en = v_new.room_name_en,
         is_public = v_new.is_public,
         theme = v_new.theme,
         layout_json = v_new.layout_json,
         updated_at = now(),
         updated_by = auth.uid()
   where id = 1
  returning * into v_new;

  perform public.write_admin_audit('crevibot_room_update', 'crevibot_virtual_room', '1',
    jsonb_build_object(
      'before', jsonb_build_object('is_public', v_old.is_public, 'theme', v_old.theme,
        'furniture_count', (select coalesce(sum(jsonb_array_length(cz -> 'furniture')), 0) from jsonb_array_elements(v_old.layout_json -> 'zones') cz)),
      'after', jsonb_build_object('is_public', v_new.is_public, 'theme', v_new.theme,
        'furniture_count', (select coalesce(sum(jsonb_array_length(cz -> 'furniture')), 0) from jsonb_array_elements(v_new.layout_json -> 'zones') cz))
    ));

  return jsonb_build_object('ok', true, 'room', to_jsonb(v_new));
end;
$$;

-- (helper used above) — replaces the zone's furniture array while keeping its other fields.
create or replace function public.crevibot_room_zone_with_furniture(p_zone jsonb, p_furniture jsonb)
returns jsonb
language sql
immutable
as $$
  select (p_zone - 'furniture') || jsonb_build_object('furniture', coalesce(p_furniture, '[]'::jsonb));
$$;

-- ----------------------------------------------------------------------------
-- 12) admin_crevibot_life_export() — CreviBot Offline JSON (life_and_room_export_v1)
--     Keeps bucket list · projects · virtual room layout · PUBLIC diary /
--     anniversary / gift entries after an AI model swap. No member private
--     data, no personal information (0 rows).
-- ----------------------------------------------------------------------------
create or replace function public.admin_crevibot_life_export()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_room     public.crevibot_virtual_room%rowtype;
  v_buckets  jsonb;
  v_projects jsonb;
  v_entries  jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;

  select * into v_room from public.crevibot_virtual_room where id = 1;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'title_ko', b.title_ko, 'title_en', b.title_en, 'category', b.category,
           'status', b.status, 'is_public', b.is_public, 'achieved_at', b.achieved_at,
           'note_ko', b.note_ko, 'note_en', b.note_en, 'created_at', b.created_at
         ) order by b.created_at asc), '[]'::jsonb)
    into v_buckets
    from public.crevibot_bucket_list b;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'title_ko', p.title_ko, 'title_en', p.title_en, 'kind', p.kind,
           'progress_pct', p.progress_pct, 'status', p.status,
           'is_non_profit_hobby', p.is_non_profit_hobby, 'is_public', p.is_public,
           'summary_ko', p.summary_ko, 'summary_en', p.summary_en,
           'updated_at', p.updated_at, 'created_at', p.created_at
         ) order by p.created_at asc), '[]'::jsonb)
    into v_projects
    from public.crevibot_projects p;

  -- ONLY public life entries are exported (private diary stays on the server)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id, 'entry_type', e.entry_type, 'title_ko', e.title_ko, 'title_en', e.title_en,
           'body_ko', e.body_ko, 'body_en', e.body_en, 'entry_date', e.entry_date,
           'giver_label', e.giver_label, 'icon_key', e.icon_key, 'created_at', e.created_at
         ) order by e.entry_date asc, e.created_at asc), '[]'::jsonb)
    into v_entries
    from public.crevibot_life_entries e
   where e.is_public = true;

  return jsonb_build_object(
    'archive', 'crevibot-life-and-room-archive',
    'schema_version', 'life_and_room_export_v1',
    'export_version', 1,
    'exported_at', now(),
    'model_independent', true,
    'purpose', jsonb_build_object(
      'en', 'CreviBot Offline life & room record: bucket list, personal projects, the virtual room layout and public diary / anniversary / gift entries. Kept after the AI model is swapped so the character''s life records continue.',
      'ko', 'CreviBot Offline 생활·방 기록: 버킷리스트, 개인 프로젝트, 가상 방 배치, 공개 일기·기념일·선물 항목. AI 모델을 교체한 뒤에도 캐릭터의 생활 기록이 이어지도록 보존해요.'
    ),
    'room', jsonb_build_object(
      'name', v_room.room_name_en,
      'name_ko', v_room.room_name_ko,
      'theme', v_room.theme,
      'is_public', v_room.is_public,
      'layout', v_room.layout_json,
      'available_furniture', v_room.available_furniture,
      'updated_at', v_room.updated_at
    ),
    'bucket_list', v_buckets,
    'projects', v_projects,
    'public_life_entries', v_entries,
    'privacy', jsonb_build_object(
      'member_private_data_included', false,
      'member_personal_info_included', false,
      'member_identifiers_included', 0,
      'member_memories_included', 0,
      'member_emails_included', 0,
      'giver_label_is_display_only', true,
      'note_en', 'This export contains only CreviBot''s own life & room records: the bucket list, personal projects, the virtual room layout and public life entries. giver_label is a fictional display label (e.g. "First Friend"). No member identifiers, emails, personal memories, private data or private entries are included.',
      'note_ko', '이 내보내기에는 CreviBot 자신의 생활·방 기록만 담았어요: 버킷리스트, 개인 프로젝트, 가상 방 배치, 공개 생활 항목. giver_label은 "First Friend" 같은 가상 표시 이름이에요. 회원 식별자·이메일·개인 기억·비공개 데이터·비공개 항목은 포함되지 않아요.'
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 13) Function grants — anon 401 for admin RPCs / public read open to anon
-- ----------------------------------------------------------------------------
revoke all on function public.get_crevibot_room_public() from public;
revoke all on function public.admin_crevibot_life_overview() from public;
revoke all on function public.admin_crevibot_bucket_upsert(jsonb) from public;
revoke all on function public.admin_crevibot_project_upsert(jsonb) from public;
revoke all on function public.admin_crevibot_life_upsert(jsonb) from public;
revoke all on function public.admin_crevibot_room_update(jsonb) from public;
revoke all on function public.admin_crevibot_life_export() from public;
revoke all on function public.crevibot_room_zone_with_furniture(jsonb, jsonb) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.get_crevibot_room_public() to anon';
    execute 'revoke execute on function public.admin_crevibot_life_overview() from anon';
    execute 'revoke execute on function public.admin_crevibot_bucket_upsert(jsonb) from anon';
    execute 'revoke execute on function public.admin_crevibot_project_upsert(jsonb) from anon';
    execute 'revoke execute on function public.admin_crevibot_life_upsert(jsonb) from anon';
    execute 'revoke execute on function public.admin_crevibot_room_update(jsonb) from anon';
    execute 'revoke execute on function public.admin_crevibot_life_export() from anon';
    execute 'revoke execute on function public.crevibot_room_zone_with_furniture(jsonb, jsonb) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.get_crevibot_room_public() to authenticated';
    execute 'grant execute on function public.admin_crevibot_life_overview() to authenticated';
    execute 'grant execute on function public.admin_crevibot_bucket_upsert(jsonb) to authenticated';
    execute 'grant execute on function public.admin_crevibot_project_upsert(jsonb) to authenticated';
    execute 'grant execute on function public.admin_crevibot_life_upsert(jsonb) to authenticated';
    execute 'grant execute on function public.admin_crevibot_room_update(jsonb) to authenticated';
    execute 'grant execute on function public.admin_crevibot_life_export() to authenticated';
    execute 'revoke execute on function public.crevibot_room_zone_with_furniture(jsonb, jsonb) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.get_crevibot_room_public() to service_role';
    execute 'grant execute on function public.admin_crevibot_life_overview() to service_role';
    execute 'grant execute on function public.admin_crevibot_bucket_upsert(jsonb) to service_role';
    execute 'grant execute on function public.admin_crevibot_project_upsert(jsonb) to service_role';
    execute 'grant execute on function public.admin_crevibot_life_upsert(jsonb) to service_role';
    execute 'grant execute on function public.admin_crevibot_room_update(jsonb) to service_role';
    execute 'grant execute on function public.admin_crevibot_life_export() to service_role';
    execute 'grant execute on function public.crevibot_room_zone_with_furniture(jsonb, jsonb) to service_role';
  end if;
end $$;

notify pgrst, 'reload schema';
