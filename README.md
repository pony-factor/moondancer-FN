<p align="center" style="margin: 0">
  <a href="https://github.com/pony-factor/moondancer-FN"><img src="./assets/moondancer-icon.png" alt="Moon Dancer cutie mark: purple crescent and three pink stars" width="80" /></a>
</p>
<h1 align="center" style="margin-top: 0">Moondancer FN</h1>

[![CI](https://github.com/pony-factor/moondancer-FN/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/pony-factor/moondancer-FN/actions/workflows/ci.yml)

`[^1]` [footnote syntax](https://www.markdownguide.org/extended-syntax/#footnotes) support to VS Code's Markdown editor and preview.

The extension icon and README emblem use Moon Dancer's purple-crescent-and-three-pink-stars cutie mark. The editable vector artwork is in [`assets/moondancer-cutie-mark.svg`](./assets/moondancer-cutie-mark.svg).


> This repository is a maintained fork of [houkanshan/vscode-markdown-footnote](https://github.com/houkanshan/vscode-markdown-footnote) by Mai Hou. The upstream work was distributed under the MIT License; its original copyright and permission notice are retained in [`LICENSE-base`](./LICENSE-base). This fork and its modifications are distributed under the GNU Affero General Public License version 3 or, at your option, any later version; see [`LICENSE`](./LICENSE).

## Outline sidebar

Open **Outline (Moondancer)** in Explorer to navigate headings in the active Markdown or MDX editor. Expand or collapse sections with the native tree controls, and select a heading to jump to it. The marker follows the current section as you move the cursor, and the heading tree updates as you edit, even before saving.

With VS Code's Git extension enabled, the sidebar header shows the current branch. Section expansion is remembered separately for each worktree, branch, and file during the window session. The Outline does not switch branches or save files.

## PDF-magic in independent VS Code tabs

Moondancer can display local `.pdf` documents through the **existing local checkout**
of [PDF-magic/viewer](https://github.com/PDF-magic/viewer). The viewer's built
JavaScript, CSS, PDF.js worker, images, and navigation features are loaded from
that checkout at runtime; Moondancer does **not** vendor or fork the viewer.

Build the reader in its own checkout once:

```sh
cd /path/to/PDF-magic/viewer
npm install
npm run build
```

In **User Settings**, set **Moondancer: PDF Viewer Checkout** (`moondancer.pdfViewerCheckout`)
to the trusted reader repository's absolute path (not its `dist` directory).
When unset, Moondancer checks `~/PDF-magic/viewer`,
`~/github/PDF-magic/viewer`, and `~/Developer/PDF-magic/viewer`. It does not run viewer assets from workspace
settings or discover viewer code in arbitrary workspace checkouts.
Rebuild the viewer after changing it, then reopen the PDF tab.

### Choose the viewer for PDFs

Right-click a PDF in Explorer and choose **Open With… → Moondancer
(PDF-magic)**, or run **Open Local PDF with Moondancer**. To override the
current PDF viewer by default, choose **Configure Default Editor for
'*.pdf'…** in the **Open With…** picker and select Moondancer. The equivalent
VS Code User Settings JSON is:

```json
{
  "workbench.editorAssociations": {
    "*.pdf": "moondancer.pdfViewer"
  }
}
```

Moondancer doesn't change existing editor associations itself. To use another
default again, remove this association or select a different default.

### Read a changed PDF alongside Git's actual change

In VS Code's Git **Source Control** view, right-click a changed PDF and select
**Open Git Change and Working PDF Beside It**. Git opens the normal comparison
for that particular staged or unstaged row. Moondancer opens the **current
working-tree PDF** in a separate native VS Code tab beside the comparison,
without replacing the comparison or changing focus.

The preview is not a page-by-page PDF diff or a preview of the staged bytes.
VS Code may display its normal binary-file indicator in the Git comparison.
If the working file was deleted, only the Git change opens.

### Open a web PDF

To open a remote PDF in its own editor tab, run
**Open Web PDF with PDF-magic** from the Command Palette and supply its URL.
The extension host downloads remote PDFs without forwarding your browser
cookies or authentication tokens; protected websites may refuse the request.
Local and remote PDFs are read-only. Each editor tab has its own page and search state.

### Dark mode and themed highlighting

A new PDF tab starts in the current VS Code light or dark theme until you
choose a theme in the PDF-magic toolbar. Use the reader’s **Theme color**
control to color its selection, search, and footnote highlights. Your last
chosen light/dark mode and accent are kept for newly opened PDF tabs; reader
notes and document data are not written to Moondancer’s extension settings.

The VS Code adapter supplies document bytes and translates existing reader
asset URLs; Browser background messaging, Chrome-only MIME interception, native-messaging enhancement,
and ChatGPT uploads aren't available in the VS Code webview. Browser use is unaffected, and
PDF-magic remains the single source of viewer code. The adapter keeps session
settings per PDF tab and doesn't call the browser's background service.
For PDF footnote fixes, rebuild the PDF-magic checkout that contains the fix and
reopen the document; updating Moondancer alone doesn't replace its reader assets.

## Features


- Hover to preview and jump between footnote reference and content by <kbd>cmd</kbd> / <kbd>ctrl</kbd> + <kbd>click</kbd>.

  ![Hover preview](assets/hover.png)

- Peek editor for quick editing and preview. Hover, navigation, and number allocation
  ignore escaped, commented, and code-example markers. Reusing a footnote reference
  doesn't create a duplicate definition.

  ![Peek footnote content](assets/peek-content.png)

  ![Peek footnote references](assets/peek-references.png)

- Command for inserting new footnote

- Press <kbd>cmd</kbd> + <kbd>shift</kbd> + <kbd>6</kbd> on macOS or <kbd>ctrl</kbd> + <kbd>shift</kbd> + <kbd>6</kbd> elsewhere. Enter an unused Markdown footnote name, leave it blank for the next free number, or press Escape to make no changes. If the Footnotes editor is already open beside your draft, Moondancer leaves the reference and cursor in the draft and focuses the matching definition in that editor. Otherwise it moves the cursor to the appended definition.

  ![Click to create a new footnote](assets/click-to-create.png)

  ![Use command to insert a footnote](assets/command-to-insert.png)

- Blockquote selected Markdown with <kbd>cmd</kbd> + <kbd>.</kbd> on macOS or <kbd>ctrl</kbd> + <kbd>.</kbd> on Windows/Linux. The **Blockquote Selection** command prefixes each selected line with `> ` (or `>` for blank lines) in a single undoable edit. It quotes full lines, handles multiple selections without duplicates, and leaves an unselected line after a trailing newline alone. This shortcut works only for selected Markdown text and can be turned off in Settings using `vscode-markdown-footnote.blockquoteSelectionShortcut` (enabled by default). With no selection or the option disabled, the existing Quick Fix shortcut remains available. You can also remap the command from Keyboard Shortcuts.

- Edit footnotes in a synchronized side editor. Run **Open Footnote Editor** to keep the current Markdown file's footnotes open beside your draft. Inserting a new footnote keeps the Markdown cursor at the reference and moves focus directly to the new footnote in the side editor. The side editor remembers its scroll/cursor position, and new definitions are placed beside the last footnote you were editing instead of always being appended to the end. Multiline footnote content is supported, including indented continuation lines, as originally requested in [upstream PR #14](https://github.com/houkanshan/vscode-markdown-footnote/pull/14).

- Optionally store footnote definitions in a separate sibling file. Enable `vscode-markdown-footnote.separateFootnoteFile` to keep references such as `[^1]` in the source document while definitions are read from and written to `footnotes.md`. The definition file is created automatically when a footnote is first inserted. `vscode-markdown-footnote.footnoteFileName` can change the file name. Hover, go-to-definition, reference lookup, clickable links, and the synchronized side editor follow the definitions across files.

- Spellcheck highlighted Markdown from VS Code's lightbulb / Quick Fix menu. **Spellcheck selection with Spellcheck Only** opens ChatGPT with the selected text addressed to the installed `@Spellcheck Only` plugin. The plugin name can be changed with `vscode-markdown-footnote.spellcheckPluginName`.

- Optionally make **Enter exit closing punctuation** in Markdown. Enable `vscode-markdown-footnote.skipClosingPunctuationOnEnter` (off by default) to move the caret past an immediately following `)`, `]`, or `}` instead of inserting a newline. If no closer follows the caret, Enter keeps its normal behavior. Suggestions, snippet editing, and rename prompts retain their original Enter handling. With multiple cursors, all cursors must precede a closing delimiter to skip; otherwise Enter inserts a newline normally.

- Render footnotes in the built-in Markdown preview, including marker-only definitions followed by two- or four-space indentation or tabs. Hover, navigation, and the synchronized side editor also recognize marker-only definitions. Unindented following paragraphs remain outside the note.

  ![Preview](assets/preview.png)

### Separate footnote file

Separate-file storage is opt-in and defaults to off, so existing Markdown documents keep their current same-file behavior. The Markdown preview can also render referenced definitions from a simple sibling Markdown file when VS Code supplies the local document context. It does not append unrelated notes or override an inline definition, and it won’t follow symlinks for unopened files. Refresh the preview after changing the sibling file. Remote and untitled previews keep their normal behavior.

### TODO

- Support `pandoc-citeproc` format [citations](https://crsh.github.io/papaja_man/writing.html#citations)

## Build and use this fork locally

This fork does not need to be published to the VS Code Marketplace. You can run it directly from the source checkout while developing, or package it as a local `.vsix` and install it into your normal VS Code profile.

### Prerequisites

Install:

- [Visual Studio Code](https://code.visualstudio.com/)
- [Git](https://git-scm.com/)
- [Node.js](https://nodejs.org/) with npm

### 1. Clone and install dependencies

```sh
git clone https://github.com/pony-factor/moondancer-FN.git
cd moondancer-FN
npm install
```

### 2. Compile the extension

```sh
npx tsc -p .
```

The compiled JavaScript is written to the `out/` directory.

### 3. Run it directly for development

Open the repository in VS Code:

```sh
code .
```

Then press <kbd>F5</kbd>, or open **Run and Debug** and choose **Run Extension**.

VS Code will compile the extension and open a separate **Extension Development Host** window with this checkout loaded. You can test the extension there without installing or publishing anything.

After changing the source, stop the development host and press <kbd>F5</kbd> again to rebuild and relaunch it.

### 4. Install this fork into your normal VS Code

Package the current checkout as a local VS Code extension:

```sh
npx vsce package --out markdown-footnote-local.vsix
```

Install that file:

```sh
code --install-extension markdown-footnote-local.vsix --force
```

If the `code` command is not available in your shell, open VS Code, go to the **Extensions** view, open the **...** menu, choose **Install from VSIX...**, and select `markdown-footnote-local.vsix`.

Reload VS Code after installation if prompted.

### Rebuild after making changes

To replace the locally installed copy with a new build:

```sh
npx tsc -p .
npx vsce package --out markdown-footnote-local.vsix
code --install-extension markdown-footnote-local.vsix --force
```

No Marketplace publishing step is required.

## Contributing

- File bugs and feature requests in [GitHub Issues](https://github.com/pony-factor/moondancer-FN/issues).

### Dev

- Fork this repository
- `npm install`
- Create your feature branch: `git checkout -b my-new-feature`
- Make changes and add tests
- `npm run test:watch` and check your changes by pressing `F5`
- Commit your changes: `git commit -am 'feat: Add some feature'`
- Push to the branch: `git push origin my-new-feature`
- Submit a pull request

## Thanks

- [Mai Hou's original VSCode Markdown Footnote project](https://github.com/houkanshan/vscode-markdown-footnote)
- [Markdown Footnotes](https://github.com/mjbvz/vscode-markdown-footnotes)
- [Markdown Memo](https://github.com/svsool/vscode-memo)

## License

This fork is licensed under the [GNU Affero General Public License v3.0 or later](./LICENSE).

The upstream code by Mai Hou was originally distributed under the MIT License. Its original copyright and permission notice are preserved in [`LICENSE-base`](./LICENSE-base).

## Changelog

See changelog [here](./CHANGELOG.md).
