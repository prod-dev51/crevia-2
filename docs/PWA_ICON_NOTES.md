# PWA app icon fix (2026-12-31)

Problem: on Android home screens the installed Crevia icon showed a white border, margin and
double rounded corners. The old files:

| file | problem |
| --- | --- |
| icon-192.png / icon-512.png (`any`) | transparent rounded corners (17,406 transparent px in 512) → OS mask showed a transparent/double edge |
| icon-512-maskable.png (`maskable`) | pale `#f2faf6` background with a smaller green rounded square inside → white border + margin + double corners |
| favicon-32.png | transparent rounded corners |
| apple-touch-icon-180.png | OK (opaque `#1f8f6d`) but bee was smaller than the any icon |

Fix (generated locally with Playwright canvas — $0):

- **Full-bleed green** `#1f8f6d → #157358` diagonal gradient filling the whole square
  (no rounded corners, no transparency — alpha 255 everywhere, edge pixels all green).
- **White bee unchanged**: same paths, stripe cut-outs, size and center as the old 512 icon
  (white bbox 67.2% × 63.7%, centre 0.499 / 0.509) — verified pixel-row stripe profile matches.
- `icon-192.png`, `icon-512.png`, `icon-192-maskable.png`, `icon-512-maskable.png`,
  `apple-touch-icon-180.png` (RGB, opaque), `favicon-32.png`.
- Maskable safe zone: every white pixel is within radius 0.35·w of the centre (limit 0.40·w
  = Ø80% safe circle) → circle / squircle / rounded-square Android masks never cut the bee.
- `manifest.webmanifest`: icons = 192 & 512 `any` + 192 & 512 `maskable`;
  `id` `/crevia-2/`, `start_url` `/crevia-2/#/home`, `scope` `/crevia-2/`,
  `display: standalone`, `theme_color #1f8f6d`, `background_color #f2faf6` kept.
- `sw.js`: cache `crevia2-shell-v14` → `v15`, shell list adds `icon-192-maskable.png`.
- `index.html`: added `<link rel="icon" type="image/png" sizes="192x192|512x512">` for the new PNGs.

Verification: `work/crevia-2-ops/pwa_icons/icon_pixel_check.json` (0 transparent px, green
corners, no white edge, safe-circle pass), `browser/crevia2_icons/icons_before_after.png`
(before/after + circle/squircle mask simulation), live manifest/SW/icon HTTP checks.
Samsung Internet / Chrome real-device install still has to be confirmed by the user on the phone.
