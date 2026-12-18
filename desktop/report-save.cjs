const fs = require('node:fs');
const path = require('node:path');

// "Save as file…" of the error report. The window supplies only the text (already shown to the user) and a suggested name; the folder
// and the file name are chosen by the user in the system's own save dialog, and the main process writes the file. Nothing is written
// when the dialog is cancelled. The path is never sent back to the page (a report must not carry a folder or a user name).
const MAX_BYTES = 400 * 1024;
const NAME = /^hypernab-rapor-\d{8}-\d{4}\.txt$/;

function suggestedName(now = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `hypernab-rapor-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.txt`;
}

// value: { text, name }. Returns { saved: true } | { canceled: true } | { failed: '<error code>' }; the text stays in the window either way.
async function saveReport(value, { dialog, window, documents, writeFile = fs.promises.writeFile } = {}) {
  const text = typeof value?.text === 'string' ? value.text : null;
  if (text === null || Buffer.byteLength(text) > MAX_BYTES) return { failed: 'INVALID' };
  const name = NAME.test(String(value.name)) ? value.name : suggestedName();
  const answer = await dialog.showSaveDialog(window, { defaultPath: path.join(documents, name), filters: [{ name: 'TXT', extensions: ['txt'] }], properties: ['showOverwriteConfirmation'] });
  if (answer.canceled || !answer.filePath) return { canceled: true };
  try {
    // Plain UTF-8 without a byte-order mark, Windows line ends.
    await writeFile(answer.filePath, text.replace(/\r?\n/g, '\r\n'), { encoding: 'utf8' });
    return { saved: true };
  } catch (error) { return { failed: /^[A-Z0-9_]{3,20}$/.test(String(error?.code)) ? error.code : 'ERROR' }; }
}
module.exports = { saveReport, suggestedName };
