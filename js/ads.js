/* =============================================================================
 * Crevia 2.0 — modular banner ad engine (free, ad-supported platform; NO paid tiers)
 * -----------------------------------------------------------------------------
 * Hosting-safe placement rules (hard guard, enforced here AND by CSS):
 *   · Banner ads render ONLY on:
 *       1. the Home feed             → slot `home_feed` (inline between posts)
 *       2. the public blog/post view → slot `post_side_sticky` (300×600 desktop
 *          sticky rail, ≥1200px wide & ≥700px tall) + slot `post_bottom`
 *          (responsive banner under the content on mobile / tablet)
 *   · NEVER on Messages, AI chat sheets (CreviBot / Guardian), Write (#/write),
 *     Admin pages (#/admin/*), Explore/Search, Settings, Auth or official AI blogs.
 *   · At most ONE fixed (sticky) ad per screen.
 *   · Nothing is auto-refreshed and there is no click-bait / forced video / interstitial.
 *
 * Safety gate: a slot renders for normal users ONLY when ALL of these are true:
 *   1. platform_settings.ads_enabled  = true   (global master switch)
 *   2. platform_settings.ads_approved = true   (review approval lock)
 *   3. platform_settings.ad_provider <> 'none' (provider selected)
 *   4. ad_slots.is_enabled = true for that slot
 *   5. the current route is an allowed banner surface (see above)
 * If the gate is closed, normal users see nothing at all — and no empty space
 * (renderSlot returns '', so the layout falls back to a single column).
 * Admins can flip the local "Preview slots" toggle to inspect dashed admin-only
 * placeholders (never real ads, never visible to other members).
 *
 * Rewarded ads (AI usage recovery) are a COMPLETELY SEPARATE system living in
 * crevibot.js + the ai_platform_settings.rewarded_ad_* columns — they are not
 * controlled by this file.
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var PREVIEW_KEY = 'crevia2_ad_preview';

  function tt(key, fallback) { return window.C2_I18N ? window.C2_I18N.t(key, fallback) : fallback; }

  var SLOT_META = [
    { key: 'home_feed', label: 'Home feed inline', surface: 'Home feed (#/) · inline between posts', size: 'Responsive',
      description: 'Inline slot between posts in the unified home feed.' },
    { key: 'post_side_sticky', label: 'Public post · desktop sticky rail', surface: 'Public blog / post view (#/u/<handle>) · ≥1200px & ≥700px tall', size: '300×600',
      description: 'Right-margin 300×600 vertical slot that sticks beside the post view (top 84px) and scrolls away with the content.' },
    { key: 'post_bottom', label: 'Public post · bottom banner', surface: 'Public blog / post view (#/u/<handle>) · mobile & tablet (below content)', size: 'Responsive',
      description: 'Responsive banner at the bottom of the public post view on mobile and tablet.' }
  ];

  /* Retired slot keys still exist in the ad_slots table (kept for history) but
   * are never rendered anywhere: Explore (blog_list) and My Blog sidebar
   * (desktop_sidebar) are not allowed banner surfaces any more. */
  var RETIRED_SLOTS = ['blog_list', 'desktop_sidebar'];

  var ads = (C2.ads = {
    PREVIEW_KEY: PREVIEW_KEY,
    SLOTS: SLOT_META,
    RETIRED_SLOTS: RETIRED_SLOTS,
    providers: {},

    load: async function () {
      var st = C2.state;
      if (!st.sb) return null;
      try {
        var r = await st.sb.from('public_ad_settings').select('*').maybeSingle();
        if (!r.error) st.adConfig = r.data || null;
      } catch (e) { /* ignore */ }
      return st.adConfig;
    },

    config: function () { return C2.state.adConfig || null; },

    isPreview: function () {
      try { return localStorage.getItem(PREVIEW_KEY) === '1'; } catch (e) { return false; }
    },
    setPreview: function (on) {
      try { localStorage.setItem(PREVIEW_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ }
    },

    /** True only when the global safety gate is fully open. */
    isLive: function () {
      var c = ads.config();
      return !!(c && c.ads_enabled === true && c.ads_approved === true && c.ad_provider && c.ad_provider !== 'none');
    },

    slotEnabled: function (key) {
      var c = ads.config();
      if (!c || !Array.isArray(c.slots)) return false;
      for (var i = 0; i < c.slots.length; i++) {
        if (c.slots[i].key === key) return c.slots[i].is_enabled === true;
      }
      return false;
    },

    gateReason: function () {
      var c = ads.config();
      if (!c) return 'Ad configuration unavailable';
      if (!c.ads_enabled) return 'Ads master is OFF';
      if (!c.ads_approved) return 'Real ads blocked until review approval (ads_approved = false)';
      if (!c.ad_provider || c.ad_provider === 'none') return 'No ad provider selected';
      return 'This slot is switched OFF';
    },

    /** HARD GUARD — banner ads are allowed ONLY on the home feed and the public post view. */
    isSurfaceAllowed: function (key) {
      var parts = (C2.parseRoute().parts || []);
      // Home feed lives at #/home (and the bare #/ root).
      if (key === 'home_feed') return (parts.length === 1 && parts[0] === 'home') || parts.length === 0;
      if (key === 'post_side_sticky' || key === 'post_bottom') return parts.length === 2 && parts[0] === 'u';
      return false;
    },

    /** Providers register a tiny adapter. Real network code goes ONLY inside mount(). */
    registerProvider: function (id, adapter) {
      ads.providers[id] = Object.assign({ id: id, kind: 'display', mount: function () { return ''; } }, adapter);
    },

    /** Render a slot into HTML. Returns '' when closed, off-surface, or not allowed. */
    renderSlot: function (key, opts) {
      opts = opts || {};
      var st = C2.state;
      var meta = null;
      for (var i = 0; i < SLOT_META.length; i++) if (SLOT_META[i].key === key) meta = SLOT_META[i];
      if (!meta) return '';

      // Hard placement guard — refuses banner ads on Messages / AI chat / Write / Admin etc.
      if (!ads.isSurfaceAllowed(key)) return '';

      var live = ads.isLive() && ads.slotEnabled(key);
      var adminPreview = st.isAdmin === true && ads.isPreview();
      if (!live && !adminPreview) return '';

      var sizeCls = key === 'post_side_sticky' ? ' ad-slot-rail' : (key === 'post_bottom' ? ' ad-slot-banner' : ' ad-slot-inline');
      var cls = 'ad-slot ad-slot-' + key + sizeCls + (live ? ' ad-live' : ' ad-preview');

      if (!live) {
        return '<div class="' + cls + '" data-ad-slot="' + esc(key) + '" data-ad-state="preview" data-ad-surface="preview" aria-label="Ad slot preview (admin only)">' +
          '<div class="ad-preview-inner">' +
            '<span class="ad-preview-tag">' + esc(tt('ads.adminPreview', 'Admin preview · not live')) + '</span>' +
            (key === 'post_side_sticky' ? '<span class="ad-preview-size">300 × 600</span>' : '') +
            '<p class="ad-preview-title">' + esc(meta.label) + ' <code>' + esc(key) + '</code></p>' +
            '<p class="ad-preview-copy">' + esc(meta.description) + '</p>' +
            '<p class="ad-preview-copy">' + esc(meta.surface) + '</p>' +
            '<p class="ad-preview-reason">' + esc(ads.gateReason()) + '</p>' +
          '</div></div>';
      }
      var provider = ads.providers[ads.config().ad_provider];
      if (!provider) return '';
      return '<div class="' + cls + '" data-ad-slot="' + esc(key) + '" data-ad-state="live" data-ad-surface="live" data-ad-provider="' + esc(provider.id) + '" aria-label="' + esc(tt('ads.label', 'Sponsored')) + '">' +
        '<div class="ad-label-row"><span class="ad-label-chip">' + esc(tt('ads.label', 'Sponsored')) + '</span><span class="ad-label-size">' + esc(meta.size) + '</span></div>' +
        '<div class="ad-inner">' + provider.mount({ key: key, index: opts.index || 0 }) + '</div>' +
        '</div>';
    },

    /** Dashed preview card used inside the Admin Console (always admin-only). */
    previewCard: function (key, slotEnabled, index) {
      var meta = null;
      for (var i = 0; i < SLOT_META.length; i++) if (SLOT_META[i].key === key) meta = SLOT_META[i];
      if (!meta) return '';
      return '<div class="ad-slot ad-slot-preview ad-preview' + (key === 'post_side_sticky' ? ' ad-preview-card-rail' : '') + '" data-ad-slot="' + esc(key) + '" data-ad-state="preview">' +
        '<span class="ad-preview-tag">' + esc(tt('ads.adminPreview', 'Admin preview · not live')) + '</span>' +
        '<p class="ad-preview-title">' + esc(meta.label) + ' <code>' + esc(key) + '</code> ' + (slotEnabled ? C2.badge('Slot ON', 'ok') : C2.badge('Slot OFF', 'neutral')) + '</p>' +
        '<p class="ad-preview-copy">' + esc(meta.description) + ' · ' + esc(meta.surface) + ' · ' + esc(meta.size) + '</p>' +
        '<p class="ad-preview-reason">' + esc(ads.gateReason()) + '</p></div>';
    }
  });

  /* ---- Built-in provider adapters (placeholders — zero external requests) -- */

  ads.registerProvider('google_adsense', {
    label: 'Google AdSense',
    kind: 'display',
    note: 'Placeholder adapter. Phase 2: load AdSense with your publisher ID and fill <ins class="adsbygoogle"> in mount().',
    mount: function (ctx) {
      return '<div class="ad-unit" data-provider="google_adsense" data-ad-size="' + (ctx.key === 'post_side_sticky' ? '300x600' : 'responsive') + '">' +
        '<p class="ad-title">Google AdSense slot <code>' + esc(ctx.key) + '</code></p>' +
        '<p class="ad-copy">Placeholder ad unit — connect a publisher ID in the provider adapter to serve real ads.</p>' +
        '</div>';
    }
  });

  ads.registerProvider('affiliate', {
    label: 'Affiliate',
    kind: 'affiliate',
    categories: ['fashion', 'beauty', 'goods', 'digital_services'],
    note: 'Placeholder adapter. Plug an affiliate feed per category (fashion, beauty, goods, digital services) into mount().',
    mount: function (ctx) {
      var c = ads.config();
      var cats = (c && Array.isArray(c.ad_affiliate_categories)) ? c.ad_affiliate_categories : [];
      var cat = cats.length ? cats[(ctx.index || 0) % cats.length] : 'general';
      return '<div class="ad-unit" data-provider="affiliate">' +
        '<p class="ad-title">Partner offer · ' + esc(cat) + '</p>' +
        '<p class="ad-copy">Placeholder offer — connect an affiliate feed for “' + esc(cat) + '” in the provider adapter.</p>' +
        '</div>';
    }
  });
})();
