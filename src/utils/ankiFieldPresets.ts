export const ANKI_PLACEHOLDERS: Array<{ token: string; vi: string; en: string }> = [
  { token: '', vi: '— Bỏ trống —', en: '— Empty —' },
  { token: '{expression}', vi: 'Từ / Ngữ pháp ({expression})', en: 'Expression ({expression})' },
  { token: '{reading}', vi: 'Cách đọc Kana ({reading})', en: 'Reading ({reading})' },
  { token: '{furigana}', vi: 'Furigana ({furigana})', en: 'Furigana ({furigana})' },
  { token: '{meaning}', vi: 'Giải nghĩa ({meaning})', en: 'Meaning ({meaning})' },
  {
    token: '{sentence_highlighted}',
    vi: 'Câu ví dụ tô đỏ từ ({sentence_highlighted})',
    en: 'Highlighted Sentence ({sentence_highlighted})',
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
  { token: '{audio}', vi: 'Âm thanh MP3 ({audio})', en: 'Audio MP3 ({audio})' },
  { token: '{pitch_html}', vi: 'Pitch Accent màu ({pitch_html})', en: 'Pitch Accent HTML ({pitch_html})' },
  { token: '{pitch}', vi: 'Số Pitch ({pitch})', en: 'Pitch Number ({pitch})' },
  { token: '{jlpt}', vi: 'Cấp độ JLPT ({jlpt})', en: 'JLPT Level ({jlpt})' },
  { token: '{extra_examples}', vi: 'Câu ví dụ Tatoeba ({extra_examples})', en: 'Tatoeba Examples ({extra_examples})' },
  { token: '{book}', vi: 'Tên sách EPUB ({book})', en: 'Book Title ({book})' },
  { token: '{notes}', vi: 'Ghi chú ({notes})', en: 'Notes ({notes})' },
];

export function autoMapAnkiFields(fields: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  if (!fields || fields.length === 0) return map;

  if (fields.includes('Expression') && fields.includes('BackSentence') && fields.includes('PitchHtml')) {
    return {
      Expression: '{expression}',
      Reading: '{reading}',
      PitchHtml: '{pitch_html}',
      JLPT: '{jlpt}',
      Kind: '{kind}',
      Meaning: '{meaning}',
      FrontPrompt: '{sentence_highlighted}',
      BackSentence: '{sentence_highlighted}',
      TranslationVi: '{translation_vi}',
      TranslationEn: '{translation_en}',
      ExtraExamples: '{extra_examples}',
      Audio: '{audio}',
      BookSource: '{book}',
      Notes: '{notes}',
    };
  }

  if (fields.length === 2 && fields[0].toLowerCase() === 'front' && fields[1].toLowerCase() === 'back') {
    return {
      Front: '{expression}<br><br>{sentence_highlighted}',
      Back: '{reading} {pitch_html}<br><b>{meaning}</b><br><br>{translation_bilingual}<br>{audio}',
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
      f === 'front'
    ) {
      map[field] = '{expression}';
      assignedExpr = true;
    } else if (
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
      f === 'audio' ||
      f === 'sound' ||
      f === 'wordaudio' ||
      f.includes('audioclip')
    ) {
      map[field] = '{audio}';
    } else if (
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
    } else if (f.includes('sentence') || f.includes('example') || f === 'context' || f === 'frontprompt') {
      map[field] = '{sentence_highlighted}';
    } else if (
      f === 'meaning' ||
      f === 'glossary' ||
      f === 'definition' ||
      f === 'maindefinition' ||
      f === 'back' ||
      f === 'englishmeaning'
    ) {
      map[field] = '{meaning}';
    } else if (f.includes('pitch') || f.includes('accent')) {
      map[field] = f.includes('num') || f.includes('pos') ? '{pitch}' : '{pitch_html}';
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
