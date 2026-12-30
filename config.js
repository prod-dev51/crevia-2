/* =============================================================================
 * Crevia 2.0 — public runtime configuration (safe to ship in a browser)
 * -----------------------------------------------------------------------------
 * Both values below are Supabase's PUBLIC project URL and PUBLISHABLE (anon)
 * key, which are designed to be exposed to browsers — access is controlled by
 * Row Level Security, never by hiding these.
 *
 * NEVER put a privileged server key, DB password, OAuth client secret or
 * the IP_HASH_SECRET here. Those live only in Supabase dashboard / Edge secrets.
 * The publishable key below can be rotated in Supabase → Project Settings → API.
 * ========================================================================== */
window.CREVIA2_CONFIG = {
  SUPABASE_URL: 'https://aroxciycxjiqyzdgbndr.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_te-A-pN40oTDpK0N3CI6vQ_XCdI7M7c',
  // Optional explicit app base URL for auth redirects. Leave empty to derive it
  // from the current location (GitHub Pages: https://prod-dev51.github.io/crevia-2/).
  APP_BASE_URL: '',
  // Modular CAPTCHA adapter (js/captcha.js). PUBLIC values only — the provider
  // SECRET lives in Supabase Edge secrets (HCAPTCHA_SECRET / TURNSTILE_SECRET /
  // RECAPTCHA_SECRET) and the token is verified server-side by verify-captcha.
  // provider: 'hcaptcha' (image-selection grid, recommended) | 'turnstile' |
  //           'recaptcha_v2' | 'none' (default while unconfigured during local dev)
  CAPTCHA: {
    provider: 'none',
    siteKey: '',
    verifyEndpoint: 'verify-captcha'
  },
  // Optional future app-store listings (PWA install sheet + Settings → App info).
  // Leave empty during the beta: the UI shows an honest "Coming soon" badge.
  // Paste real https:// store URLs here only when the apps are actually live.
  appLinks: {
    googlePlay: '',
    appStore: '',
    oneStore: ''
  }
};
