// "At the same time": how many downloads run together. One model for the main window and the tray panel (same markup ids, same settings:
// queueLimit 'all' | n and queueLimitCount). A box (on = at most that many, off = all of them) and a number 1-20 that is remembered while the box is
// off. The number is sent when it is confirmed (Enter, leaving the field, the - and + buttons), never per keystroke; a value that is not 1-20 goes back.
export const LIMIT_MIN = 1, LIMIT_MAX = 20;

/** The number a text means (1-20, digits only), or NaN. */
export function parseCount(text) {
  const clean = String(text ?? '').trim();
  const n = /^\d{1,2}$/.test(clean) ? Number(clean) : NaN;
  return n >= LIMIT_MIN && n <= LIMIT_MAX ? n : NaN;
}

/** What the engine reported (settings.queue) as { on, count }; `count` keeps the last known number when the engine did not say. */
export function limitView(queue, previous = 6) {
  const on = queue?.limit !== 'all';
  const count = Number.isInteger(queue?.limitCount) ? queue.limitCount : on && Number.isInteger(queue?.limit) ? queue.limit : previous;
  return { on, count };
}

/** One press of -, + or an arrow key: the new number, held inside 1-20. */
export const stepCount = (count, direction) => Math.min(LIMIT_MAX, Math.max(LIMIT_MIN, count + direction));

/**
 * Binds the controls (#queue-limit-on, #queue-limit-count, #queue-limit-down, #queue-limit-up, #queue-limit-num) in `doc`.
 * `send(body)` stores a change ({ queueLimit } or { queueLimitCount }); the caller decides how (the main window: its own API; the tray: the bridge).
 */
export function setupQueueLimit({ send, doc = document }) {
  const $ = id => doc.getElementById(id);
  let count = 6;
  function render(queue) {
    if (!queue) return;
    const view = limitView(queue, count);
    count = view.count;
    if (doc.activeElement !== $('queue-limit-on')) $('queue-limit-on').checked = view.on;
    if (doc.activeElement !== $('queue-limit-count')) $('queue-limit-count').value = String(count);
    $('queue-limit-num').classList.toggle('off', !view.on);
    $('queue-limit-down').disabled = count <= LIMIT_MIN || $('queue-limit-count').disabled; $('queue-limit-up').disabled = count >= LIMIT_MAX || $('queue-limit-count').disabled;
  }
  function commit(text) {
    const n = parseCount(text);
    if (Number.isNaN(n) || n === count) { $('queue-limit-count').value = String(count); return; }
    render({ limit: $('queue-limit-on').checked ? n : 'all', limitCount: n });
    send({ queueLimitCount: n });
  }
  $('queue-limit-on').addEventListener('change', () => send({ queueLimit: $('queue-limit-on').checked ? count : 'all' }));
  $('queue-limit-count').addEventListener('change', () => commit($('queue-limit-count').value));
  $('queue-limit-count').addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); commit($('queue-limit-count').value); }
    else if (event.key === 'Escape') { $('queue-limit-count').value = String(count); }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); commit(String(stepCount(Number($('queue-limit-count').value) || count, event.key === 'ArrowUp' ? 1 : -1))); }
  });
  $('queue-limit-down').addEventListener('click', () => commit(String(count - 1)));
  $('queue-limit-up').addEventListener('click', () => commit(String(count + 1)));
  return { render, get count() { return count; } };
}
