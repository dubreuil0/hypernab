// The error report window. One "Report" button appears wherever an error is shown (a failed or retrying download, a failed quality look-up,
// added links, a browser hand-over); every one opens this same window. The text is made by the engine from the record written when the error
// happened (instant, no network) and shown first; the live connection test (at most 4 s) is added to it when it is ready. Nothing is sent or
// saved by itself: the user copies the text or saves it as a file.

const pad = n => String(n).padStart(2, '0');
export const reportFileName = (now = new Date()) => `hypernab-rapor-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.txt`;

// A download row shows the button when it failed or stopped, or while it is still running but already had to retry (so a stuck one can be reported).
const RETRY_EVENTS = new Set(['hls-retry', 'automatic-retry', 'probe-retry', 'source-refresh', 'connection-limit']);
export const reportable = job => ['failed', 'cancelled', 'interrupted'].includes(job.status)
  || (['running', 'queued', 'paused'].includes(job.status) && (job.recovery || []).some(item => RETRY_EVENTS.has(item.event)));

export function setupReport({ api, T, el, icon }) {
  const $ = id => document.getElementById(id);
  const dialog = $('report-dialog'), text = $('report-text'), status = $('report-status'), copy = $('report-copy'), save = $('report-save');
  const picker = $('report-picker'), select = $('report-attempt'), label = node => node.querySelector('span');
  let session = 0, resting = '', restingError = false, timer = null;
  const say = (value, error = false) => { clearTimeout(timer); resting = value; restingError = error; status.textContent = value; status.classList.toggle('error', error); };
  const flash = value => { clearTimeout(timer); status.textContent = value; status.classList.remove('error'); timer = setTimeout(() => { status.textContent = resting; status.classList.toggle('error', restingError); }, 1500); };

  async function start(ref) {
    const mine = ++session;
    text.value = ''; label(copy).textContent = T('rep.copy'); copy.disabled = save.disabled = true; say('');
    try {
      const made = await api('/api/report', { method: 'POST', body: JSON.stringify(ref) });
      if (mine !== session) return;
      text.value = made.text; copy.disabled = save.disabled = false; say(T('rep.testing'));
    } catch (error) { if (mine === session) say(`${T('rep.err.load')} ${error.message}`, true); return; }
    // The connection test starts at the same moment and is added when it answers (the engine ends it after 4 s at the latest).
    api('/api/report/probe', { method: 'POST', body: JSON.stringify(ref), signal: AbortSignal.timeout(8000) }).then(probe => {
      if (mine !== session) return;
      text.value = `${text.value.replace(/\s+$/, '')}\n\n${String(probe.text).replace(/\r\n/g, '\n')}\n`;
      label(copy).textContent = T('rep.copy.test'); say(T('rep.test.done'));
    }, () => { if (mine === session) say(T('rep.test.failed'), true); });
  }

  function open(ref, attempts = null) {
    picker.hidden = !attempts;
    if (attempts) {
      select.replaceChildren(...attempts.map(item => {
        const option = document.createElement('option'); option.value = item.id; option.textContent = `${T(`rep.kind.${item.kind === 'sniff' ? 'inspect' : item.kind}`)} · ${item.host || '?'} · ${new Date(item.at).toLocaleTimeString()}`; return option;
      }));
    }
    if (!dialog.open) dialog.showModal();
    copy.focus();
    return ref ? start(ref) : (text.value = '', copy.disabled = save.disabled = true, say(T('rep.attempts.none')));
  }

  copy.addEventListener('click', async () => {
    const started = performance.now(), value = text.value.replace(/\n/g, '\r\n');
    try { await navigator.clipboard.writeText(value); }
    catch { text.focus(); text.select(); document.execCommand?.('copy'); text.setSelectionRange(0, 0); } // an older or stricter engine: the selection copy
    copy.dataset.copyMs = String(Math.round(performance.now() - started)); // read by the window checks: the copy itself must be instant
    flash(T('rep.copied'));
  });
  save.addEventListener('click', async () => {
    const body = text.value.replace(/\n/g, '\r\n'), name = reportFileName();
    save.disabled = true;
    try {
      if (globalThis.hypernabDesktop) { // the system's save dialog opens in the app; the folder and name are the user's choice
        const result = await globalThis.hypernabDesktop.action('save-report', { text: body, name });
        if (result?.failed) throw new Error(result.failed);
        if (result?.saved) flash(T('rep.saved'));
      } else { // the same window opened in a browser: an ordinary download of the text
        const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' })); link.download = name;
        document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 4000); flash(T('rep.saved'));
      }
    } catch (error) { say(T('rep.save.failed', { reason: error.message }), true); }
    finally { save.disabled = false; }
  });
  $('report-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { session++; });
  select.addEventListener('change', () => void start({ attemptId: select.value }));

  return {
    // The one button used everywhere. `ref` is { jobId } or { attemptId }.
    button(ref, className = 'btn sm') {
      const button = el('button', className); button.type = 'button'; button.title = T('rep.button.title');
      button.append(icon('report'), el('span', '', T('rep.button'))); button.dataset.reportButton = ref.jobId || ref.attemptId;
      button.addEventListener('click', () => void open(ref));
      return button;
    },
    // Settings: the last failed attempts that never became a download.
    async openAttempts() {
      let list = []; try { list = await api('/api/attempts'); } catch { /* the window shows "none" */ }
      return open(list.length ? { attemptId: list[0].id } : null, list.length ? list : null);
    },
    open
  };
}
