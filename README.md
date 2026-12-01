# Markdown Reader

Right-click a `.md` file (explorer, editor, or tab) → **Open in Markdown Reader**.
Shortcut: `Ctrl+Alt+M`. Also the book icon in the editor title bar.

![Paper theme with table of contents](docs/screenshots/reader-paper.png)

| Night theme | Focus mode (Sepia) | Reading settings |
|---|---|---|
| ![Night](docs/screenshots/reader-night.png) | ![Focus](docs/screenshots/reader-sepia-focus.png) | ![Settings](docs/screenshots/reader-settings.png) |

## Features
- Book-like typography; themes Auto (VS Code) / Paper / Sepia / Night
- ⚙ settings: font (serif / sans / any installed font), size, line height, column width, justify
- ☰ table of contents that highlights the current section (`T`)
- ◎ focus mode: dims everything except the paragraph you are reading (`F`, `Esc` to exit)
- Mermaid diagrams, KaTeX math, GitHub alerts (`> [!NOTE]`), task lists
- Copy button on code blocks, click images to zoom, `Ctrl+F` search
- Remembers where you stopped reading in each file
- ✎ jumps to the same spot in the source; live updates while editing
- ⤓ export to HTML or PDF (PDF uses an installed Chrome/Chromium/Brave/Edge; set `mdReader.browserPath` if needed)

## Development
```
npm install
npm test          # export unit tests, headless UI tests, tests inside VS Code
npm run package   # builds md-reader-<version>.vsix
npm run screenshots  # regenerates docs/screenshots from docs/demo.md
```
