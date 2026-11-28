import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCount, limitView, stepCount, setupQueueLimit, LIMIT_MIN, LIMIT_MAX } from '../public/queue-limit.js';

test('the number of simultaneous downloads: digits only, 1-20; anything else is refused', () => {
  assert.equal(LIMIT_MIN, 1); assert.equal(LIMIT_MAX, 20);
  for (const [text, n] of [['1', 1], ['6', 6], [' 20 ', 20], ['07', 7], ['12', 12]]) assert.equal(parseCount(text), n, text);
  for (const bad of ['', '0', '21', '99', '100', '-1', '1.5', 'abc', '1e1', null, undefined, '１２']) assert.ok(Number.isNaN(parseCount(bad)), String(bad));
});

test('what the engine reports becomes { on, count }: "all" is off and the remembered number is kept', () => {
  assert.deepEqual(limitView({ limit: 4, limitCount: 4 }), { on: true, count: 4 });
  assert.deepEqual(limitView({ limit: 'all', limitCount: 9 }), { on: false, count: 9 });
  assert.deepEqual(limitView({ limit: 7 }), { on: true, count: 7 }, 'an older engine without limitCount');
  assert.deepEqual(limitView({ limit: 'all' }, 5), { on: false, count: 5 }, 'nothing said: the last known number');
  assert.deepEqual(limitView(undefined, 3), { on: true, count: 3 });
  assert.equal(stepCount(20, 1), 20); assert.equal(stepCount(1, -1), 1); assert.equal(stepCount(5, 1), 6); assert.equal(stepCount(5, -1), 4);
});

// A very small DOM for the five controls.
const node = (extra = {}) => ({ listeners: {}, value: '', checked: false, disabled: false, classList: { off: false, toggle(name, on) { this[name] = on; } }, addEventListener(type, fn) { this.listeners[type] = fn; }, ...extra });
function page() {
  const ids = ['queue-limit-on', 'queue-limit-count', 'queue-limit-down', 'queue-limit-up', 'queue-limit-num'], nodes = Object.fromEntries(ids.map(id => [id, node()])), sent = [];
  const doc = { activeElement: null, getElementById: id => nodes[id] };
  const model = setupQueueLimit({ send: body => sent.push(body), doc });
  const press = (id, key) => { let prevented = false; nodes[id].listeners.keydown({ key, preventDefault: () => { prevented = true; } }); return prevented; };
  return { nodes, sent, model, doc, press };
}

test('the controls: Enter, leaving the field and - / + send once; a bad number goes back; the box sends all or the number', () => {
  const p = page(); p.model.render({ limit: 6, limitCount: 6 });
  assert.equal(p.nodes['queue-limit-on'].checked, true); assert.equal(p.nodes['queue-limit-count'].value, '6');
  p.nodes['queue-limit-count'].value = '9'; p.press('queue-limit-count', 'Enter');
  assert.deepEqual(p.sent, [{ queueLimitCount: 9 }]); assert.equal(p.model.count, 9);
  p.nodes['queue-limit-count'].value = '9'; p.nodes['queue-limit-count'].listeners.change(); assert.equal(p.sent.length, 1, 'the same number is not sent again');
  p.nodes['queue-limit-count'].value = '25'; p.nodes['queue-limit-count'].listeners.change(); assert.equal(p.nodes['queue-limit-count'].value, '9', 'out of range: back'); assert.equal(p.sent.length, 1);
  p.nodes['queue-limit-count'].value = 'x'; p.nodes['queue-limit-count'].listeners.change(); assert.equal(p.nodes['queue-limit-count'].value, '9');
  p.nodes['queue-limit-up'].listeners.click(); assert.deepEqual(p.sent.at(-1), { queueLimitCount: 10 });
  p.nodes['queue-limit-down'].listeners.click(); p.nodes['queue-limit-down'].listeners.click(); assert.deepEqual(p.sent.at(-1), { queueLimitCount: 8 });
  assert.ok(p.press('queue-limit-count', 'ArrowUp')); assert.deepEqual(p.sent.at(-1), { queueLimitCount: 9 });
  p.nodes['queue-limit-on'].checked = false; p.nodes['queue-limit-on'].listeners.change(); assert.deepEqual(p.sent.at(-1), { queueLimit: 'all' });
  p.nodes['queue-limit-on'].checked = true; p.nodes['queue-limit-on'].listeners.change(); assert.deepEqual(p.sent.at(-1), { queueLimit: 9 }, 'on again: the remembered number');
});

test('the controls: the ends disable - and +, "all" dims the number, a field being typed in is not overwritten', () => {
  const p = page();
  p.model.render({ limit: 1, limitCount: 1 }); assert.equal(p.nodes['queue-limit-down'].disabled, true); assert.equal(p.nodes['queue-limit-up'].disabled, false);
  p.model.render({ limit: 20, limitCount: 20 }); assert.equal(p.nodes['queue-limit-up'].disabled, true); assert.equal(p.nodes['queue-limit-down'].disabled, false);
  p.model.render({ limit: 'all', limitCount: 5 }); assert.equal(p.nodes['queue-limit-num'].classList.off, true); assert.equal(p.nodes['queue-limit-on'].checked, false); assert.equal(p.nodes['queue-limit-count'].value, '5');
  p.doc.activeElement = p.nodes['queue-limit-count']; p.nodes['queue-limit-count'].value = '1'; p.model.render({ limit: 'all', limitCount: 7 });
  assert.equal(p.nodes['queue-limit-count'].value, '1', 'while you type, the screen does not change under you'); assert.equal(p.model.count, 7);
  p.model.render(undefined); assert.equal(p.model.count, 7);
  p.nodes['queue-limit-count'].value = '7'; p.press('queue-limit-count', 'Escape'); assert.equal(p.nodes['queue-limit-count'].value, '7', 'Escape goes back to the saved number');
});
