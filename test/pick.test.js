import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = vm.createContext({}); context.globalThis = context;
vm.runInContext(fs.readFileSync(new URL('../extension/pick.js', import.meta.url), 'utf8'), context);
const { score, isPreview, choose, grace, GRACE_MS } = context.HypernabPick;

// A video as content.js describes it: size and visible share of the window, sound, loop, controls, how it started, length.
const info = (name, extra = {}) => ({ video: name, width: 640, height: 360, visibleRatio: 0.225, muted: false, loop: false, controls: true, shell: false, duration: 600, userStarted: false, ...extra });
const preview = (name, extra = {}) => info(name, { width: 320, height: 180, visibleRatio: 0.056, muted: true, loop: true, controls: false, duration: 8, ...extra });

test('a small, silent, looping video without controls is a preview; sound, controls, size or no loop take it out of that type', () => {
  assert.equal(isPreview(preview('p')), true);
  assert.equal(isPreview(preview('p', { muted: false })), false, 'with sound it is a video someone wants to hear');
  assert.equal(isPreview(preview('p', { controls: true })), false, 'its own controls');
  assert.equal(isPreview(preview('p', { loop: false })), false, 'it ends, so it is not a loop');
  assert.equal(isPreview(preview('p', { width: 1280, height: 720, visibleRatio: 0.9 })), false, 'a large one is not a side preview');
  assert.equal(isPreview(preview('p', { shell: true })), true, 'a wrapper called "player" does not turn a preview into a player');
});

test('the score rewards sound, controls, size, a start by the visitor and a real length; previews and loops score far below a player', () => {
  const player = score(info('a', { userStarted: true }));
  assert.ok(player > score(info('a')), 'started by the visitor');
  assert.ok(score(info('a')) > score(info('a', { muted: true })), 'sound');
  assert.ok(score(info('a')) > score(info('a', { controls: false })), 'controls');
  assert.ok(score(info('a')) > score(info('a', { visibleRatio: 0.03, width: 300, height: 170 })), 'size on screen');
  assert.ok(score(info('a', { duration: 600 })) > score(info('a', { duration: 5 })), 'a few seconds is a loop, not a film');
  assert.ok(score(info('a', { duration: Infinity })) >= score(info('a', { duration: 600 })), 'a live stream is a real video');
  assert.ok(score(preview('p')) < score(info('a', { muted: true, controls: false, userStarted: false })) - 40, 'a preview scores far below even a plain silent big video');
  assert.ok(player > score(preview('p')) + 80);
});

test('choose: the real player wins over a preview whatever the order; previews only when nothing else plays', () => {
  const p = preview('p'), main = info('main');
  assert.equal(choose([p, main], null).video, 'main');
  assert.equal(choose([main, p], null).video, 'main');
  assert.equal(choose([p], null).video, 'p', 'only a preview: it gets the button');
  assert.equal(choose([], null), null);
  assert.equal(choose([info('tiny', { width: 200, height: 100 })], null), null, 'below 240 x 135 nothing is a candidate');
  assert.equal(choose([info('off', { visibleRatio: 0 })], null), null, 'a video scrolled out of the window is no candidate yet');
});

test('choose: the button moves to a better video, but not for a similar one (no flicker between two players)', () => {
  const current = info('a'), same = info('b'), better = info('c', { userStarted: true, visibleRatio: 0.4, width: 900, height: 500 });
  assert.equal(choose([same], current).video, 'a', 'an equal second video leaves the button where it is');
  assert.equal(choose([current, same], current).video, 'a');
  assert.equal(choose([better], current).video, 'c', 'one the visitor started and that fills more of the window takes it');
  const onPreview = preview('p');
  assert.equal(choose([info('main')], onPreview).video, 'main', 'a preview gives way to any real video');
  assert.equal(choose([preview('q')], current).video, 'a', 'a preview never takes the button from a real video, even a paused one');
  assert.equal(choose([], current).video, 'a', 'nothing playing: the paused one keeps it');
  assert.equal(choose([info('b')], info('gone', { width: 0, height: 0 })).video, 'b', 'a target of 0 pixels is replaced');
  assert.equal(choose([info('b')], info('off', { visibleRatio: 0 })).video, 'b', 'one that left the window is replaced');
});

test('grace: a vanished target keeps the button 3 s; never while the pointer or the panel holds it; the wait starts over after', () => {
  const state = { lostAt: 0 };
  assert.equal(grace(state, true, false, 1000), 'keep');
  assert.equal(grace(state, false, false, 2000), 'hold', 'just lost');
  assert.equal(grace(state, false, false, 2000 + GRACE_MS - 1), 'hold');
  assert.equal(grace(state, false, false, 2000 + GRACE_MS), 'remove');
  const held = { lostAt: 0 };
  assert.equal(grace(held, false, true, 1000), 'hold');
  assert.equal(grace(held, false, true, 60000), 'hold', 'under the pointer it stays as long as it takes');
  assert.equal(grace(held, false, false, 60001), 'hold', 'the wait starts again once the pointer is gone');
  assert.equal(grace(held, false, false, 60000 + GRACE_MS + 1), 'remove');
  assert.equal(grace(held, true, false, 70000), 'keep'); assert.equal(held.lostAt, 0, 'a target that comes back cancels the wait');
});
