/* =============================================================================
 * Crevia 2.0 — Personal blog views (creation wizard, My Blog, public page)
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }

  var FREE_PERKS = [
    ['50 MB', 'storage quota per account'],
    ['20 MB', 'max video size per file'],
    ['Light & dark', 'themes free for everyone'],
    ['Basic analytics', 'visitor & post stats, free']
  ];

  function freePerksHtml() {
    return '<div class="perk-grid">' + FREE_PERKS.map(function (p) {
      return '<div class="perk"><strong>' + esc(p[0]) + '</strong><span>' + esc(p[1]) + '</span></div>';
    }).join('') + '</div>';
  }

  /* ---------------------------------------------------------- blog wizard */

  function slugFromHandle(h) {
    return String(h || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  }

  C2.views.blogWizard = function (g) {
    var p = st.profile || {};
    var req = g.request || {};
    var d = st.wizardDraft || {};
    var handle = d.handle != null ? d.handle : (p.handle || req.requested_handle || '');
    var display = d.display_name != null ? d.display_name : (p.display_name || req.display_name || '');
    var bio = d.bio != null ? d.bio : (p.bio || '');
    var blogName = d.blog_name != null ? d.blog_name : (display ? display + '’s Blog' : '');
    var slug = d.slug != null ? d.slug : slugFromHandle(handle);
    var tagline = d.tagline != null ? d.tagline : '';
    var desc = d.description != null ? d.description : '';
    var avatarUrl = d.avatar_url != null ? d.avatar_url : (p.avatar_url || '');
    var err = st.wizardError;
    var quota = (st.entitlements && st.entitlements.per_account_quota_bytes) || 52428800;
    var maxAvatar = Math.min(quota, 5242880);

    var html = '<section class="stack narrow">' +
      '<div class="card wizard-card">' +
        '<div class="card-head"><div><p class="eyebrow">Approved · one last step</p><h1>Create your personal blog</h1></div>' + C2.badge('1 blog per account', 'info') + '</div>' +
        '<p class="lede">Your account is approved. Set up your identity and blog details — you can only have one personal blog (enforced by the database), so choose your handle and URL carefully.</p>' +
        '<ol class="steps" aria-label="Wizard steps"><li><span>1</span>Identity</li><li><span>2</span>Blog details</li><li><span>3</span>Avatar</li></ol>' +
        (err ? C2.alertHtml('danger', err) : '') +
        '<form class="form" data-form="create-blog" novalidate>' +
          '<fieldset class="fieldset"><legend>1 · Identity &amp; profile</legend>' +
            '<div class="field-row">' +
              '<label class="field grow"><span class="label">Handle</span>' +
                '<span class="input-prefix"><span class="prefix">»</span><input class="input" id="wiz-handle" name="handle" type="text" maxlength="24" required value="' + esc(handle) + '" placeholder="mint_notes" autocomplete="off" autocapitalize="none" spellcheck="false" data-input="wiz-handle"></span>' +
                '<span class="help">3–24 lowercase letters, numbers or underscores · public page <code id="wiz-url-preview">#/u/' + esc(handle || 'handle') + '</code></span>' +
              '</label>' +
              '<label class="field grow"><span class="label">Display name / nickname</span>' +
                '<input class="input" id="wiz-display" name="display_name" type="text" maxlength="80" required value="' + esc(display) + '"></label>' +
            '</div>' +
            '<label class="field"><span class="label">Bio / intro <span class="muted">(<span id="wiz-bio-count">' + bio.length + '</span>/500)</span></span>' +
              '<textarea class="input" id="wiz-bio" name="bio" rows="2" maxlength="500" placeholder="A sentence about you and what you write" data-input="wiz-bio-count">' + esc(bio) + '</textarea></label>' +
          '</fieldset>' +
          '<fieldset class="fieldset"><legend>2 · Blog details</legend>' +
            '<div class="field-row">' +
              '<label class="field grow"><span class="label">Blog title</span>' +
                '<input class="input" id="wiz-blog-name" name="blog_name" type="text" maxlength="80" required value="' + esc(blogName) + '" placeholder="Mint Notes"></label>' +
              '<label class="field grow"><span class="label">Blog URL slug</span>' +
                '<input class="input" id="wiz-slug" name="slug" type="text" maxlength="32" required value="' + esc(slug) + '" placeholder="mint-notes" autocomplete="off" autocapitalize="none" spellcheck="false" data-input="wiz-slug">' +
                '<span class="help">3–32 lowercase letters, numbers or hyphens · must be unique</span></label>' +
            '</div>' +
            '<label class="field"><span class="label">Tagline <span class="muted">(optional · 160 max)</span></span>' +
              '<input class="input" name="tagline" type="text" maxlength="160" value="' + esc(tagline) + '" placeholder="Short one-liner under the blog title"></label>' +
            '<label class="field"><span class="label">Description <span class="muted">(optional · 1000 max)</span></span>' +
              '<textarea class="input" name="description" rows="3" maxlength="1000" placeholder="What is this blog about?">' + esc(desc) + '</textarea></label>' +
          '</fieldset>' +
          '<fieldset class="fieldset"><legend>3 · Avatar <span class="muted">(optional)</span></legend>' +
            '<div class="avatar-picker">' +
              '<span class="avatar avatar-lg avatar-resolved" id="wiz-avatar-preview">' + (avatarUrl && C2.safeUrl(avatarUrl) ? '<img src="' + esc(C2.safeUrl(avatarUrl)) + '" alt="">' : C2.avatarHtml({ display_name: display || handle, default_avatar_key: (p.default_avatar_key || 'bee-mint') }, '').replace(/^<span[^>]*>|<\/span>$/g, '')) + '</span>' +
              '<div class="avatar-controls">' +
                '<label class="field"><span class="label">Upload an image <span class="muted">(PNG, JPG, WebP or GIF · max ' + esc(C2.fmtBytes(maxAvatar)) + ')</span></span>' +
                  '<input class="input file-input" id="wiz-avatar-file" name="avatar_file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-change="wiz-avatar-file"></label>' +
                '<label class="field"><span class="label">…or paste an image URL</span>' +
                  '<input class="input" id="wiz-avatar-url" name="avatar_url" type="url" maxlength="500" value="' + esc(avatarUrl) + '" placeholder="https://…" data-input="wiz-avatar-url"></label>' +
              '</div>' +
            '</div>' +
            '<p class="help" id="wiz-avatar-msg">Leave empty to use your default honeybee avatar (0 bytes of storage). Uploads are checked against your storage guardrails before sending.</p>' +
          '</fieldset>' +
          '<div class="btn-row"><button class="btn primary" type="submit">Create my blog</button><span class="help">Profile + blog are saved to Supabase with RLS. Duplicate handles or slugs are rejected by unique constraints.</span></div>' +
        '</form>' +
      '</div>' +
      '<div class="card soft-card"><h2 class="h3">Free for every member</h2>' + freePerksHtml() + '</div>' +
    '</section>';
    C2.setMain(html);
  };

  C2.actions['wiz-handle'] = function (el) {
    var v = String(el.value || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (v !== el.value) el.value = v;
    var prev = document.getElementById('wiz-url-preview');
    if (prev) prev.textContent = '#/u/' + (v || 'handle');
    var slugEl = document.getElementById('wiz-slug');
    if (slugEl && !slugEl.dataset.touched) slugEl.value = slugFromHandle(v);
  };

  C2.actions['wiz-slug'] = function (el) {
    el.dataset.touched = '1';
    var v = String(el.value || '').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
    if (v !== el.value) el.value = v;
  };

  C2.actions['wiz-bio-count'] = function (el) {
    var c = document.getElementById('wiz-bio-count');
    if (c) c.textContent = String(el.value || '').length;
  };

  C2.actions['wiz-avatar-url'] = function (el) {
    var box = document.getElementById('wiz-avatar-preview');
    if (!box) return;
    var u = C2.safeUrl(String(el.value || '').trim());
    var display = (document.getElementById('wiz-display') || {}).value || '';
    var handle = (document.getElementById('wiz-handle') || {}).value || '';
    box.innerHTML = u ? '<img src="' + esc(u) + '" alt="">' : C2.avatarHtml({ display_name: display, default_avatar_key: (p.default_avatar_key || 'bee-mint') }, '').replace(/^<span[^>]*>|<\/span>$/g, '');
  };

  C2.actions['wiz-avatar-file'] = function (el) {
    var file = el.files && el.files[0];
    var msg = document.getElementById('wiz-avatar-msg');
    var box = document.getElementById('wiz-avatar-preview');
    if (!file) return;
    var quota = (st.entitlements && st.entitlements.per_account_quota_bytes) || 52428800;
    var maxAvatar = Math.min(quota, 5242880);
    if (file.size > maxAvatar) {
      el.value = '';
      if (msg) { msg.textContent = 'That image is ' + C2.fmtBytes(file.size) + ' — avatars can be at most ' + C2.fmtBytes(maxAvatar) + '. Please pick a smaller one.'; msg.className = 'help field-error-strong'; }
      return;
    }
    if (msg) { msg.textContent = 'Selected: ' + file.name + ' (' + C2.fmtBytes(file.size) + '). It uploads when you press “Create my blog”.'; msg.className = 'help'; }
    try {
      var reader = new FileReader();
      reader.onload = function () { if (box) box.innerHTML = '<img src="' + esc(String(reader.result)) + '" alt="Avatar preview">'; };
      reader.readAsDataURL(file);
    } catch (e) { /* ignore preview errors */ }
  };

  C2.forms['create-blog'] = async function (form) {
    var uid = st.user.id;
    var handle = String(form.elements.handle.value || '').trim().toLowerCase();
    var display = String(form.elements.display_name.value || '').trim();
    var bio = String(form.elements.bio.value || '').trim();
    var blogName = String(form.elements.blog_name.value || '').trim();
    var slug = String(form.elements.slug.value || '').trim().toLowerCase();
    var tagline = String(form.elements.tagline.value || '').trim();
    var description = String(form.elements.description.value || '').trim();
    var avatarUrlInput = String(form.elements.avatar_url.value || '').trim();
    var fileEl = document.getElementById('wiz-avatar-file');
    var file = fileEl && fileEl.files && fileEl.files[0];

    st.wizardDraft = { handle: handle, display_name: display, bio: bio, blog_name: blogName, slug: slug, tagline: tagline, description: description, avatar_url: avatarUrlInput };
    function fail(msg) { st.wizardError = msg; return C2.rerenderKeepScroll(); }

    if (!/^[a-z0-9_]{3,24}$/.test(handle)) return fail('Handle must be 3–24 characters: lowercase letters, numbers or underscores.');
    if (display.length < 1 || display.length > 80) return fail('Display name must be 1–80 characters.');
    if (bio.length > 500) return fail('Bio must be 500 characters or fewer.');
    if (blogName.length < 1 || blogName.length > 80) return fail('Blog title must be 1–80 characters.');
    if (!/^[a-z0-9-]{3,32}$/.test(slug)) return fail('Blog URL slug must be 3–32 characters: lowercase letters, numbers or hyphens.');
    if (tagline.length > 160) return fail('Tagline must be 160 characters or fewer.');
    if (description.length > 1000) return fail('Description must be 1000 characters or fewer.');
    var avatarUrl = avatarUrlInput ? C2.safeUrl(avatarUrlInput) : null;
    if (avatarUrlInput && !avatarUrl) return fail('Avatar URL must start with https:// (or http:// for local development).');

    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Creating your blog…';

    try {
      if (file) {
        var quota = (st.entitlements && st.entitlements.per_account_quota_bytes) || 52428800;
        var maxAvatar = Math.min(quota, 5242880);
        if (file.size > maxAvatar) { btn.disabled = false; btn.textContent = 'Create my blog'; return fail('Avatar image is too large — max ' + C2.fmtBytes(maxAvatar) + '.'); }
        var chk = await st.sb.rpc('check_upload_allowed', { p_user_id: uid, p_bytes: file.size, p_is_video: false });
        if (!chk.error && chk.data && chk.data.allowed === false) {
          btn.disabled = false; btn.textContent = 'Create my blog';
          return fail('Upload blocked by storage guardrails: ' + (chk.data.reason || 'not allowed') + '.');
        }
        var ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
        var path = uid + '/avatar-' + Date.now() + '.' + ext;
        var up = await st.sb.storage.from('crevia2-avatars').upload(path, file, { upsert: true, contentType: file.type || 'image/png', cacheControl: '3600' });
        if (up.error) {
          btn.disabled = false; btn.textContent = 'Create my blog';
          return fail('Avatar upload failed: ' + (up.error.message || 'storage unavailable') + '. The crevia2-avatars bucket needs the Phase 1 patch applied — paste an image URL or leave the avatar empty, then try again.');
        }
        var pub = st.sb.storage.from('crevia2-avatars').getPublicUrl(path);
        avatarUrl = (pub && pub.data && pub.data.publicUrl) || avatarUrl;
      }

      // 1) Profile (handle unique, bio/avatar validated by DB constraints)
      var profUp = await st.sb.from('profiles').update({
        handle: handle, display_name: display, bio: bio || null, avatar_url: avatarUrl || null
      }).eq('id', uid).select('id,handle').single();
      if (profUp.error) {
        btn.disabled = false; btn.textContent = 'Create my blog';
        var pe = profUp.error;
        if (pe.code === '23505') return fail('That handle is already taken — try another.');
        if (pe.code === '23514') return fail('That handle or bio doesn’t match the allowed format.');
        return fail('Could not save your profile: ' + C2.rpcErrMsg(pe.message));
      }

      // 2) Blog (owner_id UNIQUE = 1 blog per account; slug UNIQUE)
      var ins = await st.sb.from('blogs').insert({
        owner_id: uid, name: blogName, slug: slug, tagline: tagline || null, description: description || null
      }).select('id,slug').single();
      if (ins.error) {
        btn.disabled = false; btn.textContent = 'Create my blog';
        var be = ins.error;
        if (be.code === '23505') return fail('That blog URL slug is already taken — pick a different slug and try again.');
        if (be.code === '42501' || /row-level security/i.test(be.message || '')) return fail('The server blocked blog creation (your profile must be active). Try refreshing your status.');
        return fail('Could not create your blog: ' + C2.rpcErrMsg(be.message));
      }

      st.wizardDraft = null; st.wizardError = null;
      C2.toast('Your blog is live!');
      await C2.loadContext();
      C2.go('/u/' + encodeURIComponent(handle));
      await C2.render();
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Create my blog';
      return fail('Something went wrong: ' + (e && e.message ? e.message : e));
    }
  };

  /* -------------------------------------------------------------- My Blog */

  C2.views.myBlog = function (g) {
    var p = st.profile || {};
    var b = st.blog || {};
    var handle = p.handle || '';
    var flashOk = null;
    if (st.supportFlash) { flashOk = st.supportFlash; st.supportFlash = null; }

    // Banner ads are NOT placed on My Blog (owner workspace) — only on the
    // public blog/post view (#/u/<handle>) and the home feed.
    var html = '<section class="stack my-blog-page">' +
      '<div class="stack">' +
        '<div class="card blog-hero">' +
          '<div class="blog-cover" aria-hidden="true"></div>' +
          '<div class="blog-hero-body">' +
            C2.avatarHtml(p, 'avatar-xl') +
            '<div class="blog-hero-text">' +
              '<div class="title-row"><h1>' + esc(b.name || 'Your blog') + '</h1>' + C2.badge('Beta member', 'ok') + '</div>' +
              '<p class="handle-line"><strong>' + esc(p.display_name || handle) + '</strong> <span class="muted">»' + esc(handle) + '</span>' + (C2.country ? ' ' + C2.country.badge(p, { size: 'sm' }) : '') + '</p>' +
              (b.tagline ? '<p class="tagline">' + esc(b.tagline) + '</p>' : '') +
            '</div>' +
          '</div>' +
          '<div class="blog-hero-actions">' +
            '<a class="btn primary" href="#/u/' + encodeURIComponent(handle) + '">View public page</a>' +
            '<button type="button" class="btn" data-action="open-support">Contact Support</button>' +
            '<a class="btn ghost" href="#/settings">Settings</a>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-head"><div><p class="eyebrow">Personal blog</p><h2>Your space is ready</h2></div>' + C2.badge(b.is_public ? 'Public' : 'Private', b.is_public ? 'ok' : 'neutral') + '</div>' +
          (b.description ? '<p class="pre-wrap">' + esc(b.description) + '</p>' : '<p class="muted">No description yet — your intro and tagline already show on your public page.</p>') +
          '<dl class="kv">' +
            '<div><dt>Public URL</dt><dd><a href="#/u/' + encodeURIComponent(handle) + '">#/u/' + esc(handle) + '</a></dd></div>' +
            '<div><dt>Blog slug</dt><dd><code>' + esc(b.slug || '') + '</code></dd></div>' +
            '<div><dt>Member since</dt><dd>' + C2.timeHtml(p.created_at, false) + '</dd></div>' +
            '<div><dt>Blogs per account</dt><dd>1 (database-enforced)</dd></div>' +
          '</dl>' +
          (p.bio ? '<p class="bio-line"><span class="muted">Bio:</span> ' + esc(p.bio) + '</p>' : '') +
        '</div>' +

        '<div class="card soft-card">' +
          '<div class="card-head"><div><p class="eyebrow">What’s next</p><h2>Phase 2 is on the way</h2></div></div>' +
          '<p class="muted">Writing posts, photos, videos, comments, likes and the unified home feed arrive in Phase 2. Your blog, handle and public page are already wired for them.</p>' +
          '<h3 class="h4">Free for every member</h3>' + freePerksHtml() +
          '<p class="help">Crevia 2.0 is free for everyone — no paid tiers, and ads stay off until review approval.</p>' +
        '</div>' +

        (C2.country ? C2.country.previewHtml(p) : '') +
        C2.supportSectionHtml({ flashOk: flashOk }) +
      '</div>' +
    '</section>';
    C2.setMain(html);
  };

  /* -------------------------------------------------------------- Public */
  /* The public page #/u/<handle> IS "My Blog" for the owner (Crevia 1.0
   * rounded-card heritage): soft themed background + calm white rounded cards.
   *   · Profile Card  — avatar (C2.avatars.resolve), nickname + country flag,
   *                     blog name, blog intro / bio, Today's & Total visitors,
   *                     Friends count. Email is NEVER shown publicly.
   *   · Blog Management Card directly BELOW the Profile Card —
   *                     Edit Home · Manage Categories (owner only) ·
   *                     Share Blog (everyone) — vertical rows, 1px hairlines.
   *   · NO guestbook, NO floating buttons over the cover, NO recommended
   *     people/blogs — content-based post recommendations only.
   * The panels themselves live in js/blog-home.js (C2.blog). */

  function validThemeBg(v) { return ['mint', 'cream', 'sky', 'lavender'].indexOf(v) >= 0 ? v : 'mint'; }
  function validThemeAccent(v) { return ['mint', 'teal', 'sage', 'slate'].indexOf(v) >= 0 ? v : 'mint'; }
  function validViewMode(v) { return ['list', 'feed', 'album'].indexOf(v) >= 0 ? v : 'feed'; }

  C2.views.publicBlog = async function (handleArg, seq) {
    var h = String(handleArg || '').trim().toLowerCase();
    function notFound(msg) {
      C2.setMain('<section class="center-card card"><div class="big-icon" aria-hidden="true">' + C2.icon('search', 22) + '</div><h1>Blog not found</h1><p class="muted">' + esc(msg) + '</p>' +
        '<div class="btn-row center"><a class="btn primary" href="#/">Go to Crevia 2.0</a></div></section>');
    }
    if (!/^[a-z0-9_]{3,24}$/.test(h)) return notFound('“' + (handleArg || '') + '” is not a valid Crevia handle.');

    try {
      var baseCols = 'id,handle,display_name,avatar_url,bio,created_at,blog_slug,has_public_blog';
      function profSelect() {
        var extra = (st.publicCountrySupported ? ',country_code,country_status' : '') +
          (st.publicAvatarKeySupported !== false ? ',default_avatar_key' : '');
        return st.sb.from('public_profiles').select(baseCols + extra).eq('handle', h).maybeSingle();
      }
      var profRes = await profSelect();
      if (profRes.error) {
        var pm = String(profRes.error.message || '');
        var retryProf = false;
        if (st.publicCountrySupported && (profRes.error.code === '42703' || /country_/.test(pm))) { st.publicCountrySupported = false; retryProf = true; }
        if (st.publicAvatarKeySupported !== false && /default_avatar_key/.test(pm)) { st.publicAvatarKeySupported = false; retryProf = true; }
        if (retryProf) profRes = await profSelect();
      }
      if (seq !== st.renderSeq) return;
      if (profRes.error) throw profRes.error;
      var prof = profRes.data;
      if (!prof) return notFound('No public profile exists for »' + h + '. It may be pending approval or the handle is different.');

      var blog = null;
      if (prof.has_public_blog) {
        function blogSelect() {
          return st.sb.from('blogs').select('id,owner_id,name,slug,tagline,description,cover_url,theme_bg,theme_accent,default_view_mode,created_at')
            .eq('owner_id', prof.id).eq('is_public', true).eq('is_suspended', false).maybeSingle();
        }
        var bRes = await blogSelect();
        if (bRes.error && (bRes.error.code === '42703' || /theme_bg|theme_accent|default_view_mode/.test(String(bRes.error.message || '')))) {
          bRes = await st.sb.from('blogs').select('id,owner_id,name,slug,tagline,description,cover_url,created_at')
            .eq('owner_id', prof.id).eq('is_public', true).eq('is_suspended', false).maybeSingle();
        }
        if (seq !== st.renderSeq) return;
        blog = bRes.error ? null : bRes.data;
        if (blog) C2.trackBlogView(blog, h);
      }
      if (!st.adConfig) { await C2.ads.load(); }
      // Refresh the mutual-friend state so the profile friend button is never stale.
      if (st.session && C2.friends && C2.friends.load) { try { await C2.friends.load(); } catch (e) { /* ignore */ } }
      var isOwner = !!(st.profile && String(st.profile.id) === String(prof.id));

      // Profile card stats — real DB values, honest 0 on failure / no data.
      var stats = { today_visitors: 0, total_visitors: 0, friends_count: 0, posts_count: 0 };
      var statsRes = await st.sb.rpc('get_blog_public_stats', { p_owner_id: prof.id });
      if (!statsRes.error && statsRes.data && typeof statsRes.data === 'object') {
        stats.today_visitors = Number(statsRes.data.today_visitors || 0);
        stats.total_visitors = Number(statsRes.data.total_visitors || 0);
        stats.friends_count = Number(statsRes.data.friends_count || 0);
        stats.posts_count = Number(statsRes.data.posts_count || 0);
      } else if (isOwner && st.myStats) {
        stats.today_visitors = Number(st.myStats.today_visitors || 0);
        stats.total_visitors = Number(st.myStats.total_visitors || 0);
        stats.friends_count = (st.friends && st.friends.friends) ? st.friends.friends.length : 0;
      }
      if (seq !== st.renderSeq) return;

      // Opportunistic server-side publisher hook: scheduled posts that are due
      // become published even before an optional pg_cron tick runs.
      if (C2.composer && C2.composer.publishDue) { try { await C2.composer.publishDue(); } catch (e) { /* ignore */ } }
      if (seq !== st.renderSeq) return;

      // Published posts this viewer may read (RLS decides public / friends / private).
      var posts = [];
      if (blog) {
        var pRes = await st.sb.from('posts').select('id,title,excerpt,category,category_id,tags,visibility,status,published_at,created_at,cover_url,is_pinned,pin_order,language,author_id')
          .eq('blog_id', blog.id).eq('status', 'published').order('published_at', { ascending: false }).limit(30);
        if (pRes.error && (pRes.error.code === '42703' || /category_id|tags|is_pinned|pin_order|language/.test(String(pRes.error.message || '')))) {
          pRes = await st.sb.from('posts').select('id,title,excerpt,category,category_id,tags,visibility,status,published_at,created_at,cover_url')
            .eq('blog_id', blog.id).eq('status', 'published').order('published_at', { ascending: false }).limit(30);
        }
        if (pRes.error && (pRes.error.code === '42703' || /category_id|tags/.test(String(pRes.error.message || '')))) {
          pRes = await st.sb.from('posts').select('id,title,excerpt,category,visibility,status,published_at,created_at,cover_url')
            .eq('blog_id', blog.id).eq('status', 'published').order('published_at', { ascending: false }).limit(30);
        }
        if (seq !== st.renderSeq) return;
        posts = (!pRes.error && pRes.data) ? pRes.data : [];
      }

      // Pinned posts (up to 3, DB-enforced) render in their own top section in
      // pin_order; pinned posts are removed from the regular post list to avoid
      // duplicates. RLS still decides which pinned posts this viewer may see.
      var pinnedPosts = posts.filter(function (po) { return po.is_pinned; })
        .sort(function (a, b) { return ((a.pin_order == null ? 999 : a.pin_order) - (b.pin_order == null ? 999 : b.pin_order)); });
      var feedPosts = posts.filter(function (po) { return !po.is_pinned; });

      // Phase A extras: polls (anonymous results) + safe comments (masked body
      // for third parties). Never blocks the page if a helper fails.
      if (blog && posts.length && C2.composer && C2.composer.loadPostExtras) {
        try { await C2.composer.loadPostExtras(posts); } catch (e) { /* extras are optional */ }
        if (seq !== st.renderSeq) return;
      }

      // Phase B: the viewer's own saved state (Save / Saved buttons on post cards).
      if (st.session && st.profile && st.profile.status === 'active' && C2.bookmarks && C2.bookmarks.loadQuickSet) {
        try { await C2.bookmarks.loadQuickSet(); } catch (e) { /* optional */ }
        if (seq !== st.renderSeq) return;
      }

      // Phase B: On This Day memories (owner only) + Photo Gallery (all viewers).
      var memoryCard = '';
      if (isOwner && blog && C2.memory) {
        try { await C2.memory.load(); } catch (e) { /* optional */ }
        if (seq !== st.renderSeq) return;
        memoryCard = C2.memory.blogCardHtml ? C2.memory.blogCardHtml() : '';
      }
      var galleryHtml = '';
      if (blog && C2.gallery) {
        C2.gallery.setup({ blogId: blog.id, handle: prof.handle, isOwner: isOwner, source: 'blog' });
        try { await C2.gallery.load(); await C2.gallery.loadCategories(); } catch (e) { /* optional */ }
        if (seq !== st.renderSeq) return;
        galleryHtml = C2.gallery.sectionHtml();
      }

      // Owner-only: category list + per-category post counts for Manage Categories.
      var categories = [];
      var postCounts = { all: 0, byCat: {} };
      if (isOwner && blog) {
        var cRes = await st.sb.from('blog_categories').select('id,blog_id,owner_id,name,name_en,name_ko,sort_order,is_default,visibility,rec_topic,created_at,updated_at')
          .eq('blog_id', blog.id).order('sort_order', { ascending: true });
        if (cRes.error && /name_en|name_ko/.test(String(cRes.error.message || ''))) {
          cRes = await st.sb.from('blog_categories').select('id,blog_id,owner_id,name,sort_order,is_default,visibility,rec_topic,created_at,updated_at')
            .eq('blog_id', blog.id).order('sort_order', { ascending: true });
        }
        if (!cRes.error && cRes.data) categories = cRes.data;
        var pcRes = await st.sb.from('posts').select('id,category_id,status,visibility').eq('blog_id', blog.id);
        if (!pcRes.error && pcRes.data) {
          postCounts.all = pcRes.data.length;
          pcRes.data.forEach(function (r) { if (r.category_id) postCounts.byCat[r.category_id] = (postCounts.byCat[r.category_id] || 0) + 1; });
        }
      }
      if (seq !== st.renderSeq) return;

      var bg = validThemeBg(blog && blog.theme_bg);
      var accent = validThemeAccent(blog && blog.theme_accent);
      var viewMode = validViewMode(blog && blog.default_view_mode);
      var coverUrl = blog ? (blog.cover_url || '') : '';

      st.blogData = {
        isOwner: isOwner, handle: prof.handle, ownerId: prof.id, blogId: blog ? blog.id : null,
        categories: categories, posts: posts, pinnedPosts: pinnedPosts, feedPosts: feedPosts,
        postCounts: postCounts, stats: stats
      };

      // Mutual friend bar — signed-in visitors only (never on your own blog).
      var friendBar = '';
      if (st.session && !isOwner && C2.friends && st.profile) {
        var rel = C2.friends.relation(prof.id);
        var fh = esc(prof.handle || '');
        var barText = rel.state === 'friends' ? t('friends.bar.friends', 'You and »{handle} are friends — their public and friends-only posts appear in your Friends feed.', { handle: fh })
          : rel.state === 'pending_out' ? t('friends.bar.pendingOut', 'Request sent — it becomes a friendship when »{handle} accepts.', { handle: fh })
          : rel.state === 'pending_in' ? t('friends.bar.pendingIn', '»{handle} sent you a friend request — accept to become mutual friends.', { handle: fh })
          : rel.state === 'blocked' ? t('friends.bar.blocked', 'You blocked »{handle}. They can’t send friend requests and their posts are hidden from your feed.', { handle: fh })
          : t('friends.bar.hint', 'Friends are mutual on Crevia — a request becomes a friendship only when »{handle} accepts.', { handle: fh });
        friendBar = '<div class="friend-action-bar" data-friend-bar="1" data-uid="' + esc(prof.id) + '" data-friend-state="' + esc(rel.state) + '">' +
          '<div class="friend-action-text"><strong>' + esc(t('friends.bar.title', 'Friends are mutual')) + '</strong>' +
          '<span class="muted small">' + esc(barText) + '</span></div>' +
          '<div class="friend-action-btns" data-friend-actions="1">' + C2.friends.friendButtonHtml(prof) + C2.friends.blockButtonHtml(prof) + '</div>' +
        '</div>';
      }

      // Banner ads on the public blog/post view only:
      //   · desktop (≥1200px & ≥700px tall): 300×600 sticky rail on the right (post_side_sticky)
      //   · mobile / tablet: responsive banner under the content (post_bottom)
      // Both return '' when the ad gate is closed → no empty space, single column.
      var postBottom = C2.ads.renderSlot('post_bottom');
      var sideRail = C2.ads.renderSlot('post_side_sticky');

      var ownerBar = isOwner
        ? '<div class="card owner-bar"><div class="owner-bar-text"><strong>This is your public blog</strong><span class="muted small"> · 1 blog per account · #/u/' + esc(prof.handle) + '</span></div>' +
            '<div class="btn-row"><a class="btn small primary" href="#/settings?panel=edit-profile">Edit profile</a>' +
            '<button type="button" class="btn small" data-action="drawer-open" data-scroll="drawer-stats">Blog stats</button>' +
            '<button type="button" class="btn small" data-action="open-support">Contact Support</button></div></div>'
        : '';

      // Blog Management Card — owner: Edit Home · Manage Categories · Share Blog.
      // Visitor: Share Blog ONLY.
      var manageRows = '';
      if (isOwner) {
        manageRows +=
          '<button type="button" class="mng-row" data-action="blog-panel-open" data-panel="edit-home" data-manage-row="edit-home">' +
            '<span class="mng-ico" aria-hidden="true">' + C2.icon('pen-line', 18) + '</span>' +
            '<span class="mng-text"><span class="mng-label">' + esc(t('blog.manage.editHome', 'Edit Home')) + '</span><span class="mng-sub">' + esc(t('blog.manage.editHomeSub', 'Name, intro, avatar, cover, theme, view')) + '</span></span>' +
            '<span class="mng-chev" aria-hidden="true">' + C2.icon('chevron-right', 16) + '</span></button>' +
          '<button type="button" class="mng-row" data-action="blog-panel-open" data-panel="categories" data-manage-row="categories">' +
            '<span class="mng-ico" aria-hidden="true">' + C2.icon('folder', 18) + '</span>' +
            '<span class="mng-text"><span class="mng-label">' + esc(t('blog.manage.categories', 'Manage Categories')) + '</span><span class="mng-sub">' + esc(t('blog.manage.categoriesSub', 'Add, edit, reorder, visibility, topics')) + '</span></span>' +
            '<span class="mng-chev" aria-hidden="true">' + C2.icon('chevron-right', 16) + '</span></button>';
      }
      manageRows +=
        '<button type="button" class="mng-row" data-action="blog-panel-open" data-panel="share" data-manage-row="share">' +
          '<span class="mng-ico" aria-hidden="true">' + C2.icon('share-2', 18) + '</span>' +
          '<span class="mng-text"><span class="mng-label">' + esc(t('blog.manage.share', 'Share Blog')) + '</span><span class="mng-sub">' + esc(t('blog.manage.shareSub', 'Copy link, native share, QR code')) + '</span></span>' +
          '<span class="mng-chev" aria-hidden="true">' + C2.icon('chevron-right', 16) + '</span></button>';

      var coverHtml = (C2.blog && C2.blog.coverHtml)
        ? C2.blog.coverHtml(coverUrl, bg)
        : '<div class="blog-cover public-cover" aria-hidden="true"></div>';
      var cardOpts = { handle: prof.handle, ownerId: prof.id, isOwner: isOwner, canBookmark: !!(st.session && st.profile && st.profile.status === 'active') };
      var pinnedSection = (C2.composer && C2.composer.pinnedSectionHtml)
        ? C2.composer.pinnedSectionHtml(pinnedPosts, cardOpts)
        : '';
      var postsSection = blog
        ? ((C2.blog && C2.blog.postsHtml)
            ? C2.blog.postsHtml(feedPosts, viewMode, cardOpts)
            : '')
        : '';
      if (blog && !feedPosts.length && pinnedPosts.length) postsSection = '';

      // Blog intro (tagline + bio) translation — see translation / author-registered translation only.
      var bioText = (prof.bio || '') + ' ' + (blog && blog.tagline ? blog.tagline : '');
      var bioSrc = (C2.translate && blog) ? C2.translate.srcFor('blog_bio', blog.default_language, bioText) : '';
      var bioTagTr = (C2.translate && blog) ? C2.translate.displayTitle('blog_bio', blog.id) : null;
      var bioBodyTr = (C2.translate && blog) ? C2.translate.displayBody('blog_bio', blog.id) : null;
      var shownTagline = (blog && blog.tagline) ? (bioTagTr != null ? bioTagTr : blog.tagline) : '';
      var shownBio = prof.bio ? (bioBodyTr != null ? bioBodyTr : prof.bio) : '';
      var bioTrRow = (C2.translate && blog) ? '<div class="post-tr-row profile-tr-row">' + C2.translate.controlsHtml('blog_bio', blog.id, bioSrc) +
        (isOwner ? C2.translate.registerLink('blog_bio', blog.id, { srcLang: bioSrc }) : '') + '</div>' : '';

      var profileCard = '<div class="card public-card profile-card" data-profile-card="1">' +
        coverHtml +
        '<div class="public-body profile-body">' +
          '<div class="profile-top">' +
            C2.avatarHtml(prof, 'avatar-xl') +
            '<div class="profile-id">' +
              '<div class="title-row"><h1>' + esc(prof.display_name || prof.handle) + '</h1>' + (C2.country ? ' ' + C2.country.badge(prof) : '') + '<span class="handle-pill">»' + esc(prof.handle) + '</span></div>' +
              (blog ? '<h2 class="profile-blog-name">' + esc(blog.name) + '</h2>' : '') +
              (blog && shownTagline ? '<p class="tagline profile-intro">' + esc(shownTagline) + '</p>' : '') +
              (shownBio ? '<p class="bio-line profile-bio">' + esc(shownBio) + '</p>' : '') +
              bioTrRow +
            '</div>' +
          '</div>' +
          '<div class="profile-stats" data-profile-stats="1" aria-label="' + esc(t('blog.stat.label', 'Blog stats')) + '">' +
            '<div class="pstat" data-stat="today-visitors"><strong class="pstat-num">' + esc(stats.today_visitors) + '</strong><span class="pstat-label">' + esc(t('blog.stat.todayVisitors', "Today's visitors")) + '</span></div>' +
            '<div class="pstat" data-stat="total-visitors"><strong class="pstat-num">' + esc(stats.total_visitors) + '</strong><span class="pstat-label">' + esc(t('blog.stat.totalVisitors', 'Total visitors')) + '</span></div>' +
            '<div class="pstat" data-stat="friends-count"><strong class="pstat-num">' + esc(stats.friends_count) + '</strong><span class="pstat-label">' + esc(t('blog.stat.friends', 'Friends')) + '</span></div>' +
          '</div>' +
          friendBar +
          (!blog ? '<div class="info-box soft">' + esc(t('blog.notPublic', 'This member’s blog is not public yet.')) + '</div>' : '') +
        '</div>' +
      '</div>';

      var manageCard = '<div class="card blog-manage-card" data-blog-manage="1">' +
        '<div class="blog-manage-head"><p class="eyebrow">' + esc(t('blog.manage.eyebrow', 'Blog')) + '</p>' +
        '<h2 class="blog-manage-title">' + esc(isOwner ? t('blog.manage.title', 'Blog management') : t('blog.manage.shareOnlyTitle', 'Share this blog')) + '</h2></div>' +
        '<div class="mng-list">' + manageRows + '</div>' +
      '</div>';

      var panelRoot = '<div id="blog-panel-root">' + ((C2.blog && C2.blog.panelHtml) ? C2.blog.panelHtml() : '') + '</div>';

      var html = '<section class="with-sidebar' + (sideRail ? ' has-sidebar ad-rail-layout' : '') + ' blog-page blog-bg-' + bg + ' blog-accent-' + accent + '" data-blog-page="1" data-blog-bg="' + bg + '" data-blog-accent="' + accent + '" data-blog-view-mode="' + viewMode + '" data-blog-owner="' + (isOwner ? 'true' : 'false') + '">' +
        '<div class="stack">' +
          ownerBar +
          profileCard +
          manageCard +
          memoryCard +
          pinnedSection +
          postsSection +
          galleryHtml +
          (C2.country ? C2.country.previewHtml(prof) : '') +
          postBottom +
          panelRoot +
        '</div>' +
        (sideRail ? '<aside class="sidebar ad-rail" data-ad-rail="post_side_sticky" aria-label="' + esc(t('ads.label', 'Sponsored')) + '"><div class="ad-rail-sticky">' + sideRail + '</div></aside>' : '') +
      '</section>';
      C2.setMain(html);
      // Deep link from a Home card (#/u/<handle>?post=<id>): bring that post
      // card (with its poll and comments) into view.
      var wantPost = C2.parseRoute().query && C2.parseRoute().query.post;
      if (wantPost) {
        setTimeout(function () {
          try {
            var sel = '[data-post-id="' + String(wantPost).replace(/"/g, '\\"') + '"]';
            var target = document.querySelector(sel);
            if (target && target.scrollIntoView) {
              target.classList.add('is-focused');
              target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          } catch (e) { /* ignore */ }
        }, 60);
      }
    } catch (e) {
      if (seq !== st.renderSeq) return;
      C2.setMain(C2.view_loadError('Could not load this public page: ' + (e && e.message ? e.message : e)));
    }
  };

  /* --------------------------------------------------------- access denied */

  C2.views.accessDenied = function () {
    C2.setMain('<section class="center-card card denied-card" role="alert">' +
      '<div class="big-icon" aria-hidden="true">' + C2.icon('lock', 22) + '</div><h1>Admin access required</h1>' +
      '<p class="muted">This area is restricted to Crevia admins. Access is verified on the server (<code>is_admin()</code> + row-level security) — no admin data was loaded.</p>' +
      '<div class="btn-row center"><button type="button" class="btn primary" data-action="go" data-path="/">Back to my Crevia</button></div></section>');
  };
})();
