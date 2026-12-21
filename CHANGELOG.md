# Changelog

What changed in each version of Flitmark, newest first.

## Unreleased

No changes yet.

## 1.0.0-beta.1 — not released yet

The first version of Flitmark: a fast desktop Markdown editor for Windows that renders where you type.

### Editing

- **Live preview.** Markdown is drawn as you write it, and the syntax shows up only where your caret is. Headings, emphasis, links, lists, quotes, rules, tables, code and images all draw in place.
- **Three views per tab.** Live preview, a reading view with nothing to edit (`Ctrl+R`), and the raw source with its own colors (`Ctrl+E`).
- **Linked views.** Open the same file in another view beside the first, and the two scroll together.
- **Formatting keys.** Bold, italic, inline code, strikethrough, links and heading levels, each with a shortcut.
- **Lists that help.** Enter continues a list, Tab nests an item, and a click checks a task.
- **Smart paste.** Paste an address over selected text to make a link.
- **Drag to move.** Drag selected text to another place.
- **Frontmatter** is one row with a field count, which opens when you need it.

### Code, math, diagrams and HTML

- **Code blocks** are colored by language, with a label and a copy button. An inline hex color shows a square of that color.
- **Math** between `$…$` and `$$…$$` is drawn with KaTeX.
- **Mermaid diagrams** are drawn in place. Resize, zoom and pan them, and see a floating preview while you edit one.
- **Safe HTML.** The tags READMEs use are drawn: centered headers, folds, keyboard keys, images and SVG pictures. No script in a document ever runs.

### Files and tabs

- **Byte-exact saves.** Only what you changed is written. Line endings, encoding and formatting stay as they were.
- **Nothing is lost.** Unsaved text survives closing the app and crashes, untitled tabs included.
- **Outside changes** are picked up. If you also have unsaved edits, Flitmark asks which version to keep.
- **Tabs** can be dragged, pinned and cycled, and show the icon of their file type.
- **Splits.** Divide the window right or down as often as you like. Double-click a tab to maximize its pane.
- **Images open in a tab** of their own.
- **Large files.** Files over 10 MB open as plain source to stay quick, and can be rendered with `Ctrl+E`.

### Folders

- **Sidebar.** Open several folders at once. Create, rename, move and delete files, one or many at a time. Deleted files go to the Recycle Bin.
- **Links follow your files.** Rename or move a file, and Flitmark can update every link that points to it.
- **Git colors.** New, changed and ignored files are colored in the tree, and the status bar shows the branch.
- **Drag and drop** files in from Explorer and out to it.

### Links and pictures

- **Follow links** with `Ctrl+click`, to a file, a heading or a line. Links to missing files are marked.
- **Back and forward** through the places you have been, across files, with keys or the mouse buttons.
- **File references.** See every link that points to the file you are in (`Shift+F12`).
- **Pictures.** Paste or drop one and it is saved beside your document. Drag its corner to resize it.

### Finding things

- **Go to File** (`Ctrl+P`) finds any file or folder by name, and the **command palette** (`Ctrl+Shift+P`) any command.
- **Find and replace** in a file, and **search** across all open folders, with case, whole word and regular expressions.
- **Outline** of the headings, **go to line**, sticky headings, and a **minimap** of the page.

### Look and settings

- **Seven themes:** Dark, Light, Sepia, Monochrome, Onyx, Fjord and Moss. Copy one and change any color, with warnings when the contrast is low.
- **Eight font presets**, and your own. Pick fonts, sizes and line heights, or use the fonts on your computer.
- **Settings screen** with a search, for everything that can be changed. It writes plain files you can edit yourself.
- **Your own shortcuts,** recorded on the screen or written in `keybindings.json`.
- **Full screen and distraction free** modes, window zoom, and a menu bar that can stay visible or fold away.

### Installing

- **Installer or portable zip.** The portable version keeps all its data in a folder beside the app.
- **Open from Explorer.** The installer offers to open `.md` and `.markdown` files with Flitmark. No is the default, an app you already picked stays, and uninstalling puts back what was there.
- **Open from the command line.** Give files and folders when you start Flitmark: files open in tabs, folders in the sidebar. A running Flitmark takes them in its own window, and several files opened together from Explorer end up in one window.
- **Copies side by side.** The installed and the portable copy each run as their own app, with their own files.
- **Local files only.** Network paths such as `\\server\share` are refused, because reading one makes Windows contact that server.
- **No account, no telemetry.** Flitmark sends nothing. It goes online only for pictures a document shows from the web, and for pages you open in your browser.
