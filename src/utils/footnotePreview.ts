import { indentationColumns, parseFootnoteDefinitions } from './footnoteDefinitions';
import { getReferenceMarkers } from './footnoteMarkers';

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

export function mergePreviewFootnotes(source: string, notes: string): string {
  const local = new Set(parseFootnoteDefinitions(source).map(({ name }) => name));
  const needed = new Set(getReferenceMarkers(source).map(({ name }) => name));
  const external: string[] = [];
  for (const definition of parseFootnoteDefinitions(notes)) {
    if (needed.has(definition.name) && !local.has(definition.name)) {
      external.push(normalizeFootnotePreviewSource(notes.slice(definition.startOffset, definition.endOffset)));
      local.add(definition.name);
    }
  }
  return external.length ? `${source}\n\n${external.join('\n\n')}` : source;
}

type PreviewFileReader = (uri: any) => { source: string; notes: string } | undefined;

export function extendFootnotePreview(md: any, readPreviewFiles?: PreviewFileReader) {
  md.use(require('markdown-it-footnote'));
  md.core.ruler.before('block', 'moondancer_footnote_indentation', (state: any) => {
    state.src = normalizeFootnotePreviewSource(state.src);
  });
  if (readPreviewFiles) {
    // VS Code supplies the actual URI only to the renderer, not the tokenizer.
    // Reparse a copy only when explicitly enabled and external notes are used.
    const render = md.renderer.render;
    md.renderer.render = function(tokens: any, options: any, env: any) {
      const files = readPreviewFiles(env?.currentDocument);
      if (files) {
        const combined = mergePreviewFootnotes(files.source, files.notes);
        if (combined !== files.source) {
          const renderEnv = { ...env, footnotes: undefined };
          return render.call(this, md.parse(combined, renderEnv), options, renderEnv);
        }
      }
      return render.call(this, tokens, options, env);
    };
  }
  return md;
}
