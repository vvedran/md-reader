const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readerHtml } = require('./lib/template');
const exporter = require('./lib/export');
const { isSafeExternal } = require('./lib/links');

const panels = new Map(); // uri string -> ReaderPanel
let output;
const log = (msg) => output?.appendLine(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
const POS_KEY = 'mdReader.positions';
const MAX_POSITIONS = 300;

function activate(context) {
  output = vscode.window.createOutputChannel('Light MD Reader');
  context.subscriptions.push(output);
  const reg = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  reg('mdReader.open', async (uri) => {
    if (!(uri instanceof vscode.Uri)) {
      uri = uri?.fromExplorer ? await explorerSelection() : vscode.window.activeTextEditor?.document.uri;
    }
    if (!uri) {
      vscode.window.showWarningMessage('Light MD Reader: no Markdown file selected.');
      return;
    }
    await openReader(context, uri);
  });
  // Optional target uri lets tests skip the save dialog.
  reg('mdReader.exportHtml', (target) => activePanel()?.exportAs('html', target));
  reg('mdReader.exportPdf', (target) => activePanel()?.exportAs('pdf', target));
  // Test hook: deliver a message as if it came from the active reader's webview.
  reg('mdReader._message', (m) => activePanel()?.onMessage(m));
  reg('mdReader._panels', () => [...panels.values()].map((p) => ({ file: p.uri.fsPath, ready: p.ready })));
}

// Keybindings get no uri, and the API can't read the Explorer selection:
// copy its path through the clipboard, then put the clipboard back.
async function explorerSelection() {
  const saved = await vscode.env.clipboard.readText();
  try {
    await vscode.env.clipboard.writeText('');
    await vscode.commands.executeCommand('copyFilePath');
    const first = (await vscode.env.clipboard.readText()).split(/\r?\n/)[0].trim();
    return first ? vscode.Uri.file(first) : undefined;
  } finally {
    await vscode.env.clipboard.writeText(saved);
  }
}

function activePanel() {
  const all = [...panels.values()];
  const p = all.find((x) => x.panel.active) || all[all.length - 1];
  if (!p) vscode.window.showWarningMessage('Light MD Reader: no reader is open.');
  return p;
}

async function openReader(context, uri) {
  const key = uri.toString();
  const existing = panels.get(key);
  if (existing) {
    existing.panel.reveal();
    return existing;
  }
  const doc = await vscode.workspace.openTextDocument(uri);
  const p = new ReaderPanel(context, doc);
  panels.set(key, p);
  return p;
}

// Uses the built-in Markdown extension's renderer (markdown-it + highlight.js + KaTeX + mermaid blocks).
async function renderMarkdown(text) {
  try {
    await vscode.extensions.getExtension('vscode.markdown-language-features')?.activate();
    return await vscode.commands.executeCommand('markdown.api.render', text);
  } catch {
    const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return `<pre style="white-space:pre-wrap">${esc}</pre>`;
  }
}

class ReaderPanel {
  constructor(context, doc) {
    this.context = context;
    this.uri = doc.uri;
    this.ready = false;
    this.disposables = [];
    this.pending = new Map(); // export request id -> resolver
    const roots = [vscode.Uri.file(this.dir), vscode.Uri.joinPath(context.extensionUri, 'media')];
    for (const f of vscode.workspace.workspaceFolders || []) roots.push(f.uri);

    this.panel = vscode.window.createWebviewPanel(
      'mdReader',
      '📖 ' + path.basename(this.uri.fsPath),
      vscode.ViewColumn.Active,
      { enableScripts: true, enableFindWidget: true, localResourceRoots: roots }
    );
    this.panel.iconPath = new vscode.ThemeIcon('book');

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    // Hidden readers are unloaded to save memory; when shown again, send the latest content.
    this.panel.onDidChangeViewState(() => this.panel.visible && this.update(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage((m) => this.onMessage(m), null, this.disposables);

    let timer;
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() !== this.uri.toString()) return;
      clearTimeout(timer);
      timer = setTimeout(() => this.update(), 250);
    }, null, this.disposables);

    this.init();
  }

  get dir() {
    return path.dirname(this.uri.fsPath);
  }

  // VS Code closes documents that no editor shows (after ~3 min), so never keep the object around.
  doc() {
    return vscode.workspace.openTextDocument(this.uri);
  }

  async init() {
    const webview = this.panel.webview;
    const positions = this.context.globalState.get(POS_KEY, {});
    webview.html = readerHtml({
      cspSource: webview.cspSource,
      media: (f) => webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', f)),
      base: webview.asWebviewUri(vscode.Uri.file(this.dir)) + '/',
      nonce: crypto.randomBytes(16).toString('base64'),
      state: {
        settings: this.context.globalState.get('mdReader.settings', {}),
        line: positions[this.uri.fsPath]?.line ?? 0,
      },
      body: await renderMarkdown((await this.doc()).getText()),
    });
  }

  async update() {
    if (!this.panel.visible) return;
    const html = await renderMarkdown((await this.doc()).getText());
    if (!this.disposed) this.panel.webview.postMessage({ type: 'update', html });
  }

  // Asks the webview for its rendered article (so mermaid diagrams are already SVG), then writes the file.
  async exportAs(format, target) {
    const base = this.uri.fsPath.replace(/\.(md|markdown)$/i, '');
    let out = target instanceof vscode.Uri ? target : typeof target === 'string' ? vscode.Uri.file(target) : undefined;
    if (!out) {
      out = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(`${base}.${format}`),
        filters: format === 'pdf' ? { PDF: ['pdf'] } : { HTML: ['html'] },
      });
      if (!out) return;
    }
    const id = crypto.randomUUID();
    const reply = new Promise((resolve, reject) => {
      this.pending.set(id, resolve);
      setTimeout(() => this.pending.delete(id) && reject(new Error('Reader did not respond')), 15000);
    });
    this.panel.webview.postMessage({ type: 'requestExport', id, format });
    const { html, settings } = await reply;

    const title = path.basename(this.uri.fsPath);
    try {
      if (format === 'html') {
        // Saved next to the .md file, relative image paths keep working; elsewhere point them back at the source folder.
        const sameDir = path.dirname(out.fsPath) === this.dir;
        const baseHref = sameDir ? undefined : vscode.Uri.file(this.dir + path.sep).toString();
        fs.writeFileSync(out.fsPath, exporter.standaloneHtml({ title, body: html, settings, baseHref }));
      } else {
        const browser = exporter.findBrowser(vscode.workspace.getConfiguration('mdReader').get('browserPath'));
        if (!browser) throw new Error('No Chrome/Chromium/Brave/Edge found. Set "mdReader.browserPath" in settings.');
        const pdfHtml = exporter.standaloneHtml({
          title, body: html, settings: { ...settings, theme: 'paper' },
          baseHref: vscode.Uri.file(this.dir + path.sep).toString(), fontsBase: exporter.localFontsBase,
        });
        await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: 'Exporting PDF…' },
          () => exporter.printPdf({ browser, html: pdfHtml, outFile: out.fsPath })
        );
      }
    } catch (e) {
      vscode.window.showErrorMessage('Light MD Reader: ' + e.message);
      throw e;
    }
    if (!target) {
      vscode.window.showInformationMessage(`Exported ${path.basename(out.fsPath)}`, 'Open').then((a) => {
        if (a) vscode.env.openExternal(out);
      });
    }
    return out.fsPath;
  }

  async onMessage(m) {
    log(`message ${m.type}` + (m.type === 'source' ? ` line=${m.line}` : ''));
    try {
      await this.handle(m);
    } catch (e) {
      log(`error handling ${m.type}: ${e.stack || e}`);
      vscode.window.showErrorMessage(`Light MD Reader: ${e.message || e}`);
    }
  }

  async handle(m) {
    switch (m.type) {
      case 'ready':
        this.ready = true;
        break;
      case 'settings':
        await this.context.globalState.update('mdReader.settings', m.settings);
        break;
      case 'pos': {
        const all = { ...this.context.globalState.get(POS_KEY, {}) };
        delete all[this.uri.fsPath];
        all[this.uri.fsPath] = { line: m.line };
        // Keep only the most recently read files.
        const keys = Object.keys(all);
        for (const k of keys.slice(0, Math.max(0, keys.length - MAX_POSITIONS))) delete all[k];
        await this.context.globalState.update(POS_KEY, all);
        break;
      }
      case 'export':
        this.pending.get(m.id)?.(m);
        this.pending.delete(m.id);
        break;
      case 'exportCmd':
        this.exportAs(m.format).catch(() => {});
        break;
      case 'copy':
        await vscode.env.clipboard.writeText(m.text);
        break;
      case 'source': {
        const doc = await this.doc();
        const pos = new vscode.Position(Math.max(0, Math.min(m.line || 0, doc.lineCount - 1)), 0);
        await vscode.window.showTextDocument(doc, {
          viewColumn: vscode.ViewColumn.Beside,
          selection: new vscode.Range(pos, pos),
        });
        vscode.window.activeTextEditor?.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.AtTop);
        break;
      }
      case 'external':
        // Only web/mail links; command: or vscode: URIs from a markdown file must never run.
        if (isSafeExternal(m.href)) await vscode.env.openExternal(vscode.Uri.parse(m.href));
        break;
      case 'link': {
        // Relative link: open .md files in the reader, anything else in VS Code.
        const [file] = decodeURIComponent(m.href).split('#');
        const target = vscode.Uri.file(path.resolve(this.dir, file));
        if (/\.(md|markdown)$/i.test(target.fsPath)) await openReader(this.context, target);
        else await vscode.commands.executeCommand('vscode.open', target);
        break;
      }
    }
  }

  dispose() {
    this.disposed = true;
    panels.delete(this.uri.toString());
    this.disposables.forEach((d) => d.dispose());
  }
}

function deactivate() {}

module.exports = { activate, deactivate };
