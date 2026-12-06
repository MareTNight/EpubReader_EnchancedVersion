import fs from 'node:fs';
import zlib from 'node:zlib';
import {
  CoreVocabEngine,
  type HoverLookupMatch,
  type HoverLookupResult,
  type KanjiDetail,
  type PageVocabAnalysisResult,
  type RawVocabBundle,
  type VocabDictionaryInfo,
  type VocabEntryResult,
  type VocabExampleSentence,
  type VocabOccurrence,
  type VocabSense,
} from './vocabEngineCore';

export type {
  HoverLookupMatch,
  HoverLookupResult,
  KanjiDetail,
  PageVocabAnalysisResult,
  VocabDictionaryInfo,
  VocabEntryResult,
  VocabExampleSentence,
  VocabOccurrence,
  VocabSense,
};

export class OfflineVocabEngine extends CoreVocabEngine {
  loadBundle(bundleGzPath: string): VocabDictionaryInfo {
    const gzBuf = fs.readFileSync(bundleGzPath);
    const jsonStr = zlib.gunzipSync(gzBuf).toString('utf8');
    const parsed = JSON.parse(jsonStr) as RawVocabBundle;
    return this.loadParsedBundle(parsed);
  }
}
