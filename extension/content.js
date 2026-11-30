// Isolated-world metadata only. No page scripts, cookies, keys or request headers are read. Also draws the optional download button.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const DS = globalThis.HypernabDS, T = (key, vars) => globalThis.HypernabText.t(key, vars); // shared design system and texts (strings.js, ds.js)
  const Pick = globalThis.HypernabPick; // which video gets the button, and how long a vanished one keeps it (pick.js)
  const retexts = new Set(); // every drawn button writes its words again when the language changes (a further language arrives a moment after the page)
  globalThis.HypernabText.follow?.(api, () => { for (const again of retexts) again(); }); // the panel speaks the app's language
  const videos = new WeakSet();
  let last = '', drm = false, queued = false;
  // Capture switched off on the toolbar icon: no button, no panel. Read once, then followed through storage changes.
  let captureOff = false;
  const removers = new Set(); // every overlay of this window can be taken down at once
  const closers = new Set(); // every open overlay of this window can close its panel
  const refreshers = new Set(); // ...and look the page up again when it changes
  const placers = new Set(); // ...and be placed again at once (entering or leaving full screen)
  const fullscreen = () => { try { return Boolean(document.fullscreenElement || document.webkitFullscreenElement); } catch { return false; } };
  for (const type of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener?.(type, () => { for (const again of placers) again(); });
  // In Firefox a content script's globalThis is a sandbox, NOT the page window: comparing against it is always "different".
  // Every window identity check therefore uses the real window object.
  const win = globalThis.window ?? globalThis;
  const PLACE_MS = 120; // how often a drawn button re-reads where its video is
  const STAY_VISIBLE_PX = 140; // the button hides once the video's bottom edge is this close to the top of the window
  // A frame inside another page (the usual embedded player). The top-level page draws the button for it.
  const isChild = (() => { try { return Boolean(win.top) && win.self !== win.top; } catch { return true; } })();
  let restarts = 0;
  function report(video, restart = false) {
    const url = video?.currentSrc || video?.src || '';
    const message = { type: 'hypernab:media-context', title: document.title.slice(0, 240), url: /^https?:/i.test(url) ? url : null, playerBlob: /^blob:/i.test(url), height: video?.videoHeight || null, width: video?.videoWidth || null, duration: Number.isFinite(video?.duration) ? video.duration : null, drm, ...(restart ? { restart: true, restartNo: ++restarts } : {}) };
    const identity = JSON.stringify(message);
    if (identity === last) return; last = identity;
    try { Promise.resolve(api.runtime.sendMessage(message)).catch(() => {}); }
    catch { /* A reloaded/uninstalled extension can invalidate an older content script. */ }
  }

  // Floating "download this video" button. Same rule on every site; closed shadow root so page styles/scripts cannot
  // reach it. It only asks the extension to open its panel: nothing starts without the user pressing Start.
  // getRect() returns the video's box in THIS window's viewport, or null when it is gone. onClose(why) gets 'closed' or 'gone'.
  function drawOverlay(getRect, onClose = () => {}) {
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0;';
    const root = host.attachShadow({ mode: 'closed' });
    const bar = document.createElement('div'); bar.className = 'bar';
    const start = document.createElement('button'); start.className = 'start'; let startLabel;
    { const dot = document.createElement('span'); dot.className = 'dot'; dot.append(DS.icon(document, 'download')); const label = document.createElement('span'); label.textContent = T('panel.download'); start.append(dot, label); startLabel = label; }
    start.title = T('panel.download.title'); start.setAttribute?.('aria-label', T('panel.download.aria'));
    const close = document.createElement('button'); close.className = 'x'; close.append(DS.icon(document, 'close')); close.title = T('panel.hide'); close.setAttribute?.('aria-label', T('panel.hide'));
    const hint = document.createElement('div'); hint.className = 'hint'; hint.hidden = true;
    const panel = document.createElement('div'); panel.className = 'panel'; panel.hidden = true;
    // Scrolling inside the panel never scrolls the page behind it: the quality list scrolls on its own and, once it hits either end,
    // the wheel is swallowed instead of being passed on; elsewhere on the panel the wheel does nothing to the page.
    panel.addEventListener('wheel', event => {
      const list = panel.querySelector?.('.opts');
      const overList = Boolean(list) && (event.composedPath?.() || []).includes(list);
      if (overList && list.scrollHeight > list.clientHeight) {
        const up = event.deltaY < 0, atTop = list.scrollTop <= 0, atBottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 1;
        if ((up && atTop) || (!up && atBottom)) event.preventDefault();
      } else event.preventDefault();
    }, { passive: false });
    const toast = document.createElement('div'); toast.className = 'toast'; toast.textContent = T('panel.toast.queued'); toast.hidden = true;
    const retext = () => { if (startLabel) startLabel.textContent = T('panel.download'); start.title = T('panel.download.title'); start.setAttribute?.('aria-label', T('panel.download.aria')); close.title = T('panel.hide'); close.setAttribute?.('aria-label', T('panel.hide')); };
    retexts.add(retext);
    toast.setAttribute?.('role', 'status'); toast.setAttribute?.('aria-live', 'polite');
    bar.append(start, close); root.append(bar, panel, toast, hint);
    // A constructed stylesheet is not blocked by a page's Content-Security-Policy (an inline <style> can be); fall back to <style> only without it.
    // The panel follows the system's light/dark and the app's accent: the first look-up reports them (result.look); until then dark/green.
    let look = { scheme: 'auto', accent: 'green' }, sheet = null, styleNode = null;
    const sheetText = () => DS.tokens(look.scheme, look.accent, ':host') + (globalThis.HypernabPanelCss || '');
    try {
      if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in root) { sheet = new CSSStyleSheet(); sheet.replaceSync(sheetText()); root.adoptedStyleSheets = [sheet]; }
      else throw new Error('no constructed stylesheets');
    } catch { sheet = null; styleNode = document.createElement('style'); styleNode.textContent = sheetText(); root.append(styleNode); }
    const applyLook = value => {
      const scheme = { dark: 'dark', light: 'light', system: 'auto' }[value?.theme], accent = ['green', 'blue', 'orange', 'violet'].includes(value?.accent) ? value.accent : null;
      if (!scheme || !accent || (scheme === look.scheme && accent === look.accent)) return;
      look = { scheme, accent };
      try { if (sheet) sheet.replaceSync(sheetText()); else if (styleNode) styleNode.textContent = sheetText(); } catch { /* keep the previous look */ }
    };
    document.body.append(host);
    // Default spot: just OUTSIDE the video, above its top-right corner. If the video touches the top of the window,
    // use the space to its right, and only as a last resort the inside corner. The user can drag it anywhere on the page:
    // that shift lives in this variable only (never stored; gone on reload) and follows the video while scrolling.
    let offset = { x: 0, y: 0 }, timer = null, drag = null, moved = false, removed = false;
    // The target may vanish (the page removes or hides it). The button then stays in its last spot for a few seconds, and never goes while
    // the pointer or the keyboard is on it, a drag is going on or the panel is open (pick.js has the rule).
    let hovered = false, focused = false, retired = false, lastRect = null;
    const lost = { lostAt: 0 };
    const busy = () => hovered || focused || Boolean(drag) || !panel.hidden;
    bar.addEventListener('pointerenter', () => { hovered = true; }); bar.addEventListener('pointerleave', () => { hovered = false; });
    bar.addEventListener('focusin', () => { focused = true; }); bar.addEventListener('focusout', () => { focused = false; });
    // A click inside an embedded player frame never reaches this window; the frame tells us (hypernab:outside) and we close here too.
    const closer = () => { if (!panel.hidden) closePanel(); };
    closers.add(closer);
    removers.add(() => remove('disabled'));
    const remove = why => {
      if (removed) return; removed = true; closers.delete(closer); refreshers.delete(refresher); retexts.delete(retext); placers.delete(place); clearInterval(timer); stopDrag(); closePanel(); host.remove(); if (why) onClose(why);
    };
    // The placement mode is decided ONCE from where the video sits in the page, then kept. Re-deciding on every tick made the
    // button jump left/right while scrolling. Vertically the button is never clamped to the window: it travels with the video,
    // slides out of the window and is simply hidden once fully out; scrolling back brings it up again in the same spot.
    let mode = null, placedWidth = 0;
    const place = () => {
      panel.dir = toast.dir = hint.dir = globalThis.HypernabText.dir?.() || 'ltr';
      const now = getRect();
      const alive = !retired && Boolean(now) && now.width > 0 && now.height > 0;
      if (Pick.grace(lost, alive, busy(), Date.now()) === 'remove') { remove('gone'); return; }
      const rect = alive ? (lastRect = now) : lastRect;
      if (!rect) { remove('gone'); return; }
      // Full screen (the video, its player or the whole page): nothing of ours is drawn over the picture; it comes back on leaving.
      if (fullscreen()) { host.style.display = 'none'; return; }
      host.style.display = '';
      const width = win.innerWidth || 1200, height = win.innerHeight || 800;
      // The button stays while a good part of the video is still on screen (not only until its top edge leaves the window).
      const visible = rect.width >= 240 && rect.bottom > STAY_VISIBLE_PX && rect.top < height;
      bar.style.display = visible ? 'flex' : 'none';
      panel.style.visibility = toast.style.visibility = visible ? '' : 'hidden';
      if (!visible) return;
      const w = bar.offsetWidth, h = bar.offsetHeight, gap = 6;
      if (!mode) {
        const roomAbove = rect.top + (win.scrollY || win.pageYOffset || 0) >= h + gap + 4; // room in the PAGE, not in the current window
        mode = roomAbove ? 'above' : rect.right + gap + w <= width ? 'side' : 'inside';
      }
      let left = mode === 'above' ? rect.right - w : mode === 'side' ? rect.right + gap : rect.right - w - 8;
      let top = mode === 'above' ? rect.top - h - gap : mode === 'side' ? rect.top : rect.top + 8;
      left = Math.round(Math.min(Math.max(4, left + offset.x), Math.max(4, width - w - 4))); // sideways stays inside the window; whole pixels keep the text and icons sharp
      top = Math.round(top + offset.y);
      // The pointer is on the button (and it is not being dragged): it stays exactly where it is under the pointer, so the click lands,
      // and it follows the video again when the pointer leaves. (A page that shifts its layout would otherwise slide it away mid-click.)
      // (Where it is anchored stays too: a right-aligned button keeps its right edge when its words change width.)
      if (hovered && !drag && bar.style.left && bar.style.top) { left = parseFloat(bar.style.left) + (mode === 'side' ? 0 : placedWidth - w); top = parseFloat(bar.style.top); }
      placedWidth = w;
      // Instead of sliding out with the video's top edge, the button sticks to the top of the window while the video is still
      // visible, and disappears only once little of the video is left (it reappears in its own spot when scrolling back).
      if (top < 4) top = 4;
      if (top >= height) { bar.style.display = 'none'; panel.style.visibility = toast.style.visibility = 'hidden'; return; }
      bar.style.left = `${left}px`; bar.style.top = `${top}px`;
      if (!toast.hidden) { toast.style.left = `${Math.round(Math.max(4, left + w - (toast.offsetWidth || 110)))}px`; toast.style.top = `${Math.round(top + h + 4)}px`; }
      if (!panel.hidden) { // the panel hangs under the button, right edges aligned; above it when the window has no room below
        const pw = panel.offsetWidth || 320, ph = panel.offsetHeight || 0;
        panel.style.left = `${Math.round(Math.min(Math.max(4, left + w - pw), Math.max(4, width - pw - 4)))}px`;
        panel.style.top = `${Math.round(top + h + 6 + ph > height - 4 && top - ph - 6 >= 4 ? top - ph - 6 : top + h + 6)}px`;
      }
      hint.style.left = bar.style.left; hint.style.top = `${Math.round(Math.min(Math.max(0, top + h + 4), height - 30))}px`;
    };
    const onMove = event => {
      if (!drag) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 4) return; // a plain click is not a drag
      moved = true; offset = { x: drag.ox + dx, y: drag.oy + dy }; place();
    };
    function stopDrag() {
      drag = null; bar.classList.remove('drag');
      win.removeEventListener?.('pointermove', onMove, true); win.removeEventListener?.('pointerup', stopDrag, true); win.removeEventListener?.('pointercancel', stopDrag, true);
    }
    bar.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      drag = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y }; moved = false; bar.classList.add('drag');
      // Listen on the window, not the bar: a quick move can leave the small bar, and pointer capture would redirect clicks.
      win.addEventListener('pointermove', onMove, true); win.addEventListener('pointerup', stopDrag, true); win.addEventListener('pointercancel', stopDrag, true);
      event.preventDefault();
    });
    // After a real drag the browser still fires a click on release: swallow that one so dragging never opens the panel or hides the button.
    bar.addEventListener('click', event => { if (moved) { moved = false; event.stopImmediatePropagation(); event.preventDefault(); } }, true);
    close.addEventListener('click', () => remove('closed'));
    // ---- Floating panel (floating panel): quality list + Download, right on the page. Nothing starts until the user presses the button.
    const message = body => {
      try { return Promise.resolve(api.runtime.sendMessage({ type: 'hypernab:float', ...body })).then(answer => answer || { ok: false, code: 'REPLY_LOST', error: T('panel.replyLost') }, () => ({ ok: false, code: 'REPLY_LOST', error: T('panel.replyLostDisconnected') })); }
      catch { return Promise.resolve({ ok: false, code: 'REPLY_LOST', error: T('panel.replyLostDisconnected') }); }
    };
    const el = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; return e; };
    // The first look-up starts when the button appears and runs WITHOUT cookies; the user's click later may add the session.
    let lookup = null, lookupPage = '', loadSerial = 0, outside = null, shownSig = '';
    let pendingStart = null, toastTimer = null, refreshPending = false;
    // Single-page sites switch videos without reloading: an old look-up must not be shown for the new video.
    const prefetch = () => {
      const page = String(win.location?.href || '');
      if (lookupPage !== page) { lookup = null; lookupPage = page; }
      return (lookup ||= message({ action: 'inspect', cookies: false }));
    };
    async function load() {
      let result = await prefetch();
      if (!result.ok && result.code === 'none') { lookup = null; result = await prefetch(); }
      if (!result.ok && result.code === 'needs-session') result = await message({ action: 'inspect', cookies: true }); // the click is the user's action
      if (!result.ok) lookup = null;
      return result;
    }
    function closePanel() {
      loadSerial++; panel.hidden = true; panel.replaceChildren?.();
      if (outside) { win.removeEventListener?.('pointerdown', outside, true); win.removeEventListener?.('keydown', outside, true); outside = null; }
    }
    function openPanel() {
      if (!panel.hidden) { closePanel(); return; }
      panel.hidden = false; showLoading(); place();
      // Escape closes an open sound list first, and the panel only when no list is open.
      outside = event => { if (event.type === 'keydown' ? event.key === 'Escape' && !panel.querySelector?.('.hd-select[data-open="true"]') : event.target !== host) closePanel(); };
      win.addEventListener('pointerdown', outside, true); win.addEventListener('keydown', outside, true);
      const serial = ++loadSerial;
      load().then(result => { if (serial === loadSerial && !panel.hidden) { showResult(result); place(); } });
    }
    function showLoading() {
      panel.replaceChildren(el('div', 'ptitle', T('panel.preparing')), el('div', 'skel'));
    }
    function showError(text, retry = true, appProblem = false) {
      const children = [el('div', 'err', text)];
      if (appProblem) { const get = el('a', 'sub hd-btn primary', T('panel.getApp')); get.href = 'https://github.com/dubreuil0/hypernab/releases/latest'; get.target = '_blank'; get.rel = 'noopener noreferrer'; children.push(get); }
      const open = el('button', 'sub hd-btn quiet', T('panel.openSettings')); open.addEventListener('click', () => { closePanel(); try { api.runtime.sendMessage({ type: 'hypernab:open-options' }); } catch { /* extension reloaded */ } }); children.push(open);
      panel.replaceChildren(...children);
    }
    function showResult(result) {
      shownSig = JSON.stringify(result);
      if (!result.ok) { showError(result.error || T('panel.infoFailed'), result.code !== 'drm', result.appProblem === true); return; }
      applyLook(result.look);
      const options = result.options || [], main = options.filter(option => option.recommended !== false), more = options.filter(option => option.recommended === false);
      const list = el('div', 'opts'), note = el('div', 'err'); note.hidden = true;
      let expanded = false, go = null;
      // Several sounds (dubbed / original ...): the one the player is playing is selected when that could be told; otherwise the site's
      // default, and the user can pick. What is chosen here is exactly what is downloaded.
      const sounds = result.audioTracks || [];
      let chosenAudio = sounds.length ? (sounds.find(track => track.id === result.audioPick?.id) || sounds.find(track => track.id === result.audioActive) || sounds.find(track => track.default) || sounds[0]).id : null;
      async function begin(optionId, mode, allowDuplicate = false) {
        if (pendingStart?.working) return;
        const page = String(win.location?.href || '');
        // The outbox and receipt check in float.js use this SAME id after an ambiguous reply, even if the panel redraws.
        if (!pendingStart || !pendingStart.ambiguous || pendingStart.page !== page) pendingStart = { page, optionId, mode, audioTrack: chosenAudio, intentId: globalThis.crypto?.randomUUID?.() || null };
        const intent = pendingStart; intent.working = true;
        note.hidden = true; panel.classList.add('busy'); panel.setAttribute?.('aria-busy', 'true');
        const previous = go?.textContent; if (go) go.textContent = T('panel.preparing');
        note.className = 'pmeta'; note.textContent = T('panel.preparing'); note.hidden = false;
        let answer;
        for (let attempt = 0; attempt < 3; attempt++) {
          answer = await message({ action: 'start', optionId: intent.optionId, mode: intent.mode, intentId: intent.intentId, ...(intent.audioTrack ? { audioTrack: intent.audioTrack } : {}), ...(allowDuplicate ? { allowDuplicate: true } : {}) });
          if (answer.code !== 'REPLY_LOST') break;
        }
        intent.working = false; intent.ambiguous = answer.code === 'REPLY_LOST';
        if (!intent.ambiguous) pendingStart = null;
        panel.classList.remove('busy'); panel.setAttribute?.('aria-busy', 'false'); if (go) go.textContent = previous; note.hidden = true;
        if (removed || page !== String(win.location?.href || '')) return;
        if (answer.ok) {
          toast.textContent = answer.queued ? T('panel.toast.queued') : T('panel.toast.started');
          closePanel(); toast.hidden = false; place(); clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.hidden = true; }, 2200);
          if (refreshPending) { refreshPending = false; refresher(); }
          return;
        }
        if (panel.hidden) return;
        if (answer.code === 'duplicate') { askDuplicate(answer, optionId, mode); return; }
        if (answer.refresh?.ok) { lookup = Promise.resolve(answer.refresh); showResult(answer.refresh); const warning = panel.querySelector?.('.err'); if (warning) { warning.textContent = answer.error; warning.hidden = false; } place(); return; }
        const errorNote = panel.querySelector?.('.err') || note;
        errorNote.className = 'err'; errorNote.textContent = answer.error || T('panel.startFailed'); errorNote.hidden = false;
      }
      // The same source in the same quality is already in the app: say so, and let the user decide. Nothing is removed or replaced.
      // A download added for later (held) is shown as a paused one: that is all it is.
      const stateText = status => ['running', 'queued', 'paused', 'interrupted', 'completed'].includes(status) ? T(`panel.status.${status}`) : status === 'held' ? T('panel.status.paused') : status;
      function askDuplicate(answer, optionId, mode) {
        panel.querySelector?.('.dupe')?.remove();
        const box = el('div', 'dupe'), actions = el('div', 'pactions');
        for (const item of (answer.duplicates || []).slice(-2)) box.append(el('div', '', `• ${item.title === 'video' ? T('panel.unnamed') : item.title}${item.formatLabel ? ` · ${item.formatLabel}` : ''} — ${stateText(item.status)}`));
        box.prepend(el('div', '', T('panel.dupe.title')));
        const again = el('button', 'go hd-btn primary', T('panel.dupe.again')), cancel = el('button', 'sub hd-btn quiet', T('panel.dupe.cancel'));
        again.addEventListener('click', () => { box.remove(); begin(optionId, mode, true); }); cancel.addEventListener('click', () => box.remove());
        actions.append(again, cancel); box.append(actions); panel.append(box); place();
      }
      const rowButton = (kind, title, act) => {
        const button = el('button', `ib ${kind} hd-icon-btn${kind === 'now' ? ' filled' : ''}`); button.title = title; button.setAttribute('aria-label', title);
        button.append(DS.icon(document, kind === 'now' ? 'download' : 'queue'));
        button.addEventListener('click', event => { event.stopPropagation(); act(); }); return button;
      };
      // Complete files the page loaded sit under the qualities: MP4 and other common containers in view, odd containers and sound folded away.
      const files = result.files || [], primaryRows = [...main, ...files.filter(file => file.main)], extraRows = [...more, ...files.filter(file => !file.main)];
      const draw = () => {
        list.replaceChildren();
        for (const option of expanded ? [...primaryRows, ...extraRows] : primaryRows) {
          const row = el('div', `opt${option.id === result.defaultOptionId ? ' preferred' : ''}`), text = el('div', 'option-copy');
          row.tabIndex = 0; row.setAttribute('role', 'group'); row.setAttribute('aria-label', option.label);
          row.title = T('panel.row.title', { label: option.label, size: option.size });
          text.append(el('span', 'oname', option.label), el('small', '', option.size));
          row.append(text, rowButton('now', T('panel.row.now', { label: option.label }), () => begin(option.id, 'now')), rowButton('later', T('panel.row.later', { label: option.label }), () => begin(option.id, 'queue')));
          row.addEventListener('click', () => begin(option.id, 'now'));
          row.addEventListener('keydown', event => { if (event.target === row && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); begin(option.id, 'now'); } });
          list.append(row);
        }
        if (moreBtn) { moreBtn.textContent = expanded ? T('panel.more.hide') : T('panel.more.show', { n: extraRows.length }); moreBtn.setAttribute('aria-expanded', String(expanded)); }
      };
      // The footer is one line: "+N formats" on one side, "Details" on the other.
      const foot = el('div', 'pfoot');
      const moreBtn = extraRows.length ? el('button', 'sub hd-btn quiet') : null;
      if (moreBtn) { moreBtn.addEventListener('click', () => { expanded = !expanded; draw(); place(); }); foot.append(moreBtn); }
      const meta = !options.length ? result.fileNote : null;
      // The title takes one line (the whole of it is the tooltip) with the length next to it; refresh is a small icon button in the same header:
      // the page may have changed what it plays (language, source) without any request the extension could notice.
      const head = el('div', 'phead'), again = el('button', 'rfr hd-icon-btn');
      again.title = T('panel.refresh.title'); again.setAttribute('aria-label', T('panel.refresh.aria')); again.append(DS.icon(document, 'refresh'));
      again.addEventListener('click', event => { event.stopPropagation?.(); reloadFresh(); });
      const titleText = result.title || T('panel.video'), titleLine = el('div', 'ptitle', titleText); titleLine.title = titleText;
      head.append(titleLine, ...(result.duration ? [el('div', 'pdur', result.duration)] : []), again);
      const children = [head, ...(meta ? [el('div', 'pmeta', meta)] : []), ...(result.alert ? [el('div', 'err', result.alert)] : [])];
      const hasRows = options.length > 0 || files.length > 0;
      if (hasRows) draw();
      if (sounds.length) {
        const row = el('div', 'soundrow'), hint = el('div', 'pmeta'), caption = el('div', 'pmeta');
        const codeOf = track => { const base = String(track.language || '').toLowerCase().split(/[-_]/)[0]; return /^[a-z]{2,3}$/.test(base) ? base.toUpperCase() : undefined; };
        const picker = DS.select(document, { label: T('panel.sound'), value: chosenAudio, onChange: value => { chosenAudio = value; },
          options: sounds.map(track => ({ value: track.id, code: codeOf(track), label: track.name || track.language || T('panel.sound.unnamed'),
            ...(track.id === result.audioActive ? { badge: { text: T('panel.sound.playing'), tone: 'live' } } : track.default ? { badge: { text: T('panel.sound.default') } } : {}) })) });
        hint.textContent = result.audioPick?.why === 'preference' ? T('panel.sound.hint.pref') : result.audioActive ? T('panel.sound.hint.playing') : T('panel.sound.hint.unknown');
        caption.append(DS.icon(document, 'sound'), el('span', '', T('panel.sound')));
        row.append(caption, picker.el, hint);
        children.push(row);
      }
      const detail = el('button', 'sub hd-btn quiet', T('panel.details')), facts = el('p', 'detail'), actions = el('div', 'pactions');
      facts.hidden = true; detail.setAttribute('aria-expanded', 'false');
      detail.addEventListener('click', () => { facts.hidden = !facts.hidden; detail.setAttribute('aria-expanded', String(!facts.hidden)); place(); });
      foot.append(detail);
      const defaultOption = options.find(option => option.id === result.defaultOptionId) || options[0];
      facts.textContent = [defaultOption ? (['included', 'merged', 'none'].includes(defaultOption.audio) ? T(`panel.audio.${defaultOption.audio}`) : null) : result.qualityNote, result.sessionUsed ? T('panel.session') : null, result.warning].filter(Boolean).join(' · ') || T('panel.asIs');
      if (!options.length) {
        go = el('button', 'go hd-btn primary', T('panel.download')); const later = el('button', 'sub hd-btn quiet', T('panel.later'));
        go.addEventListener('click', () => begin(null, 'now')); later.addEventListener('click', () => begin(null, 'queue'));
        actions.append(go, later); children.push(actions);
      }
      if (hasRows) children.push(list);
      children.push(foot, facts);
      panel.replaceChildren(...children, note);
    }
    // Looks at the page from scratch (no cached answers) while the panel stays open.
    function reloadFresh() {
      if (removed || pendingStart?.working) return;
      const mine = ++loadSerial;
      showLoading(); place();
      lookupPage = String(win.location?.href || ''); lookup = message({ action: 'inspect', cookies: false, fresh: true });
      load().then(result => { if (mine === loadSerial && !panel.hidden) { showResult(result); place(); } });
    }
    start.addEventListener('click', () => { if (!moved) openPanel(); });
    // The page changed under the panel (new video, new quality, new source captured): look again, without cookies and without
    // touching anything the user is doing. An open panel is redrawn only when its content really differs.
    const refresher = () => {
      if (removed) return;
      if (pendingStart?.working) { refreshPending = true; return; }
      lookup = null; lookupPage = String(win.location?.href || '');
      if (panel.hidden) { prefetch(); return; }
      const mine = ++loadSerial;
      load().then(result => {
        if (mine !== loadSerial || panel.hidden || panel.classList.contains('busy') || JSON.stringify(result) === shownSig) return;
        showResult(result); place();
      });
    };
    refreshers.add(refresher);
    placers.add(place);
    prefetch();
    // The button follows its video closely: a page that shifts its layout right after playback starts (players resizing, side columns
    // loading) moves the video, and a button that catches up only every 400 ms is still at its old spot while the visitor aims at it.
    timer = setInterval(place, PLACE_MS); place();
    return {
      remove: () => remove(null), open: () => { if (panel.hidden) openPanel(); }, busy,
      // Another video takes over: same button, new target, no leftover drag shift.
      retarget: () => { offset = { x: 0, y: 0 }; mode = null; lastRect = null; retired = false; lost.lostAt = 0; place(); },
      // The target is no longer the one to follow: leaves like a vanished one (after the wait, never under the pointer).
      retire: () => { retired = true; },
    };
  }

  // ---- Which video of this frame has the button. One target at a time; pick.js scores the playing videos (sound on, own controls,
  // large on screen, started by the visitor ... against silent, looping, small previews) and the button moves to a clearly better one
  // that starts playing. The button never moves or goes away under the pointer; a target that vanishes keeps it a few seconds.
  let target = null, lastConsider = 0, targetSerial = 0, dismissedHref = '', localAnchor = false;
  const userStarted = new WeakSet();
  let gestureAt = 0;
  for (const type of ['pointerdown', 'keydown', 'touchstart']) win.addEventListener?.(type, event => { if (event.isTrusted !== false) gestureAt = Date.now(); }, true);
  const recentGesture = () => { try { if (win.navigator?.userActivation?.isActive) return true; } catch { /* no activation API */ } return Date.now() - gestureAt < 2500; };
  const href = () => String(win.location?.href || '');
  const inPlayerShell = video => { try { return Boolean(video.closest?.('[class*="player" i],[id*="player" i],[role="application"]')); } catch { return false; } };
  function describe(video) {
    const r = video.getBoundingClientRect(), vw = win.innerWidth || 1200, vh = win.innerHeight || 800;
    const left = r.left ?? 0, top = r.top ?? 0, width = r.width ?? 0, height = r.height ?? 0;
    const seenW = Math.max(0, Math.min(left + width, vw) - Math.max(left, 0)), seenH = Math.max(0, Math.min(top + height, vh) - Math.max(top, 0));
    return { video, width, height, visibleRatio: (seenW * seenH) / (vw * vh), muted: video.muted === true || video.volume === 0, loop: video.loop === true,
      controls: video.controls === true, shell: inPlayerShell(video), duration: video.duration, userStarted: userStarted.has(video) };
  }
  const describeSafe = video => { try { return video?.isConnected && video.getBoundingClientRect ? describe(video) : null; } catch { return null; } };
  const previewInfo = () => { const info = describeSafe(target); return Boolean(info) && Pick.isPreview(info); };
  const holding = () => Boolean(localOverlay) || Boolean(sharing);
  // A real player somewhere else (another frame) makes a preview here pointless.
  const goodElsewhere = except => [...remote.values()].some(entry => entry !== except && !entry.preview && entry.rect && Date.now() - entry.at < 1500);
  function consider(hint = null, force = false) {
    try {
      if (drm || captureOff || !document.body || !document.createElement) return;
      const now = Date.now();
      if (!force && target && now - lastConsider < 400) return; // 'timeupdate' comes several times a second
      lastConsider = now;
      const list = [];
      for (const video of known) if (video.getBoundingClientRect && video.isConnected && (video === hint || isPlaying(video))) { const info = describeSafe(video); if (info) list.push(info); }
      const current = describeSafe(target), dead = Boolean(target) && !(current && current.width > 0 && current.height > 0);
      if (dead && holding()) return; // the button waits where it was; when it lets go it asks again
      if (!isChild && localOverlay && !localAnchor && current && Pick.isPreview(current) && goodElsewhere(null)) localOverlay.retire();
      const next = Pick.choose(list, dead ? null : current);
      if (!next) return;
      if (!isChild && Pick.isPreview(next) && goodElsewhere(null)) return;
      if (localAnchor && localOverlay) { if (localOverlay.busy()) return; localOverlay.remove(); localOverlay = null; localAnchor = false; }
      if (next.video !== target) {
        if (localOverlay?.busy()) return; // never move it under the pointer
        target = next.video; targetSerial++;
        localOverlay?.retarget();
      }
      if (isChild) share(); else showLocal();
    } catch { /* Overlay is optional. */ }
  }

  // Video in this very frame (e.g. the top-level page): draw right here.
  let localOverlay = null;
  const dismissed = () => dismissedHref !== '' && dismissedHref === href(); // the visitor's X holds for this address only
  const targetRect = () => (target?.isConnected ? target.getBoundingClientRect() : null);
  function showLocal() {
    try {
      if (captureOff || dismissed() || localOverlay || !document.body || !target) return;
      localOverlay = drawOverlay(targetRect, why => { localOverlay = null; if (why === 'closed') dismissedHref = href(); else { lastConsider = 0; consider(null, true); } });
    } catch { /* Overlay is optional; capture keeps working without it. */ }
  }

  // Video inside an embedded frame: the frame cannot draw outside itself, so it reports the video's box to its parent
  // page (which knows where the frame sits) and that page draws the button. If nobody above answers, draw locally.
  let sharing = null, acked = false;
  function share() {
    if (sharing) return;
    let sent = 0, deadSince = 0;
    const tell = message => { try { win.parent.postMessage({ type: 'hypernab:rect', ...message }, '*'); } catch { /* parent unreachable */ } };
    const stop = () => { clearInterval(sharing?.timer); sharing = null; target = null; lastConsider = 0; };
    const tick = () => {
      const r = target?.isConnected && !drm && target.getBoundingClientRect ? target.getBoundingClientRect() : null;
      if (!r || !(r.width > 0 && r.height > 0)) { // gone or 0 pixels: the parent keeps the button a few seconds, then this frame looks for another video
        deadSince ||= Date.now(); tell({ gone: true });
        if (drm || Date.now() - deadSince >= Pick.GRACE_MS) { stop(); if (!drm) consider(null, true); }
        return;
      }
      deadSince = 0;
      tell({ rect: { left: r.left, top: r.top, width: r.width, height: r.height }, target: targetSerial, preview: previewInfo() });
      sent++;
      if (acked && localOverlay) { localOverlay.remove(); localOverlay = null; }
      else if (!acked && sent >= 5) showLocal();
    };
    sharing = { timer: setInterval(tick, 400) }; tick();
  }

  // Parent side: place the child's box in this window's coordinates, then draw it here or pass it one level up.
  const remote = new Map(); // iframe element -> { rect, at, overlay, dismissed }
  function onMessage(event) {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'hypernab:rect-ack') { if (isChild && event.source === win.parent) acked = true; return; }
    if (data.type === 'hypernab:outside') {
      if (event.source === win) return;
      let known = false; for (const element of document.querySelectorAll('iframe')) { if (element.contentWindow === event.source) { known = true; break; } }
      if (!known) return; // only our own child frames can close the panel
      for (const close of closers) close();
      if (isChild) { try { win.parent.postMessage({ type: 'hypernab:outside' }, '*'); } catch { /* parent unreachable */ } }
      return;
    }
    if (data.type !== 'hypernab:rect' || event.source === win) return;
    let frame = null;
    for (const element of document.querySelectorAll('iframe')) { if (element.contentWindow === event.source) { frame = element; break; } }
    if (!frame) return; // not one of our child frames
    if (data.gone) { // the frame's video vanished: the button stays where it was for a few seconds (see place()), then goes
      if (isChild) { try { win.parent.postMessage({ type: 'hypernab:rect', gone: true }, '*'); } catch { /* parent unreachable */ } return; }
      const entry = remote.get(frame); if (entry) entry.at = 0; return;
    }
    const r = data.rect;
    if (!r || ![r.left, r.top, r.width, r.height].every(Number.isFinite)) return;
    const box = frame.getBoundingClientRect();
    const rect = { left: box.left + frame.clientLeft + r.left, top: box.top + frame.clientTop + r.top, width: r.width, height: r.height };
    rect.right = rect.left + rect.width; rect.bottom = rect.top + rect.height;
    try { event.source.postMessage({ type: 'hypernab:rect-ack' }, '*'); } catch { /* child went away */ }
    if (isChild) { try { win.parent.postMessage({ type: 'hypernab:rect', rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }, target: data.target, preview: data.preview === true }, '*'); } catch { /* parent unreachable */ } return; }
    let entry = remote.get(frame);
    if (!entry) { entry = { dismissedHref: '', overlay: null, rect: null, at: 0, target: undefined, preview: false }; remote.set(frame, entry); }
    // Another video of that frame took over: the same button follows it, unless the pointer is on the button (then the old spot stays until it lets go).
    const switching = entry.overlay && entry.target !== undefined && data.target !== entry.target;
    if (switching && entry.overlay.busy()) return;
    entry.preview = data.preview === true;
    if (switching) { entry.target = data.target; entry.rect = rect; entry.at = Date.now(); entry.overlay.retarget(); } else { entry.target = data.target; entry.rect = rect; entry.at = Date.now(); }
    // A preview is shown only while nothing better plays: here, in another frame, or in this frame's own video.
    const local = !isChild && localOverlay && !localAnchor && target ? !previewInfo() : false;
    const better = local || goodElsewhere(entry);
    if (entry.preview && better) { entry.overlay?.retire(); return; }
    if (!entry.preview) { for (const other of remote.values()) if (other !== entry && other.preview) other.overlay?.retire(); if (localOverlay && !localAnchor && previewInfo()) localOverlay.retire(); }
    if (captureOff || (entry.dismissedHref && entry.dismissedHref === href()) || entry.overlay || !document.body) return;
    try {
      entry.overlay = drawOverlay(() => frame.isConnected && Date.now() - entry.at < 1500 ? entry.rect : null, why => { entry.overlay = null; if (why === 'closed') entry.dismissedHref = href(); });
    } catch { /* Overlay is optional. */ }
  }
  win.addEventListener?.('message', onMessage);
  if (isChild) win.addEventListener?.('pointerdown', () => { try { win.parent.postMessage({ type: 'hypernab:outside' }, '*'); } catch { /* parent unreachable */ } }, true);

  // Finding the page's <video> elements costs the page as little as possible, since this runs on every page and in every frame: only
  // what was just added is looked at (a busy page such as a long chat or an endless feed changes many times a second), open shadow roots
  // (many modern players use them) are watched once found, and the few known videos are checked now and then. A whole-page look happens
  // only at the start and, as a safety net for a shadow root opened after its element was placed, every 10 s while the tab is in view.
  const known = new Set(), watchedRoots = new WeakSet();
  let added = [], everything = false;
  const SMALL_BATCH = 400; // more new nodes than this at once: one whole-page look is cheaper than many small ones
  const observer = new MutationObserver(records => {
    if (!everything) for (const record of records) for (const node of record.addedNodes) { if (node.nodeType === 1) added.push(node); }
    if (added.length > SMALL_BATCH) { everything = true; added = []; }
    if (!queued) { queued = true; setTimeout(scan, 250); }
  });
  function watch(root) { if (watchedRoots.has(root)) return; watchedRoots.add(root); try { observer.observe(root, { subtree: true, childList: true }); } catch { /* detached tree */ } }
  function adopt(video) {
    if (videos.has(video)) return;
    videos.add(video); known.add(video);
    for (const event of ['loadedmetadata', 'play', 'emptied', 'resize', 'durationchange']) video.addEventListener(event, () => report(video));
    video.addEventListener('play', () => { if (recentGesture()) userStarted.add(video); }); // started by the visitor, not by the page
    video.addEventListener('playing', () => consider(video, true));
    video.addEventListener('timeupdate', () => consider(video)); // catches players whose size is only known after start
    video.addEventListener('encrypted', () => { drm = true; report(video); });
    // New media in the same player (a single-page site switched videos): the background learns WHEN, so what the page loaded for the
    // previous video is not offered for this one. A changed source address, or a clearly different length without a quality-style
    // reload in between. Small looping previews do not count.
    const played = { src: video.currentSrc || '', duration: Number.isFinite(video.duration) ? video.duration : 0 };
    const restarted = () => { const info = describeSafe(video); if (!(info && Pick.isPreview(info))) report(video, true); };
    video.addEventListener('loadstart', () => { const src = video.currentSrc || ''; const changed = Boolean(played.src) && Boolean(src) && src !== played.src; if (src) played.src = src; if (changed) { played.duration = 0; restarted(); } });
    video.addEventListener('emptied', () => { played.duration = 0; });
    video.addEventListener('durationchange', () => {
      const length = Number.isFinite(video.duration) ? video.duration : 0, before = played.duration;
      if (length > 0) played.duration = length;
      if (before > 0 && length > 0 && Math.abs(length - before) > Math.max(1, before * 0.1)) restarted();
    });
    report(video);
  }
  // Every <video> in this element or tree, including those in open shadow roots inside it; the shadow roots found are watched from now on.
  function look(root, depth = 0) {
    try {
      if (root.localName === 'video') adopt(root);
      if (root.shadowRoot) { watch(root.shadowRoot); look(root.shadowRoot, depth + 1); }
      for (const video of root.querySelectorAll('video')) adopt(video);
      if (depth < 6) for (const element of root.querySelectorAll('*')) if (element.shadowRoot) { watch(element.shadowRoot); look(element.shadowRoot, depth + 1); }
    } catch { /* detached or restricted tree */ }
  }
  const isPlaying = video => !video.paused && !video.ended && video.readyState >= 2;
  // The known videos only: gone ones are dropped; one already playing gets its button (autoplay, or started before this script came:
  // no 'playing' event will ever come again); the background hears which one plays.
  function check() {
    let playing = null, first = null;
    for (const video of known) {
      if (!video.isConnected) { known.delete(video); continue; }
      first ??= video;
      if (isPlaying(video)) playing ??= video;
    }
    consider(null, true);
    const video = (target && isPlaying(target) && target.isConnected ? target : null) ?? playing ?? first;
    if (video) report(video);
  }
  function scan() {
    queued = false;
    const nodes = added; added = [];
    if (everything) { everything = false; look(document); }
    else for (const node of nodes) if (node.isConnected) look(node);
    check();
  }
  let lastWhole = 0;
  function whole() { lastWhole = Date.now(); look(document); check(); }
  observer.observe(document.documentElement, { subtree: true, childList: true });
  setInterval(() => {
    if (document.hidden) return;
    if (Date.now() - lastWhole >= 10000) whole(); else check();
  }, 2000);
  // ---- Subtitles of this frame's players. Read ONLY when the user has asked for a download (the background asks), never passively.
  // The browser already decoded every track the player loaded (any site, any format, even blob/obfuscated sources), so the text
  // comes from the player's own TextTrack cues. A track that was off is switched to "hidden" for a moment (nothing becomes visible)
  // and put back exactly as it was. Tracks the page may not read are passed on as their address instead.
  const cueClock = seconds => { const t = Math.max(0, Math.round(seconds * 1000)); return `${String(Math.floor(t / 3600000)).padStart(2, '0')}:${String(Math.floor(t / 60000) % 60).padStart(2, '0')}:${String(Math.floor(t / 1000) % 60).padStart(2, '0')}.${String(t % 1000).padStart(3, '0')}`; };
  const cuesToVtt = cues => {
    let out = 'WEBVTT\n\n';
    for (const cue of cues) {
      const text = String(cue.text ?? '').replace(/-->/g, '->').trim();
      if (text && Number.isFinite(cue.startTime) && Number.isFinite(cue.endTime) && cue.endTime > cue.startTime) out += `${cueClock(cue.startTime)} --> ${cueClock(cue.endTime)}\n${text}\n\n`;
      if (out.length > 1500000) return '';
    }
    return out;
  };
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function collectSubtitles(serial) {
    whole(); // the user asked for a download: a fresh look at the whole page
    const found = [...known].filter(video => video.isConnected); if (!found.length) return;
    const tracks = [], urls = [], seenUrl = new Set();
    for (const video of found) {
      for (const element of video.querySelectorAll?.('track') || []) {
        const src = element.src;
        if (/^https?:/i.test(src) && src.length <= 600 && !seenUrl.has(src) && urls.length < 12) { seenUrl.add(src); urls.push({ url: src, lang: String(element.srclang || '').slice(0, 20), label: String(element.label || '').slice(0, 60), default: element.default === true }); }
      }
      for (const track of Array.from(video.textTracks || [])) {
        if (!['subtitles', 'captions'].includes(track.kind) || tracks.length >= 12) continue;
        const original = track.mode;
        try {
          if (original === 'disabled') track.mode = 'hidden';
          for (let waited = 0; !(track.cues && track.cues.length) && waited < 1500; waited += 100) await sleep(100);
          const vtt = track.cues && track.cues.length ? cuesToVtt(Array.from(track.cues)) : '';
          if (vtt.length > 20) tracks.push({ lang: String(track.language || '').slice(0, 20), label: String(track.label || '').slice(0, 60), default: original === 'showing', vtt });
        } catch { /* a track the page may not read: its address (if any) was sent above */ }
        finally { try { if (track.mode !== original) track.mode = original; } catch { /* player removed it */ } }
      }
    }
    try { await Promise.resolve(api.runtime.sendMessage({ type: 'hypernab:subtitles', serial, tracks, urls })); } catch { /* extension reloaded */ }
  }
  // The background saw something new on this tab (a stream, a file, another address): redo the look-up of every open overlay.
  api.runtime?.onMessage?.addListener?.(message => {
    if (message?.type === 'hypernab:refresh') for (const refresh of refreshers) refresh();
    if (message?.type === 'hypernab:collect-subtitles' && Number.isFinite(message.serial)) void collectSubtitles(message.serial);
    if (message?.type === 'hypernab:show-panel') showPanelFromMenu();
    return false;
  });
  // The toolbar menu's "Inspect this page": the top window opens the panel of the video it knows, or anchors one at the top right.
  function showPanelFromMenu() {
    if (isChild || captureOff || !document.body) return;
    dismissedHref = ''; // the visitor asks for it: an earlier X does not count
    let overlay = (localOverlay && !localAnchor ? localOverlay : null) || [...remote.values()].map(entry => entry.overlay).find(Boolean);
    if (!overlay) {
      whole(); // the user asked: a fresh look at the whole page
      overlay = localOverlay && !localAnchor ? localOverlay : null;
      if (!overlay) {
        const live = [...known].filter(item => item.isConnected && item.getBoundingClientRect), video = live.find(isPlaying) ?? live[0];
        if (video) { target = video; targetSerial++; showLocal(); overlay = localOverlay; }
        else if (localOverlay) overlay = localOverlay;
        else {
          const anchor = () => { const w = win.innerWidth || 1200; return { left: w - 340, top: 90, width: 320, height: 180, right: w - 20, bottom: 270 }; };
          try { localAnchor = true; localOverlay = overlay = drawOverlay(anchor, why => { localOverlay = null; localAnchor = false; if (why === 'closed') dismissedHref = href(); }); } catch { localAnchor = false; return; }
        }
      }
    }
    overlay?.open?.();
  }
  try {
    Promise.resolve(api.storage?.local?.get?.('captureEnabled')).then(stored => { captureOff = stored?.captureEnabled === false; if (captureOff) for (const remove of [...removers]) remove(); }).catch(() => {});
    api.storage?.onChanged?.addListener?.((changes, area) => {
      if (area !== 'local' || !changes.captureEnabled) return;
      captureOff = changes.captureEnabled.newValue === false;
      if (captureOff) for (const remove of [...removers]) remove(); else whole();
    });
  } catch { /* storage is optional for the content script */ }
  // Single-page sites change the address without reloading.
  let seenHref = String(win.location?.href || '');
  setInterval(() => { const now = String(win.location?.href || ''); if (now !== seenHref) { seenHref = now; for (const refresh of refreshers) refresh(); } }, 1000);
  whole();
})();
