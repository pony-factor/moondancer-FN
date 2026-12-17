import { getDefinitionMarkers, getReferenceMarkers, markerAt } from '../footnoteMarkers';
import { parseFootnoteDefinitions } from '../footnoteDefinitions';
import { nextFootnoteName } from '../../commands/quickInsertFootnote';

describe('footnote markers', () => {
  const markdown = [
    '✨ Use [^one], [^one], or [^2]: note punctuation.',
    '\\[^escaped] and \\\\[^3] and `[^inline]`.',
    '<!-- [^hidden]',
    '[^comment-definition]: invisible -->',
    '~~~md',
    '[^fence] and [^fence-definition]: examples',
    '[^fence-definition]: example only',
    '~~~',
    '> ```md',
    '> [^quoted-example]',
    '> ```',
    '  [^one]: Ordinary definition',
    '  Continuation [^4].',
    ' [^2]: Another definition',
    '    [^sample]: not a top-level definition',
    'Text after the definition [^5].',
  ].join('\r\n');

  it('returns only real reference markers with UTF-16 offsets and preserves repetitions', () => {
    const refs = getReferenceMarkers(markdown);
    expect(refs.map(({ name }) => name)).toEqual(['one', 'one', '2', '3', '4', 'sample', '5']);
    for (const marker of refs) {
      expect(markdown.slice(marker.startOffset, marker.endOffset)).toBe(`[^${marker.name}]`);
    }
    expect(markerAt(refs, markdown.indexOf('[^inline]'))).toBeUndefined();
  });

  it('detects space-indented definitions without appending the next definition', () => {
    const definitions = parseFootnoteDefinitions(markdown);
    expect(definitions.map(({ name }) => name)).toEqual(['one', '2']);
    expect(definitions[0].content).toBe('Ordinary definition\nContinuation [^4].');
    for (const marker of getDefinitionMarkers(markdown)) {
      expect(markdown.slice(marker.startOffset, marker.endOffset)).toBe(`[^${marker.name}]`);
    }
  });

  it('does not turn an inline reference next to code into a definition', () => {
    const value = '`x`[^ inline]: no\n`x`[^valid]: reference only\n[^definition]: `x`';
    expect(getReferenceMarkers(value).map(({ name }) => name)).toEqual(['valid']);
    expect(getDefinitionMarkers(value).map(({ name }) => name)).toEqual(['definition']);
  });

  it('does not reuse a real number or reserve a number in an example', () => {
    expect(nextFootnoteName('See [^1] and `[^2]`.', '[^3]: existing')).toBe('2');
  });
});
