import { parseFootnoteDefinitions } from './footnoteDefinitions';
import { isEscaped, maskMarkdownLiterals } from './markdownLiterals';

export type FootnoteMarker = { name: string; startOffset: number; endOffset: number };

export function getDefinitionMarkers(text: string): FootnoteMarker[] {
  return parseFootnoteDefinitions(text).map(({ name, markerStartOffset }) => ({
    name,
    startOffset: markerStartOffset,
    endOffset: markerStartOffset + name.length + 3,
  }));
}

export function getReferenceMarkers(text: string): FootnoteMarker[] {
  const prose = maskMarkdownLiterals(text);
  const definitions = new Set(getDefinitionMarkers(text).map(({ startOffset }) => startOffset));
  const markers: FootnoteMarker[] = [];
  const pattern = /\[\^([^\]\[\s]+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(prose))) {
    if (!definitions.has(match.index) && !isEscaped(text, match.index)) {
      markers.push({ name: match[1], startOffset: match.index, endOffset: pattern.lastIndex });
    }
  }
  return markers;
}

export function markerAt(markers: FootnoteMarker[], offset: number): FootnoteMarker | undefined {
  return markers.find((marker) => offset >= marker.startOffset && offset <= marker.endOffset);
}
