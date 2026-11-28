import { setupQueueLimit } from './queue-limit.js';
(() => {
  const T = (key, vars) => globalThis.HypernabText.t(key, vars), TN = (key, count, vars) => globalThis.HypernabText.tn(key, count, vars), bridge = globalThis.hypernabTray, $ = id => document.getElementById(id);
  const labels = { running: T('app.tray.running'), queued: T('app.tray.queued'), paused: T('app.tray.paused'), interrupted: T('app.tray.interrupted') };
  let latest = { connected: false }, busy = false, painted = '', preferences = { theme: 'dark' };
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  const appearance = value => {
    preferences = value;
    const root = document.documentElement;
    root.dataset.scheme = value.theme === 'system' ? systemDark.matches ? 'dark' : 'light' : value.theme;
    root.dataset.accent = value.accent; root.dataset.textSize = value.textSize;
  };
  systemDark.addEventListener('change', () => { if (preferences.theme === 'system') appearance(preferences); });
  const rate = bytes => {
    if (!Number.isFinite(bytes) || bytes <= 0) return T('app.speedPer', { size: '0 B' });
    const power = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
    return T('app.speedPer', { size: `${(bytes / 1024 ** power).toLocaleString(globalThis.HypernabText.language(), { maximumFractionDigits: power ? 1 : 0 })} ${['B', 'KB', 'MB', 'GB'][power]}` });
  };
  const message = (text, error = false) => { $('tray-status').textContent = text; $('tray-status').className = error ? 'error' : 'hint'; };
  // "At the same time": the same model as the main window (queue-limit.js); the change goes through the panel's own bridge to the engine.
  const limit = setupQueueLimit({
    send: async body => {
      if (!bridge) return;
      try { await bridge.command('queue-limit', body); } catch { message(T('app.tray.failed'), true); }
    },
  });
  const limitControls = enabled => {
    $('queue-limit-on').disabled = $('queue-limit-count').disabled = !enabled;
    if (!enabled) $('queue-limit-down').disabled = $('queue-limit-up').disabled = true; else limit.render(latest.queue);
  };
  function controls() {
    $('tray-pause').disabled = busy || !latest.connected || !latest.canPause;
    $('tray-resume').disabled = busy || !latest.connected || !latest.canResume;
    $('tray-refresh').disabled = busy || !bridge;
    for (const button of $('tray-rows').querySelectorAll('button')) button.disabled = busy || !latest.connected;
    limitControls(Boolean(bridge) && latest.connected && Boolean(latest.queue));
  }
  async function command(action, id) {
    if (!bridge || (busy && !['open', 'close'].includes(action))) return;
    busy = true; controls();
    try {
      const result = await bridge.command(action, id);
      if (!['open', 'close', 'refresh'].includes(action)) message(result.changed ? TN('app.tray.applied', result.changed) : T('app.tray.nothing'));
    } catch { message(T('app.tray.failed'), true); }
    finally { busy = false; controls(); }
  }
  const part = (tag, className, text) => { const node = document.createElement(tag); node.className = className; if (text !== undefined) node.textContent = text; return node; };
  // One line per download: name, thin bar with the percentage, speed (or the state), and the pause / resume button.
  function row(job) {
    const node = part('article', 'tray-row'); node.dataset.status = job.status;
    const title = part('strong', 'tray-name', job.title); title.title = job.title;
    const progress = part('div', 'tray-prog');
    if (Number.isFinite(job.percent)) {
      const bar = part('div', 'tray-bar'), fill = document.createElement('i'); fill.style.width = `${job.percent}%`; bar.append(fill);
      bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); bar.setAttribute('aria-valuenow', String(job.percent)); bar.setAttribute('aria-label', job.title);
      progress.append(bar, part('span', 'tray-pct', `${job.percent}%`));
    }
    const state = part('span', 'tray-state', job.status === 'running' ? rate(job.speed) : labels[job.status]); state.title = labels[job.status];
    node.append(title, progress, state);
    if (job.canPause || job.canResume) {
      const action = job.canPause ? 'pause' : 'resume', label = job.canPause ? T('app.pause') : T('app.resume');
      const button = part('button', 'btn icon-only ghost'); button.title = label; button.setAttribute('aria-label', `${label}: ${job.title}`); button.dataset.trayJob = job.id;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS(svg.namespaceURI, 'use'); use.setAttribute('href', job.canPause ? '#i-pause' : '#i-play'); svg.append(use); button.append(svg);
      button.onclick = () => { void command(action, job.id); }; node.append(button);
    }
    return node;
  }
  function paint(state) {
    latest = state;
    if (state.appearance) appearance(state.appearance);
    if (!state.connected) {
      painted = ''; $('tray-speed').textContent = '—'; $('tray-counts').textContent = T('app.tray.noConnection');
      $('tray-rows').replaceChildren(); $('tray-extra').textContent = '';
      message(T('app.tray.noStatus'), true); controls(); return;
    }
    const key = JSON.stringify(state);
    if (key === painted) { controls(); return; }
    const recovered = !painted; painted = key;
    const focus = document.activeElement?.dataset.trayJob;
    $('tray-speed').textContent = rate(state.speed);
    $('tray-counts').textContent = T('app.tray.counts', { active: state.active, queued: state.queued, paused: state.paused });
    $('tray-extra').textContent = state.more ? TN('app.tray.more', state.more) : '';
    const rows = state.rows.map(row);
    if (!rows.length) { const empty = document.createElement('p'); empty.className = 'hint'; empty.textContent = T('app.tray.none'); rows.push(empty); }
    $('tray-rows').replaceChildren(...rows); controls();
    if (focus) [...$('tray-rows').querySelectorAll('button')].find(button => button.dataset.trayJob === focus)?.focus({ preventScroll: true });
    if (recovered) message(T('app.tray.fresh'));
  }
  for (const [id, action] of [['tray-pause', 'pause-all'], ['tray-resume', 'resume-all'], ['tray-open', 'open'], ['tray-close', 'close'], ['tray-refresh', 'refresh']]) $(id).onclick = () => { void command(action); };
  document.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); void command('close'); } });
  if (bridge) bridge.subscribe(paint);
  else { paint({ connected: false }); $('tray-open').disabled = $('tray-close').disabled = true; }
})();
