import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import {
  computeRetrievability,
  createInitialSchedule,
  DEFAULT_FSRS6_WEIGHTS,
  DEFAULT_FSRS_PARAMS,
  previewAllRatings,
  scheduleReview,
} from '../electron/srs/fsrs';
import { SrsStore } from '../electron/srs/srsStore';
import { buildPitchAccentHtml, exportAnkiApkgBuffer } from '../electron/srs/apkgExporter';
import { StudyStore } from '../electron/storage/studyStore';
import { JapaneseAudioEngine } from '../electron/audio/ttsEngine';
import { cleanTextForSpeech, extractFocusedSentence } from '../src/utils/contextSnippet';
import JSZip from 'jszip';
import initSqlJs from 'sql.js';

describe('FSRS-5 Immersion SRS Engine & Japanese Neural Audio', () => {
  it('computes FSRS-5 stability, retrievability decay, intervals, and leech detection', () => {
    const t0 = 1_700_000_000_000;
    let card = createInitialSchedule(t0);

    const previews = previewAllRatings(card, DEFAULT_FSRS_PARAMS, t0);
    expect(previews[1]).toBe('1m');
    expect(previews[3]).toBe('10m');
    expect(previews[4]).toMatch(/d$/);

    // Rate Easy -> graduates immediately to Review
    const r1 = scheduleReview(card, 4, DEFAULT_FSRS_PARAMS, t0, true);
    card = r1.schedule;
    expect(card.state).toBe('review');
    expect(card.scheduledDays).toBeGreaterThanOrEqual(5);

    // Retrievability right after review ~1.0, drops over scheduledDays toward ~0.90
    const rNow = computeRetrievability(card, t0);
    const rAtDue = computeRetrievability(card, t0 + card.scheduledDays * 86_400_000);
    expect(rNow).toBeCloseTo(1, 2);
    expect(rAtDue).toBeLessThan(0.95);
    expect(rAtDue).toBeGreaterThan(0.82);

    // Good review at due date increases stability further
    const prevS = card.stability;
    const r2 = scheduleReview(card, 3, DEFAULT_FSRS_PARAMS, t0 + card.scheduledDays * 86_400_000, true);
    expect(r2.schedule.stability).toBeGreaterThan(prevS);

    // Simulate repeated lapses -> Leech flag triggers at threshold
    let lapsed = r2.schedule;
    const params = { ...DEFAULT_FSRS_PARAMS, leechThreshold: 2 };
    lapsed = scheduleReview(lapsed, 1, params, t0 + 30 * 86_400_000, true).schedule;
    expect(lapsed.state).toBe('relearning');
    expect(lapsed.lapses).toBe(1);
    lapsed.state = 'review';
    lapsed = scheduleReview(lapsed, 1, params, t0 + 35 * 86_400_000, true).schedule;
    expect(lapsed.lapses).toBe(2);
    expect(lapsed.isLeech).toBe(true);
  });

  it('persists mined cards, computes retention analytics, and exports Anki TSV', () => {
    const tmpDir = path.join(os.tmpdir(), `ttsu-srs-test-${Date.now()}`);
    const store = new SrsStore(tmpDir);

    const decks = store.getDecks();
    expect(decks.length).toBe(1);

    const added1 = store.addCard({
      kind: 'grammar',
      sourceKey: 'grammar:にもかかわらず',
      expression: 'にもかかわらず',
      jlpt: 'N2',
      meaning: 'despite; in spite of',
      sentenceJp: '強い雨が降っているにもかかわらず、図書館には人が集まっていた。',
      sentenceEn: 'Despite the heavy rain, people had gathered at the library.',
      bookTitle: '雨の日の図書館',
    });
    expect(added1.alreadyExisted).toBe(false);
    expect(added1.card.mode).toBe('cloze');

    // Dedup check
    const addedDup = store.addCard({
      kind: 'grammar',
      sourceKey: 'grammar:にもかかわらず',
      expression: 'にもかかわらず',
      meaning: 'despite; in spite of',
    });
    expect(addedDup.alreadyExisted).toBe(true);

    const queue = store.getDueQueue(decks[0].id);
    expect(queue.length).toBe(1);

    const rev = store.submitReview(added1.card.id, 4, 2200);
    expect(rev).not.toBeNull();
    expect(rev!.card.schedule.state).toBe('review');

    const analytics = store.getAnalytics(decks[0].id);
    expect(analytics.totalCards).toBe(1);
    expect(analytics.reviewedToday).toBe(1);
    expect(analytics.streakDays).toBeGreaterThanOrEqual(1);
    expect(analytics.jlptMastery.N2.total).toBe(1);
    expect(analytics.forecast14d.length).toBe(14);
    expect(analytics.heatmap60d.length).toBe(60);

    const tsv = store.exportAnkiTsv(decks[0].id);
    expect(tsv).toContain('にもかかわらず');
    expect(tsv).toContain('despite; in spite of');

    // Verify full Deck editing (name, description, FSRS params)
    const updatedDeck = store.updateDeck(decks[0].id, {
      name: 'LN N2 Immersion',
      description: 'Mined from Yoru Sumino',
      desiredRetention: 0.93,
      dailyNewLimit: 30,
      dailyReviewLimit: 250,
    });
    expect(updatedDeck?.name).toBe('LN N2 Immersion');
    expect(updatedDeck?.description).toBe('Mined from Yoru Sumino');
    expect(updatedDeck?.params.desiredRetention).toBe(0.93);

    // Verify full Card editing (expression, sentenceVi, notes) + permanent bulk delete
    const added2 = store.addCard({
      kind: 'vocab',
      sourceKey: 'vocab:1001',
      expression: '図書館',
      reading: 'としょかん',
      jlpt: 'N5',
      meaning: 'library',
      sentenceJp: '図書館へ行く。',
      sentenceVi: 'Đi đến thư viện.',
    });
    const editedCard = store.updateCard(added2.card.id, {
      meaning: 'thư viện / library',
      sentenceVi: 'Tôi đi đến thư viện.',
      notes: 'N5 core word',
    });
    expect(editedCard?.meaning).toBe('thư viện / library');
    expect(editedCard?.sentenceVi).toBe('Tôi đi đến thư viện.');

    const deletedCount = store.deleteCards([added1.card.id, added2.card.id]);
    expect(deletedCount).toBe(2);
    expect(store.getCards(decks[0].id).length).toBe(0);
    // Ensure logs for permanently deleted cards are purged cleanly
    expect(store.getAnalytics(decks[0].id).reviewedToday).toBe(0);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('synthesizes Japanese anime-female neural pronunciation audio and caches offline', async () => {
    const tmpDir = path.join(os.tmpdir(), `ttsu-audio-test-${Date.now()}`);
    const audio = new JapaneseAudioEngine(tmpDir);

    const first = await audio.speak(
      { text: '図書館', reading: 'としょかん', isSingleWord: true },
      { preset: 'anime-female', speed: 1.0, pitchShift: 0 }
    );
    expect(first.dataUrl.startsWith('data:audio/')).toBe(true);
    expect(first.dataUrl.length).toBeGreaterThan(2000);
    expect(first.cached).toBe(false);

    const second = await audio.speak(
      { text: '図書館', reading: 'としょかん', isSingleWord: true },
      { preset: 'anime-female', speed: 1.0, pitchShift: 0 }
    );
    expect(second.cached).toBe(true);
    expect(second.dataUrl).toBe(first.dataUrl);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  }, 20_000);

  it('merges cross-device JSON backup cleanly without losing newer FSRS progress', () => {
    const dirA = path.join(os.tmpdir(), `ttsu-sync-a-${Date.now()}`);
    const dirB = path.join(os.tmpdir(), `ttsu-sync-b-${Date.now()}`);
    const srsA = new SrsStore(dirA);
    const srsB = new SrsStore(dirB);
    const studyA = new StudyStore(dirA);
    const studyB = new StudyStore(dirB);

    // Device A (Windows): mines card 1, reviews it, marks grammar known
    const deckA = srsA.createDeck({ name: 'LN Desktop' });
    const c1 = srsA.addCard({
      deckId: deckA.id,
      kind: 'vocab',
      sourceKey: 'vocab:555',
      expression: '約束',
      reading: 'やくそく',
      jlpt: 'N4',
      meaning: 'promise',
      sentenceJp: '大切な約束を守った。',
      sentenceVi: 'Đã giữ lời hứa quan trọng.',
    }).card;
    srsA.submitReview(c1.id, 4, 1500);
    studyA.setStatus('にもかかわらず', 'known');
    studyA.setVocabStatus('555', 'learning');

    // Device B (Android): mines card 2, exports backup, then imports Device A backup
    srsB.addCard({
      kind: 'grammar',
      sourceKey: 'grammar:わけにはいかない',
      expression: 'わけにはいかない',
      jlpt: 'N2',
      meaning: 'cannot afford to',
    });
    studyB.setStatus('わけにはいかない', 'saved');

    const exportedA = srsA.exportRawData();
    const srsMerge = srsB.importMergeData(exportedA);
    const statusMerge = studyB.mergeStatuses(studyA.getStatuses(), studyA.getVocabStatuses());

    expect(srsMerge.addedDecks).toBe(1);
    expect(srsMerge.addedCards).toBe(1);
    expect(srsMerge.addedLogs).toBe(1);
    expect(statusMerge.mergedGrammar).toBe(1);
    expect(statusMerge.mergedVocab).toBe(1);

    // Both cards exist on Device B now, and re-importing is idempotent
    expect(srsB.getCards().length).toBe(2);
    expect(studyB.getStatuses()['にもかかわらず']).toBe('known');
    expect(studyB.getStatuses()['わけにはいかない']).toBe('saved');

    const secondImport = srsB.importMergeData(exportedA);
    expect(secondImport.addedCards).toBe(0);
    expect(secondImport.addedLogs).toBe(0);

    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  });

  it('supports FSRS-6 21-param weights, Undo/Bury, and exports a valid native .apkg Anki deck', async () => {
    expect(DEFAULT_FSRS6_WEIGHTS.length).toBe(21);

    const tmpDir = path.join(os.tmpdir(), `ttsu-apkg-test-${Date.now()}`);
    const store = new SrsStore(tmpDir);
    const deck = store.getDecks()[0];

    const c1 = store.addCard({
      deckId: deck.id,
      kind: 'vocab',
      sourceKey: 'vocab:777',
      expression: '図書館',
      reading: 'としょかん',
      jlpt: 'N5',
      pitch: [2],
      meaning: 'library',
      sentenceJp: '古い図書館には多くの人が集まっていた。',
      sentenceVi: 'Rất nhiều người đã tụ tập tại thư viện cũ.',
      sentenceEn: 'Many people had gathered at the old library.',
      extraExamples: [{ jp: '図書館で本を借りる。', en: 'I borrow books at the library.' }],
      bookTitle: '雨の日の図書館',
    }).card;

    const c2 = store.addCard({
      deckId: deck.id,
      kind: 'grammar',
      sourceKey: 'grammar:にもかかわらず',
      expression: 'にもかかわらず',
      jlpt: 'N2',
      meaning: 'despite; in spite of',
      sentenceJp: '雨が降っているにもかかわらず、出かけた。',
      sentenceVi: 'Mặc dù trời đang mưa nhưng vẫn ra ngoài.',
      bookTitle: '雨の日の図書館',
    }).card;

    // Review -> Undo restores exact previous state & revlog
    const rev = store.submitReview(c1.id, 4, 1200);
    expect(rev?.card.schedule.state).toBe('review');
    expect(store.canUndo()).toBe(true);
    const undone = store.undoLastReview();
    expect(undone?.schedule.state).toBe('new');
    expect(store.getAnalytics(deck.id).reviewedToday).toBe(0);

    // Bury removes card from today's due queue
    expect(store.buryCard(c2.id)).toBe(true);
    expect(store.getDueQueue(deck.id).some((q) => q.card.id === c2.id)).toBe(false);
    expect(store.unburyAll(deck.id)).toBe(1);

    // Pitch accent HTML check
    const pitchHtml = buildPitchAccentHtml('としょかん', [2]);
    expect(pitchHtml).toContain('pitch-nakadaka');
    expect(pitchHtml).toContain('mora hi drop');

    // Export real Anki .apkg and verify SQLite contents
    const apkg = await exportAnkiApkgBuffer({
      deck: store.getDecks()[0],
      cards: store.getCards(deck.id),
    });
    expect(apkg.cardCount).toBe(2);
    expect(apkg.buffer.byteLength).toBeGreaterThan(4000);

    const zip = await JSZip.loadAsync(apkg.buffer);
    expect(zip.file('collection.anki2')).not.toBeNull();
    expect(zip.file('media')).not.toBeNull();

    const dbBytes = await zip.file('collection.anki2')!.async('uint8array');
    const SQL = await initSqlJs();
    const db = new SQL.Database(dbBytes);
    const notesRes = db.exec('SELECT flds, tags FROM notes ORDER BY id ASC');
    const cardsRes = db.exec('SELECT COUNT(*) FROM cards');
    expect(cardsRes[0].values[0][0]).toBe(2);
    expect(notesRes[0].values.length).toBe(2);
    const rows = notesRes[0].values.map((r) => ({ fields: String(r[0]), tags: String(r[1]) }));
    const vocabRow = rows.find((r) => r.tags.includes('ttsu::vocab'));
    const grammarRow = rows.find((r) => r.tags.includes('ttsu::grammar'));
    expect(vocabRow).toBeDefined();
    expect(grammarRow).toBeDefined();
    expect(vocabRow!.fields).toContain('図書館');
    expect(vocabRow!.fields).toContain('Rất nhiều người');
    expect(vocabRow!.fields).toContain('pitch-nakadaka');
    expect(vocabRow!.tags).toContain('jlpt::N5');
    expect(grammarRow!.fields).toContain('cloze-blank');
    expect(grammarRow!.tags).toContain('jlpt::N2');
    db.close();

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('supports AutoReorder (JLPT/Shortest), True Retention matrix, and clean TTS clause stripping', () => {
    const tmpDir = path.join(os.tmpdir(), `ttsu-addons-test-${Date.now()}`);
    const store = new SrsStore(tmpDir);
    const deck = store.getDecks()[0];

    // 1. Speech text matches trimmed clause cleanly without ellipses or full paragraph bleed
    const longText =
      '小学生なりの小さな手をきちんとあげ、立ちあがってそう言ったら、放課後、職員室に来なさいと言われた上に、校庭もちゃんと走らされてしまったことについて、私、小柳奈ノ花は納得がいっていません。';
    const focused = extractFocusedSentence(longText, '職員', 50);
    expect(focused.trimmed).toBe(true);
    expect(focused.text).toBe('…職員室に来なさいと言われた上に…');
    expect(cleanTextForSpeech(focused.text)).toBe('職員室に来なさいと言われた上に');

    // 2. AutoReorder: JLPT N5 -> N1
    store.addCard({
      kind: 'vocab',
      sourceKey: 'v:n1',
      expression: '余儀なくされる',
      jlpt: 'N1',
      meaning: 'be forced to',
      sentenceJp: '景気悪化のため、会社は閉鎖を余儀なくされた。',
    });
    store.addCard({
      kind: 'vocab',
      sourceKey: 'v:n5',
      expression: '図書館',
      jlpt: 'N5',
      meaning: 'library',
      sentenceJp: '図書館へ行く。',
    });

    store.updateDeck(deck.id, { autoReorderMode: 'jlpt-asc' });
    const qJlpt = store.getDueQueue(deck.id);
    expect(qJlpt[0].card.expression).toBe('図書館');
    expect(qJlpt[1].card.expression).toBe('余儀なくされる');

    // 3. True Retention Matrix computes young/mature/total breakdown
    const t0 = Date.now();
    // Graduate first card via Easy -> becomes review state (young <21d)
    const rev1 = store.submitReview(qJlpt[0].card.id, 4, 1000, t0 - 10 * 86_400_000);
    expect(rev1).not.toBeNull();
    // Review it again today as Good (passed review!)
    store.submitReview(qJlpt[0].card.id, 3, 1200, t0);

    const stats = store.getAnalytics(deck.id, t0);
    expect(stats.trueRetentionTable.length).toBe(5);
    const todayRow = stats.trueRetentionTable.find((r) => r.key === 'today')!;
    expect(todayRow.total.passed).toBe(1);
    expect(todayRow.total.failed).toBe(0);
    expect(todayRow.total.rate).toBe(100);
    expect(todayRow.young.total).toBe(1);

    // 4. Default settings have autoPlaySrsAudio disabled
    const studyStore = new StudyStore(tmpDir);
    expect(studyStore.getSettings().autoPlaySrsAudio).toBe(false);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
