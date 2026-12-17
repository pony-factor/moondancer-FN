import { maskMarkdownLiterals } from './markdownLiterals';

export type FootnoteDefinition = {
  name: string;
  content: string;
  startOffset: number;
  endOffset: number;
  markerStartOffset: number;
  continuationIndent: number;
  contentStartOffset: number;
  contentEndOffset: number;
};

type TextLine = {
  text: string;
  startOffset: number;
  endOffset: number;
};

function splitLines(text: string): TextLine[] {
  const lines: TextLine[] = [];
  let startOffset = 0;

  while (startOffset <= text.length) {
    const newlineOffset = text.indexOf('\n', startOffset);
    if (newlineOffset === -1) {
      const endOffset = text.length > startOffset && text[text.length - 1] === '\r' ? text.length - 1 : text.length;
      lines.push({
        text: text.slice(startOffset, endOffset),
        startOffset,
        endOffset,
      });
      break;
    }

    const endOffset = newlineOffset > startOffset && text[newlineOffset - 1] === '\r' ? newlineOffset - 1 : newlineOffset;
    lines.push({
      text: text.slice(startOffset, endOffset),
      startOffset,
      endOffset,
    });
    startOffset = newlineOffset + 1;

    if (startOffset === text.length) {
      lines.push({ text: '', startOffset, endOffset: startOffset });
      break;
    }
  }

  return lines;
}

export function indentationColumns(line: string): number {
  let columns = 0;
  for (const character of line) {
    if (character === ' ') {
      columns += 1;
    } else if (character === '\t') {
      columns += 4 - columns % 4;
    } else {
      break;
    }
  }
  return columns;
}

function removeContinuationIndent(line: string, base: number): string {
  if (!line.trim()) {
    return '';
  }
  let offset = 0;
  let columns = 0;
  while (columns < base) {
    columns += line[offset] === '\t' ? 4 - columns % 4 : 1;
    offset += 1;
  }
  return ' '.repeat(columns - base) + line.slice(offset);
}

export function parseFootnoteDefinitions(text: string): FootnoteDefinition[] {
  const lines = splitLines(text);
  const definitions: FootnoteDefinition[] = [];
  const proseLines = splitLines(maskMarkdownLiterals(text));
  const marker = /^( {0,3})\[\^([^\]\[\s]+)\]:(?:[ \t]?)/;
  const definitionMatch = (index: number) => {
    const match = marker.exec(lines[index].text);
    if (!match) {
      return null;
    }
    const markerEnd = match[1].length + match[2].length + 4;
    return lines[index].text.slice(0, markerEnd) === proseLines[index].text.slice(0, markerEnd)
      ? match
      : null;
  };

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const match = definitionMatch(lineIndex);
    if (!match) {
      continue;
    }

    const name = match[2];
    const contentStartInLine = match[0].length;
    const firstLineContent = line.text.slice(contentStartInLine);
    const continuationLines: string[] = [];
    let continuationIndent = 4;
    let contentEndOffset = line.endOffset;
    let definitionEndOffset = line.endOffset;
    let nextLineIndex = lineIndex + 1;

    while (nextLineIndex < lines.length) {
      const nextLine = lines[nextLineIndex];
      if (definitionMatch(nextLineIndex)) {
        break;
      }
      const indent = indentationColumns(nextLine.text);
      if (indent > 0 && nextLine.text.trim()) {
        continuationLines.push(nextLine.text);
        continuationIndent = Math.min(continuationIndent, indent);
        contentEndOffset = nextLine.endOffset;
        definitionEndOffset = nextLine.endOffset;
        nextLineIndex += 1;
        continue;
      }

      if (!nextLine.text.trim()) {
        let followingIndex = nextLineIndex + 1;
        while (followingIndex < lines.length && !lines[followingIndex].text.trim()) {
          followingIndex += 1;
        }
        if (followingIndex < lines.length &&
            !definitionMatch(followingIndex) &&
            indentationColumns(lines[followingIndex].text) > 0) {
          continuationLines.push('');
          definitionEndOffset = nextLine.endOffset;
          nextLineIndex += 1;
          continue;
        }
      }

      break;
    }

    definitions.push({
      name,
      content: [firstLineContent, ...continuationLines.map((line) =>
        removeContinuationIndent(line, continuationIndent))].join('\n'),
      continuationIndent,
      startOffset: line.startOffset,
      markerStartOffset: line.startOffset + match[1].length,
      endOffset: definitionEndOffset,
      contentStartOffset: line.startOffset + contentStartInLine,
      contentEndOffset,
    });

    lineIndex = nextLineIndex - 1;
  }

  return definitions;
}

export function serializeFootnoteContent(content: string, eol = '\n'): string {
  return content
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line, index) => {
      if (index === 0 || line === '') {
        return line;
      }
      return `    ${line}`;
    })
    .join(eol);
}

export function getFootnoteDefinitionEndOffset(text: string, name: string): number | undefined {
  return parseFootnoteDefinitions(text).find((definition) => definition.name === name)?.endOffset;
}
