/**
 * Exact Visual Column-Boundary Paginator for Vertical Japanese EPUB (`writing-mode: vertical-rl`)
 *
 * Fixes the classic vertical-rl clipping bug where scrolling by a fixed `clientWidth`
 * slices the left-most vertical text column (and its furigana) right in half.
 *
 * How it works:
 * 1. Walks all rendered text rects (including <ruby>/<rt> furigana boxes!) and media blocks
 *    inside `contentEl`, measuring scroll-invariant distances from the right-most start edge.
 * 2. Merges overlapping horizontal intervals into atomic indivisible vertical column bands.
 * 3. Greedily packs complete columns into pages of width <= `scroller.clientWidth`, computing:
 *    - `scrollOffset`: exact distance from right edge (`scroller.scrollLeft = -scrollOffset`)
 *    - `clipLeftPx`: exact left-edge mask width (`clip-path: inset(0 0 0 clipLeftPx)`) so the
 *      first column of the NEXT page is 100% hidden on the current page and 100% intact on the next!
 */

export interface VerticalPageSlice {
  scrollOffset: number;
  clipLeftPx: number;
  visibleWidth: number;
}

interface Interval {
  start: number;
  end: number;
}

export function computeVerticalPages(
  scroller: HTMLElement,
  contentEl: HTMLElement
): VerticalPageSlice[] {
  const maxW = Math.max(1, Math.floor(scroller.clientWidth));
  const totalW = Math.max(maxW, Math.ceil(scroller.scrollWidth));

  if (totalW <= maxW + 2) {
    return [{ scrollOffset: 0, clipLeftPx: 0, visibleWidth: maxW }];
  }

  const scrollerRect = scroller.getBoundingClientRect();
  // In Chromium vertical-rl, scrollLeft starts at 0 at the right-most edge and becomes negative
  // as you scroll left. A rect's screen coordinate shifts by `-scrollLeft`, so:
  // scroll-invariant distance from right origin = (scrollerRect.right - rect.right) - scroller.scrollLeft
  const currentScrollLeft = scroller.scrollLeft;
  const originRight = scrollerRect.right;

  const rawIntervals: Interval[] = [];
  const range = document.createRange();

  const pushRect = (r: DOMRect) => {
    if (r.width <= 0.5 || r.height <= 0.5) return;
    const dStart = originRight - r.right - currentScrollLeft;
    const dEnd = originRight - r.left - currentScrollLeft;
    if (dEnd <= 0 || dStart >= totalW + 20) return;
    rawIntervals.push({
      start: Math.max(0, dStart),
      end: Math.min(totalW, Math.max(dStart, dEnd)),
    });
  };

  // 1. Collect all text line boxes (including <rt> furigana so ruby never gets separated from its base!)
  const walker = document.createTreeWalker(contentEl, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode() as Text | null;
  while (node) {
    const val = node.nodeValue || '';
    if (val.trim().length > 0) {
      range.selectNodeContents(node);
      const rects = range.getClientRects();
      for (let i = 0; i < rects.length; i++) {
        pushRect(rects[i]);
      }
    }
    node = walker.nextNode() as Text | null;
  }

  // 2. Collect ruby elements & atomic media (img, svg, hr, table) as indivisible columns
  const atomics = contentEl.querySelectorAll('ruby, img, svg, hr, table');
  for (let i = 0; i < atomics.length; i++) {
    const el = atomics[i] as HTMLElement;
    const rects = el.getClientRects();
    for (let j = 0; j < rects.length; j++) {
      pushRect(rects[j]);
    }
  }

  if (rawIntervals.length === 0) {
    const fallbackPages: VerticalPageSlice[] = [];
    const count = Math.max(1, Math.ceil(totalW / maxW));
    for (let i = 0; i < count; i++) {
      fallbackPages.push({ scrollOffset: i * maxW, clipLeftPx: 0, visibleWidth: maxW });
    }
    return fallbackPages;
  }

  // 3. Merge overlapping intervals (with 3px tolerance so furigana + base text fuse into one column)
  rawIntervals.sort((a, b) => a.start - b.start || a.end - b.end);
  const cols: Interval[] = [];
  for (const iv of rawIntervals) {
    const last = cols[cols.length - 1];
    if (!last || iv.start > last.end + 3) {
      cols.push({ start: iv.start, end: iv.end });
    } else if (iv.end > last.end) {
      last.end = iv.end;
    }
  }

  // 4. Greedily pack complete columns into pages of width <= maxW
  const pages: VerticalPageSlice[] = [];
  const SAFE_EDGE_PAD = 4;
  let colIdx = 0;

  while (colIdx < cols.length) {
    const firstCol = cols[colIdx];
    // Start the page slightly before the first column so right-edge furigana/punctuation has breathing room
    const pageStart = colIdx === 0 ? 0 : Math.max(0, Math.floor(firstCol.start) - SAFE_EDGE_PAD);
    const maxEnd = pageStart + maxW - 2;

    let lastIncluded = colIdx;
    while (lastIncluded + 1 < cols.length && cols[lastIncluded + 1].end <= maxEnd) {
      lastIncluded++;
    }

    const nextIdx = lastIncluded + 1;
    let visibleWidth = maxW;

    if (nextIdx < cols.length) {
      const lastColEnd = cols[lastIncluded].end;
      const nextColStart = cols[nextIdx].start;
      // Cut cleanly in the whitespace gap between the last column of this page and first column of next page
      const cutPos =
        nextColStart > lastColEnd
          ? Math.floor((lastColEnd + nextColStart) / 2)
          : Math.ceil(lastColEnd) + 2;
      visibleWidth = Math.max(1, Math.min(maxW, cutPos - pageStart));
    }

    const clipLeftPx = Math.max(0, maxW - visibleWidth);
    pages.push({
      scrollOffset: pageStart,
      clipLeftPx,
      visibleWidth,
    });

    colIdx = nextIdx;
  }

  return pages.length > 0 ? pages : [{ scrollOffset: 0, clipLeftPx: 0, visibleWidth: maxW }];
}
