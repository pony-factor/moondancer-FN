/** Hide non-prose ranges without changing UTF-16 offsets or line endings. */
export function maskMarkdownLiterals(source: string): string {
  const parts = source.split('');
  const mask = (start: number, end: number) => {
    for (let offset = start; offset < end; offset += 1) {
      if (parts[offset] !== '\n' && parts[offset] !== '\r') {
        parts[offset] = ' ';
      }
    }
  };

  let fence: string | undefined;
  let quoteDepth = 0;
  let offset = 0;
  for (const line of source.split('\n')) {
    const prefix = /^(?: {0,3}>[ \t]?)*/.exec(line)![0];
    const depth = (prefix.match(/>/g) || []).length;
    const match = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line.slice(prefix.length).replace(/\r$/, ''));
    if (fence && depth < quoteDepth && line.trim()) {
      fence = undefined;
    }
    if (fence) {
      mask(offset, offset + line.length);
      if (match && match[1][0] === fence[0] && match[1].length >= fence.length && !match[2].trim()) {
        fence = undefined;
      }
    } else if (match && (match[1][0] !== '\x60' || !match[2].includes('\x60'))) {
      fence = match[1];
      quoteDepth = depth;
      mask(offset, offset + line.length);
    }
    offset += line.length + 1;
  }

  // Backtick spans and HTML comments can be nested in ordinary Markdown but
  // cannot start inside an already-masked block.
  const prose = parts.join('');
  const inline = /<!--|\x60+/g;
  let token: RegExpExecArray | null;
  while ((token = inline.exec(prose))) {
    if (isEscaped(source, token.index)) {
      continue;
    }
    if (token[0] === '<!--') {
      const close = prose.indexOf('-->', inline.lastIndex);
      inline.lastIndex = close < 0 ? prose.length : close + 3;
      mask(token.index, inline.lastIndex);
      continue;
    }
    const limitMatch = /\r?\n[ \t]*\r?\n/g;
    limitMatch.lastIndex = inline.lastIndex;
    const limit = limitMatch.exec(prose)?.index ?? prose.length;
    const length = token[0].length;
    const runs = /\x60+/g;
    runs.lastIndex = inline.lastIndex;
    let closer: RegExpExecArray | null;
    while ((closer = runs.exec(prose)) && closer.index < limit) {
      if (closer[0].length === length) {
        inline.lastIndex = runs.lastIndex;
        mask(token.index, inline.lastIndex);
        break;
      }
    }
  }
  return parts.join('');
}

export function isEscaped(source: string, offset: number): boolean {
  let backslashes = 0;
  while (offset > 0 && source[offset - 1] === '\\') {
    backslashes += 1;
    offset -= 1;
  }
  return backslashes % 2 === 1;
}
