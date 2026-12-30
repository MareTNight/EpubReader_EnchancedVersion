import { describe, expect, it } from 'vitest';
import {
  cleanVnLine,
  containsJapanese,
  countVnChars,
  parseIncomingWsPayload,
  parseTextractorCliLine,
  removeRepeatedCharacters,
  removeRepeatedPhrases,
  scoreJapaneseDialogue,
} from '../electron/vn/textCleaner';

describe('Visual Novel Texthooker Parsing & Cleaning Engine', () => {
  it('parses raw UTF-8 text from textractor_websocket (port 6677) and JSON payloads (9001 / Luna / Agent)', () => {
    const raw = parseIncomingWsPayload('「放課後の図書館って、こんなに静かなんだな……」');
    expect(raw).not.toBeNull();
    expect(raw?.text).toBe('「放課後の図書館って、こんなに静かなんだな……」');

    const jsonSentence = parseIncomingWsPayload(
      JSON.stringify({ sentence: '強い雨が降り続いているにもかかわらず、彼は歩いた。', source: 'Agent' })
    );
    expect(jsonSentence?.text).toBe('強い雨が降り続いているにもかかわらず、彼は歩いた。');
    expect(jsonSentence?.sourceTag).toBe('Agent');

    const jsonText = parseIncomingWsPayload(JSON.stringify({ text: 'おはよう、先輩！' }));
    expect(jsonText?.text).toBe('おはよう、先輩！');

    // Heartbeat / empty metadata should be ignored cleanly
    expect(parseIncomingWsPayload(JSON.stringify({ type: 'ping' }))).toBeNull();
    expect(parseIncomingWsPayload('   \0  ')).toBeNull();
  });

  it('parses TextractorCLI UTF-16LE lines and scores Japanese dialogue threads above system/noise threads', () => {
    const frame = parseTextractorCliLine(
      '[4:1A2B:7FF812340000:1234:0:TextOutA:HS0@401000] 「今日のうちにレポートを終えなければならない」'
    );
    expect(frame).not.toBeNull();
    expect(frame?.handle).toBe('4');
    expect(frame?.name).toBe('TextOutA');
    expect(frame?.hookCode).toBe('HS0@401000');
    expect(frame?.isSystem).toBe(false);
    expect(frame?.text).toBe('「今日のうちにレポートを終えなければならない」');

    const consoleFrame = parseTextractorCliLine(
      '[0:0:0:0:0:Console:Console] Textractor: attached to pid 6699'
    );
    expect(consoleFrame?.isSystem).toBe(true);

    const jpScore = scoreJapaneseDialogue('「今日のうちにレポートを終えなければならない。」');
    const pathScore = scoreJapaneseDialogue('C:\\Games\\VisualNovel\\bg\\classroom_01.png');
    const asciiScore = scoreJapaneseDialogue('DEBUG_RENDER_FRAME_OK 0x0041F2');
    expect(jpScore).toBeGreaterThan(80);
    expect(pathScore).toBeLessThan(15);
    expect(asciiScore).toBeLessThan(15);
  });

  it('cleans repeated characters, repeated phrases, custom Regex rules, and consecutive duplicates', () => {
    expect(removeRepeatedCharacters('ここんんににちちはは')).toBe('こんにちは');
    expect(removeRepeatedCharacters('あああいいいううう')).toBe('あいう');
    expect(removeRepeatedPhrases('おはよう。おはよう。')).toBe('おはよう。');
    expect(removeRepeatedPhrases('今日はいい天気ですね。今日はいい天気ですね。')).toBe(
      '今日はいい天気ですね。'
    );

    const cleaned = cleanVnLine(
      '  図書館《としょかん》で本を読む。図書館《としょかん》で本を読む。  ',
      {
        removeRepeatedPhrases: true,
        deduplicateConsecutive: true,
        regexRules: [
          {
            id: 'strip-ruby',
            pattern: '《[^》]+》',
            replacement: '',
            flags: 'g',
            enabled: true,
          },
          {
            id: 'invalid-regex-safe',
            pattern: '([unclosed',
            replacement: '',
            flags: 'g',
            enabled: true,
          },
        ],
      }
    );
    expect(cleaned).toBe('図書館で本を読む。');

    // Consecutive duplicate should return null
    expect(
      cleanVnLine('図書館で本を読む。', { deduplicateConsecutive: true }, '図書館で本を読む。')
    ).toBeNull();

    // Require Japanese filter blocks non-Japanese clipboard copies
    expect(cleanVnLine('https://example.com/copy', { requireJapanese: true })).toBeNull();
    expect(containsJapanese('図書館')).toBe(true);
    expect(countVnChars('「放課後の 図書館」\n')).toBe(9);
  });
});
