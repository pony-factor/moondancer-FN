import { indentationColumns, parseFootnoteDefinitions } from './footnoteDefinitions';

// markdown-it-footnote requires four columns of indentation. Normalize only
// short-indented continuation lines of actual top-level definitions in the
// preview's copy of the source, retaining line numbers and the source document.
export function normalizeFootnotePreviewSource(source: string): string {
  const result: string[] = [];
  let offset = 0;
  for (const definition of parseFootnoteDefinitions(source)) {
    if (definition.continuationIndent >= 4) {
      continue;
    }
    const extra = 4 - definition.continuationIndent;
    const original = source.slice(definition.startOffset, definition.endOffset);
    const normalized = original.replace(/(\n)([ \t]+)(?=[^ \t\r\n])/g,
      (_match, newline: string, indent: string) =>
        newline + ' '.repeat(extra + indentationColumns(indent)));
    result.push(source.slice(offset, definition.startOffset), normalized);
    offset = definition.endOffset;
  }
  result.push(source.slice(offset));
  return result.join('');
}

export function extendFootnotePreview(md: any) {
  md.use(require('markdown-it-footnote'));
  md.core.ruler.before('block', 'moondancer_footnote_indentation', (state: any) => {
    state.src = normalizeFootnotePreviewSource(state.src);
  });
  return md;
}
