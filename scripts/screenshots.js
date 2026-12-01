// Regenerates docs/screenshots/*.png from docs/demo.md.
// Run first: node test/run.js scripts/render-demo.js
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const puppeteer = require('puppeteer-core');
const { readerHtml } = require('../lib/template');
const { findBrowser } = require('../lib/export');

const root = path.join(__dirname, '..');
const body = fs.readFileSync(path.join(root, 'test/.out/demo-rendered.html'), 'utf8');
const outDir = path.join(root, 'docs/screenshots');

const SHOTS = [
  { name: 'reader-paper', settings: { theme: 'paper', toc: true } },
  { name: 'reader-night', settings: { theme: 'night' }, scrollTo: 'how-a-request-flows' },
  { name: 'reader-sepia-focus', settings: { theme: 'sepia', focus: true }, scrollTo: 'a-bit-of-math', offset: -60 },
  { name: 'reader-settings', settings: { theme: 'paper' }, scrollTo: 'code-that-reads-well', settingsOpen: true },
];

(async () => {
  const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: ['--allow-file-access-from-files'] });
  for (const shot of SHOTS) {
    const file = path.join(root, 'test/.out', shot.name + '.html');
    fs.writeFileSync(file, readerHtml({
      cspSource: 'file:',
      media: (f) => pathToFileURL(path.join(root, 'media', f)).href,
      base: pathToFileURL(path.join(root, 'docs') + '/').href,
      nonce: 'shot',
      state: { settings: shot.settings, line: 0 },
      body,
    }));
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => { window.acquireVsCodeApi = () => ({ postMessage() {}, getState() {}, setState() {} }); });
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(pathToFileURL(file).href);
    await page.waitForSelector('body[data-ready="true"]');
    if (shot.scrollTo) {
      await page.evaluate((id, off) => { document.getElementById(id).scrollIntoView(); window.scrollBy(0, off || -20); }, shot.scrollTo, shot.offset);
    }
    if (shot.settingsOpen) await page.click('[data-act="settings"]');
    await page.mouse.move(640, 790);
    await new Promise((r) => setTimeout(r, 500));
    await page.screenshot({ path: path.join(outDir, shot.name + '.png') });
    await page.close();
    console.log('saved', shot.name);
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
