/* =============================================================================
 * Crevia 2.0 — Saved posts (Bookmarks) with private folders
 * -----------------------------------------------------------------------------
 * · #/bookmarks — folder chips (All saved · Unfiled · each folder), create,
 *   rename, delete (bookmark + original post kept → Unfiled), ↑ ↓ reorder,
 *   search, bookmark cards with move-to-folder picker and Remove.
 * · Posts whose read permission was lost (turned private / unfriended /
 *   blocked / removed) come back from get_my_bookmarks() as is_unavailable
 *   with NO content — rendered as a calm neutral "Unavailable" card.
 * · Everything is private to the owner (RLS: owner only; RPCs owner-scoped).
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = window.C2;
  if (!C2) return;
  var esc = C2.esc;
  var st = C2.state;
  function t(key, fallback, vars) { return window.C2_I18N.t(key, fallback, vars); }
  function ico(name, size) { return C2.icon(name, size || 18); }

  var NIL_UUID = '00000000-0000-0000-0000-000000000000';

  var api = {};
  C2.bookmarks = api;

  function freshState() {
    return {
      folders: [], counts: { all: 0, unfiled: 0, byFolder: {} },
      active: 'all', search: '', items: [], loading: true, error: null,
      renamingId: null, confirmDeleteId: null, busy: false
    };
  }
  function bm() {
    if (!st.bm) st.bm = freshState();
    return st.bm;
  }

  function errMsg(raw) {
    var m = String(raw || '');
    if (m.indexOf('invalid_folder_name') >= 0) return t('bookmarks.error.name', 'Folder names must be 1–40 characters.');
    if (m.indexOf('bookmark_folder_duplicate') >= 0) return t('bookmarks.error.duplicate', 'You already have a folder with that name.');
    if (m.indexOf('folder_limit_reached') >= 0) return t('bookmarks.error.limit', 'You can keep up to 50 folders.');
    if (m.indexOf('bookmark_folder_not_found') >= 0) return t('bookmarks.error.folderNotFound', 'That folder no longer exists.');
    if (m.indexOf('bookmark_not_found') >= 0) return t('bookmarks.error.notFound', 'That bookmark was already removed.');
    if (m.indexOf('post_not_readable') >= 0) return t('bookmarks.error.notReadable', 'You can’t save this post right now.');
    if (m.indexOf('invalid_folder_order') >= 0) return t('bookmarks.error.order', 'The folder order was invalid — reload and try again.');
    if (m.indexOf('not_authenticated') >= 0 || m.indexOf('not_active_member') >= 0) return t('composer.error.signin', 'Please sign in again.');
    return m || t('composer.error.generic', 'Something went wrong — please try again.');
  }
  api.errMsg = errMsg;

  /* ------------------------------------------------------- quick set (save buttons) */

  api.loadQuickSet = async function () {
    var map = {};
    if (!st.sb || !st.session) { st.bookmarkMap = map; return map; }
    try {
      var r = await st.sb.rpc('get_my_bookmarks', { p_folder_id: null, p_search: '' });
      if (!r.error && Array.isArray(r.data)) {
        r.data.forEach(function (row) {
          map[row.post_id] = { bookmark_id: row.bookmark_id, folder_id: row.folder_id, can_read: !row.is_unavailable };
        });
      }
    } catch (e) { /* optional */ }
    st.bookmarkMap = map;
    return map;
  };

  api.isSaved = function (postId) {
    return !!(st.bookmarkMap && st.bookmarkMap[postId]);
  };

  /* ---------------------------------------------------------- data loading */

  api.loadFolders = async function () {
    var b = bm();
    try {
      var fRes = await st.sb.from('bookmark_folders').select('id,name,sort_order,created_at')
        .order('sort_order', { ascending: true }).order('created_at', { ascending: true });
      b.folders = (!fRes.error && Array.isArray(fRes.data)) ? fRes.data : [];
      var cRes = await st.sb.from('bookmarks').select('id,folder_id,post_id').eq('user_id', st.user.id);
      var rows = (!cRes.error && Array.isArray(cRes.data)) ? cRes.data : [];
      var counts = { all: rows.length, unfiled: 0, byFolder: {} };
      rows.forEach(function (r) {
        if (r.folder_id) counts.byFolder[r.folder_id] = (counts.byFolder[r.folder_id] || 0) + 1;
        else counts.unfiled++;
      });
      b.counts = counts;
    } catch (e) { b.folders = []; }
  };

  function folderParam() {
    var b = bm();
    if (b.active === 'all') return null;
    if (b.active === 'unfiled') return NIL_UUID;
    return b.active;
  }

  api.loadItems = async function () {
    var b = bm();
    try {
      var r = await st.sb.rpc('get_my_bookmarks', { p_folder_id: folderParam(), p_search: b.search || '' });
      if (r.error) { b.items = []; b.error = errMsg(r.error.message || r.error); }
      else { b.items = Array.isArray(r.data) ? r.data : []; b.error = null; }
    } catch (e) { b.items = []; b.error = errMsg(e && e.message ? e.message : e); }
    b.loading = false;
  };

  api.reloadAll = async function () {
    await Promise.all([api.loadFolders(), api.loadItems()]);
  };

  /* --------------------------------------------------------------- rendering */

  function chip(id, label, count, iconName) {
    var b = bm();
    var on = b.active === id;
    return '<button type="button" class="bm-chip' + (on ? ' is-active' : '') + '" data-action="bm-folder-select" data-folder="' + esc(id) + '" aria-pressed="' + on + '" data-bm-chip="' + esc(id) + '">' +
      ico(iconName, 15) + '<span>' + esc(label) + '</span><span class="bm-chip-count">' + esc(count) + '</span></button>';
  }

  function folderRowHtml(f, idx) {
    var b = bm();
    var fid = esc(f.id);
    if (b.renamingId === f.id) {
      return '<li class="bm-folder is-renaming" data-folder-id="' + fid + '">' +
        '<form class="bm-folder-rename" data-form="bm-folder-rename" data-folder-id="' + fid + '" novalidate>' +
          '<input class="input" name="name" type="text" maxlength="40" required value="' + esc(f.name) + '" aria-label="' + esc(t('bookmarks.folder.rename', 'Rename')) + '">' +
          '<button type="submit" class="btn small primary">' + esc(t('common.save', 'Save')) + '</button>' +
          '<button type="button" class="btn small" data-action="bm-folder-rename-cancel">' + esc(t('common.cancel', 'Cancel')) + '</button>' +
        '</form></li>';
    }
    if (b.confirmDeleteId === f.id) {
      return '<li class="bm-folder is-confirming" data-folder-id="' + fid + '">' +
        '<p class="bm-confirm-text">' + esc(t('bookmarks.folder.deleteConfirm', 'Delete this folder? Posts and bookmarks are kept — they move to Unfiled.')) + '</p>' +
        '<div class="btn-row"><button type="button" class="btn small danger" data-action="bm-folder-delete-confirm" data-folder-id="' + fid + '">' + ico('trash-2', 16) + '<span>' + esc(t('bookmarks.folder.delete', 'Delete folder')) + '</span></button>' +
        '<button type="button" class="btn small" data-action="bm-folder-delete-cancel">' + esc(t('common.cancel', 'Cancel')) + '</button></div></li>';
    }
    var on = b.active === f.id;
    return '<li class="bm-folder' + (on ? ' is-active' : '') + '" data-folder-id="' + fid + '">' +
      '<button type="button" class="bm-folder-pick" data-action="bm-folder-select" data-folder="' + fid + '" aria-pressed="' + on + '">' +
        ico('folder', 16) + '<span class="bm-folder-name">' + esc(f.name) + '</span><span class="bm-folder-count">' + esc(b.counts.byFolder[f.id] || 0) + '</span></button>' +
      '<span class="bm-folder-tools">' +
        '<button type="button" class="icon-btn" data-action="bm-folder-up" data-folder-id="' + fid + '" aria-label="' + esc(t('bookmarks.folder.moveUp', 'Move up')) + '" title="' + esc(t('bookmarks.folder.moveUp', 'Move up')) + '"' + (idx <= 0 ? ' disabled' : '') + '>' + ico('arrow-up', 16) + '</button>' +
        '<button type="button" class="icon-btn" data-action="bm-folder-down" data-folder-id="' + fid + '" aria-label="' + esc(t('bookmarks.folder.moveDown', 'Move down')) + '" title="' + esc(t('bookmarks.folder.moveDown', 'Move down')) + '"' + (idx >= b.folders.length - 1 ? ' disabled' : '') + '>' + ico('arrow-down', 16) + '</button>' +
        '<button type="button" class="icon-btn" data-action="bm-folder-rename-start" data-folder-id="' + fid + '" aria-label="' + esc(t('bookmarks.folder.rename', 'Rename')) + '" title="' + esc(t('bookmarks.folder.rename', 'Rename')) + '">' + ico('pencil', 16) + '</button>' +
        '<button type="button" class="icon-btn bm-danger-ico" data-action="bm-folder-delete" data-folder-id="' + fid + '" aria-label="' + esc(t('bookmarks.folder.delete', 'Delete folder')) + '" title="' + esc(t('bookmarks.folder.delete', 'Delete folder')) + '">' + ico('trash-2', 16) + '</button>' +
      '</span></li>';
  }

  api.foldersHtml = function () {
    var b = bm();
    return '<div class="bm-folder-chips" role="group" aria-label="' + esc(t('bookmarks.folder.all', 'All saved')) + '">' +
        chip('all', t('bookmarks.folder.all', 'All saved'), b.counts.all, 'bookmark') +
        chip('unfiled', t('bookmarks.folder.unfiled', 'Unfiled'), b.counts.unfiled, 'inbox') +
      '</div>' +
      '<h2 class="bm-folders-title">' + ico('folder', 16) + '<span>' + esc(t('bookmarks.foldersTitle', 'Folders')) + '</span> <span class="count-pill">' + b.folders.length + '</span></h2>' +
      (b.folders.length
        ? '<ul class="bm-folder-list" data-bm-folder-list="1">' + b.folders.map(folderRowHtml).join('') + '</ul>'
        : '<p class="help bm-no-folders">' + esc(t('bookmarks.folder.none', 'No folders yet — create one below.')) + '</p>') +
      '<form class="bm-new-folder" data-form="bm-folder-create" novalidate>' +
        '<label class="field"><span class="label">' + esc(t('bookmarks.folder.new', 'New folder')) + '</span>' +
          '<input class="input" name="name" type="text" maxlength="40" required placeholder="' + esc(t('bookmarks.folder.namePh', 'Folder name (up to 40 characters)')) + '" aria-label="' + esc(t('bookmarks.folder.namePh', 'Folder name (up to 40 characters)')) + '"></label>' +
        '<button type="submit" class="btn small primary bm-new-folder-btn">' + ico('plus', 16) + '<span>' + esc(t('bookmarks.folder.new', 'New folder')) + '</span></button>' +
      '</form>';
  };

  function moveSelectHtml(r) {
    var b = bm();
    return '<label class="bm-move"><span class="sr-only">' + esc(t('bookmarks.card.move', 'Move to folder')) + '</span>' +
      '<select class="input bm-move-select" data-change="bm-move" data-bookmark-id="' + esc(r.bookmark_id) + '" aria-label="' + esc(t('bookmarks.card.move', 'Move to folder')) + '">' +
        '<option value="">' + esc(t('bookmarks.folder.unfiled', 'Unfiled')) + '</option>' +
        b.folders.map(function (f) {
          return '<option value="' + esc(f.id) + '"' + (String(r.folder_id) === String(f.id) ? ' selected' : '') + '>' + esc(f.name) + '</option>';
        }).join('') +
      '</select></label>';
  }

  function cardHtml(r) {
    var un = !!r.is_unavailable;
    var removeBtn = '<button type="button" class="btn small bm-remove-btn" data-action="bm-remove" data-bookmark-id="' + esc(r.bookmark_id) + '">' + ico('trash-2', 16) + '<span>' + esc(t('bookmarks.card.remove', 'Remove')) + '</span></button>';
    if (un) {
      return '<article class="card bm-card bm-card-unavailable" data-bookmark-card="1" data-post-id="' + esc(r.post_id) + '" data-bookmark-id="' + esc(r.bookmark_id) + '" data-unavailable="true">' +
        '<span class="bm-unavail-ico" aria-hidden="true">' + ico('lock', 18) + '</span>' +
        '<div class="bm-card-main"><p class="bm-unavail-title">' + esc(t('bookmarks.card.unavailable', 'Unavailable — private or removed')) + '</p>' +
        '<p class="muted small">' + esc(t('bookmarks.card.unavailableSub', 'This post can’t be shown to you right now (it may be private or removed). No content is displayed.')) + '</p></div>' +
        '<div class="bm-card-side">' + moveSelectHtml(r) + removeBtn + '</div></article>';
    }
    var href = '#/u/' + encodeURIComponent(r.author_handle || '') + '?post=' + encodeURIComponent(r.post_id);
    var catLabel = (C2.friends && C2.friends.categoryLabel) ? C2.friends.categoryLabel(r.category) : (r.category || '');
    return '<article class="card bm-card" data-bookmark-card="1" data-post-id="' + esc(r.post_id) + '" data-bookmark-id="' + esc(r.bookmark_id) + '" data-unavailable="false">' +
      '<div class="bm-card-main">' +
        '<h3 class="bm-card-title"><a class="post-title-link" href="' + href + '">' + esc(r.title || '') + '</a></h3>' +
        (r.excerpt ? '<p class="post-excerpt">' + esc(r.excerpt) + '</p>' : '') +
        '<p class="bm-card-meta muted small">»' + esc(r.author_handle || '') + ' · ' + esc(t('bookmarks.card.savedOn', 'Saved {when}', { when: C2.fmtDate(r.saved_at, false) })) +
          (catLabel ? ' · <span class="topic-chip topic-category">' + esc(catLabel) + '</span>' : '') +
          (r.folder_name ? ' · <span class="bm-folder-tag">' + ico('folder', 16) + '<span>' + esc(r.folder_name) + '</span></span>' : '') +
        '</p>' +
      '</div>' +
      '<div class="bm-card-side">' + moveSelectHtml(r) + removeBtn + '</div>' +
    '</article>';
  }

  api.listHtml = function () {
    var b = bm();
    if (b.loading) return '<div class="card bm-state" role="status"><span class="spinner" aria-hidden="true"></span><span>' + esc(t('common.loading', 'Loading…')) + '</span></div>';
    if (b.error) return '<div class="card bm-state" role="alert">' + C2.alertHtml('danger', b.error) + '</div>';
    if (!b.items.length) {
      var msg = b.search ? t('bookmarks.emptySearch', 'No saved posts match “{q}”.', { q: b.search }) : t('bookmarks.folder.empty', 'No saved posts here yet.');
      return '<div class="card bm-state bm-empty" data-bm-empty="1"><span class="empty-ico" aria-hidden="true">' + ico('bookmark', 20) + '</span>' +
        '<p class="empty">' + esc(msg) + '</p>' +
        '<p class="help">' + esc(t('bookmarks.emptyHint', 'Open any post and press Save to keep it here — visible only to you.')) + '</p></div>';
    }
    return b.items.map(cardHtml).join('');
  };

  api.paintFolders = function () {
    var el = document.getElementById('bm-folders');
    if (el) el.innerHTML = api.foldersHtml();
  };
  api.paintList = function () {
    var el = document.getElementById('bm-list');
    if (el) el.innerHTML = api.listHtml();
    var c = document.getElementById('bm-count');
    if (c) c.textContent = String(bm().items.length);
  };
  api.paint = function () { api.paintFolders(); api.paintList(); };

  /* ------------------------------------------------------------------ view */

  C2.views.bookmarks = async function () {
    if (!st.session) return C2.views.auth('signin');
    if (!st.profile || st.profile.status !== 'active') {
      C2.setMain('<section class="center-card card" data-bookmarks-gate="1"><div class="big-icon" aria-hidden="true">' + ico('bookmark', 22) + '</div>' +
        '<h1>' + esc(t('bookmarks.title', 'Saved posts')) + '</h1>' +
        '<p class="muted">' + esc(t('bookmarks.gate', 'Saved posts and folders are available once your account is active.')) + '</p></section>');
      return;
    }
    st.bm = freshState();
    C2.setMain(shellHtml());
    await api.reloadAll();
    if (C2.parseRoute().parts[0] !== 'bookmarks') return;
    api.paint();
    var cb = document.getElementById('bm-create-name');
    if (cb) { try { cb.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  };

  function shellHtml() {
    var b = bm();
    return '<section class="bookmarks-page" data-bookmarks-page="1">' +
      '<header class="page-head">' +
        '<a class="icon-btn back-btn" href="#/" aria-label="' + esc(t('common.back', 'Back')) + '">' + ico('arrow-left', 18) + '</a>' +
        '<div><h1>' + ico('bookmark', 22) + ' ' + esc(t('bookmarks.title', 'Saved posts')) + '</h1>' +
        '<p class="muted">' + esc(t('bookmarks.subtitle', 'Private to you — folders, search, and quick access to posts you saved.')) + '</p></div>' +
      '</header>' +
      '<div class="bm-layout">' +
        '<aside class="card bm-folders" id="bm-folders" data-bm-folders="1" aria-label="' + esc(t('bookmarks.foldersTitle', 'Folders')) + '">' + api.foldersHtml() + '</aside>' +
        '<div class="bm-main">' +
          '<div class="card bm-toolbar">' +
            '<label class="bm-search"><span class="sr-only">' + esc(t('bookmarks.searchLabel', 'Search saved posts')) + '</span>' +
              ico('search', 16) +
              '<input class="input" id="bm-search-input" type="search" maxlength="100" value="' + esc(b.search) + '" placeholder="' + esc(t('bookmarks.searchPh', 'Search saved posts…')) + '" data-input="bm-search" aria-label="' + esc(t('bookmarks.searchLabel', 'Search saved posts')) + '"></label>' +
            '<span class="count-pill" id="bm-count" data-bm-count="1">0</span>' +
          '</div>' +
          '<div class="bm-list" id="bm-list" data-bm-list="1"></div>' +
        '</div>' +
      '</div>' +
      '<p class="help bm-privacy-note" data-bm-private-note="1">' + ico('lock', 16) + ' ' + esc(t('bookmarks.privateNote', 'Bookmarks and folders are visible only to you. If a post later becomes private or is removed, its content is hidden here too.')) + '</p>' +
    '</section>';
  }

  /* --------------------------------------------------------------- actions */

  function findFolder(id) {
    var list = bm().folders;
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return i;
    return -1;
  }

  C2.actions['bm-folder-select'] = async function (el) {
    var b = bm();
    b.active = el.dataset.folder || 'all';
    b.renamingId = null; b.confirmDeleteId = null;
    api.paintFolders();
    await api.loadItems();
    api.paintList();
  };

  C2.actions['bm-search'] = function (el) {
    var b = bm();
    clearTimeout(api._searchTimer);
    api._searchTimer = setTimeout(async function () {
      if (C2.parseRoute().parts[0] !== 'bookmarks') return;
      b.search = String(el.value || '').trim();
      await api.loadItems();
      api.paintList();
    }, 280);
  };

  C2.forms['bm-folder-create'] = async function (form) {
    var b = bm();
    var input = form.querySelector('input[name="name"]');
    var name = String(input ? input.value : '').trim();
    if (!name) { C2.toast(t('bookmarks.error.name', 'Folder names must be 1–40 characters.'), 'danger'); return; }
    if (b.busy) return;
    b.busy = true;
    try {
      var r = await st.sb.rpc('create_bookmark_folder', { p_name: name });
      if (r.error) { C2.toast(errMsg(r.error.message || r.error), 'danger'); return; }
      if (input) input.value = '';
      await api.loadFolders();
      api.paintFolders();
      C2.toast(t('bookmarks.toast.folderCreated', 'Folder created'));
    } finally { b.busy = false; }
  };

  C2.actions['bm-folder-rename-start'] = function (el) {
    var b = bm();
    b.renamingId = el.dataset.folderId;
    b.confirmDeleteId = null;
    api.paintFolders();
    var inp = document.querySelector('.bm-folder.is-renaming input[name="name"]');
    if (inp) { try { inp.focus(); inp.select(); } catch (e) { /* ignore */ } }
  };
  C2.actions['bm-folder-rename-cancel'] = function () {
    bm().renamingId = null;
    api.paintFolders();
  };
  C2.forms['bm-folder-rename'] = async function (form) {
    var b = bm();
    var fid = form.dataset.folderId;
    var input = form.querySelector('input[name="name"]');
    var name = String(input ? input.value : '').trim();
    if (!name) { C2.toast(t('bookmarks.error.name', 'Folder names must be 1–40 characters.'), 'danger'); return; }
    var r = await st.sb.rpc('rename_bookmark_folder', { p_folder_id: fid, p_name: name });
    if (r.error) { C2.toast(errMsg(r.error.message || r.error), 'danger'); return; }
    b.renamingId = null;
    await api.reloadAll();
    api.paint();
    C2.toast(t('bookmarks.toast.folderRenamed', 'Folder renamed'));
  };

  C2.actions['bm-folder-delete'] = function (el) {
    var b = bm();
    b.confirmDeleteId = el.dataset.folderId;
    b.renamingId = null;
    api.paintFolders();
  };
  C2.actions['bm-folder-delete-cancel'] = function () {
    bm().confirmDeleteId = null;
    api.paintFolders();
  };
  C2.actions['bm-folder-delete-confirm'] = async function (el) {
    var b = bm();
    var fid = el.dataset.folderId;
    var r = await st.sb.rpc('delete_bookmark_folder', { p_folder_id: fid });
    if (r.error) { C2.toast(errMsg(r.error.message || r.error), 'danger'); return; }
    b.confirmDeleteId = null;
    if (String(b.active) === String(fid)) b.active = 'all';
    await api.reloadAll();
    api.paint();
    C2.toast(t('bookmarks.toast.folderDeleted', 'Folder deleted — bookmarks moved to Unfiled'));
  };

  async function moveFolder(id, delta) {
    var b = bm();
    var idx = findFolder(id);
    var j = idx + delta;
    if (idx < 0 || j < 0 || j >= b.folders.length) return;
    var ids = b.folders.map(function (f) { return f.id; });
    var tmp = ids[idx]; ids[idx] = ids[j]; ids[j] = tmp;
    var r = await st.sb.rpc('reorder_bookmark_folders', { p_folder_ids: ids });
    if (r.error) { C2.toast(errMsg(r.error.message || r.error), 'danger'); return; }
    await api.loadFolders();
    api.paintFolders();
    C2.toast(t('bookmarks.toast.reordered', 'Folder order saved'));
  }
  C2.actions['bm-folder-up'] = function (el) { return moveFolder(el.dataset.folderId, -1); };
  C2.actions['bm-folder-down'] = function (el) { return moveFolder(el.dataset.folderId, 1); };

  C2.actions['bm-move'] = async function (el) {
    var bid = el.dataset.bookmarkId;
    var target = String(el.value || '');
    var r = await st.sb.rpc('move_bookmark', { p_bookmark_id: bid, p_folder_id: target || null });
    if (r.error) { C2.toast(errMsg(r.error.message || r.error), 'danger'); return; }
    await api.reloadAll();
    api.paint();
    C2.toast(t('bookmarks.toast.moved', 'Bookmark moved'));
  };

  C2.actions['bm-remove'] = async function (el) {
    var bid = el.dataset.bookmarkId;
    var r = await st.sb.rpc('remove_bookmark', { p_bookmark_id: bid });
    if (r.error) { C2.toast(errMsg(r.error.message || r.error), 'danger'); return; }
    await api.reloadAll();
    api.paint();
    C2.toast(t('bookmarks.toast.removed', 'Removed from bookmarks'));
  };

  /* ------------------------------------------- Save / Saved toggle on post cards */

  C2.actions['bookmark-toggle'] = async function (el) {
    var pid = el.dataset.postId;
    if (!pid || !st.session || !st.profile || st.profile.status !== 'active') return;
    var cur = st.bookmarkMap && st.bookmarkMap[pid];
    var r = cur ? await st.sb.rpc('remove_bookmark', { p_bookmark_id: cur.bookmark_id })
                : await st.sb.rpc('save_bookmark', { p_post_id: pid, p_folder_id: null });
    if (r.error) { C2.toast(errMsg(r.error.message || r.error), 'danger'); return; }
    st.bookmarkMap = st.bookmarkMap || {};
    if (cur) delete st.bookmarkMap[pid];
    else st.bookmarkMap[pid] = { bookmark_id: r.data && r.data.bookmark_id, folder_id: (r.data && r.data.folder_id) || null, can_read: true };
    var saved = !!st.bookmarkMap[pid];
    el.dataset.saved = saved ? 'true' : 'false';
    el.setAttribute('aria-pressed', saved ? 'true' : 'false');
    el.classList.toggle('is-saved', saved);
    el.innerHTML = ico('bookmark', 16) + '<span>' + esc(saved ? t('bookmarks.btn.saved', 'Saved') : t('bookmarks.btn.save', 'Save')) + '</span>';
    C2.toast(saved ? t('bookmarks.toast.saved', 'Saved to bookmarks') : t('bookmarks.toast.removed', 'Removed from bookmarks'));
  };
})();
