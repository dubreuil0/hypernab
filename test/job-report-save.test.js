import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { reportable, reportFileName } from '../public/report.js';

const { saveReport, suggestedName } = createRequire(import.meta.url)('../desktop/report-save.cjs');
const user = os.userInfo().username;
const folder = t => { const dir = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}/Temp/opencode` : os.tmpdir(), 'hypernab-report-save-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const text = 'Hypernab report\r\nstep read | code ECONNRESET\r\nçğş ✓ unicode\r\n';

test('save: the user picks the place in the system dialog; the file is the preview byte for byte (UTF-8, no BOM, Windows line ends) and the answer carries no path', async t => {
  const dir = folder(t), target = path.join(dir, 'chosen.txt'), asked = [];
  const dialog = { showSaveDialog: async (_window, options) => { asked.push(options); return { canceled: false, filePath: target }; } };
  const answer = await saveReport({ text: text.replace(/\r\n/g, '\n'), name: 'hypernab-rapor-20261218-1403.txt' }, { dialog, window: null, documents: dir });
  assert.deepEqual(answer, { saved: true });
  const bytes = fs.readFileSync(target); assert.equal(bytes.toString('utf8'), text); assert.ok(!(bytes[0] === 0xef && bytes[1] === 0xbb), 'no byte-order mark');
  assert.equal(path.basename(asked[0].defaultPath), 'hypernab-rapor-20261218-1403.txt'); assert.ok(!JSON.stringify(answer).includes(dir));
});

test('save: cancelling the dialog writes nothing; a bad suggested name is replaced by a safe one; a huge or non-text value is refused', async t => {
  const dir = folder(t), asked = [];
  const cancel = { showSaveDialog: async (_window, options) => { asked.push(options); return { canceled: true }; } };
  assert.deepEqual(await saveReport({ text, name: '..\\..\\evil.bat' }, { dialog: cancel, window: null, documents: dir }), { canceled: true });
  assert.deepEqual(fs.readdirSync(dir), [], 'nothing was written');
  assert.match(path.basename(asked[0].defaultPath), /^hypernab-rapor-\d{8}-\d{4}\.txt$/); assert.ok(asked[0].defaultPath.startsWith(dir));
  for (const bad of [{ text: 5 }, { text: 'x'.repeat(401 * 1024) }, null]) assert.deepEqual(await saveReport(bad, { dialog: cancel, window: null, documents: dir }), { failed: 'INVALID' });
});

test('save: a write that fails (no permission, disk full) answers with the error code only; the text stays in the window', async t => {
  const dir = folder(t), dialog = { showSaveDialog: async () => ({ canceled: false, filePath: path.join(dir, `${user}-report.txt`) }) };
  for (const code of ['EACCES', 'ENOSPC', 'EPERM']) {
    const answer = await saveReport({ text }, { dialog, window: null, documents: dir, writeFile: async () => { throw Object.assign(new Error(`${code}: failed, open '${dir}\\file'`), { code }); } });
    assert.deepEqual(answer, { failed: code }); assert.ok(!JSON.stringify(answer).includes(user) && !JSON.stringify(answer).includes(dir));
  }
  assert.deepEqual(await saveReport({ text }, { dialog, window: null, documents: dir, writeFile: async () => { throw new Error('odd'); } }), { failed: 'ERROR' });
});

test('the file name: report, date and time; the window and the main process build the same pattern', () => {
  const when = new Date(2026, 11, 5, 9, 7);
  assert.equal(reportFileName(when), 'hypernab-rapor-20261205-0907.txt'); assert.equal(suggestedName(when), reportFileName(when));
});

test('which rows get the Report button: failed, cancelled and interrupted always; running or waiting ones only after a retry; finished ones never', () => {
  for (const status of ['failed', 'cancelled', 'interrupted']) assert.equal(reportable({ status }), true);
  assert.equal(reportable({ status: 'running', recovery: [] }), false); assert.equal(reportable({ status: 'running' }), false);
  assert.equal(reportable({ status: 'running', recovery: [{ event: 'transfer-observed' }] }), false);
  for (const event of ['hls-retry', 'automatic-retry', 'probe-retry', 'source-refresh', 'connection-limit']) assert.equal(reportable({ status: 'running', recovery: [{ event }] }), true);
  assert.equal(reportable({ status: 'completed', recovery: [{ event: 'hls-retry' }] }), false); assert.equal(reportable({ status: 'held' }), false);
});

test('window markup: the report window and its buttons use the design-system parts, every button has an icon, the text is read-only and left to right', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const dialog = /<dialog id="report-dialog"[\s\S]*?<\/dialog>/.exec(html)[0];
  for (const id of ['report-save', 'report-copy', 'report-close']) assert.match(dialog, new RegExp(`<button class="btn[^"]*" id="${id}" type="button"><svg class="ic"><use href="#i-[a-z]+"/></svg>`));
  assert.match(dialog, /<textarea class="input" id="report-text" dir="ltr" readonly/); assert.match(html, /<symbol id="i-report"/);
  assert.ok(!/<(?:select|input type="(?:checkbox|date)")[^>]*>/.test(dialog.replace(/<select id="report-attempt"/, '')), 'no raw control besides the picker');
  const strings = fs.readFileSync(new URL('../public/strings.js', import.meta.url), 'utf8'), keys = [...dialog.matchAll(/data-i18n(?:-aria)?="(rep\.[^"]+)"/g)].map(match => match[1]);
  assert.ok(keys.length >= 6); for (const key of keys) assert.equal((strings.match(new RegExp(`'${key.replace(/\./g, '\\.')}':`, 'g')) || []).length, 2, `${key} in English and Turkish`);
});
