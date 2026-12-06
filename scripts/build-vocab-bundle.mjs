/**
 * Compiles the 4 top-recommended open-source Japanese vocabulary dictionaries into a
 * single ultra-fast, compact offline bundle (`vocab-bundle.json.gz`):
 *   1. JMdict Simplified with Tatoeba Example Sentences (scriptin/jmdict-simplified)
 *   2. JLPT Vocabulary Level Tags N5-N1 (stephenmk/yomitan-jlpt-vocab)
 *   3. Kanjium Pitch Accent Database (toasted-nutbread/yomichan-pitch-accent-dictionary)
 *   4. KANJIDIC2 English Kanji Dictionary (yomidevs/jmdict-yomitan)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DICT_DIR = path.resolve(__dirname, '../resources/dictionaries');
const OUT_BUNDLE = path.join(DICT_DIR, 'vocab-bundle.json.gz');

const JLPT_RANK = { N5: 5, N4: 4, N3: 3, N2: 2, N1: 1 };

async function loadJlptMap() {
  const zipPath = path.join(DICT_DIR, 'jlpt-vocab.zip');
  const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
  const map = new Map(); // key: "term|reading" and "term" -> "N5".."N1"
  const files = Object.keys(zip.files).filter((f) => /^term_meta_bank_\d+\.json$/.test(f));

  const setIfEasier = (k, lvl) => {
    const prev = map.get(k);
    if (!prev || (JLPT_RANK[lvl] || 0) > (JLPT_RANK[prev] || 0)) {
      map.set(k, lvl);
    }
  };

  for (const f of files) {
    const arr = JSON.parse(await zip.files[f].async('string'));
    for (const row of arr) {
      const term = row[0];
      const meta = row[2];
      const reading = meta?.reading || '';
      const displayVal = meta?.frequency?.displayValue || meta?.displayValue || '';
      const m = String(displayVal).match(/^N[1-5]$/);
      if (!m) continue;
      const lvl = m[0];
      if (reading) setIfEasier(`${term}|${reading}`, lvl);
      setIfEasier(term, lvl);
      if (reading && reading !== term) {
        // Keep reading-only fallback only if not already mapped
        if (!map.has(`r:${reading}`)) map.set(`r:${reading}`, lvl);
      }
    }
  }
  return map;
}

async function loadPitchMap() {
  const zipPath = path.join(DICT_DIR, 'kanjium-pitch-accents.zip');
  const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
  const map = new Map(); // "term|reading" -> number[]
  const files = Object.keys(zip.files).filter((f) => /^term_meta_bank_\d+\.json$/.test(f));

  for (const f of files) {
    const arr = JSON.parse(await zip.files[f].async('string'));
    for (const row of arr) {
      const term = row[0];
      const meta = row[2];
      if (!meta || !Array.isArray(meta.pitches)) continue;
      const reading = meta.reading || '';
      const positions = [...new Set(meta.pitches.map((p) => p.position).filter((n) => typeof n === 'number'))];
      if (positions.length === 0) continue;
      const k = `${term}|${reading}`;
      if (!map.has(k)) map.set(k, positions);
      if (!map.has(term)) map.set(term, positions);
    }
  }
  return map;
}

async function loadKanjidic() {
  const zipPath = path.join(DICT_DIR, 'kanjidic-english.zip');
  const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
  const kanjiObj = {}; // char -> [on, kun, meanings[], jlpt, strokes]
  const files = Object.keys(zip.files).filter((f) => /^kanji_bank_\d+\.json$/.test(f));

  for (const f of files) {
    const arr = JSON.parse(await zip.files[f].async('string'));
    for (const row of arr) {
      const ch = row[0];
      const on = row[1] || '';
      const kun = row[2] || '';
      const meanings = Array.isArray(row[4]) ? row[4].slice(0, 5) : [];
      const stats = row[5] || {};
      const jlpt = stats.jlpt ? `N${stats.jlpt}` : '';
      const strokes = stats.strokes ? Number(stats.strokes) : 0;
      if (ch && meanings.length > 0) {
        kanjiObj[ch] = [on, kun, meanings, jlpt, strokes];
      }
    }
  }
  return kanjiObj;
}

async function compileAll() {
  console.log('1/4 Loading JLPT vocab tags...');
  const jlptMap = await loadJlptMap();
  console.log(`    JLPT keys: ${jlptMap.size}`);

  console.log('2/4 Loading Kanjium pitch accents...');
  const pitchMap = await loadPitchMap();
  console.log(`    Pitch keys: ${pitchMap.size}`);

  console.log('3/4 Loading KANJIDIC2 English...');
  const kanjiMap = await loadKanjidic();
  console.log(`    Kanji entries: ${Object.keys(kanjiMap).length}`);

  console.log('4/4 Streaming JMdict Simplified + Tatoeba Examples...');
  const jmdictZipPath = path.join(DICT_DIR, 'jmdict-examples-eng.json.zip');
  const jmdictZip = await JSZip.loadAsync(fs.readFileSync(jmdictZipPath));
  const jsonFileName = Object.keys(jmdictZip.files).find((f) => f.endsWith('.json'));
  if (!jsonFileName) throw new Error('Missing JSON inside jmdict-examples-eng.json.zip');

  const stream = jmdictZip.files[jsonFileName].nodeStream();
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  const entries = [];
  let dictDate = '';
  let dictVersion = '';
  let exampleWordCount = 0;
  let jlptMatchedCount = 0;

  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!dictDate && line.startsWith('"dictDate"')) {
      dictDate = line.match(/"dictDate"\s*:\s*"([^"]+)"/)?.[1] || '';
      continue;
    }
    if (!dictVersion && line.startsWith('"version"')) {
      dictVersion = line.match(/"version"\s*:\s*"([^"]+)"/)?.[1] || '';
      continue;
    }
    if (!line.startsWith('{"id":')) continue;

    const cleanLine = line.endsWith(',') ? line.slice(0, -1) : line;
    let obj;
    try {
      obj = JSON.parse(cleanLine);
    } catch {
      continue;
    }

    const kanjiForms = (obj.kanji || []).map((k) => k.text).filter(Boolean);
    const kanaForms = (obj.kana || []).map((k) => k.text).filter(Boolean);
    const isCommon =
      (obj.kanji || []).some((k) => k.common) || (obj.kana || []).some((k) => k.common);

    const headword = kanjiForms[0] || kanaForms[0] || '';
    const reading = kanaForms[0] || '';
    if (!headword) continue;

    // Collect senses (compact) and real Tatoeba examples
    const senses = [];
    const examples = [];
    const seenExamples = new Set();

    for (const s of obj.sense || []) {
      const glosses = (s.gloss || [])
        .map((g) => g.text)
        .filter(Boolean)
        .slice(0, 6);
      if (glosses.length > 0 && senses.length < 6) {
        const pos = (s.partOfSpeech || []).slice(0, 3);
        senses.push([pos, glosses]);
      }

      if (Array.isArray(s.examples) && examples.length < 4) {
        for (const ex of s.examples) {
          if (examples.length >= 4) break;
          const jp = (ex.sentences || []).find((sn) => sn.lang === 'jpn')?.text;
          const en = (ex.sentences || []).find((sn) => sn.lang === 'eng')?.text;
          if (jp && en && !seenExamples.has(jp)) {
            seenExamples.add(jp);
            examples.push([jp, en, ex.text || headword]);
          }
        }
      }
    }

    if (senses.length === 0) continue;

    // Resolve JLPT level across headword/reading and alt forms
    let jlpt = '';
    const tryJlpt = (t, r) => {
      if (jlpt) return;
      if (t && r && jlptMap.has(`${t}|${r}`)) jlpt = jlptMap.get(`${t}|${r}`);
      else if (t && jlptMap.has(t)) jlpt = jlptMap.get(t);
    };
    tryJlpt(headword, reading);
    for (const kf of kanjiForms) {
      for (const rf of kanaForms) tryJlpt(kf, rf);
    }
    if (!jlpt && kanjiForms.length === 0) {
      for (const rf of kanaForms) tryJlpt(rf, rf);
    }
    if (jlpt) jlptMatchedCount++;
    if (examples.length > 0) exampleWordCount++;

    // Resolve Kanjium pitch accent
    let pitch = pitchMap.get(`${headword}|${reading}`) || pitchMap.get(headword) || pitchMap.get(reading) || [];

    // Alternate lookup forms (deduped)
    const altForms = [];
    const seenAlt = new Set([headword, reading]);
    for (const f of [...kanjiForms, ...kanaForms]) {
      if (f && !seenAlt.has(f)) {
        seenAlt.add(f);
        altForms.push(f);
      }
    }

    // Compact tuple:
    // [0:id, 1:headword, 2:reading, 3:altForms, 4:common(0/1), 5:jlpt, 6:pitch[], 7:senses[], 8:examples[]]
    entries.push([
      obj.id,
      headword,
      reading,
      altForms,
      isCommon ? 1 : 0,
      jlpt,
      pitch,
      senses,
      examples,
    ]);
  }

  const bundle = {
    version: 1,
    meta: {
      title: 'JMdict + Tatoeba Examples + JLPT + Kanjium Pitch + KANJIDIC2',
      jmdictVersion: `${dictVersion} (${dictDate})`,
      entryCount: entries.length,
      jlptEntryCount: jlptMatchedCount,
      exampleWordCount,
      kanjiCount: Object.keys(kanjiMap).length,
      sources: [
        'JMdict / EDRDG (via jmdict-simplified)',
        'Tatoeba / Tanaka Corpus Bilingual Examples',
        'JLPT Vocabulary Tags (stephenmk / Jonathan Waller)',
        'Kanjium Pitch Accent Database',
        'KANJIDIC2 English',
      ],
    },
    entries,
    kanji: kanjiMap,
  };

  console.log(`Compressing ${entries.length.toLocaleString()} entries (${jlptMatchedCount.toLocaleString()} JLPT tagged, ${exampleWordCount.toLocaleString()} with real Tatoeba examples)...`);
  const jsonBuf = Buffer.from(JSON.stringify(bundle), 'utf8');
  const gzBuf = zlib.gzipSync(jsonBuf, { level: 9 });
  fs.writeFileSync(OUT_BUNDLE, gzBuf);
  console.log(
    `Saved ${OUT_BUNDLE}: ${(gzBuf.length / 1048576).toFixed(2)} MB gzipped (from ${(jsonBuf.length / 1048576).toFixed(2)} MB JSON)`
  );
}

compileAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
