import vscode from 'vscode';
import { markerRange } from '../utils/footnoteDocumentMarkers';
import { getDefinitionMarkers, getReferenceMarkers, markerAt } from '../utils/footnoteMarkers';
import { findSourceDocumentsForFootnoteFile, isFootnoteFile, resolveFootnoteDocument } from '../utils/footnoteStorage';

export default class FootnoteReferenceProvider implements vscode.ReferenceProvider {
  async provideReferences(
    document: vscode.TextDocument,
    position: vscode.Position,
    context: vscode.ReferenceContext,
    token: vscode.CancellationToken,
  ): Promise<vscode.Location[] | null> {
    const offset = document.offsetAt(position);
    const text = document.getText();
    let definition = markerAt(getDefinitionMarkers(text), offset);
    let definitionDocument = document;
    if (!definition) {
      const reference = markerAt(getReferenceMarkers(text), offset);
      if (!reference) {
        return null;
      }
      const target = await resolveFootnoteDocument(document);
      if (!target || token?.isCancellationRequested) {
        return null;
      }
      definitionDocument = target;
      definition = getDefinitionMarkers(target.getText()).find(({ name }) => name === reference.name);
      if (!definition) {
        return [];
      }
    }

    const locations: vscode.Location[] = context?.includeDeclaration
      ? [new vscode.Location(definitionDocument.uri, markerRange(definitionDocument, definition))]
      : [];
    const sourceDocuments = isFootnoteFile(definitionDocument)
      ? await findSourceDocumentsForFootnoteFile(definitionDocument)
      : [document];
    for (const source of sourceDocuments) {
      if (token?.isCancellationRequested) {
        return null;
      }
      for (const ref of getReferenceMarkers(source.getText())) {
        if (ref.name === definition.name) {
          locations.push(new vscode.Location(source.uri, markerRange(source, ref)));
        }
      }
    }
    return locations;
  }
}
