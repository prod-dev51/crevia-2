/* =============================================================================
 * Crevia 2.0 — modular ad engine (free, ad-supported platform; NO paid tiers)
 * -----------------------------------------------------------------------------
 * Safety gate: a slot renders for normal users ONLY when ALL of these are true:
 *   1. platform_settings.ads_enabled  = true   (global master switch)
 *   2. platform_settings.ads_approved = true   (review approval lock)
 *   3. platform_settings.ad_provider <> 'none' (provider selected)
 *   4. ad_slots.is_enabled = true for that slot
 * If the gate is closed, normal users see nothing at all. Admins can flip the
 * local "Preview slots" toggle to inspect dashed placeholders (never real ads).
 *
 * Pre-defined, non-intrusive slots ONLY — no forced video ads, no interstitials.
 * Future providers plug in through C2.ads.registerProvider(id, { mount(ctx) }).
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var PREVIEW_KEY = 'crevia2_ad_preview';

  var SLOT_META = [
    { key: 'home_feed', label: 'Home feed inline', surface: 'Phase 2 · unified home feed', description: 'Inline slot between posts in the home feed' },
    { key: 'blog_list', label: 'Blog list inline', surface: 'Phase 2 · Explore / blog lists', description: 'Inline slot inside blog lists' },
    { key: 'post_bottom', label: 'Below post content', surface: 'Live surface: My Blog + public blog page', description: 'Non-intrusive slot under a post or blog body' },
    { key: 'desktop_sidebar', label: 'Desktop sidebar', surface: 'Live surface: public blog (≥1024px)', description: 'Right-hand sidebar on desktop screens' }
  ];

  var ads = (C2.ads = {
    PREVIEW_KEY: PREVIEW_KEY,
    SLOTS: SLOT_META,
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

    /** Providers register a tiny adapter. Real network code goes ONLY inside mount(). */
    registerProvider: function (id, adapter) {
      ads.providers[id] = Object.assign({ id: id, kind: 'display', mount: function () { return ''; } }, adapter);
    },

    /** Render a slot into HTML. Returns '' when the gate is closed (normal users). */
    renderSlot: function (key, opts) {
      opts = opts || {};
      var st = C2.state;
      var meta = null;
      for (var i = 0; i < SLOT_META.length; i++) if (SLOT_META[i].key === key) meta = SLOT_META[i];
      if (!meta) return '';

      var live = ads.isLive() && ads.slotEnabled(key);
      var adminPreview = st.isAdmin === true && ads.isPreview();
      if (!live && !adminPreview) return '';

      var cls = 'ad-slot ad-slot-' + key + (opts.desktopOnly ? ' ad-desktop-only' : '') + (live ? ' ad-live' : ' ad-preview');
      if (!live) {
        return '<div class="' + cls + '" data-ad-slot="' + esc(key) + '" data-ad-state="preview" aria-label="Ad slot preview (admin only)">' +
          '<span class="ad-preview-tag">Admin preview · not live</span>' +
          '<p class="ad-preview-title">' + esc(meta.label) + ' <code>' + esc(key) + '</code></p>' +
          '<p class="ad-preview-copy">' + esc(meta.description) + ' · ' + esc(meta.surface) + '</p>' +
          '<p class="ad-preview-reason">' + esc(st.isAdmin && opts.ignoreSlotSwitch ? ads.gateReason() : ads.gateReason()) + '</p>' +
          '</div>';
      }
      var provider = ads.providers[ads.config().ad_provider];
      if (!provider) return '';
      return '<div class="' + cls + '" data-ad-slot="' + esc(key) + '" data-ad-state="live" data-ad-provider="' + esc(provider.id) + '" aria-label="Sponsored">' +
        provider.mount({ key: key, index: opts.index || 0 }) + '</div>';
    },

    /** Dashed preview card used inside the Admin Console (always admin-only). */
    previewCard: function (key, slotEnabled, index) {
      var meta = null;
      for (var i = 0; i < SLOT_META.length; i++) if (SLOT_META[i].key === key) meta = SLOT_META[i];
      if (!meta) return '';
      return '<div class="ad-slot ad-slot-preview ad-preview" data-ad-slot="' + esc(key) + '" data-ad-state="preview">' +
        '<span class="ad-preview-tag">Admin preview · not live</span>' +
        '<p class="ad-preview-title">' + esc(meta.label) + ' <code>' + esc(key) + '</code> ' + (slotEnabled ? C2.badge('Slot ON', 'ok') : C2.badge('Slot OFF', 'neutral')) + '</p>' +
        '<p class="ad-preview-copy">' + esc(meta.description) + ' · ' + esc(meta.surface) + '</p>' +
        '<p class="ad-preview-reason">' + esc(ads.gateReason()) + '</p></div>';
    }
  });

  /* ---- Built-in provider adapters (placeholders — zero external requests) -- */

  ads.registerProvider('google_adsense', {
    label: 'Google AdSense',
    kind: 'display',
    note: 'Placeholder adapter. Phase 2: load AdSense with your publisher ID and fill <ins class="adsbygoogle"> in mount().',
    mount: function (ctx) {
      return '<div class="ad-unit" data-provider="google_adsense">' +
        '<span class="ad-label">Sponsored</span>' +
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
        '<span class="ad-label">Partner offer</span>' +
        '<p class="ad-title">Affiliate slot · ' + esc(cat) + '</p>' +
        '<p class="ad-copy">Placeholder offer — connect an affiliate feed for “' + esc(cat) + '” in the provider adapter.</p>' +
        '</div>';
    }
  });
})();
