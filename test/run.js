// Runs a test module inside the locally installed VS Code with an isolated profile.
// The debug port lets tests click inside the real reader webview with puppeteer.
const path = require('path');
const { runTests } = require('@vscode/test-electron');
const tmp = process.env.MDR_TMP || path.join(__dirname, '..', '.vscode-test');
runTests({
  vscodeExecutablePath: '/usr/share/code/code',
  extensionDevelopmentPath: path.join(__dirname, '..'),
  extensionTestsPath: path.resolve(process.argv[2]),
  launchArgs: [path.join(__dirname, 'fixtures'), '--disable-extensions', '--user-data-dir', path.join(tmp, 'user'), '--extensions-dir', path.join(tmp, 'ext'), '--disable-workspace-trust', '--remote-debugging-port=' + (process.env.MDR_DEBUG_PORT || 9333)],
}).catch((e) => { console.error(e); process.exit(1); });
