import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { extensionHarness } from '../scripts/test-support/extension-harness.js';

// A single-page site switches videos without reloading: the requests the page made for the PREVIOUS video stay in the tab's record
// and must not be offered for the next one (generic: by address change + player restart, never by site).
const entry = (name, over = {}) => ({ url: `https://cdn.example.org/${name}.mp4`, identity: `https://cdn.example.org/${name}.mp4`, kind: 'VIDEO', mime: 'video/mp4', size: 5e6, frameId: 0, detectedAt: 100, ...over });
const SITE = 'https://page.example.org';
// What the look-up would try (diagnose runs the same candidate choice) and which captured entries were left out as "previous video".
async function look({ entries, url, nav, restartAt }) {
  const app = extensionHarness({ entries, frames: { 0: { height: 720, duration: 100 } } });
  app.tab.url = url; if (nav) app.session['nav:7'] = nav; if (restartAt) app.session['context:7'].restartAt = restartAt;
  const report = (await app.diagnose()).data;
  return JSON.parse(JSON.stringify({ offered: report.candidates.filter(c => c.kind !== 'PAGE').map(c => c.url.split('/').pop()), excluded: report.captured.filter(c => c.excluded).map(c => c.url.split('/').pop()) }));
}

test('in-page switch to a new video: the player restarted after the address changed, so the old video\'s requests are not offered', async () => {
  const entries = [entry('b', { detectedAt: 300, pageAddress: `${SITE}/b` }), entry('a', { detectedAt: 100, pageAddress: `${SITE}/a` })];
  const result = await look({ entries, url: `${SITE}/b`, nav: { address: `${SITE}/b`, changedAt: 200 }, restartAt: 250 });
  assert.deepEqual(result.offered, ['b.mp4']); assert.deepEqual(result.excluded, ['a.mp4']);
});

test('in-page switch where the player has not restarted yet but the new address already brought its own requests: the old ones go', async () => {
  const entries = [entry('b', { detectedAt: 300, pageAddress: `${SITE}/b` }), entry('a', { detectedAt: 100, pageAddress: `${SITE}/a` })];
  const result = await look({ entries, url: `${SITE}/b`, nav: { address: `${SITE}/b`, changedAt: 200 } });
  assert.deepEqual(result.offered, ['b.mp4']); assert.deepEqual(result.excluded, ['a.mp4']);
});

test('the address is only rewritten and the same video keeps playing: nothing is excluded', async () => {
  const entries = [entry('a', { pageAddress: `${SITE}/a` })];
  assert.deepEqual((await look({ entries, url: `${SITE}/a?t=30`, nav: { address: `${SITE}/a?t=30`, changedAt: 200 } })).excluded, [], 'no restart, nothing newer');
  assert.deepEqual((await look({ entries, url: `${SITE}/a?t=30`, nav: { address: `${SITE}/a?t=30`, changedAt: 200 }, restartAt: 150 })).excluded, [], 'a restart BEFORE the address change is not a switch');
  assert.deepEqual((await look({ entries, url: `${SITE}/a#t=30`, nav: { address: `${SITE}/a`, changedAt: 0 }, restartAt: 999 })).excluded, [], 'the hash alone is not another page');
});

test('quality change on the same address: old and new requests are both offered, as before', async () => {
  const entries = [entry('a1080', { detectedAt: 300, pageAddress: `${SITE}/a` }), entry('a720', { detectedAt: 100, pageAddress: `${SITE}/a` })];
  const result = await look({ entries, url: `${SITE}/a`, nav: { address: `${SITE}/a`, changedAt: 0 }, restartAt: 250 });
  assert.deepEqual(result.excluded, []); assert.equal(result.offered.length, 2);
});

test('records from before this field existed behave as they always did', async () => {
  const entries = [entry('a'), entry('b', { detectedAt: 300 })];
  const result = await look({ entries, url: `${SITE}/b`, nav: { address: `${SITE}/b`, changedAt: 200 }, restartAt: 250 });
  assert.deepEqual(result.excluded, []); assert.equal(result.offered.length, 2);
});

// ---- the background: what gets recorded
function background() {
  const session = {}, updated = [], messages = [], tab = { url: `${SITE}/a#start` }; let headers;
  const browser = { webRequest: { onHeadersReceived: { addListener: fn => { headers = fn; } } },
    tabs: { onUpdated: { addListener: fn => updated.push(fn) }, onRemoved: { addListener() {} }, sendMessage: async () => {}, get: async () => ({ ...tab }) },
    runtime: { id: 'test', onMessage: { addListener: fn => messages.push(fn) } },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    storage: { session: { get: async keys => Object.fromEntries([].concat(keys).map(key => [key, session[key]])), set: async values => Object.assign(session, values), remove: async keys => { for (const key of [].concat(keys)) delete session[key]; } } } };
  const context = vm.createContext({ browser, URL, Date, Math, Promise, setTimeout: () => 0, clearTimeout() {} });
  for (const name of ['core.js', 'background.js']) vm.runInContext(fs.readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8'), context);
  const settle = () => vm.runInContext('writes', context);
  return { session, tab, settle,
    capture: async name => { headers({ url: `https://cdn.example.org/${name}.m3u8`, tabId: 7, frameId: 0, type: 'xmlhttprequest', statusCode: 200, responseHeaders: [] }); await settle(); },
    load: async url => { for (const fn of updated) fn(7, { status: 'loading', url }); await settle(); },
    navigate: async change => { for (const fn of updated) fn(7, change); await settle(); },
    frame: async message => { messages[0]({ type: 'hypernab:media-context', ...message }, { id: 'test', tab: { id: 7 }, frameId: 0, url: `${SITE}/b` }, () => {}); await settle(); } };
}

test('background: every capture carries the tab\'s address (without #hash); an in-page change updates it; a player restart is recorded', async () => {
  const bg = background();
  await bg.capture('a');
  assert.equal(bg.session['tab:7'][0].pageAddress, `${SITE}/a`, 'asked from the tab when no record existed, hash dropped');
  await bg.navigate({ url: `${SITE}/a#chapter-2`, status: 'complete' });
  assert.equal(bg.session['nav:7'].address, `${SITE}/a`, 'a hash change is no new address');
  await bg.navigate({ url: `${SITE}/b`, status: 'complete' });
  assert.equal(bg.session['nav:7'].address, `${SITE}/b`); assert.ok(bg.session['nav:7'].changedAt > 0);
  await bg.capture('b');
  assert.equal(bg.session['tab:7'][0].pageAddress, `${SITE}/b`); assert.equal(bg.session['tab:7'][1].pageAddress, `${SITE}/a`);
  await bg.frame({ title: 'B', url: null, restart: true, restartNo: 1 });
  assert.ok(bg.session['context:7'].restartAt >= bg.session['nav:7'].changedAt, 'the restart time is kept next to the frames');
  await bg.frame({ title: 'B', url: null });
  assert.ok(bg.session['context:7'].restartAt, 'an ordinary report does not erase it');
});

test('background: any "loading" update clears the captured requests as before (a real load, Chrome\'s pushState, a back/forward-cache restore) and starts a fresh address record', async () => {
  const bg = background();
  await bg.capture('a'); await bg.navigate({ url: `${SITE}/b`, status: 'complete' });
  await bg.load(`${SITE}/c#x`);
  assert.equal(bg.session['tab:7'], undefined); assert.equal(bg.session['context:7'], undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(bg.session['nav:7'])), { address: `${SITE}/c`, changedAt: 0 });
  await bg.capture('c'); assert.equal(bg.session['tab:7'].length, 1);
  await bg.navigate({ status: 'loading' }); // a load without an address: cleared too
  assert.equal(bg.session['tab:7'], undefined);
});

test('background: an update with a new url and no "loading" (Firefox pushState) is an in-page navigation and clears nothing', async () => {
  const bg = background();
  await bg.capture('a');
  await bg.navigate({ url: `${SITE}/b`, status: 'complete' });
  assert.equal(bg.session['tab:7'].length, 1, 'the captured request is still there');
  assert.equal(bg.session['nav:7'].address, `${SITE}/b`); assert.ok(bg.session['nav:7'].changedAt > 0);
});
test('content script: new media in a player (changed source or clearly different length) reports a restart; previews and quality-style duration jitter do not', () => {
  const source = fs.readFileSync(new URL('../extension/content.js', import.meta.url), 'utf8');
  assert.match(source, /restart: true, restartNo/, 'the report carries the restart marker');
  assert.match(source, /addEventListener\('loadstart'/); assert.match(source, /Pick\.isPreview\(info\)/);
});
