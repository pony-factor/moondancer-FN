import * as vscode from 'vscode';
import { getDefinitionMarkers } from '../utils/footnoteMarkers';
import { nextFootnoteName } from './quickInsertFootnote';
import { resolveFootnoteDocument } from '../utils/footnoteStorage';

type InsertFootnoteArgs = { footnoteName?: string };
type OpenFootnoteEditor = (document: vscode.TextDocument, footnoteName: string) => Thenable<void>;
type GetDefinitionInsertionPosition = (
  sourceDocument: vscode.TextDocument,
  definitionDocument: vscode.TextDocument,
) => vscode.Position | undefined;

export default async function insertFootnote(
  { footnoteName }: InsertFootnoteArgs = {},
  openFootnoteEditor?: OpenFootnoteEditor,
  getDefinitionInsertionPosition?: GetDefinitionInsertionPosition,
) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }

  const sourceDocument = editor.document;
  const insertionPosition = editor.selection.start;
  const shouldInsertFootnoteRef = !footnoteName;

  if (shouldInsertFootnoteRef) {
    const existing = await resolveFootnoteDocument(sourceDocument);
    const input = await vscode.window.showInputBox({
      prompt: 'Footnote name (no space or tab)',
      placeHolder: 'Footnote name',
      value: nextFootnoteName(sourceDocument.getText(), existing?.getText() || ''),
    });
    if (input === undefined) {
      return;
    }
    footnoteName = input;
  }

  footnoteName = (footnoteName || '').replace(/\s/g, '');
  if (!footnoteName || /[\[\]]/.test(footnoteName)) {
    return;
  }

  let referenceCursor = insertionPosition;
  if (shouldInsertFootnoteRef) {
    const reference = `[^${footnoteName}]`;
    const insertedReference = await editor.edit(
      (edit) => edit.insert(insertionPosition, reference),
      { undoStopBefore: true, undoStopAfter: false },
    );
    if (!insertedReference) {
      return;
    }
    referenceCursor = insertionPosition.translate(0, reference.length);
  }

  const definitionDocument = await resolveFootnoteDocument(sourceDocument, true);
  if (!definitionDocument) {
    return;
  }

  const text = definitionDocument.getText();
  if (getDefinitionMarkers(text).some(({ name }) => name === footnoteName)) {
    if (shouldInsertFootnoteRef) {
      editor.selection = new vscode.Selection(referenceCursor, referenceCursor);
    }
    await openFootnoteEditor?.(sourceDocument, footnoteName);
    return;
  }
  const eol = definitionDocument.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  const preferredPosition = getDefinitionInsertionPosition?.(
    sourceDocument,
    definitionDocument,
  );
  const definitionPosition = preferredPosition || definitionDocument.positionAt(text.length);
  let definitionText: string;

  if (preferredPosition) {
    const preferredOffset = definitionDocument.offsetAt(preferredPosition);
    if (preferredOffset === text.length) {
      const prefix = text.length === 0 || text.endsWith('\n') ? '' : eol;
      definitionText = `${prefix}[^${footnoteName}]: `;
    } else {
      definitionText = `[^${footnoteName}]: ${eol}`;
    }
  } else {
    const emptyLinesAbove = text.length === 0 ? '' : text.endsWith('\n') ? eol : `${eol}${eol}`;
    definitionText = `${emptyLinesAbove}[^${footnoteName}]: `;
  }

  let insertedDefinition: boolean;
  if (definitionDocument.uri.toString() === sourceDocument.uri.toString()) {
    insertedDefinition = await editor.edit(
      (edit) => edit.insert(definitionPosition, definitionText),
      { undoStopBefore: false, undoStopAfter: true },
    );
  } else {
    const edit = new vscode.WorkspaceEdit();
    edit.insert(definitionDocument.uri, definitionPosition, definitionText);
    insertedDefinition = await vscode.workspace.applyEdit(edit);
  }

  if (!insertedDefinition) {
    return;
  }

  if (shouldInsertFootnoteRef) {
    editor.selection = new vscode.Selection(referenceCursor, referenceCursor);
  }

  if (openFootnoteEditor) {
    await openFootnoteEditor(sourceDocument, footnoteName);
  }
}
