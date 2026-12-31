# Avatar upload & blog-creation wizard fix (2026-12-31)

Android Chrome / PWA bug report: on the Crevia 2.0 blog-creation screen the gallery
opened and a photo could be picked, but right afterwards the image was not registered
and the picker showed “선택된 파일 없음” / “No file selected” again.

## Root cause (code — no DB/RLS problem)

1. **Auth refresh repainted the whole page.** `C2.boot()` registers
   `supabase.auth.onAuthStateChange(...)` and called `C2.requestRender()` for every
   `SIGNED_IN` / `TOKEN_REFRESHED` / `INITIAL_SESSION` event. supabase-js
   (`autoRefreshToken`) refreshes the token when the tab becomes visible again
   (`visibilitychange`, e.g. returning from the Android gallery/camera sheet) and
   whenever the access token is near expiry. That re-render rebuilt the wizard DOM
   from scratch → the `<input type="file">` element was replaced, so the browser
   showed “No file selected” again and the typed form values / chosen `File` were lost.
2. **The wizard relied only on the DOM `<input>` for the chosen file**
   (`form.elements` / `element.files[0]`), so any repaint lost it. Validation errors
   also called `rerenderKeepScroll()` → same loss, silently.
3. **No instant preview / no format check in the wizard** — only a size check that
   cleared `input.value = ''` (back to “선택된 파일 없음”) with an English-only message.
4. **`wiz-avatar-url` threw `ReferenceError: p is not defined`** when the URL field was
   cleared, and `C2.safeUrl()` resolved half-typed relative strings (`abc`) against the
   page URL → broken preview / relative URLs accepted (also for cover URL).
5. **Translation gap:** the whole `#/create-blog` wizard (views-blog.js) and the
   Settings → Edit profile / Blog management sheets were hardcoded English even in KO.
6. **Edit Home had no avatar-URL field** and uploaded without a local preview.

Storage itself was fine: bucket `crevia2-avatars` (public read, 5 MiB limit,
`image/png|jpeg|webp|gif`) and the 4 owner-folder RLS policies from 001 were already
in place — **no 019 SQL migration was needed** (re-verified live: anon/other-folder
writes still denied).

## Fix

- `js/core.js`: auth listener repaints **only when the signed-in account changes**
  (`prev !== session.user.id`). `TOKEN_REFRESHED`/same-user events just update
  `st.session`/`st.user`. Added `C2.strictHttpUrl`, `C2.AVATAR_MAX_BYTES` (5,242,880),
  `C2.avatarFileMax()`, `C2.imageFileKind()` (canonical MIME + extension, handles
  Android's empty type / `image/jpg`), `C2.readImagePreview()`, and wizard file state
  (`st.wizardFile`, `st.wizardFileError`, `st.wizardAvatarPreview`).
- `js/views-blog.js` (wizard): chosen `File` is kept in `C2.state` and survives any
  repaint; the real file input is an invisible overlay on a “Choose image” button
  (`.file-btn-wrap` / `.file-input-overlay`) so the browser’s own “No file selected”
  text is never shown; the file name + size + instant local preview come from state;
  type/size validation (PNG/JPG/JPEG/WebP/GIF, 5 MiB) with specific KO/EN messages;
  submit validates inline (no repaint), uploads with canonical `contentType`, maps
  storage/RLS/size/mime errors to friendly KO/EN text, creates the blog first and
  removes an orphan upload if the profile save fails; all wizard strings via i18n.
- `js/blog-home.js` (Edit Home): instant preview + upload with MIME check, avatar URL
  input added (strict https validation + load-failure message), strict cover URL
  validation, localized cover presets, state-driven preview, save blocked while an
  upload is in flight.
- `js/views-settings.js`: Edit profile / Blog management sheets translated (KO/EN),
  strict avatar-URL validation + live avatar preview.
- `js/i18n.js`: `wizard.*`, `blog.avatar.*`, `blog.cover.*`, `settings.sheet.*` keys
  added in EN and KO (key counts equal: 1371/1371).
- `styles.css`: `.file-btn-wrap`, `.file-input-overlay`, `.avatar-upload-row`,
  `.avatar-file-name`.
- `sw.js`: cache `crevia2-shell-v13` → `v14` so installed PWAs pick up the fixed JS.

## Verified (live)

- API/Storage 29/29: member + admin uploads PNG/JPG/JPEG/WebP/GIF ≤5 MiB → 200, public
  URL 200 with correct Content-Type; 6 MiB → 413 (EntityTooLarge); text/plain and
  image/svg+xml → 415; anon upload → 403; other-user folder write/delete → 403;
  `check_upload_allowed` own=true / foreign=not_authorized; baseline restored after.
- Live Playwright (KO/EN × 390×844 mobile / 1280×800 PC × light/dark), admin + member
  temp accounts: file pick → name + preview → submit → blog created → reload keeps
  avatar; duplicate slug keeps the chosen file and shows the inline KO/EN error;
  >5 MiB / wrong type messages; invalid/valid avatar URL; Edit Home upload → Save →
  reload; KO screens show 0 leftover English; console errors 0, HTTP 4xx/5xx 0
  (besides the intentional duplicate-slug 409), horizontal overflow 0.
- No other file pickers exist in the app yet (post images/videos/cover upload are not
  implemented — covers are URL/preset only), so nothing else shared the bug.
