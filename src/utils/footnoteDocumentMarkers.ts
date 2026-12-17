import * as vscode from 'vscode';
import { FootnoteMarker } from './footnoteMarkers';

export function markerRange(document: vscode.TextDocument, marker: FootnoteMarker): vscode.Range {
  return new vscode.Range(document.positionAt(marker.startOffset), document.positionAt(marker.endOffset));
}
