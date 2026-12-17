import vscode from 'vscode';
import { markerRange } from '../utils/footnoteDocumentMarkers';
import { getDefinitionMarkers, getReferenceMarkers, markerAt } from '../utils/footnoteMarkers';
import { resolveFootnoteDocument } from '../utils/footnoteStorage';

export default class FootnoteDefinitionProvider implements vscode.DefinitionProvider {
  async provideDefinition(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): Promise<vscode.Location | null> {
    const reference = markerAt(getReferenceMarkers(document.getText()), document.offsetAt(position));
    if (!reference || token?.isCancellationRequested) {
      return null;
    }

    const definitionDocument = await resolveFootnoteDocument(document);
    if (!definitionDocument || token?.isCancellationRequested) {
      return null;
    }
    const definition = getDefinitionMarkers(definitionDocument.getText()).find(
      ({ name }) => name === reference.name,
    );
    return definition
      ? new vscode.Location(definitionDocument.uri, markerRange(definitionDocument, definition))
      : null;
  }
}
