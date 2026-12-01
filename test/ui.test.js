// Drives the real reader page (template + reader.js + css + vendor libs) in headless Chromium,
// with acquireVsCodeApi stubbed to record messages sent to the extension.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const puppeteer = require('puppeteer-core');
const { readerHtml } = require('../lib/template');
const { findBrowser } = require('../lib/export');

const OUT = path.join(__dirname, '.out');
fs.mkdirSync(OUT, { recursive: true });
const mediaDir = path.join(__dirname, '..', 'media');
const body = fs.readFileSync(path.join(__dirname, 'fixtures/rendered.html'), 'utf8');

function writePage(name, state) {
  const file = path.join(OUT, name);
  fs.writeFileSync(file, readerHtml({
    cspSource: 'file:',
    media: (f) => pathToFileURL(path.join(mediaDir, f)).href,
    base: pathToFileURL(path.join(__dirname, 'fixtures') + '/').href,
    nonce: 'test',
    state,
    body,
  }));
  return pathToFileURL(file).href;
}

const STUB = () => {
  window.__msgs = [];
  window.acquireVsCodeApi = () => ({ postMessage: (m) => window.__msgs.push(m), setState() {}, getState() {} });
};

async function open(browser, url, viewport = { width: 1200, height: 800 }) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(STUB);
  await page.goto(url);
  await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
  page.errors = errors;
  return page;
}

const msgs = (page, type) => page.evaluate((t) => window.__msgs.filter((m) => m.type === t), type);
const lastMsg = async (page, type) => (await msgs(page, type)).pop();

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log('ok ', name);
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: ['--allow-file-access-from-files'] });
  try {
    const url = writePage('reader.html', { settings: { theme: 'paper' }, line: 0 });
    const page = await open(browser, url);

    await test('alerts converted, plain quote untouched', async () => {
      const r = await page.evaluate(() => ({
        note: document.querySelectorAll('blockquote.alert-note').length,
        warn: document.querySelectorAll('blockquote.alert-warning').length,
        plain: document.querySelectorAll('blockquote:not(.alert)').length,
        title: document.querySelector('.alert-note .alert-title').textContent,
        text: document.querySelector('.alert-note').innerText,
      }));
      assert.deepStrictEqual([r.note, r.warn, r.plain], [1, 1, 1]);
      assert.match(r.title, /Note/);
      assert.ok(!r.text.includes('[!NOTE]'), 'marker removed');
    });

    await test('task list checkboxes', async () => {
      const r = await page.evaluate(() => [...document.querySelectorAll('.task-list-item input')].map((i) => [i.checked, i.parentElement.textContent.trim()]));
      assert.deepStrictEqual(r, [[true, 'done task'], [false, 'open task']]);
    });

    await test('mermaid renders to SVG', async () => {
      const r = await page.evaluate(() => ({ svg: !!document.querySelector('.mermaid-box svg'), err: !!document.querySelector('.mermaid-box.error') }));
      assert.deepStrictEqual(r, { svg: true, err: false });
    });

    await test('katex styled and fonts load', async () => {
      const ok = await page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].some((f) => f.family.includes('KaTeX') && f.status === 'loaded');
      });
      assert.ok(ok);
    });

    await test('relative image loads through <base>', async () => {
      const w = await page.evaluate(() => document.querySelector('article img').naturalWidth);
      assert.strictEqual(w, 120);
    });

    await test('copy button posts code text', async () => {
      await page.hover('article pre:not(.mermaid)');
      await page.click('.copy-btn');
      const m = await lastMsg(page, 'copy');
      assert.match(m.text, /function hello\(name\)/);
      assert.ok(!m.text.includes('Copy'), 'button label not copied');
    });

    await test('TOC built and active section follows scroll', async () => {
      const n = await page.$$eval('#toc a', (a) => a.length);
      assert.ok(n >= 6, 'toc entries: ' + n);
      await page.evaluate(() => document.getElementById('alerts').scrollIntoView());
      await new Promise((r) => setTimeout(r, 100));
      const active = await page.$eval('#toc a.active', (a) => a.textContent);
      assert.strictEqual(active, 'Alerts');
    });

    await test('scroll position is reported as a source line', async () => {
      await new Promise((r) => setTimeout(r, 500));
      const m = await lastMsg(page, 'pos');
      assert.ok(m && m.line >= 30, 'line ' + m?.line);
    });

    await test('source button sends current line', async () => {
      await page.click('[data-act="source"]');
      const m = await lastMsg(page, 'source');
      assert.ok(m.line >= 30);
    });

    await test('settings popover changes theme, size, line height, justify, font', async () => {
      await page.click('[data-act="settings"]');
      assert.ok(await page.$eval('#settings', (e) => !e.hidden));
      await page.click('#settings [data-val="sepia"]');
      await page.$eval('#settings input[data-key="size"]', (i) => { i.value = 22; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.$eval('#settings input[data-key="lineHeight"]', (i) => { i.value = 2; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.click('#settings input[data-key="justify"]');
      await page.click('#settings [data-val="custom"]');
      await page.type('#custom-font', 'Courier New');
      const r = await page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        fs: getComputedStyle(document.body).fontSize,
        lh: getComputedStyle(document.body).lineHeight,
        align: getComputedStyle(document.querySelector('article p')).textAlign,
        family: getComputedStyle(document.body).fontFamily,
      }));
      assert.deepStrictEqual([r.theme, r.fs, r.lh, r.align], ['sepia', '22px', '44px', 'justify']);
      assert.match(r.family, /Courier New/);
      const saved = (await lastMsg(page, 'settings')).settings;
      assert.strictEqual(saved.customFont, 'Courier New');
      await page.waitForSelector('.mermaid-box svg');
    });

    await test('reset restores defaults', async () => {
      await page.click('#settings [data-act="reset"]');
      const s = (await lastMsg(page, 'settings')).settings;
      assert.deepStrictEqual([s.theme, s.size, s.font, s.justify], ['auto', 18, 'serif', false]);
      await page.mouse.click(5, 790);
      assert.ok(await page.$eval('#settings', (e) => e.hidden), 'click outside closes popover');
    });

    await test('focus mode dims all but the current block', async () => {
      await page.keyboard.press('f');
      await page.evaluate(() => window.scrollBy(0, 1));
      const r = await page.evaluate(() => ({ focus: document.body.classList.contains('focus'), cur: document.querySelectorAll('article > .current').length }));
      assert.deepStrictEqual(r, { focus: true, cur: 1 });
      await page.keyboard.press('Escape');
      assert.ok(!(await page.evaluate(() => document.body.classList.contains('focus'))));
    });

    await test('image lightbox opens and closes', async () => {
      await page.evaluate(() => document.querySelector('article img').scrollIntoView());
      await page.click('article img');
      assert.ok(await page.$eval('#lightbox', (e) => !e.hidden && !!e.querySelector('img')));
      await page.keyboard.press('Escape');
      assert.ok(await page.$eval('#lightbox', (e) => e.hidden));
    });

    await test('links: external, relative, anchor', async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click('a[href="https://example.com"]');
      assert.strictEqual((await lastMsg(page, 'external')).href, 'https://example.com');
      await page.click('a[href="other.md"]');
      assert.strictEqual((await lastMsg(page, 'link')).href, 'other.md');
      await page.keyboard.press('t');
      await new Promise((r) => setTimeout(r, 300));
      await page.click('#toc a[href="#code"]');
      await new Promise((r) => setTimeout(r, 600));
      const top = await page.$eval('#code', (h) => h.getBoundingClientRect().top);
      assert.ok(Math.abs(top) < 40, 'scrolled to heading, top=' + top);
      assert.strictEqual(page.url().split('#')[0], url, 'page did not navigate away');
    });

    await test('export menu and export request', async () => {
      await page.click('[data-act="export"]');
      await page.click('[data-act="export-pdf"]');
      assert.strictEqual((await lastMsg(page, 'exportCmd')).format, 'pdf');
      await page.evaluate(() => window.postMessage({ type: 'requestExport', id: 'r1' }, '*'));
      await page.waitForFunction(() => window.__msgs.some((m) => m.type === 'export'));
      const m = await lastMsg(page, 'export');
      assert.strictEqual(m.id, 'r1');
      assert.ok(m.html.includes('<svg') && m.html.includes('katex'), 'rendered diagram and math included');
      assert.ok(!m.html.includes('copy-btn'), 'copy buttons stripped');
      fs.writeFileSync(path.join(OUT, 'export-body.html'), m.html);
    });

    await test('live update re-renders and re-enhances', async () => {
      const html = '<h1 data-line="0">Changed</h1><blockquote><p>[!TIP]\nNew tip</p></blockquote><pre class="mermaid">graph TD; X-->Y</pre>';
      await page.evaluate((h) => window.postMessage({ type: 'update', html: h }, '*'), html);
      await page.waitForFunction(() => document.querySelector('#content h1')?.textContent === 'Changed' && document.querySelector('.mermaid-box svg'));
      assert.ok(await page.$('.alert-tip'));
      assert.strictEqual(await page.$eval('#toc', (t) => t.textContent), 'Changed');
    });

    assert.deepStrictEqual(page.errors, [], 'no console errors');
    console.log('ok  no console errors');
    await page.close();

    await test('saved position restored on open', async () => {
      const p = await open(browser, writePage('restore.html', { settings: { theme: 'paper' }, line: 32 }));
      const top = await p.$eval('#alerts', (h) => h.getBoundingClientRect().top);
      assert.ok(Math.abs(top) < 40, 'Alerts heading at top, got ' + top);
      await p.close();
    });

    // Screenshots for visual review.
    for (const theme of ['paper', 'sepia', 'night']) {
      const p = await open(browser, writePage(`shot-${theme}.html`, { settings: { theme, toc: true }, line: 0 }), { width: 1300, height: 900 });
      await p.screenshot({ path: path.join(OUT, `shot-${theme}.png`) });
      if (theme === 'paper') {
        await p.evaluate(() => document.getElementById('diagram').scrollIntoView());
        await p.click('[data-act="settings"]');
        await p.screenshot({ path: path.join(OUT, 'shot-settings.png') });
        await p.keyboard.press('Escape');
        await p.keyboard.press('f');
        await p.evaluate(() => document.getElementById('alerts').scrollIntoView());
        await new Promise((r) => setTimeout(r, 400));
        await p.screenshot({ path: path.join(OUT, 'shot-focus.png') });
      }
      await p.close();
    }
    console.log(`\n${passed} UI tests passed. Screenshots in ${OUT}`);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
