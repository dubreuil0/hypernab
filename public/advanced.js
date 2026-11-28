import { upgradeSelects } from './select-upgrade.js';
import { setupExtension } from './extension-setup.js';
import { setupSettingsSearch } from './settings-search.js';
import { parseSpeed, showSpeed, pickUnit, stepSpeed, MAX_KIB } from './speed-limit.js';
export function setupAdvanced(api, refreshStatus) {
  const $ = id => document.getElementById(id), desktop = globalThis.hypernabDesktop;
  let loaded = false;
  for (const node of document.querySelectorAll('.setting-control select, .setting-control input')) {
    const title = node.closest('.setting')?.querySelector('strong')?.textContent;
    if (title && !node.hasAttribute('aria-label')) node.setAttribute('aria-label', title);
  }
  const post = (route, body) => api(route, { method: 'POST', body: JSON.stringify(body) });
  const show = (text, error = false) => { $('settings-saved').textContent = text; $('settings-saved').className = error ? 'saved error' : 'saved'; };
  const run = fn => async () => { try { await fn(); await refreshStatus(); show(T.t('app.saved')); } catch (error) { show(error.message, true); } };
  const save = async body => { await post('/api/settings', body); if (desktop) await desktop.action('settings-changed'); };
  $('open-settings').onclick = () => { $('view-downloads').hidden = true; $('view-history').hidden = true; $('open-history').setAttribute('aria-pressed', 'false'); $('view-settings').hidden = false; $('tabs').hidden = true; $('open-settings').setAttribute('aria-pressed', 'true'); };
  $('close-settings').onclick = () => { $('view-downloads').hidden = false; $('view-settings').hidden = true; $('tabs').hidden = false; $('open-settings').setAttribute('aria-pressed', 'false'); };
  for (let n = 1; n <= 16; n++) $('set-maxConnections').add(new Option(String(n), String(n)));
  const keys = ['interfaceLanguage', 'appearance', 'textSize', 'theme', 'accent', 'subtitleMode', 'smartNames', 'sortByType', 'watchClipboard', 'folderLayout', 'maxQuality', 'preferCompatible', 'maxConnections', 'autoRetries', 'deepVerifyDefault', 'notifyOnFinish', 'closeToTray', 'startMinimized', 'checkUpdatesOnStart'];
  for (const key of keys) {
    const node = $(`set-${key}`);
    node.onchange = run(async () => {
      await save({ [key]: node.type === 'checkbox' ? node.checked : ['interfaceLanguage', 'appearance', 'textSize', 'theme', 'accent', 'subtitleMode', 'folderLayout'].includes(key) || node.value === 'best' ? node.value : Number(node.value) });
      if (key === 'deepVerifyDefault') $('deep-verify').checked = node.checked;
    });
  }
  // Language preferences (shared design-system list with a search box; texts come from translation keys).
  const DS = globalThis.HypernabDS, T = globalThis.HypernabText, languageSelects = {};
  if (DS && T) {
    const ui = T.language(), system = ui; // "automatic" = the interface language
    const rows = [
      ['subtitleLanguage', 'lang.subtitle', [{ value: 'auto', label: T.t('lang.auto', { name: DS.languageInfo(system, ui).name }) }, { value: 'off', label: T.t('lang.off') }]],
      ['audioLanguage', 'lang.audio', [{ value: 'player', label: T.t('lang.player') }, { value: 'original', label: T.t('lang.original') }]],
    ];
    const container = [{ value: 'keep', label: T.t('sub.container.keep') }, { value: 'mkv', label: T.t('sub.container.mkv') }];
    for (const [key, prefix, first, plain] of [...rows.map(row => [...row, false]), ['subtitleContainer', 'sub.container', container, true]]) {
      const row = document.createElement('div'); row.className = 'setting';
      const copy = document.createElement('div'), title = document.createElement('strong'), hint = document.createElement('p'), control = document.createElement('div');
      title.textContent = T.t(`${prefix}.title`); hint.className = 'hint'; hint.textContent = T.t(`${prefix}.hint`); control.className = 'setting-control';
      const select = DS.select(document, plain
        ? { options: first, value: first[0].value, label: title.textContent, onChange: value => run(() => save({ [key]: value }))() }
        : { options: DS.languageOptions(DS.LANGUAGE_CODES, ui, first), value: first[0].value, label: title.textContent, search: true, searchLabel: T.t('lang.search'), emptyText: T.t('lang.empty'),
          onChange: value => run(() => save({ [key]: value }))() });
      languageSelects[key] = select; copy.append(title, hint); control.append(select.el); row.append(copy, control); $('language-settings').append(row);
    }
  }
  // ---- Speed limit: a number, - / + and a unit. Saved on Enter, when the box loses focus, on - / + and when the unit is the only thing that changes
  // the display. An invalid number goes back to the saved one. The setting itself stays speedLimitKiB.
  const speed = { kib: -1, unit: 'mb', saving: false }, speedBox = $('speed-limit-value');
  const paintSpeed = () => {
    speedBox.value = showSpeed(Math.max(0, speed.kib), speed.unit); $('speed-limit-unit').value = speed.unit;
    $('speed-limit-down').disabled = speed.kib <= 0; $('speed-limit-up').disabled = speed.kib >= MAX_KIB;
  };
  const commitSpeed = async kib => {
    if (kib === null || kib === speed.kib) { paintSpeed(); return; } // not a number (or nothing new): back to the saved one
    speed.kib = kib; paintSpeed(); speed.saving = true;
    try { await run(() => save({ speedLimitKiB: kib }))(); } finally { speed.saving = false; }
  };
  speedBox.addEventListener('change', () => commitSpeed(parseSpeed(speedBox.value, speed.unit)));
  speedBox.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); commitSpeed(parseSpeed(speedBox.value, speed.unit)); }
    else if (event.key === 'Escape') { event.stopPropagation(); paintSpeed(); }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); commitSpeed(stepSpeed(parseSpeed(speedBox.value, speed.unit) ?? speed.kib, speed.unit, event.key === 'ArrowUp' ? 1 : -1)); }
  });
  $('speed-limit-down').onclick = () => commitSpeed(stepSpeed(Math.max(0, speed.kib), speed.unit, -1));
  $('speed-limit-up').onclick = () => commitSpeed(stepSpeed(Math.max(0, speed.kib), speed.unit, 1));
  $('speed-limit-unit').addEventListener('change', () => { speed.unit = $('speed-limit-unit').value === 'kb' ? 'kb' : 'mb'; paintSpeed(); });

  // ---- Schedule: an on / off switch and the design system's date + time field. Nothing to press: a valid time is saved when you leave the field
  // or press Enter (a time in the past or an empty / impossible one is refused with a message), the switch turns the schedule on and off.
  let scheduleField = null, scheduleAt = null;
  const scheduleNote = text => { $('schedule-note').textContent = text || ''; $('schedule-note').hidden = !text; };
  const nextHour = () => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return d.getTime(); };
  const saveSchedule = async at => {
    try { await post('/api/automation', { schedule: at === null ? null : { at } }); scheduleAt = at; scheduleNote(''); await refreshStatus(); show(T.t('app.saved')); }
    catch (error) { $('schedule-on').checked = scheduleAt !== null; scheduleNote(error.message); show(error.message, true); }
  };
  if (DS?.datetime && T) {
    const labels = { day: T.t('app.dt.day'), month: T.t('app.dt.month'), year: T.t('app.dt.year'), hour: T.t('app.dt.hour'), minute: T.t('app.dt.minute'), dayPeriod: T.t('app.dt.period') };
    scheduleField = DS.datetime(document, {
      locale: T.language(), label: $('schedule-row').querySelector('strong').textContent, labels,
      onChange: at => { scheduleNote(''); if ($('schedule-on').checked) { if (at === null) $('schedule-on').checked = false; void saveSchedule(at); } },
      onReject: reason => { const text = T.t(reason === 'past' ? 'app.err.futureTime' : 'app.err.dateInvalid'); scheduleNote(text); show(text, true); },
    });
    $('schedule-at').append(scheduleField.el);
    $('schedule-on').onchange = () => {
      scheduleNote('');
      if (!$('schedule-on').checked) { void saveSchedule(null); return; }
      let at = scheduleField.getValue();
      if (!(at > Date.now())) { at = nextHour(); scheduleField.setValue(at); }
      void saveSchedule(at);
    };
  }
  // When downloads finish: saved when chosen. Shutting down or sleeping asks first (the 60-second window to cancel stays as it was).
  let armedPower = '';
  const confirmPower = action => new Promise(resolve => {
    const dialog = $('power-confirm'), done = value => { dialog.removeEventListener('close', onClose); $('power-confirm-accept').onclick = $('power-confirm-cancel').onclick = null; if (dialog.open) dialog.close(); resolve(value); }, onClose = () => done(false);
    $('power-confirm-title').textContent = T.t(`app.power.confirm.title.${action}`); $('power-confirm-text').textContent = T.t('app.power.confirm.text');
    dialog.addEventListener('close', onClose); $('power-confirm-accept').onclick = () => done(true); $('power-confirm-cancel').onclick = () => done(false);
    dialog.showModal(); $('power-confirm-cancel').focus();
  });
  $('power-action').onchange = async () => {
    const action = $('power-action').value;
    if (action && !(await confirmPower(action))) { $('power-action').value = armedPower; return; }
    try { await post('/api/automation', { power: action || null }); armedPower = action; await refreshStatus(); show(T.t('app.saved')); }
    catch (error) { $('power-action').value = armedPower; show(error.message, true); }
  };
  $('cancel-power').onclick = run(() => post('/api/automation', { power: null }));
  $('dir-change').onclick = run(async () => { const directory = desktop ? await desktop.action('pick-folder') : $('dir-input').value.trim(); if (directory) await save({ downloadDirectory: directory }); });
  $('dir-reset').onclick = run(() => save({ downloadDirectory: null }));
  $('dir-current').hidden = !desktop; // the app shows the folder as text; in a plain browser the box itself is the field
  if (desktop) {
    for (const id of ['s-desktop', 'nav-desktop', 's-updates', 'nav-updates', 'desktop-settings', 'open-downloads']) $(id).hidden = false;
    $('dir-edit').hidden = true;
    desktop.settings().then(info => { $('desktop-startup').checked = info.startup; $('desktop-startup').disabled = !info.packaged; $('app-version').textContent = info.version; if (!updateChecked) showUpdate(T.t('app.updates.version', { version: info.version })); }).catch(error => show(error.message, true));
    // Settings → Updates: "Check now" shows the outcome inline (no box); a newer version still asks before it downloads anything.
    let updateChecked = false;
    const showUpdate = (text, error = false) => { $('update-result').textContent = text; $('update-result').classList.toggle('error', error); };
    $('set-checkUpdatesOnStart').setAttribute('aria-label', T.t('app.updates.atStart'));
    $('check-update').onclick = async () => {
      const button = $('check-update'); button.disabled = true; updateChecked = true; showUpdate(T.t('app.updates.checking'));
      try {
        const r = await desktop.action('check-update'), version = r.latest || r.version;
        const keys = { current: 'app.updates.current', available: 'app.updates.available', downloading: 'app.updates.downloading', ready: 'app.updates.ready', busy: 'app.updates.busy', unavailable: 'app.updates.unavailable' };
        showUpdate(T.t(keys[r.state] || 'app.updates.failed', { version }), !keys[r.state]);
      } catch { showUpdate(T.t('app.updates.failed'), true); }
      finally { button.disabled = false; }
    };
    $('desktop-startup').onchange = run(() => desktop.action('startup', $('desktop-startup').checked));
    for (const [id, action] of [['open-downloads', 'downloads'], ['repair-native', 'native']]) $(id).onclick = run(() => desktop.action(action));
  }
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = globalThis.HypernabText.t(node.dataset.t);
  // Every setting shows its explanation under the name. A long one shows two lines and keeps a small "i" button that opens the rest.
  const LONG_HINT = 150;
  for (const row of document.querySelectorAll('#view-settings .setting')) {
    const copy = row.firstElementChild, title = copy?.querySelector('strong'), hint = copy?.querySelector('.hint');
    if (!hint || !title || row.querySelector('.help') || hint.textContent.length <= LONG_HINT) continue;
    const button = document.createElement('button'), icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    button.type = 'button'; button.className = 'btn icon-only ghost sm help'; button.setAttribute('aria-expanded', 'false');
    button.title = button.ariaLabel = `${T.t('app.help')}: ${title.textContent}`;
    icon.setAttribute('class', 'ic sm'); use.setAttribute('href', '#i-info'); icon.append(use); button.append(icon);
    button.onclick = () => { const open = row.classList.toggle('hint-open'); button.setAttribute('aria-expanded', String(open)); };
    row.classList.add('has-help'); title.after(button);
  }  // "Reset to defaults" beside a section heading: the preferences of that section go back to the values the app starts with.
  // Downloads, history and files are never touched; the page asks first.
  const SECTION_KEYS = {
    general: ['interfaceLanguage', 'appearance', 'theme', 'accent', 'textSize'],
    download: ['downloadDirectory', 'maxQuality', 'preferCompatible', 'speedLimitKiB', 'maxConnections', 'autoRetries', 'smartNames', 'sortByType', 'folderLayout', 'deepVerifyDefault'],
    subtitles: ['subtitleMode', 'subtitleLanguage', 'audioLanguage', 'subtitleContainer'],
    desktop: ['closeToTray', 'startMinimized', 'watchClipboard', 'notifyOnFinish'],
    updates: ['checkUpdatesOnStart']
  };
  let resetting = null;
  for (const button of document.querySelectorAll('[data-reset]')) {
    button.onclick = () => {
      resetting = button.dataset.reset;
      $('reset-confirm-title').textContent = T.t('app.reset.title', { section: button.closest('.group').querySelector('h2').textContent });
      $('reset-confirm-text').textContent = T.t('app.reset.text');
      $('reset-confirm').showModal(); $('reset-confirm-cancel').focus();
    };
  }
  $('reset-confirm-cancel').onclick = () => { resetting = null; $('reset-confirm').close(); };
  $('reset-confirm-accept').onclick = async () => {
    const section = resetting; resetting = null; $('reset-confirm').close();
    if (!SECTION_KEYS[section]) return;
    try {
      const { defaults } = await api('/api/settings'), body = {};
      for (const key of SECTION_KEYS[section]) body[key] = defaults[key];
      await save(body);
      if (section === 'desktop' && desktop) { await desktop.action('startup', false); $('desktop-startup').checked = false; }
      await refreshStatus(); show(T.t('app.reset.done'));
    } catch (error) { show(error.message, true); }
  };
  const extension = setupExtension({ api, save, show });
  upgradeSelects(); // every drop-down of the app window becomes the design system's list
  setupSettingsSearch({ input: $('settings-search'), view: $('view-settings'), nav: document.querySelector('.settings-nav'), empty: $('settings-empty'), locale: () => T.language() });
  // The section being read is marked in the side list while you scroll (the page or the Settings pane, whichever scrolls).
  const navLinks = [...document.querySelectorAll('.settings-nav a')];
  const mark = id => { for (const link of navLinks) { const on = link.getAttribute('href') === `#${id}`; link.classList.toggle('active', on); if (on) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current'); } };
  let markQueued = false;
  const updateMark = () => {
    markQueued = false;
    const pane = $('view-settings');
    if (pane.hidden) return;
    const sections = [...document.querySelectorAll('.settings-body > .group')].filter(s => !s.hidden && !s.hasAttribute('data-filtered'));
    if (!sections.length) return;
    const line = Math.max(pane.getBoundingClientRect().top, 0) + 90;
    const paneScrolls = pane.scrollHeight > pane.clientHeight + 2, scrolled = paneScrolls ? pane.scrollTop : window.scrollY;
    const atEnd = scrolled > 0 && (paneScrolls ? pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2 : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2);
    let current = sections[0];
    for (const section of sections) if (section.getBoundingClientRect().top <= line) current = section;
    mark((atEnd ? sections[sections.length - 1] : current).id);
  };
  const queueMark = () => { if (!markQueued) { markQueued = true; requestAnimationFrame(updateMark); } };
  document.addEventListener('scroll', queueMark, true); window.addEventListener('resize', queueMark);
  $('settings-search').addEventListener('input', queueMark);
  for (const link of navLinks) link.addEventListener('click', () => mark(link.getAttribute('href').slice(1)));
  new MutationObserver(queueMark).observe($('view-settings'), { attributes: true, attributeFilter: ['hidden'] });
  queueMark();
  async function poll() {
    const [info, settings] = await Promise.all([api('/api/automation'), api('/api/settings')]);
    globalThis.HypernabAppearance?.apply(settings);
    globalThis.HypernabText?.switchTo?.(settings.interfaceLanguageResolved); // the app's language changed (here or by the engine's own default): reload once
    globalThis.HypernabLayoutSync?.(settings.listLayout);
    void extension.welcome(settings); // a new install sees the "add the browser extension" window once
    for (const key of keys) { const node = $(`set-${key}`); if (document.activeElement === node) continue; if (node.type === 'checkbox') node.checked = settings[key]; else node.value = String(settings[key]); }
    for (const [key, select] of Object.entries(languageSelects)) if (settings[key] && select.getValue() !== settings[key]) select.setValue(settings[key]);
    if (!loaded) { $('deep-verify').checked = settings.deepVerifyDefault; loaded = true; }
    if (scheduleField) {
      scheduleAt = info.schedule?.at ?? null;
      if (document.activeElement !== $('schedule-on')) $('schedule-on').checked = scheduleAt !== null;
      if (scheduleAt !== null && !scheduleField.el.contains(document.activeElement) && scheduleField.getValue() !== scheduleAt) scheduleField.setValue(scheduleAt);
    }
    armedPower = info.power?.action || '';
    if (!$('power-confirm').open) $('power-action').value = armedPower;
    const parts = [];
    if (info.schedule) parts.push(T.t('app.schedule.status', { date: new Date(info.schedule.at).toLocaleString(T.language()) }));
    if (info.power) parts.push(info.power.deadline ? T.t(`app.power.countdown.${info.power.action === 'shutdown' ? 'shutdown' : 'sleep'}`, { s: Math.max(0, Math.ceil((info.power.deadline - Date.now()) / 1000)) }) : T.t('app.power.armed'));
    if (info.error) parts.push(info.error);
    $('automation-status').textContent = parts.join(' '); $('automation-bar').hidden = !parts.length; $('cancel-power').hidden = !info.power;
  }
  return { poll, render(queue) {
    if (speed.saving || document.activeElement === speedBox || queue.speedLimitKiB === speed.kib) return;
    speed.unit = queue.speedLimitKiB === 0 && speed.kib >= 0 ? speed.unit : pickUnit(queue.speedLimitKiB); // a limit set elsewhere shows in the unit that reads best
    speed.kib = queue.speedLimitKiB; paintSpeed();
  } };
}
