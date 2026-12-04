# Development

## Install from the Marketplace

Open the Extensions view (`Ctrl+Shift+X`, on macOS `Cmd+Shift+X`), search for
`Light MD Reader` and click **Install**. Or from the terminal:

```sh
code --install-extension vvedran.light-md-reader
```

Requires VS Code 1.80 or newer.

## Build from source

You need [Node.js](https://nodejs.org) 18 or newer.

```sh
git clone https://github.com/vvedran/md-reader.git
cd md-reader
npm install
npm run package
code --install-extension light-md-reader-<version>.vsix
```

## Scripts

```sh
npm test             # export unit tests, headless UI tests, tests inside VS Code
npm run package      # builds light-md-reader-<version>.vsix
npm run screenshots  # regenerates docs/screenshots from docs/demo.md
```

`npm test` opens a VS Code window for a few seconds and uses the locally installed
VS Code (`/usr/share/code/code`, see `test/run.js`) and a Chromium-based browser.
