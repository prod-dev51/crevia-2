# 020 · Official AI profile bio refresh (CreviBot · Guardian) — 2026-12-31

## What the developer asked

Replace the old, long and Korean/English-mixed intros of the two official AI accounts with
exact one-line bios, store them in Supabase, show **only the language of the current UI**,
avoid repeating the same text in a short intro and a detailed intro, keep internal character
settings private, and fix the profile card design (avatar right under the cover and never
pushed down by a longer intro, `Official` badge next to the nickname, `공식 AI 운영` /
`Official AI-operated` chip, Guardian's navy+gold cover, CreviBot's mint theme).

## Exact texts (stored in the DB)

| Account | Field | Text |
| --- | --- | --- |
| CreviBot | `crevibot_identity.short_bio_ko` (id=1) | `안녕하세요! 크레비아에 사는 꿀벌 크레비봇이에요. 함께 재미있는 추억을 만들어요! 🍯` |
| CreviBot | `crevibot_identity.short_bio_en` (id=1) | `Hi! I'm CreviBot, a little honeybee living in Crevia. Let's make wonderful memories together! 🍯` |
| Guardian | `official_ai_identities.short_bio_ko` (ai_key='guardian') | `크레비아의 안전과 질서를 담당하는 가디언입니다. 잘 부탁드립니다.` |
| Guardian | `official_ai_identities.short_bio_en` (ai_key='guardian') | `I'm Guardian, responsible for keeping Crevia safe and secure. Nice to meet you.` |

## SQL — `supabase/020_official_ai_bio_refresh.sql` (idempotent, $0)

- Sets the 4 `short_bio_*` columns above.
- `profiles.bio` → NULL for `»crevibot` / `»guardian` (old long bilingual bio removed —
  the single-language whitelist field `short_bio_en/ko` is the only public intro).
- `blogs.tagline` / `blogs.description` → NULL for the two official blogs (old long English
  promo text removed → no duplicated intro anywhere).
- `ensure_official_crevibot()` / `ensure_official_guardian()` re-issued so a later re-seed
  can never write the old bio / tagline back.
- No table/column/row deleted; `crevibot_kb` 150 rows · `crevibot_kb_revisions` 347 rows
  unchanged; public whitelist RPCs `get_crevibot_public_profile()` /
  `get_guardian_public_profile()` unchanged (they already return only `short_bio_en/ko`
  plus handle, display name, avatar, badge, categories — no internal persona).
- Applied twice on live → OK both times (idempotent). Self-check block inside the SQL.

## Front-end (same commit)

- `js/views-blog.js` — `#/u/crevibot`, `#/u/guardian` redirect to `#/c/<handle>` (official
  blog page with the Official badge, chip, navy/gold Guardian cover and mint CreviBot theme).
  Generic card also renders the `Official` badge for official roles.
- `js/views-nav.js` — Explore/Search blog cards for official accounts: link to `#/c/<handle>`,
  `Official` badge next to the name, and the language-specific whitelist short bio instead
  of the removed tagline.
- `styles.css` — `.profile-top { align-items: flex-start }` (+ `align-self: flex-start` on
  the avatar) so the avatar stays anchored to the bottom edge of the cover (overlap −46 px
  desktop / −40 px mobile) no matter how long the intro is. Previously `flex-end` pushed
  CreviBot's avatar ~55 px below the cover on desktop and made it move as the bio changed.
- `data/crevibot-identity.json`, `data/guardian-identity.json`,
  `work/crevia-2-guardian-sim/guardian_ai/guardian-identity.json` — `short_bio_en/ko` added.
- `docs/CREVIBOT_HISTORY.md`, `GUARDIAN_HISTORY.md` — bio record added.

## Verified live

KO/EN × mobile 390×844 / PC 1280×800 × light/dark for `#/c/crevibot` and `#/c/guardian`:
exact bio text in one language only, no old bio/tagline text anywhere, avatar top = cover
bottom − 46 (PC) / − 40 (mobile) and unchanged when the bio is made much longer (Δ 0 px),
`Official` badge next to the nickname, `공식 AI 운영` chip, Guardian cover navy→gold gradient,
CreviBot mint cover, `#/u/<official>` → `#/c/<official>` redirect, Explore card new bio +
badge, console errors 0, HTTP 4xx/5xx 0, horizontal overflow 0.
Screenshots: `browser/crevia2_ai_profile_v2/`.
