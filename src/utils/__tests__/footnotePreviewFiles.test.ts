import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import * as settings from '../footnoteStorage';
import { readPreviewFootnoteTexts } from '../footnotePreviewFiles';

jest.mock('vscode', () => ({ workspace: { textDocuments: [] } }));
jest.mock('../footnoteStorage', () => ({
  getFootnoteFileName: jest.fn(),
  usesSeparateFootnoteFile: jest.fn(),
}));

describe('local sibling footnote preview', () => {
  let directory: string;
  let uri: vscode.Uri;
  const texts = vscode.workspace.textDocuments as unknown as vscode.TextDocument[];

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'moondancer-notes-'));
    const fsPath = path.join(directory, 'article.md');
    uri = { scheme: 'file', fsPath, toString: () => fsPath } as vscode.Uri;
    texts.splice(0, texts.length, { uri, getText: () => 'Body[^note]' } as vscode.TextDocument);
    (settings.getFootnoteFileName as jest.Mock).mockReturnValue('footnotes.md');
    (settings.usesSeparateFootnoteFile as jest.Mock).mockReturnValue(true);
  });

  afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

  it('reads the sibling file and prefers its unsaved editor text', () => {
    const fp = path.join(directory, 'footnotes.md');
    fs.writeFileSync(fp, '[^note]: On disk');
    expect(readPreviewFootnoteTexts(uri)?.notes).toBe('[^note]: On disk');
    texts.push({ uri: { scheme: 'file', fsPath: fp }, getText: () => '[^note]: Unsaved' } as vscode.TextDocument);
    expect(readPreviewFootnoteTexts(uri)?.notes).toBe('[^note]: Unsaved');
  });

  it('declines disabled, invalid, or linked previews', () => {
    const target = path.join(directory, 'different.md');
    fs.writeFileSync(target, '[^note]: Example');
    fs.symlinkSync(target, path.join(directory, 'footnotes.md'));
    expect(readPreviewFootnoteTexts(uri)).toBeUndefined();
    (settings.getFootnoteFileName as jest.Mock).mockReturnValue('../example.md');
    expect(readPreviewFootnoteTexts(uri)).toBeUndefined();
    (settings.getFootnoteFileName as jest.Mock).mockReturnValue('different.md');
    (settings.usesSeparateFootnoteFile as jest.Mock).mockReturnValue(false);
    expect(readPreviewFootnoteTexts(uri)).toBeUndefined();
  });
});
