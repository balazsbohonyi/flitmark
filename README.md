<div align="center">
   <img src="./docs/images/flitmark-logo.png" alt="Flitmark logo" width="96" height="96">
   <h1>Flitmark</h1>
   <p><em>Markdown that looks finished while you're still writing it.</em></p>
</div>

Flitmark is a fast desktop Markdown editor that renders your notes right where you type. Type `**bold**` and it turns bold, start a line with `#` and it becomes a heading, paste a table and it draws as a table. The Markdown syntax only shows up on the line your caret is on, so you can still see and change it whenever you want.

It handles the things real notes and READMEs are made of: task lists you can tick with a click, links, images, code blocks with syntax colors, math, Mermaid diagrams and the bits of HTML that GitHub READMEs use. When you want the plain text, one shortcut switches to the raw source, and another to a clean reading view.

Open any Markdown file and it appears almost instantly, without a vault or an account. Flitmark saves only the characters you changed, so the file on disk stays exactly as you wrote it. Around the editor, the window works like VS Code or Sublime Text: tabs, a folder sidebar, free splits and command palettes.

![Flitmark with a folder of notes open: the files on the left, and a rendered note with links, a task list and a table](docs/images/editor.png)

## Why it exists

Good inline Markdown editing usually comes bundled with something heavy. Note-taking apps want you to build a vault and live inside it. Fast editors like Sublime Text show you raw Markdown and nothing else. Viewers render nicely but can't edit.

I wanted the small thing in between: open a README, see it rendered at once, and start typing. No vault, no sync, no account, no plugin system. Just files and folders you already have.

I'm building it first for myself, as the Markdown tool I'd open every day. If it works for me, it should work for anyone who keeps notes and docs in folders and git repos.

## Install

Flitmark runs on Windows 11. Pick a download from the [releases page](https://github.com/balazsbohonyi/flitmark/releases):

- **Installer:** `Flitmark_<version>_x64-setup.exe`
- **Portable:** `Flitmark_<version>_x64-portable.zip`. Unpack it into a folder you can write to and run `flitmark.exe`. Everything it stores stays in a `data` folder beside the app.

### Windows warns about the app

Flitmark isn't signed, so SmartScreen may say "Windows protected your PC". Choose **More info**, then **Run anyway**. If you'd rather be sure first, check the download.

### Check a download

Each release has a `SHA256SUMS.txt`. In the folder with your download, run:

```powershell
Get-FileHash .\Flitmark_*
```

The hash must match the line for that file. Upper and lower case don't matter.

### Open files from Explorer

At the end, the installer asks whether `.md` and `.markdown` files should open with Flitmark. No is the default, and a silent install doesn't ask. If you have already picked an app for these files, Windows keeps your choice: pick Flitmark in **Settings > Apps > Default apps**, or with **Open with** in Explorer. Uninstalling puts back what was there before.

Select several files in Explorer and press Enter, and they all open as tabs in one window.

### Open files from the command line

Give Flitmark files or folders when you start it. The installer doesn't add it to `PATH`, so use the full path. This is the default install folder:

```powershell
& "$env:LOCALAPPDATA\Flitmark\flitmark.exe" notes.md C:\Projects\docs
```

A file opens in a tab, and a folder opens in the sidebar. If Flitmark is already running, they open in that window. The installed and the portable copy each run as their own app, with their own files.

Flitmark doesn't open network paths such as `\\server\share\notes.md`, because reading one makes Windows contact that server. Copy the file to a local drive first.

## Features

### Editing

- **Live preview.** Headings, emphasis, links, lists, quotes, tables, code and images draw in place. The syntax appears only where your caret is.
- **GitHub callouts.** Note, Tip, Important, Warning and Caution, with their icons and colors.
- **Three views for each tab.** Live preview, a reading view that can't be edited (<kbd>Ctrl</kbd>+<kbd>R</kbd>), and the raw source with its own colors (<kbd>Ctrl</kbd>+<kbd>E</kbd>).
- **Linked views.** <kbd>Ctrl</kbd>+click a view button to open the same file in that view, beside the first. The two scroll together.
- **Formatting shortcuts** for bold, italic, inline code, strikethrough, links and heading levels.
- **Lists and tasks.** Enter continues a list, Tab nests an item, and a click checks a task.
- **Smart paste.** Paste an address over selected text to make a link.
- **Drag selected text** to another place.
- **Frontmatter** folds into one row with a field count.
- **Tables and code blocks inside list items**, and striped tables.
- **New documents** start untitled, with Save As, Revert and Open Recent.

### Diagrams that look good

Write a ` ```mermaid ` block, move the caret away, and it becomes a diagram. Flitmark draws them with [Pele](https://pele.run), the Mermaid renderer Obsidian uses, which covers every diagram type built into Mermaid 12.1. Diagrams take their colors from your theme, keep the colors their author picked, and can be resized, zoomed and panned. Pele lays them out its own way, so they won't look exactly as they do on GitHub.

<table>
  <tr>
    <td><a href="docs/images/diagram-git-graph.png"><img src="docs/images/diagram-git-graph.png" alt="A git graph with six colored branches merging and splitting, in the Dark theme"></a></td>
    <td><a href="docs/images/diagram-timeline.png"><img src="docs/images/diagram-timeline.png" alt="Two timelines of Hawaiian history in blue and orange blocks, in the Light theme"></a></td>
  </tr>
  <tr>
    <td><a href="docs/images/diagram-c4.png"><img src="docs/images/diagram-c4.png" alt="A C4 component diagram of a banking system, in the Dark theme"></a></td>
    <td><a href="docs/images/diagram-mindmap.png"><img src="docs/images/diagram-mindmap.png" alt="A mind map about Hawaiʻi with colored branches, in the Light theme"></a></td>
  </tr>
  <tr>
    <td><a href="docs/images/diagram-sankey.png"><img src="docs/images/diagram-sankey.png" alt="A sankey diagram of energy flows, in the Dark theme"></a></td>
    <td><a href="docs/images/diagram-sequence.png"><img src="docs/images/diagram-sequence.png" alt="A sequence diagram of an order going through a web app, an API gateway and a bank, in the Light theme"></a></td>
  </tr>
</table>

Put the caret in a diagram's source and a floating preview opens beside it, redrawing as you type:

![Editing the source of a pie chart in the Fjord theme, with the drawn chart in a floating preview](docs/images/diagram-live-edit.png)

**Try it yourself.** Download [`math-mermaid-gallery.md`](tests/fixtures/math-mermaid-gallery.md) (on GitHub, use the **Download raw file** button) and open it in Flitmark. It holds all 58 examples from Pele's gallery, from flowcharts and git graphs to sankeys and mind maps, plus a page of heavy math. A few of the newest diagram types may show a small note instead of a drawing.

### Code, math and HTML

- **Code blocks** with syntax colors, a language label and a copy button. Inline hex colors show a square of their color.
- **Math** in `$…$` and `$$…$$`, drawn with KaTeX.
- **The HTML that READMEs use:** centered blocks, tables, folds, keyboard keys, images, and SVG pictures.

![A Mermaid flowchart and a formula, both drawn inside the note](docs/images/diagram-and-math.png)

Math, Mermaid and HTML can each be switched off. Diagrams can also be centered and drawn in a font of their own.

### Other text files

- **Any text file opens,** not only Markdown. Files that aren't text, and files too large to open, are refused with a message.
- **Code files in color.** JSON (with comments), JavaScript, TypeScript, Vue, HTML, CSS, Sass, Less, YAML, TOML, Rust, XML, SVG, shell, PowerShell and SQL are colored out of the box. Which extensions get colors is a setting.
- **About a hundred languages** in fenced code blocks, each loaded the first time a block needs it.
- **Colored Markdown source.** The source view colors the Markdown syntax itself, or stays plain if you prefer.

### Tabs and splits

- **Split right or down**, as often as you like, with the same file in two panes if you want. Double-click a tab to maximize its pane.
- **Tabs** can be dragged between panes, pinned, moved and cycled from the keyboard.
- **Images open in tabs** too.
- **Move a tab** to the neighboring pane or into a new split from the keyboard.
- **One find bar** for every pane, and dimmed panes when they don't have focus.
- **It comes back as you left it:** tabs, splits, folders and unsaved text, untitled files included, and the window and sidebar too.

![The rendered note on the left and its Markdown source on the right](docs/images/split-view.png)

### Files and folders

- **Several folders at once** in the sidebar. Create, rename, move and delete files, one or many at a time. Deleted files go to the Recycle Bin, unless you ask for a permanent delete.
- **Links follow your files.** When you rename or move a file, Flitmark can update the links that point to it.
- **Git colors** for new, changed and ignored files, and the branch in the status bar.
- **Drag and drop** files in from the desktop and out to it, or from the sidebar onto any pane. Open several selected files at once.
- **Big deletes** show their progress and can be cancelled.
- **A tidy tree** with file-type icons, names and extensions you choose to hide, and the active file shown in the tree.
- **Fast in big folders,** thanks to an index that keeps Go to File, link updates and search quick.
- **Changes from outside** are picked up. If you also have unsaved edits, you choose which version to keep.
- **Large files** over 10 MB open as plain source to stay quick. <kbd>Ctrl</kbd>+<kbd>E</kbd> renders them anyway.

### Links and pictures

- **Follow a link** with <kbd>Ctrl</kbd>+click, to a file, a heading or a line. Links to missing files are marked.
- **Back and forward** through the places you've been, across files.
- **Find File References** lists every link to the current file.
- **Paste or drop a picture** and it's saved beside your document. Drag its corner to resize it.

### Finding things

- **Go to File** (<kbd>Ctrl</kbd>+<kbd>P</kbd>) finds any file or folder by name.
- **Command palette** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>) runs any command.
- **Find and replace** in a file, and **search in all open folders** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>), with case, whole word and regular expressions.
- **Outline, go to line, sticky headings** and an optional **minimap**.
- **Search results on the scrollbar,** and filters for which files a search looks in.
- **A status bar** with the line and column, the selection, a word count, the line ending, the encoding and the language.

### Look and settings

- **Seven themes:** Dark, Light, Sepia, Monochrome, Onyx, Fjord and Moss, or follow Windows. Copy one to change any color in a theme editor with a live preview.
- **An interface font and size** of their own, apart from the document's.
- **Eight font presets**, with 19 bundled fonts. Make your own from those or from the fonts on your computer.
- **A settings screen** with search. It writes plain files you can edit yourself.
- **Your own shortcuts,** recorded on screen or written in `keybindings.json`.
- **Full screen, distraction free mode, window zoom,** line numbers, word wrap, a content width limit, a compact density, and a menu bar that stays visible or folds away.
- **Full menus.** Eight menus hold the commands, each with an underlined letter for keyboard use. Help lists the keyboard shortcuts and the open-source licenses, and shows the release notes.

![The settings screen with the theme cards](docs/images/themes.png)

## Principles

- **Your file belongs to you.** The Markdown text is the document. Flitmark never parses and re-serializes it, so git diffs show only the lines you changed. Line endings, encodings and odd formatting survive a save untouched.
- **Speed is a feature, with numbers.** The release build is ready within 1.5 seconds of launch, opens a 1 MB file in under 100 ms, switches tabs in under 50 ms, and handles each keystroke in under 16 ms even in that 1 MB file. Each number is a target measured on real files on Windows.
- **Never lose work.** Unsaved edits survive closing the app or a crash. Close it mid-sentence and your words are there tomorrow.
- **Other people's files are untrusted.** Opening a hostile document should be harmless.
- **Everything is a file.** Settings, keybindings and themes are plain files you can edit.

## Privacy

There is no account and no telemetry. Flitmark sends nothing about you or your files anywhere, and it doesn't check for updates.

It goes online in two cases. A document that shows a picture from the web makes Flitmark fetch that picture, and a link you follow opens in your browser.

Your settings, session and unsaved text are stored in `%APPDATA%\com.balazsbohonyi.flitmark`, or in the `data` folder of a portable copy.

## Scope

Flitmark stays small on purpose. It has no wiki links, multi-cursor, spellcheck, plugins, sync, export, accounts or telemetry. Those are different products.

Windows comes first. The code is kept portable, but there are no macOS or Linux builds yet.

## Why Rust

Flitmark is built with [Tauri](https://tauri.app). The interface and the editor run in the web view Windows already has (Vue and CodeMirror 6), so the download stays around 10 MB. Everything that touches the system is Rust: reading and saving files, searching, scanning links and watching for changes. The page can't write to a path it wasn't given, and none of that work blocks your typing.

## For developers

- [Developer setup](docs/DEV-SETUP.md): build and run it from source
- [Releasing](docs/RELEASING.md): how a version gets out
- [Changelog](CHANGELOG.md)
- [Architecture](ai-docs/architecture/architecture.md): how it fits together
- [Project](ai-docs/project.md): who it's for and why
- [ISA](ISA.md): what must be true, as checkable claims.
  - [What is an ISA?](docs/WHAT-IS-AN-ISA.md) explains the idea, which comes from Daniel Miessler's post [The Entire Game for AI Is Articulation of Ideal State](https://danielmiessler.com/blog/ai-ideal-state-articulation)

## Credits

- **Fonts.** Every bundled font is open source under the SIL Open Font License. Their names and copyright lines are in [`fonts-LICENSE.txt`](public/fonts-LICENSE.txt).
- **File icons** come from [Pierre VS Code Icons](https://github.com/pierrecomputer/vscode-icons), [T3 Code](https://github.com/pingdotgg/t3code), [Lucide](https://lucide.dev) and [Simple Icons](https://simpleicons.org). See [`file-icons-LICENSE.txt`](public/file-icons-LICENSE.txt).
- **Everything else** Flitmark is built on is listed in the app under Help > About Flitmark, with the full texts in [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt).

## License

Flitmark is open source under the [MIT License](LICENSE).
