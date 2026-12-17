import * as vscode from 'vscode';
import { getDefinitionMarkers, getReferenceMarkers } from '../utils/footnoteMarkers';
import { getFootnoteDocumentUri, resolveFootnoteDocument } from '../utils/footnoteStorage';

export const QUICK_INSERT_FOOTNOTE_COMMAND = 'vscode-markdown-footnote.quickInsertFootnote';

export function nextFootnoteName(...texts: string[]): string {
  const used = new Set<number>();

  for (const text of texts) {
    for (const { name } of [...getReferenceMarkers(text), ...getDefinitionMarkers(text)]) {
      if (/^\d+$/.test(name)) {
        used.add(Number(name));
      }
    }
  }

  let candidate = 1;
  while (used.has(candidate)) {
    candidate += 1;
  }
  return String(candidate);
}

export function buildDefinitionAppendText(
  existingText: string,
  footnoteName: string,
  eol: string,
): string {
  const spacing = existingText.length === 0 ? '' : existingText.endsWith('\n') ? eol : `${eol}${eol}`;
  return `${spacing}[^${footnoteName}]: `;
}

type FocusExistingEditor = (document: vscode.TextDocument, name: string) => Thenable<boolean>;

export function validateFootnoteName(input: string, ...texts: string[]): string | undefined {
  if (input.trim() === '') {
    return undefined;
  }
  const reference = getReferenceMarkers(`[^${input}]`);
  const definition = getDefinitionMarkers(`[^${input}]: `);
  if (reference.length !== 1 || reference[0].name !== input ||
      definition.length !== 1 || definition[0].name !== input) {
    return 'Enter a Markdown footnote name without spaces or brackets, or leave it blank for a number.';
  }
  if (texts.some(text => [...getReferenceMarkers(text), ...getDefinitionMarkers(text)]
    .some(marker => marker.name === input))) {
    return 'That footnote name is already in use.';
  }
  return undefined;
}

export default async function quickInsertFootnote(focusExistingEditor?: FocusExistingEditor) {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'markdown') {
    return;
  }

  const source = editor.document;
  const sourceVersion = source.version;
  const insertionPosition = editor.selection.active;
  const insertionOffset = source.offsetAt(insertionPosition);
  const definitionUri = getFootnoteDocumentUri(source);
  const sameFile = definitionUri.toString() === source.uri.toString();
  const existing = sameFile ? source : await resolveFootnoteDocument(source);
  const texts = (definition?: vscode.TextDocument) => [
    source.getText(),
    sameFile ? '' : definition?.getText() || '',
  ];

  const input = await vscode.window.showInputBox({
    title: 'Quick Insert Footnote',
    prompt: 'Type a custom name or press Enter for the next available number.',
    placeHolder: `Leave blank for ${nextFootnoteName(...texts(existing))}`,
    validateInput: (name) => validateFootnoteName(name, ...texts(existing)),
  });
  if (input === undefined) {
    return;
  }

  // Read the sibling again: it may have changed or appeared while the prompt
  // was open. Never create it until the name and draft are both confirmed.
  const definition = sameFile ? source : await resolveFootnoteDocument(source);
  if (vscode.window.activeTextEditor !== editor || source.version !== sourceVersion ||
      definitionUri.toString() !== getFootnoteDocumentUri(source).toString()) {
    await vscode.window.showWarningMessage('The draft or footnote location changed. Try Quick Insert Footnote again.');
    return;
  }
  const currentTexts = texts(definition);
  const validation = validateFootnoteName(input, ...currentTexts);
  if (validation) {
    await vscode.window.showWarningMessage(validation);
    return;
  }
  const name = input.trim() === '' ? nextFootnoteName(...currentTexts) : input;
  const reference = `[^${name}]`;
  const eol = (definition || source).eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  let inserted: boolean;
  if (sameFile) {
    const text = source.getText();
    const atEnd = insertionOffset === text.length;
    const append = buildDefinitionAppendText(atEnd ? text + reference : text, name, eol);
    inserted = await editor.edit(edit => {
      if (atEnd) {
        edit.insert(insertionPosition, reference + append);
      } else {
        edit.insert(insertionPosition, reference);
        edit.insert(source.positionAt(text.length), append);
      }
    });
  } else {
    const edit = new vscode.WorkspaceEdit();
    if (!definition) {
      edit.createFile(definitionUri, { overwrite: false, ignoreIfExists: false });
    }
    edit.insert(source.uri, insertionPosition, reference);
    const definitionText = definition?.getText() || '';
    edit.insert(definitionUri, definition?.positionAt(definitionText.length) || new vscode.Position(0, 0),
      buildDefinitionAppendText(definitionText, name, eol));
    inserted = await vscode.workspace.applyEdit(edit);
  }
  if (!inserted) {
    return;
  }

  if (focusExistingEditor) {
    const referenceEnd = source.positionAt(insertionOffset + reference.length);
    // Do not reveal the definition or change the draft's viewport. The
    // existing right-hand editor focuses and scrolls only its own textarea.
    editor.selection = new vscode.Selection(referenceEnd, referenceEnd);
    if (await focusExistingEditor(source, name)) {
      return;
    }
  }

  if (sameFile) {
    focusDefinition(editor);
  } else {
    const target = await vscode.workspace.openTextDocument(definitionUri);
    const definitionEditor = await vscode.window.showTextDocument(target, { preserveFocus: false, preview: false });
    focusDefinition(definitionEditor);
  }
}

function focusDefinition(editor: vscode.TextEditor): void {
  const end = editor.document.positionAt(editor.document.getText().length);
  editor.selection = new vscode.Selection(end, end);
  editor.revealRange(new vscode.Range(end, end));
}
