import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { scrub, scrubLines, hostOnly, isHostName, token } from '../src/report-redact.js';

// The private things are made from this machine's own values, so no real name is written in the repository.
const user = os.userInfo().username, computer = os.hostname();
const secrets = [`C:\\Users\\${user}\\Videos\\private-folder\\clip.mp4`, 'token=abc123SECRET456', 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature', 'Cookie: sid=zzTOPSECRETzz; other=1',
  'someone@example.org', '192.168.1.77', '203.0.113.9', '2001:db8:85a3::8a2e:370:7334', 'https://cdn.example.org/a/b/c/segment.ts?sig=SIGNEDVALUE&exp=99#frag', 'AbCdEf0123456789AbCdEf0123456789'];

test('every kind of private text is removed from one string', () => {
  const text = scrub(`failed on\n${secrets.join('\n')}\nfor ${user} at ${computer}`, { max: 2000 }); // a header value runs to the end of its line, so each secret has its own line
  for (const secret of ['private-folder', 'abc123SECRET456', 'eyJhbGci', 'zzTOPSECRETzz', 'someone@example.org', '192.168.1.77', '203.0.113.9', '8a2e:370', 'SIGNEDVALUE', 'sig=', '/a/b/c', 'AbCdEf0123456789AbCdEf0123456789', 'Users']) assert.ok(!text.includes(secret), `${secret} survived in: ${text}`);
  assert.ok(!new RegExp(user, 'i').test(text), 'the Windows user name survived');
  assert.ok(text.includes('<cdn.example.org>'), 'an address is reduced to its host');
  assert.ok(text.includes('clip.mp4') && text.includes('[folder]'), 'a path keeps only its file name');
});

test('an address becomes its host; a sentence after a path is not eaten; error codes are not mistaken for ids', () => {
  assert.equal(scrub('GET https://media.example.org:443/x/y?token=abc failed'), 'GET <media.example.org> failed');
  assert.equal(scrub(`could not write ${['C:', 'Users', 'Someone Else', 'Videos', 'movie.mp4'].join('\\')} because the disk is full`), 'could not write [folder]\\movie.mp4 because the disk is full');
  assert.equal(scrub('ERR_STREAM_PREMATURE_CLOSE and UND_ERR_CONNECT_TIMEOUT'), 'ERR_STREAM_PREMATURE_CLOSE and UND_ERR_CONNECT_TIMEOUT');
  assert.equal(scrub('yt-dlp 2026.08.19 on Windows 10.0.26100'), 'yt-dlp 2026.08.19 on Windows 10.0.26100');
});

test('the stderr tail: the last lines only, each scrubbed, never longer than the limit', () => {
  const stderr = Array.from({ length: 30 }, (_, i) => `line ${i} https://x.example.org/p?token=${'t'.repeat(40)} C:\\Users\\${user}\\f${i}.mp4`).join('\r\n');
  const lines = scrubLines(stderr, { count: 20, max: 80 });
  assert.equal(lines.length, 20); assert.ok(lines[0].startsWith('line 10')); assert.ok(lines.every(line => line.length <= 80 && !line.includes('token=') && !line.includes(user)));
});

test('helpers: hostOnly never returns a path or credentials; isHostName and token refuse anything odd', () => {
  assert.equal(hostOnly('https://user:pw@Cdn.Example.org:8443/a?b=c'), 'cdn.example.org'); assert.equal(hostOnly('not an address'), '?');
  assert.ok(isHostName('a-b.example.org')); assert.ok(!isHostName('a b.example.org') && !isHostName('x/y') && !isHostName('x'.repeat(300)));
  assert.equal(token('ECONNRESET'), 'ECONNRESET'); assert.equal(token('a b'), null); assert.equal(token(12), null);
});
