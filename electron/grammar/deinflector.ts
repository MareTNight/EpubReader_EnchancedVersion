/**
 * Japanese Grammar Deinflector & Colloquial Contraction Normalizer
 *
 * Maps conjugated, polite, past, negative, and colloquial spoken Japanese
 * grammar endings back to canonical dictionary forms present in
 * Bee's Ultimate Grammar Dictionary while keeping exact sentence offsets.
 */

export interface KuromojiToken {
  word_id: number;
  word_type: string;
  word_position: number;
  surface_form: string;
  pos: string;
  pos_detail_1: string;
  pos_detail_2: string;
  pos_detail_3: string;
  conjugated_type: string;
  conjugated_form: string;
  basic_form: string;
  reading?: string;
  pronunciation?: string;
}

export interface ColloquialRule {
  /** Regex matching the colloquial surface form at a token boundary */
  regex: RegExp;
  /** Canonical dictionary grammar patterns to try in priority order */
  canonicalTargets: string[];
  /** Human-readable canonical label */
  label: string;
  /** Require previous token to be a verb/adj stem or ren'youkei */
  requiresPredicateBefore?: boolean;
}

export const COLLOQUIAL_RULES: ColloquialRule[] = [
  // 〜てしまう contractions (ちゃう / ちゃった / ちゃって / ちゃえば / ちゃおう / ちゃいます / ちまう)
  {
    regex: /^(?:ちゃっ(?:た|て|たら|たり)|ちゃ(?:う|わ(?:ない|なかった|ず|れる)|い(?:ます|ました|ません|ませんでした)|え(?:ば|る|ない)|おう|おっか)|ちまっ(?:た|て)|ちまう)/,
    canonicalTargets: ['てしまう', 'ちゃう'],
    label: 'てしまう',
    requiresPredicateBefore: true,
  },
  // 〜でしまう contractions (じゃう / じゃった / じゃって)
  {
    regex: /^(?:じゃっ(?:た|て|たら|たり)|じゃ(?:う|わ(?:ない|なかった)|い(?:ます|ました|ません)|え(?:ば|る)|おう)|じまっ(?:た|て)|じまう)/,
    canonicalTargets: ['てしまう', 'でしまう', 'じゃう'],
    label: 'てしまう',
    requiresPredicateBefore: true,
  },
  // 〜なければならない contractions (なきゃ / なくちゃ / なきゃいけない / なくちゃいけない / ねばならない)
  {
    regex: /^(?:なきゃ(?:いけない|ならない|だめ|ダメ)?|なくちゃ(?:いけない|ならない|だめ|ダメ)?|ねばならない|ねばならぬ)/,
    canonicalTargets: ['なければならない', 'なきゃ', 'なくちゃ'],
    label: 'なければならない',
    requiresPredicateBefore: true,
  },
  // 〜ておく contractions (とく / といた / といて / ときます / どく / どいた / どいて)
  {
    regex: /^(?:とい(?:た|て|たら)|とく|とき(?:ます|ました|ません)|とけ(?:ば)?|とこう|どい(?:た|て|たら)|どく|どき(?:ます|ました))/,
    canonicalTargets: ['ておく', 'とく'],
    label: 'ておく',
    requiresPredicateBefore: true,
  },
  // 〜ている contractions (てる / てた / てて / てます / てました / てない / てなかった)
  {
    regex: /^(?:て(?:る|た|て|ます|ました|ません|ませんでした|ない|なかった|れば|たら)|で(?:る|た|て|ます|ました|ません|ない|なかった))/,
    canonicalTargets: ['ている', 'てる'],
    label: 'ている',
    requiresPredicateBefore: true,
  },
  // 〜ていく contractions (てく / てった / てきます)
  {
    regex: /^(?:てく|てっ(?:た|て)|てき(?:ます|ました|ません))/,
    canonicalTargets: ['ていく', 'てく'],
    label: 'ていく',
    requiresPredicateBefore: true,
  },
  // 〜てあげる / 〜てくる / 〜てみる common conjugated tails handled by tail lemmatizer too,
  // plus 〜んじゃないか / じゃないか
  {
    regex: /^(?:んじゃない(?:か|かな|でしょうか|ですか)|じゃない(?:か|かな|ですか|でしょうか)|じゃん)/,
    canonicalTargets: ['ではないか', 'じゃないか'],
    label: 'ではないか',
    requiresPredicateBefore: false,
  },
  // 〜のだ / 〜んだ / 〜んです
  {
    regex: /^(?:んだ(?:よ|ね|よね|けど|けれど|けれども|から|ろう|った)?|んです(?:が|けど|よ|ね|か)?|んでした|んだろう)/,
    canonicalTargets: ['のだ', 'んだ', 'のです'],
    label: 'のだ',
    requiresPredicateBefore: true,
  },
];

/**
 * Generates candidate dictionary-form strings for a slice of Kuromoji tokens [start..end].
 * Example:
 *  - [わけ, に, は, いか, なかっ, た] -> "わけにはいかない"
 *  - [ざる, を, 得, なかっ, た] -> "ざるを得ない", "ざるをえない"
 *  - [こと, が, でき, た] -> "ことができる"
 *  - [て, しまっ, た] -> "てしまう"
 *  - [よう, に, し, よう] -> "ようにする"
 *  - [て, は, いけ, ませ, ん] -> "てはいけない"
 */
export function generateNormalizedForms(tokens: KuromojiToken[]): string[] {
  if (tokens.length === 0) return [];

  const candidates = new Set<string>();
  const surface = tokens.map((t) => t.surface_form).join('');
  candidates.add(surface);

  const last = tokens[tokens.length - 1];
  const prev = tokens.length >= 2 ? tokens[tokens.length - 2] : null;
  const prev2 = tokens.length >= 3 ? tokens[tokens.length - 3] : null;

  const prefixBefore = (countFromEnd: number) =>
    tokens
      .slice(0, tokens.length - countFromEnd)
      .map((t) => t.surface_form)
      .join('');

  const basicOf = (t: KuromojiToken) => (t.basic_form && t.basic_form !== '*' ? t.basic_form : t.surface_form);

  // 1. Replace just the last token with its basic_form (e.g. しまった->しまう, でき->できる, し->する, 違っ->違う)
  if (last.basic_form && last.basic_form !== '*' && last.basic_form !== last.surface_form) {
    candidates.add(prefixBefore(1) + last.basic_form);
  }

  // 2. Trailing た/だ/て/う/よう/ば/なら/ます/ました/ません/ませんでした/ない/なかった/ず/ぬ/そうだ/らしい
  // Case A: [..., V/Adj, た/だ/て/う/よう/ば] -> prefix + basic(prev)
  // e.g. [て, しまっ, た] -> てしまう; [こと, が, でき, た] -> ことができる; [よう, に, し, よう] -> ようにする
  if (
    prev &&
    (last.surface_form === 'た' ||
      last.surface_form === 'だ' ||
      last.surface_form === 'て' ||
      last.surface_form === 'で' ||
      last.surface_form === 'う' ||
      last.surface_form === 'よう' ||
      last.surface_form === 'ば' ||
      last.surface_form === 'たら' ||
      last.surface_form === 'たり' ||
      last.surface_form === 'ます' ||
      last.surface_form === 'まし' ||
      last.surface_form === 'ません' ||
      last.basic_form === 'ます')
  ) {
    const prevBasic = basicOf(prev);
    candidates.add(prefixBefore(2) + prevBasic);
  }

  // Case B: [..., V-mizen, なかっ, た] -> prefix + prev.surface + ない (e.g. いか + なかっ + た -> いかない, 得 + なかっ + た -> 得ない)
  if (
    prev &&
    (last.surface_form === 'た' || last.surface_form === 'たら' || last.surface_form === 'て') &&
    (prev.basic_form === 'ない' || prev.surface_form === 'なかっ' || prev.surface_form === 'なく')
  ) {
    candidates.add(prefixBefore(2) + 'ない');
    // Also convert いか+ない -> いく (just in case grammar headword is positive form)
    if (prev2 && prev2.basic_form && prev2.basic_form !== '*') {
      candidates.add(prefixBefore(3) + prev2.basic_form);
    }
  }

  // Case C: [..., V-renyou, まし, た] or [..., V-renyou, ませ, ん] -> prefix + basic(prev2) (or + ない for ません)
  if (
    prev2 &&
    prev &&
    (prev.basic_form === 'ます' || prev.surface_form === 'まし' || prev.surface_form === 'ませ') &&
    (last.surface_form === 'た' || last.surface_form === 'ん' || last.surface_form === 'て' || last.surface_form === 'たら')
  ) {
    const stemBasic = basicOf(prev2);
    candidates.add(prefixBefore(3) + stemBasic);
    if (last.surface_form === 'ん') {
      // e.g. いけません -> いけない, なりません -> ならない, できません -> できない
      if (prev2.surface_form === 'いけ') candidates.add(prefixBefore(3) + 'いけない');
      else if (prev2.surface_form === 'なり') candidates.add(prefixBefore(3) + 'ならない');
      else if (prev2.surface_form === 'でき') candidates.add(prefixBefore(3) + 'できない');
      else if (prev2.surface_form === 'あり') candidates.add(prefixBefore(3) + 'ない');
      else if (prev2.surface_form === 'しれ') candidates.add(prefixBefore(3) + 'しれない');
      else if (prev2.surface_form === '知れ') candidates.add(prefixBefore(3) + '知れない');
      else if (prev2.surface_form === 'ちがい' || prev2.surface_form === '違い') {
        candidates.add(prefixBefore(3) + '違いない');
        candidates.add(prefixBefore(3) + 'ちがいない');
      }
    }
  }

  // Case D: [..., わけ, に, は, いか, ない/なかった] or polite [..., わけ, に, は, いき, ませ, ん]
  if (tokens.length >= 4 && prev && last.surface_form === 'た' && prev.surface_form === 'でし') {
    // でした -> だ / です
    candidates.add(prefixBefore(2) + 'だ');
    candidates.add(prefixBefore(2) + 'です');
  }
  if (last.surface_form === 'です') {
    candidates.add(prefixBefore(1) + 'だ');
  }
  if (last.surface_form === 'だっ' || (prev && prev.surface_form === 'だっ' && last.surface_form === 'た')) {
    const drop = last.surface_form === 'た' ? 2 : 1;
    candidates.add(prefixBefore(drop) + 'だ');
  }
  if (last.surface_form === 'でし' && prev) {
    candidates.add(prefixBefore(1) + 'だ');
  }

  // Case E: Negative conjunctive [..., なけれ, ば] -> already surface, also check [..., なく, て, は]
  // Case F: Starting with で instead of て for te-form grammar patterns (e.g. でしまう->てしまう, でいる->ている, でみる->てみる, ではいけない->てはいけない, でも->ても, でから->てから)
  const snapshot = Array.from(candidates);
  for (const form of snapshot) {
    if (form.startsWith('で') && form.length >= 2) {
      candidates.add('て' + form.slice(1));
    }
  }

  // Case G: Katakana/Hiragana reading normalization for common kanji grammar words
  // e.g. ざるを得ない -> ざるをえない, に違いない -> にちがいない, 訳にはいかない -> わけにはいかない
  const kanjiToKanaPairs: Array<[string, string]> = [
    ['得ない', 'えない'],
    ['違いない', 'ちがいない'],
    ['訳には', 'わけには'],
    ['訳では', 'わけでは'],
    ['訳が', 'わけが'],
    ['訳だ', 'わけだ'],
    ['事ができる', 'ことができる'],
    ['事ができない', 'ことができない'],
    ['事がある', 'ことがある'],
    ['事にする', 'ことにする'],
    ['事になる', 'ことになる'],
    ['様に', 'ように'],
    ['様な', 'ような'],
    ['途端', 'とたん'],
    ['限り', 'かぎり'],
    ['限る', 'かぎる'],
    ['度に', 'たびに'],
    ['為', 'ため'],
    ['内', 'うち'],
    ['所', 'ところ'],
    ['筈', 'はず'],
    ['上', 'うえ'],
    ['際', 'さい'],
    ['通り', 'とおり'],
    ['代わり', 'かわり'],
    ['関らず', 'かかわらず'],
    ['関わらず', 'かかわらず'],
    ['拘らず', 'かかわらず'],
    ['従い', 'したがい'],
    ['従って', 'したがって'],
    ['対して', 'たいして'],
    ['対する', 'たいする'],
    ['関して', 'かんして'],
    ['関する', 'かんする'],
    ['於いて', 'おいて'],
    ['於ける', 'おける'],
    ['伴い', 'ともない'],
    ['伴って', 'ともなって'],
  ];

  const snapshot2 = Array.from(candidates);
  for (const form of snapshot2) {
    for (const [kanji, kana] of kanjiToKanaPairs) {
      if (form.includes(kanji)) {
        candidates.add(form.replace(kanji, kana));
      }
    }
  }

  return Array.from(candidates);
}

/**
 * Checks whether the token immediately preceding a te-form grammar pattern
 * is a valid predicate/verb/adjective conjugation rather than a noun like 手(て).
 */
export function hasValidTePrecedingContext(tokens: KuromojiToken[], startIdx: number): boolean {
  const first = tokens[startIdx];
  if (!first) return false;
  // Kuromoji tags grammatical て/で as 助詞-接続助詞 (conjunctive particle)!
  if (first.pos === '助詞' && first.pos_detail_1 === '接続助詞') {
    return true;
  }
  // Sometimes て/で is attached inside a colloquial contraction or after verb ren'youkei / onbin
  if (startIdx > 0) {
    const prev = tokens[startIdx - 1];
    if (
      prev.pos === '動詞' ||
      prev.pos === '形容詞' ||
      prev.pos === '助動詞' ||
      (prev.pos === '助詞' && prev.pos_detail_1 === '接続助詞')
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether the token before a colloquial contraction (e.g. ちゃった, てる, とく)
 * is a valid verb/adjective stem or auxiliary.
 */
export function hasValidPredicateBefore(tokens: KuromojiToken[], startIdx: number): boolean {
  if (startIdx <= 0) return false;
  const prev = tokens[startIdx - 1];
  return (
    prev.pos === '動詞' ||
    prev.pos === '形容詞' ||
    prev.pos === '助動詞' ||
    prev.pos === '名詞' // for んだ / じゃない after na-adj/noun
  );
}
