// Runs inside VS Code (via test/run.js): renders docs/demo.md with the built-in renderer.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
exports.run = async () => {
  await vscode.extensions.getExtension('vscode.markdown-language-features').activate();
  const md = fs.readFileSync(path.join(__dirname, '../docs/demo.md'), 'utf8');
  const html = await vscode.commands.executeCommand('markdown.api.render', md);
  fs.mkdirSync(path.join(__dirname, '../test/.out'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '../test/.out/demo-rendered.html'), html);
};
