import * as vscode from 'vscode';
import FootnoteEditor from '../../FootnoteEditor';
import quickInsertFootnote, { buildDefinitionAppendText, nextFootnoteName, validateFootnoteName } from '../quickInsertFootnote';

/* eslint-disable @typescript-eslint/naming-convention -- mocks use the exact VS Code properties */
jest.mock('vscode', () => {
  class Position {
    constructor(readonly line: number, readonly character: number) {}
  }
  class Selection {
    constructor(readonly anchor: Position, readonly active: Position) {}
  }
  class WorkspaceEdit {
    readonly actions: any[] = [];
    createFile(uri: vscode.Uri, options: unknown) { this.actions.push({ uri, options }); }
    insert(uri: vscode.Uri, pos: Position, text: string) { this.actions.push({ uri, pos, text }); }
  }
  const disposable = () => ({ dispose: jest.fn() });
  const makeUri = (fsPath: string) => ({ scheme: 'file', fsPath, toString: () => fsPath });
  return {
    Uri: { file: makeUri }, Position, Selection, WorkspaceEdit, Range: Selection,
    ViewColumn: { Beside: -2 }, EndOfLine: { LF: 1, CRLF: 2 },
    window: {
      showInputBox: jest.fn(), showWarningMessage: jest.fn(), showTextDocument: jest.fn(),
      onDidChangeActiveTextEditor: jest.fn(disposable), createWebviewPanel: jest.fn(),
    },
    workspace: {
      getConfiguration: jest.fn(), openTextDocument: jest.fn(), applyEdit: jest.fn(),
      onDidChangeTextDocument: jest.fn(disposable), onDidChangeConfiguration: jest.fn(disposable),
    },
  };
});

const inputBox = vscode.window.showInputBox as jest.Mock;
const warn = vscode.window.showWarningMessage as jest.Mock;
const openDocument = vscode.workspace.openTextDocument as jest.Mock;
const configure = vscode.workspace.getConfiguration as jest.Mock;
const applyEdit = vscode.workspace.applyEdit as jest.Mock;
const showDocument = vscode.window.showTextDocument as jest.Mock;
const createPanel = vscode.window.createWebviewPanel as jest.Mock;

function document(file: string, initial: string, languageId = 'markdown') {
  let text = initial;
  const uri = vscode.Uri.file(file);
  const doc = {
    uri, fileName: file, languageId, version: 1, eol: vscode.EndOfLine.LF,
    getText: () => text,
    offsetAt: ({ line, character }: vscode.Position) => text.split('\n').slice(0, line)
      .reduce((length, value) => length + value.length + 1, 0) + character,
    positionAt: (offset: number) => {
      const lines = text.slice(0, offset).split('\n');
      return new vscode.Position(lines.length - 1, lines[lines.length - 1].length);
    },
  };
  function insert(pos: vscode.Position, value: string) {
    const offset = doc.offsetAt(pos);
    text = text.slice(0, offset) + value + text.slice(offset);
    doc.version++;
  }
  return { doc: doc as unknown as vscode.TextDocument, insert };
}

function setup(initial: string, sibling?: string | null, languageId = 'markdown', offset = 2) {
  const source = document('/draft/long.md', initial, languageId);
  let other = typeof sibling === 'string' ? document('/draft/footnotes.md', sibling) : undefined;
  const start = source.doc.positionAt(offset);
  const editor = {
    document: source.doc, selection: new vscode.Selection(start, start), revealRange: jest.fn(),
    edit: jest.fn(async callback => {
      const changes: Array<{ pos: vscode.Position; text: string }> = [];
      callback({ insert: (pos: vscode.Position, text: string) => changes.push({ pos, text }) });
      for (const change of changes.reverse()) {
        source.insert(change.pos, change.text);
      }
      return true;
    }),
  };
  const container = vscode.window as unknown as { activeTextEditor: unknown };
  container.activeTextEditor = editor;
  inputBox.mockReset();
  configure.mockImplementation(() => ({ get: (key: string, fallback: unknown) =>
    key === 'separateFootnoteFile' ? sibling !== undefined : fallback }));
  openDocument.mockImplementation(async (uri: vscode.Uri) => {
    if (uri.toString() === source.doc.uri.toString()) {
      return source.doc;
    }
    if (!other) {
      throw Error('missing sibling');
    }
    return other.doc;
  });
  applyEdit.mockImplementation(async ({ actions }) => {
    for (const { uri, options, pos, text } of actions) {
      if (options) {
        if (other) {
          return false;
        }
        other = document(uri.fsPath, '');
      } else {
        (uri.toString() === source.doc.uri.toString() ? source : other!).insert(pos, text);
      }
    }
    return true;
  });
  const siblingEditor = { document: undefined, selection: undefined, revealRange: jest.fn() };
  showDocument.mockImplementation(async doc => {
    siblingEditor.document = doc;
    return siblingEditor;
  });
  return { source, editor, getSibling: () => other, siblingEditor };
}


describe('quickInsertFootnote helpers', () => {
  test('uses the first unused positive numeric footnote name', () => {
    expect(nextFootnoteName('Alpha[^1] beta[^3].', '[^4]: Four')).toBe('2');
  });

  test('ignores non-numeric footnote names when choosing a number', () => {
    expect(nextFootnoteName('Alpha[^note].', '[^note]: Named footnote')).toBe('1');
  });

  test('builds an empty-document definition scaffold without leading whitespace', () => {
    expect(buildDefinitionAppendText('', '1', '\n')).toBe('[^1]: ');
  });

  test('separates an appended definition from existing text with a blank line', () => {
    expect(buildDefinitionAppendText('Body text', '2', '\n')).toBe('\n\n[^2]: ');
  });
});

test('blank or whitespace uses the numeric gap across the draft and sibling', async () => {
  const { source, getSibling, siblingEditor } = setup('Hi [^1]', '[^3]: Already there');
  inputBox.mockResolvedValue('   ');
  await quickInsertFootnote();
  expect(source.doc.getText()).toBe('Hi[^2] [^1]');
  expect(getSibling()?.doc.getText()).toBe('[^3]: Already there\n\n[^2]: ');
  expect(siblingEditor.selection).toEqual(new vscode.Selection(new vscode.Position(2, 6), new vscode.Position(2, 6)));
});

test('valid names are exact; invalid and already-used labels are rejected', async () => {
  expect(validateFootnoteName('étude-notes')).toBeUndefined();
  for (const invalid of ['two words', ' spaced ', '[label]', 'x<!--comment']) {
    expect(validateFootnoteName(invalid)).toMatch(/without spaces or brackets/);
  }
  expect(validateFootnoteName('draft', 'Reference [^draft]')).toMatch(/already in use/);
  expect(validateFootnoteName('draft', '[^draft]: Definition')).toMatch(/already in use/);
  expect(validateFootnoteName('draft', '\`[^draft]\`')).toBeUndefined();
  const { source, editor } = setup('Hi');
  inputBox.mockResolvedValue('two words');
  await quickInsertFootnote();
  expect(warn).toHaveBeenCalled();
  expect(source.doc.getText()).toBe('Hi');
  expect(editor.edit).not.toHaveBeenCalled();
});

test('Escape neither edits the draft nor creates a missing sibling, and non-Markdown never prompts', async () => {
  const { source, editor, getSibling } = setup('Hi', null);
  inputBox.mockResolvedValue(undefined);
  await quickInsertFootnote();
  expect(source.doc.getText()).toBe('Hi');
  expect(editor.edit).not.toHaveBeenCalled();
  expect(getSibling()).toBeUndefined();
  expect(applyEdit).not.toHaveBeenCalled();
  setup('Hi', undefined, 'plaintext');
  await quickInsertFootnote();
  expect(inputBox).not.toHaveBeenCalled();
});

test('accepted custom name can safely create the sibling and move to its definition without a panel', async () => {
  const { source, getSibling, siblingEditor } = setup('Hi', null);
  inputBox.mockResolvedValue('source-note');
  await quickInsertFootnote();
  expect(source.doc.getText()).toBe('Hi[^source-note]');
  expect(getSibling()?.doc.getText()).toBe('[^source-note]: ');
  expect(applyEdit.mock.calls[0][0].actions[0].options).toEqual({ overwrite: false, ignoreIfExists: false });
  expect(siblingEditor.revealRange).toHaveBeenCalledTimes(1);
});

test('without a panel, appends after a same-end reference and moves to the definition', async () => {
  const { source, editor } = setup('Hi');
  inputBox.mockResolvedValue('named');
  await quickInsertFootnote(async () => false);
  expect(source.doc.getText()).toBe('Hi[^named]\n\n[^named]: ');
  expect(editor.selection).toEqual(new vscode.Selection(new vscode.Position(2, 10), new vscode.Position(2, 10)));
  expect(editor.revealRange).toHaveBeenCalledTimes(1);
});

test('reuses the open side panel and never reveals the same-file definition in the left draft', async () => {
  const { source, editor } = setup('Hi middle\n' + 'filler\n'.repeat(120));
  let receive: ((event: unknown) => void) | undefined;
  const panel = {
    reveal: jest.fn(), dispose: jest.fn(), onDidDispose: jest.fn(),
    webview: {
      cspSource: 'vscode-test', postMessage: jest.fn(),
      onDidReceiveMessage: jest.fn(callback => { receive = callback; }),
    },
  };
  createPanel.mockReturnValue(panel);
  const footnotes = new FootnoteEditor();
  await footnotes.open(source.doc);
  receive?.({ type: 'ready' });
  inputBox.mockResolvedValue('sidebar-note');
  await quickInsertFootnote((doc, name) => footnotes.focusExisting(doc, name));
  expect(source.doc.getText()).toMatch(/^Hi\[\^sidebar-note\] middle/);
  expect(source.doc.getText()).toMatch(/\[\^sidebar-note\]: $/);
  expect(editor.selection).toEqual(new vscode.Selection(new vscode.Position(0, 17), new vscode.Position(0, 17)));
  expect(editor.revealRange).not.toHaveBeenCalled();
  expect(showDocument).not.toHaveBeenCalled();
  expect(createPanel).toHaveBeenCalledTimes(1);
  expect(panel.reveal).toHaveBeenLastCalledWith(undefined, false);
  expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
    focusName: 'sidebar-note', footnotes: [{ name: 'sidebar-note', content: '' }],
  }));
  footnotes.dispose();
});

test('an intervening edit cancels the shortcut without inserting at a stale cursor', async () => {
  const { source, editor } = setup('Hi');
  inputBox.mockImplementation(async () => {
    source.insert(new vscode.Position(0, 0), 'new ');
    return 'accepted';
  });
  await quickInsertFootnote();
  expect(source.doc.getText()).toBe('new Hi');
  expect(editor.edit).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('draft'));
});
