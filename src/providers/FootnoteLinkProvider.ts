import * as vscode from 'vscode';
import { markerRange } from '../utils/footnoteDocumentMarkers';
import { FootnoteMarker, getDefinitionMarkers, getReferenceMarkers } from '../utils/footnoteMarkers';
import createUriForRange from '../utils/createUriForRange';
import {
  findSourceDocumentsForFootnoteFile,
  isFootnoteFile,
  resolveFootnoteDocument,
} from '../utils/footnoteStorage';

const previewLength = 18;
function getRefPreviewText(document: vscode.TextDocument, refRange: vscode.Range) {
  const start = new vscode.Position(
    refRange.start.line,
    Math.max(0, refRange.start.character - previewLength),
  );
  const end = new vscode.Position(
    refRange.end.line,
    Math.max(0, refRange.end.character + previewLength),
  );
  const text = document.getText(new vscode.Range(start, end));
  return `...${text}...`;
}

export default class FootnoteLinkProvider implements vscode.DocumentLinkProvider {
  public async provideDocumentLinks(document: vscode.TextDocument): Promise<vscode.DocumentLink[]> {
    if (isFootnoteFile(document)) {
      return this.provideDefinitionLinks(document);
    }

    const results: vscode.DocumentLink[] = [];
    const refMatches = getReferenceMarkers(document.getText());
    const definitionDocument = await resolveFootnoteDocument(document);
    const contentMatches = definitionDocument
      ? getDefinitionMarkers(definitionDocument.getText())
      : [];
    const contentMatchesMap = new Map<string, FootnoteMarker>();

    for (const contentMatch of contentMatches) {
      const key = contentMatch.name;
      if (!contentMatchesMap.has(key)) {
        contentMatchesMap.set(key, contentMatch);
      }
    }

    for (const refMatch of refMatches) {
      const refRange = markerRange(document, refMatch);
      const footnoteName = refMatch.name;
      const contentMatch = contentMatchesMap.get(footnoteName);

      if (contentMatch && definitionDocument) {
        const contentRange = markerRange(definitionDocument, contentMatch);
        const refLink = new vscode.DocumentLink(
          refRange,
          createUriForRange(definitionDocument, contentRange),
        );
        refLink.tooltip = 'Go to';
        results.push(refLink);
      } else {
        const refLink = new vscode.DocumentLink(
          refRange,
          vscode.Uri.parse(
            `command:vscode-markdown-footnote.insertFootnote?${encodeURIComponent(
              JSON.stringify({ footnoteName }),
            )}`,
          ),
        );
        refLink.tooltip = 'Create footnote';
        results.push(refLink);
      }
    }

    return results;
  }

  private async provideDefinitionLinks(
    document: vscode.TextDocument,
  ): Promise<vscode.DocumentLink[]> {
    const results: vscode.DocumentLink[] = [];
    const contentMatches = getDefinitionMarkers(document.getText());
    const sourceDocuments = await findSourceDocumentsForFootnoteFile(document);

    for (const contentMatch of contentMatches) {
      const contentRange = markerRange(document, contentMatch);
      const footnoteName = contentMatch.name;

      for (const sourceDocument of sourceDocuments) {
        const refMatches = getReferenceMarkers(sourceDocument.getText()).filter(({ name }) => name === footnoteName);
        for (const refMatch of refMatches) {
          const refRange = markerRange(sourceDocument, refMatch);
          const contentLink = new vscode.DocumentLink(
            contentRange,
            createUriForRange(sourceDocument, refRange),
          );
          contentLink.tooltip = getRefPreviewText(sourceDocument, refRange);
          results.push(contentLink);
        }
      }
    }

    return results;
  }
}
