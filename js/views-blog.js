/* =============================================================================
 * Crevia 2.0 — Personal blog views (creation wizard, My Blog, public page)
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }

  /* ---------------------------------------------------------- blog wizard */

  function slugFromHandle(h) {
    return String(h || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  }

  var FREE_PERKS = [
    ['50 MB', 'storage quota per account', '50 MB', '계정당 저장 공간'],
    ['20 MB', 'max video size per file', '20 MB', '동영상 파일당 최대 크기'],
    ['Light & dark', 'themes free for everyone', '라이트·다크', '테마 모두 무료'],
    ['Basic analytics', 'visitor & post stats, free', '기본 통계', '방문자·글 통계 무료']
  ];

  function freePerksHtml() {
    return '<div class="perk-grid">' + FREE_PERKS.map(function (p) {
      var ko = window.C2_I18N && window.C2_I18N.current === 'ko';
      return '<div class="perk"><strong>' + esc(ko ? p[2] : p[0]) + '</strong><span>' + esc(ko ? p[3] : p[1]) + '</span></div>';
    }).join('') + '</div>';
  }

  /* Selected avatar file lives in C2.state (st.wizardFile + st.wizardAvatarPreview),
   * NOT only in the <input type="file"> DOM node. Any repaint (orientation change,
   * auth event, route back/forward) rebuilds the input element and the browser
   * shows “No file selected” again — but the chosen File stays here and is still
   * uploaded when the form is submitted. */
  function wizBeeSrc() {
    var p = st.profile || {};
    var key = p.default_avatar_key || 'bee-mint';
    return (C2.avatars && C2.avatars.urlFor) ? C2.avatars.urlFor(key) : 'assets/avatars/bee-mint.svg';
  }

  function wizPreviewInner() {
    if (st.wizardFile && st.wizardAvatarPreview) {
      return '<img src="' + esc(st.wizardAvatarPreview) + '" alt="" data-wiz-preview-img="file">';
    }
    var d = st.wizardDraft || {};
    var p = st.profile || {};
    var u = C2.strictHttpUrl(d.avatar_url != null ? d.avatar_url : (p.avatar_url || ''));
    if (u) {
      return '<img src="' + esc(u) + '" alt="" data-wiz-url-img="1" data-wiz-bee="' + esc(wizBeeSrc()) + '">';
    }
    return '<img src="' + esc(wizBeeSrc()) + '" alt="">';
  }

  function wizFileRowText() {
    if (!st.wizardFile) return t('wizard.avatarNoFile', 'No file selected');
    return st.wizardFile.name + ' · ' + C2.fmtBytes(st.wizardFile.size);
  }

  function paintWizFileRow() {
    var nameEl = document.getElementById('wiz-avatar-file-name');
    var clearBtn = document.getElementById('wiz-avatar-clear');
    if (nameEl) {
      nameEl.textContent = wizFileRowText();
      nameEl.setAttribute('data-wiz-file-state', st.wizardFile ? 'file' : 'none');
      nameEl.className = 'avatar-file-name' + (st.wizardFile ? ' has-file' : '');
    }
    if (clearBtn) clearBtn.hidden = !st.wizardFile;
  }

  function paintWizPreview() {
    var box = document.getElementById('wiz-avatar-preview');
    if (box) box.innerHTML = wizPreviewInner();
  }

  function wizAvatarMsg(text, bad) {
    var msg = document.getElementById('wiz-avatar-msg');
    if (msg) { msg.textContent = text; msg.className = 'help' + (bad ? ' field-error-strong' : ''); }
  }

  C2.views.blogWizard = function (g) {
    var p = st.profile || {};
    var req = g.request || {};
    var d = st.wizardDraft || {};
    var handle = d.handle != null ? d.handle : (p.handle || req.requested_handle || '');
    var display = d.display_name != null ? d.display_name : (p.display_name || req.display_name || '');
    var bio = d.bio != null ? d.bio : (p.bio || '');
    var blogName = d.blog_name != null ? d.blog_name : (display ? display + (window.C2_I18N && window.C2_I18N.current === 'ko' ? '의 블로그' : '’s Blog') : '');
    var slug = d.slug != null ? d.slug : slugFromHandle(handle);
    var tagline = d.tagline != null ? d.tagline : '';
    var desc = d.description != null ? d.description : '';
    var avatarUrl = d.avatar_url != null ? d.avatar_url : (p.avatar_url || '');
    var err = st.wizardError || st.wizardFileError;
    var maxAvatar = C2.avatarFileMax();
    var fileMsg;
    if (st.wizardFileError) fileMsg = st.wizardFileError;
    else if (st.wizardFile) fileMsg = t('wizard.avatarReady', 'Preview ready: {name} ({size}). It uploads when you press “Create my blog”.', { name: st.wizardFile.name, size: C2.fmtBytes(st.wizardFile.size) });
    else fileMsg = t('wizard.avatarHelp', 'Leave empty to use your default honeybee avatar (0 bytes of storage). Uploads are checked against your storage guardrails before sending.');

    var html = '<section class="stack narrow">' +
      '<div class="card wizard-card" data-blog-wizard="1">' +
        '<div class="card-head"><div><p class="eyebrow">' + esc(t('wizard.eyebrow', 'Approved · one last step')) + '</p><h1>' + esc(t('wizard.title', 'Create your personal blog')) + '</h1></div>' + C2.badge(t('wizard.badge', '1 blog per account'), 'info') + '</div>' +
        '<p class="lede">' + esc(t('wizard.lede', 'Your account is approved. Set up your identity and blog details — you can only have one personal blog (enforced by the database), so choose your handle and URL carefully.')) + '</p>' +
        '<ol class="steps" aria-label="' + esc(t('wizard.stepsAria', 'Wizard steps')) + '"><li><span>1</span>' + esc(t('wizard.step1', 'Identity')) + '</li><li><span>2</span>' + esc(t('wizard.step2', 'Blog details')) + '</li><li><span>3</span>' + esc(t('wizard.step3', 'Avatar')) + '</li></ol>' +
        '<div id="wiz-error" role="alert"' + (err ? '' : ' hidden') + '>' + (err ? C2.alertHtml('danger', err) : '') + '</div>' +
        '<form class="form" data-form="create-blog" novalidate>' +
          '<fieldset class="fieldset"><legend>' + esc(t('wizard.s1', '1 · Identity & profile')) + '</legend>' +
            '<div class="field-row">' +
              '<label class="field grow"><span class="label">' + esc(t('wizard.handle', 'Handle')) + '</span>' +
                '<span class="input-prefix"><span class="prefix">»</span><input class="input" id="wiz-handle" name="handle" type="text" maxlength="24" required value="' + esc(handle) + '" placeholder="mint_notes" autocomplete="off" autocapitalize="none" spellcheck="false" data-input="wiz-handle"></span>' +
                '<span class="help">' + esc(t('wizard.handleHelp', '3–24 lowercase letters, numbers or underscores · public page')) + ' <code id="wiz-url-preview">#/u/' + esc(handle || 'handle') + '</code></span>' +
              '</label>' +
              '<label class="field grow"><span class="label">' + esc(t('wizard.display', 'Display name / nickname')) + '</span>' +
                '<input class="input" id="wiz-display" name="display_name" type="text" maxlength="80" required value="' + esc(display) + '" data-input="wiz-draft"></label>' +
            '</div>' +
            '<label class="field"><span class="label">' + esc(t('wizard.bio', 'Bio / intro')) + ' <span class="muted">(<span id="wiz-bio-count">' + bio.length + '</span>/500)</span></span>' +
              '<textarea class="input" id="wiz-bio" name="bio" rows="2" maxlength="500" placeholder="' + esc(t('wizard.bioPh', 'A sentence about you and what you write')) + '" data-input="wiz-bio-count">' + esc(bio) + '</textarea></label>' +
          '</fieldset>' +
          '<fieldset class="fieldset"><legend>' + esc(t('wizard.s2', '2 · Blog details')) + '</legend>' +
            '<div class="field-row">' +
              '<label class="field grow"><span class="label">' + esc(t('wizard.blogName', 'Blog title')) + '</span>' +
                '<input class="input" id="wiz-blog-name" name="blog_name" type="text" maxlength="80" required value="' + esc(blogName) + '" placeholder="Mint Notes" data-input="wiz-draft"></label>' +
              '<label class="field grow"><span class="label">' + esc(t('wizard.slug', 'Blog URL slug')) + '</span>' +
                '<input class="input" id="wiz-slug" name="slug" type="text" maxlength="32" required value="' + esc(slug) + '" placeholder="mint-notes" autocomplete="off" autocapitalize="none" spellcheck="false" data-input="wiz-slug">' +
                '<span class="help">' + esc(t('wizard.slugHelp', '3–32 lowercase letters, numbers or hyphens · must be unique')) + '</span></label>' +
            '</div>' +
            '<label class="field"><span class="label">' + esc(t('wizard.tagline', 'Tagline')) + ' <span class="muted">(' + esc(t('wizard.optional160', 'optional · 160 max')) + ')</span></span>' +
              '<input class="input" id="wiz-tagline" name="tagline" type="text" maxlength="160" value="' + esc(tagline) + '" placeholder="' + esc(t('wizard.taglinePh', 'Short one-liner under the blog title')) + '" data-input="wiz-draft"></label>' +
            '<label class="field"><span class="label">' + esc(t('wizard.description', 'Description')) + ' <span class="muted">(' + esc(t('wizard.optional1000', 'optional · 1000 max')) + ')</span></span>' +
              '<textarea class="input" id="wiz-description" name="description" rows="3" maxlength="1000" placeholder="' + esc(t('wizard.descriptionPh', 'What is this blog about?')) + '" data-input="wiz-draft">' + esc(desc) + '</textarea></label>' +
          '</fieldset>' +
          '<fieldset class="fieldset"><legend>' + esc(t('wizard.s3', '3 · Avatar')) + ' <span class="muted">(' + esc(t('wizard.optional', 'optional')) + ')</span></legend>' +
            '<div class="avatar-picker">' +
              '<span class="avatar avatar-lg avatar-resolved" id="wiz-avatar-preview">' + wizPreviewInner() + '</span>' +
              '<div class="avatar-controls">' +
                '<div class="field"><span class="label">' + esc(t('wizard.uploadLabel', 'Upload an image')) + ' <span class="muted">(' + esc(t('wizard.uploadTypes', 'PNG, JPG, WebP or GIF · max {max}', { max: C2.fmtBytes(maxAvatar) })) + ')</span></span>' +
                  '<div class="avatar-upload-row">' +
                    '<label class="btn small upload-btn file-btn-wrap" for="wiz-avatar-file">' + C2.icon('upload', 16) + '<span>' + esc(t('wizard.chooseImage', 'Choose image')) + '</span>' +
                      '<input class="file-input-overlay" id="wiz-avatar-file" name="avatar_file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-change="wiz-avatar-file" aria-label="' + esc(t('wizard.chooseImage', 'Choose image')) + '"></label>' +
                    '<span class="avatar-file-name' + (st.wizardFile ? ' has-file' : '') + '" id="wiz-avatar-file-name" data-wiz-file-name="1" data-wiz-file-state="' + (st.wizardFile ? 'file' : 'none') + '">' + esc(wizFileRowText()) + '</span>' +
                    '<button type="button" class="btn small" id="wiz-avatar-clear" data-action="wiz-avatar-file-clear"' + (st.wizardFile ? '' : ' hidden') + '>' + C2.icon('x', 14) + '<span>' + esc(t('wizard.removeFile', 'Remove')) + '</span></button>' +
                  '</div>' +
                '</div>' +
                '<label class="field"><span class="label">' + esc(t('wizard.urlLabel', '…or paste an image URL')) + '</span>' +
                  '<input class="input" id="wiz-avatar-url" name="avatar_url" type="url" maxlength="500" value="' + esc(avatarUrl) + '" placeholder="https://…" data-input="wiz-avatar-url" autocomplete="off" inputmode="url"></label>' +
              '</div>' +
            '</div>' +
            '<p class="help' + (st.wizardFileError ? ' field-error-strong' : '') + '" id="wiz-avatar-msg" role="status">' + esc(fileMsg) + '</p>' +
          '</fieldset>' +
          '<div class="btn-row"><button class="btn primary" id="wiz-submit" type="submit">' + esc(t('wizard.submit', 'Create my blog')) + '</button><span class="help">' + esc(t('wizard.submitHelp', 'Profile + blog are saved to Supabase with RLS. Duplicate handles or slugs are rejected by unique constraints.')) + '</span></div>' +
        '</form>' +
      '</div>' +
      '<div class="card soft-card"><h2 class="h3">' + esc(t('wizard.freeTitle', 'Free for every member')) + '</h2>' + freePerksHtml() + '</div>' +
    '</section>';
    C2.setMain(html);
  };

  C2.actions['wiz-draft'] = function (el) {
    var d = st.wizardDraft || (st.wizardDraft = {});
    if (el.name) d[el.name] = el.value;
  };

  C2.actions['wiz-handle'] = function (el) {
    var v = String(el.value || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (v !== el.value) el.value = v;
    var d = st.wizardDraft || (st.wizardDraft = {});
    d.handle = v;
    var prev = document.getElementById('wiz-url-preview');
    if (prev) prev.textContent = '#/u/' + (v || 'handle');
    var slugEl = document.getElementById('wiz-slug');
    if (slugEl && !slugEl.dataset.touched) { slugEl.value = slugFromHandle(v); d.slug = slugEl.value; }
  };

  C2.actions['wiz-slug'] = function (el) {
    el.dataset.touched = '1';
    var v = String(el.value || '').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
    if (v !== el.value) el.value = v;
    var d = st.wizardDraft || (st.wizardDraft = {});
    d.slug = v;
  };

  C2.actions['wiz-bio-count'] = function (el) {
    var c = document.getElementById('wiz-bio-count');
    if (c) c.textContent = String(el.value || '').length;
    var d = st.wizardDraft || (st.wizardDraft = {});
    d.bio = el.value;
  };

  C2.actions['wiz-avatar-url'] = function (el) {
    var d = st.wizardDraft || (st.wizardDraft = {});
    d.avatar_url = el.value;
    var v = String(el.value || '').trim();
    // Typing an image URL takes over from a previously chosen file.
    if (v && st.wizardFile) {
      st.wizardFile = null; st.wizardAvatarPreview = null; st.wizardFileError = null;
      var fi = document.getElementById('wiz-avatar-file');
      if (fi) fi.value = '';
      paintWizFileRow();
    }
    paintWizPreview();
    if (!v) { wizAvatarMsg(t('wizard.avatarHelp', 'Leave empty to use your default honeybee avatar (0 bytes of storage). Uploads are checked against your storage guardrails before sending.'), false); return; }
    if (C2.strictHttpUrl(v)) wizAvatarMsg(t('wizard.avatarUrlReady', 'Image URL ready — the preview loads from that address.'), false);
    else wizAvatarMsg(t('wizard.err.url', 'Avatar URL must start with https://'), true);
  };

  C2.actions['wiz-avatar-file'] = async function (el) {
    var file = el.files && el.files[0];
    if (!file) return;
    var maxAvatar = C2.avatarFileMax();
    var kind = C2.imageFileKind(file);
    if (!kind) {
      st.wizardFile = null; st.wizardAvatarPreview = null;
      st.wizardFileError = t('wizard.err.fileType', 'Unsupported image format — use PNG, JPG, JPEG, WebP or GIF.');
      el.value = '';
      paintWizFileRow(); paintWizPreview();
      wizAvatarMsg(st.wizardFileError, true);
      return;
    }
    // Keep the File object in state — it survives any repaint and is what the
    // submit handler uploads (never read back from the DOM input alone).
    st.wizardFile = file;
    st.wizardFileError = null;
    paintWizFileRow();
    wizAvatarMsg(t('wizard.avatarReading', 'Reading image…'), false);
    try {
      var dataUrl = await C2.readImagePreview(file);
      if (st.wizardFile !== file) return;
      st.wizardAvatarPreview = dataUrl;
      paintWizPreview();
      if (file.size > maxAvatar) {
        st.wizardFileError = t('wizard.err.fileTooLarge', 'Avatar image is too large — max {max}.', { max: C2.fmtBytes(maxAvatar) });
        wizAvatarMsg(t('wizard.avatarTooLarge', 'That image is {size} — avatars can be at most {max}. Please pick a smaller one.', { size: C2.fmtBytes(file.size), max: C2.fmtBytes(maxAvatar) }), true);
      } else {
        wizAvatarMsg(t('wizard.avatarReady', 'Preview ready: {name} ({size}). It uploads when you press “Create my blog”.', { name: file.name, size: C2.fmtBytes(file.size) }), false);
      }
    } catch (e) {
      st.wizardFile = null; st.wizardAvatarPreview = null;
      st.wizardFileError = t('wizard.err.fileRead', 'Could not read this image. Please try another file.');
      paintWizFileRow(); paintWizPreview();
      wizAvatarMsg(st.wizardFileError, true);
    }
  };

  C2.actions['wiz-avatar-file-clear'] = function () {
    st.wizardFile = null; st.wizardAvatarPreview = null; st.wizardFileError = null;
    var fi = document.getElementById('wiz-avatar-file');
    if (fi) fi.value = '';
    paintWizFileRow(); paintWizPreview();
    wizAvatarMsg(t('wizard.avatarHelp', 'Leave empty to use your default honeybee avatar (0 bytes of storage). Uploads are checked against your storage guardrails before sending.'), false);
  };

  /* Broken URL preview → fall back to the honeybee and say so (capture phase
   * so it also works for images rebuilt by any repaint). */
  if (document && document.addEventListener && !C2._wizImgErrBound) {
    C2._wizImgErrBound = true;
    document.addEventListener('error', function (e) {
      var img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      if (img.getAttribute('data-wiz-url-img') === '1') {
        img.removeAttribute('data-wiz-url-img');
        var bee = img.getAttribute('data-wiz-bee');
        if (bee) img.src = bee;
        wizAvatarMsg(t('wizard.err.urlLoad', 'This image URL could not be loaded. Check the address or upload a file instead.'), true);
      }
      if (img.getAttribute('data-edit-url-img') === '1') {
        img.removeAttribute('data-edit-url-img');
        var bee2 = img.getAttribute('data-edit-bee');
        if (bee2) img.src = bee2;
        var msg = document.getElementById('edit-home-msg');
        if (msg) { msg.textContent = t('blog.avatar.urlLoadFailed', 'This image URL could not be loaded. Check the address or upload a file instead.'); msg.className = 'help field-error-strong'; }
      }
    }, true);
  }

  function uploadBlockedReason(code) {
    var map = {
      account_not_active: ['account is not active', '계정이 활성 상태가 아니에요'],
      uploads_locked: ['uploads are currently locked by an admin', '지금은 관리자가 업로드를 잠가 두었어요'],
      account_quota_exceeded: ['your storage quota is full', '내 저장 공간이 가득 찼어요'],
      global_free_tier_blocked: ['the shared free storage is nearly full', '공용 저장 공간이 거의 가득 찼어요'],
      invalid_size: ['invalid file size', '파일 크기가 올바르지 않아요'],
      not_authorized: ['not authorized', '권한이 없어요'],
      profile_not_found: ['profile not found', '프로필을 찾을 수 없어요'],
      plan_not_found: ['plan not found', '요금제 정보를 찾을 수 없어요']
    };
    var ko = window.C2_I18N && window.C2_I18N.current === 'ko';
    var hit = map[code];
    return hit ? (ko ? hit[1] : hit[0]) : String(code || (ko ? '허용되지 않음' : 'not allowed'));
  }

  function uploadErrorMessage(err) {
    var raw = String((err && err.message) || err || '');
    var ko = window.C2_I18N && window.C2_I18N.current === 'ko';
    if (/bucket not found|not found/i.test(raw)) {
      return ko ? '아바타 저장소(crevia2-avatars)를 찾을 수 없어요 — 잠시 후 다시 시도해 주세요.' : 'The avatar storage bucket (crevia2-avatars) could not be found — please try again shortly.';
    }
    if (/exceeded the maximum allowed size|payload too large|413/i.test(raw)) {
      return ko ? '이미지가 5 MB 제한을 넘어요 — 더 작은 사진을 골라 주세요.' : 'The image is larger than the 5 MB limit — please pick a smaller photo.';
    }
    if (/mime type|invalid mime|not supported/i.test(raw)) {
      return ko ? '저장소가 지원하지 않는 이미지 형식이에요 — PNG·JPG·JPEG·WebP·GIF만 가능해요.' : 'Storage does not accept this image format — use PNG, JPG, JPEG, WebP or GIF.';
    }
    if (/row-level security|not authorized|unauthorized|jwt|401|403/i.test(raw)) {
      return ko ? '이 계정으로는 업로드할 권한이 없어요 — 다시 로그인한 뒤 시도해 주세요.' : 'You do not have permission to upload with this account — sign in again and retry.';
    }
    return raw || (ko ? '저장소를 사용할 수 없어요' : 'storage unavailable');
  }

  function wizShowError(msg, focusId) {
    st.wizardError = msg;
    var box = document.getElementById('wiz-error');
    if (box) { box.innerHTML = C2.alertHtml('danger', msg); box.hidden = false; try { box.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ } }
    if (focusId) { var f = document.getElementById(focusId); if (f && f.focus) { try { f.focus({ preventScroll: true }); } catch (e2) { /* ignore */ } } }
  }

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
    // The chosen File lives in state (survives repaints); fall back to the DOM
    // input only when state is empty.
    var fileEl = document.getElementById('wiz-avatar-file');
    var file = st.wizardFile || (fileEl && fileEl.files && fileEl.files[0]) || null;

    st.wizardDraft = { handle: handle, display_name: display, bio: bio, blog_name: blogName, slug: slug, tagline: tagline, description: description, avatar_url: avatarUrlInput };

    function fail(msg, focusId) {
      var btn = form.querySelector('button[type=submit]');
      if (btn) { btn.disabled = false; btn.textContent = t('wizard.submit', 'Create my blog'); }
      wizShowError(msg, focusId);
      return;
    }

    var box = document.getElementById('wiz-error');
    if (box) { box.hidden = true; box.innerHTML = ''; }

    if (!/^[a-z0-9_]{3,24}$/.test(handle)) return fail(t('wizard.err.handle', 'Handle must be 3–24 characters: lowercase letters, numbers or underscores.'), 'wiz-handle');
    if (display.length < 1 || display.length > 80) return fail(t('wizard.err.display', 'Display name must be 1–80 characters.'), 'wiz-display');
    if (bio.length > 500) return fail(t('wizard.err.bio', 'Bio must be 500 characters or fewer.'), 'wiz-bio');
    if (blogName.length < 1 || blogName.length > 80) return fail(t('wizard.err.blogName', 'Blog title must be 1–80 characters.'), 'wiz-blog-name');
    if (!/^[a-z0-9-]{3,32}$/.test(slug)) return fail(t('wizard.err.slug', 'Blog URL slug must be 3–32 characters: lowercase letters, numbers or hyphens.'), 'wiz-slug');
    if (tagline.length > 160) return fail(t('wizard.err.tagline', 'Tagline must be 160 characters or fewer.'), 'wiz-tagline');
    if (description.length > 1000) return fail(t('wizard.err.description', 'Description must be 1000 characters or fewer.'), 'wiz-description');
    var avatarUrl = avatarUrlInput ? C2.strictHttpUrl(avatarUrlInput) : null;
    if (avatarUrlInput && !avatarUrl) return fail(t('wizard.err.url', 'Avatar URL must start with https://'), 'wiz-avatar-url');

    var maxAvatar = C2.avatarFileMax();
    var kind = null;
    if (file) {
      kind = C2.imageFileKind(file);
      if (!kind) return fail(t('wizard.err.fileType', 'Unsupported image format — use PNG, JPG, JPEG, WebP or GIF.'), 'wiz-avatar-file');
      if (file.size > maxAvatar) return fail(t('wizard.err.fileTooLarge', 'Avatar image is too large — max {max}.', { max: C2.fmtBytes(maxAvatar) }), 'wiz-avatar-file');
    }

    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = t('wizard.creating', 'Creating your blog…');

    var uploadedPath = null;
    try {
      if (file && kind) {
        var chk = await st.sb.rpc('check_upload_allowed', { p_user_id: uid, p_bytes: file.size, p_is_video: false });
        if (!chk.error && chk.data && chk.data.allowed === false) {
          return fail(t('wizard.err.uploadBlocked', 'Upload blocked by storage guardrails: {reason}.', { reason: uploadBlockedReason(chk.data.reason) }), 'wiz-avatar-file');
        }
        var path = uid + '/avatar-' + Date.now() + '.' + kind.ext;
        var up = await st.sb.storage.from('crevia2-avatars').upload(path, file, { upsert: true, contentType: kind.mime, cacheControl: '3600' });
        if (up.error) {
          return fail(t('wizard.err.uploadFailed', 'Avatar upload failed: {msg}', { msg: uploadErrorMessage(up.error) }), 'wiz-avatar-file');
        }
        uploadedPath = path;
        var pub = st.sb.storage.from('crevia2-avatars').getPublicUrl(path);
        avatarUrl = (pub && pub.data && pub.data.publicUrl) || avatarUrl;
        if (!avatarUrl) return fail(t('wizard.err.uploadFailed', 'Avatar upload failed: {msg}', { msg: 'no public URL' }), 'wiz-avatar-file');
      }

      // 1) Blog (owner_id UNIQUE = 1 blog per account; slug UNIQUE). Created
      //    before the profile update so a taken slug never leaves a half-saved
      //    profile (and the uploaded avatar is cleaned up on failure below).
      var ins = await st.sb.from('blogs').insert({
        owner_id: uid, name: blogName, slug: slug, tagline: tagline || null, description: description || null
      }).select('id,slug').single();
      if (ins.error) {
        if (uploadedPath) { try { await st.sb.storage.from('crevia2-avatars').remove([uploadedPath]); } catch (e0) { /* ignore */ } }
        var be = ins.error;
        if (be.code === '23505') return fail(t('wizard.err.slugTaken', 'That blog URL slug is already taken — pick a different slug and try again.'), 'wiz-slug');
        if (be.code === '42501' || /row-level security/i.test(be.message || '')) return fail(t('wizard.err.blogBlocked', 'The server blocked blog creation (your profile must be active). Try refreshing your status.'));
        return fail(t('wizard.err.blogCreate', 'Could not create your blog: {msg}', { msg: C2.rpcErrMsg(be.message) }));
      }

      // 2) Profile (handle unique, bio/avatar validated by DB constraints)
      var profUp = await st.sb.from('profiles').update({
        handle: handle, display_name: display, bio: bio || null, avatar_url: avatarUrl || null
      }).eq('id', uid).select('id,handle').single();
      if (profUp.error) {
        if (uploadedPath) { try { await st.sb.storage.from('crevia2-avatars').remove([uploadedPath]); } catch (e1) { /* ignore */ } }
        try { await st.sb.from('blogs').delete().eq('id', ins.data.id); } catch (e2) { /* ignore */ }
        var pe = profUp.error;
        if (pe.code === '23505') return fail(t('wizard.err.handleTaken', 'That handle is already taken — try another.'), 'wiz-handle');
        if (pe.code === '23514') return fail(t('wizard.err.handleFormat', 'That handle or bio doesn’t match the allowed format.'), 'wiz-handle');
        return fail(t('wizard.err.profileSave', 'Could not save your profile: {msg}', { msg: C2.rpcErrMsg(pe.message) }));
      }

      st.wizardDraft = null; st.wizardError = null;
      st.wizardFile = null; st.wizardFileError = null; st.wizardAvatarPreview = null;
      C2.toast(t('wizard.liveToast', 'Your blog is live!'));
      await C2.loadContext();
      C2.go('/u/' + encodeURIComponent(handle));
      await C2.render();
    } catch (e) {
      if (uploadedPath) { try { await st.sb.storage.from('crevia2-avatars').remove([uploadedPath]); } catch (e3) { /* ignore */ } }
      return fail(t('wizard.err.generic', 'Something went wrong: {msg}', { msg: (e && e.message ? e.message : e) }));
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
              '<div class="title-row"><h1>' + esc(b.name || t('blog.ready.yourBlog', 'Your blog')) + '</h1>' + C2.badge(t('blog.ready.betaMember', 'Beta member'), 'ok') + '</div>' +
              '<p class="handle-line"><strong>' + esc(p.display_name || handle) + '</strong> <span class="muted">»' + esc(handle) + '</span>' + (C2.country ? ' ' + C2.country.badge(p, { size: 'sm' }) : '') + '</p>' +
              (b.tagline ? '<p class="tagline">' + esc(b.tagline) + '</p>' : '') +
            '</div>' +
          '</div>' +
          '<div class="blog-hero-actions">' +
            '<a class="btn primary" href="#/u/' + encodeURIComponent(handle) + '">' + esc(t('blog.ready.viewPublic', 'View public page')) + '</a>' +
            '<button type="button" class="btn" data-action="open-support">' + esc(t('drawer.contact', 'Contact Support')) + '</button>' +
            '<a class="btn ghost" href="#/settings">' + esc(t('drawer.settings', 'Settings')) + '</a>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-head"><div><p class="eyebrow">' + esc(t('blog.ready.eyebrow', 'Personal blog')) + '</p><h2>' + esc(t('blog.ready.title', 'Your space is ready')) + '</h2></div>' + C2.badge(b.is_public ? t('blog.ready.public', 'Public') : t('blog.ready.private', 'Private'), b.is_public ? 'ok' : 'neutral') + '</div>' +
          (b.description ? '<p class="pre-wrap">' + esc(b.description) + '</p>' : '<p class="muted">' + esc(t('blog.ready.noDesc', 'No description yet — your intro and tagline already show on your public page.')) + '</p>') +
          '<dl class="kv">' +
            '<div><dt>' + esc(t('blog.ready.publicUrl', 'Public URL')) + '</dt><dd><a href="#/u/' + encodeURIComponent(handle) + '">#/u/' + esc(handle) + '</a></dd></div>' +
            '<div><dt>' + esc(t('blog.ready.slug', 'Blog slug')) + '</dt><dd><code>' + esc(b.slug || '') + '</code></dd></div>' +
            '<div><dt>' + esc(t('blog.ready.memberSince', 'Member since')) + '</dt><dd>' + C2.timeHtml(p.created_at, false) + '</dd></div>' +
            '<div><dt>' + esc(t('blog.ready.blogsPer', 'Blogs per account')) + '</dt><dd>' + esc(t('blog.ready.oneBlog', '1 (database-enforced)')) + '</dd></div>' +
          '</dl>' +
          (p.bio ? '<p class="bio-line"><span class="muted">' + esc(t('blog.ready.bio', 'Bio')) + ':</span> ' + esc(p.bio) + '</p>' : '') +
        '</div>' +

        '<div class="card soft-card">' +
          '<div class="card-head"><div><p class="eyebrow">' + esc(t('blog.ready.nextEyebrow', 'What’s next')) + '</p><h2>' + esc(t('blog.ready.nextTitle', 'More is on the way')) + '</h2></div></div>' +
          '<p class="muted">' + esc(t('blog.ready.nextBody', 'Writing posts, photos, videos, comments, likes and the unified home feed are coming soon. Your blog, handle and public page are already ready for them.')) + '</p>' +
          '<h3 class="h4">' + esc(t('blog.ready.freeTitle', 'Free for every member')) + '</h3>' + freePerksHtml() +
          '<p class="help">' + esc(t('blog.ready.freeBody', 'Crevia 2.0 gives every member the same features for free. Ads stay off until review approval.')) + '</p>' +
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
      C2.setMain('<section class="center-card card"><div class="big-icon" aria-hidden="true">' + C2.icon('search', 22) + '</div><h1>' + esc(t('blog.notFound.title', 'Blog not found')) + '</h1><p class="muted">' + esc(msg) + '</p>' +
        '<div class="btn-row center"><a class="btn primary" href="#/">' + esc(t('blog.notFound.home', 'Go to Crevia 2.0')) + '</a></div></section>');
    }
    if (!/^[a-z0-9_]{3,24}$/.test(h)) return notFound(t('blog.notFound.invalidHandle', '“{handle}” is not a valid Crevia handle.', { handle: (handleArg || '') }));

    try {
      var baseCols = 'id,handle,display_name,avatar_url,bio,created_at,blog_slug,has_public_blog';
      function profSelect() {
        var extra = (st.publicCountrySupported ? ',country_code,country_status' : '') +
          (st.publicAvatarKeySupported !== false ? ',default_avatar_key' : '') +
          (st.publicOfficialRoleSupported !== false ? ',official_role' : '');
        return st.sb.from('public_profiles').select(baseCols + extra).eq('handle', h).maybeSingle();
      }
      var profRes = await profSelect();
      if (profRes.error) {
        var pm = String(profRes.error.message || '');
        var retryProf = false;
        if (st.publicCountrySupported && (profRes.error.code === '42703' || /country_/.test(pm))) { st.publicCountrySupported = false; retryProf = true; }
        if (st.publicAvatarKeySupported !== false && /default_avatar_key/.test(pm)) { st.publicAvatarKeySupported = false; retryProf = true; }
        if (st.publicOfficialRoleSupported !== false && /official_role/.test(pm)) { st.publicOfficialRoleSupported = false; retryProf = true; }
        if (retryProf) profRes = await profSelect();
      }
      if (seq !== st.renderSeq) return;
      if (profRes.error) throw profRes.error;
      var prof = profRes.data;
      if (!prof) return notFound(t('blog.profileNotFound', 'No public profile exists for »{handle}. It may be pending approval or the handle is different.', { handle: h }));
      // Official AI accounts (»crevibot / »guardian) use their own official blog
      // page (#/c/<handle>): navy·gold Guardian cover, mint CreviBot theme,
      // Official badge ・ one-language short bio ・ no legacy bilingual bio.
      if (prof.official_role === 'crevibot' || prof.official_role === 'guardian') {
        C2.redirectTo('/c/' + encodeURIComponent(prof.handle || prof.official_role));
        return;
      }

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
          '<div class="friend-action-btns" data-friend-actions="1">' + C2.friends.friendButtonHtml(prof) + C2.friends.blockButtonHtml(prof) +
            (rel.state === 'blocked' ? '' : '<a class="btn small primary friend-msg-btn" data-action="send-message" data-uid="' + esc(prof.id) + '" href="#/messages?to=' + encodeURIComponent(prof.id) + '">' + C2.icon('message-square', 16) + '<span>' + esc(t('dm.sendMessage', 'Send message')) + '</span></a>') +
          '</div>' +
        '</div>';
      }

      // Banner ads on the public blog/post view only:
      //   · desktop (≥1200px & ≥700px tall): 300×600 sticky rail on the right (post_side_sticky)
      //   · mobile / tablet: responsive banner under the content (post_bottom)
      // Both return '' when the ad gate is closed → no empty space, single column.
      var postBottom = C2.ads.renderSlot('post_bottom');
      var sideRail = C2.ads.renderSlot('post_side_sticky');

      var ownerBar = isOwner
        ? '<div class="card owner-bar"><div class="owner-bar-text"><strong>' + esc(t('blog.ownerBar.title', 'This is your public blog')) + '</strong><span class="muted small"> ' + esc(t('blog.ownerBar.meta', '· 1 blog per account · #/u/{handle}', { handle: prof.handle })) + '</span></div>' +
            '<div class="btn-row"><a class="btn small primary" href="#/settings?panel=edit-profile">' + esc(t('settings.sheet.editProfileBtn', 'Edit profile')) + '</a>' +
            '<button type="button" class="btn small" data-action="drawer-open" data-scroll="drawer-stats">' + esc(t('blog.ownerBar.stats', 'Blog stats')) + '</button>' +
            '<button type="button" class="btn small" data-action="open-support">' + esc(t('drawer.contact', 'Contact Support')) + '</button></div></div>'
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
              '<div class="title-row"><h1>' + esc(prof.display_name || prof.handle) + '</h1>' + ((prof.official_role === 'crevibot' || prof.official_role === 'guardian') ? ' ' + C2.officialBadge() : '') + (C2.country ? ' ' + C2.country.badge(prof) : '') + '<span class="handle-pill">»' + esc(prof.handle) + '</span></div>' +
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
      C2.setMain(C2.view_loadError(t('blog.loadError', 'Could not load this public page: {msg}', { msg: (e && e.message ? e.message : e) })));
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
