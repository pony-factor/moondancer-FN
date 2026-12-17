import * as vscode from 'vscode';
import { buildPeekCommandUri } from '../commands/peek';
import { parseFootnoteDefinitions } from '../utils';
import { markerAt, getDefinitionMarkers, getReferenceMarkers } from '../utils/footnoteMarkers';
import { markerRange } from '../utils/footnoteDocumentMarkers';
import { resolveFootnoteDocument } from '../utils/footnoteStorage';

// Provide hover tips:
// - on a footnote ref showing the footnote content and a link for peek definition
// - on a footnote content showing a link for peek references
export default class FootnoteHoverProvider implements vscode.HoverProvider {
  public async provideHover(document: vscode.TextDocument, position: vscode.Position) {
    const footnoteRefHover = await this.footnoteRefHoverProvider(document, position);
    if (footnoteRefHover) {
      return footnoteRefHover;
    }

    const footnoteContentHover = this.footnoteContentHoverProvider(document, position);
    if (footnoteContentHover) {
      return footnoteContentHover;
    }

    return null;
  }

  private async footnoteRefHoverProvider(
    document: vscode.TextDocument,
    position: vscode.Position,
  ) {
    const marker = markerAt(getReferenceMarkers(document.getText()), document.offsetAt(position));
    if (!marker) {
      return null;
    }
    const range = markerRange(document, marker);
    const footnoteName = marker.name;
    const definitionDocument = await resolveFootnoteDocument(document);
    if (!definitionDocument) {
      return null;
    }

    const definition = parseFootnoteDefinitions(definitionDocument.getText())
      .find(({ name }) => name === footnoteName);

    if (!definition) {
      return null;
    }

    const peekUri = buildPeekCommandUri(range.start, 'definition');
    const peekAlt = 'Open a peek editor for quick viewing and editing';
    const body = new vscode.MarkdownString(definition.content);
    return new vscode.Hover([body, wrapMarkdownString(`[Peek](${peekUri} "${peekAlt}")`)], range);
  }

  private footnoteContentHoverProvider(
    document: vscode.TextDocument,
    position: vscode.Position,
  ) {
    const marker = markerAt(getDefinitionMarkers(document.getText()), document.offsetAt(position));
    if (!marker) {
      return null;
    }
    const range = markerRange(document, marker);

    const peekUri = buildPeekCommandUri(range.start, 'references');
    const peekAlt = 'Open a peek editor for quick viewing and editing';
    const content = `[Peek](${peekUri} "${peekAlt}")`;

    return new vscode.Hover(wrapMarkdownString(content), range);
  }
}

function wrapMarkdownString(content: string) {
  var mdStr = new vscode.MarkdownString(content);
  mdStr.isTrusted = true;
  return mdStr;
}
