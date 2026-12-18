// One measured download of the speed gate (scripts/perf/speed-gate.js starts this once per measurement, in a fresh process, so each run's
// memory and CPU stand alone). It loads the engine from ANY source folder (an older version next to the working tree), runs one scenario and
// prints one JSON line: seconds, bytes, MB/s, CPU milliseconds of this process, CPU per MB, peak and mean RSS.
// Usage (by the gate): node speed-gate-run.js <root-of-the-version> <local-hls|real-hls|real-http> '<json parameters>'
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [rootArg, scenario, rawParameters = '{}'] = process.argv.slice(2);
try { os.setPriority(0, os.constants.priority.PRIORITY_HIGH); } catch { /* not allowed: measured at normal priority */ } // fewer scheduling hiccups in the CPU figure
const root = path.resolve(rootArg), parameters = JSON.parse(rawParameters);
const load = name => import(pathToFileURL(path.join(root, 'src', name)).href);
const { downloadHls } = await load('hls-download.js'), { requestRemote } = await load('network.js'), { downloadParallel } = await load('transfer.js'), { readHls } = await load('hls.js');
const work = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}/Temp/opencode` : os.tmpdir(), 'hypernab-speed-gate-'));
const samples = []; const sampler = setInterval(() => samples.push(process.memoryUsage().rss), 50);
const cpuStart = process.cpuUsage(), started = performance.now();
let bytes = 0;
try {
  const signal = AbortSignal.timeout(600000);
  if (scenario === 'local-hls' || scenario === 'real-hls') {
    // the merge step is replaced by an instant fake: the gate measures the download, which is what the change touches
    const spawn = (_exe, args) => { const child = new EventEmitter(); child.stderr = new PassThrough(); fs.writeFileSync(args.at(-1), 'merged'); setImmediate(() => child.emit('close', 0)); return child; };
    let playlist, request;
    if (scenario === 'local-hls') {
      playlist = { variants: [], audios: [], subtitles: [], map: null, live: false, segments: Array.from({ length: parameters.segments }, (_, i) => ({ url: `http://127.0.0.1:${parameters.port}/s${i}.ts`, duration: 2 })) };
      const agent = new http.Agent({ keepAlive: true, maxSockets: 16 });
      request = (url, requestSignal) => new Promise((resolve, reject) => { const req = http.get(url, { agent, signal: requestSignal }, response => resolve({ response })); req.on('error', reject); });
    } else {
      request = (url, requestSignal, headers) => requestRemote(url, requestSignal, headers);
      const master = await readHls({ url: parameters.url, signal, request });
      const best = [...master.variants].filter(v => v.height <= (parameters.maxHeight || 720)).sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0))[0] || master.variants[0];
      const media = await readHls({ url: best.url, signal, request });
      playlist = { ...media, segments: media.segments.slice(0, parameters.segments || 40) };
    }
    const result = await downloadHls({ sources: [{ url: parameters.url || 'http://127.0.0.1/list.m3u8', hlsPlaylist: playlist }], directory: work, toolsDirectory: work, signal, request, connections: parameters.connections || 8, spawn,
      onProgress: (received, _active, metrics) => { bytes = Math.max(bytes, metrics?.networkBytes || received); } });
    void result;
  } else if (scenario === 'local-http') {
    // a local server with byte ranges: no internet limit, so the CPU of the transfer code itself shows
    const agent = new http.Agent({ keepAlive: true, maxSockets: 16 });
    const request = (url, requestSignal, headers) => new Promise((resolve, reject) => { const req = http.get(url, { agent, headers, signal: requestSignal }, response => resolve({ response, url: new URL(url) })); req.on('error', reject); });
    const destination = path.join(work, 'file.bin');
    await downloadParallel({ url: `http://127.0.0.1:${parameters.port}/file.bin`, destination, sourceKey: 'speed-gate', signal, connections: parameters.connections || 8, request, onProgress: p => { bytes = Math.max(bytes, p.received || 0); } });
    bytes = fs.statSync(destination).size;
  } else if (scenario === 'real-http') {
    const destination = path.join(work, 'file.bin');
    await downloadParallel({ url: parameters.url, destination, sourceKey: 'speed-gate', signal, connections: parameters.connections || 8, request: (url, requestSignal, headers) => requestRemote(url, requestSignal, headers), onProgress: p => { bytes = Math.max(bytes, p.received || 0); } });
    bytes = fs.statSync(destination).size;
  } else throw new Error(`unknown scenario ${scenario}`);
  const seconds = (performance.now() - started) / 1000, cpu = process.cpuUsage(cpuStart), cpuMs = (cpu.user + cpu.system) / 1000;
  clearInterval(sampler);
  console.log(JSON.stringify({ scenario, root: path.basename(root), seconds, bytes, mbPerSecond: bytes / 1048576 / seconds, cpuMs, cpuMsPerMB: cpuMs / (bytes / 1048576), rssPeakMB: Math.max(...samples) / 1048576, rssMeanMB: samples.reduce((a, b) => a + b, 0) / samples.length / 1048576 }));
} catch (error) { clearInterval(sampler); console.log(JSON.stringify({ scenario, error: String(error?.message || error) })); process.exitCode = 1; }
finally { fs.rmSync(work, { recursive: true, force: true }); }
