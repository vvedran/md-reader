// Plain-Node tests for HTML/PDF export.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const ex = require('../lib/export');
const { isSafeExternal } = require('../lib/links');

const body = fs.readFileSync(path.join(__dirname, 'fixtures/rendered.html'), 'utf8');
const fixtures = pathToFileURL(path.join(__dirname, 'fixtures') + '/').href;

const html = ex.standaloneHtml({ title: 'a <b>', body, settings: { theme: 'auto', size: 20, font: 'custom', customFont: 'Inter;}evil' }, baseHref: fixtures });
assert.match(html, /<title>a &lt;b&gt;<\/title>/, 'title escaped');
assert.match(html, /data-theme="paper"/, 'auto theme becomes paper outside VS Code');
assert.match(html, /--size:20px/);
assert.match(html, /--custom:Interevil;/, 'custom font sanitized');
assert.match(html, /cdn\.jsdelivr\.net\/npm\/katex@[\d.]+\/dist\/fonts\/KaTeX_Main-Regular\.woff2/, 'katex fonts from CDN');
assert.ok(!html.includes('<script'), 'no scripts in export');
assert.match(html, /Content-Security-Policy" content="default-src 'none'/, 'export has a no-script CSP');
console.log('ok  standaloneHtml');

for (const h of ['https://example.com', 'http://x.y/a?b', 'mailto:a@b.c']) assert.ok(isSafeExternal(h), h);
for (const h of ['command:workbench.action.terminal.new', 'vscode://ext/run', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'JAVASCRIPT:alert(1)', ' javascript:alert(1)', 'not a url']) assert.ok(!isSafeExternal(h), h);
console.log('ok  isSafeExternal');

const browser = ex.findBrowser();
assert.ok(browser, 'a Chromium-based browser is installed');
assert.strictEqual(ex.findBrowser('/nonexistent/chrome'), browser, 'falls back when configured path is missing');
console.log('ok  findBrowser ->', browser);

(async () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mdr-test-')), 'out.pdf');
  const pdfHtml = ex.standaloneHtml({ title: 'x', body, settings: {}, baseHref: fixtures, fontsBase: ex.localFontsBase });
  await ex.printPdf({ browser, html: pdfHtml, outFile: out });
  const buf = fs.readFileSync(out);
  assert.strictEqual(buf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(buf.length > 10000, 'pdf has content (' + buf.length + ' bytes)');
  console.log('ok  printPdf ->', out, buf.length, 'bytes');
})().catch((e) => { console.error(e); process.exit(1); });
