/**
 * Pure Visual Novel Texthooker Parsing & Cleaning Engine
 *
 * Supports:
 * - Raw UTF-8 WebSocket frames from `textractor_websocket` (ws://localhost:6677)
 * - JSON WebSocket frames from LunaTranslator, Agent, TextractorSender (9001), GameSentenceMiner, OCR
 * - UTF-16LE pipe output from `TextractorCLI.exe` (`[Handle:PID:Addr:Ctx:Ctx2:Name:HookCode] Text`)
 * - Text cleaning filters: repeated characters, repeated phrases, dedup, custom Regex replacers
 * - Japanese dialogue scoring for auto-ranking real VN dialogue threads over system noise
 */

export interface VnRegexRule {
  id: string;
  label?: string;
  pattern: string;
  replacement: string;
  flags?: string;
  enabled: boolean;
}

export interface VnCleanerOptions {
  removeRepeatedChars: boolean;
  removeRepeatedPhrases: boolean;
  deduplicateConsecutive: boolean;
  requireJapanese: boolean;
  stripWhitespace: boolean;
  regexRules: VnRegexRule[];
}

export const DEFAULT_VN_CLEANER_OPTIONS: VnCleanerOptions = {
  removeRepeatedChars: false,
  removeRepeatedPhrases: true,
  deduplicateConsecutive: true,
  requireJapanese: false,
  stripWhitespace: false,
  regexRules: [],
};

export interface ParsedWsMessage {
  text: string;
  sourceTag?: string;
}

export interface ParsedCliFrame {
  handle: string;
  pid: number;
  addr: string;
  ctx: string;
  ctx2: string;
  name: string;
  hookCode: string;
  threadKey: string;
  text: string;
  isSystem: boolean;
}

const JP_CHAR_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF]/;
const JP_CHAR_GLOBAL_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF]/g;
const JP_PUNCT_GLOBAL_RE = /[。、！？「」『』（）…―ー・〜～]/g;
const NOISE_PATH_RE = /(?:[A-Za-z]:\\|https?:\/\/|\.dll\b|\.exe\b|\.png\b|\.ogg\b|\.wav\b|0x[0-9a-f]{4,})/i;

/**
 * Counts meaningful non-whitespace characters (matches `texthooker-ui` / exSTATic char stats).
 */
export function countVnChars(text: string): number {
  if (!text) return 0;
  return text.replace(/[\s\u3000\u200B-\u200D\uFEFF]/g, '').length;
}

export function containsJapanese(text: string): boolean {
  return JP_CHAR_RE.test(text);
}

/**
 * Parses incoming WebSocket payloads from:
 * - `kuroahna/textractor_websocket` (port 6677): raw UTF-8 text string
 * - `TextractorSender` (port 9001) / LunaTranslator / Agent / GameSentenceMiner / OCR: JSON objects
 */
export function parseIncomingWsPayload(raw: string): ParsedWsMessage | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.replace(/\0/g, '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const candidates = [
        obj.sentence,
        obj.text,
        obj.content,
        obj.line,
        obj.message,
        obj.data,
      ];
      for (const c of candidates) {
        if (typeof c === 'string' && c.trim()) {
          const sourceTag =
            typeof obj.source === 'string'
              ? obj.source
              : typeof obj.name === 'string'
                ? obj.name
                : typeof obj.process === 'string'
                  ? obj.process
                  : undefined;
          return { text: c, sourceTag };
        }
      }
      // Some wrappers send { type: "ping" } or metadata without text
      return null;
    } catch {
      // Not valid JSON (e.g. dialogue literally wrapped in braces) -> treat as raw text
    }
  }

  return { text: raw };
}

const CLI_LINE_RE =
  /^\[([^:\]]+):([^:\]]+):([^:\]]+):([^:\]]+):([^:\]]+):([^:\]]+)(?::([^\]]*))?\]\s?(.*)$/;

/**
 * Parses a single decoded line emitted by `TextractorCLI.exe`.
 * Format: `[Handle:ProcessId:Address:Context:Context2:Name(:HookCode)] Text`
 */
export function parseTextractorCliLine(line: string): ParsedCliFrame | null {
  const cleaned = line.replace(/\r$/, '').replace(/^\uFEFF/, '');
  if (!cleaned) return null;
  const m = CLI_LINE_RE.exec(cleaned);
  if (!m) return null;

  const handle = m[1].trim();
  const pid = Number.parseInt(m[2].trim(), 16) || Number.parseInt(m[2].trim(), 10) || 0;
  const addr = m[3].trim();
  const ctx = m[4].trim();
  const ctx2 = m[5].trim();
  const name = m[6].trim();
  const hookCode = (m[7] || '').trim();
  const text = m[8] || '';

  const lowerName = name.toLowerCase();
  const isSystem =
    handle === '0' ||
    lowerName === 'console' ||
    lowerName === 'clipboard' ||
    lowerName === 'usage';

  const threadKey = `${addr}:${ctx}:${ctx2}:${name}`;

  return {
    handle,
    pid,
    addr,
    ctx,
    ctx2,
    name,
    hookCode,
    threadKey,
    text,
    isSystem,
  };
}

/**
 * Scores a thread's latest text from 0..100 so real Japanese VN dialogue bubbles
 * to the top of the Thread Picker over engine logs / window titles / garbage hooks.
 */
export function scoreJapaneseDialogue(text: string): number {
  const t = text.trim();
  if (!t) return 0;
  if (NOISE_PATH_RE.test(t)) return 4;

  const jpMatches = t.match(JP_CHAR_GLOBAL_RE);
  const jpCount = jpMatches ? jpMatches.length : 0;
  if (jpCount === 0) return 2;

  const punctMatches = t.match(JP_PUNCT_GLOBAL_RE);
  const punctCount = punctMatches ? punctMatches.length : 0;
  const nonWsLen = Math.max(1, countVnChars(t));
  const jpRatio = (jpCount + punctCount) / nonWsLen;

  let score = jpRatio * 68;
  // Sweet spot length for VN dialogue lines (4..180 chars)
  if (nonWsLen >= 4 && nonWsLen <= 180) score += 18;
  else if (nonWsLen >= 2) score += 8;

  // Natural dialogue markers (speech quotes, sentence endings)
  if (/[「」『』。！？…]$/.test(t) || /^[「『]/.test(t)) {
    score += 14;
  }

  // Penalize high replacement-char mojibake
  const badChars = (t.match(/[\uFFFD\u0000-\u0008\u000E-\u001F]/g) || []).length;
  if (badChars > 0) score -= Math.min(50, badChars * 15);

  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Collapses uniform repeated characters emitted by buggy VN engines
 * (e.g. "ここんんににちちはは" -> "こんにちは", "あああいいいううう" -> "あいう").
 */
export function removeRepeatedCharacters(text: string): string {
  if (text.length < 4) return text;
  const chars = Array.from(text);

  // Measure run lengths of consecutive identical characters
  const runs: Array<{ ch: string; len: number }> = [];
  for (const ch of chars) {
    const last = runs[runs.length - 1];
    if (last && last.ch === ch) last.len++;
    else runs.push({ ch, len: 1 });
  }

  // Detect uniform engine duplication factor k (2, 3, or 4)
  for (const k of [2, 3, 4]) {
    if (runs.length < 3) break;
    const divisibleRuns = runs.filter((r) => r.len % k === 0).length;
    if (divisibleRuns / runs.length >= 0.8) {
      return runs
        .map((r) => r.ch.repeat(Math.max(1, Math.round(r.len / k))))
        .join('');
    }
  }

  // Fallback: collapse 4+ consecutive identical characters (except ellipsis/dashes)
  return text.replace(/([^…―ー・。\.!\?])\1{3,}/g, '$1');
}

/**
 * Removes duplicated phrases/sentences that some VN hooks emit twice in one frame
 * (e.g. "おはよう。おはよう。" -> "おはよう。", "今日は暑いですね今日は暑いですね" -> "今日は暑いですね").
 */
export function removeRepeatedPhrases(text: string): string {
  if (text.length < 6) return text;
  let out = text;

  // 1. Exact whole-string duplication (2x or 3x)
  for (const rep of [3, 2]) {
    if (out.length % rep === 0) {
      const segLen = out.length / rep;
      if (segLen >= 3) {
        const seg = out.slice(0, segLen);
        if (seg.repeat(rep) === out) {
          out = seg;
          break;
        }
      }
    }
  }

  // 2. Repeated prefix/substring chunk of length >= 4 appearing back-to-back
  out = out.replace(/(.{4,120}?)\1+/gs, '$1');

  return out;
}

/**
 * Runs the full VN text cleaning pipeline on a raw incoming dialogue string.
 * Returns `null` if the line should be skipped (empty, filtered, or consecutive duplicate).
 */
export function cleanVnLine(
  raw: string,
  opts: Partial<VnCleanerOptions> = {},
  prevCleaned?: string
): string | null {
  const cfg: VnCleanerOptions = {
    ...DEFAULT_VN_CLEANER_OPTIONS,
    ...opts,
  };

  if (!raw || typeof raw !== 'string') return null;

  // Strip null bytes, C0 control chars (preserve \n), zero-width BOMs
  let text = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
    .trim();

  if (!text) return null;

  // Apply custom Regex filters first (so engine markup like [ruby text="..."] can be cleaned before dedup)
  if (Array.isArray(cfg.regexRules) && cfg.regexRules.length > 0) {
    for (const rule of cfg.regexRules) {
      if (!rule.enabled || !rule.pattern) continue;
      try {
        const re = new RegExp(rule.pattern, rule.flags ?? 'g');
        text = text.replace(re, rule.replacement ?? '');
      } catch {
        // Ignore malformed user regex cleanly
      }
    }
    text = text.trim();
    if (!text) return null;
  }

  if (cfg.removeRepeatedChars) {
    text = removeRepeatedCharacters(text);
  }

  if (cfg.removeRepeatedPhrases) {
    text = removeRepeatedPhrases(text);
  }

  if (cfg.stripWhitespace) {
    text = text.replace(/[ \t\u3000]+/g, '');
  } else {
    text = text.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n');
  }

  text = text.trim();
  if (!text) return null;

  if (cfg.requireJapanese && !containsJapanese(text)) {
    return null;
  }

  if (cfg.deduplicateConsecutive && prevCleaned && text === prevCleaned.trim()) {
    return null;
  }

  return text;
}
