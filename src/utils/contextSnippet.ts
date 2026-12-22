/**
 * Smart Japanese context sentence trimmer for Vocab / Grammar SRS cards.
 *
 * Japanese novels frequently chain 4–6 clauses with `、` into a single 80–200 char
 * `。`-terminated paragraph. For high-retention immersion flashcards (Anki/FSRS),
 * keeping a crisp, focused 1–2 line clause (~22–50 chars) centered on the target word
 * dramatically improves readability, translation accuracy, and TTS audio clarity.
 */

export interface FocusedSentenceResult {
  text: string;
  trimmed: boolean;
}

const CLAUSE_SPLIT_RE = /(?<=[、，；「」『』（）\(\)……――—！？!?。])/;

export function extractFocusedSentence(
  fullSentence: string,
  target: string,
  maxChars = 50
): FocusedSentenceResult {
  const clean = (fullSentence || '').replace(/\s+/g, ' ').trim();
  if (!clean) return { text: '', trimmed: false };
  if (clean.length <= maxChars) return { text: clean, trimmed: false };

  const cleanTarget = (target || '').trim();
  let targetIdx = cleanTarget ? clean.indexOf(cleanTarget) : -1;
  if (targetIdx < 0 && cleanTarget.length >= 2) {
    // Try matching stem (e.g. verb/adj dictionary form vs conjugated surface)
    targetIdx = clean.indexOf(cleanTarget.slice(0, Math.max(1, cleanTarget.length - 1)));
  }
  if (targetIdx < 0) {
    // Fallback: take clean prefix up to nearest comma/boundary
    const cut = clean.slice(0, maxChars);
    const lastComma = Math.max(cut.lastIndexOf('、'), cut.lastIndexOf('。'), cut.lastIndexOf('」'));
    const out = (lastComma >= 16 ? cut.slice(0, lastComma) : cut).trim();
    return { text: `${out}…`, trimmed: true };
  }

  const targetEnd = Math.min(clean.length, targetIdx + Math.max(1, cleanTarget.length));

  // Split into natural Japanese clauses while preserving exact start/end indices
  const parts = clean.split(CLAUSE_SPLIT_RE).filter((p) => p.length > 0);
  const clauses: Array<{ text: string; start: number; end: number }> = [];
  let cursor = 0;
  for (const p of parts) {
    const start = cursor;
    const end = cursor + p.length;
    clauses.push({ text: p, start, end });
    cursor = end;
  }

  // Locate clause(s) covering [targetIdx, targetEnd)
  let firstClauseIdx = clauses.findIndex((c) => targetIdx >= c.start && targetIdx < c.end);
  if (firstClauseIdx < 0) firstClauseIdx = 0;
  let lastClauseIdx = clauses.findIndex((c) => targetEnd > c.start && targetEnd <= c.end);
  if (lastClauseIdx < firstClauseIdx) lastClauseIdx = firstClauseIdx;

  let startIdx = firstClauseIdx;
  let endIdx = lastClauseIdx;

  const currentLen = () => clauses[endIdx].end - clauses[startIdx].start;

  // If the matched clause is very short (e.g. "放課後、"), expand gently to include 1 neighboring
  // clause while keeping the focused snippet crisp and <= maxChars.
  const MIN_PREFERRED = 12;
  while (currentLen() < MIN_PREFERRED) {
    const canNext = endIdx + 1 < clauses.length;
    const canPrev = startIdx > 0;
    if (!canNext && !canPrev) break;

    const nextLen = canNext ? clauses[endIdx + 1].text.length : Infinity;
    const prevLen = canPrev ? clauses[startIdx - 1].text.length : Infinity;

    if (canNext && currentLen() + nextLen <= maxChars) {
      endIdx++;
    } else if (canPrev && currentLen() + prevLen <= maxChars) {
      startIdx--;
    } else if (canNext && currentLen() < 12 && nextLen <= maxChars + 8) {
      endIdx++;
      break;
    } else {
      break;
    }
  }

  let sliceStart = clauses[startIdx].start;
  let sliceEnd = clauses[endIdx].end;
  let snippet = clean.slice(sliceStart, sliceEnd).trim();

  // If a single punctuation-free clause is still longer than maxChars + 10, center a clean window
  if (snippet.length > maxChars + 10) {
    const half = Math.floor((maxChars - Math.max(2, cleanTarget.length)) / 2);
    sliceStart = Math.max(0, targetIdx - half);
    sliceEnd = Math.min(clean.length, targetEnd + half);
    snippet = clean.slice(sliceStart, sliceEnd).trim();
  }

  // Clean trailing dangling comma before ellipsis for neat typography
  const trimmedLeft = sliceStart > 0;
  const trimmedRight = sliceEnd < clean.length;
  if (trimmedRight) {
    snippet = snippet.replace(/[、，；]+$/, '');
  }
  if (trimmedLeft) {
    snippet = snippet.replace(/^[、，；]+/, '');
  }

  const finalText = `${trimmedLeft ? '…' : ''}${snippet}${trimmedRight ? '…' : ''}`;
  return {
    text: finalText,
    trimmed: trimmedLeft || trimmedRight,
  };
}

/**
 * Strips leading/trailing visual ellipses and punctuation artifacts before sending
 * Japanese text to neural TTS / Web Speech so playback matches the visible clause cleanly.
 */
export function cleanTextForSpeech(text: string): string {
  return (text || '')
    .replace(/^[\s…⋯.・、，；]+/, '')
    .replace(/[\s…⋯.・、，；]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}
