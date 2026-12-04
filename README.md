# Light MD Reader

**Read Markdown like a book, right inside VS Code.**

Light MD Reader turns any `.md` file into a clean, distraction-free reading page with book-like
typography, themes, a table of contents and focus mode. It renders diagrams and math, follows your
edits live, remembers where you stopped, and exports to HTML or PDF. It is safe to open untrusted
files and light on memory.

![Paper theme with table of contents](docs/screenshots/reader-paper.png)

| Night theme | Focus mode (Sepia) | Reading settings |
|---|---|---|
| ![Night](docs/screenshots/reader-night.png) | ![Focus](docs/screenshots/reader-sepia-focus.png) | ![Settings](docs/screenshots/reader-settings.png) |

## Features

### Comfortable reading
- Book-like typography with a centered column
- Themes: **Auto** (follows VS Code), **Paper**, **Sepia**, **Night**
- Choose the font (any installed font), size, line height, column width and justified text
- **Focus mode** dims everything except the paragraph you are reading
- **Table of contents** that highlights the section you are in
- Remembers where you stopped reading in each file

### Everything Markdown can do
- **Mermaid** diagrams and **KaTeX** math
- GitHub alerts (`> [!NOTE]`, `> [!WARNING]`, …) and task lists
- Syntax-highlighted code with a copy button
- Click an image to zoom
- Relative links to other `.md` files open in the reader
- Live updates while you edit the file
- **✎** jumps to the same spot in the source file

### Export
- **HTML**: one standalone file, no scripts
- **PDF**: print-ready, using Chrome, Edge, Brave or Chromium if one is installed (Windows, macOS, Linux)

### Safe with untrusted files
Markdown can contain raw HTML, so every document is treated as untrusted:
- All HTML is sanitized with [DOMPurify](https://github.com/cure53/DOMPurify). Scripts, event handlers (`onerror`, …), `javascript:` URLs, iframes and forms are removed.
- A strict Content Security Policy allows only the extension's own scripts.
- Links open only for `http`, `https` and `mailto`. `command:`, `vscode:`, `file:` and other schemes are blocked.
- Mermaid runs in `strict` mode (no click handlers or HTML labels).
- Exported HTML and PDF files contain no scripts.

Remote images (`https://…`) are still loaded, so the image server can see that the document was opened.

### Light on memory
- Loads only when you open a reader. Nothing runs in the background.
- Uses VS Code's built-in Markdown renderer instead of bundling another one.
- The Mermaid library (3.5 MB) is loaded only for documents that contain diagrams.
- Readers in background tabs are unloaded and restored when you switch back.
- Live updates are batched while you type and skipped for hidden readers.
- The diagram cache has a fixed size limit.

## Usage

Open a Markdown file in the reader in any of these ways:

- Right-click the file in the Explorer, in the editor, or on its tab → **Open in Light MD Reader**
- Click the book icon in the editor title bar
- Press `Ctrl+Alt+M` while a Markdown file is focused
- Command Palette → **Light MD Reader: Open in Light MD Reader**

### Toolbar (top right, appears on hover)

| Button | What it does |
|---|---|
| ☰ | Table of contents |
| A− / A+ | Text size |
| ⚙ | Reading settings: theme, font, size, line height, column width, justify |
| ◎ | Focus mode |
| ⤓ | Export to HTML or PDF |
| ✎ | Open the source file at the spot you are reading |

### Keyboard shortcuts (inside the reader)

| Key | Action |
|---|---|
| `T` | Toggle table of contents |
| `F` | Toggle focus mode |
| `Esc` | Close popup / image / focus mode |
| `Ctrl+F` | Search in the document |
| `Ctrl+=` / `Ctrl+-` | Bigger / smaller text |

## Settings

| Setting | Description |
|---|---|
| `mdReader.browserPath` | Path to Chrome/Chromium/Brave/Edge for PDF export. Empty = auto-detect. |

PDF export needs one of those browsers. HTML export works without one.

## Contributing

Building from source and running the tests: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
