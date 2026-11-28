import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DownloadQueue } from '../src/downloads.js';

function job(status, extra = {}) { return { id: randomUUID(), url: 'https://example.com/a.mp4', engine: 'direct', title: 'Test', status, received: 0, speed: 0, ...extra }; }
function open(t, jobs) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hypernab-quit-test-'));
  const stateFile = path.join(root, 'queue.json');
  if (jobs) { fs.writeFileSync(stateFile, JSON.stringify(jobs)); fs.writeFileSync(`${stateFile}.meta.json`, JSON.stringify({ order: 2 })); }
  const queue = new DownloadQueue({ directory: path.join(root, 'downloads'), stateFile, toolsDirectory: root, rangeRequest: async () => { throw new Error('no network in this test'); } });
  t.after(() => { queue.stop(); fs.rmSync(root, { recursive: true, force: true }); });
  return { queue, stateFile, root };
}

test('a pause sent while the app quits marks only running and waiting downloads; they wait again at the next start', t => {
  const running = job('running'), waiting = job('queued'), byUser = job('paused'), done = job('completed');
  const { queue, stateFile, root } = open(t, [running, waiting, byUser, done]);
  assert.deepEqual(queue.jobs.map(j => j.status), ['interrupted', 'interrupted', 'paused', 'completed'], 'a crash is not marked: nothing resumes by itself');
  queue.stopping = true; // keep the fake download from starting
  for (const j of queue.jobs) if (j.status === 'interrupted') j.status = 'queued';
  assert.deepEqual(queue.batch('pause', { all: true, onQuit: true }), { changed: 2, skipped: 2 });
  const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.deepEqual(saved.map(j => j.resumeOnStart === true), [true, true, false, false]);
  assert.deepEqual(saved.map(j => j.status), ['paused', 'paused', 'paused', 'completed']);
  queue.stop();
  const again = new DownloadQueue({ directory: path.join(root, 'downloads'), stateFile, toolsDirectory: root, rangeRequest: async () => { throw new Error('offline'); } });
  t.after(() => again.stop());
  again.stopping = true;
  const status = id => again.jobs.find(j => j.id === id).status;
  assert.equal(status(saved[0].id), 'queued'); assert.equal(status(saved[1].id), 'queued');
  assert.equal(status(saved[2].id), 'paused', 'a pause the user made stays paused');
  assert.ok(again.jobs.every(j => !('resumeOnStart' in j)), 'the mark is used once');
});

test('a normal pause, resume or cancel carries no quit mark, and onQuit must be exactly true', t => {
  const a = job('running'), b = job('queued', { resumeOnStart: true });
  const { queue } = open(t, [a, b]);
  queue.stopping = true;
  for (const j of queue.jobs) j.status = 'queued';
  queue.batch('pause', { all: true, onQuit: 'yes' });
  assert.ok(queue.jobs.every(j => j.resumeOnStart !== true));
  for (const j of queue.jobs) { j.status = 'paused'; j.resumeOnStart = true; }
  queue.batch('resume', { all: true });
  assert.ok(queue.jobs.every(j => !('resumeOnStart' in j)));
});
