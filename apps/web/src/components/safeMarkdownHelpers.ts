export interface UnknownPlaceholderRange {
  placeholder: string;
  start: number;
  end: number;
}

export interface MarkdownTextRun {
  text: string;
  unknownPlaceholder: UnknownPlaceholderRange | null;
}

export interface MarkdownInlineToken {
  kind: 'text' | 'bold' | 'italic' | 'code';
  runs: MarkdownTextRun[];
}

export type MarkdownBlock =
  | { type: 'paragraph'; lines: MarkdownInlineToken[][] }
  | { type: 'heading'; tokens: MarkdownInlineToken[] }
  | { type: 'ul'; items: MarkdownInlineToken[][] }
  | { type: 'ol'; items: MarkdownInlineToken[][] };

interface TextLine {
  text: string;
  start: number;
}

function splitLinesWithOffsets(text: string): TextLine[] {
  const lines: TextLine[] = [];
  let cursor = 0;

  while (cursor <= text.length) {
    const nlIndex = text.indexOf('\n', cursor);
    const rawEnd = nlIndex === -1 ? text.length : nlIndex;
    const hasCr = rawEnd > cursor && text[rawEnd - 1] === '\r';
    const lineEnd = hasCr ? rawEnd - 1 : rawEnd;

    lines.push({
      text: text.slice(cursor, lineEnd),
      start: cursor,
    });

    if (nlIndex === -1) {
      break;
    }
    cursor = nlIndex + 1;
  }

  return lines;
}

function splitWithUnknownPlaceholders(
  segmentText: string,
  segmentStart: number,
  unknownPlaceholders: readonly UnknownPlaceholderRange[],
  stripLiteralDoubleStars: boolean
): MarkdownTextRun[] {
  if (!segmentText) {
    return [];
  }

  const segmentEnd = segmentStart + segmentText.length;
  const overlapping = unknownPlaceholders
    .filter((m) => m.start < segmentEnd && m.end > segmentStart)
    .sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));

  const formatPlain = (raw: string) => (stripLiteralDoubleStars ? raw.replace(/\*\*/g, '') : raw);

  if (overlapping.length === 0) {
    const cleaned = formatPlain(segmentText);
    return cleaned ? [{ text: cleaned, unknownPlaceholder: null }] : [];
  }

  const runs: MarkdownTextRun[] = [];
  let cursor = segmentStart;

  for (const marker of overlapping) {
    const start = Math.max(cursor, marker.start);
    const end = Math.min(segmentEnd, marker.end);

    if (start > cursor) {
      const plain = formatPlain(segmentText.slice(cursor - segmentStart, start - segmentStart));
      if (plain) {
        runs.push({ text: plain, unknownPlaceholder: null });
      }
      cursor = start;
    }

    if (end > start) {
      runs.push({
        text: segmentText.slice(start - segmentStart, end - segmentStart),
        unknownPlaceholder: marker,
      });
      cursor = end;
    }
  }

  if (cursor < segmentEnd) {
    const tail = formatPlain(segmentText.slice(cursor - segmentStart));
    if (tail) {
      runs.push({ text: tail, unknownPlaceholder: null });
    }
  }

  return runs;
}

const INLINE_TOKEN_RE = /(\*\*[^*\n]+(?:\*(?!\*)[^*\n]+)*\*\*|`[^`\n]+`|\*[^*\n]+\*)/g;

function tokenizeInline(
  lineText: string,
  lineStart: number,
  unknownPlaceholders: readonly UnknownPlaceholderRange[]
): MarkdownInlineToken[] {
  if (!lineText) {
    return [];
  }

  const tokens: MarkdownInlineToken[] = [];
  const regex = new RegExp(INLINE_TOKEN_RE.source, 'g');
  let cursor = 0;
  let match: RegExpExecArray | null = regex.exec(lineText);

  while (match !== null) {
    if (match.index > cursor) {
      const plainRuns = splitWithUnknownPlaceholders(
        lineText.slice(cursor, match.index),
        lineStart + cursor,
        unknownPlaceholders,
        true
      );
      if (plainRuns.length > 0) {
        tokens.push({ kind: 'text', runs: plainRuns });
      }
    }

    const full = match[0];
    let kind: MarkdownInlineToken['kind'] = 'text';
    let innerOffset = 0;
    let innerLength = full.length;

    if (full.startsWith('**') && full.endsWith('**') && full.length > 4) {
      kind = 'bold';
      innerOffset = 2;
      innerLength = full.length - 4;
    } else if (full.startsWith('`') && full.endsWith('`') && full.length > 2) {
      kind = 'code';
      innerOffset = 1;
      innerLength = full.length - 2;
    } else if (full.startsWith('*') && full.endsWith('*') && full.length > 2) {
      kind = 'italic';
      innerOffset = 1;
      innerLength = full.length - 2;
    }

    const innerText = full.slice(innerOffset, innerOffset + innerLength);
    const innerRuns = splitWithUnknownPlaceholders(
      innerText,
      lineStart + match.index + innerOffset,
      unknownPlaceholders,
      kind !== 'code'
    );
    if (innerRuns.length > 0) {
      tokens.push({ kind, runs: innerRuns });
    }

    cursor = match.index + full.length;
    match = regex.exec(lineText);
  }

  if (cursor < lineText.length) {
    const tailRuns = splitWithUnknownPlaceholders(
      lineText.slice(cursor),
      lineStart + cursor,
      unknownPlaceholders,
      true
    );
    if (tailRuns.length > 0) {
      tokens.push({ kind: 'text', runs: tailRuns });
    }
  }

  return tokens;
}

/**
 * Parse basic markdown (headings, bullet/numbered lists, bold, italic, inline code)
 * into structured AST blocks without parsing or emitting any raw HTML.
 */
export function parseSafeMarkdown(
  text: string,
  unknownPlaceholders: readonly UnknownPlaceholderRange[] = []
): MarkdownBlock[] {
  if (!text) {
    return [];
  }

  const lines = splitLinesWithOffsets(text);
  const blocks: MarkdownBlock[] = [];

  let paragraphLines: TextLine[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: MarkdownInlineToken[][] = [];

  function flushParagraph() {
    if (paragraphLines.length === 0) {
      return;
    }
    blocks.push({
      type: 'paragraph',
      lines: paragraphLines.map((l) => tokenizeInline(l.text, l.start, unknownPlaceholders)),
    });
    paragraphLines = [];
  }

  function flushList() {
    if (!listType || listItems.length === 0) {
      listType = null;
      listItems = [];
      return;
    }
    blocks.push({ type: listType, items: listItems });
    listType = null;
    listItems = [];
  }

  for (const line of lines) {
    if (/^\s*$/.test(line.text)) {
      flushParagraph();
      flushList();
      continue;
    }

    const headingMatch = /^(\s*#{1,6}\s+)(.+)$/.exec(line.text);
    if (headingMatch) {
      flushParagraph();
      flushList();
      const contentStart = line.start + headingMatch[1].length;
      blocks.push({
        type: 'heading',
        tokens: tokenizeInline(headingMatch[2], contentStart, unknownPlaceholders),
      });
      continue;
    }

    const ulMatch = /^(\s*[-*\u2022]\s+)(.+)$/.exec(line.text);
    if (ulMatch) {
      flushParagraph();
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      const contentStart = line.start + ulMatch[1].length;
      listItems.push(tokenizeInline(ulMatch[2], contentStart, unknownPlaceholders));
      continue;
    }

    const olMatch = /^(\s*\d+[.)]\s+)(.+)$/.exec(line.text);
    if (olMatch) {
      flushParagraph();
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      const contentStart = line.start + olMatch[1].length;
      listItems.push(tokenizeInline(olMatch[2], contentStart, unknownPlaceholders));
      continue;
    }

    flushList();
    paragraphLines.push(line);
  }

  flushParagraph();
  flushList();

  return blocks;
}
