import * as vscode from 'vscode';
import {
  getFootnoteDefinitionEndOffset,
  parseFootnoteDefinitions,
  serializeFootnoteContent,
} from './utils/footnoteDefinitions';
import {
  getFootnoteDocumentUri,
  isFootnoteFile,
  resolveFootnoteDocument,
} from './utils/footnoteStorage';

type UpdateFootnoteMessage = {
  type: 'updateFootnote';
  name: string;
  content: string;
};

type ReadyMessage = {
  type: 'ready';
};

type FocusFootnoteMessage = {
  type: 'focusFootnote';
  name: string;
};

type WebviewMessage = UpdateFootnoteMessage | ReadyMessage | FocusFootnoteMessage;

export default class FootnoteEditor implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private sourceUri: vscode.Uri | undefined;
  private definitionUri: vscode.Uri | undefined;
  private webviewReady = false;
  private syncRevision = 0;
  private pendingFocusName: string | undefined;
  private applyingWebviewEdit = false;
  private webviewEditQueue: Promise<void> = Promise.resolve();
  private readonly lastFocusedFootnoteByDocument = new Map<string, string>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor() {
    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (
          this.applyingWebviewEdit ||
          !this.panel ||
          !this.definitionUri ||
          event.document.uri.toString() !== this.definitionUri.toString()
        ) {
          return;
        }
        void this.syncFromSourceUri();
      }),
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (
          !this.panel ||
          !editor ||
          editor.document.languageId !== 'markdown' ||
          isFootnoteFile(editor.document)
        ) {
          return;
        }
        void this.setSourceDocument(editor.document);
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (!this.panel || !this.sourceUri) {
          return;
        }
        if (
          event.affectsConfiguration('vscode-markdown-footnote.separateFootnoteFile') ||
          event.affectsConfiguration('vscode-markdown-footnote.footnoteFileName')
        ) {
          void this.syncFromSourceUri();
        }
      }),
    );
  }

  async open(document: vscode.TextDocument, focusName?: string) {
    if (document.languageId !== 'markdown' || isFootnoteFile(document)) {
      return;
    }

    this.pendingFocusName = focusName;
    if (focusName) {
      this.lastFocusedFootnoteByDocument.set(document.uri.toString(), focusName);
    }
    await this.setSourceDocument(document, false);
    this.ensurePanel();
    this.panel!.reveal(vscode.ViewColumn.Beside, false);

    if (this.webviewReady) {
      await this.sync(document);
    }
  }

  async focusExisting(document: vscode.TextDocument, name: string): Promise<boolean> {
    const panel = this.panel;
    if (!panel || document.languageId !== 'markdown' || isFootnoteFile(document)) {
      return false;
    }

    this.pendingFocusName = name;
    this.lastFocusedFootnoteByDocument.set(document.uri.toString(), name);
    await this.setSourceDocument(document, false);
    if (this.panel !== panel) {
      return false;
    }
    // Reuse its current group (normally beside the draft), not Beside relative
    // to whichever side happens to have focus.
    panel.reveal(undefined, false);
    if (this.webviewReady) {
      await this.sync(document);
    }
    return true;
  }

  getDefinitionInsertionPosition(
    sourceDocument: vscode.TextDocument,
    definitionDocument: vscode.TextDocument,
  ): vscode.Position | undefined {
    const footnoteName = this.lastFocusedFootnoteByDocument.get(sourceDocument.uri.toString());
    if (!footnoteName) {
      return undefined;
    }

    const definitionEndOffset = getFootnoteDefinitionEndOffset(
      definitionDocument.getText(),
      footnoteName,
    );
    if (definitionEndOffset === undefined) {
      return undefined;
    }

    const definitionEndLine = definitionDocument.positionAt(definitionEndOffset).line;
    if (definitionEndLine + 1 < definitionDocument.lineCount) {
      return new vscode.Position(definitionEndLine + 1, 0);
    }

    return definitionDocument.lineAt(definitionEndLine).range.end;
  }

  dispose() {
    this.panel?.dispose();
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  private async setSourceDocument(document: vscode.TextDocument, sync = true) {
    this.sourceUri = document.uri;
    const definitionDocument = await resolveFootnoteDocument(document);
    this.definitionUri = definitionDocument?.uri || getFootnoteDocumentUri(document);
    if (sync && this.webviewReady) {
      await this.sync(document);
    }
  }

  private ensurePanel() {
    if (this.panel) {
      return;
    }

    this.panel = vscode.window.createWebviewPanel(
      'vscodeMarkdownFootnote.editor',
      'Footnotes',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      },
    );
    this.webviewReady = false;
    this.panel.webview.html = this.getHtml(this.panel.webview);
    this.panel.webview.onDidReceiveMessage(
      (message: WebviewMessage) => void this.handleMessage(message),
      undefined,
      this.disposables,
    );
    this.panel.onDidDispose(
      () => {
        this.panel = undefined;
        this.sourceUri = undefined;
        this.definitionUri = undefined;
        this.webviewReady = false;
        this.pendingFocusName = undefined;
      },
      undefined,
      this.disposables,
    );
  }

  private async handleMessage(message: WebviewMessage) {
    if (message.type === 'ready') {
      this.webviewReady = true;
      await this.syncFromSourceUri();
      return;
    }

    if (message.type === 'focusFootnote') {
      if (this.sourceUri) {
        this.lastFocusedFootnoteByDocument.set(this.sourceUri.toString(), message.name);
      }
      return;
    }

    if (message.type !== 'updateFootnote' || !this.definitionUri) {
      return;
    }

    this.webviewEditQueue = this.webviewEditQueue.then(
      () => this.applyFootnoteUpdate(message),
      () => this.applyFootnoteUpdate(message),
    );
    await this.webviewEditQueue;
  }

  private async applyFootnoteUpdate(message: UpdateFootnoteMessage) {
    if (!this.definitionUri) {
      return;
    }

    let document: vscode.TextDocument;
    try {
      document = await vscode.workspace.openTextDocument(this.definitionUri);
    } catch (error) {
      await this.syncFromSourceUri();
      return;
    }

    const definition = parseFootnoteDefinitions(document.getText()).find(
      ({ name }) => name === message.name,
    );
    if (!definition) {
      await this.syncFromSourceUri();
      return;
    }

    const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    const edit = new vscode.WorkspaceEdit();
    edit.replace(
      document.uri,
      new vscode.Range(
        document.positionAt(definition.contentStartOffset),
        document.positionAt(definition.contentEndOffset),
      ),
      serializeFootnoteContent(message.content, eol),
    );

    this.applyingWebviewEdit = true;
    try {
      const applied = await vscode.workspace.applyEdit(edit);
      if (!applied) {
        await this.syncFromSourceUri();
      }
    } finally {
      this.applyingWebviewEdit = false;
    }
  }

  private async syncFromSourceUri() {
    if (!this.sourceUri) {
      return;
    }
    const sourceDocument = await vscode.workspace.openTextDocument(this.sourceUri);
    await this.setSourceDocument(sourceDocument, false);
    await this.sync(sourceDocument);
  }

  private async sync(document: vscode.TextDocument) {
    if (!this.panel || !this.webviewReady || !this.sourceUri) {
      return;
    }

    if (document.uri.toString() !== this.sourceUri.toString()) {
      return;
    }

    const panel = this.panel;
    const revision = ++this.syncRevision;
    const definitionDocument = await resolveFootnoteDocument(document);
    if (this.panel !== panel || revision !== this.syncRevision ||
        document.uri.toString() !== this.sourceUri?.toString()) {
      return;
    }
    this.definitionUri = definitionDocument?.uri || getFootnoteDocumentUri(document);
    const focusName = this.pendingFocusName;
    this.pendingFocusName = undefined;
    await panel.webview.postMessage({
      type: 'setFootnotes',
      documentKey: document.uri.toString(),
      fileName: document.fileName.split(/[\\/]/).pop() || document.fileName,
      footnotes: definitionDocument
        ? parseFootnoteDefinitions(definitionDocument.getText()).map(({ name, content }) => ({
            name,
            content,
          }))
        : [],
      focusName,
    });
  }

  private getHtml(webview: vscode.Webview) {
    const nonce = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const cspSource = webview.cspSource;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Footnotes</title>
  <style>
    body {
      margin: 0;
      padding: 0 14px 24px;
      color: var(--vscode-editor-foreground);
      background: var(--vscode-editor-background);
      font-family: var(--vscode-font-family);
    }
    header {
      position: sticky;
      top: 0;
      z-index: 1;
      padding: 12px 0 10px;
      background: var(--vscode-editor-background);
      border-bottom: 1px solid var(--vscode-panel-border);
    }
    #fileName {
      display: block;
      margin-top: 3px;
      color: var(--vscode-descriptionForeground);
      font-size: 0.9em;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #empty {
      margin-top: 18px;
      color: var(--vscode-descriptionForeground);
    }
    .footnote {
      margin-top: 16px;
    }
    .footnote label {
      display: block;
      margin-bottom: 6px;
      font-family: var(--vscode-editor-font-family);
      font-weight: 600;
    }
    textarea {
      box-sizing: border-box;
      width: 100%;
      min-height: 110px;
      resize: vertical;
      padding: 9px 10px;
      color: var(--vscode-input-foreground);
      background: var(--vscode-input-background);
      border: 1px solid var(--vscode-input-border, transparent);
      font: inherit;
      line-height: 1.45;
      outline: none;
    }
    textarea:focus {
      border-color: var(--vscode-focusBorder);
    }
  </style>
</head>
<body>
  <header>
    <strong>Footnotes</strong>
    <span id="fileName"></span>
  </header>
  <div id="empty">No footnotes in this Markdown file.</div>
  <div id="list"></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const list = document.getElementById('list');
    const empty = document.getElementById('empty');
    const fileName = document.getElementById('fileName');
    let currentDocumentKey;
    let pendingRenderFocus;
    let renderRevision = 0;

    function readViewState(documentKey) {
      const state = vscode.getState() || {};
      return state[documentKey] || {};
    }

    function writeViewState(documentKey, patch) {
      if (!documentKey) {
        return;
      }
      const state = vscode.getState() || {};
      vscode.setState({
        ...state,
        [documentKey]: {
          ...(state[documentKey] || {}),
          ...patch,
        },
      });
    }

    function rememberCurrentView() {
      if (!currentDocumentKey) {
        return;
      }
      const active = document.activeElement;
      const activeName = active && active.dataset ? active.dataset.name : undefined;
      const patch = { scrollY: window.scrollY };
      if (activeName) {
        patch.activeName = activeName;
        patch.selectionStart = typeof active.selectionStart === 'number' ? active.selectionStart : undefined;
        patch.selectionEnd = typeof active.selectionEnd === 'number' ? active.selectionEnd : undefined;
      }
      writeViewState(currentDocumentKey, patch);
    }

    function render(message) {
      rememberCurrentView();

      const hadFocus = document.hasFocus();
      const revision = ++renderRevision;
      if (currentDocumentKey !== message.documentKey) {
        pendingRenderFocus = undefined;
      }
      currentDocumentKey = message.documentKey;
      pendingRenderFocus = message.focusName || pendingRenderFocus;
      const savedView = readViewState(currentDocumentKey);
      const activeName = savedView.activeName;
      const selectionStart = savedView.selectionStart;
      const selectionEnd = savedView.selectionEnd;
      const savedScrollY = typeof savedView.scrollY === 'number' ? savedView.scrollY : 0;

      fileName.textContent = message.fileName || '';
      list.textContent = '';
      empty.hidden = message.footnotes.length > 0;

      for (const footnote of message.footnotes) {
        const section = document.createElement('section');
        section.className = 'footnote';

        const label = document.createElement('label');
        label.textContent = '[^' + footnote.name + ']';

        const textarea = document.createElement('textarea');
        textarea.value = footnote.content;
        textarea.dataset.name = footnote.name;
        textarea.setAttribute('aria-label', 'Footnote ' + footnote.name);
        textarea.addEventListener('focus', () => {
          writeViewState(currentDocumentKey, {
            activeName: footnote.name,
            selectionStart: textarea.selectionStart,
            selectionEnd: textarea.selectionEnd,
          });
          vscode.postMessage({
            type: 'focusFootnote',
            name: footnote.name,
          });
        });
        textarea.addEventListener('select', () => {
          writeViewState(currentDocumentKey, {
            activeName: footnote.name,
            selectionStart: textarea.selectionStart,
            selectionEnd: textarea.selectionEnd,
          });
        });
        textarea.addEventListener('input', () => {
          vscode.postMessage({
            type: 'updateFootnote',
            name: footnote.name,
            content: textarea.value,
          });
        });

        label.appendChild(textarea);
        section.appendChild(label);
        list.appendChild(section);
      }

      const requestedFocus = pendingRenderFocus;
      const targetName = requestedFocus || (hadFocus ? activeName : undefined);

      requestAnimationFrame(() => {
        if (revision !== renderRevision) {
          return;
        }
        pendingRenderFocus = undefined;
        window.scrollTo(0, savedScrollY);

        if (!targetName) {
          return;
        }

        const target = Array.from(list.querySelectorAll('textarea')).find(
          (textarea) => textarea.dataset.name === targetName,
        );
        if (!target) {
          return;
        }

        target.focus({ preventScroll: true });
        if (requestedFocus) {
          const end = target.value.length;
          target.setSelectionRange(end, end);
          target.scrollIntoView({ block: 'nearest' });
        } else if (selectionStart !== undefined && selectionEnd !== undefined) {
          target.setSelectionRange(selectionStart, selectionEnd);
        }

        writeViewState(currentDocumentKey, {
          scrollY: window.scrollY,
          activeName: targetName,
          selectionStart: target.selectionStart,
          selectionEnd: target.selectionEnd,
        });
      });
    }

    window.addEventListener('scroll', () => {
      if (currentDocumentKey) {
        writeViewState(currentDocumentKey, { scrollY: window.scrollY });
      }
    }, { passive: true });

    window.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'setFootnotes') {
        render(event.data);
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
  }
}
