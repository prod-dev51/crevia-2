# Crevia 2.0 — Global SEO & Launch Guide

> Scope: the `crevia-2` GitHub Pages site (`https://prod-dev51.github.io/crevia-2/`).
> Crevia v1.0 (`prod-dev51/crevia`) is a separate project and is not touched here.
> Cost: **$0** — no paid search ads, no paid SEO services, no AI / translation APIs.

## 1. Official branding (already shipped)

| Item | Value |
| --- | --- |
| Official English title | `Crevia – Your Blog, Your World.` |
| Official English description | `Create your own blog, discover stories that match your interests, and make friends around the world.` |
| Canonical home | `https://prod-dev51.github.io/crevia-2/` |
| OG image | `https://prod-dev51.github.io/crevia-2/assets/icons/icon-512.png` (512×512) |
| Locales | `og:locale=en_US`, `og:locale:alternate=ko_KR` |
| Twitter/X card | `summary` + title / description / image |

All of these live in `index.html` (`<title>`, `<meta name="description">`, Open
Graph, Twitter card, `hreflang`, icons, manifest, theme-color).

### Icons & PWA files

- `assets/mascots/crevia-bee-mark.svg` — SVG favicon (animated colour-scheme aware)
- `assets/icons/favicon-32.png` — 32×32
- `assets/icons/apple-touch-icon-180.png` — 180×180 (opaque mint, iOS safe)
- `assets/icons/icon-192.png`, `assets/icons/icon-512.png` — `purpose: any`
- `assets/icons/icon-512-maskable.png` — 512×512 `purpose: maskable` (generous safe-zone padding on `#f2faf6`)
- `manifest.webmanifest` — `name/short_name: Crevia`, `id: /crevia-2/`,
  `start_url: /crevia-2/#/home`, `scope: /crevia-2/`, `display: standalone`,
  `orientation: portrait-primary`, `background_color: #f2faf6`, `theme_color: #1f8f6d`
- `sw.js` — privacy-safe service worker (static shell only; **never** caches
  `/rest/`, `/auth/`, `/storage/`, `/functions/`, cross-origin or credentialed requests)

> **Origin-relative note:** `manifest.webmanifest` uses the GitHub Pages project
> path `/crevia-2/`. If Crevia is ever served from a different path (custom
> domain `https://crevia.example/` or a sub-folder), change `id`, `start_url` and
> `scope` in `manifest.webmanifest`, plus the absolute URLs in `index.html`
> (OG/Twitter/hreflang) and `sitemap.xml`. `sw.js` registers from
> `C2.appBase() + 'sw.js'` with that same scope, so it follows automatically.

## 2. Pre-launch safe default (CURRENT state)

The beta is **not indexed** until you intentionally flip the switch:

- `index.html`: `<meta name="robots" content="noindex, nofollow" />`
- `robots.txt`: `User-agent: *` / `Disallow: /`
- Search-engine verification tags are **commented out** on purpose — no fake
  tokens are shipped.

This is deliberate: during the invite-only beta, pages behind the approval gate
(settings, admin, friends, alerts) should never appear in search results or be
crawled at all.

## 3. How to flip at official launch

1. **`index.html`** — replace the robots meta tag:
   ```html
   <meta name="robots" content="index, follow" />
   ```
2. **`robots.txt`** — delete the pre-launch lines and uncomment the launch
   template (it allows the public site and disallows member-only areas):

   ```txt
   User-agent: *
   Allow: /
   Disallow: /#/admin
   Disallow: /#/settings
   Disallow: /#/friends
   Disallow: /#/alerts
   Disallow: /#/write
   Disallow: /#/search
   Sitemap: https://prod-dev51.github.io/crevia-2/sitemap.xml
   ```

   Keep `Disallow` for admin / settings / friends / alerts (and, optionally,
   write / search) — these are member-only surfaces and must stay out of
   indexes. Never list them in `sitemap.xml`.

3. **`sitemap.xml`** — the shipped file is a launch template that lists only
   public entry pages: the home page plus the `?lang=en` and `?lang=ko`
   language variants (with `xhtml:link` hreflang alternates). It **never**
   lists friends, private blogs, DMs, settings, admin or search routes.

4. **Search-engine ownership verification** — paste your real tokens into the
   commented block in `index.html` (then re-comment nothing; keep the values
   out of public commit messages if you prefer):
   - Google Search Console → `google-site-verification`
   - Bing Webmaster Tools → `msvalidate.01`
   - Naver Search Advisor → `naver-site-verification`
   - Yandex Webmaster → `yandex-verification`

5. **Submit** `https://prod-dev51.github.io/crevia-2/sitemap.xml` in Google
   Search Console, Bing Webmaster Tools, Naver Search Advisor and Yandex
   Webmaster.

6. **`config.js` app links (optional)** — `appLinks: { googlePlay, appStore, oneStore }`
   is empty during the beta, so the Install sheet / Settings → App info shows an
   honest **Coming soon** badge for each store (Google Play · App Store · ONE store).
   Paste real `https://` store URLs only once the apps are actually live.

## 4. Language strategy (Display Language vs Content Languages)

- **Display Language (UI locale):** `en` / `ko` active today (more locales plug
  into `js/i18n.js`). Stored in `localStorage` + `profiles.user_preferences.language`.
- **Content Languages:** multi-select reading / recommendation languages stored
  in `profiles.user_preferences.content_languages` (`['all']` by default, or e.g.
  `['ko','ja']`; supported: `en, ko, ja, zh, fr, de, es`). Completely separate
  from the Display Language and from the public country flag (`profiles.country_code`).
  - `get_home_feed` (SQL 006) **prioritizes** matching `posts.language` rows in
    **Recommended** only. Latest / Search / Friends / Popular stay unfiltered so
    every language remains browseable.
  - Posts carry their own `posts.language` (`en|ko|ja|zh|fr|de|es|other`, default
    `en`) — never tied to the author's flag.
- **hreflang placeholders:** `?lang=en`, `?lang=ko`, `x-default` → base URL.
  The app reads `?lang=` on load as a Display Language hint and strips it from
  the address bar (no redirect, no content change). This is the clean
  query-parameter strategy; a path-based strategy (`/crevia-2/ko/`) can replace
  the three `<link rel="alternate">` lines later without touching the UI.
- **Auto-Translation** is a future hook only (`C2.contentLanguages.autoTranslate`,
  status `coming_soon`). Nothing is wired and no AI / paid translation API is
  connected. The Settings → Language panel shows an honest "Coming soon" notice
  and a disabled `Original / Translated` preview stub.

## 5. Honest limitation: hash-SPA URLs and crawlers

Crevia 2.0 is a **hash-routed single-page app**:

- `#/home`, `#/explore`, `#/search` are fragments of one document
  (`https://prod-dev51.github.io/crevia-2/`). Everything after `#` is **not sent
  to the server** and is not a separate URL to crawlers, so there is one real
  indexable page today — the app shell with its official title/description/OG.
- **Per-blog and per-post URLs** such as `#/u/<handle>` or a future `#/p/<id>`:
  - Search engines generally ignore or mishandle `#` fragments.
  - Social link-preview crawlers (X/Twitter, Slack, Discord, Facebook, KakaoTalk)
    do **not** run JavaScript — they only read the static HTML `<head>`. They
    will always show the site-wide OG title/description/image, never a specific
    blog's or post's title/cover.
- **What is needed later for per-blog / per-post SEO & previews:**
  1. Static **prerender** at build/deploy time — generate one real HTML file per
     public blog/post with its own `<title>`, description, `og:image`,
     `canonical` and `hreflang` (the app already has every field: blog name,
     tagline, cover, post title/excerpt/language).
  2. Or **SSR** (e.g. a lightweight Supabase Edge Function / static site
     generator) serving those paths with path-based routing (`/u/<handle>`)
     instead of hash fragments.
  3. Only then add those public blog/post URLs to `sitemap.xml` (still never
     private blogs, friends-only posts, DMs, settings or admin).
- Until then, keep the pre-launch `noindex` through launch if you want the beta
  hidden; flipping to `index, follow` at launch still gives a clean official
  home page for brand searches (Crevia · Your Blog, Your World.).

## 6. What this bundle does NOT do

- No live Supabase project changes (SQL 006 is validated locally; apply it in the
  Supabase SQL editor only when you are ready to deploy).
- No pushes to GitHub, no edits to Crevia v1.0 (`prod-dev51/crevia`).
- No paid search ads, no paid AI / translation / SEO APIs.
- No fake verification tokens, no fake store links, no fake install prompts.
