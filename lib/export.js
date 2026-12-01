// Standalone HTML/PDF export, independent of the vscode API so it can be tested in plain Node.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');

const MEDIA = path.join(__dirname, '..', 'media');
const KATEX_CDN = 'https://cdn.jsdelivr.net/npm/katex@0.16.47/dist/fonts/';

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// fontsBase: where KaTeX fonts are loaded from (CDN for shared HTML, local file URL for PDF).
function standaloneHtml({ title, body, settings = {}, baseHref, fontsBase = KATEX_CDN }) {
  const css = fs.readFileSync(path.join(MEDIA, 'reader.css'), 'utf8');
  const katex = fs.readFileSync(path.join(MEDIA, 'vendor', 'katex.min.css'), 'utf8').replace(/url\(fonts\//g, `url(${fontsBase}`);
  // "auto" depends on VS Code theme variables, which don't exist outside VS Code.
  const theme = !settings.theme || settings.theme === 'auto' ? 'paper' : settings.theme;
  const vars = `--size:${settings.size || 18}px;--width:${settings.width || 720}px;--lh:${settings.lineHeight || 1.75};` +
    (settings.font === 'custom' && settings.customFont ? `--custom:${settings.customFont.replace(/[;{}<>]/g, '')};` : '');
  return `<!DOCTYPE html>
<html lang="en" data-theme="${theme}" data-font="${settings.font || 'serif'}" data-justify="${!!settings.justify}" data-export="true" style="${vars}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file: https: data:; style-src 'unsafe-inline'; font-src file: https: data:;">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
${baseHref ? `<base href="${baseHref}">` : ''}
<style>${katex}</style>
<style>${css}</style>
</head>
<body>
<main><article id="content">${body}</article></main>
</body>
</html>`;
}

function findBrowser(configured) {
  const candidates = [configured, 'google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'brave', 'brave-browser', 'microsoft-edge', 'microsoft-edge-stable'].filter(Boolean);
  const dirs = (process.env.PATH || '').split(path.delimiter);
  for (const c of candidates) {
    if (path.isAbsolute(c)) { if (fs.existsSync(c)) return c; continue; }
    for (const d of dirs) {
      const p = path.join(d, c);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

// Prints HTML to PDF with a headless Chromium-based browser and a throwaway profile
// (a shared profile could hand the job to an already running browser window).
function printPdf({ browser, html, outFile }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'md-reader-'));
  const htmlFile = path.join(tmp, 'doc.html');
  fs.writeFileSync(htmlFile, html);
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-pdf-header-footer',
    '--allow-file-access-from-files', `--user-data-dir=${path.join(tmp, 'profile')}`,
    '--virtual-time-budget=5000', `--print-to-pdf=${outFile}`, pathToFileURL(htmlFile).href,
  ];
  return new Promise((resolve, reject) => {
    execFile(browser, args, { timeout: 60000 }, (err, _stdout, stderr) => {
      fs.rmSync(tmp, { recursive: true, force: true });
      if (err || !fs.existsSync(outFile)) reject(new Error(`PDF export failed: ${err?.message || ''} ${stderr || ''}`.trim()));
      else resolve(outFile);
    });
  });
}

module.exports = { standaloneHtml, findBrowser, printPdf, localFontsBase: pathToFileURL(path.join(MEDIA, 'vendor', 'fonts')).href + '/' };
