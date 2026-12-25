export const ANKI_PLACEHOLDERS: Array<{ token: string; vi: string; en: string }> = [
  { token: '', vi: '— Bỏ trống —', en: '— Empty —' },
  { token: '{expression}', vi: 'Từ / Ngữ pháp ({expression})', en: 'Expression ({expression})' },
  { token: '{reading}', vi: 'Cách đọc Kana ({reading})', en: 'Reading Kana ({reading})' },
  { token: '{furigana}', vi: 'Từ có Furigana ({furigana})', en: 'Word Furigana ({furigana})' },
  { token: '{meaning}', vi: 'Giải nghĩa ({meaning})', en: 'Meaning ({meaning})' },
  {
    token: '{sentence_highlighted}',
    vi: 'Câu ví dụ tô màu từ (mặt trước) ({sentence_highlighted})',
    en: 'Front Highlighted Sentence ({sentence_highlighted})',
  },
  {
    token: '{sentence_furigana}',
    vi: 'Câu ví dụ có Furigana từng Kanji (mặt sau) ({sentence_furigana})',
    en: 'Sentence with Ruby Furigana ({sentence_furigana})',
  },
  {
    token: '{sentence_anki_furigana}',
    vi: 'Câu Furigana kiểu Anki 漢字[かんじ] ({sentence_anki_furigana})',
    en: 'Anki Bracket Furigana ({sentence_anki_furigana})',
  },
  { token: '{sentence}', vi: 'Câu ví dụ gốc ({sentence})', en: 'Plain Sentence ({sentence})' },
  { token: '{sentence_cloze}', vi: 'Câu điền khuyết ({sentence_cloze})', en: 'Cloze Sentence ({sentence_cloze})' },
  {
    token: '{translation_bilingual}',
    vi: 'Dịch song ngữ VI+EN ({translation_bilingual})',
    en: 'Bilingual VI+EN ({translation_bilingual})',
  },
  { token: '{translation_vi}', vi: 'Bản dịch Tiếng Việt ({translation_vi})', en: 'Vietnamese ({translation_vi})' },
  { token: '{translation_en}', vi: 'Bản dịch Tiếng Anh ({translation_en})', en: 'English ({translation_en})' },
  { token: '{word_audio}', vi: '🔊 Âm thanh TỪ VỰNG riêng ({word_audio})', en: '🔊 Word Audio ONLY ({word_audio})' },
  { token: '{sentence_audio}', vi: '🔊 Âm thanh CẢ CÂU ({sentence_audio})', en: '🔊 Sentence Audio ({sentence_audio})' },
  { token: '{audio}', vi: '🔊 Cả 2 âm thanh Từ + Câu ({audio})', en: '🔊 Both Word + Sentence Audio ({audio})' },
  { token: '{pitch}', vi: 'Số Pitch ({pitch})', en: 'Pitch Number ({pitch})' },
  { token: '{pitch_html}', vi: 'Pitch Accent màu ({pitch_html})', en: 'Pitch Accent HTML ({pitch_html})' },
  { token: '{jlpt}', vi: 'Cấp độ JLPT ({jlpt})', en: 'JLPT Level ({jlpt})' },
  { token: '{extra_examples}', vi: 'Câu ví dụ Tatoeba ({extra_examples})', en: 'Tatoeba Examples ({extra_examples})' },
  { token: '{book}', vi: 'Tên sách EPUB ({book})', en: 'Book Title ({book})' },
  { token: '{notes}', vi: 'Ghi chú ({notes})', en: 'Notes ({notes})' },
];

export function autoMapAnkiFields(fields: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  if (!fields || fields.length === 0) return map;

  // Ttsu Immersion Pro (Core10k Editorial Dark Serif)
  if (fields.includes('Expression') && fields.includes('BackSentenceFurigana') && fields.includes('WordAudio')) {
    return {
      Expression: '{expression}',
      Reading: '{reading}',
      Meaning: '{meaning}',
      FrontPrompt: '{sentence_highlighted}',
      BackSentenceFurigana: '{sentence_furigana}',
      TranslationVi: '{translation_vi}',
      TranslationEn: '{translation_en}',
      WordAudio: '{word_audio}',
      SentenceAudio: '{sentence_audio}',
      Pitch: '{pitch}',
      JLPT: '{jlpt}',
      Kind: '{kind}',
      BookSource: '{book}',
      Notes: '{notes}',
    };
  }

  // Legacy Ttsu Immersion Pro
  if (fields.includes('Expression') && fields.includes('BackSentence')) {
    return {
      Expression: '{expression}',
      Reading: '{reading}',
      PitchHtml: '{pitch}',
      JLPT: '{jlpt}',
      Kind: '{kind}',
      Meaning: '{meaning}',
      FrontPrompt: '{sentence_highlighted}',
      BackSentence: '{sentence_furigana}',
      TranslationVi: '{translation_vi}',
      TranslationEn: '{translation_en}',
      ExtraExamples: '{extra_examples}',
      Audio: '{word_audio}',
      WordAudio: '{word_audio}',
      SentenceAudio: '{sentence_audio}',
      BookSource: '{book}',
      Notes: '{notes}',
    };
  }

  // Basic 2-field Anki Note Type — clean Core10k editorial layout with BOTH Word + Sentence audio!
  if (fields.length === 2 && fields[0].toLowerCase() === 'front' && fields[1].toLowerCase() === 'back') {
    return {
      Front: '{basic_front}',
      Back: '{basic_back}',
    };
  }

  let assignedExpr = false;
  for (const field of fields) {
    const f = field.toLowerCase().replace(/[\s_-]+/g, '');
    if (
      f === 'expression' ||
      f === 'word' ||
      f === 'vocab' ||
      f === 'vocabulary' ||
      f === 'targetword' ||
      f === 'kanji' ||
      f === 'vocabkanji' ||
      f === 'front'
    ) {
      map[field] = '{expression}';
      assignedExpr = true;
    } else if (
      f === 'vocabfurigana' ||
      f === 'furigana' ||
      f === 'wordreading' ||
      f === 'reading' ||
      f === 'kana' ||
      f === 'hiragana' ||
      f === 'vocabkana'
    ) {
      map[field] = f.includes('furigana') ? '{furigana}' : '{reading}';
    } else if (
      f.includes('sentenceaudio') ||
      f.includes('sentaudio') ||
      f.includes('exampleaudio')
    ) {
      map[field] = '{sentence_audio}';
    } else if (
      f.includes('wordaudio') ||
      f.includes('vocabaudio') ||
      f === 'audio' ||
      f === 'sound' ||
      f.includes('audioclip')
    ) {
      map[field] = '{word_audio}';
    } else if (
      f.includes('sentfurigana') ||
      f.includes('sentencefurigana') ||
      f.includes('sentkana') ||
      f === 'backsentencefurigana'
    ) {
      map[field] = '{sentence_furigana}';
    } else if (
      f.includes('senteng') ||
      f.includes('sentencemeaning') ||
      f.includes('sentenceeng') ||
      f === 'translationen' ||
      f === 'english'
    ) {
      map[field] = '{translation_en}';
    } else if (f.includes('translationvi') || f.includes('vietnamese')) {
      map[field] = '{translation_vi}';
    } else if (f.includes('translation')) {
      map[field] = '{translation_bilingual}';
    } else if (
      f === 'sentkanji' ||
      f.includes('sentence') ||
      f.includes('example') ||
      f === 'context' ||
      f === 'frontprompt'
    ) {
      map[field] = '{sentence_highlighted}';
    } else if (
      f === 'meaning' ||
      f === 'glossary' ||
      f === 'definition' ||
      f === 'maindefinition' ||
      f === 'vocabeng' ||
      f === 'back' ||
      f === 'englishmeaning'
    ) {
      map[field] = '{meaning}';
    } else if (f.includes('pitch') || f.includes('accent')) {
      map[field] = '{pitch}';
    } else if (f === 'jlpt' || f === 'level') {
      map[field] = '{jlpt}';
    } else if (f.includes('book') || f.includes('source') || f === 'miscinfo') {
      map[field] = '{book}';
    } else if (f.includes('note') || f.includes('hint')) {
      map[field] = '{notes}';
    } else {
      map[field] = '';
    }
  }

  if (!assignedExpr && !map[fields[0]]) {
    map[fields[0]] = '{expression}';
  }
  return map;
}
