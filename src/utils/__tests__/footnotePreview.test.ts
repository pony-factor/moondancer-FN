import { extendFootnotePreview, normalizeFootnotePreviewSource } from '../footnotePreview';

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

  it('leaves code fences and unrelated indentation untouched', () => {
    const source = '~~~markdown\n[^fake]:\n  Example\n~~~\n\n  Outside';
    expect(normalizeFootnotePreviewSource(source)).toBe(source);
  });
});
