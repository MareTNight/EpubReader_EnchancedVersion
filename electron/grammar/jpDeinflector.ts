/**
 * Yomitan-grade Typed Breadth-First Japanese Deinflector
 *
 * Resolves conjugated / stacked Japanese verbs & adjectives back to their JMdict
 * dictionary root forms with strict POS-bitmask validation (including Godan row
 * specificity: v5u vs v5r vs v5k vs v1 vs vs vs vk vs adj-i) and human-readable
 * Vietnamese + English inflection chains (e.g., 通えた → 通う [Khả năng → Quá khứ]).
 */

export const DEINFLECT_RULE = {
  v1: 1 << 0,      // Ichidan verb (一段: 食べる, 見る, derived potential 通える)
  v5u: 1 << 1,     // Godan -う (通う, 買う, 言う)
  v5k: 1 << 2,     // Godan -く (書く, 聞く, 歩く)
  v5k_s: 1 << 3,   // Godan -く special 行く (行った/行って)
  v5g: 1 << 4,     // Godan -ぐ (泳ぐ, 急ぐ)
  v5s: 1 << 5,     // Godan -す (話す, 出す)
  v5t: 1 << 6,     // Godan -つ (待つ, 持つ)
  v5n: 1 << 7,     // Godan -ぬ (死ぬ)
  v5b: 1 << 8,     // Godan -ぶ (遊ぶ, 呼ぶ)
  v5m: 1 << 9,     // Godan -む (読む, 飲む)
  v5r: 1 << 10,    // Godan -る (取る, 走る, 知る, 通る)
  v5aru: 1 << 11,  // Godan -aru honorific (いらっしゃる, 下さる, なさる, おっしゃる)
  vs: 1 << 12,     // Suru verb & suru-noun (する, 勉強する, 日焼け)
  vk: 1 << 13,     // Kuru verb (来る, くる)
  vz: 1 << 14,     // Zuru verb (信ずる, 感ずる)
  adj_i: 1 << 15,  // i-adjective (寒い, 良い/いい, derived 〜ない / 〜たい)
  iru: 1 << 16,    // Auxiliary -いる / -てる / -でる (ichidan-like intermediate)
} as const;

const R = DEINFLECT_RULE;
const V5_K = R.v5k | R.v5k_s;

export interface InflectionStepLabel {
  vi: string;
  en: string;
}

export interface DeinflectCandidate {
  /** Candidate dictionary root form (e.g. "通う") */
  term: string;
  /** Bitmask of JMdict POS classes that are valid for this deinflection */
  rules: number;
  /** Ordered inflection steps from root -> surface (e.g. [potential, past]) */
  reasons: InflectionStepLabel[];
}

interface DeinflectRuleEntry {
  kanaIn: string;
  kanaOut: string;
  /** Rules that the *incoming* (more conjugated) form must match; 0 = any surface start */
  rulesIn: number;
  /** Rules that the *outgoing* (less conjugated / root) form satisfies */
  rulesOut: number;
  minStemLen?: number;
}

interface DeinflectRuleGroup {
  vi: string;
  en: string;
  rules: DeinflectRuleEntry[];
}

const RULE_GROUPS: DeinflectRuleGroup[] = [
  // 1. Polite (-ます family)
  {
    vi: 'Lịch sự (-ます)',
    en: 'polite',
    rules: [
      { kanaIn: 'ます', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'います', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'きます', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'ぎます', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'します', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'ちます', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'にます', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'びます', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'みます', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'ります', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'います', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5aru },
      { kanaIn: 'します', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来ます', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'きます', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'じます', kanaOut: 'ずる', rulesIn: 0, rulesOut: R.vz },
    ],
  },
  {
    vi: 'Lịch sự quá khứ (-ました)',
    en: 'polite past',
    rules: [
      { kanaIn: 'ました', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'いました', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'きました', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'ぎました', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'しました', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'ちました', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'にました', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'びました', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'みました', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'りました', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'いました', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5aru },
      { kanaIn: 'しました', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来ました', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'きました', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
    ],
  },
  {
    vi: 'Lịch sự phủ định (-ません)',
    en: 'polite negative',
    rules: [
      { kanaIn: 'ません', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'いません', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'きません', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'ぎません', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'しません', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'ちません', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'にません', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'びません', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'みません', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'りません', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'いません', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5aru },
      { kanaIn: 'しません', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来ません', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'きません', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
    ],
  },
  {
    vi: 'Lịch sự phủ định quá khứ (-ませんでした)',
    en: 'polite past negative',
    rules: [
      { kanaIn: 'ませんでした', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'いませんでした', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'きませんでした', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'ぎませんでした', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'しませんでした', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'ちませんでした', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'にませんでした', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'びませんでした', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'みませんでした', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'りませんでした', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'しませんでした', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来ませんでした', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'きませんでした', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
    ],
  },
  {
    vi: 'Lịch sự rủ rê (-ましょう)',
    en: 'polite volitional',
    rules: [
      { kanaIn: 'ましょう', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'いましょう', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'きましょう', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'ぎましょう', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'しましょう', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'ちましょう', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'にましょう', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'びましょう', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'みましょう', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'りましょう', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'しましょう', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来ましょう', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'きましょう', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
    ],
  },

  // 2. Past (-た / -だ)
  {
    vi: 'Quá khứ (-た)',
    en: 'past',
    rules: [
      { kanaIn: 'た', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'った', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'った', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'った', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r | R.v5aru },
      { kanaIn: 'った', kanaOut: 'く', rulesIn: 0, rulesOut: R.v5k_s },
      { kanaIn: 'いた', kanaOut: 'く', rulesIn: 0, rulesOut: R.v5k },
      { kanaIn: 'いだ', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'した', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'んだ', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'んだ', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'んだ', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'した', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来た', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'きた', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'じた', kanaOut: 'ずる', rulesIn: 0, rulesOut: R.vz },
      { kanaIn: 'かった', kanaOut: 'い', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'よかった', kanaOut: 'いい', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'よかった', kanaOut: 'よい', rulesIn: 0, rulesOut: R.adj_i },
    ],
  },

  // 3. Te-form (-て / -で)
  {
    vi: 'Thể て',
    en: '-te',
    rules: [
      { kanaIn: 'て', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'って', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'って', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'って', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r | R.v5aru },
      { kanaIn: 'って', kanaOut: 'く', rulesIn: 0, rulesOut: R.v5k_s },
      { kanaIn: 'いて', kanaOut: 'く', rulesIn: 0, rulesOut: R.v5k },
      { kanaIn: 'いで', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'して', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'んで', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'んで', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'んで', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'して', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来て', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'きて', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'じて', kanaOut: 'ずる', rulesIn: 0, rulesOut: R.vz },
      { kanaIn: 'くて', kanaOut: 'い', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'よくて', kanaOut: 'いい', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'よくて', kanaOut: 'よい', rulesIn: 0, rulesOut: R.adj_i },
    ],
  },

  // 4. Progressive / State (-ている / -てる / -でいる / -でる)
  {
    vi: 'Đang / Trạng thái (-ている)',
    en: '-te iru',
    rules: [
      { kanaIn: 'ている', kanaOut: 'る', rulesIn: R.v1 | R.iru, rulesOut: R.v1 },
      { kanaIn: 'てる', kanaOut: 'る', rulesIn: R.v1 | R.iru, rulesOut: R.v1 },
      { kanaIn: 'っている', kanaOut: 'う', rulesIn: R.v1 | R.iru, rulesOut: R.v5u },
      { kanaIn: 'ってる', kanaOut: 'う', rulesIn: R.v1 | R.iru, rulesOut: R.v5u },
      { kanaIn: 'っている', kanaOut: 'つ', rulesIn: R.v1 | R.iru, rulesOut: R.v5t },
      { kanaIn: 'ってる', kanaOut: 'つ', rulesIn: R.v1 | R.iru, rulesOut: R.v5t },
      { kanaIn: 'っている', kanaOut: 'る', rulesIn: R.v1 | R.iru, rulesOut: R.v5r | R.v5aru },
      { kanaIn: 'ってる', kanaOut: 'る', rulesIn: R.v1 | R.iru, rulesOut: R.v5r | R.v5aru },
      { kanaIn: 'っている', kanaOut: 'く', rulesIn: R.v1 | R.iru, rulesOut: R.v5k_s },
      { kanaIn: 'ってる', kanaOut: 'く', rulesIn: R.v1 | R.iru, rulesOut: R.v5k_s },
      { kanaIn: 'いている', kanaOut: 'く', rulesIn: R.v1 | R.iru, rulesOut: R.v5k },
      { kanaIn: 'いてる', kanaOut: 'く', rulesIn: R.v1 | R.iru, rulesOut: R.v5k },
      { kanaIn: 'いでいる', kanaOut: 'ぐ', rulesIn: R.v1 | R.iru, rulesOut: R.v5g },
      { kanaIn: 'いでる', kanaOut: 'ぐ', rulesIn: R.v1 | R.iru, rulesOut: R.v5g },
      { kanaIn: 'している', kanaOut: 'す', rulesIn: R.v1 | R.iru, rulesOut: R.v5s },
      { kanaIn: 'してる', kanaOut: 'す', rulesIn: R.v1 | R.iru, rulesOut: R.v5s },
      { kanaIn: 'んでいる', kanaOut: 'ぬ', rulesIn: R.v1 | R.iru, rulesOut: R.v5n },
      { kanaIn: 'んでる', kanaOut: 'ぬ', rulesIn: R.v1 | R.iru, rulesOut: R.v5n },
      { kanaIn: 'んでいる', kanaOut: 'ぶ', rulesIn: R.v1 | R.iru, rulesOut: R.v5b },
      { kanaIn: 'んでる', kanaOut: 'ぶ', rulesIn: R.v1 | R.iru, rulesOut: R.v5b },
      { kanaIn: 'んでいる', kanaOut: 'む', rulesIn: R.v1 | R.iru, rulesOut: R.v5m },
      { kanaIn: 'んでる', kanaOut: 'む', rulesIn: R.v1 | R.iru, rulesOut: R.v5m },
      { kanaIn: 'している', kanaOut: 'する', rulesIn: R.v1 | R.iru, rulesOut: R.vs },
      { kanaIn: 'してる', kanaOut: 'する', rulesIn: R.v1 | R.iru, rulesOut: R.vs },
      { kanaIn: '来ている', kanaOut: '来る', rulesIn: R.v1 | R.iru, rulesOut: R.vk },
      { kanaIn: '来てる', kanaOut: '来る', rulesIn: R.v1 | R.iru, rulesOut: R.vk },
      { kanaIn: 'きている', kanaOut: 'くる', rulesIn: R.v1 | R.iru, rulesOut: R.vk },
      { kanaIn: 'きてる', kanaOut: 'くる', rulesIn: R.v1 | R.iru, rulesOut: R.vk },
    ],
  },

  // 5. Completion / Regret (-てしまう / -ちゃう / -ちまう / -じゃう)
  {
    vi: 'Hoàn tất / Lỡ (-てしまう)',
    en: '-te shimau',
    rules: [
      { kanaIn: 'てしまう', kanaOut: 'る', rulesIn: R.v5u, rulesOut: R.v1 },
      { kanaIn: 'ちゃう', kanaOut: 'る', rulesIn: R.v5u, rulesOut: R.v1 },
      { kanaIn: 'ちまう', kanaOut: 'る', rulesIn: R.v5u, rulesOut: R.v1 },
      { kanaIn: 'ってしまう', kanaOut: 'う', rulesIn: R.v5u, rulesOut: R.v5u },
      { kanaIn: 'っちゃう', kanaOut: 'う', rulesIn: R.v5u, rulesOut: R.v5u },
      { kanaIn: 'っちまう', kanaOut: 'う', rulesIn: R.v5u, rulesOut: R.v5u },
      { kanaIn: 'ってしまう', kanaOut: 'つ', rulesIn: R.v5u, rulesOut: R.v5t },
      { kanaIn: 'っちゃう', kanaOut: 'つ', rulesIn: R.v5u, rulesOut: R.v5t },
      { kanaIn: 'ってしまう', kanaOut: 'る', rulesIn: R.v5u, rulesOut: R.v5r },
      { kanaIn: 'っちゃう', kanaOut: 'る', rulesIn: R.v5u, rulesOut: R.v5r },
      { kanaIn: 'っちまう', kanaOut: 'る', rulesIn: R.v5u, rulesOut: R.v5r },
      { kanaIn: 'ってしまう', kanaOut: 'く', rulesIn: R.v5u, rulesOut: R.v5k_s },
      { kanaIn: 'っちゃう', kanaOut: 'く', rulesIn: R.v5u, rulesOut: R.v5k_s },
      { kanaIn: 'っちまう', kanaOut: 'く', rulesIn: R.v5u, rulesOut: R.v5k_s },
      { kanaIn: 'いてしまう', kanaOut: 'く', rulesIn: R.v5u, rulesOut: R.v5k },
      { kanaIn: 'いちゃう', kanaOut: 'く', rulesIn: R.v5u, rulesOut: R.v5k },
      { kanaIn: 'いちまう', kanaOut: 'く', rulesIn: R.v5u, rulesOut: R.v5k },
      { kanaIn: 'いでしまう', kanaOut: 'ぐ', rulesIn: R.v5u, rulesOut: R.v5g },
      { kanaIn: 'いじゃう', kanaOut: 'ぐ', rulesIn: R.v5u, rulesOut: R.v5g },
      { kanaIn: 'いじまう', kanaOut: 'ぐ', rulesIn: R.v5u, rulesOut: R.v5g },
      { kanaIn: 'してしまう', kanaOut: 'す', rulesIn: R.v5u, rulesOut: R.v5s },
      { kanaIn: 'しちゃう', kanaOut: 'す', rulesIn: R.v5u, rulesOut: R.v5s },
      { kanaIn: 'しちまう', kanaOut: 'す', rulesIn: R.v5u, rulesOut: R.v5s },
      { kanaIn: 'んでしまう', kanaOut: 'ぬ', rulesIn: R.v5u, rulesOut: R.v5n },
      { kanaIn: 'んじゃう', kanaOut: 'ぬ', rulesIn: R.v5u, rulesOut: R.v5n },
      { kanaIn: 'んでしまう', kanaOut: 'ぶ', rulesIn: R.v5u, rulesOut: R.v5b },
      { kanaIn: 'んじゃう', kanaOut: 'ぶ', rulesIn: R.v5u, rulesOut: R.v5b },
      { kanaIn: 'んじまう', kanaOut: 'ぶ', rulesIn: R.v5u, rulesOut: R.v5b },
      { kanaIn: 'んでしまう', kanaOut: 'む', rulesIn: R.v5u, rulesOut: R.v5m },
      { kanaIn: 'んじゃう', kanaOut: 'む', rulesIn: R.v5u, rulesOut: R.v5m },
      { kanaIn: 'んじまう', kanaOut: 'む', rulesIn: R.v5u, rulesOut: R.v5m },
      { kanaIn: 'してしまう', kanaOut: 'する', rulesIn: R.v5u, rulesOut: R.vs },
      { kanaIn: 'しちゃう', kanaOut: 'する', rulesIn: R.v5u, rulesOut: R.vs },
      { kanaIn: 'しちまう', kanaOut: 'する', rulesIn: R.v5u, rulesOut: R.vs },
      { kanaIn: '来てしまう', kanaOut: '来る', rulesIn: R.v5u, rulesOut: R.vk },
      { kanaIn: '来ちゃう', kanaOut: '来る', rulesIn: R.v5u, rulesOut: R.vk },
      { kanaIn: 'きてしまう', kanaOut: 'くる', rulesIn: R.v5u, rulesOut: R.vk },
      { kanaIn: 'きちゃう', kanaOut: 'くる', rulesIn: R.v5u, rulesOut: R.vk },
    ],
  },

  // 6. Preparation (-ておく / -とく / -でおく / -どく)
  {
    vi: 'Làm sẵn (-ておく)',
    en: '-te oku',
    rules: [
      { kanaIn: 'ておく', kanaOut: 'る', rulesIn: R.v5k, rulesOut: R.v1 },
      { kanaIn: 'とく', kanaOut: 'る', rulesIn: R.v5k, rulesOut: R.v1 },
      { kanaIn: 'っておく', kanaOut: 'う', rulesIn: R.v5k, rulesOut: R.v5u },
      { kanaIn: 'っとく', kanaOut: 'う', rulesIn: R.v5k, rulesOut: R.v5u },
      { kanaIn: 'っておく', kanaOut: 'つ', rulesIn: R.v5k, rulesOut: R.v5t },
      { kanaIn: 'っとく', kanaOut: 'つ', rulesIn: R.v5k, rulesOut: R.v5t },
      { kanaIn: 'っておく', kanaOut: 'る', rulesIn: R.v5k, rulesOut: R.v5r },
      { kanaIn: 'っとく', kanaOut: 'る', rulesIn: R.v5k, rulesOut: R.v5r },
      { kanaIn: 'っておく', kanaOut: 'く', rulesIn: R.v5k, rulesOut: R.v5k_s },
      { kanaIn: 'っとく', kanaOut: 'く', rulesIn: R.v5k, rulesOut: R.v5k_s },
      { kanaIn: 'いておく', kanaOut: 'く', rulesIn: R.v5k, rulesOut: R.v5k },
      { kanaIn: 'いとく', kanaOut: 'く', rulesIn: R.v5k, rulesOut: R.v5k },
      { kanaIn: 'いでおく', kanaOut: 'ぐ', rulesIn: R.v5k, rulesOut: R.v5g },
      { kanaIn: 'いどく', kanaOut: 'ぐ', rulesIn: R.v5k, rulesOut: R.v5g },
      { kanaIn: 'しておく', kanaOut: 'す', rulesIn: R.v5k, rulesOut: R.v5s },
      { kanaIn: 'しとく', kanaOut: 'す', rulesIn: R.v5k, rulesOut: R.v5s },
      { kanaIn: 'んでおく', kanaOut: 'ぶ', rulesIn: R.v5k, rulesOut: R.v5b },
      { kanaIn: 'んどく', kanaOut: 'ぶ', rulesIn: R.v5k, rulesOut: R.v5b },
      { kanaIn: 'んでおく', kanaOut: 'む', rulesIn: R.v5k, rulesOut: R.v5m },
      { kanaIn: 'んどく', kanaOut: 'む', rulesIn: R.v5k, rulesOut: R.v5m },
      { kanaIn: 'しておく', kanaOut: 'する', rulesIn: R.v5k, rulesOut: R.vs },
      { kanaIn: 'しとく', kanaOut: 'する', rulesIn: R.v5k, rulesOut: R.vs },
    ],
  },

  // 7. Potential (Thể khả năng — e.g. 通える -> 通う, 泳げる -> 泳ぐ, 話せる -> 話す, 見れる -> 見る)
  {
    vi: 'Khả năng',
    en: 'potential',
    rules: [
      { kanaIn: 'える', kanaOut: 'う', rulesIn: R.v1, rulesOut: R.v5u },
      { kanaIn: 'ける', kanaOut: 'く', rulesIn: R.v1, rulesOut: V5_K },
      { kanaIn: 'げる', kanaOut: 'ぐ', rulesIn: R.v1, rulesOut: R.v5g },
      { kanaIn: 'せる', kanaOut: 'す', rulesIn: R.v1, rulesOut: R.v5s },
      { kanaIn: 'てる', kanaOut: 'つ', rulesIn: R.v1, rulesOut: R.v5t },
      { kanaIn: 'ねる', kanaOut: 'ぬ', rulesIn: R.v1, rulesOut: R.v5n },
      { kanaIn: 'べる', kanaOut: 'ぶ', rulesIn: R.v1, rulesOut: R.v5b },
      { kanaIn: 'める', kanaOut: 'む', rulesIn: R.v1, rulesOut: R.v5m },
      { kanaIn: 'れる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v5r },
      { kanaIn: 'できる', kanaOut: 'する', rulesIn: R.v1, rulesOut: R.vs, minStemLen: 2 },
      { kanaIn: '出来る', kanaOut: 'する', rulesIn: R.v1, rulesOut: R.vs, minStemLen: 2 },
      { kanaIn: '来れる', kanaOut: '来る', rulesIn: R.v1, rulesOut: R.vk },
      { kanaIn: 'これる', kanaOut: 'くる', rulesIn: R.v1, rulesOut: R.vk },
    ],
  },
  // Ra-nuki colloquial Ichidan potential (見れる -> 見る, 食べれる -> 食べる)
  {
    vi: 'Khả năng (ら抜き)',
    en: 'potential (ra-nuki)',
    rules: [{ kanaIn: 'れる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v1 }],
  },

  // 8. Passive / Potential-Ichidan (Bị động / Khả năng)
  {
    vi: 'Bị động / Khả năng',
    en: 'passive/potential',
    rules: [
      { kanaIn: 'られる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v1 },
      { kanaIn: '来られる', kanaOut: '来る', rulesIn: R.v1, rulesOut: R.vk },
      { kanaIn: 'こられる', kanaOut: 'くる', rulesIn: R.v1, rulesOut: R.vk },
    ],
  },
  {
    vi: 'Bị động',
    en: 'passive',
    rules: [
      { kanaIn: 'われる', kanaOut: 'う', rulesIn: R.v1, rulesOut: R.v5u },
      { kanaIn: 'かれる', kanaOut: 'く', rulesIn: R.v1, rulesOut: V5_K },
      { kanaIn: 'がれる', kanaOut: 'ぐ', rulesIn: R.v1, rulesOut: R.v5g },
      { kanaIn: 'される', kanaOut: 'す', rulesIn: R.v1, rulesOut: R.v5s },
      { kanaIn: 'たれる', kanaOut: 'つ', rulesIn: R.v1, rulesOut: R.v5t },
      { kanaIn: 'なれる', kanaOut: 'ぬ', rulesIn: R.v1, rulesOut: R.v5n },
      { kanaIn: 'ばれる', kanaOut: 'ぶ', rulesIn: R.v1, rulesOut: R.v5b },
      { kanaIn: 'まれる', kanaOut: 'む', rulesIn: R.v1, rulesOut: R.v5m },
      { kanaIn: 'られる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v5r },
      { kanaIn: 'される', kanaOut: 'する', rulesIn: R.v1, rulesOut: R.vs },
    ],
  },

  // 9. Causative (Sai khiến)
  {
    vi: 'Sai khiến',
    en: 'causative',
    rules: [
      { kanaIn: 'させる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v1 },
      { kanaIn: 'わせる', kanaOut: 'う', rulesIn: R.v1, rulesOut: R.v5u },
      { kanaIn: 'かせる', kanaOut: 'く', rulesIn: R.v1, rulesOut: V5_K },
      { kanaIn: 'がせる', kanaOut: 'ぐ', rulesIn: R.v1, rulesOut: R.v5g },
      { kanaIn: 'させる', kanaOut: 'す', rulesIn: R.v1, rulesOut: R.v5s },
      { kanaIn: 'たせる', kanaOut: 'つ', rulesIn: R.v1, rulesOut: R.v5t },
      { kanaIn: 'なせる', kanaOut: 'ぬ', rulesIn: R.v1, rulesOut: R.v5n },
      { kanaIn: 'ばせる', kanaOut: 'ぶ', rulesIn: R.v1, rulesOut: R.v5b },
      { kanaIn: 'ませる', kanaOut: 'む', rulesIn: R.v1, rulesOut: R.v5m },
      { kanaIn: 'らせる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v5r },
      { kanaIn: 'させる', kanaOut: 'する', rulesIn: R.v1, rulesOut: R.vs },
      { kanaIn: '来させる', kanaOut: '来る', rulesIn: R.v1, rulesOut: R.vk },
      { kanaIn: 'こさせる', kanaOut: 'くる', rulesIn: R.v1, rulesOut: R.vk },
      // Shortened causative (-す)
      { kanaIn: 'さす', kanaOut: 'る', rulesIn: R.v5s, rulesOut: R.v1 },
      { kanaIn: 'わす', kanaOut: 'う', rulesIn: R.v5s, rulesOut: R.v5u },
      { kanaIn: 'かす', kanaOut: 'く', rulesIn: R.v5s, rulesOut: V5_K },
      { kanaIn: 'がす', kanaOut: 'ぐ', rulesIn: R.v5s, rulesOut: R.v5g },
      { kanaIn: 'たす', kanaOut: 'つ', rulesIn: R.v5s, rulesOut: R.v5t },
      { kanaIn: 'ばす', kanaOut: 'ぶ', rulesIn: R.v5s, rulesOut: R.v5b },
      { kanaIn: 'ます', kanaOut: 'む', rulesIn: R.v5s, rulesOut: R.v5m },
      { kanaIn: 'らす', kanaOut: 'る', rulesIn: R.v5s, rulesOut: R.v5r },
      { kanaIn: 'さす', kanaOut: 'する', rulesIn: R.v5s, rulesOut: R.vs },
    ],
  },

  // 10. Shortened Causative-Passive (Sai khiến bị động: 〜される)
  {
    vi: 'Sai khiến bị động',
    en: 'causative-passive',
    rules: [
      { kanaIn: 'わされる', kanaOut: 'う', rulesIn: R.v1, rulesOut: R.v5u },
      { kanaIn: 'かされる', kanaOut: 'く', rulesIn: R.v1, rulesOut: V5_K },
      { kanaIn: 'がされる', kanaOut: 'ぐ', rulesIn: R.v1, rulesOut: R.v5g },
      { kanaIn: 'たされる', kanaOut: 'つ', rulesIn: R.v1, rulesOut: R.v5t },
      { kanaIn: 'なされる', kanaOut: 'ぬ', rulesIn: R.v1, rulesOut: R.v5n },
      { kanaIn: 'ばされる', kanaOut: 'ぶ', rulesIn: R.v1, rulesOut: R.v5b },
      { kanaIn: 'まされる', kanaOut: 'む', rulesIn: R.v1, rulesOut: R.v5m },
      { kanaIn: 'らされる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v5r },
    ],
  },

  // 11. Negative (-ない / -ん / -ず / -ねえ)
  {
    vi: 'Phủ định (-ない)',
    en: 'negative',
    rules: [
      { kanaIn: 'ない', kanaOut: 'る', rulesIn: R.adj_i, rulesOut: R.v1 | R.iru },
      { kanaIn: 'わない', kanaOut: 'う', rulesIn: R.adj_i, rulesOut: R.v5u },
      { kanaIn: 'かない', kanaOut: 'く', rulesIn: R.adj_i, rulesOut: V5_K },
      { kanaIn: 'がない', kanaOut: 'ぐ', rulesIn: R.adj_i, rulesOut: R.v5g },
      { kanaIn: 'さない', kanaOut: 'す', rulesIn: R.adj_i, rulesOut: R.v5s },
      { kanaIn: 'たない', kanaOut: 'つ', rulesIn: R.adj_i, rulesOut: R.v5t },
      { kanaIn: 'なない', kanaOut: 'ぬ', rulesIn: R.adj_i, rulesOut: R.v5n },
      { kanaIn: 'ばない', kanaOut: 'ぶ', rulesIn: R.adj_i, rulesOut: R.v5b },
      { kanaIn: 'まない', kanaOut: 'む', rulesIn: R.adj_i, rulesOut: R.v5m },
      { kanaIn: 'らない', kanaOut: 'る', rulesIn: R.adj_i, rulesOut: R.v5r },
      { kanaIn: 'しない', kanaOut: 'する', rulesIn: R.adj_i, rulesOut: R.vs },
      { kanaIn: '来ない', kanaOut: '来る', rulesIn: R.adj_i, rulesOut: R.vk },
      { kanaIn: 'こない', kanaOut: 'くる', rulesIn: R.adj_i, rulesOut: R.vk },
      { kanaIn: 'くない', kanaOut: 'い', rulesIn: R.adj_i, rulesOut: R.adj_i },
      { kanaIn: 'よくない', kanaOut: 'いい', rulesIn: R.adj_i, rulesOut: R.adj_i },
      { kanaIn: 'よくない', kanaOut: 'よい', rulesIn: R.adj_i, rulesOut: R.adj_i },
    ],
  },
  {
    vi: 'Phủ định (-ず/-ん/-ねえ)',
    en: 'negative (colloquial/literary)',
    rules: [
      { kanaIn: 'ず', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 },
      { kanaIn: 'ずに', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 },
      { kanaIn: 'わず', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'かず', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'がず', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'さず', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'たず', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'ばず', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'まず', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'らず', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'せず', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: 'せずに', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: 'ん', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'わん', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'かん', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'がん', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'さん', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'たん', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'ばん', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'まん', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'らん', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'せん', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: 'ねえ', kanaOut: 'ない', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'ねぇ', kanaOut: 'ない', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'なく', kanaOut: 'ない', rulesIn: 0, rulesOut: R.adj_i },
    ],
  },
  {
    vi: 'Nếu không / Phải (-なければ)',
    en: 'if not / must',
    rules: [
      { kanaIn: 'なきゃ', kanaOut: 'ない', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'なくちゃ', kanaOut: 'ない', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'なければ', kanaOut: 'ない', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'ねば', kanaOut: 'ない', rulesIn: 0, rulesOut: R.adj_i },
    ],
  },
  {
    vi: 'Thử làm (-てみる)',
    en: '-te miru (try)',
    rules: [
      { kanaIn: 'てみる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v1 },
      { kanaIn: 'ってみる', kanaOut: 'う', rulesIn: R.v1, rulesOut: R.v5u },
      { kanaIn: 'ってみる', kanaOut: 'つ', rulesIn: R.v1, rulesOut: R.v5t },
      { kanaIn: 'ってみる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v5r },
      { kanaIn: 'ってみる', kanaOut: 'く', rulesIn: R.v1, rulesOut: R.v5k_s },
      { kanaIn: 'いてみる', kanaOut: 'く', rulesIn: R.v1, rulesOut: R.v5k },
      { kanaIn: 'いでみる', kanaOut: 'ぐ', rulesIn: R.v1, rulesOut: R.v5g },
      { kanaIn: 'してみる', kanaOut: 'す', rulesIn: R.v1, rulesOut: R.v5s },
      { kanaIn: 'んでみる', kanaOut: 'ぶ', rulesIn: R.v1, rulesOut: R.v5b },
      { kanaIn: 'んでみる', kanaOut: 'む', rulesIn: R.v1, rulesOut: R.v5m },
      { kanaIn: 'してみる', kanaOut: 'する', rulesIn: R.v1, rulesOut: R.vs },
    ],
  },

  // 12. Desiderative (-たい: muốn)
  {
    vi: 'Mong muốn (-たい)',
    en: '-tai (want to)',
    rules: [
      { kanaIn: 'たい', kanaOut: 'る', rulesIn: R.adj_i, rulesOut: R.v1 },
      { kanaIn: 'いたい', kanaOut: 'う', rulesIn: R.adj_i, rulesOut: R.v5u },
      { kanaIn: 'きたい', kanaOut: 'く', rulesIn: R.adj_i, rulesOut: V5_K },
      { kanaIn: 'ぎたい', kanaOut: 'ぐ', rulesIn: R.adj_i, rulesOut: R.v5g },
      { kanaIn: 'したい', kanaOut: 'す', rulesIn: R.adj_i, rulesOut: R.v5s },
      { kanaIn: 'ちたい', kanaOut: 'つ', rulesIn: R.adj_i, rulesOut: R.v5t },
      { kanaIn: 'にたい', kanaOut: 'ぬ', rulesIn: R.adj_i, rulesOut: R.v5n },
      { kanaIn: 'びたい', kanaOut: 'ぶ', rulesIn: R.adj_i, rulesOut: R.v5b },
      { kanaIn: 'みたい', kanaOut: 'む', rulesIn: R.adj_i, rulesOut: R.v5m },
      { kanaIn: 'りたい', kanaOut: 'る', rulesIn: R.adj_i, rulesOut: R.v5r },
      { kanaIn: 'したい', kanaOut: 'する', rulesIn: R.adj_i, rulesOut: R.vs },
      { kanaIn: '来たい', kanaOut: '来る', rulesIn: R.adj_i, rulesOut: R.vk },
      { kanaIn: 'きたい', kanaOut: 'くる', rulesIn: R.adj_i, rulesOut: R.vk },
    ],
  },

  // 13. Conditional (-たら / -ば)
  {
    vi: 'Điều kiện (-たら)',
    en: '-tara (if/when)',
    rules: [
      { kanaIn: 'たら', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'ったら', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'ったら', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'ったら', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r | R.v5aru },
      { kanaIn: 'ったら', kanaOut: 'く', rulesIn: 0, rulesOut: R.v5k_s },
      { kanaIn: 'いたら', kanaOut: 'く', rulesIn: 0, rulesOut: R.v5k },
      { kanaIn: 'いだら', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'したら', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'んだら', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'んだら', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'んだら', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'したら', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来たら', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'きたら', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'かったら', kanaOut: 'い', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'よかったら', kanaOut: 'いい', rulesIn: 0, rulesOut: R.adj_i },
    ],
  },
  {
    vi: 'Điều kiện (-ば)',
    en: '-ba (conditional)',
    rules: [
      { kanaIn: 'れば', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.v5r | R.iru },
      { kanaIn: 'えば', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'けば', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'げば', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'せば', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'てば', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'ねば', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'べば', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'めば', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'すれば', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来れば', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'くれば', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'ければ', kanaOut: 'い', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'よければ', kanaOut: 'いい', rulesIn: 0, rulesOut: R.adj_i },
    ],
  },

  // 14. Volitional (-よう / -おう)
  {
    vi: 'Ý chí / Rủ rê',
    en: 'volitional',
    rules: [
      { kanaIn: 'よう', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'おう', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'こう', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'ごう', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'そう', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'とう', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'のう', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'ぼう', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'もう', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'ろう', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'しよう', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来よう', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'こよう', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
    ],
  },

  // 15. Imperative (Mệnh lệnh)
  {
    vi: 'Mệnh lệnh',
    en: 'imperative',
    rules: [
      { kanaIn: 'ろ', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'よ', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 },
      { kanaIn: 'え', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'け', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'げ', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'せ', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'て', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'ね', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'べ', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'め', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'れ', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'しろ', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: 'せよ', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: '来い', kanaOut: '来る', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'こい', kanaOut: 'くる', rulesIn: 0, rulesOut: R.vk },
      { kanaIn: 'い', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5aru },
    ],
  },

  // 16. Representative (-たり / -だり)
  {
    vi: 'Liệt kê (-たり)',
    en: '-tari',
    rules: [
      { kanaIn: 'たり', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 | R.iru },
      { kanaIn: 'ったり', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'ったり', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'ったり', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'ったり', kanaOut: 'く', rulesIn: 0, rulesOut: R.v5k_s },
      { kanaIn: 'いたり', kanaOut: 'く', rulesIn: 0, rulesOut: R.v5k },
      { kanaIn: 'いだり', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'したり', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'んだり', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'んだり', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'んだり', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'したり', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
      { kanaIn: 'かったり', kanaOut: 'い', rulesIn: 0, rulesOut: R.adj_i },
    ],
  },

  // 17. Excessive (-すぎる)
  {
    vi: 'Quá mức (-すぎる)',
    en: '-sugiru (too much)',
    rules: [
      { kanaIn: 'すぎる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v1 },
      { kanaIn: 'いすぎる', kanaOut: 'う', rulesIn: R.v1, rulesOut: R.v5u },
      { kanaIn: 'きすぎる', kanaOut: 'く', rulesIn: R.v1, rulesOut: V5_K },
      { kanaIn: 'ぎすぎる', kanaOut: 'ぐ', rulesIn: R.v1, rulesOut: R.v5g },
      { kanaIn: 'しすぎる', kanaOut: 'す', rulesIn: R.v1, rulesOut: R.v5s },
      { kanaIn: 'ちすぎる', kanaOut: 'つ', rulesIn: R.v1, rulesOut: R.v5t },
      { kanaIn: 'びすぎる', kanaOut: 'ぶ', rulesIn: R.v1, rulesOut: R.v5b },
      { kanaIn: 'みすぎる', kanaOut: 'む', rulesIn: R.v1, rulesOut: R.v5m },
      { kanaIn: 'りすぎる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v5r },
      { kanaIn: 'しすぎる', kanaOut: 'する', rulesIn: R.v1, rulesOut: R.vs },
      { kanaIn: 'すぎる', kanaOut: 'い', rulesIn: R.v1, rulesOut: R.adj_i },
      { kanaIn: '過ぎる', kanaOut: 'る', rulesIn: R.v1, rulesOut: R.v1 },
      { kanaIn: '過ぎる', kanaOut: 'い', rulesIn: R.v1, rulesOut: R.adj_i },
    ],
  },

  // 18. Seemingly (-そう), Polite command (-なさい), Adverbial (-く), Nominal (-さ)
  {
    vi: 'Có vẻ (-そう)',
    en: '-sou (looks like)',
    rules: [
      { kanaIn: 'そう', kanaOut: 'い', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'さそう', kanaOut: 'い', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'そう', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 },
      { kanaIn: 'いそう', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'きそう', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'ぎそう', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'しそう', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'ちそう', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'びそう', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'みそう', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'りそう', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'しそう', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
    ],
  },
  {
    vi: 'Hãy (-なさい)',
    en: '-nasai',
    rules: [
      { kanaIn: 'なさい', kanaOut: 'る', rulesIn: 0, rulesOut: R.v1 },
      { kanaIn: 'いなさい', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'きなさい', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'ぎなさい', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'しなさい', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'ちなさい', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'びなさい', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'みなさい', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'りなさい', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'しなさい', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
    ],
  },
  {
    vi: 'Phó từ hóa (-く)',
    en: 'adverbial (-ku)',
    rules: [
      { kanaIn: 'く', kanaOut: 'い', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'よく', kanaOut: 'いい', rulesIn: 0, rulesOut: R.adj_i },
      { kanaIn: 'よく', kanaOut: 'よい', rulesIn: 0, rulesOut: R.adj_i },
    ],
  },
  {
    vi: 'Danh từ hóa (-さ)',
    en: 'noun (-sa)',
    rules: [{ kanaIn: 'さ', kanaOut: 'い', rulesIn: 0, rulesOut: R.adj_i }],
  },

  // 19. Continuative / Masu-stem (連用形: e.g. 通い, 書き, 遊び, 食べ)
  {
    vi: 'Thể nối (連用形)',
    en: 'stem',
    rules: [
      { kanaIn: 'い', kanaOut: 'う', rulesIn: 0, rulesOut: R.v5u },
      { kanaIn: 'き', kanaOut: 'く', rulesIn: 0, rulesOut: V5_K },
      { kanaIn: 'ぎ', kanaOut: 'ぐ', rulesIn: 0, rulesOut: R.v5g },
      { kanaIn: 'し', kanaOut: 'す', rulesIn: 0, rulesOut: R.v5s },
      { kanaIn: 'ち', kanaOut: 'つ', rulesIn: 0, rulesOut: R.v5t },
      { kanaIn: 'に', kanaOut: 'ぬ', rulesIn: 0, rulesOut: R.v5n },
      { kanaIn: 'び', kanaOut: 'ぶ', rulesIn: 0, rulesOut: R.v5b },
      { kanaIn: 'み', kanaOut: 'む', rulesIn: 0, rulesOut: R.v5m },
      { kanaIn: 'り', kanaOut: 'る', rulesIn: 0, rulesOut: R.v5r },
      { kanaIn: 'し', kanaOut: 'する', rulesIn: 0, rulesOut: R.vs },
    ],
  },

  // 20. Suru-noun verbification (e.g. 日焼けする -> 日焼け, 心配した -> 心配する -> 心配)
  {
    vi: 'Động từ 〜する',
    en: 'suru verb',
    rules: [{ kanaIn: 'する', kanaOut: '', rulesIn: R.vs, rulesOut: R.vs, minStemLen: 2 }],
  },
];

/**
 * Converts JMdict POS tag arrays from a RawVocabTuple's senses into a deinflector bitmask.
 */
export function getJmdictPosRuleMask(senses: Array<[string[], string[]]>): number {
  let mask = 0;
  for (const [posList] of senses) {
    for (const raw of posList) {
      const p = raw.toLowerCase();
      if (p === 'v1' || p === 'v1-s') mask |= R.v1;
      else if (p === 'v5u' || p === 'v5u-s') mask |= R.v5u;
      else if (p === 'v5k') mask |= R.v5k;
      else if (p === 'v5k-s') mask |= R.v5k_s | R.v5k;
      else if (p === 'v5g') mask |= R.v5g;
      else if (p === 'v5s') mask |= R.v5s;
      else if (p === 'v5t') mask |= R.v5t;
      else if (p === 'v5n') mask |= R.v5n;
      else if (p === 'v5b') mask |= R.v5b;
      else if (p === 'v5m') mask |= R.v5m;
      else if (p === 'v5r' || p === 'v5r-i') mask |= R.v5r;
      else if (p === 'v5aru') mask |= R.v5aru | R.v5r;
      else if (p === 'vs' || p === 'vs-i' || p === 'vs-s' || p === 'vs-c') mask |= R.vs;
      else if (p === 'vk') mask |= R.vk;
      else if (p === 'vz') mask |= R.vz;
      else if (p === 'adj-i' || p === 'adj-ix') mask |= R.adj_i;
    }
  }
  return mask;
}

/**
 * Runs a typed Breadth-First Search over the Japanese inflection rule graph.
 * Returns all valid candidate root forms with their required POS bitmasks and
 * human-readable conjugation chains (ordered root -> surface, e.g. [Khả năng, Quá khứ]).
 */
export function deinflectJapanese(source: string, maxDepth = 5): DeinflectCandidate[] {
  const clean = (source || '').trim();
  if (!clean || clean.length < 2) return [];

  interface QueueNode {
    term: string;
    rules: number;
    reasons: InflectionStepLabel[];
    depth: number;
  }

  const queue: QueueNode[] = [{ term: clean, rules: 0, reasons: [], depth: 0 }];
  const visited = new Set<string>([`${clean}|0`]);
  const results: DeinflectCandidate[] = [];

  for (let head = 0; head < queue.length; head++) {
    const node = queue[head];
    if (node.depth > 0) {
      results.push({
        term: node.term,
        rules: node.rules,
        // Reverse so steps read naturally from dictionary root -> surface (e.g. Khả năng → Quá khứ)
        reasons: [...node.reasons].reverse(),
      });
    }
    if (node.depth >= maxDepth) continue;

    for (const group of RULE_GROUPS) {
      for (const rule of group.rules) {
        if (node.rules !== 0 && (node.rules & rule.rulesIn) === 0) continue;
        if (!node.term.endsWith(rule.kanaIn)) continue;

        const stemLen = node.term.length - rule.kanaIn.length;
        // Rules whose kanaOut is a full standalone verb/adj (来る, くる, する, いい, よい) work with stemLen = 0 too!
        const minStem = rule.minStemLen ?? (rule.kanaOut.length >= 2 ? 0 : 1);
        if (stemLen < minStem) continue;

        const nextTerm = node.term.slice(0, stemLen) + rule.kanaOut;
        if (!nextTerm || nextTerm === node.term) continue;

        const key = `${nextTerm}|${rule.rulesOut}`;
        if (visited.has(key)) continue;
        visited.add(key);

        queue.push({
          term: nextTerm,
          rules: rule.rulesOut,
          reasons: [...node.reasons, { vi: group.vi, en: group.en }],
          depth: node.depth + 1,
        });
      }
    }
  }

  return results;
}
