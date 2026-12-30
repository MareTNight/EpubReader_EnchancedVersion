import type { JlptLevel } from '../types';
import { katakanaToHiragana, normalizeReadingAnswer } from './romajiToKana';

export interface ConjugationDrillQuestion {
  id: string;
  jlpt: JlptLevel;
  grammarKey: string;
  grammarHeadword: string;
  grammarMeaningVi: string;
  grammarMeaningEn: string;
  formulaLabel: string;
  baseWord: string;
  baseReading: string;
  baseMeaningVi: string;
  baseMeaningEn: string;
  basePosLabelVi: string;
  basePosLabelEn: string;
  correctAnswer: string;
  acceptedAnswers: string[];
  distractors: string[];
  stepExplanationVi: string;
  stepExplanationEn: string;
  sampleSentenceJp: string;
}

export interface NearMissFeedback {
  isNearMiss: boolean;
  messageVi: string;
  messageEn: string;
}

type WordClass = 'v1' | 'v5' | 'v-suru' | 'v-kuru' | 'i-adj' | 'na-adj' | 'noun';

interface BaseWordSpec {
  word: string;
  reading: string;
  cls: WordClass;
  vi: string;
  en: string;
  posVi: string;
  posEn: string;
}

const USEFUL_BASE_WORDS: BaseWordSpec[] = [
  // High-frequency Ichidan (Nhóm II)
  { word: '食べる', reading: 'たべる', cls: 'v1', vi: 'ăn', en: 'to eat', posVi: 'Động từ nhóm II (る)', posEn: 'Ichidan verb' },
  { word: '見る', reading: 'みる', cls: 'v1', vi: 'xem / nhìn', en: 'to see / watch', posVi: 'Động từ nhóm II (る)', posEn: 'Ichidan verb' },
  { word: '忘れる', reading: 'わすれる', cls: 'v1', vi: 'quên', en: 'to forget', posVi: 'Động từ nhóm II (る)', posEn: 'Ichidan verb' },
  { word: '調べる', reading: 'しらべる', cls: 'v1', vi: 'tra cứu / kiểm tra', en: 'to look up', posVi: 'Động từ nhóm II (る)', posEn: 'Ichidan verb' },
  { word: '諦める', reading: 'あきらめる', cls: 'v1', vi: 'từ bỏ', en: 'to give up', posVi: 'Động từ nhóm II (る)', posEn: 'Ichidan verb' },
  // High-frequency Godan (Nhóm I) covering all endings!
  { word: '行く', reading: 'いく', cls: 'v5', vi: 'đi', en: 'to go', posVi: 'Động từ nhóm I (く đặc biệt)', posEn: 'Godan verb (く)' },
  { word: '書く', reading: 'かく', cls: 'v5', vi: 'viết', en: 'to write', posVi: 'Động từ nhóm I (く)', posEn: 'Godan verb (く)' },
  { word: '話す', reading: 'はなす', cls: 'v5', vi: 'nói chuyện', en: 'to speak', posVi: 'Động từ nhóm I (す)', posEn: 'Godan verb (す)' },
  { word: '待つ', reading: 'まつ', cls: 'v5', vi: 'chờ đợi', en: 'to wait', posVi: 'Động từ nhóm I (つ)', posEn: 'Godan verb (つ)' },
  { word: '飲む', reading: 'のむ', cls: 'v5', vi: 'uống', en: 'to drink', posVi: 'Động từ nhóm I (む)', posEn: 'Godan verb (む)' },
  { word: '読む', reading: 'よむ', cls: 'v5', vi: 'đọc', en: 'to read', posVi: 'Động từ nhóm I (む)', posEn: 'Godan verb (む)' },
  { word: '買う', reading: 'かう', cls: 'v5', vi: 'mua', en: 'to buy', posVi: 'Động từ nhóm I (う)', posEn: 'Godan verb (う)' },
  { word: '帰る', reading: 'かえる', cls: 'v5', vi: 'trở về', en: 'to return home', posVi: 'Động từ nhóm I (る)', posEn: 'Godan verb (る)' },
  { word: '泳ぐ', reading: 'およぐ', cls: 'v5', vi: 'bơi', en: 'to swim', posVi: 'Động từ nhóm I (ぐ)', posEn: 'Godan verb (ぐ)' },
  { word: '遊ぶ', reading: 'あそぶ', cls: 'v5', vi: 'chơi', en: 'to play', posVi: 'Động từ nhóm I (ぶ)', posEn: 'Godan verb (ぶ)' },
  // Irregular
  { word: '勉強する', reading: 'べんきょうする', cls: 'v-suru', vi: 'học tập', en: 'to study', posVi: 'Động từ nhóm III (する)', posEn: 'Suru verb' },
  { word: '来る', reading: 'くる', cls: 'v-kuru', vi: 'đến', en: 'to come', posVi: 'Động từ nhóm III (来る)', posEn: 'Kuru verb' },
  // i-Adjectives
  { word: '忙しい', reading: 'いそがしい', cls: 'i-adj', vi: 'bận rộn', en: 'busy', posVi: 'Tính từ đuôi い', posEn: 'i-Adjective' },
  { word: '高い', reading: 'たかい', cls: 'i-adj', vi: 'cao / đắt', en: 'high / expensive', posVi: 'Tính từ đuôi い', posEn: 'i-Adjective' },
  { word: '面白い', reading: 'おもしろい', cls: 'i-adj', vi: 'thú vị', en: 'interesting', posVi: 'Tính từ đuôi い', posEn: 'i-Adjective' },
  { word: '新しい', reading: 'あたらしい', cls: 'i-adj', vi: 'mới', en: 'new', posVi: 'Tính từ đuôi い', posEn: 'i-Adjective' },
  { word: 'いい', reading: 'いい', cls: 'i-adj', vi: 'tốt', en: 'good', posVi: 'Tính từ đuôi い (đặc biệt)', posEn: 'i-Adjective (irregular)' },
  // na-Adjectives
  { word: '静か', reading: 'しずか', cls: 'na-adj', vi: 'yên tĩnh', en: 'quiet', posVi: 'Tính từ đuôi な', posEn: 'na-Adjective' },
  { word: '便利', reading: 'べんり', cls: 'na-adj', vi: 'tiện lợi', en: 'convenient', posVi: 'Tính từ đuôi な', posEn: 'na-Adjective' },
  { word: '大切', reading: 'たいせつ', cls: 'na-adj', vi: 'quan trọng', en: 'important', posVi: 'Tính từ đuôi な', posEn: 'na-Adjective' },
  { word: '好き', reading: 'すき', cls: 'na-adj', vi: 'thích', en: 'fond of / like', posVi: 'Tính từ đuôi な', posEn: 'na-Adjective' },
  { word: '有名', reading: 'ゆうめい', cls: 'na-adj', vi: 'nổi tiếng', en: 'famous', posVi: 'Tính từ đuôi な', posEn: 'na-Adjective' },
  // Nouns
  { word: '雨', reading: 'あめ', cls: 'noun', vi: 'mưa', en: 'rain', posVi: 'Danh từ', posEn: 'Noun' },
  { word: '仕事', reading: 'しごと', cls: 'noun', vi: 'công việc', en: 'work / job', posVi: 'Danh từ', posEn: 'Noun' },
  { word: '学生', reading: 'がくせい', cls: 'noun', vi: 'học sinh / sinh viên', en: 'student', posVi: 'Danh từ', posEn: 'Noun' },
  { word: '努力', reading: 'どりょく', cls: 'noun', vi: 'nỗ lực', en: 'effort', posVi: 'Danh từ', posEn: 'Noun' },
  { word: '映画', reading: 'えいが', cls: 'noun', vi: 'phim ảnh', en: 'movie', posVi: 'Danh từ', posEn: 'Noun' },
];

const GODAN_A: Record<string, string> = {
  う: 'わ', く: 'か', ぐ: 'が', す: 'さ', つ: 'た', ぬ: 'な', ぶ: 'ば', む: 'ま', る: 'ら',
};
const GODAN_I: Record<string, string> = {
  う: 'い', く: 'き', ぐ: 'ぎ', す: 'し', つ: 'ち', ぬ: 'に', ぶ: 'び', む: 'み', る: 'り',
};
const GODAN_E: Record<string, string> = {
  う: 'え', く: 'け', ぐ: 'げ', す: 'せ', つ: 'て', ぬ: 'ね', ぶ: 'べ', む: 'め', る: 'れ',
};

function conjugateVerb(w: BaseWordSpec, form: 'dict' | 'masu' | 'te' | 'ta' | 'nai-stem' | 'nai' | 'ba'): {
  jp: string;
  kana: string;
  noteVi: string;
} {
  const { word, reading, cls } = w;
  if (form === 'dict') {
    return { jp: word, kana: reading, noteVi: `Giữ nguyên thể từ điển「${word}」` };
  }
  if (cls === 'v-suru') {
    const stemJp = word.slice(0, -2);
    const stemK = reading.slice(0, -2);
    const map = {
      masu: ['し', 'し', 'する → し'],
      te: ['して', 'して', 'する → して'],
      ta: ['した', 'した', 'する → した'],
      'nai-stem': ['し', 'し', 'する → し(ない)'],
      nai: ['しない', 'しない', 'する → しない'],
      ba: ['すれば', 'すれば', 'する → すれば'],
    } as const;
    const [j, k, n] = map[form];
    return { jp: stemJp + j, kana: stemK + k, noteVi: n };
  }
  if (cls === 'v-kuru') {
    const map = {
      masu: ['来', 'き', '来る → き(ます)'],
      te: ['来て', 'きて', '来る → 来て (きて)'],
      ta: ['来た', 'きた', '来る → 来た (きた)'],
      'nai-stem': ['来', 'こ', '来る → こ(ない)'],
      nai: ['来ない', 'こない', '来る → 来ない (こない)'],
      ba: ['来れば', 'くれば', '来る → 来れば (くれば)'],
    } as const;
    const [j, k, n] = map[form];
    return { jp: j, kana: k, noteVi: n };
  }
  const stemJp = word.slice(0, -1);
  const stemK = reading.slice(0, -1);
  const last = word.slice(-1);

  if (cls === 'v1') {
    const map = {
      masu: ['', '', `Nhóm II bỏ る → ${stemJp}`],
      te: ['て', 'て', `Nhóm II bỏ る + て → ${stemJp}て`],
      ta: ['た', 'た', `Nhóm II bỏ る + た → ${stemJp}た`],
      'nai-stem': ['', '', `Nhóm II bỏ る → ${stemJp}`],
      nai: ['ない', 'ない', `Nhóm II bỏ る + ない → ${stemJp}ない`],
      ba: ['れば', 'れば', `Nhóm II bỏ る + れば → ${stemJp}れば`],
    } as const;
    const [j, k, n] = map[form];
    return { jp: stemJp + j, kana: stemK + k, noteVi: n };
  }

  // Godan (Nhóm I)
  if (form === 'masu') {
    const e = GODAN_I[last] || last;
    return { jp: stemJp + e, kana: stemK + e, noteVi: `Nhóm I đổi ${last} → ${e} (${stemJp}${e})` };
  }
  if (form === 'nai-stem' || form === 'nai') {
    const e = GODAN_A[last] || last;
    const tail = form === 'nai' ? 'ない' : '';
    return {
      jp: stemJp + e + tail,
      kana: stemK + e + tail,
      noteVi: `Nhóm I đổi ${last} → ${e}${tail} (${stemJp}${e}${tail})`,
    };
  }
  if (form === 'ba') {
    const e = GODAN_E[last] || last;
    return { jp: stemJp + e + 'ば', kana: stemK + e + 'ば', noteVi: `Nhóm I đổi ${last} → ${e}ば` };
  }
  // te / ta
  const isTa = form === 'ta';
  const teChar = isTa ? 'た' : 'て';
  const deChar = isTa ? 'だ' : 'で';
  if (word === '行く') {
    return {
      jp: `${stemJp}っ${teChar}`,
      kana: `${stemK}っ${teChar}`,
      noteVi: `Ngoại lệ 行く → 行っ${teChar}`,
    };
  }
  if (last === 'う' || last === 'つ' || last === 'る') {
    return {
      jp: `${stemJp}っ${teChar}`,
      kana: `${stemK}っ${teChar}`,
      noteVi: `Nhóm I đuôi ${last} → っ${teChar}`,
    };
  }
  if (last === 'む' || last === 'ぶ' || last === 'ぬ') {
    return {
      jp: `${stemJp}ん${deChar}`,
      kana: `${stemK}ん${deChar}`,
      noteVi: `Nhóm I đuôi ${last} → ん${deChar}`,
    };
  }
  if (last === 'く') {
    return { jp: `${stemJp}い${teChar}`, kana: `${stemK}い${teChar}`, noteVi: `Nhóm I đuôi く → い${teChar}` };
  }
  if (last === 'ぐ') {
    return { jp: `${stemJp}い${deChar}`, kana: `${stemK}い${deChar}`, noteVi: `Nhóm I đuôi ぐ → い${deChar}` };
  }
  // す
  return { jp: `${stemJp}し${teChar}`, kana: `${stemK}し${teChar}`, noteVi: `Nhóm I đuôi す → し${teChar}` };
}

interface GrammarTemplate {
  jlpt: JlptLevel;
  key: string;
  headword: string;
  vi: string;
  en: string;
  allowed: WordClass[];
  formulaLabel: string;
  build: (w: BaseWordSpec) => {
    ansJp: string;
    ansKana: string;
    distractors: string[];
    stepVi: string;
    stepEn: string;
    sampleJp: string;
  };
}

const GRAMMAR_TEMPLATES: GrammarTemplate[] = [
  // N5
  {
    jlpt: 'N5',
    key: 'なければならない',
    headword: 'なければならない',
    vi: 'phải làm gì đó',
    en: 'must / have to',
    allowed: ['v1', 'v5', 'v-suru', 'v-kuru'],
    formulaLabel: 'V-ない (bỏ ない) + なければならない',
    build: (w) => {
      const stem = conjugateVerb(w, 'nai-stem');
      const masu = conjugateVerb(w, 'masu');
      const te = conjugateVerb(w, 'te');
      const ta = conjugateVerb(w, 'ta');
      const ans = `${stem.jp}なければならない`;
      return {
        ansJp: ans,
        ansKana: `${stem.kana}なければならない`,
        distractors: [
          `${w.word}なければならない`,
          `${masu.jp}なければならない`,
          `${te.jp}なければならない`,
          `${ta.jp}なければならない`,
        ],
        stepVi: `${stem.noteVi}, sau đó ghép + なければならない → ${ans}`,
        stepEn: `Take nai-stem (${stem.jp}) + なければならない → ${ans}`,
        sampleJp: `今日中に${ans}。`,
      };
    },
  },
  {
    jlpt: 'N5',
    key: 'てはいけない',
    headword: 'てはいけない',
    vi: 'không được phép làm',
    en: 'must not / may not',
    allowed: ['v1', 'v5', 'v-suru', 'v-kuru'],
    formulaLabel: 'V-て + はいけない',
    build: (w) => {
      const te = conjugateVerb(w, 'te');
      const masu = conjugateVerb(w, 'masu');
      const nai = conjugateVerb(w, 'nai');
      const ans = `${te.jp}はいけない`;
      return {
        ansJp: ans,
        ansKana: `${te.kana}はいけない`,
        distractors: [
          `${w.word}はいけない`,
          `${masu.jp}てはいけない`,
          `${nai.jp}はいけない`,
          `${conjugateVerb(w, 'ta').jp}はいけない`,
        ],
        stepVi: `${te.noteVi}, sau đó ghép + はいけない → ${ans}`,
        stepEn: `Use te-form (${te.jp}) + はいけない → ${ans}`,
        sampleJp: `ここで${ans}。`,
      };
    },
  },
  {
    jlpt: 'N5',
    key: 'ことができる',
    headword: 'ことができる',
    vi: 'có thể làm gì đó',
    en: 'can / be able to',
    allowed: ['v1', 'v5', 'v-suru', 'v-kuru'],
    formulaLabel: 'V-る (Nguyên mẫu) + ことができる',
    build: (w) => {
      const masu = conjugateVerb(w, 'masu');
      const te = conjugateVerb(w, 'te');
      const ta = conjugateVerb(w, 'ta');
      const ans = `${w.word}ことができる`;
      return {
        ansJp: ans,
        ansKana: `${w.reading}ことができる`,
        distractors: [`${masu.jp}ことができる`, `${te.jp}ことができる`, `${ta.jp}ことができる`],
        stepVi: `Giữ nguyên thể từ điển (${w.word}) + ことができる → ${ans}`,
        stepEn: `Dictionary form (${w.word}) + ことができる → ${ans}`,
        sampleJp: `ここでは自由に${ans}。`,
      };
    },
  },
  {
    jlpt: 'N5',
    key: 'ながら',
    headword: 'ながら',
    vi: 'vừa làm A vừa làm B',
    en: 'while doing',
    allowed: ['v1', 'v5', 'v-suru', 'v-kuru'],
    formulaLabel: 'V-ます (bỏ ます) + ながら',
    build: (w) => {
      const masu = conjugateVerb(w, 'masu');
      const te = conjugateVerb(w, 'te');
      const nai = conjugateVerb(w, 'nai-stem');
      const ta = conjugateVerb(w, 'ta');
      const ans = `${masu.jp}ながら`;
      return {
        ansJp: ans,
        ansKana: `${masu.kana}ながら`,
        distractors: [`${w.word}ながら`, `${te.jp}ながら`, `${nai.jp}ながら`, `${ta.jp}ながら`],
        stepVi: `${masu.noteVi} (gốc ます) + ながら → ${ans}`,
        stepEn: `Masu-stem (${masu.jp}) + ながら → ${ans}`,
        sampleJp: `音楽を聴きつつ、${ans}休む。`,
      };
    },
  },

  // N4
  {
    jlpt: 'N4',
    key: 'てしまう',
    headword: 'てしまう',
    vi: 'lỡ làm mất / làm xong hoàn toàn',
    en: 'end up doing / finish completely',
    allowed: ['v1', 'v5', 'v-suru', 'v-kuru'],
    formulaLabel: 'V-て + しまう',
    build: (w) => {
      const te = conjugateVerb(w, 'te');
      const masu = conjugateVerb(w, 'masu');
      const ta = conjugateVerb(w, 'ta');
      const ans = `${te.jp}しまう`;
      return {
        ansJp: ans,
        ansKana: `${te.kana}しまう`,
        distractors: [`${w.word}てしまう`, `${masu.jp}しまう`, `${ta.jp}しまう`],
        stepVi: `${te.noteVi}, sau đó cộng + しまう → ${ans}`,
        stepEn: `Te-form (${te.jp}) + しまう → ${ans}`,
        sampleJp: `うっかり${ans}ことがある。`,
      };
    },
  },
  {
    jlpt: 'N4',
    key: 'のに',
    headword: 'のに',
    vi: 'mặc dù ... vậy mà',
    en: 'even though / despite',
    allowed: ['na-adj', 'noun', 'i-adj', 'v1', 'v5'],
    formulaLabel: 'V / いA + のに • なA + な + のに • N + な + のに',
    build: (w) => {
      if (w.cls === 'na-adj' || w.cls === 'noun') {
        const ans = `${w.word}なのに`;
        return {
          ansJp: ans,
          ansKana: `${w.reading}なのに`,
          distractors: [`${w.word}のに`, `${w.word}だのに`, `${w.word}ののに`],
          stepVi: `${w.posVi} nối với のに BẮT BUỘC thêm な (không dùng だ) → ${ans}`,
          stepEn: `${w.posEn} requires な before のに → ${ans}`,
          sampleJp: `${ans}、誰も気づかなかった。`,
        };
      }
      if (w.cls === 'i-adj') {
        const ans = `${w.word}のに`;
        const stem = w.word === 'いい' ? 'よ' : w.word.slice(0, -1);
        return {
          ansJp: ans,
          ansKana: `${w.reading}のに`,
          distractors: [`${w.word}なのに`, `${stem}くのに`, `${w.word}だのに`],
          stepVi: `Tính từ đuôi い giữ nguyên い + のに (không thêm な) → ${ans}`,
          stepEn: `i-Adj keeps い directly + のに → ${ans}`,
          sampleJp: `${ans}、わざわざ来てくれた。`,
        };
      }
      const ta = conjugateVerb(w, 'ta');
      const masu = conjugateVerb(w, 'masu');
      const ans = `${ta.jp}のに`;
      return {
        ansJp: ans,
        ansKana: `${ta.kana}のに`,
        distractors: [`${masu.jp}のに`, `${ta.jp}なのに`, `${w.word}ののに`],
        stepVi: `Chia thể thường (${ta.jp}) + のに trực tiếp → ${ans}`,
        stepEn: `Plain form (${ta.jp}) + のに → ${ans}`,
        sampleJp: `せっかく${ans}、残念だった。`,
      };
    },
  },
  {
    jlpt: 'N4',
    key: 'そうだ',
    headword: 'そうだ (có vẻ)',
    vi: 'trông có vẻ (dự đoán qua bề ngoài)',
    en: 'looks like / seems (appearance)',
    allowed: ['i-adj', 'na-adj', 'v1', 'v5'],
    formulaLabel: 'V-ます (bỏ ます) / いA (bỏ い) / なA + そうだ',
    build: (w) => {
      if (w.cls === 'i-adj') {
        if (w.word === 'いい') {
          return {
            ansJp: 'よさそうだ',
            ansKana: 'よさそうだ',
            distractors: ['いいそうだ', 'いそうだ', 'よくそうだ'],
            stepVi: 'Ngoại lệ đặc biệt của いい (tốt): いい → よさ + そうだ → よさそうだ!',
            stepEn: 'Special exception: いい → よさそうだ (looks good)!',
            sampleJp: 'この本はとてもよさそうだ。',
          };
        }
        const stem = w.word.slice(0, -1);
        const stemK = w.reading.slice(0, -1);
        const ans = `${stem}そうだ`;
        return {
          ansJp: ans,
          ansKana: `${stemK}そうだ`,
          distractors: [`${w.word}そうだ`, `${stem}くそうだ`, `${stem}なそうだ`],
          stepVi: `Tính từ い khi nói "trông có vẻ" phải BỎ い (${w.word} → ${stem}) + そうだ → ${ans}`,
          stepEn: `Drop い (${stem}) + そうだ for appearance → ${ans}`,
          sampleJp: `この映画はとても${ans}。`,
        };
      }
      if (w.cls === 'na-adj') {
        const ans = `${w.word}そうだ`;
        return {
          ansJp: ans,
          ansKana: `${w.reading}そうだ`,
          distractors: [`${w.word}なそうだ`, `${w.word}だそうだ`, `${w.word}のそうだ`],
          stepVi: `Tính từ な bỏ だ, ghép trực tiếp + そうだ (không thêm な) → ${ans}`,
          stepEn: `na-Adj stem (${w.word}) + そうだ directly → ${ans}`,
          sampleJp: `この町は${ans}。`,
        };
      }
      const masu = conjugateVerb(w, 'masu');
      const te = conjugateVerb(w, 'te');
      const ans = `${masu.jp}そうだ`;
      return {
        ansJp: ans,
        ansKana: `${masu.kana}そうだ`,
        distractors: [`${w.word}そうだ`, `${te.jp}そうだ`, `${masu.jp}なそうだ`],
        stepVi: `${masu.noteVi} (gốc ます) + そうだ → ${ans}`,
        stepEn: `Masu-stem (${masu.jp}) + そうだ → ${ans}`,
        sampleJp: `今にも${ans}。`,
      };
    },
  },
  {
    jlpt: 'N4',
    key: 'やすい',
    headword: 'やすい',
    vi: 'dễ làm / dễ xảy ra',
    en: 'easy to do',
    allowed: ['v1', 'v5', 'v-suru'],
    formulaLabel: 'V-ます (bỏ ます) + やすい',
    build: (w) => {
      const masu = conjugateVerb(w, 'masu');
      const te = conjugateVerb(w, 'te');
      const nai = conjugateVerb(w, 'nai-stem');
      const ta = conjugateVerb(w, 'ta');
      const ans = `${masu.jp}やすい`;
      return {
        ansJp: ans,
        ansKana: `${masu.kana}やすい`,
        distractors: [`${w.word}やすい`, `${te.jp}やすい`, `${nai.jp}やすい`, `${ta.jp}やすい`],
        stepVi: `${masu.noteVi} (gốc ます) + やすい → ${ans}`,
        stepEn: `Masu-stem (${masu.jp}) + やすい → ${ans}`,
        sampleJp: `この本はとても${ans}。`,
      };
    },
  },

  // N3
  {
    jlpt: 'N3',
    key: 'わけにはいかない',
    headword: 'わけにはいかない',
    vi: 'không thể nào làm (vì lý do xã hội/đạo đức)',
    en: 'cannot afford to / must not',
    allowed: ['v1', 'v5', 'v-suru'],
    formulaLabel: 'V-る (Nguyên mẫu) + わけにはいかない',
    build: (w) => {
      const masu = conjugateVerb(w, 'masu');
      const te = conjugateVerb(w, 'te');
      const ta = conjugateVerb(w, 'ta');
      const ans = `${w.word}わけにはいかない`;
      return {
        ansJp: ans,
        ansKana: `${w.reading}わけにはいかない`,
        distractors: [`${masu.jp}わけにはいかない`, `${te.jp}わけにはいかない`, `${ta.jp}わけにはいかない`],
        stepVi: `Giữ nguyên động từ thể từ điển (${w.word}) + わけにはいかない → ${ans}`,
        stepEn: `Dictionary form (${w.word}) + わけにはいかない → ${ans}`,
        sampleJp: `ここで${ans}。`,
      };
    },
  },
  {
    jlpt: 'N3',
    key: 'わけではない',
    headword: 'わけではない',
    vi: 'không hẳn là / không có nghĩa là',
    en: 'it does not mean that',
    allowed: ['na-adj', 'noun', 'i-adj', 'v1', 'v5'],
    formulaLabel: 'V / いA + わけではない • なA + な + わけではない • N + という/の + わけではない',
    build: (w) => {
      if (w.cls === 'na-adj') {
        const ans = `${w.word}なわけではない`;
        return {
          ansJp: ans,
          ansKana: `${w.reading}なわけではない`,
          distractors: [`${w.word}わけではない`, `${w.word}だわけではない`, `${w.word}のわけではない`],
          stepVi: `Tính từ な trước わけ (vốn là danh từ) PHẢI thêm な → ${ans}`,
          stepEn: `na-Adj + な before わけではない → ${ans}`,
          sampleJp: `${ans}が、少し気になる。`,
        };
      }
      if (w.cls === 'noun') {
        const ans = `${w.word}というわけではない`;
        return {
          ansJp: ans,
          ansKana: `${w.reading}というわけではない`,
          distractors: [`${w.word}わけではない`, `${w.word}なわけではない`, `${w.word}だわけではない`],
          stepVi: `Danh từ nối わけではない dùng「という」(hoặc の) → ${ans}`,
          stepEn: `Noun + というわけではない → ${ans}`,
          sampleJp: `${ans}。`,
        };
      }
      const ans = `${w.word}わけではない`;
      return {
        ansJp: ans,
        ansKana: `${w.reading}わけではない`,
        distractors: [`${w.word}なわけではない`, `${w.word}だわけではない`, `${w.word}のわけではない`],
        stepVi: `${w.posVi} giữ nguyên dạng thường (${w.word}) + わけではない → ${ans}`,
        stepEn: `Plain form (${w.word}) + わけではない → ${ans}`,
        sampleJp: `${ans}が、気をつけたい。`,
      };
    },
  },
  {
    jlpt: 'N3',
    key: 'にとって',
    headword: 'にとって',
    vi: 'đối với (lập trường của ai/cái gì)',
    en: 'for / to (from standpoint of)',
    allowed: ['noun'],
    formulaLabel: 'Danh từ + にとって',
    build: (w) => {
      const ans = `${w.word}にとって`;
      return {
        ansJp: ans,
        ansKana: `${w.reading}にとって`,
        distractors: [`${w.word}のにとって`, `${w.word}なにとって`, `${w.word}でにとって`],
        stepVi: `Danh từ (${w.word}) ghép trực tiếp + にとって (không thêm の/な) → ${ans}`,
        stepEn: `Noun (${w.word}) + にとって directly → ${ans}`,
        sampleJp: `${ans}、これは大事な経験だ。`,
      };
    },
  },
  {
    jlpt: 'N3',
    key: 'うちに',
    headword: 'うちに',
    vi: 'tranh thủ lúc còn ... (trước khi thay đổi)',
    en: 'while / before it changes',
    allowed: ['i-adj', 'na-adj', 'noun'],
    formulaLabel: 'いA + うちに • なA + な + うちに • N + の + うちに',
    build: (w) => {
      if (w.cls === 'noun') {
        const ans = `${w.word}のうちに`;
        return {
          ansJp: ans,
          ansKana: `${w.reading}のうちに`,
          distractors: [`${w.word}うちに`, `${w.word}なうちに`, `${w.word}だうちに`],
          stepVi: `Danh từ nối với うちに (danh từ chỉ khoảng thời gian) PHẢI thêm の → ${ans}`,
          stepEn: `Noun + の + うちに → ${ans}`,
          sampleJp: `${ans}、済ませておこう。`,
        };
      }
      if (w.cls === 'na-adj') {
        const ans = `${w.word}なうちに`;
        return {
          ansJp: ans,
          ansKana: `${w.reading}なうちに`,
          distractors: [`${w.word}うちに`, `${w.word}のうちに`, `${w.word}だうちに`],
          stepVi: `Tính từ な nối うちに thêm な → ${ans}`,
          stepEn: `na-Adj + な + うちに → ${ans}`,
          sampleJp: `${ans}、勉強しておきたい。`,
        };
      }
      const ans = `${w.word}うちに`;
      const stem = w.word === 'いい' ? 'よ' : w.word.slice(0, -1);
      return {
        ansJp: ans,
        ansKana: `${w.reading}うちに`,
        distractors: [`${w.word}のうちに`, `${w.word}なうちに`, `${stem}くうちに`],
        stepVi: `Tính từ い giữ nguyên い + うちに → ${ans}`,
        stepEn: `i-Adj + うちに directly → ${ans}`,
        sampleJp: `${ans}、やってしまおう。`,
      };
    },
  },

  // N2
  {
    jlpt: 'N2',
    key: 'にもかかわらず',
    headword: 'にもかかわらず',
    vi: 'mặc dù / bất chấp (trang trọng)',
    en: 'despite / in spite of',
    allowed: ['noun', 'na-adj', 'i-adj', 'v1', 'v5'],
    formulaLabel: 'N / なA (bỏ だ) + にもかかわらず • V / いA (thể thường) + にもかかわらず',
    build: (w) => {
      if (w.cls === 'noun' || w.cls === 'na-adj') {
        const ans = `${w.word}にもかかわらず`;
        return {
          ansJp: ans,
          ansKana: `${w.reading}にもかかわらず`,
          distractors: [`${w.word}のにもかかわらず`, `${w.word}なにもかかわらず`, `${w.word}だにもかかわらず`],
          stepVi: `${w.posVi} nối にもかかわらず KHÔNG dùng だ/の/な (hoặc dùng である) → ${ans}`,
          stepEn: `${w.posEn} connects directly (no だ/の) + にもかかわらず → ${ans}`,
          sampleJp: `${ans}、予定通り実施された。`,
        };
      }
      const ans = `${w.word}にもかかわらず`;
      return {
        ansJp: ans,
        ansKana: `${w.reading}にもかかわらず`,
        distractors: [`${w.word}のにもかかわらず`, `${w.word}なにもかかわらず`, `${w.word}だにもかかわらず`],
        stepVi: `${w.posVi} thể thường (${w.word}) + にもかかわらず → ${ans}`,
        stepEn: `Plain form (${w.word}) + にもかかわらず → ${ans}`,
        sampleJp: `${ans}、彼は毎日続けた。`,
      };
    },
  },
  {
    jlpt: 'N2',
    key: 'ざるを得ない',
    headword: 'ざるを得ない',
    vi: 'đành phải / không còn cách nào khác ngoài',
    en: 'cannot help / have no choice but to',
    allowed: ['v1', 'v5', 'v-suru'],
    formulaLabel: 'V-ない (bỏ ない) + ざるを得ない • Ngoại lệ: する → せざるを得ない',
    build: (w) => {
      if (w.cls === 'v-suru') {
        const prefix = w.word.slice(0, -2);
        const prefixK = w.reading.slice(0, -2);
        const ans = `${prefix}せざるを得ない`;
        return {
          ansJp: ans,
          ansKana: `${prefixK}せざるをえない`,
          distractors: [`${prefix}しざるを得ない`, `${w.word}ざるを得ない`, `${prefix}さざるを得ない`],
          stepVi: `Ngoại lệ kinh điển JLPT N2: する KHÔNG đổi thành し mà đổi thành「せ」+ ざるを得ない → ${ans}!`,
          stepEn: `Classic N2 exception: する → せざるを得ない → ${ans}!`,
          sampleJp: `試験前なので${ans}。`,
        };
      }
      const stem = conjugateVerb(w, 'nai-stem');
      const masu = conjugateVerb(w, 'masu');
      const te = conjugateVerb(w, 'te');
      const ta = conjugateVerb(w, 'ta');
      const ans = `${stem.jp}ざるを得ない`;
      return {
        ansJp: ans,
        ansKana: `${stem.kana}ざるをえない`,
        distractors: [
          `${w.word}ざるを得ない`,
          `${masu.jp}ざるを得ない`,
          `${te.jp}ざるを得ない`,
          `${ta.jp}ざるを得ない`,
        ],
        stepVi: `${stem.noteVi} (gốc thể ない) + ざるを得ない → ${ans}`,
        stepEn: `Nai-stem (${stem.jp}) + ざるを得ない → ${ans}`,
        sampleJp: `状況を考えると、${ans}。`,
      };
    },
  },
  {
    jlpt: 'N2',
    key: 'かねない',
    headword: 'かねない',
    vi: 'có nguy cơ / hoàn toàn có khả năng (tiêu cực)',
    en: 'might / risk of (negative outcome)',
    allowed: ['v1', 'v5', 'v-suru'],
    formulaLabel: 'V-ます (bỏ ます) + かねない',
    build: (w) => {
      const masu = conjugateVerb(w, 'masu');
      const nai = conjugateVerb(w, 'nai-stem');
      const te = conjugateVerb(w, 'te');
      const ta = conjugateVerb(w, 'ta');
      const ans = `${masu.jp}かねない`;
      return {
        ansJp: ans,
        ansKana: `${masu.kana}かねない`,
        distractors: [
          `${w.word}かねない`,
          `${nai.jp}かねない`,
          `${te.jp}かねない`,
          `${ta.jp}かねない`,
        ],
        stepVi: `${masu.noteVi} (gốc thể ます) + かねない → ${ans}`,
        stepEn: `Masu-stem (${masu.jp}) + かねない → ${ans}`,
        sampleJp: `油断すると、大切なことを${ans}。`,
      };
    },
  },
  {
    jlpt: 'N2',
    key: 'に違いない',
    headword: 'に違いない',
    vi: 'chắc chắn là / không sai vào đâu được',
    en: 'must be / no doubt',
    allowed: ['noun', 'na-adj', 'i-adj', 'v1', 'v5'],
    formulaLabel: 'V / いA (thể thường) + に違いない • N / なA (bỏ だ) + に違いない',
    build: (w) => {
      const ans = `${w.word}に違いない`;
      return {
        ansJp: ans,
        ansKana: `${w.reading}にちがいない`,
        distractors: [`${w.word}のに違いない`, `${w.word}なに違いない`, `${w.word}だに違いない`],
        stepVi: `${w.posVi} nối trực tiếp (${w.word}, bỏ だ) + に違いない → ${ans}`,
        stepEn: `${w.posEn} plain (drop だ) + に違いない → ${ans}`,
        sampleJp: `あの人はきっと${ans}。`,
      };
    },
  },

  // N1
  {
    jlpt: 'N1',
    key: 'を余儀なくされる',
    headword: 'を余儀なくされる',
    vi: 'buộc phải / bất đắc dĩ phải (văn viết)',
    en: 'be forced to / have no choice',
    allowed: ['noun'],
    formulaLabel: 'Danh từ + を余儀なくされる',
    build: (w) => {
      const ans = `${w.word}を余儀なくされる`;
      return {
        ansJp: ans,
        ansKana: `${w.reading}をよぎなくされる`,
        distractors: [`${w.word}の余儀なくされる`, `${w.word}に余儀なくされる`, `${w.word}が余儀なくされる`],
        stepVi: `Danh từ + trợ từ「を」+ 余儀なくされる → ${ans}`,
        stepEn: `Noun + を余儀なくされる → ${ans}`,
        sampleJp: `状況の悪化により、${ans}ことになった。`,
      };
    },
  },
  {
    jlpt: 'N1',
    key: 'ずにはいられない',
    headword: 'ずにはいられない',
    vi: 'không thể kìm lòng mà không làm',
    en: 'cannot help doing',
    allowed: ['v1', 'v5', 'v-suru'],
    formulaLabel: 'V-ない (bỏ ない) + ずにはいられない • Ngoại lệ: する → せずにはいられない',
    build: (w) => {
      if (w.cls === 'v-suru') {
        const prefix = w.word.slice(0, -2);
        const prefixK = w.reading.slice(0, -2);
        const ans = `${prefix}せずにはいられない`;
        return {
          ansJp: ans,
          ansKana: `${prefixK}せずにはいられない`,
          distractors: [`${prefix}しずにはいられない`, `${w.word}ずにはいられない`, `${prefix}さずにはいられない`],
          stepVi: `Ngoại lệ giống ざるを得ない: する →「せ」+ ずにはいられない → ${ans}`,
          stepEn: `Exception: する → せずにはいられない → ${ans}`,
          sampleJp: `それを見たら${ans}。`,
        };
      }
      const stem = conjugateVerb(w, 'nai-stem');
      const masu = conjugateVerb(w, 'masu');
      const te = conjugateVerb(w, 'te');
      const ta = conjugateVerb(w, 'ta');
      const ans = `${stem.jp}ずにはいられない`;
      return {
        ansJp: ans,
        ansKana: `${stem.kana}ずにはいられない`,
        distractors: [
          `${w.word}ずにはいられない`,
          `${masu.jp}ずにはいられない`,
          `${te.jp}ずにはいられない`,
          `${ta.jp}ずにはいられない`,
        ],
        stepVi: `${stem.noteVi} (gốc thể ない) + ずにはいられない → ${ans}`,
        stepEn: `Nai-stem (${stem.jp}) + ずにはいられない → ${ans}`,
        sampleJp: `話を聞いて${ans}。`,
      };
    },
  },
  {
    jlpt: 'N1',
    key: 'べく',
    headword: 'べく',
    vi: 'nhằm mục đích / để (văn viết trang trọng)',
    en: 'in order to (formal)',
    allowed: ['v1', 'v5', 'v-suru'],
    formulaLabel: 'V-る (Nguyên mẫu) + べく • Ngoại lệ: する → すべく / するべく',
    build: (w) => {
      const masu = conjugateVerb(w, 'masu');
      const te = conjugateVerb(w, 'te');
      const nai = conjugateVerb(w, 'nai-stem');
      const ta = conjugateVerb(w, 'ta');
      const ans = `${w.word}べく`;
      return {
        ansJp: ans,
        ansKana: `${w.reading}べく`,
        distractors: [`${masu.jp}べく`, `${te.jp}べく`, `${nai.jp}べく`, `${ta.jp}べく`],
        stepVi: `Động từ nguyên mẫu (${w.word}) + べく → ${ans}`,
        stepEn: `Verb dictionary form (${w.word}) + べく → ${ans}`,
        sampleJp: `目標を達成すべく、毎日${ans}努力している。`,
      };
    },
  },
  {
    jlpt: 'N1',
    key: '極まりない',
    headword: '極まりない',
    vi: 'vô cùng / cực kỳ (cảm xúc mạnh)',
    en: 'extremely / to the utmost',
    allowed: ['na-adj'],
    formulaLabel: 'なA (bỏ な/だ) + 極まりない',
    build: (w) => {
      const ans = `${w.word}極まりない`;
      return {
        ansJp: ans,
        ansKana: `${w.reading}きわまりない`,
        distractors: [`${w.word}な極まりない`, `${w.word}の極まりない`, `${w.word}だ極まりない`],
        stepVi: `Tính từ な bỏ な/だ, ghép trực tiếp + 極まりない → ${ans}`,
        stepEn: `na-Adj stem (${w.word}) + 極まりない directly → ${ans}`,
        sampleJp: `その態度は${ans}。`,
      };
    },
  },
];

function shuffle<T>(arr: T[]): T[] {
  const c = [...arr];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
}

export function buildConjugationDrillPool(
  jlpt: JlptLevel | 'all' = 'all',
  limit = 12
): ConjugationDrillQuestion[] {
  const matchingTemplates =
    jlpt === 'all' || jlpt === 'other'
      ? GRAMMAR_TEMPLATES
      : GRAMMAR_TEMPLATES.filter((t) => t.jlpt === jlpt);
  const templates = matchingTemplates.length > 0 ? matchingTemplates : GRAMMAR_TEMPLATES;

  const qs: ConjugationDrillQuestion[] = [];
  const shuffledT = shuffle(templates);
  let idx = 0;

  while (qs.length < limit && idx < limit * 3) {
    const tpl = shuffledT[idx % shuffledT.length];
    idx++;
    const wordCands = shuffle(USEFUL_BASE_WORDS.filter((w) => tpl.allowed.includes(w.cls)));
    const w = wordCands[0];
    if (!w) continue;
    const built = tpl.build(w);
    const id = `conj-${tpl.key}-${w.word}-${idx}`;
    if (qs.some((q) => q.grammarKey === tpl.key && q.baseWord === w.word)) continue;

    // Deduplicate distractors cleanly and guarantee 3 distinct learner-trap choices
    const distSet = new Set(built.distractors.filter((d) => d && d !== built.ansJp));
    if (distSet.size < 3) {
      const fallbacks = [
        `${w.word}${tpl.headword}`,
        `${w.word}の${tpl.headword}`,
        `${w.word}な${tpl.headword}`,
        `${w.word}だ${tpl.headword}`,
        `${w.word}て${tpl.headword}`,
        `${w.word}た${tpl.headword}`,
      ];
      for (const fb of fallbacks) {
        if (distSet.size >= 3) break;
        if (fb && fb !== built.ansJp) distSet.add(fb);
      }
    }
    const cleanDistractors = Array.from(distSet).slice(0, 3);

    qs.push({
      id,
      jlpt: tpl.jlpt,
      grammarKey: tpl.key,
      grammarHeadword: tpl.headword,
      grammarMeaningVi: tpl.vi,
      grammarMeaningEn: tpl.en,
      formulaLabel: tpl.formulaLabel,
      baseWord: w.word,
      baseReading: w.reading,
      baseMeaningVi: w.vi,
      baseMeaningEn: w.en,
      basePosLabelVi: w.posVi,
      basePosLabelEn: w.posEn,
      correctAnswer: built.ansJp,
      acceptedAnswers: Array.from(
        new Set([built.ansJp, built.ansKana, katakanaToHiragana(built.ansJp)])
      ),
      distractors: cleanDistractors,
      stepExplanationVi: built.stepVi,
      stepExplanationEn: built.stepEn,
      sampleSentenceJp: built.sampleJp,
    });
  }

  return qs;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const tmp = dp[i];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[a.length];
}

function stripDakutenAndSmall(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u3099\u309A]/g, '')
    .replace(/っ/g, 'つ')
    .replace(/ゃ/g, 'や')
    .replace(/ゅ/g, 'ゆ')
    .replace(/ょ/g, 'よ')
    .replace(/ぁ/g, 'あ')
    .replace(/ぃ/g, 'い')
    .replace(/ぅ/g, 'う')
    .replace(/ぇ/g, 'え')
    .replace(/ぉ/g, 'お');
}

const CASUAL_POLITE_EQUIV: Array<[string[], string, string]> = [
  [
    ['なきゃ', 'なくちゃ', 'なければいけない', 'なければならない', 'ねばならない'],
    'Gần đúng! Chú ý sắc thái trang trọng/đầy đủ (vd: なければならない thay vì thể rút gọn なきゃ)!',
    'Almost there! Check the formality level (full form vs casual contraction).',
  ],
  [
    ['ちゃう', 'じゃう', 'てしまう', 'でしまう', 'ちゃった', 'てしまった'],
    'Gần đúng! Câu này cần dạng đầy đủ hơn (てしまう / てしまった) hoặc kiểm tra lại thì quá khứ nhé!',
    'Almost! Try the full form (てしまう) or check past vs non-past tense.',
  ],
  [
    ['てる', 'ている', 'てた', 'ていた'],
    'Gần đúng! Hãy kiểm tra dạng đầy đủ ている / ていた thay vì rút gọn てる!',
    'Almost! Check full ている / ていた vs contracted form.',
  ],
  [
    ['んだ', 'のだ', 'んです', 'のです'],
    'Gần đúng! Kiểm tra lại độ lịch sự (だ vs です) hoặc dạng đầy đủ のだ!',
    'Almost! Check casual (だ) vs polite (です) or のだ vs んだ.',
  ],
  [
    ['のに', 'なのに', 'にもかかわらず', 'けれど', 'けれども'],
    'Gần đúng! Kiểm tra lại từ nối な hoặc mẫu trang trọng đang được hỏi nhé!',
    'Almost! Check the connector (な) or formal pattern requested.',
  ],
];

/**
 * Bunpro-style Orange "Almost there!" smart near-miss evaluator.
 * Gives learners a gentle retry hint on typos, dakuten/small-kana slips, politeness/tense differences,
 * or missing connector particles instead of punishing immediately!
 */
export function evaluateBunproNearMiss(
  rawSubmitted: string,
  acceptedAnswers: string[],
  blankAnswer: string
): NearMissFeedback {
  const normSub = normalizeReadingAnswer(rawSubmitted);
  if (!normSub || normSub.length < 2) {
    return { isNearMiss: false, messageVi: '', messageEn: '' };
  }

  const normTargets = acceptedAnswers.map((a) => normalizeReadingAnswer(a)).filter(Boolean);
  const primaryNorm = normalizeReadingAnswer(blankAnswer);

  // 1. Check casual/polite or colloquial equivalent groups
  for (const [group, vi, en] of CASUAL_POLITE_EQUIV) {
    const subHit = group.some((g) => normSub.includes(g));
    const tgtHit = normTargets.some((t) => group.some((g) => t.includes(g)));
    if (subHit && tgtHit) {
      return { isNearMiss: true, messageVi: vi, messageEn: en };
    }
  }

  // 2. Check dakuten / small-kana slip (e.g. てしまう vs でしまう, っ vs つ)
  const strippedSub = stripDakutenAndSmall(normSub);
  if (normTargets.some((t) => stripDakutenAndSmall(t) === strippedSub)) {
    return {
      isNearMiss: true,
      messageVi: 'Gần đúng rồi! Kiểm tra lại dấu tenten (゛/゜) hoặc chữ nhỏ (っ・ゃ・ゅ・ょ) nhé!',
      messageEn: 'Almost! Check dakuten (゛/゜) or small kana (っ・ゃ・ゅ・ょ).',
    };
  }

  // 3. Check polite vs plain ending mismatch (ます/です vs plain)
  if (
    (normSub.endsWith('ます') && !primaryNorm.endsWith('ます')) ||
    (normSub.endsWith('です') && !primaryNorm.endsWith('です'))
  ) {
    const trimmedPolite = normSub.replace(/(ます|です)$/, '');
    if (trimmedPolite.length >= 2 && normTargets.some((t) => t.startsWith(trimmedPolite))) {
      return {
        isNearMiss: true,
        messageVi: 'Gần đúng! Câu này dùng thể thông thường (không cần ます/です). Thử gõ lại nhé!',
        messageEn: 'Almost! This sentence expects plain form (without ます/です).',
      };
    }
  }

  // 4. Missing or extra single connector particle (な / の / だ) in conjugation drills
  const noConnSub = normSub.replace(/[なのだと]/g, '');
  const noConnTgt = primaryNorm.replace(/[なのだと]/g, '');
  if (noConnSub.length >= 3 && noConnSub === noConnTgt) {
    return {
      isNearMiss: true,
      messageVi: 'Gần đúng! Chú ý lại trợ từ nối giữa từ gốc và công thức (な / の / だ / と) nhé!',
      messageEn: 'Almost! Double-check the connector particle (な / の / だ / と) in the formula.',
    };
  }

  // 5. Close 1-character typo on longer answers (length >= 4)
  if (primaryNorm.length >= 4 && normTargets.some((t) => levenshtein(normSub, t) === 1)) {
    return {
      isNearMiss: true,
      messageVi: 'Gần đúng rồi! Bạn bị gõ nhầm đúng 1 ký tự — kiểm tra lại và gửi lại nhé!',
      messageEn: 'Almost! Just 1 character typo — double-check and try again!',
    };
  }

  // 6. Tense mismatch (e.g. typed る/ない instead of た/なかった sharing same >=65% stem)
  if (primaryNorm.length >= 4 && normSub.length >= 4) {
    const sharedPrefixLen = Math.min(primaryNorm.length, normSub.length) - 1;
    if (
      sharedPrefixLen >= 3 &&
      primaryNorm.slice(0, sharedPrefixLen) === normSub.slice(0, sharedPrefixLen)
    ) {
      return {
        isNearMiss: true,
        messageVi: 'Gần đúng! Gốc ngữ pháp đúng rồi — kiểm tra lại đuôi chia thì (hiện tại / quá khứ / phủ định) nhé!',
        messageEn: 'Almost! Right grammar stem — check the tense or ending conjugation!',
      };
    }
  }

  return { isNearMiss: false, messageVi: '', messageEn: '' };
}
