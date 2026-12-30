export type FormulaSlotKind =
  | 'verb'
  | 'i-adj'
  | 'na-adj'
  | 'noun'
  | 'clause'
  | 'grammar'
  | 'drop'
  | 'connector';

export interface DecodedFormulaToken {
  raw: string;
  kind: FormulaSlotKind;
  labelVi: string;
  labelEn: string;
  exampleJp?: string;
  isDropped?: boolean;
}

export interface DecodedFormulaRow {
  raw: string;
  isExampleArrow: boolean;
  tokens: DecodedFormulaToken[];
  plainExplanationVi: string;
  plainExplanationEn: string;
}

export interface ConjugationCheatRow {
  code: string;
  nameVi: string;
  nameEn: string;
  howVi: string;
  example: string;
  kind: FormulaSlotKind;
}

export const CONJUGATION_CHEATSHEET: ConjugationCheatRow[] = [
  {
    code: 'V-る / 辞書形',
    nameVi: 'Động từ nguyên mẫu (Từ điển)',
    nameEn: 'Dictionary Form',
    howVi: 'Dạng gốc trong từ điển kết thúc bằng hàng う',
    example: '食べる・行く・飲む・する',
    kind: 'verb',
  },
  {
    code: 'V-ます (stem)',
    nameVi: 'Gốc thể ます (bỏ ます)',
    nameEn: 'Masu-stem',
    howVi: 'Chia sang ます rồi cắt bỏ chữ ます ở cuối',
    example: '食べ(ます)・行き(ます)・飲み(ます)',
    kind: 'verb',
  },
  {
    code: 'V-て',
    nameVi: 'Động từ thể て',
    nameEn: 'Te-form',
    howVi: 'Nhóm II: bỏ る + て • Nhóm I: う/つ/る→って, む/ぶ/ぬ→んで, く→いて',
    example: '食べて・行って・飲んで・話して',
    kind: 'verb',
  },
  {
    code: 'V-ない',
    nameVi: 'Động từ thể phủ định ない',
    nameEn: 'Negative Plain (Nai-form)',
    howVi: 'Nhóm II: bỏ る + ない • Nhóm I: đổi đuôi hàng う → hàng あ + ない (う→わ)',
    example: '食べない・行かない・買わない・しない',
    kind: 'verb',
  },
  {
    code: 'V-た',
    nameVi: 'Động từ thể quá khứ た',
    nameEn: 'Past Plain (Ta-form)',
    howVi: 'Chia y hệt thể て, đổi て→た và で→だ',
    example: '食べた・行った・飲んだ・話した',
    kind: 'verb',
  },
  {
    code: '普通形 (Plain)',
    nameVi: 'Thể thông thường (Plain)',
    nameEn: 'Plain Form (V / Adj / N)',
    howVi: 'Dạng ngắn không lịch sự (る/ない/た/なかった); Danh từ/なA dùng だ hoặc bỏ だ',
    example: '食べる・忙しい・静かだ・雨だ',
    kind: 'clause',
  },
  {
    code: 'いA / いA[い̶]',
    nameVi: 'Tính từ đuôi い',
    nameEn: 'i-Adjective',
    howVi: 'Giữ nguyên い (vd: 高い), hoặc bỏ い gạch ngang thêm く/さ (vd: 高く・高さ)',
    example: '忙しい・高い → 忙しく・高く (いい→よく)',
    kind: 'i-adj',
  },
  {
    code: 'なA (+ な/で)',
    nameVi: 'Tính từ đuôi な',
    nameEn: 'na-Adjective',
    howVi: 'Giữ gốc bỏ だ; nối danh từ/mẫu ngữ pháp thường thêm な hoặc で tùy công thức',
    example: '静かな・静かで・便利な',
    kind: 'na-adj',
  },
  {
    code: 'N (+ の/で/だ)',
    nameVi: 'Danh từ',
    nameEn: 'Noun',
    howVi: 'Dùng trực tiếp, hoặc thêm の / で / である theo đúng công thức',
    example: '雨(の)・学生(で)・仕事(だ)',
    kind: 'noun',
  },
];

// Detects stray prose sentences accidentally tagged as structure in raw dictionaries
function isNoiseStructureLine(raw: string): boolean {
  const s = raw.trim();
  if (!s || s.length < 2) return true;
  if (/^(Examples?|Exceptions?|Note|Notes|Caution|Warning|See also)[:：\s]*$/i.test(s)) return true;
  if (/^(As a (general )?rule|Note that|This grammar|In this|When |Used |Cannot |Do not )/i.test(s)) {
    return true;
  }
  // Long English prose without `+` or `→` is an explanation, not a formula
  if (s.length > 72 && !/[+＋→￫➔⇒]/.test(s) && /^[A-Za-z\s,.;:'"()-]+$/.test(s)) {
    return true;
  }
  return false;
}

interface PatternRule {
  re: RegExp;
  kind: FormulaSlotKind;
  labelVi: string;
  labelEn: string;
  exampleJp?: string;
}

const TOKEN_RULES: PatternRule[] = [
  // Verb groups (Bunpro / DoJG notation)
  {
    re: /^［?る1］?\s*Verb$/i,
    kind: 'verb',
    labelVi: 'Động từ nhóm II (Ichidan)',
    labelEn: 'Ichidan Verb (ru-verb)',
    exampleJp: '食べる・見る',
  },
  {
    re: /^［?る5］?\s*Verb$/i,
    kind: 'verb',
    labelVi: 'Động từ nhóm I đuôi る (Godan)',
    labelEn: 'Godan ru-verb',
    exampleJp: '帰る・座る',
  },
  {
    re: /^［?([うくぐすつぬぶむ])］?\s*Verb$/i,
    kind: 'verb',
    labelVi: 'Động từ nhóm I (Godan)',
    labelEn: 'Godan Verb',
    exampleJp: '行く・話す・飲む',
  },
  {
    re: /^(?:V|Verb)\s*(?:[-ー]?\s*masu\s*stem|［?ます］?|\(ます(?:-?form| stem)?\)|-?stem|連用形)$/i,
    kind: 'verb',
    labelVi: 'Gốc động từ thể ます (bỏ ます)',
    labelEn: 'Verb masu-stem',
    exampleJp: '食べ・行き・読み',
  },
  {
    re: /^(?:V|Verb)\s*(?:[-ー]?\s*て|［?て］?|\(て(?:-?form)?\)|te-?form)$/i,
    kind: 'verb',
    labelVi: 'Động từ thể て',
    labelEn: 'Verb te-form',
    exampleJp: '食べて・行って',
  },
  {
    re: /^(?:V|Verb)\s*(?:[-ー]?\s*た|［?た］?|\(た(?:-?form)?\)|ta-?form|past)$/i,
    kind: 'verb',
    labelVi: 'Động từ thể quá khứ た',
    labelEn: 'Verb past ta-form',
    exampleJp: '食べた・行った',
  },
  {
    re: /^(?:V|Verb)\s*(?:[-ー]?\s*ない|［?ない］?|\(ない(?:-?form)?\)|nai-?form|neg(?:ative)?)$/i,
    kind: 'verb',
    labelVi: 'Động từ thể phủ định ない',
    labelEn: 'Verb negative nai-form',
    exampleJp: '食べない・行かない',
  },
  {
    re: /^(?:V|Verb)\s*(?:[-ー]?\s*ば|［?ば］?|\(ば(?:-?form)?\)|conditional)$/i,
    kind: 'verb',
    labelVi: 'Động từ thể điều kiện ば',
    labelEn: 'Verb conditional ba-form',
    exampleJp: '食べれば・行けば',
  },
  {
    re: /^(?:V|Verb)\s*(?:[-ー]?\s*(?:よう|意向形)|［?よう］?|volitional)$/i,
    kind: 'verb',
    labelVi: 'Động từ thể ý chí (よう/おう)',
    labelEn: 'Verb volitional',
    exampleJp: '食べよう・行こう',
  },
  {
    re: /^(?:V|Verb)\s*(?:[-ー]?\s*る|［?る］?|\(?(?:dictionary|dict|ru-?form|casual|plain)\)?|辞書形|原形)$/i,
    kind: 'verb',
    labelVi: 'Động từ nguyên mẫu (thể từ điển)',
    labelEn: 'Verb dictionary / plain form',
    exampleJp: '食べる・行く',
  },
  {
    re: /^(?:V|Verb)(?:\s*\[[^\]]+\]|\s*［[^］]+］)?$/i,
    kind: 'verb',
    labelVi: 'Động từ (thể thường)',
    labelEn: 'Verb (Plain)',
    exampleJp: '食べる・行く',
  },

  // Adjectives
  {
    re: /^［?い］?\s*(?:Adjective|Adj|A)\s*(?:［い\u0336?］|\[い\u0336?\]|-い|stem)$/i,
    kind: 'i-adj',
    labelVi: 'Tính từ đuôi い (bỏ い)',
    labelEn: 'i-Adj stem (drop い)',
    exampleJp: '忙し(い)・高(い)',
  },
  {
    re: /^(?:［?い］?\s*(?:Adjective|Adj|A)|i-?Adj(?:ective)?|い形容詞)$/i,
    kind: 'i-adj',
    labelVi: 'Tính từ đuôi い',
    labelEn: 'i-Adjective',
    exampleJp: '忙しい・高い',
  },
  {
    re: /^(?:［?な］?\s*(?:Adjective|Adj|A)|na-?Adj(?:ective)?|な形容詞)(?:\s*［?な］?)?$/i,
    kind: 'na-adj',
    labelVi: 'Tính từ đuôi な (bỏ だ)',
    labelEn: 'na-Adjective',
    exampleJp: '静か・便利',
  },
  {
    re: /^(?:Adjective|Adj)$/i,
    kind: 'i-adj',
    labelVi: 'Tính từ (い / な)',
    labelEn: 'Adjective',
    exampleJp: '高い・静か(な)',
  },

  // Nouns & Counters
  {
    re: /^(?:Noun|N[12]?|名詞)$/i,
    kind: 'noun',
    labelVi: 'Danh từ',
    labelEn: 'Noun',
    exampleJp: '雨・学生・仕事',
  },
  {
    re: /^(?:Counter|助数詞)$/i,
    kind: 'noun',
    labelVi: 'Từ đếm (lượng từ)',
    labelEn: 'Counter',
    exampleJp: '人・回・個',
  },

  // Clauses / Plain form
  {
    re: /^(?:普通形|Plain(?:\s*Form)?|Casual(?:\s*Form)?)$/i,
    kind: 'clause',
    labelVi: 'Thể thông thường (V / いA / なAだ / Nだ)',
    labelEn: 'Plain Form (V / Adj / N)',
    exampleJp: '行く・高い・静かだ',
  },
  {
    re: /^(?:Phrase|Sentence|Clause|S[12]?|文)(?:［?ない］?)?$/i,
    kind: 'clause',
    labelVi: 'Mệnh đề / Câu',
    labelEn: 'Clause / Sentence',
    exampleJp: '雨が降る…',
  },
];

function decodeSingleToken(rawPart: string): DecodedFormulaToken {
  const clean = rawPart.trim();
  const hasStrike = clean.includes('\u0336');
  const displayRaw = clean.replace(/\u0336/g, '');

  // Check if token contains a dropped character mark like `［い̶］` or `見る̶`
  if (hasStrike && /い\u0336/.test(clean) && /Adj|A|い/i.test(clean) && clean.length > 3) {
    return {
      raw: displayRaw,
      kind: 'i-adj',
      labelVi: 'Tính từ đuôi い (bỏ い)',
      labelEn: 'i-Adj (drop い)',
      exampleJp: '高(い) → 高',
      isDropped: true,
    };
  }

  for (const rule of TOKEN_RULES) {
    if (rule.re.test(displayRaw)) {
      return {
        raw: displayRaw,
        kind: rule.kind,
        labelVi: rule.labelVi,
        labelEn: rule.labelEn,
        exampleJp: rule.exampleJp,
      };
    }
  }

  // Optional particle like `(の)` or `（の）` or `(だ)`
  if (/^[（(][ぁ-ん]{1,3}[）)]$/.test(displayRaw)) {
    const inner = displayRaw.slice(1, -1);
    return {
      raw: displayRaw,
      kind: 'connector',
      labelVi: `Có thể thêm「${inner}」`,
      labelEn: `Optional「${inner}」`,
    };
  }

  // Short connecting particle (`な`, `の`, `で`, `く`, `に`, `て`)
  if (/^[ぁ-ん]{1,2}$/.test(displayRaw)) {
    return {
      raw: displayRaw,
      kind: 'connector',
      labelVi: `Nối「${displayRaw}」`,
      labelEn: `Connector「${displayRaw}」`,
    };
  }

  if (hasStrike) {
    return {
      raw: displayRaw,
      kind: 'drop',
      labelVi: `Bỏ ký tự cuối (${displayRaw})`,
      labelEn: `Drop ending (${displayRaw})`,
      isDropped: true,
    };
  }

  // Otherwise it is the target grammar pattern itself!
  return {
    raw: displayRaw,
    kind: 'grammar',
    labelVi: 'Mẫu ngữ pháp',
    labelEn: 'Grammar pattern',
  };
}

/**
 * Decodes raw Bunpro / DoJG structure formulas into color-coded visual blocks + plain Vietnamese explanation.
 */
export function decodeGrammarFormulas(rawStructures: string[]): DecodedFormulaRow[] {
  const out: DecodedFormulaRow[] = [];
  const seen = new Set<string>();

  for (const raw of rawStructures) {
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (isNoiseStructureLine(trimmed)) continue;
    const normKey = trimmed.replace(/\u0336/g, '');
    if (seen.has(normKey)) continue;
    seen.add(normKey);

    const isExampleArrow = /[→￫➔⇒]/.test(trimmed) && !/[+＋]/.test(trimmed);
    if (isExampleArrow) {
      out.push({
        raw: trimmed.replace(/\u0336/g, ''),
        isExampleArrow: true,
        tokens: [],
        plainExplanationVi: '',
        plainExplanationEn: '',
      });
      continue;
    }

    // Split on `+` / `＋` (keeping `→` prefix examples intact if present)
    const afterArrow = trimmed.includes('￫')
      ? trimmed.split('￫')[1].trim()
      : trimmed.includes('→') && trimmed.includes('+')
        ? trimmed.split('→')[1].trim()
        : trimmed;
    const prefixNote = trimmed.includes('￫')
      ? trimmed.split('￫')[0].trim()
      : trimmed.includes('→') && trimmed.includes('+')
        ? trimmed.split('→')[0].trim()
        : '';

    const parts = afterArrow
      .split(/\s*[+＋]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);

    const tokens: DecodedFormulaToken[] = [];
    if (prefixNote) {
      tokens.push(decodeSingleToken(prefixNote));
    }
    for (const part of parts) {
      tokens.push(decodeSingleToken(part));
    }

    if (tokens.length === 0) continue;

    // Compose a crystal-clear 1-line Vietnamese summary of how to connect this formula!
    const explainViParts = tokens.map((tok) => {
      if (tok.kind === 'grammar') return `「${tok.raw}」`;
      if (tok.kind === 'connector') return tok.labelVi;
      return tok.exampleJp ? `${tok.labelVi} (vd: ${tok.exampleJp})` : tok.labelVi;
    });
    const explainEnParts = tokens.map((tok) => {
      if (tok.kind === 'grammar') return `「${tok.raw}」`;
      return tok.labelEn;
    });

    out.push({
      raw: trimmed.replace(/\u0336/g, ''),
      isExampleArrow: false,
      tokens,
      plainExplanationVi: explainViParts.join('  +  '),
      plainExplanationEn: explainEnParts.join('  +  '),
    });
  }

  return out.slice(0, 8);
}
