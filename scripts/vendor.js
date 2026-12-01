// Copies runtime libraries from node_modules into media/vendor (shipped in the .vsix).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'media', 'vendor');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
const nm = (p) => path.join(root, 'node_modules', p);
fs.copyFileSync(nm('mermaid/dist/mermaid.min.js'), path.join(out, 'mermaid.min.js'));
fs.copyFileSync(nm('dompurify/dist/purify.min.js'), path.join(out, 'purify.min.js'));
fs.copyFileSync(nm('katex/dist/katex.min.css'), path.join(out, 'katex.min.css'));
for (const f of fs.readdirSync(nm('katex/dist/fonts'))) {
  if (f.endsWith('.woff2')) fs.copyFileSync(nm('katex/dist/fonts/' + f), path.join(out, 'fonts', f));
}
console.log('vendor files copied to', out);
