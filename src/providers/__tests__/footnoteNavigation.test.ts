import * as vscode from 'vscode';
import FootnoteDefinitionProvider from '../FootnoteDefinitionProvider';
import FootnoteLinkProvider from '../FootnoteLinkProvider';
import FootnoteReferenceProvider from '../FootnoteReferenceProvider';
import FootnoteHoverProvider from '../FootnoteHoverProvider';
import * as storage from '../../utils/footnoteStorage';

/* eslint-disable @typescript-eslint/naming-convention -- VS Code API constructor names in the mock */
jest.mock('vscode', () => ({
  Range: jest.fn((start, end) => ({ start, end })),
  Location: jest.fn((uri, range) => ({ uri, range })),
  Hover: jest.fn((contents, range) => ({ contents, range })),
  DocumentLink: jest.fn((range, target) => ({ range, target })),
  MarkdownString: jest.fn((value) => ({ value, isTrusted: false })),
  Uri: {
    parse: (target: string) => ({ target, with: (options: unknown) => ({ target, options }) }),
  },
}));

jest.mock('../../utils/footnoteStorage', () => ({
  resolveFootnoteDocument: jest.fn(),
  isFootnoteFile: jest.fn(),
  findSourceDocumentsForFootnoteFile: jest.fn(),
}));

function document(name: string, text: string): vscode.TextDocument {
  return {
    uri: { toString: () => name },
    getText: () => text,
    positionAt(offset: number) {
      const prefix = text.slice(0, offset).split('\n');
      return { offset, line: prefix.length - 1, character: prefix[prefix.length - 1].length };
    },
    offsetAt: (position: { offset: number }) => position.offset,
  } as unknown as vscode.TextDocument;
}
const token = { isCancellationRequested: false } as vscode.CancellationToken;

describe('footnote editor entry points', () => {
  const sourceText = 'Text[^one], again[^one], and `[^one]`.\n\nMissing[^two].';
  const source = document('source.md', sourceText);
  const notes = document('footnotes.md', '~~~\n[^one]: ignored\n~~~\n  [^one]: Real definition\n    Second line.');
  const first = source.positionAt(sourceText.indexOf('[^one]'));
  const literal = source.positionAt(sourceText.lastIndexOf('[^one]'));

  beforeEach(() => {
    (storage.resolveFootnoteDocument as jest.Mock).mockResolvedValue(notes);
    (storage.isFootnoteFile as jest.Mock).mockImplementation((d) => d === notes);
    (storage.findSourceDocumentsForFootnoteFile as jest.Mock).mockResolvedValue([source]);
  });

  it('goes to the real separate-file definition, not the fenced duplicate', async () => {
    const service = new FootnoteDefinitionProvider();
    const location = await service.provideDefinition(source, first, token);
    expect(location?.uri).toBe(notes.uri);
    expect(location?.range.start.line).toBe(3);
    expect(location?.range.start.character).toBe(2);
    expect(await service.provideDefinition(source, literal, token)).toBeNull();
  });

  it('links both real references and offers to create only the real missing note', async () => {
    const links = await new FootnoteLinkProvider().provideDocumentLinks(source);
    expect(links.map(({ tooltip }) => tooltip)).toEqual(['Go to', 'Go to', 'Create footnote']);
    expect(links[0].range.start.character).toBe(4);
  });

  it('finds references from the definition and the reference, with optional declaration', async () => {
    const service = new FootnoteReferenceProvider();
    const definition = notes.positionAt(notes.getText().lastIndexOf('[^one]'));
    const fromDef = await service.provideReferences(notes, definition, { includeDeclaration: false }, token);
    const fromRef = await service.provideReferences(source, first, { includeDeclaration: true }, token);
    expect(fromDef).toHaveLength(2);
    expect(fromRef).toHaveLength(3);
    expect(fromRef?.map(({ uri }) => uri.toString())).toEqual(['footnotes.md', 'source.md', 'source.md']);
    expect(await service.provideReferences(source, literal, { includeDeclaration: false }, token)).toBeNull();
  });

  it('hovers the multiline body separately from the extension Peek command', async () => {
    const result = await new FootnoteHoverProvider().provideHover(source, first);
    const hover = result?.contents;
    expect(hover).toHaveLength(2);
    expect(hover?.[0]).toMatchObject({ value: 'Real definition\nSecond line.', isTrusted: false });
    expect(hover?.[1]).toMatchObject({ isTrusted: true });
  });
});
