import type { AnalyzePageSentenceInput, JlptLevel } from '../types';
import { extractFocusedSentence } from '../utils/contextSnippet';

export interface CharDomPosition {
  node: Text;
  offset: number;
}

export interface ExtractedPageContent {
  fullText: string;
  charMap: CharDomPosition[];
  sentences: AnalyzePageSentenceInput[];
  paragraphs: string[];
  /** Exact non-whitespace characters from the start of this chapter through the end of this visible page */
  chapterCharsThroughPageEnd: number;
}

export interface HighlightSpanInput {
  pageStart: number;
  pageEnd: number;
  grammarKey: string;
  jlpt: JlptLevel;
  occurrenceId: string;
  isBasicParticle: boolean;
  isActive: boolean;
}

const SKIP_ANCESTOR_TAGS = new Set(['RT', 'RP', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG']);
const BLOCK_TAGS = new Set([
  'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'SECTION', 'ARTICLE', 'TR', 'DT', 'DD',
]);

function isInsideSkippedTag(node: Node, root: HTMLElement): boolean {
  let cur: Node | null = node.parentNode;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const tag = (cur as HTMLElement).tagName.toUpperCase();
      if (SKIP_ANCESTOR_TAGS.has(tag)) return true;
    }
    cur = cur.parentNode;
  }
  return false;
}

function getNearestBlock(node: Node, root: HTMLElement): Node {
  let cur: Node | null = node.parentNode;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((cur as HTMLElement).tagName.toUpperCase())) {
      return cur;
    }
    cur = cur.parentNode;
  }
  return root;
}

/**
 * Unwraps any previously applied grammar highlight <mark data-gr-occ> elements
 * cleanly back into normalized DOM Text nodes.
 */
export function clearHighlights(container: HTMLElement): void {
  const marks = Array.from(container.querySelectorAll('mark[data-gr-occ]'));
  if (marks.length === 0) return;
  for (const mark of marks) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
  }
  container.normalize();
}

function rectIntersectsViewport(rect: DOMRect, vp: DOMRect, margin = 2): boolean {
  if (rect.width === 0 && rect.height === 0) return false;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return (
    cx >= vp.left - margin &&
    cx <= vp.right + margin &&
    cy >= vp.top - margin &&
    cy <= vp.bottom + margin
  );
}

/**
 * Extracts ONLY the text currently visible inside `viewportEl` (works identically
 * in both Vertical Tategaki and Horizontal Yokogaki paginated modes!), while
 * skipping <rt>/<rp> furigana text and preserving a character-exact DOM map for
 * non-destructive grammar highlighting.
 */
export function extractVisiblePageContent(
  contentEl: HTMLElement,
  viewportEl: HTMLElement,
  clipLeftPx = 0
): ExtractedPageContent {
  const rawVp = viewportEl.getBoundingClientRect();
  const vpRect =
    clipLeftPx > 0
      ? new DOMRect(
          rawVp.left + clipLeftPx,
          rawVp.top,
          Math.max(0, rawVp.width - clipLeftPx),
          rawVp.height
        )
      : rawVp;
  const walker = document.createTreeWalker(contentEl, NodeFilter.SHOW_TEXT);

  const chars: string[] = [];
  const charMap: CharDomPosition[] = [];
  const blockBreaks = new Set<number>();

  let lastBlock: Node | null = null;
  let chapterCharsSoFar = 0;
  let chapterCharsThroughPageEnd = 0;
  const range = document.createRange();

  const isCountableChar = (ch: string) =>
    !/[\s\u3000\u200B-\u200D\uFEFF]/.test(ch);

  let currentNode = walker.nextNode() as Text | null;
  while (currentNode) {
    const text = currentNode.nodeValue || '';
    if (text.trim().length > 0 && !isInsideSkippedTag(currentNode, contentEl)) {
      range.selectNodeContents(currentNode);
      const nodeRects = Array.from(range.getClientRects());

      const anyVisible = nodeRects.some((r) => rectIntersectsViewport(r, vpRect, 3));
      if (anyVisible) {
        const allVisible = nodeRects.every((r) => rectIntersectsViewport(r, vpRect, 3));
        const block = getNearestBlock(currentNode, contentEl);

        if (lastBlock && block !== lastBlock && chars.length > 0) {
          blockBreaks.add(chars.length);
        }
        lastBlock = block;

        if (allVisible) {
          for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (isCountableChar(ch)) chapterCharsSoFar++;
            if (ch === '\n' || ch === '\r' || ch === '\t') continue;
            chars.push(ch);
            charMap.push({ node: currentNode, offset: i });
          }
          chapterCharsThroughPageEnd = chapterCharsSoFar;
        } else {
          // Partially visible text node straddling a page boundary: check characters in small chunks
          for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (isCountableChar(ch)) chapterCharsSoFar++;
            if (ch === '\n' || ch === '\r' || ch === '\t') continue;
            range.setStart(currentNode, i);
            range.setEnd(currentNode, i + 1);
            const r = range.getBoundingClientRect();
            if (rectIntersectsViewport(r, vpRect, 2)) {
              chars.push(ch);
              charMap.push({ node: currentNode, offset: i });
              chapterCharsThroughPageEnd = chapterCharsSoFar;
            }
          }
        }
      } else {
        // Count non-visible characters before this page so cumulative offset stays 100% exact
        for (let i = 0; i < text.length; i++) {
          if (isCountableChar(text[i])) chapterCharsSoFar++;
        }
      }
    }
    currentNode = walker.nextNode() as Text | null;
  }

  const fullText = chars.join('');
  const sentences = splitIntoSentences(fullText, blockBreaks);
  const paragraphs = splitIntoParagraphs(fullText, blockBreaks);

  return {
    fullText,
    charMap,
    sentences,
    paragraphs,
    chapterCharsThroughPageEnd,
  };
}

function splitIntoParagraphs(fullText: string, blockBreaks: Set<number>): string[] {
  const sortedBreaks = Array.from(blockBreaks).sort((a, b) => a - b);
  const out: string[] = [];
  let start = 0;
  for (const br of sortedBreaks) {
    const slice = fullText.slice(start, br).trim();
    if (slice) out.push(slice);
    start = br;
  }
  const tail = fullText.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

export interface HoverScanPoint {
  textSlice: string;
  contextSentence: string;
  anchorRect: DOMRect;
  /** Exact DOM positions of characters in `textSlice`, used to visually select the matched word */
  positions: CharDomPosition[];
}

/**
 * Yomitan-style cursor scanner: resolves the exact Japanese text starting at
 * pointer coordinates `(clientX, clientY)` inside `contentEl`, skipping <rt>/<rp>
 * furigana seamlessly even across <ruby> and <mark> boundaries!
 */
export function scanTextAtPoint(
  clientX: number,
  clientY: number,
  contentEl: HTMLElement,
  maxChars = 24
): HoverScanPoint | null {
  const docAny = document as unknown as {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };

  let startNode: Node | null = null;
  let startOffset = 0;

  if (docAny.caretRangeFromPoint) {
    const r = docAny.caretRangeFromPoint(clientX, clientY);
    if (r) {
      startNode = r.startContainer;
      startOffset = r.startOffset;
    }
  } else if (docAny.caretPositionFromPoint) {
    const pos = docAny.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      startNode = pos.offsetNode;
      startOffset = pos.offset;
    }
  }

  if (!startNode || !contentEl.contains(startNode)) return null;
  if (isInsideSkippedTag(startNode, contentEl)) return null;

  // If caretRangeFromPoint landed on an element boundary (e.g. <ruby>, <mark>, <span>),
  // descend to the nearest valid non-<rt> Text node instead of aborting the lookup!
  if (startNode.nodeType === Node.ELEMENT_NODE) {
    const el = startNode as HTMLElement;
    const child = el.childNodes[Math.min(startOffset, Math.max(0, el.childNodes.length - 1))] || el;
    const innerWalker = document.createTreeWalker(child, NodeFilter.SHOW_TEXT);
    let foundText: Text | null = null;
    let n = innerWalker.nextNode() as Text | null;
    while (n) {
      if ((n.nodeValue?.trim().length ?? 0) > 0 && !isInsideSkippedTag(n, contentEl)) {
        foundText = n;
        break;
      }
      n = innerWalker.nextNode() as Text | null;
    }
    if (!foundText) return null;
    startNode = foundText;
    startOffset = 0;
  }

  if (startNode.nodeType !== Node.TEXT_NODE) return null;
  const textNode = startNode as Text;
  const nodeLen = textNode.nodeValue?.length ?? 0;
  if (nodeLen === 0) return null;

  // Adjust offset cleanly when caret lands right on the right edge of a character or node
  let offset = Math.min(startOffset, nodeLen - 1);
  // Check exact character bounding box distance so hovering empty margin doesn't trigger false lookup
  const charRange = document.createRange();
  charRange.setStart(textNode, offset);
  charRange.setEnd(textNode, Math.min(offset + 1, nodeLen));
  let charRect = charRange.getBoundingClientRect();
  // If user clicked the left half of char[offset] vs right half of char[offset-1] in horizontal text, pick closer char
  if (offset > 0 && clientX < charRect.left) {
    const prevRange = document.createRange();
    prevRange.setStart(textNode, offset - 1);
    prevRange.setEnd(textNode, offset);
    const prevRect = prevRange.getBoundingClientRect();
    if (clientX >= prevRect.left - 4 && clientX <= prevRect.right + 2) {
      offset = offset - 1;
      charRect = prevRect;
    }
  }
  const margin = Math.max(charRect.width, charRect.height, 24) * 0.9;
  if (
    clientX < charRect.left - margin ||
    clientX > charRect.right + margin ||
    clientY < charRect.top - margin ||
    clientY > charRect.bottom + margin
  ) {
    return null;
  }

  const block = getNearestBlock(textNode, contentEl);
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);

  // Collect all clean text positions in this paragraph block (skipping <rt>/<rp>)
  const blockChars: string[] = [];
  const blockPositions: CharDomPosition[] = [];
  let targetIdx = -1;

  let cur = walker.nextNode() as Text | null;
  while (cur) {
    if (!isInsideSkippedTag(cur, contentEl)) {
      const val = cur.nodeValue || '';
      for (let i = 0; i < val.length; i++) {
        const ch = val[i];
        if (ch === '\n' || ch === '\r' || ch === '\t') continue;
        if (cur === textNode && i === offset) {
          targetIdx = blockChars.length;
        }
        blockChars.push(ch);
        blockPositions.push({ node: cur, offset: i });
      }
    }
    cur = walker.nextNode() as Text | null;
  }

  if (targetIdx < 0) return null;

  const fullBlock = blockChars.join('');
  const textSlice = fullBlock.slice(targetIdx, targetIdx + maxChars);
  const positions = blockPositions.slice(targetIdx, targetIdx + maxChars);

  // Extract surrounding sentence from the block, trimming overly long multi-clause novel paragraphs
  let sStart = targetIdx;
  while (sStart > 0 && !/[。！？!?\n]/.test(fullBlock[sStart - 1])) sStart--;
  let sEnd = targetIdx;
  while (sEnd < fullBlock.length && !/[。！？!?\n]/.test(fullBlock[sEnd])) sEnd++;
  if (sEnd < fullBlock.length) sEnd++;
  const rawSentence = fullBlock.slice(sStart, sEnd).trim();
  const contextSentence = extractFocusedSentence(rawSentence, textSlice.slice(0, 4), 50).text;

  return {
    textSlice,
    contextSentence,
    anchorRect: charRect,
    positions,
  };
}

/**
 * Visually selects the scanned word range in the browser Selection (just like Yomitan!)
 * so the user sees the exact span being looked up while holding Shift.
 */
export function selectScannedRange(positions: CharDomPosition[], length: number): void {
  const sel = window.getSelection();
  if (!sel || positions.length === 0 || length <= 0) return;
  const first = positions[0];
  const last = positions[Math.min(length - 1, positions.length - 1)];
  try {
    const r = document.createRange();
    r.setStart(first.node, first.offset);
    r.setEnd(last.node, last.offset + 1);
    sel.removeAllRanges();
    sel.addRange(r);
  } catch {
    // ignore DOM range errors during fast page flips
  }
}

function splitIntoSentences(fullText: string, blockBreaks: Set<number>): AnalyzePageSentenceInput[] {
  const sentences: AnalyzePageSentenceInput[] = [];
  let start = 0;
  let sentenceIdx = 0;

  const pushSlice = (s: number, e: number) => {
    // Trim leading/trailing whitespace while keeping exact pageStart offset
    let a = s;
    let b = e;
    while (a < b && /\s/.test(fullText[a])) a++;
    while (b > a && /\s/.test(fullText[b - 1])) b--;
    if (b > a) {
      sentences.push({
        index: sentenceIdx++,
        text: fullText.slice(a, b),
        pageStart: a,
      });
    }
  };

  for (let i = 0; i < fullText.length; i++) {
    if (blockBreaks.has(i) && i > start) {
      pushSlice(start, i);
      start = i;
    }

    const ch = fullText[i];
    if (ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?') {
      // Include immediately following closing quote 」』）
      let end = i + 1;
      while (end < fullText.length && /[」』）\)”’]/.test(fullText[end])) {
        end++;
      }
      pushSlice(start, end);
      start = end;
      i = end - 1;
    }
  }

  if (start < fullText.length) {
    pushSlice(start, fullText.length);
  }

  return sentences;
}

/**
 * Applies grammar highlight <mark> tags cleanly across one or multiple DOM Text nodes
 * (even when a grammar pattern spans across a <ruby> element boundary!).
 */
export function applyHighlights(
  charMap: CharDomPosition[],
  spans: HighlightSpanInput[]
): void {
  if (charMap.length === 0 || spans.length === 0) return;

  // Group contiguous segments per Text node for each span, then apply from right-to-left
  // within each Text node so earlier offsets inside that node remain valid!
  interface NodeSegment {
    node: Text;
    startOffset: number;
    endOffset: number;
    span: HighlightSpanInput;
  }

  const segmentsByNode = new Map<Text, NodeSegment[]>();

  for (const span of spans) {
    const pStart = Math.max(0, span.pageStart);
    const pEnd = Math.min(charMap.length, span.pageEnd);
    if (pEnd <= pStart) continue;

    let runNode = charMap[pStart].node;
    let runStart = charMap[pStart].offset;
    let runEnd = runStart + 1;

    const flush = () => {
      let arr = segmentsByNode.get(runNode);
      if (!arr) {
        arr = [];
        segmentsByNode.set(runNode, arr);
      }
      arr.push({
        node: runNode,
        startOffset: runStart,
        endOffset: runEnd,
        span,
      });
    };

    for (let i = pStart + 1; i < pEnd; i++) {
      const pos = charMap[i];
      if (pos.node === runNode && pos.offset === runEnd) {
        runEnd++;
      } else {
        flush();
        runNode = pos.node;
        runStart = pos.offset;
        runEnd = pos.offset + 1;
      }
    }
    flush();
  }

  for (const [textNode, segs] of segmentsByNode.entries()) {
    if (!textNode.parentNode) continue;
    // Sort descending by startOffset so splitting later offsets never invalidates earlier ones
    segs.sort((a, b) => b.startOffset - a.startOffset);

    let lastAppliedStart = Number.POSITIVE_INFINITY;
    for (const seg of segs) {
      if (seg.endOffset > lastAppliedStart) continue; // skip overlap
      const len = textNode.nodeValue?.length ?? 0;
      if (seg.startOffset < 0 || seg.endOffset > len || seg.endOffset <= seg.startOffset) continue;

      const afterNode = seg.endOffset < len ? textNode.splitText(seg.endOffset) : null;
      const targetNode = seg.startOffset > 0 ? textNode.splitText(seg.startOffset) : textNode;

      const mark = document.createElement('mark');
      mark.className = [
        'gr-mark',
        `gr-jlpt-${seg.span.jlpt.toLowerCase()}`,
        seg.span.isBasicParticle ? 'gr-basic' : '',
        seg.span.isActive ? 'gr-active' : '',
      ]
        .filter(Boolean)
        .join(' ');
      mark.dataset.grKey = seg.span.grammarKey;
      mark.dataset.grOcc = seg.span.occurrenceId;
      mark.dataset.grJlpt = seg.span.jlpt;

      const parent = targetNode.parentNode;
      if (parent) {
        parent.insertBefore(mark, targetNode);
        mark.appendChild(targetNode);
      }
      // Keep reference stable if afterNode existed (no action needed since we go right-to-left)
      void afterNode;
      lastAppliedStart = seg.startOffset;
    }
  }
}
