/* eslint-disable @typescript-eslint/naming-convention -- match the VS Code API surface in this mock */
import * as vscode from 'vscode';
import { openGitPdfBesideDiff, openLocalPdf, PDF_VIEW_TYPE } from '../PdfOpenCommands';

jest.mock('vscode', () => ({
  Uri: class {
    constructor(readonly scheme: string, readonly path: string) {}
    static file(path: string) { return new this('file', path); }
    static parse(value: string) {
      const [scheme, path] = value.split(':');
      return new this(scheme, path);
    }
  },
  commands: { executeCommand: jest.fn() },
  window: { showWarningMessage: jest.fn(), showOpenDialog: jest.fn() },
  workspace: { fs: { stat: jest.fn() } },
  FileType: { File: 1, Directory: 2 },
  ViewColumn: { Beside: -2 },
}));

const execute = vscode.commands.executeCommand as jest.Mock;
const stat = vscode.workspace.fs.stat as jest.Mock;
const dialog = vscode.window.showOpenDialog as jest.Mock;
const warning = vscode.window.showWarningMessage as jest.Mock;

beforeEach(() => {
  execute.mockResolvedValue(undefined);
  stat.mockResolvedValue({ type: vscode.FileType.File });
  dialog.mockResolvedValue(undefined);
});

test('passes the original selected Git resource through before opening a pinned working copy beside it', async () => {
  const uri = vscode.Uri.file('/workspace/Updated.PDF');
  const staged = { resourceUri: uri, contextValue: 'index' };
  const unstaged = { resourceUri: uri, contextValue: 'workingTree' };
  for (const selected of [staged, unstaged]) {
    execute.mockClear();
    await openGitPdfBesideDiff(selected);
    expect(execute.mock.calls).toEqual([
      ['git.openChange', selected],
      ['vscode.openWith', uri, PDF_VIEW_TYPE, {
        viewColumn: vscode.ViewColumn.Beside,
        preserveFocus: true,
        preview: false,
      }],
    ]);
    expect(execute.mock.calls[0][1]).toBe(selected);
  }
});

test('retains the actual Git change when the working file was deleted', async () => {
  const selected = { resourceUri: vscode.Uri.file('/workspace/Removed.pdf') };
  stat.mockRejectedValueOnce(Error('File system entry does not exist'));
  await openGitPdfBesideDiff(selected);
  expect(execute.mock.calls).toEqual([['git.openChange', selected]]);
  expect(warning).toHaveBeenCalledWith(expect.stringContaining('Git change is still open'));
});

test('does not substitute a PDF preview if the real Git change failed', async () => {
  execute.mockRejectedValueOnce(Error('Git command unavailable'));
  await openGitPdfBesideDiff({ resourceUri: vscode.Uri.file('/workspace/Updated.pdf') });
  expect(execute).toHaveBeenCalledTimes(1);
  expect(stat).not.toHaveBeenCalled();
  expect(warning).toHaveBeenCalledWith(expect.stringContaining('Could not open the Git change'));
});

test('does not send unsupported resources to the Git or PDF commands', async () => {
  await openGitPdfBesideDiff();
  await openGitPdfBesideDiff({ resourceUri: vscode.Uri.file('/workspace/note.md') });
  await openGitPdfBesideDiff({ resourceUri: vscode.Uri.parse('https://example.test/document.pdf') });
  expect(execute).not.toHaveBeenCalled();
  expect(warning).toHaveBeenCalledTimes(3);
});

test('local PDF picker works without making the custom editor the default', async () => {
  const uri = vscode.Uri.file('/workspace/Selected.pdf');
  await openLocalPdf(); // cancelled
  expect(execute).not.toHaveBeenCalled();
  dialog.mockResolvedValueOnce([uri]);
  await openLocalPdf();
  expect(execute.mock.calls).toEqual([['vscode.openWith', uri, PDF_VIEW_TYPE]]);
});
