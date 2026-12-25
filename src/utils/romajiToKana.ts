/**
 * Instant Romaji -> Hiragana live converter for Japanese Arcade Mini-Games
 * (so players can type readings like "shokuinshitsu" -> "しょくいんしつ"
 * directly on any keyboard without switching Windows IME!).
 */

const ROMAJI_TABLE: Record<string, string> = {
  // 3-char combos
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
  gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  sha: 'しゃ', shu: 'しゅ', sho: 'しょ', shi: 'し',
  sya: 'しゃ', syu: 'しゅ', syo: 'しょ',
  ja: 'じゃ', ju: 'じゅ', jo: 'じょ',
  jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ',
  zya: 'じゃ', zyu: 'じゅ', zyo: 'じょ',
  cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', chi: 'ち',
  tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ', tsu: 'つ',
  dya: 'ぢゃ', dyu: 'ぢゅ', dyo: 'ぢょ',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
  hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
  pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
  rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
  xtu: 'っ', ltu: 'っ', xtsu: 'っ', ltsu: 'っ',
  xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ',
  lya: 'ゃ', lyu: 'ゅ', lyo: 'ょ',
  // 2-char combos
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  sa: 'さ', si: 'し', su: 'す', se: 'せ', so: 'そ',
  za: 'ざ', zi: 'じ', ji: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  ta: 'た', ti: 'ち', tu: 'つ', te: 'て', to: 'と',
  da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', hu: 'ふ', fu: 'ふ', he: 'へ', ho: 'ほ',
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  la: 'ら', li: 'り', lu: 'る', le: 'れ', lo: 'ろ',
  wa: 'わ', wi: 'ゐ', we: 'ゑ', wo: 'を',
  fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ',
  va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ',
  xa: 'ぁ', xi: 'ぃ', xu: 'ぅ', xe: 'ぇ', xo: 'ぉ',
  nn: 'ん', "n'": 'ん',
  // 1-char vowels & punctuation
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  '-': 'ー',
};

const DOUBLE_CONSONANTS = new Set([
  'k', 'g', 's', 'z', 't', 'd', 'h', 'f', 'b', 'p', 'm', 'y', 'r', 'w', 'c', 'j', 'v',
]);

const VOWELS_OR_Y = new Set(['a', 'i', 'u', 'e', 'o', 'y', 'n', "'"]);

/**
 * Converts Romaji input into Hiragana in real time.
 * Keeps incomplete trailing consonants intact while typing so users can keep typing smoothly.
 * Set `finalize = true` when checking final submitted answers (turns trailing 'n' into 'ん').
 */
export function romajiToHiragana(input: string, finalize = false): string {
  const s = (input || '').toLowerCase();
  let out = '';
  let i = 0;

  while (i < s.length) {
    const ch = s[i];
    // Preserve existing Japanese kana/kanji/spaces
    if (!/[a-z'\-]/.test(ch)) {
      out += ch;
      i++;
      continue;
    }

    // Sokuon (double consonant like kk, tt, ss, pp, cc -> っ)
    if (
      i + 1 < s.length &&
      DOUBLE_CONSONANTS.has(ch) &&
      s[i + 1] === ch &&
      ch !== 'n'
    ) {
      out += 'っ';
      i++;
      continue;
    }
    // Special "tch" (e.g. "matcha" -> まっちゃ)
    if (s.slice(i, i + 3) === 'tch') {
      out += 'っ';
      i++;
      continue;
    }

    // 4-char special (xtsu / ltsu)
    if (i + 4 <= s.length && ROMAJI_TABLE[s.slice(i, i + 4)]) {
      out += ROMAJI_TABLE[s.slice(i, i + 4)];
      i += 4;
      continue;
    }

    // 3-char match
    if (i + 3 <= s.length && ROMAJI_TABLE[s.slice(i, i + 3)]) {
      out += ROMAJI_TABLE[s.slice(i, i + 3)];
      i += 3;
      continue;
    }

    // 2-char match
    if (i + 2 <= s.length && ROMAJI_TABLE[s.slice(i, i + 2)]) {
      out += ROMAJI_TABLE[s.slice(i, i + 2)];
      i += 2;
      continue;
    }

    // Standalone 'n' before non-vowel consonant -> ん
    if (ch === 'n') {
      const next = s[i + 1];
      if (!next) {
        out += finalize ? 'ん' : 'n';
        i++;
        continue;
      }
      if (!VOWELS_OR_Y.has(next)) {
        out += 'ん';
        i++;
        continue;
      }
    }

    // 1-char match (a, i, u, e, o, -)
    if (ROMAJI_TABLE[ch]) {
      out += ROMAJI_TABLE[ch];
      i++;
      continue;
    }

    // Unfinished Latin prefix while typing (e.g. 'k', 'sh', 'ts')
    out += ch;
    i++;
  }

  return out;
}

export function katakanaToHiragana(str: string): string {
  return (str || '').replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

export function normalizeReadingAnswer(input: string): string {
  const converted = romajiToHiragana(input.trim(), true);
  return katakanaToHiragana(converted).replace(/\s+/g, '');
}
