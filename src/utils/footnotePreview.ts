import { parseFootnoteDefinitions } from './footnoteDefinitions';

// markdown-it-footnote requires four columns of indentation. Normalize only
// short-indented continuation lines of actual top-level definitions in the
// preview's copy of the source, retaining line numbers and the source document.
export function normalizeFootnotePreviewSource(source: string): string {
  const definitions = parseFootnoteDefinitions(source);
  let result = source;
  for (const definition of definitions.reverse()) {
    const original = source.slice(definition.startOffset, definition.endOffset);
    const normalized = original.replace(/(\n) {1,3}(?=\S)/g, '$1    ');
    result = result.slice(0, definition.startOffset) + normalized +
      result.slice(definition.endOffset);
  }
  return result;
}

export function extendFootnotePreview(md: any) {
  md.use(require('markdown-it-footnote'));
  md.core.ruler.before('block', 'moondancer_footnote_indentation', (state: any) => {
    state.src = normalizeFootnotePreviewSource(state.src);
  });
  return md;
}
