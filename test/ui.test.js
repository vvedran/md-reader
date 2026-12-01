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

function writePage(name, state, html = body) {
  const file = path.join(OUT, name);
  fs.writeFileSync(file, readerHtml({
    cspSource: 'file:',
    media: (f) => pathToFileURL(path.join(mediaDir, f)).href,
    base: pathToFileURL(path.join(__dirname, 'fixtures') + '/').href,
    nonce: 'test',
    state,
    body: html,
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

    await test('TOC marks the last heading when scrolled to the bottom', async () => {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await new Promise((r) => setTimeout(r, 100));
      const r = await page.evaluate(() => ({
        active: document.querySelector('#toc a.active')?.textContent,
        last: [...document.querySelectorAll('#toc a')].pop().textContent,
      }));
      assert.strictEqual(r.active, r.last);
      await page.evaluate(() => document.getElementById('alerts').scrollIntoView());
      await new Promise((r) => setTimeout(r, 100));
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
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await new Promise((r) => setTimeout(r, 100));
      const atEnd = await page.evaluate(() => document.querySelector('article > .current') === document.getElementById('content').lastElementChild);
      assert.ok(atEnd, 'last block is focused at the bottom of the page');
      await page.evaluate(() => window.scrollTo(0, 0));
      await new Promise((r) => setTimeout(r, 100));
      assert.strictEqual(await page.evaluate(() => document.querySelector('article > .current')?.tagName), 'H1', 'title is focused at the top');
      await page.click('#content > p');
      assert.ok(await page.$eval('#content > p', (p) => p.classList.contains('current')), 'clicking a block focuses it');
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

    await test('malicious HTML in markdown is neutralized', async () => {
      const p = await open(browser, writePage('evil.html', { settings: { theme: 'paper' }, line: 0 }, fs.readFileSync(path.join(__dirname, 'fixtures/evil.html'), 'utf8')));
      await new Promise((r) => setTimeout(r, 800));
      await p.hover('#content div');
      for (const id of ['js', 'cmd', 'vs', 'file']) await p.click('#' + id);
      await p.click('#ok');
      await new Promise((r) => setTimeout(r, 300));
      const r = await p.evaluate(() => ({
        pwned: window.__pwned,
        bad: [...document.querySelectorAll('#content script, #content iframe, #content form, #content input:not([disabled]), #content meta, #content base, #content style:not(.mermaid-box style), #content object, #content embed')].map((e) => e.tagName),
        handlers: [...document.querySelectorAll('#content *')].flatMap((e) => [...e.attributes].filter((a) => /^on/i.test(a.name)).map((a) => e.tagName + '@' + a.name)),
        jsHrefs: [...document.querySelectorAll('#content [href], #content [xlink\\:href]')].map((e) => e.getAttribute('href') || e.getAttribute('xlink:href')).filter((h) => /^javascript:/i.test(h || '')),
        visible: getComputedStyle(document.body).display !== 'none',
        survivor: document.getElementById('survivor')?.textContent,
        baseURI: document.baseURI,
        external: window.__msgs.filter((m) => m.type === 'external' || m.type === 'link').map((m) => m.href),
      }));
      assert.strictEqual(r.pwned, undefined, 'no injected code ran');
      assert.deepStrictEqual(r.bad, [], 'dangerous elements removed');
      assert.deepStrictEqual(r.handlers, [], 'event handler attributes removed');
      assert.deepStrictEqual(r.jsHrefs, [], 'javascript: URLs removed');
      assert.ok(r.visible, 'injected <style> did not hide the page');
      assert.strictEqual(r.survivor, 'Body text survives');
      assert.ok(r.baseURI.startsWith('file:'), 'injected <base> ignored: ' + r.baseURI);
      assert.deepStrictEqual(r.external, ['https://example.com/safe'], 'only the https link is passed to the extension');
      assert.strictEqual(p.url(), pathToFileURL(path.join(OUT, 'evil.html')).href, 'no navigation');
      await p.close();
    });

    await test('mermaid is not loaded for documents without diagrams', async () => {
      const p = await open(browser, writePage('plain.html', { settings: {}, line: 0 }, '<h1 data-line="0">Plain</h1><p>No diagrams.</p>'));
      const r = await p.evaluate(() => ({ lib: !!window.mermaid, tag: !!document.querySelector('script[src*="mermaid"]') }));
      assert.deepStrictEqual(r, { lib: false, tag: false });
      await p.evaluate(() => window.postMessage({ type: 'update', html: '<pre class="mermaid">graph TD; A-->B</pre>' }, '*'));
      await p.waitForSelector('.mermaid-box svg', { timeout: 10000 });
      await p.close();
    });

    await test('live edits only re-render changed diagrams', async () => {
      const p = await open(browser, url);
      await p.evaluate(() => {
        window.__renders = 0;
        const orig = window.mermaid.render.bind(window.mermaid);
        window.mermaid.render = (...a) => { window.__renders++; return orig(...a); };
      });
      const html = await p.evaluate(() => window.__state.body);
      await p.evaluate((h) => window.postMessage({ type: 'update', html: h.replace('Intro paragraph', 'Edited paragraph') }, '*'), html);
      await p.waitForFunction(() => document.body.innerText.includes('Edited paragraph'));
      await new Promise((r) => setTimeout(r, 200));
      assert.strictEqual(await p.evaluate(() => window.__renders), 0, 'unchanged diagram reused from cache');
      await p.evaluate((h) => window.postMessage({ type: 'update', html: h.replace('C[Done]', 'C[Finished]') }, '*'), html);
      await p.waitForFunction(() => document.querySelector('.mermaid-box svg')?.textContent.includes('Finished'));
      assert.strictEqual(await p.evaluate(() => window.__renders), 1, 'changed diagram rendered once');
      await p.close();
    });

    await test('wide tables: long text wraps, last column reachable, scrollbar on screen', async () => {
      const cells = (tag, t, n) => '<tr>' + Array.from({ length: n }, (_, i) => `<${tag}>${t} ${i}</${tag}>`).join('') + '</tr>';
      const url = 'https://example.com/a/very/long/url/without/any/spaces/' + 'x'.repeat(60);
      const rows = Array.from({ length: 60 }, (_, i) => cells('td', 'row ' + i + ' cell', 14)).join('');
      const html = '<h1 data-line="0">Tables</h1>' +
        `<table id="urls"><tr><th>Name</th><th>Link</th></tr><tr><td>a</td><td>${url}</td></tr></table>` +
        `<table id="wide"><thead>${cells('th', 'Header', 14)}</thead><tbody>${rows}</tbody></table>` +
        '<table id="small"><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>';
      const p = await open(browser, writePage('tables.html', { settings: { theme: 'paper' }, line: 0 }, html), { width: 1000, height: 700 });
      const r = await p.evaluate(() => {
        const box = (id) => document.getElementById(id).closest('.table-box');
        const sc = (id) => document.getElementById(id).parentElement;
        const wide = sc('wide');
        wide.scrollLeft = wide.scrollWidth;
        wide.dispatchEvent(new Event('scroll'));
        const last = document.querySelector('#wide tr:last-child td:last-child').getBoundingClientRect();
        const urlScroll = sc('urls');
        return {
          urlFits: urlScroll.scrollWidth <= urlScroll.clientWidth + 1,
          smallOverflow: box('small').classList.contains('overflow'),
          wideOverflow: box('wide').classList.contains('overflow'),
          wideShadows: [box('wide').classList.contains('more-left'), box('wide').classList.contains('more-right')],
          lastVisibleX: last.right <= wide.getBoundingClientRect().right + 1,
          scrollboxHeight: wide.getBoundingClientRect().height,
          vh: window.innerHeight,
          pageScrollX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          stickyHeader: getComputedStyle(document.querySelector('#wide th')).position,
        };
      });
      assert.ok(r.urlFits, 'long URL wraps instead of widening the table');
      assert.strictEqual(r.smallOverflow, false, 'small table untouched');
      assert.strictEqual(r.wideOverflow, true);
      assert.deepStrictEqual(r.wideShadows, [true, false], 'shadow shows there is more on the left after scrolling right');
      assert.ok(r.lastVisibleX, 'last column can be scrolled into view');
      assert.ok(r.scrollboxHeight <= r.vh * 0.86, 'tall wide table is height-capped so its scrollbar is on screen');
      assert.strictEqual(r.pageScrollX, false, 'page itself never scrolls sideways');
      assert.strictEqual(r.stickyHeader, 'sticky');
      await p.evaluate(() => { const w = document.getElementById('wide').parentElement; w.scrollLeft = 0; w.dispatchEvent(new Event('scroll')); w.closest('.table-box').scrollIntoView(); });
      await new Promise((res) => setTimeout(res, 200));
      await p.screenshot({ path: path.join(OUT, 'shot-tables.png') });
      await p.close();
    });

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
