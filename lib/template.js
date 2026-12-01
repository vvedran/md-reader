// Builds the reader webview HTML. Shared by the extension and the UI tests.
// The rendered markdown is passed as JSON, never as raw HTML, so it is only parsed after DOMPurify.

// JSON that is safe to embed inside a <script> tag.
const embed = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

function readerHtml({ cspSource, media, base, nonce, state, body }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri ${cspSource}; form-action 'none'; img-src ${cspSource} https: data:; media-src ${cspSource} https:; style-src ${cspSource} 'unsafe-inline'; font-src ${cspSource} data:; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<base href="${base}">
<link rel="stylesheet" href="${media('vendor/katex.min.css')}">
<link rel="stylesheet" href="${media('reader.css')}">
</head>
<body>
<div id="toolbar">
  <button data-act="toc" title="Table of contents (T)">☰</button>
  <span class="sep"></span>
  <button data-act="smaller" title="Smaller text">A−</button>
  <button data-act="bigger" title="Bigger text">A+</button>
  <button data-act="settings" title="Reading settings">⚙</button>
  <button data-act="focus" title="Focus mode (F)">◎</button>
  <span class="sep"></span>
  <button data-act="export" title="Export">⤓</button>
  <button data-act="source" title="Open source at this spot">✎</button>
</div>
<div id="settings" class="popover" hidden>
  <div class="row"><label>Theme</label>
    <div class="choices" data-key="theme">
      <button data-val="auto" class="sw sw-auto" title="Follow VS Code">Auto</button>
      <button data-val="paper" class="sw sw-paper">Paper</button>
      <button data-val="sepia" class="sw sw-sepia">Sepia</button>
      <button data-val="night" class="sw sw-night">Night</button>
    </div>
  </div>
  <div class="row"><label>Font</label>
    <div class="choices" data-key="font">
      <button data-val="serif">Serif</button>
      <button data-val="sans">Sans</button>
      <button data-val="custom">Custom</button>
    </div>
  </div>
  <div class="row" id="custom-font-row"><label>Font name</label><input id="custom-font" type="text" placeholder="e.g. Literata, Inter"></div>
  <div class="row"><label>Size <output data-for="size"></output></label><input type="range" data-key="size" min="12" max="32" step="1"></div>
  <div class="row"><label>Line height <output data-for="lineHeight"></output></label><input type="range" data-key="lineHeight" min="1.3" max="2.2" step="0.05"></div>
  <div class="row"><label>Width <output data-for="width"></output></label><input type="range" data-key="width" min="520" max="1200" step="20"></div>
  <div class="row"><label>Justify text</label><input type="checkbox" data-key="justify"></div>
  <button class="reset" data-act="reset">Reset to defaults</button>
</div>
<div id="export-menu" class="popover" hidden>
  <button data-act="export-html">Export as HTML</button>
  <button data-act="export-pdf">Export as PDF</button>
</div>
<nav id="toc"></nav>
<main><div id="meta"></div><article id="content"></article></main>
<div id="progress"></div>
<div id="lightbox" hidden></div>
<script nonce="${nonce}">window.__state = ${embed({ ...state, body })};</script>
<script nonce="${nonce}" src="${media('vendor/purify.min.js')}"></script>
<script nonce="${nonce}" src="${media('reader.js')}" data-mermaid="${media('vendor/mermaid.min.js')}"></script>
</body>
</html>`;
}

module.exports = { readerHtml };
