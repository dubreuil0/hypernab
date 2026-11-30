import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { runContentScripts } from './content-scripts.js';

// The real content script in a fake page with a clock and timers we drive by hand: which video gets the button, how it follows a
// better one, and how long it waits when its video vanishes.
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.style = {}; this.hidden = false; this.className = ''; this.events = {}; this.offsetWidth = 120; this.offsetHeight = 28; this.attrs = {}; this.classList = { contains: n => this.className.split(' ').includes(n), add: n => { if (!this.classList.contains(n)) this.className += ` ${n}`; }, remove: n => { this.className = this.className.split(' ').filter(s => s !== n).join(' '); } }; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  attachShadow() { return this.shadow = new Element('shadow'); }
  addEventListener(type, fn) { (this.events[type] ||= []).push(fn); }
  setAttribute(key, value) { this.attrs[key] = value; }
  querySelector(selector) { return this.all().find(e => e.classList.contains(selector.slice(1))); }
  all() { return this.children.flatMap(e => [e, ...e.all()]); }
  remove() { this.removed = true; }
  fire(type) { for (const fn of this.events[type] || []) fn({ stopPropagation() {}, preventDefault() {} }); }
}
const flush = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
let serial = 0;
function video(props = {}) {
  return { name: `v${++serial}`, nodeType: 1, localName: 'video', paused: false, ended: false, readyState: 4, isConnected: true, duration: 600, muted: false, loop: false, controls: true, volume: 1, listeners: {},
    rect: { left: 100, top: 200, width: 640, height: 360 }, addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }, querySelectorAll() { return []; },
    getBoundingClientRect() { const r = this.rect; return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height }; }, ...props };
}
const preview = props => video({ muted: true, loop: true, controls: false, duration: 8, rect: { left: 900, top: 100, width: 320, height: 180 }, ...props });
const fire = (item, type) => { for (const fn of item.listeners[type] || []) fn({}); };

function setup({ child = false, videos = [] } = {}) {
  let clock = 1000, observer = null, nextId = 1;
  const intervals = new Map(), delays = [], sentMessages = [], timeouts = [], hosts = [], posted = [], windowEvents = {}, list = [...videos], frames = [];
  const body = new Element('body'); const append = body.append.bind(body); body.append = (...items) => { hosts.push(...items); append(...items); };
  const page = { location: { href: 'https://example.org/watch?v=1' }, innerWidth: 1280, innerHeight: 800, addEventListener(type, fn) { (windowEvents[type] ||= []).push(fn); }, removeEventListener() {} };
  page.self = page; page.top = child ? { elsewhere: true } : page; page.parent = { postMessage(message) { posted.push(message); } };
  const document = { title: 'Video', body, documentElement: {}, querySelectorAll: selector => selector === 'video' ? list : selector === 'iframe' ? frames : [], createElement: tag => new Element(tag), createElementNS: (_ns, tag) => new Element(tag) };
  const browser = { runtime: { onMessage: { addListener() {} }, async sendMessage(message) { sentMessages.push(message); return message.action === 'inspect' ? { ok: true, title: 'Film', options: [{ id: '720', label: '720p', size: '~10 MB' }] } : { ok: true }; } } };
  const context = vm.createContext({ document, window: page, browser, crypto: { randomUUID: () => '11111111-1111-4111-8111-111111111111' }, Date: { now: () => clock },
    MutationObserver: class { constructor(fn) { observer = fn; } observe() {} }, setInterval(fn, ms) { delays.push(ms); intervals.set(nextId, fn); return nextId++; }, clearInterval(id) { intervals.delete(id); },
    setTimeout(fn) { timeouts.push(fn); }, clearTimeout() {} });
  runContentScripts(context);
  const app = {
    page, hosts, posted, list, frames, windowEvents, delays, sentMessages,
    live: () => hosts.filter(host => !host.removed),
    bar: host => host.shadow.children[0],
    // time passes: every timer of the page runs once per 400 ms
    tick(ms) { for (let spent = 0; spent < ms; spent += 400) { clock += Math.min(400, ms - spent); for (const fn of [...intervals.values()]) fn(); } },
    // the page adds a <video>: the observer sees it, then the 250 ms scan runs
    add(item) { list.push(item); observer([{ addedNodes: [item] }]); while (timeouts.length) timeouts.shift()(); },
    remove(item) { item.isConnected = false; list.splice(list.indexOf(item), 1); },
    play(item) { item.paused = false; fire(item, 'playing'); },
    hover(host, on) { app.bar(host).fire(on ? 'pointerenter' : 'pointerleave'); },
    close(host) { host.shadow.all().find(e => e.classList.contains('x')).fire('click'); },
    openPanel: host => app.bar(host).children[0].fire('click'),
  };
  return app;
}
const spot = (app, host) => `${app.bar(host).style.left},${app.bar(host).style.top}`;

test('the preview plays first: it gets the button; the real player starts later: the same button moves to it', async () => {
  const side = preview(), app = setup({ videos: [side] }); app.play(side);
  assert.equal(app.live().length, 1, 'a preview alone gets the button (nothing else plays)');
  const [host] = app.live(), onPreview = spot(app, host);
  const main = video({ paused: true }); app.add(main); app.play(main);
  assert.equal(app.live().length, 1, 'one button, not two');
  assert.equal(app.live()[0], host, 'the same button was moved, not redrawn');
  assert.notEqual(spot(app, host), onPreview);
  assert.equal(app.bar(host).style.left, '620px', 'right edge of the player (740) minus the button width');
  assert.equal(app.bar(host).style.top, '166px', 'above the player: 200 - 28 - 6');
});

test('the real player is already there: a preview that starts later never takes the button', () => {
  const main = video(), app = setup({ videos: [main] }), [host] = app.live(); const before = spot(app, host);
  const side = preview({ paused: true }); app.add(side); app.play(side); app.tick(2000);
  assert.equal(app.live().length, 1); assert.equal(spot(app, host), before);
});

test('two ordinary players: the second one starting does not steal the button; one the visitor started and that fills more does', () => {
  const a = video(), app = setup({ videos: [a] }), [host] = app.live(), before = spot(app, host);
  const b = video({ paused: true, rect: { left: 100, top: 600, width: 640, height: 360 } }); app.add(b); app.play(b); app.tick(2000);
  assert.equal(spot(app, host), before, 'no flicker between two similar videos');
  const c = video({ paused: true, rect: { left: 40, top: 100, width: 1100, height: 620 } }); app.add(c);
  app.windowEvents.pointerdown?.forEach(fn => fn({ isTrusted: true })); fire(c, 'play'); app.play(c);
  assert.notEqual(spot(app, host), before, 'a larger video the visitor pressed play on takes it');
});

test('the preview is removed from the page: the button waits 3 s, then goes; the player that starts afterwards gets a fresh button', () => {
  const side = preview(), app = setup({ videos: [side] }), [host] = app.live(), kept = spot(app, host);
  app.remove(side);
  app.tick(1200); assert.equal(host.removed, undefined, 'still there a moment after');
  assert.equal(spot(app, host), kept, 'in its last spot');
  const main = video({ paused: true }); app.add(main);
  app.tick(1200); assert.equal(host.removed, undefined, 'a player that has not started changes nothing');
  app.play(main); app.tick(2000);
  assert.equal(host.removed, true, 'after the wait the old button is gone');
  assert.equal(app.live().length, 1, 'and the player has its own');
  assert.equal(app.bar(app.live()[0]).style.left, '620px');
});

test('a preview hidden at 0 x 0 (not removed) never blocks the player: the invisible button goes after the wait, the player gets it', () => {
  const side = preview(), app = setup({ videos: [side] }), [host] = app.live();
  side.rect = { left: 0, top: 0, width: 0, height: 0 };
  const main = video({ paused: true }); app.add(main); app.play(main);
  assert.equal(app.live().length, 1, 'the old button waits first');
  app.tick(4000);
  assert.equal(host.removed, true);
  const live = app.live(); assert.equal(live.length, 1); assert.equal(app.bar(live[0]).style.display, 'flex'); assert.equal(app.bar(live[0]).style.left, '620px');
});

test('never removed under the pointer or while its panel is open; the wait starts again once the pointer leaves', async () => {
  const side = preview(), app = setup({ videos: [side] }), [host] = app.live();
  app.hover(host, true); app.remove(side); app.tick(20000);
  assert.equal(host.removed, undefined, 'the pointer is on it: it stays');
  app.hover(host, false); app.tick(2000); assert.equal(host.removed, undefined, 'not at once when the pointer leaves');
  app.tick(2000); assert.equal(host.removed, true);
  const other = preview(), second = setup({ videos: [other] }), [again] = second.live();
  second.openPanel(again); await flush(); second.remove(other); second.tick(30000);
  assert.equal(again.removed, undefined, 'an open panel holds it');
});

test('the button does not jump away while the pointer is on it, even when a better video starts; it moves once the pointer leaves', () => {
  const side = preview(), app = setup({ videos: [side] }), [host] = app.live(), before = spot(app, host);
  app.hover(host, true);
  const main = video({ paused: true }); app.add(main); app.play(main); app.tick(2000);
  assert.equal(spot(app, host), before);
  app.hover(host, false); app.tick(2000);
  assert.equal(app.bar(host).style.left, '620px');
});

test('the visitor\'s X holds for the page address only; a new address brings the button back', () => {
  const main = video(), app = setup({ videos: [main] }), [host] = app.live();
  app.close(host); assert.equal(host.removed, true);
  app.tick(6000); assert.equal(app.live().length, 0, 'it does not come back on the same page');
  const another = video({ paused: true }); app.add(another); app.play(another); assert.equal(app.live().length, 0, 'nor for a new video of the same page');
  app.page.location.href = 'https://example.org/watch?v=2'; app.tick(2000);
  assert.equal(app.live().length, 1, 'another address: the button is back');
});

test('a video that never plays, a tiny one and one that is scrolled out of the window get no button', () => {
  const idle = video({ paused: true }), tiny = video({ rect: { left: 0, top: 0, width: 200, height: 100 } }), below = video({ rect: { left: 100, top: 3000, width: 640, height: 360 } });
  const app = setup({ videos: [idle, tiny, below] }); app.tick(4000);
  assert.equal(app.live().length, 0);
  below.rect = { left: 100, top: 300, width: 640, height: 360 }; app.tick(2000);
  assert.equal(app.live().length, 1, 'scrolled into view: it gets the button');
});

test('frame inside a page: it reports its best video with a target number and the preview flag, and switches to the player after the wait', () => {
  const side = preview(), app = setup({ child: true, videos: [side] });
  let rects = () => app.posted.filter(message => message.rect); app.tick(400);
  assert.equal(rects().at(-1).preview, true); const first = rects().at(-1).target;
  const main = video({ paused: true }); app.add(main); app.play(main); app.tick(800);
  const last = rects().at(-1); assert.equal(last.preview, false); assert.notEqual(last.target, first, 'the parent hears that another video took over');
  assert.equal(last.rect.left, 100);
  app.posted.length = 0; app.remove(main); app.tick(1200);
  assert.ok(app.posted.some(message => message.gone), 'it says when its video is gone'); assert.ok(!app.posted.some(message => message.rect), 'and sends no stale box');
});

// ---- the page on top of a frame: boxes arrive as messages
function top(app) {
  const frameWindow = () => ({ postMessage() {} });
  const frame = () => { const window = frameWindow(); return { window, element: { contentWindow: window, isConnected: true, clientLeft: 0, clientTop: 0, getBoundingClientRect: () => ({ left: 50, top: 100 }) } }; };
  const send = (entry, data) => { for (const fn of app.windowEvents.message) fn({ data: { type: 'hypernab:rect', ...data }, source: entry.window }); };
  return { frame, send };
}
const box = (left, top, width, height) => ({ rect: { left, top, width, height } });

test('top page, frame video: a preview first, then the player: the same button follows; hover holds; gone is waited out', () => {
  const app = setup(), { frame, send } = top(app), f = frame(); app.frames.push(f.element);
  send(f, { ...box(500, 20, 320, 180), target: 1, preview: true });
  assert.equal(app.live().length, 1); const [host] = app.live(); const before = spot(app, host);
  send(f, { ...box(20, 20, 640, 360), target: 2, preview: false });
  assert.equal(app.live()[0], host, 'one button, retargeted'); assert.notEqual(spot(app, host), before);
  app.hover(host, true); send(f, { gone: true }); app.tick(30000);
  assert.equal(host.removed, undefined, 'under the pointer it stays');
  app.hover(host, false); app.tick(2000); assert.equal(host.removed, undefined); app.tick(2000);
  assert.equal(host.removed, true, 'a few seconds after the pointer left');
});

test('top page: a preview in one frame gives way when a player plays in another frame, and never comes back while it plays', () => {
  const app = setup(), { frame, send } = top(app), a = frame(), b = frame(); app.frames.push(a.element, b.element);
  send(a, { ...box(500, 20, 320, 180), target: 1, preview: true });
  const [previewHost] = app.live();
  send(b, { ...box(20, 300, 640, 360), target: 1, preview: false });
  assert.equal(app.live().length, 2, 'for the wait both are drawn (the preview one is already letting go)');
  app.tick(4000); send(b, { ...box(20, 300, 640, 360), target: 1, preview: false }); send(a, { ...box(500, 20, 320, 180), target: 1, preview: true });
  assert.equal(previewHost.removed, true); assert.equal(app.live().length, 1, 'only the player has a button');
  app.tick(2000); send(b, { ...box(20, 300, 640, 360), target: 1, preview: false }); send(a, { ...box(500, 20, 320, 180), target: 1, preview: true });
  assert.equal(app.live().length, 1, 'the preview is not drawn again while the player is there');
});

test('top page: the visitor\'s X on a frame\'s button holds for the address; the frame\'s next video does not bring it back', () => {
  const app = setup(), { frame, send } = top(app), f = frame(); app.frames.push(f.element);
  send(f, { ...box(20, 20, 640, 360), target: 1, preview: false }); const [host] = app.live(); app.close(host);
  send(f, { ...box(20, 20, 640, 360), target: 2, preview: false }); assert.equal(app.live().length, 0);
  app.page.location.href = 'https://example.org/other'; send(f, { ...box(20, 20, 640, 360), target: 3, preview: false });
  assert.equal(app.live().length, 1);
});

// A page that shifts its layout right after playback starts (a player widening by ~40 px) moved the video while the button was
// still at its old spot: a click aimed at the button landed on the page and the panel never opened (the "random stall").
test('the button follows its video closely, and never slides away while the pointer is on it', () => {
  const main = video(), app = setup({ videos: [main] }), [host] = app.live();
  assert.ok(app.delays.some(ms => ms <= 150), `the button re-reads its video's place every ${app.delays.join('/')} ms; it must catch a layout shift within about a frame or two`);
  const before = spot(app, host);
  main.rect.width += 43; app.tick(400);
  assert.notEqual(spot(app, host), before, 'pointer not on it: it follows the video');
  app.hover(host, true); const under = spot(app, host);
  main.rect.width += 43; app.tick(800);
  assert.equal(spot(app, host), under, 'pointer on it: it stays put, so the click lands');
  app.hover(host, false); app.tick(400);
  assert.notEqual(spot(app, host), under, 'pointer gone: it catches up with the video');
});
test('new media in the player reports a restart (changed source, or a clearly different length); same source, small jitter and previews do not', () => {
  const main = video({ currentSrc: 'blob:https://example.org/one', duration: 600 }), app = setup({ videos: [main] });
  const restarts = () => app.sentMessages.filter(message => message.restart === true).length;
  fire(main, 'loadstart'); assert.equal(restarts(), 0, 'the same source loading again is no new video');
  main.duration = 603; fire(main, 'durationchange'); assert.equal(restarts(), 0, 'a few seconds of difference is jitter');
  main.currentSrc = 'blob:https://example.org/two'; fire(main, 'loadstart'); assert.equal(restarts(), 1, 'another source: the page switched videos');
  main.duration = 90; fire(main, 'durationchange'); assert.equal(restarts() >= 1, true);
  const side = preview({ currentSrc: 'https://example.org/a.webm' }), second = setup({ videos: [side] });
  side.currentSrc = 'https://example.org/b.webm'; fire(side, 'loadstart');
  assert.equal(second.sentMessages.filter(message => message.restart === true).length, 0, 'a looping preview changing its clip is not a switch');
});
test('while the pointer is on the button, its words changing width (a language arriving) keep its right edge where it was', () => {
  const main = video(), app = setup({ videos: [main] }), [host] = app.live(), bar = app.bar(host);
  app.hover(host, true); const edge = parseFloat(bar.style.left) + bar.offsetWidth;
  bar.offsetWidth = 90; app.tick(400);
  assert.equal(parseFloat(bar.style.left) + bar.offsetWidth, edge, 'right edge unchanged');
});