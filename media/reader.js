(function () {
  const vscode = acquireVsCodeApi();
  const me = document.currentScript;
  const DEFAULTS = { size: 18, lineHeight: 1.75, width: 720, font: 'serif', customFont: '', justify: false, theme: 'auto', toc: false, focus: false };
  const init = window.__state || {};
  const s = Object.assign({}, DEFAULTS, init.settings);
  // Migrate the v0.1 boolean font setting.
  if (typeof s.serif === 'boolean') { s.font = s.serif ? 'serif' : 'sans'; delete s.serif; }

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const content = $('content');
  const toc = $('toc');
  const settingsBox = $('settings');
  const exportMenu = $('export-menu');
  const lightbox = $('lightbox');

  /* ---------- sanitizing ---------- */

  // Markdown can contain raw HTML. Strip scripts, event handlers, javascript: URLs, forms, frames etc.
  // (the CSP blocks script execution too; this is the second layer).
  const FORBID = ['script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button', 'textarea', 'select', 'option', 'meta', 'link', 'base', 'noscript', 'template'];
  function setContent(html) {
    content.innerHTML = window.DOMPurify
      ? window.DOMPurify.sanitize(html, { USE_PROFILES: { html: true, svg: true, mathMl: true }, FORBID_TAGS: FORBID, FORBID_ATTR: ['formaction', 'xlink:href', 'action'] })
      : '';
    if (!window.DOMPurify) content.textContent = 'Markdown Reader: sanitizer failed to load.';
  }

  /* ---------- settings ---------- */

  function apply() {
    root.style.setProperty('--size', s.size + 'px');
    root.style.setProperty('--width', s.width + 'px');
    root.style.setProperty('--lh', s.lineHeight);
    root.style.setProperty('--custom', s.customFont ? `${s.customFont}, var(--serif)` : 'var(--serif)');
    root.dataset.theme = s.theme;
    root.dataset.font = s.font;
    root.dataset.justify = s.justify;
    document.body.classList.toggle('toc-open', s.toc);
    document.body.classList.toggle('focus', s.focus);
    syncSettingsUi();
  }

  function save() {
    apply();
    vscode.postMessage({ type: 'settings', settings: s });
    rethemeMermaid();
  }

  function syncSettingsUi() {
    settingsBox.querySelectorAll('.choices').forEach((c) => {
      c.querySelectorAll('button').forEach((b) => b.classList.toggle('on', s[c.dataset.key] === b.dataset.val));
    });
    settingsBox.querySelectorAll('input[data-key]').forEach((i) => {
      if (i.type === 'checkbox') i.checked = !!s[i.dataset.key];
      else i.value = s[i.dataset.key];
    });
    settingsBox.querySelectorAll('output').forEach((o) => { o.textContent = s[o.dataset.for]; });
    $('custom-font').value = s.customFont;
    $('custom-font-row').hidden = s.font !== 'custom';
  }

  settingsBox.addEventListener('click', (e) => {
    const b = e.target.closest('.choices button');
    if (b) { s[b.parentElement.dataset.key] = b.dataset.val; save(); }
  });
  settingsBox.addEventListener('input', (e) => {
    const i = e.target;
    if (i.id === 'custom-font') s.customFont = i.value.replace(/[;{}<>]/g, '');
    else if (i.dataset.key) s[i.dataset.key] = i.type === 'checkbox' ? i.checked : Number(i.value);
    save();
  });

  /* ---------- content enhancements ---------- */

  function slug(t) {
    return t.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-');
  }

  function firstTextNode(el) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
    return w.nextNode();
  }

  // GitHub-style "> [!NOTE]" blockquotes, which VS Code's renderer leaves as plain quotes.
  const ALERTS = { NOTE: 'ℹ️ Note', TIP: '💡 Tip', IMPORTANT: '❗ Important', WARNING: '⚠️ Warning', CAUTION: '🛑 Caution' };
  function enhanceAlerts() {
    content.querySelectorAll('blockquote').forEach((bq) => {
      const t = bq.firstElementChild && firstTextNode(bq.firstElementChild);
      const m = t && t.nodeValue.match(/^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i);
      if (!m || t.parentElement !== bq.firstElementChild) return;
      const kind = m[1].toUpperCase();
      t.nodeValue = t.nodeValue.slice(m[0].length);
      const p = bq.firstElementChild;
      if (p.firstChild?.nodeName === 'BR') p.firstChild.remove();
      if (!p.textContent.trim() && !p.querySelector('img')) p.remove();
      bq.classList.add('alert', 'alert-' + kind.toLowerCase());
      const title = document.createElement('div');
      title.className = 'alert-title';
      title.textContent = ALERTS[kind];
      bq.prepend(title);
    });
  }

  // "- [ ] task" / "- [x] task" lists, also not handled by the built-in renderer.
  function enhanceTasks() {
    content.querySelectorAll('li').forEach((li) => {
      const t = firstTextNode(li);
      const m = t && t.nodeValue.match(/^\s*\[([ xX])\]\s+/);
      if (!m || !(t.parentElement === li || t.parentElement === li.firstElementChild && li.firstElementChild.tagName === 'P')) return;
      t.nodeValue = t.nodeValue.slice(m[0].length);
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.disabled = true;
      box.checked = m[1] !== ' ';
      if (box.checked) box.setAttribute('checked', ''); // so exported HTML keeps it
      t.parentNode.insertBefore(box, t);
      li.classList.add('task-list-item');
      li.parentElement.classList.add('contains-task-list');
    });
  }

  function enhanceCode() {
    content.querySelectorAll('pre > code').forEach((code) => {
      const pre = code.parentElement;
      if (pre.querySelector('.copy-btn')) return;
      const lang = [...code.classList].find((c) => c.startsWith('language-'))?.slice(9);
      if (lang) pre.dataset.lang = lang;
      const btn = document.createElement('button');
      btn.className = 'copy-btn';
      btn.textContent = 'Copy';
      btn.addEventListener('click', () => {
        vscode.postMessage({ type: 'copy', text: code.innerText });
        btn.textContent = 'Copied ✓';
        setTimeout(() => (btn.textContent = 'Copy'), 1500);
      });
      pre.appendChild(btn);
    });
  }

  // Wide tables get their own scroll box with edge shadows; tall ones are height-capped
  // so the horizontal scrollbar stays on screen.
  let tableObserver;
  function enhanceTables() {
    tableObserver?.disconnect();
    tableObserver = new ResizeObserver((entries) => entries.forEach((e) => updateTable(e.target)));
    content.querySelectorAll('table').forEach((t) => {
      let sc = t.parentElement;
      if (!sc.classList.contains('table-scroll')) {
        const box = document.createElement('div');
        box.className = 'table-box';
        sc = document.createElement('div');
        sc.className = 'table-scroll';
        t.replaceWith(box);
        box.appendChild(sc);
        sc.appendChild(t);
        sc.addEventListener('scroll', () => updateTable(sc), { passive: true });
      }
      t.querySelectorAll('td, th').forEach((c) => c.classList.toggle('long-words', /\S{30,}/.test(c.textContent)));
      tableObserver.observe(sc);
      tableObserver.observe(t);
    });
  }

  function updateTable(el) {
    const sc = el.classList.contains('table-scroll') ? el : el.parentElement;
    const box = sc.parentElement;
    const max = sc.scrollWidth - sc.clientWidth;
    box.classList.toggle('overflow', max > 1);
    box.classList.toggle('more-left', sc.scrollLeft > 1);
    box.classList.toggle('more-right', sc.scrollLeft < max - 1);
  }

  /* ---------- mermaid ---------- */

  let mermaidSeq = 0;
  function mermaidTheme() {
    if (s.theme === 'night') return 'dark';
    if (s.theme === 'auto') return document.body.classList.contains('vscode-light') ? 'default' : 'dark';
    return s.theme === 'sepia' ? 'neutral' : 'default';
  }

  // The 3.5 MB mermaid bundle is only loaded when a document actually has diagrams.
  let mermaidLoading;
  function loadMermaid() {
    if (window.mermaid) return Promise.resolve(true);
    mermaidLoading ||= new Promise((resolve) => {
      const el = document.createElement('script');
      el.src = me.dataset.mermaid;
      el.nonce = me.nonce;
      el.onload = () => resolve(true);
      el.onerror = () => resolve(false);
      document.head.appendChild(el);
    });
    return mermaidLoading;
  }

  // Rendered SVG per theme+source, so live edits only re-render diagrams that changed.
  const svgCache = new Map();
  async function mermaidSvg(src, theme) {
    const key = theme + '\n' + src;
    if (svgCache.has(key)) return svgCache.get(key);
    window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme });
    const { svg } = await window.mermaid.render('mmd-' + ++mermaidSeq, src);
    if (svgCache.size > 100) svgCache.delete(svgCache.keys().next().value);
    svgCache.set(key, svg);
    return svg;
  }

  // Diagrams are kept as <div class="mermaid-box" data-src> so they can be re-rendered on theme change.
  async function renderMermaid() {
    content.querySelectorAll('pre.mermaid, pre > code.language-mermaid').forEach((el) => {
      const box = document.createElement('div');
      box.className = 'mermaid-box';
      box.dataset.src = el.textContent;
      (el.tagName === 'CODE' ? el.parentElement : el).replaceWith(box);
    });
    const boxes = content.querySelectorAll('.mermaid-box');
    if (!boxes.length || !(await loadMermaid())) return;
    const theme = mermaidTheme();
    for (const box of boxes) {
      try {
        box.innerHTML = await mermaidSvg(box.dataset.src, theme);
        box.classList.remove('error');
      } catch (e) {
        box.classList.add('error');
        box.textContent = 'Mermaid error: ' + (e.message || e) + '\n\n' + box.dataset.src;
      }
    }
  }

  /* ---------- TOC, meta, progress, focus ---------- */

  let headings = [];
  function buildToc() {
    headings = [...content.querySelectorAll('h1, h2, h3')];
    toc.innerHTML = '';
    headings.forEach((h) => {
      if (!h.id) h.id = slug(h.textContent);
      const a = document.createElement('a');
      a.textContent = h.textContent;
      a.href = '#' + h.id;
      a.className = 'toc-' + h.tagName.toLowerCase();
      toc.appendChild(a);
    });
    if (!headings.length) toc.innerHTML = '<p class="empty">No headings</p>';
  }

  function buildMeta() {
    const words = (content.innerText.match(/\S+/g) || []).length;
    $('meta').textContent = `${words.toLocaleString()} words · ${Math.max(1, Math.round(words / 220))} min read`;
  }

  // Top-level block that sits at the given viewport height.
  function blockAt(y) {
    let found = null;
    for (const el of content.children) {
      const r = el.getBoundingClientRect();
      if (r.bottom > y) { found = el; break; }
    }
    return found;
  }

  let current = null;
  function onScroll() {
    const max = root.scrollHeight - window.innerHeight;
    $('progress').style.width = (max > 0 ? (window.scrollY / max) * 100 : 0) + '%';

    let active = -1;
    // At the very bottom the last headings can't reach the top, so pick the last one that is visible.
    const atBottom = window.scrollY + window.innerHeight >= root.scrollHeight - 2;
    const line = atBottom ? window.innerHeight : 120;
    headings.forEach((h, i) => { if (h.getBoundingClientRect().top < line) active = i; });
    toc.querySelectorAll('a').forEach((a, i) => a.classList.toggle('active', i === active));
    if (s.toc && active >= 0) {
      const a = toc.children[active];
      const r = a.getBoundingClientRect();
      if (r.top < 60 || r.bottom > window.innerHeight - 20) a.scrollIntoView({ block: 'center' });
    }

    if (s.focus) setCurrent(blockAt(focusLine()) || content.lastElementChild);
  }

  // Normally 40% down the screen. Near the top of the page it slides up to the first block and
  // near the bottom down to the last one, so every block can get focus while scrolling.
  function focusLine() {
    const vh = window.innerHeight;
    const base = vh * 0.4;
    const maxScroll = root.scrollHeight - vh;
    const zone = Math.min(vh * 0.6, maxScroll / 2);
    const first = content.firstElementChild;
    const last = content.lastElementChild;
    if (zone <= 0 || !first) return base;
    const lerp = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t));
    let line = lerp(first.getBoundingClientRect().top + 1, base, window.scrollY / zone);
    const remaining = Math.max(0, maxScroll - window.scrollY);
    line = lerp(line, last.getBoundingClientRect().bottom - 1, 1 - remaining / zone);
    return line;
  }

  function setCurrent(b) {
    if (b === current) return;
    current?.classList.remove('current');
    current = b;
    current?.classList.add('current');
  }

  function currentLine() {
    const el = blockAt(1);
    const withLine = el && (el.dataset.line ? el : el.querySelector('[data-line]'));
    return withLine ? Number(withLine.dataset.line) : 0;
  }

  let posTimer;
  window.addEventListener('scroll', () => {
    onScroll();
    clearTimeout(posTimer);
    posTimer = setTimeout(() => {
      vscode.setState({ y: window.scrollY });
      vscode.postMessage({ type: 'pos', line: currentLine() });
    }, 400);
  }, { passive: true });

  function scrollToLine(line) {
    if (!line) return;
    let target = null;
    for (const el of content.querySelectorAll('[data-line]')) {
      if (Number(el.dataset.line) <= line) target = el; else break;
    }
    if (target) window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY - 8);
  }

  /* ---------- toolbar & popovers ---------- */

  function togglePopover(box, anchor) {
    const open = box.hidden;
    settingsBox.hidden = exportMenu.hidden = true;
    if (!open) return;
    box.hidden = false;
    const r = anchor.getBoundingClientRect();
    box.style.top = r.bottom + 8 + 'px';
    box.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
  }

  $('toolbar').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    const act = btn?.dataset.act;
    if (act === 'smaller') s.size = Math.max(12, s.size - 1);
    else if (act === 'bigger') s.size = Math.min(32, s.size + 1);
    else if (act === 'toc') s.toc = !s.toc;
    else if (act === 'focus') s.focus = !s.focus;
    else if (act === 'settings') return togglePopover(settingsBox, btn);
    else if (act === 'export') return togglePopover(exportMenu, btn);
    else if (act === 'source') return vscode.postMessage({ type: 'source', line: currentLine() });
    else return;
    save();
    onScroll();
  });

  settingsBox.querySelector('[data-act="reset"]').addEventListener('click', () => {
    const keepToc = s.toc;
    Object.assign(s, DEFAULTS, { toc: keepToc, customFont: '' });
    save();
  });

  exportMenu.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act) return;
    exportMenu.hidden = true;
    vscode.postMessage({ type: 'exportCmd', format: act === 'export-pdf' ? 'pdf' : 'html' });
  });

  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('.popover, #toolbar')) settingsBox.hidden = exportMenu.hidden = true;
  });

  /* ---------- links, images ---------- */

  // <base> points at the file's folder, so intercept links instead of letting the webview navigate.
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (a) {
      const href = a.getAttribute('href');
      e.preventDefault();
      if (href.startsWith('#')) {
        document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (/^(https?|mailto):/i.test(href)) {
        vscode.postMessage({ type: 'external', href });
      } else if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
        // command:, vscode:, javascript:, file: ... could trigger actions, so they are never opened.
        console.warn('Markdown Reader: blocked link', href);
      } else {
        vscode.postMessage({ type: 'link', href });
      }
      return;
    }
    if (s.focus) {
      const block = [...content.children].find((c) => c.contains(e.target));
      if (block) setCurrent(block);
    }
    const img = e.target.closest('article img');
    if (img) {
      lightbox.innerHTML = '';
      lightbox.appendChild(img.cloneNode());
      lightbox.hidden = false;
    }
  });
  lightbox.addEventListener('click', () => (lightbox.hidden = true));

  /* ---------- keyboard ---------- */

  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if (e.key === 'Escape') {
      if (!lightbox.hidden) lightbox.hidden = true;
      else if (!settingsBox.hidden || !exportMenu.hidden) settingsBox.hidden = exportMenu.hidden = true;
      else if (s.focus) { s.focus = false; save(); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if (e.ctrlKey && (e.key === '=' || e.key === '+')) { s.size = Math.min(32, s.size + 1); save(); e.preventDefault(); }
      if (e.ctrlKey && e.key === '-') { s.size = Math.max(12, s.size - 1); save(); e.preventDefault(); }
      return;
    }
    if (e.key === 'f') { s.focus = !s.focus; save(); onScroll(); }
    if (e.key === 't') { s.toc = !s.toc; save(); }
  });

  /* ---------- messages from the extension ---------- */

  // Updates run one after another so a fast edit can't interleave with an unfinished render.
  let lastHtml = init.body || '';
  let queue = Promise.resolve();
  window.addEventListener('message', async (e) => {
    const m = e.data;
    if (m.type === 'update') {
      queue = queue.then(async () => {
        if (m.html === lastHtml) return;
        lastHtml = m.html;
        const y = window.scrollY;
        setContent(m.html);
        await enhance();
        window.scrollTo(0, y);
      });
    } else if (m.type === 'requestExport') {
      const clone = content.cloneNode(true);
      clone.querySelectorAll('.copy-btn').forEach((b) => b.remove());
      clone.querySelectorAll('.current').forEach((b) => b.classList.remove('current'));
      clone.querySelectorAll('.table-box').forEach((b) => b.classList.remove('more-left', 'more-right'));
      // Exports use a light page (PDF always, HTML unless night/sepia), so diagrams may need another theme.
      const theme = m.format === 'pdf' ? 'default' : s.theme === 'night' ? 'dark' : s.theme === 'sepia' ? 'neutral' : 'default';
      if (window.mermaid && theme !== mermaidTheme()) {
        for (const box of clone.querySelectorAll('.mermaid-box:not(.error)')) {
          try { box.innerHTML = await mermaidSvg(box.dataset.src, theme); } catch { /* keep current svg */ }
        }
      }
      vscode.postMessage({ type: 'export', id: m.id, html: clone.innerHTML, settings: s });
    }
  });

  // Re-render diagrams when the theme changes (reader theme or VS Code light/dark switch).
  let lastMermaidTheme;
  function rethemeMermaid() {
    if (mermaidTheme() === lastMermaidTheme) return;
    lastMermaidTheme = mermaidTheme();
    renderMermaid();
  }
  new MutationObserver(rethemeMermaid).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  async function enhance() {
    lastMermaidTheme = mermaidTheme();
    enhanceAlerts();
    enhanceTasks();
    enhanceCode();
    enhanceTables();
    buildToc();
    await renderMermaid();
    buildMeta();
    current = null;
    onScroll();
  }

  apply();
  setContent(lastHtml);
  queue = enhance().then(() => {
    // State survives the webview being hidden and recreated; otherwise use the saved source line.
    const saved = vscode.getState();
    if (saved?.y) window.scrollTo(0, saved.y);
    else scrollToLine(init.line);
    onScroll();
    document.body.dataset.ready = 'true';
    vscode.postMessage({ type: 'ready' });
  });
})();
