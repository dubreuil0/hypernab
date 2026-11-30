import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DownloadQueue } from '../src/downloads.js';
import { searchJobs, sortJobs, normalizeLayout, gridTemplate, minimumWidth, clampWidth, effectiveLayout, isAuto, FIXED, WIDTHS } from '../public/list-tools.js';

const jobs = [
  { id: 'a', title: 'Zeytin Belgeseli', host: 'ornek.org', status: 'completed', total: 500, createdAt: '2026-01-02T00:00:00Z' },
  { id: 'b', title: 'İstanbul Turu', host: 'video.test', status: 'running', progress: { total: 900 }, createdAt: '2026-01-03T00:00:00Z' },
  { id: 'c', title: 'ardışık', host: 'ornek.org', status: 'queued', total: null, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'd', title: 'Aynı', host: 'x.test', status: 'queued', total: 500, createdAt: '2026-01-04T00:00:00Z' }
];
test('search matches name or site, Turkish case-insensitively, and never mutates', () => {
  assert.deepEqual(searchJobs(jobs, 'ISTANBUL'.replace('I', 'İ')).map(j => j.id), ['b']);
  assert.deepEqual(searchJobs(jobs, 'ornek').map(j => j.id), ['a', 'c']);
  assert.deepEqual(searchJobs(jobs, 'zeytin ornek').map(j => j.id), ['a']);
  assert.equal(searchJobs(jobs, '   '), jobs);
  assert.equal(jobs.length, 4);
});
test('visual sort is stable, keeps unknown sizes last and leaves queue order alone', () => {
  assert.equal(sortJobs(jobs, 'queue'), jobs);
  assert.deepEqual(sortJobs(jobs, 'size', 'desc').map(j => j.id), ['b', 'a', 'd', 'c']);
  assert.deepEqual(sortJobs(jobs, 'size', 'asc').map(j => j.id), ['a', 'd', 'b', 'c']);
  assert.deepEqual(sortJobs(jobs, 'date', 'desc').map(j => j.id), ['d', 'b', 'a', 'c']);
  assert.deepEqual(sortJobs(jobs, 'status', 'asc').map(j => j.id), ['b', 'c', 'd', 'a']);
  assert.deepEqual(jobs.map(j => j.id), ['a', 'b', 'c', 'd']);
});
test('layout normalisation only keeps known columns and sane numbers', () => {
  const n = normalizeLayout({ widths: { name: 300, size: 5, evil: 100, speed: 90.5 }, hidden: ['size', 'name', 'size', 'x'], focus: 'yes' });
  assert.deepEqual(n, { widths: { name: 300 }, hidden: ['size'], focus: false });
  assert.equal(clampWidth('speed', 1), 70); assert.equal(clampWidth('speed', 9999), 220); assert.equal(clampWidth('name', 99999), 1600);
  assert.equal(clampWidth('state', 10), 128, 'the status column never drops under the longest ordinary status');
});
test('one fixed grid: every column but the name has one width, the name takes the rest; a hidden column drops its track', () => {
  const all = gridTemplate(normalizeLayout(null)).split(' ');
  assert.deepEqual(all, [`${FIXED.handle}px`, `${FIXED.select}px`, `${FIXED.ring}px`, `minmax(${FIXED.name}px,1fr)`, `${WIDTHS.size}px`, `${WIDTHS.speed}px`, `${WIDTHS.eta}px`, `${WIDTHS.state}px`, `${FIXED.actions}px`]);
  assert.equal(FIXED.actions, 3 * 28 + 2 * 6, 'three 28 px action slots with 6 px between');
  assert.equal(gridTemplate(normalizeLayout({ hidden: ['speed', 'eta'] })).split(' ').length, 7);
  assert.equal(gridTemplate(normalizeLayout({ widths: { size: 300, speed: 5 } })).split(' ').slice(4, 6).join(' '), '300px 96px', 'a saved width is used (and clamped: 5 -> default only when invalid)');
  assert.equal(gridTemplate(normalizeLayout({ widths: { size: 300 } })).split(' ')[3], 'minmax(160px,1fr)', 'the name keeps the leftover room');
  assert.ok(minimumWidth(normalizeLayout({ hidden: ['size', 'speed', 'eta', 'state'] })) < minimumWidth(normalizeLayout(null)));
});
test('narrow space folds Remaining, then Speed, then Size into the line under the name, for every row at once; the saved choice is untouched', () => {
  const auto = normalizeLayout({ widths: {}, hidden: ['state'], focus: false });
  assert.deepEqual(effectiveLayout(auto, 1920).hidden, ['state']);
  assert.deepEqual(effectiveLayout(auto, 1000).hidden, ['state']);
  const wide = normalizeLayout({ widths: { size: 400, speed: 200 }, hidden: [], focus: false });
  assert.ok(minimumWidth(wide) > minimumWidth(normalizeLayout(null)), 'the user widths need more room');
  assert.deepEqual(effectiveLayout(wide, 5000).hidden, [], 'plenty of room: every column at the user width');
  assert.ok(effectiveLayout(wide, 1100).hidden.length > 0, 'less room: columns fold (their data moves under the name)');
  assert.deepEqual(wide.widths, { size: 400, speed: 200 }, 'folding never touches the saved widths');
  const folded = effectiveLayout(normalizeLayout(null), minimumWidth(normalizeLayout(null)) - 1);
  assert.deepEqual(folded.hidden, ['eta'], 'Remaining goes first');
  assert.deepEqual(effectiveLayout(normalizeLayout(null), 700).hidden, ['eta', 'speed', 'size']);
  assert.ok(minimumWidth(effectiveLayout(normalizeLayout(null), 700)) <= 700, 'the narrowest app window (720 px) needs no sideways scroll');
  assert.deepEqual(effectiveLayout(normalizeLayout(null), 360).hidden, ['eta', 'speed', 'size', 'state'], 'a 200 % zoom of the narrowest window keeps name, ring and actions');
  assert.ok(minimumWidth(effectiveLayout(normalizeLayout(null), 340)) <= 340, 'the narrowest window at 200 % zoom (340 px list) needs no sideways scroll');
  assert.deepEqual(auto.hidden, ['state']);
  assert.equal(isAuto(auto), true);
  assert.equal(gridTemplate(auto), gridTemplate(effectiveLayout(auto, undefined)));
});
test('saved layout is validated, persisted, and never touches the scheduler', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hypernab-layout-'));
  const config = { directory: path.join(root, 'd'), stateFile: path.join(root, 'queue.json'), toolsDirectory: root };
  const queue = new DownloadQueue(config); t.after(() => { queue.stop(); fs.rmSync(root, { recursive: true, force: true }); });
  let pumps = 0; queue.pump = () => { pumps++; };
  const layout = { widths: { name: 420, speed: 80 }, hidden: ['eta'], focus: true };
  queue.setSettings({ listLayout: layout }); assert.equal(pumps, 0);
  for (const bad of [null, [], { widths: {}, hidden: [], focus: 1 }, { widths: { name: 10 }, hidden: [], focus: false }, { widths: { x: 100 }, hidden: [], focus: false }, { widths: {}, hidden: ['name'], focus: false }, { widths: {}, hidden: ['eta', 'eta'], focus: false }, { widths: {}, hidden: [], focus: false, css: 'body{}' }]) assert.throws(() => queue.setSettings({ listLayout: bad }));
  const restored = new DownloadQueue(config); assert.deepEqual(restored.settings.listLayout, layout); restored.stop();
});
test('duplicate check: same source and same quality only; never edits anything', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hypernab-dup-'));
  const queue = new DownloadQueue({ directory: path.join(root, 'd'), stateFile: path.join(root, 'queue.json'), toolsDirectory: root });
  t.after(() => { queue.stop(); fs.rmSync(root, { recursive: true, force: true }); });
  queue.jobs.push({ id: 'one', url: 'https://example.org/v.mp4', title: 'v', status: 'completed', formatId: '22', formatLabel: '720p', file: 'v.mp4' },
    { id: 'two', url: 'https://example.org/v.mp4', title: 'v', status: 'cancelled', formatId: '18' },
    { id: 'three', url: 'https://example.org/w.mp4', title: 'w', status: 'running', formatId: null });
  const before = JSON.stringify(queue.jobs);
  assert.deepEqual(queue.findDuplicates({ url: 'https://example.org/v.mp4', formatId: '22' }).map(d => d.id), ['one']);
  assert.deepEqual(queue.findDuplicates({ url: 'https://example.org/v.mp4', formatId: '18' }), []); // cancelled: not wanted any more
  assert.deepEqual(queue.findDuplicates({ url: 'https://example.org/v.mp4', formatId: '137' }), []); // other quality = separate download
  assert.deepEqual(queue.findDuplicates({ url: 'https://example.org/w.mp4' }).map(d => d.id), ['three']);
  assert.deepEqual(queue.findDuplicates({ url: 'not a url' }), []);
  assert.equal(JSON.stringify(queue.jobs), before);
});
