// Keeps the engine (the Node child that holds the queue and serves the window) alive while the app runs.
// The main process only talks to it through the injected parts, so the rules are testable with fake processes and timers.
//   spawnEngine() -> child process (has exitCode, on('exit'), on('error'))
//   probe()       -> Promise<{ instanceId } | null>   the authenticated /api/status of OUR data directory
//   otherListener() -> Promise<boolean>               something answers on the port but is not ours
// Rules: never a second engine while one of ours is alive; an engine that stops without the app quitting is started again after
// 1 s, 2 s, 5 s, 10 s, then every 30 s, without limit; a port still held during a relaunch (old engine closing) is simply waited out.
const RETRY_DELAYS = [1000, 2000, 5000, 10000, 30000];
const BOOT_ATTEMPTS = 80, BOOT_STEP = 150;
// A tiny local diagnostic log: one line per event, only fixed words, codes and numbers (never engine output, addresses, paths or titles).
const SAFE_LINE = /^[A-Za-z0-9 #._:=-]{1,80}$/, MAX_LINES = 200, MAX_BYTES = 32 * 1024;
function eventFileLog(file, fs, clock = () => new Date().toISOString()) {
  return text => {
    const line = `${clock()} ${SAFE_LINE.test(String(text)) ? text : 'invalid-event'}`;
    let lines = [];
    try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch { /* first line */ }
    lines.push(line);
    lines = lines.slice(-MAX_LINES);
    let out = lines.join('\n') + '\n';
    while (Buffer.byteLength(out) > MAX_BYTES && lines.length > 1) { lines.shift(); out = lines.join('\n') + '\n'; }
    fs.writeFileSync(file + '.tmp', out); fs.renameSync(file + '.tmp', file);
  };
}
const codeOf = e => (e && typeof e.code === 'string' && /^[A-Z0-9_]{1,30}$/.test(e.code) ? e.code : 'ERR');

class EngineSupervisor {
  constructor({ spawnEngine, probe, otherListener = async () => false, isQuitting = () => false, onCleanExit = () => {}, onState = () => {}, onError = () => {}, eventLog = () => {},
    timers = { setTimeout, clearTimeout }, delays = RETRY_DELAYS, bootAttempts = BOOT_ATTEMPTS, bootStep = BOOT_STEP, busyWaitMs = 20000, now = () => Date.now() }) {
    Object.assign(this, { eventLog, spawnEngine, probe, otherListener, isQuitting, onCleanExit, onState, onError, timers, delays, bootAttempts, bootStep, busyWaitMs, now });
    this.child = null; this.owned = false; this.instanceId = undefined; this.state = 'stopped'; this.failures = 0; this.timer = null; this.busy = false; this.error = null;
  }
  event(text) { try { this.eventLog(text); } catch { /* diagnostics must never break supervision */ } }
  set(state, error = null) { if (state === this.state && !error) return; this.state = state; this.error = error; this.event('state=' + state + (error ? ' reason=' + (/^[a-z]+$/.test(error) ? error : 'error') : '')); try { this.onState(state, error); } catch { /* a listener must not break supervision */ } }
  sleep(ms) { return new Promise(resolve => this.timers.setTimeout(resolve, ms)); }
  async adopt() { const status = await this.probe().catch(() => null); if (!status) return false; this.instanceId = status.instanceId; this.failures = 0; if (!this.alive() && !this.adoptedOnly) { this.adoptedOnly = true; this.event('adopted-existing-engine'); } this.set('running'); return true; }
  alive() { return !!this.child && this.child.exitCode === null; }
  // First start: resolves when the engine answers, throws (cause as the message) when it cannot be started.
  async start(otherEngineError) {
    this.set('starting');
    if (await this.adopt()) { this.watch(); return; }
    const until = this.now() + this.busyWaitMs;
    while (await this.otherListener()) { // a closing old engine frees the port within moments; a foreign one never does
      if (this.now() >= until) { this.set('down', 'other'); throw otherEngineError; }
      await this.sleep(500);
      if (await this.adopt()) { this.watch(); return; }
    }
    const error = await this.launch();
    if (error) { this.stop(); this.set('down', 'start'); throw error; }
    this.watch();
  }
  // Starts a child and waits until it answers. Returns an Error when it did not come up (the child exiting is also reported through exit handling).
  async launch() {
    if (this.alive()) return null; // never two engines on the same data
    let spawnError = null;
    const child = this.spawnEngine();
    this.child = child; this.owned = true;
    this.adoptedOnly = false; this.event('spawned'); child.on('error', e => { spawnError = e; this.event('spawn-error '+codeOf(e)); });
    child.on('exit', code => this.exited(child, code));
    for (let i = 0; i < this.bootAttempts; i++) {
      if (spawnError) return spawnError;
      if (child.exitCode !== null && child.exitCode !== undefined) return new Error('engine exited ' + child.exitCode);
      if (await this.adopt()) return null;
      await this.sleep(this.bootStep);
    }
    return new Error('engine did not answer');
  }
  exited(child, code) {
    if (child !== this.child) return;
    this.child = null; this.event('own-child-exited code='+(Number.isInteger(code) ? code : 'none'));
    if (this.halted || this.isQuitting()) return;
    if (code === 0) { this.set('stopped'); this.onCleanExit(); return; } // an explicit shutdown (Native messaging) closes the app with it
    this.set('restarting'); this.schedule();
  }
  // Watchdog: also covers an adopted engine that vanished (the old instance's engine closing during a relaunch) and a failed restart.
  watch() { if (!this.watching) { this.watching = true; this.arm(); } }
  arm() {
    this.timers.clearTimeout(this.watchTimer);
    this.watchTimer = this.timers.setTimeout(() => this.check(), 2000); this.watchTimer?.unref?.();
  }
  async check() {
    try {
      if (this.isQuitting() || this.state === 'stopped') return;
      if (this.timer || this.checking) return;
      this.checking = true;
      if (await this.adopt()) return;
      if (this.alive()) return; // still booting or busy: its own exit will be handled
      if (this.adoptedOnly) { this.adoptedOnly = false; this.event('adopted-engine-vanished'); }
      this.set('restarting'); this.schedule(true);
    } finally { this.checking = false; if (this.watching && this.state !== 'stopped') this.arm(); }
  }
  schedule(immediateFirst = false) {
    if (this.timer || this.halted || this.isQuitting()) return;
    const delay = immediateFirst && this.failures === 0 ? 0 : this.delays[Math.min(this.failures, this.delays.length - 1)];
    this.failures++;
    this.timer = this.timers.setTimeout(async () => {
      this.timer = null;
      if (this.isQuitting()) return;
      if (await this.adopt()) return;
      this.event('restart #'+this.failures);
      if (await this.otherListener()) { this.event('port-busy'); this.set('restarting', 'busy'); this.schedule(); return; } // port not free yet
      let error = null;
      try { error = await this.launch(); } catch (e) { error = e; }
      if (error) { this.set('restarting', error.message); try { this.onError(error); } catch { /* ignore */ } if (!this.alive()) this.schedule(); }
    }, delay);
    this.timer?.unref?.();
  }
  stop() { this.halted = true; this.timers.clearTimeout(this.timer); this.timers.clearTimeout(this.watchTimer); this.timer = null; this.watching = false; this.set('stopped'); }
}
module.exports = { EngineSupervisor, RETRY_DELAYS, eventFileLog };
