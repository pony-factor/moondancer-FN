import MarkdownIt from 'markdown-it';

export interface Heading {
  readonly id: string;
  readonly label: string;
  readonly level: number;
  readonly line: number;
  readonly children: Heading[];
}

const parser = new MarkdownIt({ html: true });

// Replace frontmatter and MDX comments with whitespace, preserving source positions.
function outlineSource(text: string): string {
  return text
    .replace(/^(?:\uFEFF)?---[\t ]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[\t ]*(?=\r?\n|$)/, (match) =>
      match.replace(/[^\r\n]/g, ' '),
    );
}

export function parseOutline(text: string, mdx = false): { roots: Heading[]; ordered: Heading[] } {
  let source = outlineSource(text);
  if (mdx) {
    // Let the tokenizer identify fences before masking MDX comments. Otherwise examples
    // showing an opening JSX comment could suppress headings outside their fence.
    const lines = source.split(/\r?\n/);
    const fenced = new Set<number>();
    for (const token of parser.parse(source, {})) {
      if ((token.type === 'fence' || token.type === 'code_block') && token.map) {
        for (let i = token.map[0]; i < token.map[1]; i++) {
          fenced.add(i);
        }
      }
    }
    let inComment = false;
    source = lines.map((line, index) => {
      if (fenced.has(index)) {
        return line;
      }
      if (!inComment && !/^\s*\{\/\*/.test(line)) {
        return line;
      }
      const closure = line.indexOf('*/}');
      inComment = closure === -1;
      return closure === -1 ? '' : line.slice(closure + 3).trimStart();
    }).join('\n');
  }

  const tokens = parser.parse(source, {});
  const roots: Heading[] = [];
  const ordered: Heading[] = [];
  const stack: Heading[] = [];
  const counts = new Map<string, number>();
  tokens.forEach((token, index) => {
    if (token.type !== 'heading_open' || !token.map) {
      return;
    }
    const level = Number(token.tag.slice(1));
    const inline = tokens[index + 1];
    const label = inline?.children?.map((child) => {
      if (['text', 'code_inline', 'image'].includes(child.type)) {
        return child.content;
      }
      return child.type === 'softbreak' || child.type === 'hardbreak' ? ' ' : '';
    }).join('').trim() || inline?.content?.trim() || '(Untitled heading)';
    while (stack.length && stack[stack.length - 1].level >= level) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    const prefix = (parent ? parent.id + '/' : '') + level + ':' + JSON.stringify(label).replace(/[%/:]/g, (part) => ({ '%': '%25', '/': '%2F', ':': '%3A' }[part] ?? part));
    const occurrence = (counts.get(prefix) ?? 0) + 1;
    counts.set(prefix, occurrence);
    const heading: Heading = {
      id: prefix + ':' + occurrence,
      label,
      level,
      line: token.map[0],
      children: [],
    };
    (parent?.children ?? roots).push(heading);
    ordered.push(heading);
    stack.push(heading);
  });
  return { roots, ordered };
}

export function headingAtLine(headings: readonly Heading[], line: number): Heading | undefined {
  let start = 0;
  let end = headings.length;
  while (start < end) {
    const middle = (start + end) >>> 1;
    if (headings[middle].line <= line) {
      start = middle + 1;
    } else {
      end = middle;
    }
  }
  return headings[start - 1];
}
