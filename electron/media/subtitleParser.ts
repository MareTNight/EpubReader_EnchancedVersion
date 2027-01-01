/**
 * Pure TypeScript Subtitle Parser & Playback Math Engine (asbplayer-grade)
 *
 * Supports:
 * - Automatic encoding detection: UTF-8 (with/without BOM), UTF-16LE/BE, Shift-JIS (CP932)
 * - Formats: .srt (SubRip), .ass / .ssa (SubStation Alpha), .vtt (WebVTT)
 * - ASS override tag stripping, vector drawing ({\p1}) exclusion, style tracking (Sign/OP/ED filter)
 * - O(log N) active cue search with timing offset, 1-click sync offset, Condensed Playback gap jumps,
 *   and multi-line cue merging for sentence mining.
 */

export type SubtitleFormat = 'srt' | 'ass' | 'ssa' | 'vtt';

export interface SubtitleCue {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
  style?: string;
  layer?: number;
}

export interface ParsedSubtitleTrack {
  format: SubtitleFormat;
  fileName: string;
  encoding: string;
  cues: SubtitleCue[];
  styles: string[];
  totalRawLines: number;
}

export interface ActiveCueLookup {
  activeCues: SubtitleCue[];
  primaryIndex: number; // -1 if none active
  prevIndex: number; // last cue that started before current time (-1 if none)
  nextIndex: number; // next cue that starts after current time (-1 if none)
}

export function decodeSubtitleBuffer(input: Uint8Array | Buffer): { text: string; encoding: string } {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length === 0) return { text: '', encoding: 'utf-8' };

  // 1. Explicit BOM checks
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(bytes.subarray(3)),
      encoding: 'utf-8-bom',
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return {
      text: new TextDecoder('utf-16le').decode(bytes.subarray(2)),
      encoding: 'utf-16le',
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return {
      text: new TextDecoder('utf-16be').decode(bytes.subarray(2)),
      encoding: 'utf-16be',
    };
  }

  // 2. Heuristic for BOM-less UTF-16LE (high ratio of NUL bytes on odd positions)
  const sampleLen = Math.min(bytes.length, 512);
  let zeroOdd = 0;
  let zeroEven = 0;
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0x00) {
      if (i % 2 === 1) zeroOdd++;
      else zeroEven++;
    }
  }
  if (sampleLen >= 16 && zeroOdd > sampleLen * 0.2 && zeroEven < sampleLen * 0.05) {
    return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'utf-16le' };
  }
  if (sampleLen >= 16 && zeroEven > sampleLen * 0.2 && zeroOdd < sampleLen * 0.05) {
    return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'utf-16be' };
  }

  // 3. Strict UTF-8 check
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text: utf8, encoding: 'utf-8' };
  } catch {
    // 4. Fallback to Shift-JIS (very common on older Kitsunekko Japanese subs)
    try {
      const sjis = new TextDecoder('shift_jis', { fatal: false }).decode(bytes);
      return { text: sjis, encoding: 'shift_jis' };
    } catch {
      return { text: new TextDecoder('utf-8', { fatal: false }).decode(bytes), encoding: 'utf-8-lossy' };
    }
  }
}

export function parseTimestampMs(raw: string): number {
  const s = raw.trim().replace(',', '.');
  // Supports H:MM:SS.cc, HH:MM:SS.mmm, MM:SS.mmm
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/.exec(s);
  if (!m) return -1;
  const hrs = m[1] ? Number(m[1]) : 0;
  const mins = Number(m[2]);
  const secs = Number(m[3]);
  let fracStr = m[4] || '0';
  if (fracStr.length === 1) fracStr = `${fracStr}00`;
  else if (fracStr.length === 2) fracStr = `${fracStr}0`;
  const ms = Number(fracStr.slice(0, 3));
  return ((hrs * 60 + mins) * 60 + secs) * 1000 + ms;
}

export function formatTimestampDisplay(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(clamped / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function cleanCommonSubtitleText(raw: string): string {
  return raw
    .replace(/<rt[^>]*>[\s\S]*?<\/rt>/gi, '')
    .replace(/<rp[^>]*>[\s\S]*?<\/rp>/gi, '')
    .replace(/<\/?(?:i|b|u|s|font|span|ruby|c|v|lang)[^>]*>/gi, '')
    .replace(/<\d{1,2}:\d{2}:\d{2}(?:\.\d+)?>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\u200B/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .trim();
}

function cleanAssDialogueText(raw: string): string | null {
  // Skip ASS vector drawing commands like {\p1}m 0 0 l 100 100...
  if (/\{[^}]*\\p[1-9]\d*[^}]*\}/i.test(raw)) {
    return null;
  }
  const normalized = raw
    .replace(/\\N/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\h/g, ' ')
    .replace(/\{[^}]*\}/g, '');
  const cleaned = cleanCommonSubtitleText(normalized);
  return cleaned || null;
}

export function detectSubtitleFormat(text: string, fileName = ''): SubtitleFormat {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.ass')) return 'ass';
  if (lower.endsWith('.ssa')) return 'ssa';
  if (lower.endsWith('.vtt')) return 'vtt';
  if (lower.endsWith('.srt')) return 'srt';

  const head = text.slice(0, 1200);
  if (/^WEBVTT\b/i.test(head.trimStart())) return 'vtt';
  if (/\[Script Info\]|\[V4\+?\s*Styles\]|Dialogue:/i.test(head)) return 'ass';
  return 'srt';
}

export function parseSrt(text: string): { cues: SubtitleCue[]; totalRawLines: number } {
  const norm = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = norm.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  let totalRawLines = 0;

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) continue;

    let timeIdx = -1;
    for (let i = 0; i < Math.min(lines.length, 3); i++) {
      if (lines[i].includes('-->')) {
        timeIdx = i;
        break;
      }
    }
    if (timeIdx < 0) continue;
    totalRawLines++;

    const timeMatch =
      /(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}[,.]\d{1,3})/.exec(
        lines[timeIdx]
      );
    if (!timeMatch) continue;
    const startMs = parseTimestampMs(timeMatch[1]);
    const endMs = parseTimestampMs(timeMatch[2]);
    if (startMs < 0 || endMs < 0) continue;

    const body = cleanCommonSubtitleText(lines.slice(timeIdx + 1).join('\n'));
    if (!body) continue;

    cues.push({
      id: 0,
      startMs,
      endMs: Math.max(endMs, startMs + 100),
      text: body,
    });
  }

  return { cues: finalizeCues(cues), totalRawLines };
}

export function parseVtt(text: string): { cues: SubtitleCue[]; totalRawLines: number } {
  const norm = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = norm.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  let totalRawLines = 0;

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)\b/i.test(trimmed)) continue;

    const lines = trimmed.split('\n').map((l) => l.trim());
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx < 0) continue;
    totalRawLines++;

    const timeMatch =
      /((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/.exec(
        lines[timeIdx]
      );
    if (!timeMatch) continue;
    const startMs = parseTimestampMs(timeMatch[1]);
    const endMs = parseTimestampMs(timeMatch[2]);
    if (startMs < 0 || endMs < 0) continue;

    const body = cleanCommonSubtitleText(lines.slice(timeIdx + 1).join('\n'));
    if (!body) continue;

    cues.push({
      id: 0,
      startMs,
      endMs: Math.max(endMs, startMs + 100),
      text: body,
    });
  }

  return { cues: finalizeCues(cues), totalRawLines };
}

export function parseAss(text: string): {
  cues: SubtitleCue[];
  styles: string[];
  totalRawLines: number;
} {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let inEvents = false;
  let formatCols: string[] = [
    'layer',
    'start',
    'end',
    'style',
    'name',
    'marginl',
    'marginr',
    'marginv',
    'effect',
    'text',
  ];

  const cues: SubtitleCue[] = [];
  const styleSet = new Set<string>();
  let totalRawLines = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    if (line.startsWith('[')) {
      inEvents = /^\[Events\]/i.test(line);
      continue;
    }
    if (!inEvents) continue;

    if (/^Format:/i.test(line)) {
      formatCols = line
        .slice(7)
        .split(',')
        .map((c) => c.trim().toLowerCase());
      continue;
    }

    if (!/^Dialogue:/i.test(line)) continue;
    totalRawLines++;

    const payload = line.slice(9).trimStart();
    const textColIdx = formatCols.indexOf('text');
    const colCount = textColIdx >= 0 ? textColIdx : formatCols.length - 1;

    // Split only first `colCount` commas so dialogue text retains all commas
    const parts: string[] = [];
    let cursor = 0;
    for (let i = 0; i < colCount; i++) {
      const nextComma = payload.indexOf(',', cursor);
      if (nextComma < 0) break;
      parts.push(payload.slice(cursor, nextComma).trim());
      cursor = nextComma + 1;
    }
    parts.push(payload.slice(cursor));

    const startIdx = formatCols.indexOf('start');
    const endIdx = formatCols.indexOf('end');
    const styleIdx = formatCols.indexOf('style');
    const layerIdx = formatCols.indexOf('layer');
    const textIdx = textColIdx >= 0 ? textColIdx : parts.length - 1;

    const startMs = startIdx >= 0 && parts[startIdx] ? parseTimestampMs(parts[startIdx]) : -1;
    const endMs = endIdx >= 0 && parts[endIdx] ? parseTimestampMs(parts[endIdx]) : -1;
    if (startMs < 0 || endMs < 0) continue;

    const rawDialogue = parts[textIdx] ?? '';
    const cleaned = cleanAssDialogueText(rawDialogue);
    if (!cleaned) continue;

    const style = styleIdx >= 0 && parts[styleIdx] ? parts[styleIdx] : 'Default';
    const layer = layerIdx >= 0 ? Number(parts[layerIdx]) || 0 : 0;
    styleSet.add(style);

    cues.push({
      id: 0,
      startMs,
      endMs: Math.max(endMs, startMs + 100),
      text: cleaned,
      style,
      layer,
    });
  }

  return {
    cues: finalizeCues(cues),
    styles: Array.from(styleSet).sort(),
    totalRawLines,
  };
}

function finalizeCues(rawCues: SubtitleCue[]): SubtitleCue[] {
  const sorted = [...rawCues].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  // Deduplicate exact identical overlapping dialogue lines (common in ASS border/shadow duplicate layers)
  const deduped: SubtitleCue[] = [];
  for (const cue of sorted) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      Math.abs(prev.startMs - cue.startMs) <= 80 &&
      Math.abs(prev.endMs - cue.endMs) <= 80 &&
      prev.text === cue.text
    ) {
      continue;
    }
    deduped.push({ ...cue, id: deduped.length + 1 });
  }
  return deduped;
}

export function parseSubtitleContent(
  text: string,
  fileName = 'subtitle.srt',
  encoding = 'utf-8'
): ParsedSubtitleTrack {
  const format = detectSubtitleFormat(text, fileName);
  if (format === 'ass' || format === 'ssa') {
    const res = parseAss(text);
    return {
      format,
      fileName,
      encoding,
      cues: res.cues,
      styles: res.styles,
      totalRawLines: res.totalRawLines,
    };
  }
  if (format === 'vtt') {
    const res = parseVtt(text);
    return {
      format,
      fileName,
      encoding,
      cues: res.cues,
      styles: [],
      totalRawLines: res.totalRawLines,
    };
  }
  const res = parseSrt(text);
  return {
    format: 'srt',
    fileName,
    encoding,
    cues: res.cues,
    styles: [],
    totalRawLines: res.totalRawLines,
  };
}

export function parseSubtitleBuffer(
  buffer: Uint8Array | Buffer,
  fileName = 'subtitle.srt'
): ParsedSubtitleTrack {
  const { text, encoding } = decodeSubtitleBuffer(buffer);
  return parseSubtitleContent(text, fileName, encoding);
}

/**
 * Filter out non-dialogue ASS styles such as Signs / OP / ED / Karaoke when requested.
 */
export function isLikelyNonDialogueStyle(styleName: string): boolean {
  const s = (styleName || '').toLowerCase();
  return /\b(sign|signs|op|ed|opening|ending|karaoke|romaji|lyric|lyrics|title|caption|note|credit|credits|typeset|ts)\b/.test(
    s
  );
}

export function filterCuesByExcludedStyles(
  cues: SubtitleCue[],
  excludedStyles: ReadonlySet<string>
): SubtitleCue[] {
  if (!excludedStyles || excludedStyles.size === 0) return cues;
  return cues.filter((c) => !c.style || !excludedStyles.has(c.style));
}

/**
 * Find active subtitle cue(s) at `videoTimeMs` given user `offsetMs`.
 * Sign convention (identical to asbplayer):
 *   effectiveStart = cue.startMs + offsetMs
 *   effectiveEnd   = cue.endMs + offsetMs
 * Positive offsetMs delays subtitles (they appear later in the video).
 */
export function findActiveCues(
  cues: SubtitleCue[],
  videoTimeMs: number,
  offsetMs = 0
): ActiveCueLookup {
  const n = cues.length;
  if (n === 0) {
    return { activeCues: [], primaryIndex: -1, prevIndex: -1, nextIndex: -1 };
  }

  const subTimeMs = videoTimeMs - offsetMs;

  // Binary search for the last cue with startMs <= subTimeMs
  let lo = 0;
  let hi = n - 1;
  let lastStarted = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].startMs <= subTimeMs) {
      lastStarted = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const activeIndices: number[] = [];
  // Scan backwards from lastStarted within a reasonable overlap window (up to 30 cues or 45s)
  for (let i = lastStarted; i >= 0 && lastStarted - i < 30; i--) {
    const c = cues[i];
    if (c.startMs <= subTimeMs && subTimeMs <= c.endMs) {
      activeIndices.push(i);
    } else if (subTimeMs - c.startMs > 45_000) {
      break;
    }
  }
  activeIndices.reverse();

  const primaryIndex = activeIndices.length > 0 ? activeIndices[activeIndices.length - 1] : -1;
  const activeCues = activeIndices.map((idx) => cues[idx]);

  const prevIndex =
    primaryIndex > 0 ? primaryIndex - 1 : primaryIndex === -1 ? lastStarted : -1;
  const nextIndex =
    primaryIndex >= 0
      ? primaryIndex + 1 < n
        ? primaryIndex + 1
        : -1
      : lastStarted + 1 < n
        ? lastStarted + 1
        : -1;

  return {
    activeCues,
    primaryIndex,
    prevIndex,
    nextIndex,
  };
}

/**
 * 1-click sync: returns the offsetMs that aligns `cueStartMs` to `currentVideoMs`.
 */
export function computeOffsetForCue(cueStartMs: number, currentVideoMs: number): number {
  return Math.round(currentVideoMs - cueStartMs);
}

/**
 * Condensed Playback Mode:
 * If `videoTimeMs` is currently in a silent gap between cues longer than `minGapMs`,
 * returns the target video timestamp (in ms) right before the next subtitle cue.
 */
export function findNextCondensedJump(
  cues: SubtitleCue[],
  videoTimeMs: number,
  offsetMs = 0,
  minGapMs = 1500,
  leadInMs = 280
): number | null {
  if (cues.length === 0) return null;
  const lookup = findActiveCues(cues, videoTimeMs, offsetMs);
  if (lookup.activeCues.length > 0) return null;
  if (lookup.nextIndex < 0) return null;

  const nextCue = cues[lookup.nextIndex];
  const nextEffectiveStartMs = nextCue.startMs + offsetMs;
  const gapMs = nextEffectiveStartMs - videoTimeMs;

  if (gapMs > minGapMs) {
    const targetMs = Math.max(0, nextEffectiveStartMs - leadInMs);
    // Avoid infinite micro-jump loops if already within leadInMs
    if (targetMs > videoTimeMs + 350) {
      return targetMs;
    }
  }
  return null;
}

/**
 * Merge a contiguous slice of cues (inclusive [startIndex, endIndex]) into a single
 * mining sentence + effective video time range (already shifted by offsetMs).
 */
export function mergeCueRange(
  cues: SubtitleCue[],
  startIndex: number,
  endIndex: number,
  offsetMs = 0
): { text: string; startVideoMs: number; endVideoMs: number; startIndex: number; endIndex: number } | null {
  if (cues.length === 0) return null;
  const s = Math.max(0, Math.min(startIndex, cues.length - 1));
  const e = Math.max(s, Math.min(endIndex, cues.length - 1));
  const slice = cues.slice(s, e + 1);
  if (slice.length === 0) return null;

  const text = slice.map((c) => c.text).join('\n');
  const startVideoMs = Math.max(0, slice[0].startMs + offsetMs);
  const endVideoMs = Math.max(startVideoMs + 250, slice[slice.length - 1].endMs + offsetMs);
  return {
    text,
    startVideoMs,
    endVideoMs,
    startIndex: s,
    endIndex: e,
  };
}

export interface PlayerRectBox {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

export interface OverlayPositionStyle {
  visible: boolean;
  leftPx: number;
  widthPx: number;
  bottomPx: number;
}

/**
 * Normalize a streaming URL into an episode/page identity key so switching anime or episodes
 * (e.g. `/watch/madoka/ep-1` -> `/watch/black-clover/ep-1`, or switching sites) automatically
 * detects a new episode, while changing server query/hash on the SAME episode keeps subtitles.
 */
export function getEpisodeRouteKey(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    const cleanPath = u.pathname.replace(/\/+$/, '') || '/';
    // On YouTube, video identity lives in `?v=<id>`
    if ((host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') && cleanPath === '/watch') {
      const vid = u.searchParams.get('v') || '';
      return `${u.origin}/watch?v=${vid}`;
    }
    return `${u.origin}${cleanPath}`;
  } catch {
    return trimmed;
  }
}

/**
 * Compute exact Subtitle Overlay coordinates anchored INSIDE the actual video player rectangle
 * (preventing subtitles from drifting below the video onto site buttons or showing on non-video pages).
 */
export function computeOverlayBoxFromPlayerRect(opts: {
  hasVideo: boolean;
  sourceMode: 'web' | 'local';
  cinemaMode: boolean;
  stageWidth: number;
  stageHeight: number;
  playerRect?: PlayerRectBox | null;
  subBottomPct: number;
}): OverlayPositionStyle {
  const { hasVideo, sourceMode, cinemaMode, stageWidth, stageHeight, playerRect, subBottomPct } = opts;

  if (!hasVideo || stageWidth < 160 || stageHeight < 100) {
    return { visible: false, leftPx: 0, widthPx: 0, bottomPx: 0 };
  }

  // Cinema mode or local <video> fills the stage cleanly
  if (cinemaMode || sourceMode === 'local') {
    const marginX = Math.round(stageWidth * 0.04);
    const bottomPx = Math.max(58, Math.round((stageHeight * subBottomPct) / 100));
    return {
      visible: true,
      leftPx: marginX,
      widthPx: Math.max(160, stageWidth - marginX * 2),
      bottomPx: Math.min(bottomPx, Math.max(58, stageHeight - 80)),
    };
  }

  // Web mode: anchor inside tracked player bounds; if a video is playing on an exotic site whose
  // iframe rect wasn't detected yet (`playerRect == null`), fall back cleanly to bottom-center stage.
  if (playerRect == null) {
    const marginX = Math.round(stageWidth * 0.05);
    const bottomPx = Math.max(58, Math.round((stageHeight * subBottomPct) / 100));
    return {
      visible: true,
      leftPx: marginX,
      widthPx: Math.max(160, stageWidth - marginX * 2),
      bottomPx: Math.min(bottomPx, Math.max(58, stageHeight - 80)),
    };
  }
  if (!playerRect.visible || playerRect.width < 140 || playerRect.height < 90) {
    return { visible: false, leftPx: 0, widthPx: 0, bottomPx: 0 };
  }

  const visLeft = Math.max(0, playerRect.x);
  const visRight = Math.min(stageWidth, playerRect.x + playerRect.width);
  const visTop = Math.max(0, playerRect.y);
  const visBottom = Math.min(stageHeight, playerRect.y + playerRect.height);
  const visW = visRight - visLeft;
  const visH = visBottom - visTop;

  if (visW < 140 || visH < 90) {
    return { visible: false, leftPx: 0, widthPx: 0, bottomPx: 0 };
  }

  // Keep subtitles at least 54px above the video player's bottom bar (never covering controls or falling below video!)
  const desiredInnerBottom = Math.round((visH * subBottomPct) / 100);
  const clampedInnerBottom = Math.max(54, Math.min(Math.round(visH * 0.42), desiredInnerBottom));
  const bottomPx = Math.max(12, Math.round(stageHeight - visBottom + clampedInnerBottom));
  const padX = Math.min(18, Math.round(visW * 0.03));

  return {
    visible: true,
    leftPx: Math.round(visLeft + padX),
    widthPx: Math.round(Math.max(140, visW - padX * 2)),
    bottomPx,
  };
}

