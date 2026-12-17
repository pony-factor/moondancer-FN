import { extendFootnotePreview, mergePreviewFootnotes, normalizeFootnotePreviewSource } from '../footnotePreview';

describe('local Markdown preview', () => {
  it('renders short and standard indented footnotes without changing source', () => {
    const md = extendFootnotePreview(require('markdown-it')());
    const source = [
      'Text[^short] and more[^wide] and single[^single].',
      '',
      '[^short]:',
      '  First short line',
      '  **Second short line**',
      '',
      '  Another short paragraph',
      '',
      '[^wide]:',
      '    Four spaces',
      '',
      '[^single]: Inline text',
      '',
      'Outside paragraph.',
    ].join('\n');
    const html = md.render(source);
    const notes = html.slice(html.indexOf('<section class="footnotes">'));
    const body = html.slice(0, html.indexOf('<section class="footnotes">'));
    expect(notes).toContain('First short line');
    expect(notes).toContain('<strong>Second short line</strong>');
    expect(notes).toContain('Another short paragraph');
    expect(notes).toContain('Four spaces');
    expect(notes).toContain('Inline text');
    expect(body).not.toContain('First short line');
    expect(body).toContain('Outside paragraph.');
    expect(source).toContain('\n  First short line');
  });

  it('keeps nested indentation relative to a short continuation block', () => {
    const md = extendFootnotePreview(require('markdown-it')());
    const source = 'Text[^note].\n\n  [^note]: Intro\n\n  A paragraph.\n\n      indented code';
    const html = md.render(source);
    expect(html).toContain('<pre><code>indented code');
    expect(normalizeFootnotePreviewSource(source)).toContain('\n        indented code');
  });

  it('uses the renderer document context and only imports referenced missing notes', () => {
    const source = 'Text[^ext], local[^local], `[^unused]`.\n\n[^local]: Keep this.';
    const notes = 'Unrelated prose.\n\n[^ext]: External note\n  Extra line\n\n[^local]: Replace?\n[^unused]: Do not leak.';
    const uri = { scheme: 'file' };
    const md = extendFootnotePreview(require('markdown-it')(), (value) =>
      value === uri ? { source, notes } : undefined);
    const tokens = md.parse(source, {});
    const html = md.renderer.render(tokens, md.options, { currentDocument: uri });
    expect(html).toContain('External note');
    expect(html).toContain('Extra line');
    expect(html).toContain('Keep this.');
    expect(html).not.toContain('Replace?');
    expect(html).not.toContain('Do not leak.');
    expect(html).not.toContain('Unrelated prose.');
    expect(md.render(source)).not.toContain('External note');
    expect(mergePreviewFootnotes(source, 'No definitions')).toBe(source);
  });

  it('leaves code fences and unrelated indentation untouched', () => {
    const source = '~~~markdown\n[^fake]:\n  Example\n~~~\n\n  Outside';
    expect(normalizeFootnotePreviewSource(source)).toBe(source);
  });
});
