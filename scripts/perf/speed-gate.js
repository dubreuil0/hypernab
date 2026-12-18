// The speed gate of a release (CPU is judged on the MEDIAN of the runs; p25 and min are shown, and an A/A run - the same folder as --old and --new - shows the noise floor of the method): the SAME downloads run on two versions of the engine, turn by turn (A B A B ...), each in a fresh process, and the
// healthy-download numbers are compared. Accepted only when speed is at least 97 % and CPU and memory are at most 103 % of the old version.
// Scenarios: a clean local HLS (600 pieces, no errors), a real public HLS stream, a real public big file (parallel ranges).
// Usage: node scripts/perf/speed-gate.js --old <folder of the old version> --new <folder of the new version> [--rounds 3]
//          [--scenarios local-hls,local-http,real-hls,real-http] [--hls-url <master.m3u8>] [--http-url <file>] [--segments 40]
// The old version can be made with: git archive HEAD src public package.json | tar -x -C <folder>   (tools are not needed: ffmpeg is faked).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at >= 0 ? process.argv[at + 1] : fallback; };
const oldRoot = arg('old'), newRoot = arg('new', path.resolve(import.meta.dirname, '../..'));
if (!oldRoot) throw new Error('--old <folder of the old version> is required');
const rounds = Number(arg('rounds', 3)), scenarios = arg('scenarios', 'local-hls,real-hls,real-http').split(',');
const hlsUrl = arg('hls-url', 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'), httpUrl = arg('http-url', 'https://proof.ovh.net/files/100Mb.dat');
const segments = Number(arg('segments', 40)), runner = path.join(import.meta.dirname, 'speed-gate-run.js');

// A local server standing in for the internet: an optional shared bandwidth limit (--rate-mb, MB/s over all connections) and an added
// delay before every answer (--latency-ms). Without them it is as fast as the machine allows. It runs in THIS process; the CPU of a run is
// read inside the engine's own process (speed-gate-run.js), so the server never counts.
const rate = Number(arg('rate-mb', 0)) * 1048576, latency = Number(arg('latency-ms', 0)), fileMB = Number(arg('file-mb', 300)), localSegments = Number(arg('local-segments', 600));
const piece = Buffer.alloc(1024 * 1024, 7), FILE = fileMB * 1048576;
let nextFree = 0; // the shared link: every chunk takes its turn
const paced = (chunk, send) => { if (!rate) return send(); const now = performance.now(), at = Math.max(now, nextFree); nextFree = at + chunk.length / rate * 1000; setTimeout(send, at - now); };
function sendBody(res, length) {
  let left = length;
  const next = () => { if (left <= 0) return res.end(); const chunk = piece.subarray(0, Math.min(65536, left)); left -= chunk.length; paced(chunk, () => { if (res.write(chunk)) next(); else res.once('drain', next); }); };
  next();
}
const server = http.createServer((req, res) => {
  const answer = () => {
    if (req.url === '/file.bin') {
      const range = /^bytes=(\d+)-(\d+)?$/.exec(req.headers.range || ''); const start = range ? Number(range[1]) : 0, end = range && range[2] ? Math.min(Number(range[2]), FILE - 1) : FILE - 1;
      res.writeHead(range ? 206 : 200, { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, ETag: '"fixed"', ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + FILE } : {}) });
      return sendBody(res, end - start + 1);
    }
    res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Content-Length': piece.length }); sendBody(res, piece.length);
  };
  if (latency) setTimeout(answer, latency); else answer();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const run = (root, scenario) => new Promise(resolve => {
  const parameters = scenario === 'local-hls' ? { port, segments: localSegments, connections: 8 } : scenario === 'real-hls' ? { url: hlsUrl, segments, connections: 8 } : scenario === 'local-http' ? { port, connections: 8 } : { url: httpUrl, connections: 8 };
  const child = spawn(process.execPath, [runner, root, scenario, JSON.stringify(parameters)], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  let out = ''; child.stdout.on('data', chunk => { out += chunk; });
  child.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').at(-1))); } catch { resolve({ error: 'no result' }); } });
});

const results = [];
for (const scenario of scenarios) {
  for (let round = 0; round < rounds; round++) {
    for (const [label, root] of [['old', oldRoot], ['new', newRoot]]) { // A B A B A B
      const result = await run(root, scenario); results.push({ label, round, ...result });
      const text = result.error ? 'ERROR ' + result.error
        : result.mbPerSecond.toFixed(2) + ' MB/s  ' + result.seconds.toFixed(1) + ' s  cpu ' + result.cpuMsPerMB.toFixed(1) + ' ms/MB  rss peak ' + result.rssPeakMB.toFixed(0) + ' MB mean ' + result.rssMeanMB.toFixed(0) + ' MB';
      console.log(scenario + ' #' + (round + 1) + ' ' + label + ': ' + text);
    }
  }
}
server.close();
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const median = values => { const s = [...values].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }; // CPU time is read in 15 ms steps: one odd run must not decide

const rows = [], failures = [];
for (const scenario of scenarios) {
  const quantile = (values, q) => { const s = [...values].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; }; // noise only ever ADDS CPU: the low quartile and the minimum show the code's own cost
const cpuOf = (scenario, label, q) => quantile(results.filter(r => r.scenario === scenario && r.label === label && !r.error).map(r => r.cpuMsPerMB), q);
const pick = (label, key) => (key === 'cpuMsPerMB' ? median : mean)(results.filter(r => r.scenario === scenario && r.label === label && !r.error).map(r => r[key]));
  const row = { scenario, speed: pick('new', 'mbPerSecond') / pick('old', 'mbPerSecond') * 100, cpu: pick('new', 'cpuMsPerMB') / pick('old', 'cpuMsPerMB') * 100, rssPeak: pick('new', 'rssPeakMB') / pick('old', 'rssPeakMB') * 100, rssMean: pick('new', 'rssMeanMB') / pick('old', 'rssMeanMB') * 100,
    cpuP25: cpuOf(scenario, 'new', 0.25) / cpuOf(scenario, 'old', 0.25) * 100, cpuMin: cpuOf(scenario, 'new', 0) / cpuOf(scenario, 'old', 0) * 100, oldMbps: pick('old', 'mbPerSecond'), newMbps: pick('new', 'mbPerSecond') };
  rows.push(row);
  if (!(row.speed >= 97 && row.cpu <= 103 && row.rssPeak <= 103 && row.rssMean <= 103)) failures.push(scenario);
}
console.log('\nscenario     old MB/s  new MB/s  speed %  CPUmed %  CPUp25 %  CPUmin %  RSS peak %  RSS mean %');
for (const r of rows) console.log(`${r.scenario.padEnd(12)} ${r.oldMbps.toFixed(2).padStart(8)}  ${r.newMbps.toFixed(2).padStart(8)}  ${r.speed.toFixed(1).padStart(7)}  ${r.cpu.toFixed(1).padStart(8)}  ${r.cpuP25.toFixed(1).padStart(8)}  ${r.cpuMin.toFixed(1).padStart(8)}  ${r.rssPeak.toFixed(1).padStart(10)}  ${r.rssMean.toFixed(1).padStart(10)}`);
const outFile = path.join(process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}/Temp/opencode` : os.tmpdir(), `speed-gate-${Date.now()}.json`);
fs.writeFileSync(outFile, JSON.stringify({ rounds, results, rows }, null, 2));
console.log(`\n${failures.length ? `NOT ACCEPTED: ${failures.join(', ')}` : 'ACCEPTED: speed >= 97 %, CPU and memory <= 103 % in every scenario'} (details: ${outFile})`);
process.exitCode = failures.length ? 1 : 0;
