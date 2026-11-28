import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
const { EngineSupervisor, RETRY_DELAYS, eventFileLog } = createRequire(import.meta.url)('../desktop/engine-supervisor.cjs');

// Fake clock: timers only run when the test advances time; every await is flushed between steps.
function world() {
  const w = { now: 0, timers: [], children: [], states: [], up: false, otherBusy: false, spawnFails: false, crash: false, quitting: false, cleanExit: 0 };
  const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  w.timers_api = {
    setTimeout: (fn, ms) => { const timer = { fn, at: w.now + ms, unref() {} }; w.timers.push(timer); return timer; },
    clearTimeout: timer => { w.timers = w.timers.filter(x => x !== timer); }
  };
  w.advance = async ms => {
    const end = w.now + ms;
    for (;;) {
      await flush();
      const next = w.timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      w.timers = w.timers.filter(x => x !== next); w.now = Math.max(w.now, next.at); next.fn();
    }
    w.now = end; await flush();
  };
  w.spawn = () => {
    const child = new EventEmitter(); child.exitCode = null; w.children.push(child);
    // a new engine answers after 300 ms unless the port is still held by someone else
    child.die = code => { child.exitCode = code; w.up = false; child.emit('exit', code); };
    if (w.spawnFails) queueMicrotask(() => child.emit('error', new Error('ENOENT')));
    else if (w.crash) queueMicrotask(() => child.die(1));
    else w.timers.push({ at: w.now + 300, fn: () => { if (child.exitCode === null) w.up = true; }, unref() {} });
    return child;
  };
  w.make = (extra = {}) => new EngineSupervisor({
    spawnEngine: w.spawn, probe: async () => (w.up ? { instanceId: 'i' + w.children.length } : null), otherListener: async () => w.otherBusy,
    isQuitting: () => w.quitting, onCleanExit: () => { w.cleanExit++; }, onState: s => w.states.push(s), timers: w.timers_api, now: () => w.now, ...extra
  });
  return w;
}
async function started(w, sup, ...args) { const p = sup.start(...args); await w.advance(1000); return p; }

test('the engine is started once and answers: state is running and nothing else starts', async () => {
  const w = world(), sup = w.make();
  await started(w, sup, new Error('other'));
  assert.equal(w.children.length, 1); assert.equal(sup.state, 'running'); assert.equal(sup.owned, true);
  await w.advance(20000); assert.equal(w.children.length, 1, 'a healthy engine is never started again');
});

test('an engine that dies on its own is started again after 1 s, 2 s, 5 s, 10 s, then every 30 s; success resets the delay', async () => {
  const w = world(), sup = w.make();
  await started(w, sup, new Error('other'));
  w.children[0].die(1);
  assert.equal(sup.state, 'restarting');
  await w.advance(900); assert.equal(w.children.length, 1, 'not before 1 s');
  await w.advance(200); assert.equal(w.children.length, 2);
  await w.advance(1000); assert.equal(sup.state, 'running');
  w.children[1].die(1); // the delay starts again at 1 s after a success
  await w.advance(1100); assert.equal(w.children.length, 3); await w.advance(1000);
  // three engines in a row that die at once: 1 s, 2 s, 5 s, 10 s, 30 s, 30 s
  w.crash = true;
  w.children[2].die(1);
  const at = [];
  for (let i = 0; i < 6; i++) { const before = w.children.length; let waited = 0; while (w.children.length === before && waited < 40000) { await w.advance(100); waited += 100; } at.push(Math.round(waited / 100) * 100); }
  assert.deepEqual(at, [1000, 2000, 5000, 10000, 30000, 30000]);
  assert.deepEqual(RETRY_DELAYS, [1000, 2000, 5000, 10000, 30000]);
  w.crash = false; await w.advance(31000); assert.equal(sup.state, 'running', 'it comes up as soon as the port is free');
});

test('a clean exit (explicit shutdown) closes the app and is not restarted; an intended quit is never restarted', async () => {
  const w = world(), sup = w.make();
  await started(w, sup, new Error('other'));
  w.children[0].die(0); await w.advance(60000);
  assert.equal(w.cleanExit, 1); assert.equal(w.children.length, 1);
  const w2 = world(), sup2 = w2.make();
  await started(w2, sup2, new Error('other'));
  w2.quitting = true; w2.children[0].die(0); w2.up = false; await w2.advance(60000);
  assert.equal(w2.cleanExit, 0); assert.equal(w2.children.length, 1);
});

test('a relaunch: the old engine answers at first and is gone a moment later: the new app takes over without a second engine meanwhile', async () => {
  const w = world(), sup = w.make();
  w.up = true; // the old engine of the previous instance
  await started(w, sup, new Error('other'));
  assert.equal(sup.owned, false); assert.equal(w.children.length, 0);
  w.up = false; // it finished closing
  await w.advance(2500); assert.equal(w.children.length, 1, 'taken over by the watchdog');
  await w.advance(1000); assert.equal(sup.state, 'running'); assert.equal(sup.owned, true);
});

test('a port still held when the app starts is waited for; a foreign listener ends in the error after the wait', async () => {
  const w = world(), sup = w.make();
  w.otherBusy = true; setTimeoutLater(w, 3000, () => { w.otherBusy = false; });
  const p = sup.start(new Error('other')); await w.advance(6000); await p;
  assert.equal(w.children.length, 1); assert.equal(sup.state, 'running');
  const w2 = world(), sup2 = w2.make({ busyWaitMs: 5000 }); w2.otherBusy = true;
  const q = sup2.start(new Error('other')); const caught = q.catch(e => e.message);
  await w2.advance(8000); assert.equal(await caught, 'other'); assert.equal(w2.children.length, 0, 'a foreign listener is never replaced');
});
function setTimeoutLater(w, ms, fn) { w.timers.push({ at: w.now + ms, fn, unref() {} }); }

test('never two engines on the same data: a live but not yet answering engine is not duplicated; first start failure throws', async () => {
  const w = world(), sup = w.make();
  w.up = false;
  const p = sup.start(new Error('other')); await w.advance(100);
  await w.advance(100); assert.equal(w.children.length, 1);
  await w.advance(1000); await p;
  const w2 = world(); w2.spawnFails = true; const sup2 = w2.make();
  const q = sup2.start(new Error('other')).catch(e => e.message); await w2.advance(1000);
  assert.equal(await q, 'ENOENT'); assert.equal(sup2.state, 'down');
  await w2.advance(60000); assert.equal(w2.children.length, 1, 'after a failed first start nothing keeps trying (the app shows the error and quits)');
});

test('the event log records which cause happened, keeps only fixed words and numbers, and is capped', async () => {
  const lines = [];
  const w = world(), sup = w.make({ eventLog: x => lines.push(x) });
  w.up = true; await started(w, sup, new Error('other')); // adopted
  w.up = false; await w.advance(2500); await w.advance(1000); // vanished, then taken over
  w.children[0].die(1); await w.advance(1500); await w.advance(1000); // own child exited
  const all = lines.join('\n');
  assert.match(all, /adopted-existing-engine/); assert.match(all, /adopted-engine-vanished/); assert.match(all, /own-child-exited code=1/); assert.match(all, /restart #\d/); assert.match(all, /state=running/);
  assert.ok(lines.every(l => /^[A-Za-z0-9 #._:=-]{1,80}$/.test(l)), 'only fixed words, codes and numbers');
  // a spawn error with a path or address in it only gives its code
  const w2 = world(); const l2 = []; const s2 = w2.make({ eventLog: x => l2.push(x), spawnEngine: () => { const c = new EventEmitter(); c.exitCode = null; queueMicrotask(() => c.emit('error', Object.assign(new Error(['spawn', ['C:', 'Users', 'Someone', 'node.exe'].join(String.fromCharCode(92)), 'http://x.test/?t=1'].join(' ')), { code: 'ENOENT' }))); return c; } });
  const q = s2.start(new Error('other')).catch(() => 0); await w2.advance(1000); await q;
  assert.ok(l2.some(l => l === 'spawn-error ENOENT')); assert.ok(l2.every(l => !/Users|http|\\|\//.test(l)));
  // the file writer refuses anything else and keeps at most 200 lines / 32 KB, rewriting atomically
  const files = new Map(), fsFake = { readFileSync: f => { if (!files.has(f)) throw new Error('none'); return files.get(f); }, writeFileSync: (f, c) => files.set(f, c), renameSync: (a, b) => { files.set(b, files.get(a)); files.delete(a); } };
  const log = eventFileLog('log', fsFake, () => '2026-01-01T00:00:00.000Z');
  log(['C:', 'Users', 'Someone', 'file.mp4'].join(String.fromCharCode(92))); log('https://example.com/a?cookie=1'); log('own-child-exited code=1');
  assert.equal(files.get('log'), '2026-01-01T00:00:00.000Z invalid-event\n2026-01-01T00:00:00.000Z invalid-event\n2026-01-01T00:00:00.000Z own-child-exited code=1\n');
  for (let i = 0; i < 500; i++) log('restart #' + i);
  const kept = files.get('log').trim().split('\n'); assert.equal(kept.length, 200); assert.ok(kept.at(-1).endsWith('restart #499')); assert.ok(files.get('log').length <= 32 * 1024); assert.ok(!files.has('log.tmp'));
});
