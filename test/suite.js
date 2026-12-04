// Runs inside a real VS Code instance (see test/run.js).
const assert = require('assert');
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');

const puppeteer = require('puppeteer-core');

const fixtures = path.join(__dirname, 'fixtures');

// Finds the visible reader webview frame inside the VS Code window (via the debug port).
async function readerFrame(page) {
  for (let i = 0; i < 40; i++) {
    for (const f of page.frames()) {
      const ok = await f.evaluate(() => document.body?.dataset.ready === 'true' && document.visibilityState === 'visible' && !!document.getElementById('toolbar')).catch(() => false);
      if (ok) return f;
    }
    await sleep(250);
  }
  throw new Error('reader webview frame not found');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, what, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(200);
  }
  throw new Error('Timed out waiting for ' + what);
}

const readerTabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs)
  .filter((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.includes('mdReader'));

exports.run = async () => {
  const sample = vscode.Uri.file(path.join(fixtures, 'sample.md'));
  const ext = vscode.extensions.all.find((e) => e.packageJSON.name === 'light-md-reader');
  assert.ok(ext, 'extension loaded');
  await ext.activate();
  const cmds = await vscode.commands.getCommands(true);
  for (const c of ['mdReader.open', 'mdReader.exportHtml', 'mdReader.exportPdf']) assert.ok(cmds.includes(c), c);
  const kb = ext.packageJSON.contributes.keybindings[0];
  assert.strictEqual(kb.key, 'ctrl+alt+m');
  console.log('ok  commands and keybinding registered');

  // Open from an active editor (no uri argument), like the keyboard shortcut does.
  await vscode.window.showTextDocument(sample);
  await vscode.commands.executeCommand('mdReader.open');
  await waitFor(async () => (await vscode.commands.executeCommand('mdReader._panels')).some((p) => p.ready), 'reader ready');
  assert.strictEqual(readerTabs().length, 1);
  assert.strictEqual(readerTabs()[0].label, '📖 sample.md');
  console.log('ok  opens from active editor and webview finishes rendering');

  await vscode.commands.executeCommand('mdReader.open', sample);
  assert.strictEqual(readerTabs().length, 1, 'same file reuses the panel');

  // Real clicks inside the webview.
  const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:' + (process.env.MDR_DEBUG_PORT || 9333), defaultViewport: null });
  try {
    const [page] = (await browser.pages()).filter((p) => p.url().includes('workbench.html'));
    const fr = await readerFrame(page);
    await fr.evaluate(() => document.getElementById('alerts').scrollIntoView());
    await sleep(600);
    await fr.click('#toolbar [data-act="source"]');
    const ed = await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === sample.fsPath && vscode.window.activeTextEditor, 'source editor');
    assert.ok(Math.abs(ed.selection.active.line - 32) <= 2, 'cursor near the Alerts heading, got line ' + ed.selection.active.line);
    assert.notStrictEqual(ed.viewColumn, vscode.ViewColumn.One, 'opened beside the reader');
    console.log('ok  clicking ✎ in the webview opens the source at the reading position');
  } finally {
    browser.disconnect();
  }
  for (const t of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) {
    if (t.input instanceof vscode.TabInputText) await vscode.window.tabGroups.close(t);
  }
  console.log('ok  reopening reuses the panel');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mdr-vscode-'));
  const htmlOut = await vscode.commands.executeCommand('mdReader.exportHtml', path.join(tmp, 'sample.html'));
  const html = fs.readFileSync(htmlOut, 'utf8');
  assert.ok(html.includes('<svg') && html.includes('class="katex"') && html.includes('alert-note'), 'export has diagram, math, alerts');
  assert.ok(html.includes('<base href="file://'), 'images point back to source folder');
  assert.ok(/<input[^>]*checked/.test(html), 'checked task survives export');
  console.log('ok  export HTML ->', htmlOut, html.length, 'bytes');

  const pdfOut = await vscode.commands.executeCommand('mdReader.exportPdf', path.join(tmp, 'sample.pdf'));
  assert.strictEqual(fs.readFileSync(pdfOut).subarray(0, 5).toString(), '%PDF-');
  fs.copyFileSync(pdfOut, path.join(__dirname, '.out', 'vscode-export.pdf'));
  console.log('ok  export PDF  ->', pdfOut, fs.statSync(pdfOut).size, 'bytes');

  // Live update: edit the document in memory, export again, check the new text is there.
  const doc = await vscode.workspace.openTextDocument(sample);
  const edit = new vscode.WorkspaceEdit();
  edit.insert(sample, new vscode.Position(1, 0), '\nLIVE-EDIT-MARKER\n');
  await vscode.workspace.applyEdit(edit);
  await sleep(1000);
  const html2 = fs.readFileSync(await vscode.commands.executeCommand('mdReader.exportHtml', path.join(tmp, 'live.html')), 'utf8');
  assert.ok(html2.includes('LIVE-EDIT-MARKER'), 'reader re-rendered after edit');
  await vscode.window.showTextDocument(doc);
  await vscode.commands.executeCommand('workbench.action.files.revert');
  assert.ok(!doc.isDirty);
  console.log('ok  live update while editing');

  await vscode.commands.executeCommand('mdReader.open', vscode.Uri.file(path.join(fixtures, 'other.md')));
  await waitFor(async () => (await vscode.commands.executeCommand('mdReader._panels')).filter((p) => p.ready).length === 2, 'second reader');
  assert.strictEqual(readerTabs().length, 2);
  console.log('ok  second file opens in its own reader');

  // sample.md's reader is now hidden (its webview is unloaded). Edit it, then bring it back.
  const edit2 = new vscode.WorkspaceEdit();
  edit2.insert(sample, new vscode.Position(1, 0), '\nEDITED-WHILE-HIDDEN\n');
  await vscode.workspace.applyEdit(edit2);
  await sleep(500);
  await vscode.commands.executeCommand('mdReader.open', sample);
  await sleep(1500);
  const html3 = fs.readFileSync(await vscode.commands.executeCommand('mdReader.exportHtml', path.join(tmp, 'hidden.html')), 'utf8');
  assert.ok(html3.includes('EDITED-WHILE-HIDDEN'), 'hidden reader catches up when shown again');
  assert.ok(html3.includes('<svg'), 'diagram rendered after reload');
  await vscode.window.showTextDocument(doc);
  await vscode.commands.executeCommand('workbench.action.files.revert');
  console.log('ok  hidden reader is reloaded with latest content');

  // Explorer shortcut: no uri and an unrelated active editor; the Explorer selection wins.
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await vscode.commands.executeCommand('revealInExplorer', vscode.Uri.file(path.join(fixtures, 'other.md')));
  await vscode.commands.executeCommand('workbench.files.action.focusFilesExplorer');
  await sleep(300);
  await vscode.env.clipboard.writeText('KEEP-ME');
  await vscode.commands.executeCommand('mdReader.open', { fromExplorer: true });
  await waitFor(async () => readerTabs().some((t) => t.label === '📖 other.md'), 'reader from explorer');
  assert.strictEqual(await vscode.env.clipboard.readText(), 'KEEP-ME', 'clipboard restored');
  console.log('ok  opens the file selected in the Explorer');
};
