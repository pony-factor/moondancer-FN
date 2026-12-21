import { headingAtLine, parseOutline } from '../utils/outline-headings';

test('uses Markdown tokens for ATX/Setext hierarchy and source lines, not code or comments', () => {
  const source = [
    '---', 'title: Guide', '# not a heading', '---',
    '# [Liquidity](url) and `XLM`', '', 'Nested', '------',
    '', '~~~markdown', '# not in the outline', '~~~', '',
    '    # Indented code', '', '<!--', '# Comment', '-->', '',
    '#### Deeper', '', '# Another',
  ].join('\r\n');
  const { roots, ordered } = parseOutline(source);
  expect(roots.map(({ label }) => label)).toEqual(['Liquidity and XLM', 'Another']);
  expect(roots[0].children[0].children[0].label).toBe('Deeper');
  expect(ordered.map(({ line }) => line)).toEqual([4, 6, 19, 21]);
  expect(headingAtLine(ordered, 3)).toBeUndefined();
  expect(headingAtLine(ordered, 20)?.label).toBe('Deeper');
});

test('handles guide-style MDX with components, comments, and fenced examples', () => {
  const source = [
    'import { Note } from "components";', '',
    '## SDEX', '', '<Note>', '', '### Order books', '', '</Note>', '',
    '{/*', '# Ignore this JSX comment', '*/}', '',
    '```mdx', '{/*', '# Ignore this sample', '```', '',
    '## Liquidity pools', '',
  ].join('\n');
  expect(parseOutline(source, true).ordered.map(({ label, line }) => [label, line]))
    .toEqual([['SDEX', 2], ['Order books', 6], ['Liquidity pools', 19]]);
});

test('assigns distinct IDs to duplicate headings without tying IDs to line numbers', () => {
  const source = '# Repeated\n\n## Nested\n\n# Repeated\n\n## Nested';
  const ids = parseOutline(source).ordered.map(({ id }) => id);
  expect(new Set(ids).size).toBe(4);
  expect(parseOutline('\n\n' + source).ordered.map(({ id }) => id)).toEqual(ids);
});
