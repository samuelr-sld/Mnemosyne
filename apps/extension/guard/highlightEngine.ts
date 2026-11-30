import type { GuardFinding } from '../../../packages/contracts/src';
import {
  applySingleRedaction,
  mapNormalizedOffsetToRaw,
  normalizeGuardText,
} from './guardHelpers';

const HIGHLIGHT_STYLE_ID = 'mnemosyne-guard-highlight-styles';
const HIGHLIGHT_HARD = 'mnemosyne-guard-hard';
const HIGHLIGHT_SOFT = 'mnemosyne-guard-soft';
const HIGHLIGHT_INJECTION = 'mnemosyne-guard-injection';

export type MarkTone = 'hard' | 'soft' | 'injection';

export interface ActiveHighlightMatch {
  finding: GuardFinding;
  tone: MarkTone;
  range?: Range;
  markEl?: HTMLElement;
}

export interface HitTestResult {
  finding: GuardFinding;
  rect: DOMRect;
  tone: MarkTone;
}

const MIRROR_STYLE_PROPS = [
  'direction',
  'boxSizing',
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontStretch',
  'letterSpacing',
  'lineHeight',
  'textAlign',
  'textIndent',
  'textTransform',
  'tabSize',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'wordSpacing',
] as const;

export function toneForFinding(finding: GuardFinding): MarkTone {
  if (finding.category === 'prompt_injection') {
    return 'injection';
  }
  return finding.tier === 'soft' ? 'soft' : 'hard';
}

function ensurePageHighlightStyles(): void {
  if (typeof document === 'undefined' || !document.head) {
    return;
  }
  if (document.getElementById(HIGHLIGHT_STYLE_ID)) {
    return;
  }
  const style = document.createElement('style');
  style.id = HIGHLIGHT_STYLE_ID;
  style.textContent = `
    ::highlight(${HIGHLIGHT_HARD}) {
      background-color: rgba(163, 42, 41, 0.22);
      color: inherit;
      text-decoration: underline wavy #A32A29 1.5px;
      text-underline-offset: 2px;
    }
    ::highlight(${HIGHLIGHT_SOFT}) {
      background-color: rgba(212, 175, 55, 0.28);
      color: inherit;
      text-decoration: underline dotted #85621F 2px;
      text-underline-offset: 2px;
    }
    ::highlight(${HIGHLIGHT_INJECTION}) {
      background-color: rgba(163, 42, 41, 0.28);
      color: inherit;
      text-decoration: underline solid #A32A29 2px;
      text-underline-offset: 2px;
    }
  `;
  document.head.appendChild(style);
}

interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

function collectTextSegments(root: HTMLElement): { segments: TextSegment[]; flatText: string } {
  const segments: TextSegment[] = [];
  if (typeof document.createTreeWalker !== 'function') {
    return { segments, flatText: '' };
  }
  const showText = typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_TEXT : 4;
  const walker = document.createTreeWalker(root, showText);
  let flatText = '';
  let current = walker.nextNode();
  while (current) {
    if (current instanceof Text && current.data.length > 0) {
      const start = flatText.length;
      flatText += current.data;
      segments.push({ node: current, start, end: flatText.length });
    }
    current = walker.nextNode();
  }
  return { segments, flatText };
}

function rangeFromFlatOffsets(
  segments: TextSegment[],
  startOffset: number,
  endOffset: number
): Range | null {
  let startNode: Text | null = null;
  let startLocal = 0;
  let endNode: Text | null = null;
  let endLocal = 0;

  for (const seg of segments) {
    if (!startNode && startOffset >= seg.start && startOffset <= seg.end) {
      startNode = seg.node;
      startLocal = startOffset - seg.start;
    }
    if (endOffset >= seg.start && endOffset <= seg.end) {
      endNode = seg.node;
      endLocal = endOffset - seg.start;
      break;
    }
  }

  if (!startNode || !endNode) {
    return null;
  }

  try {
    const range = document.createRange();
    range.setStart(startNode, startLocal);
    range.setEnd(endNode, endLocal);
    return range;
  } catch {
    return null;
  }
}

function countEarlierOccurrences(haystack: string, needle: string, limitIndex: number): number {
  if (!needle) {
    return 0;
  }
  let count = 0;
  let pos = 0;
  while (pos < limitIndex) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1 || idx >= limitIndex) {
      break;
    }
    count++;
    pos = idx + Math.max(1, needle.length);
  }
  return count;
}

function findNthOccurrence(haystack: string, needle: string, targetOccurrence: number): number {
  if (!needle) {
    return -1;
  }
  let count = 0;
  let pos = 0;
  while (pos <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) {
      return -1;
    }
    if (count === targetOccurrence) {
      return idx;
    }
    count++;
    pos = idx + Math.max(1, needle.length);
  }
  return -1;
}

function locateRangeInContentEditable(
  editable: HTMLElement,
  normalizedText: string,
  finding: GuardFinding
): Range | null {
  const { segments, flatText } = collectTextSegments(editable);
  if (segments.length === 0) {
    return null;
  }

  const snippet = normalizedText.slice(finding.start, finding.end);
  if (!snippet) {
    return null;
  }

  if (
    finding.end <= flatText.length &&
    flatText.slice(finding.start, finding.end) === snippet
  ) {
    return rangeFromFlatOffsets(segments, finding.start, finding.end);
  }

  const occurrence = countEarlierOccurrences(normalizedText, snippet, finding.start);
  const flatIdx = findNthOccurrence(flatText, snippet, occurrence);
  if (flatIdx !== -1) {
    return rangeFromFlatOffsets(segments, flatIdx, flatIdx + snippet.length);
  }

  // Fallback for single-segment text when innerText normalized line breaks inside the block.
  const collapsedSnippet = snippet.replace(/\s+/g, ' ').trim();
  if (collapsedSnippet) {
    for (const seg of segments) {
      const idx = seg.node.data.indexOf(collapsedSnippet);
      if (idx !== -1) {
        return rangeFromFlatOffsets(
          segments,
          seg.start + idx,
          seg.start + idx + collapsedSnippet.length
        );
      }
    }
  }

  return null;
}

function rectContainsPoint(rect: DOMRect, x: number, y: number, pad = 2): boolean {
  if (rect.width <= 0 && rect.height <= 0) {
    return false;
  }
  return (
    x >= rect.left - pad &&
    x <= rect.right + pad &&
    y >= rect.top - pad &&
    y <= rect.bottom + pad
  );
}

export class HighlightEngine {
  private matches: ActiveHighlightMatch[] = [];

  clear(overlayLayer: HTMLElement | null): void {
    this.matches = [];
    if (overlayLayer) {
      overlayLayer.textContent = '';
    }
    const cssAny = typeof CSS !== 'undefined' ? (CSS as unknown as { highlights?: Map<string, unknown> }) : null;
    if (cssAny?.highlights) {
      cssAny.highlights.delete(HIGHLIGHT_HARD);
      cssAny.highlights.delete(HIGHLIGHT_SOFT);
      cssAny.highlights.delete(HIGHLIGHT_INJECTION);
    }
  }

  render(
    editable: HTMLElement | null,
    rawText: string,
    findings: readonly GuardFinding[],
    overlayLayer: HTMLElement | null
  ): void {
    this.clear(overlayLayer);
    if (!editable || !editable.isConnected || findings.length === 0) {
      return;
    }

    if (editable instanceof HTMLTextAreaElement || editable instanceof HTMLInputElement) {
      this.renderFormControlMirror(editable, rawText, findings, overlayLayer);
    } else {
      this.renderContentEditableHighlights(editable, rawText, findings);
    }
  }

  private renderContentEditableHighlights(
    editable: HTMLElement,
    rawText: string,
    findings: readonly GuardFinding[]
  ): void {
    const normalized = normalizeGuardText(rawText);
    if (!normalized) {
      return;
    }

    ensurePageHighlightStyles();
    const cssAny =
      typeof CSS !== 'undefined'
        ? (CSS as unknown as {
            highlights?: { set: (name: string, highlight: unknown) => void };
          })
        : null;
    const HighlightCtor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown })
      .Highlight;

    const hardRanges: Range[] = [];
    const softRanges: Range[] = [];
    const injectionRanges: Range[] = [];

    for (const finding of findings) {
      const range = locateRangeInContentEditable(editable, normalized, finding);
      if (!range) {
        continue;
      }
      const tone = toneForFinding(finding);
      this.matches.push({ finding, tone, range });
      if (tone === 'injection') {
        injectionRanges.push(range);
      } else if (tone === 'soft') {
        softRanges.push(range);
      } else {
        hardRanges.push(range);
      }
    }

    if (cssAny?.highlights && typeof HighlightCtor === 'function') {
      if (hardRanges.length > 0) {
        cssAny.highlights.set(HIGHLIGHT_HARD, new HighlightCtor(...hardRanges));
      }
      if (softRanges.length > 0) {
        cssAny.highlights.set(HIGHLIGHT_SOFT, new HighlightCtor(...softRanges));
      }
      if (injectionRanges.length > 0) {
        cssAny.highlights.set(HIGHLIGHT_INJECTION, new HighlightCtor(...injectionRanges));
      }
    }
  }

  private renderFormControlMirror(
    editable: HTMLTextAreaElement | HTMLInputElement,
    rawText: string,
    findings: readonly GuardFinding[],
    overlayLayer: HTMLElement | null
  ): void {
    if (!overlayLayer) {
      return;
    }
    const fieldRect = editable.getBoundingClientRect();
    if (fieldRect.width <= 0 || fieldRect.height <= 0) {
      return;
    }

    const cs = window.getComputedStyle(editable);
    const clipBox = document.createElement('div');
    clipBox.className = 'mirror-clip';
    clipBox.style.left = fieldRect.left + 'px';
    clipBox.style.top = fieldRect.top + 'px';
    clipBox.style.width = fieldRect.width + 'px';
    clipBox.style.height = fieldRect.height + 'px';

    const mirror = document.createElement('div');
    mirror.className = 'mirror-content';
    const mirrorStyle = mirror.style;
    for (const prop of MIRROR_STYLE_PROPS) {
      mirrorStyle[prop] = cs[prop];
    }
    mirrorStyle.borderStyle = 'solid';
    mirrorStyle.borderColor = 'transparent';
    mirrorStyle.width = fieldRect.width + 'px';
    mirrorStyle.minHeight = fieldRect.height + 'px';
    mirrorStyle.whiteSpace = editable instanceof HTMLTextAreaElement ? 'pre-wrap' : 'pre';
    mirrorStyle.wordBreak = editable instanceof HTMLTextAreaElement ? cs.wordBreak : 'normal';
    mirrorStyle.overflowWrap =
      editable instanceof HTMLTextAreaElement ? cs.overflowWrap || 'break-word' : 'normal';
    mirrorStyle.transform = `translate(${-editable.scrollLeft}px, ${-editable.scrollTop}px)`;

    const rawSpans = findings
      .map((finding) => {
        const start = mapNormalizedOffsetToRaw(rawText, finding.start);
        const end = mapNormalizedOffsetToRaw(rawText, finding.end);
        return { finding, start, end };
      })
      .filter((span) => span.end > span.start)
      .sort((a, b) => a.start - b.start || b.end - a.end);

    let cursor = 0;
    for (const span of rawSpans) {
      if (span.start < cursor) {
        continue;
      }
      if (span.start > cursor) {
        mirror.appendChild(document.createTextNode(rawText.slice(cursor, span.start)));
      }
      const mark = document.createElement('mark');
      const tone = toneForFinding(span.finding);
      mark.className = `mn-mark mn-mark-${tone}`;
      mark.textContent = rawText.slice(span.start, span.end);
      mirror.appendChild(mark);
      this.matches.push({ finding: span.finding, tone, markEl: mark });
      cursor = span.end;
    }

    if (cursor < rawText.length) {
      mirror.appendChild(document.createTextNode(rawText.slice(cursor)));
    }
    if (rawText.endsWith('\n')) {
      mirror.appendChild(document.createTextNode(' '));
    }

    clipBox.appendChild(mirror);
    overlayLayer.appendChild(clipBox);
  }

  getActiveCount(): number {
    return this.matches.length;
  }

  findMatchRect(finding: GuardFinding): DOMRect | null {
    for (const entry of this.matches) {
      if (
        entry.finding.category === finding.category &&
        entry.finding.start === finding.start &&
        entry.finding.end === finding.end
      ) {
        if (entry.markEl) {
          const rects = entry.markEl.getClientRects();
          if (rects.length > 0 && rects[0].width > 0) {
            return rects[0];
          }
          return entry.markEl.getBoundingClientRect();
        }
        if (entry.range) {
          const rects = entry.range.getClientRects();
          if (rects.length > 0 && rects[0].width > 0) {
            return rects[0];
          }
          return entry.range.getBoundingClientRect();
        }
      }
    }
    return null;
  }

  hitTest(clientX: number, clientY: number): HitTestResult | null {
    for (const entry of this.matches) {
      if (entry.markEl) {
        const rects = entry.markEl.getClientRects();
        for (let i = 0; i < rects.length; i++) {
          if (rectContainsPoint(rects[i], clientX, clientY)) {
            return { finding: entry.finding, rect: rects[i], tone: entry.tone };
          }
        }
      } else if (entry.range) {
        const rects = entry.range.getClientRects();
        for (let i = 0; i < rects.length; i++) {
          if (rectContainsPoint(rects[i], clientX, clientY)) {
            return { finding: entry.finding, rect: rects[i], tone: entry.tone };
          }
        }
      }
    }
    return null;
  }

  redactMatch(editable: HTMLElement, rawText: string, finding: GuardFinding): boolean {
    if (finding.category === 'prompt_injection') {
      return false;
    }

    if (editable instanceof HTMLTextAreaElement || editable instanceof HTMLInputElement) {
      const edit = applySingleRedaction(rawText, finding);
      if (!edit) {
        return false;
      }
      editable.focus();
      try {
        editable.setRangeText(edit.replacement, edit.start, edit.end, 'end');
      } catch {
        editable.value = edit.text;
      }
      editable.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    const match = this.matches.find(
      (m) =>
        m.range &&
        m.finding.category === finding.category &&
        m.finding.start === finding.start &&
        m.finding.end === finding.end
    );
    const range = match?.range ?? locateRangeInContentEditable(editable, normalizeGuardText(rawText), finding);
    if (!range) {
      return false;
    }

    const replacement = finding.suggestion;
    editable.focus();
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }

    let insertedViaCommand = false;
    if (typeof document.execCommand === 'function') {
      try {
        insertedViaCommand = document.execCommand('insertText', false, replacement);
      } catch {
        insertedViaCommand = false;
      }
    }

    if (!insertedViaCommand) {
      range.deleteContents();
      const textNode = document.createTextNode(replacement);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      range.collapse(true);
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
      if (typeof InputEvent === 'function') {
        editable.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            data: replacement,
            inputType: 'insertText',
          })
        );
      } else {
        editable.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }

    return true;
  }
}
