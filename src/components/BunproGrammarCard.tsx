import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  GitCompare,
  Languages,
  Layers,
  Loader2,
  PlusCircle,
  Send,
  Sparkles,
} from 'lucide-react';
import type { AppSettings, GrammarEntryDetail, JlptLevel } from '../types';
import { parseGrammarDetailRich, type RichGrammarExample } from '../utils/grammarRichParser';
import { SpeakButton } from './SpeakButton';
import { YomitanRenderer } from './YomitanRenderer';

interface BunproGrammarCardProps {
  detail: GrammarEntryDetail;
  settings: AppSettings;
  ankiAddedKeys?: Set<string>;
  ankiPendingKeys?: Set<string>;
  onNavigateQuery: (query: string) => void;
  onMineExample?: (input: {
    key: string;
    headword: string;
    reading: string;
    jlpt: JlptLevel;
    meaning: string;
    sentenceJp: string;
    sentenceEn?: string;
    sentenceVi?: string;
    target?: 'local' | 'anki';
  }) => void;
}

const VI_CACHE_STORAGE_KEY = 'ttsu_grammar_vi_cache_v1';

interface CachedViGrammar {
  summaryVi?: string;
  explanationsVi: string[];
  cautionsVi: string[];
  comparisonsVi: string[];
  examplesVi: string[];
}

function loadViCache(grammarKey: string): CachedViGrammar | null {
  try {
    const raw = localStorage.getItem(VI_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedViGrammar>;
    return map[grammarKey] || null;
  } catch {
    return null;
  }
}

function saveViCache(grammarKey: string, data: CachedViGrammar) {
  try {
    const raw = localStorage.getItem(VI_CACHE_STORAGE_KEY);
    const map: Record<string, CachedViGrammar> = raw ? (JSON.parse(raw) as Record<string, CachedViGrammar>) : {};
    map[grammarKey] = data;
    const keys = Object.keys(map);
    if (keys.length > 500) {
      for (const k of keys.slice(0, keys.length - 450)) delete map[k];
    }
    localStorage.setItem(VI_CACHE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota
  }
}

function highlightPatternInSentence(sentence: string, term: string, fallbackHeadword: string) {
  const probe = term || fallbackHeadword.replace(/^[〜～・\s]+|[〜～・\s]+$/g, '');
  if (!probe || probe.length < 2) return sentence;
  const idx = sentence.indexOf(probe);
  if (idx < 0) return sentence;
  return (
    <>
      {sentence.slice(0, idx)}
      <strong className="bunpro-ex-hit">{sentence.slice(idx, idx + probe.length)}</strong>
      {sentence.slice(idx + probe.length)}
    </>
  );
}

/**
 * Bunpro-inspired structured JLPT Grammar Explanation View:
 * - Structure / Formation pills (conjugation rules)
 * - Meaning & Nuance explanation (Bunpro + DoJG prioritized)
 * - 1-tap Vietnamese batch translation (permanently cached offline!)
 * - Caution / Warnings & Confusable Nuance Comparisons (くらべてわかる / DoJG)
 * - Interactive Example Sentences with Kuromoji Ruby Furigana toggle, Audio, Hide/Show Translation,
 *   and 1-tap + Deck / + Anki mining directly from any example!
 * - Related Grammar quick links + full 17-source raw Yomitan archive below.
 */
export const BunproGrammarCard: React.FC<BunproGrammarCardProps> = ({
  detail,
  settings,
  ankiAddedKeys,
  ankiPendingKeys,
  onNavigateQuery,
  onMineExample,
}) => {
  const isVi = settings.language === 'vi';
  const ankiEnabled = Boolean(settings.ankiConnect?.enabled);
  const rich = useMemo(() => parseGrammarDetailRich(detail), [detail]);

  const [showFurigana, setShowFurigana] = useState(true);
  const [showTranslations, setShowTranslations] = useState(true);
  const [furiganaMap, setFuriganaMap] = useState<Record<string, string>>({});
  const [viData, setViData] = useState<CachedViGrammar | null>(() => loadViCache(detail.key));
  const [translatingVi, setTranslatingVi] = useState(false);
  const [viError, setViError] = useState<string | null>(null);

  useEffect(() => {
    setViData(loadViCache(detail.key));
    setViError(null);
    setFuriganaMap({});
  }, [detail.key]);

  // Build real Kuromoji Ruby Furigana for visible example sentences when Furigana is enabled
  useEffect(() => {
    if (!showFurigana || rich.examples.length === 0) return;
    let cancelled = false;
    const targets = rich.examples.slice(0, 6);
    Promise.all(
      targets.map(async (ex) => {
        if (!window.desktopApi.buildSentenceFurigana) return null;
        try {
          const res = await window.desktopApi.buildSentenceFurigana(
            ex.jp,
            ex.highlight || rich.headword.replace(/^[〜～・\s]+|[〜～・\s]+$/g, ''),
            rich.reading || ''
          );
          return [ex.jp, res.rubyHtml] as const;
        } catch {
          return null;
        }
      })
    ).then((pairs) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const p of pairs) {
        if (p && p[1]) next[p[0]] = p[1];
      }
      setFuriganaMap(next);
    });
    return () => {
      cancelled = true;
    };
  }, [showFurigana, rich.key, rich.examples, rich.headword, rich.reading]);

  const handleTranslateVietnamese = async () => {
    if (translatingVi) return;
    setTranslatingVi(true);
    setViError(null);
    try {
      // Pack all explanation + caution + comparison + example English/JP strings into 1 batched call!
      const summary = rich.summaryMeaning ? [rich.summaryMeaning] : [];
      const exps = rich.explanationParagraphs.slice(0, 4).map((p) => p.text);
      const cauts = rich.cautions.slice(0, 3).map((c) => c.text);
      const cmps = rich.comparisons.slice(0, 3).map((c) => c.text);
      const exInputs = rich.examples.slice(0, 6).map((e) => e.jp);

      const allTexts = [...summary, ...exps, ...cauts, ...cmps, ...exInputs];
      if (allTexts.length === 0) return;

      const translated = await window.desktopApi.translateMany(allTexts, 'vi');
      let cursor = 0;
      const take = (n: number) => {
        const slice = translated.slice(cursor, cursor + n).map((r) => r.translatedVi || r.translatedText || '');
        cursor += n;
        return slice;
      };

      const summaryVi = summary.length ? take(1)[0] : undefined;
      const explanationsVi = take(exps.length);
      const cautionsVi = take(cauts.length);
      const comparisonsVi = take(cmps.length);
      const examplesVi = take(exInputs.length);

      const packed: CachedViGrammar = {
        summaryVi,
        explanationsVi,
        cautionsVi,
        comparisonsVi,
        examplesVi,
      };
      setViData(packed);
      saveViCache(detail.key, packed);
    } catch (err) {
      setViError(err instanceof Error ? err.message : String(err));
    } finally {
      setTranslatingVi(false);
    }
  };

  const handleMineSingleExample = (ex: RichGrammarExample, exIdx: number, target: 'local' | 'anki') => {
    if (!onMineExample) return;
    onMineExample({
      key: detail.key,
      headword: detail.headword,
      reading: detail.reading,
      jlpt: detail.jlpt,
      meaning: viData?.summaryVi
        ? `${viData.summaryVi} (${rich.summaryMeaning})`
        : rich.summaryMeaning,
      sentenceJp: ex.jp,
      sentenceEn: ex.en,
      sentenceVi: viData?.examplesVi[exIdx],
      target,
    });
  };

  const ankiKey = `grammar:${detail.key}`;
  const isAnkiAdded = Boolean(ankiAddedKeys?.has(ankiKey));
  const isAnkiPending = Boolean(ankiPendingKeys?.has(ankiKey));

  return (
    <div className="bunpro-card-stack">
      {/* Top Bunpro Control Bar: 1-tap Vietnamese Batch Translation + Furigana + Translation Visibility */}
      <div className="bunpro-controls-bar">
        <button
          type="button"
          className={`btn btn-sm ${viData ? 'btn-secondary' : 'btn-primary'}`}
          disabled={translatingVi}
          onClick={handleTranslateVietnamese}
        >
          {translatingVi ? <Loader2 size={13} className="spin" /> : <Languages size={13} />}
          <span>
            {translatingVi
              ? isVi
                ? 'Đang dịch...'
                : 'Translating...'
              : viData
                ? isVi
                  ? '✓ Đã có Tiếng Việt (Dịch lại)'
                  : '✓ Vietnamese Cached'
                : isVi
                  ? '🇻🇳 Dịch giải thích & ví dụ (Tiếng Việt)'
                  : '🇻🇳 Translate to Vietnamese'}
          </span>
        </button>

        <div className="bunpro-toggles">
          <button
            type="button"
            className={`mini-toggle ${showFurigana ? 'active' : ''}`}
            onClick={() => setShowFurigana((v) => !v)}
          >
            <span>ふりがな</span>
          </button>
          <button
            type="button"
            className={`mini-toggle ${showTranslations ? 'active' : ''}`}
            onClick={() => setShowTranslations((v) => !v)}
          >
            {showTranslations ? <Eye size={12} /> : <EyeOff size={12} />}
            <span>{isVi ? 'Dịch' : 'Trans'}</span>
          </button>
        </div>
      </div>

      {viError && <div className="bunpro-error-box">{viError}</div>}

      {/* Core Meaning Banner */}
      {rich.summaryMeaning && (
        <div className="bunpro-section bunpro-meaning-box">
          <div className="bunpro-section-kicker">
            <Sparkles size={13} />
            <span>{isVi ? 'Ý nghĩa cốt lõi' : 'Core Meaning'}</span>
            {rich.hasBunpro && <span className="bunpro-origin-tag">Bunpro + DoJG</span>}
          </div>
          <div className="bunpro-meaning-en">{rich.summaryMeaning}</div>
          {viData?.summaryVi && (
            <div className="bunpro-meaning-vi">🇻🇳 {viData.summaryVi}</div>
          )}
        </div>
      )}

      {/* Structure / Formation Rules */}
      {rich.structures.length > 0 && (
        <div className="bunpro-section bunpro-structure-box">
          <div className="bunpro-section-kicker">
            <Layers size={13} />
            <span>{isVi ? 'Cấu trúc nối từ (Structure / Formation)' : 'Structure / Formation'}</span>
          </div>
          <div className="bunpro-structure-list">
            {rich.structures.map((rule, i) => (
              <div key={i} className="bunpro-structure-pill">
                {rule}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Detailed Bunpro / DoJG Explanation & Nuance */}
      {rich.explanationParagraphs.length > 0 && (
        <div className="bunpro-section">
          <div className="bunpro-section-kicker">
            <BookOpen size={13} />
            <span>{isVi ? 'Giải thích chi tiết & Cách dùng' : 'About & Usage Nuance'}</span>
          </div>
          <div className="bunpro-prose-list">
            {rich.explanationParagraphs.slice(0, 4).map((item, idx) => (
              <div key={idx} className="bunpro-prose-item">
                <p className="bunpro-prose-en">{item.text}</p>
                {viData?.explanationsVi[idx] && (
                  <p className="bunpro-prose-vi">🇻🇳 {viData.explanationsVi[idx]}</p>
                )}
                <span className="bunpro-source-micro">{item.source}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Caution / Pitfalls Callout */}
      {rich.cautions.length > 0 && (
        <div className="bunpro-section bunpro-caution-box">
          <div className="bunpro-section-kicker caution-kicker">
            <AlertTriangle size={13} />
            <span>{isVi ? 'Lưu ý quan trọng & Giới hạn (Caution)' : 'Caution & Restrictions'}</span>
          </div>
          <div className="bunpro-prose-list">
            {rich.cautions.slice(0, 3).map((c, idx) => (
              <div key={idx} className="bunpro-prose-item">
                <p className="bunpro-prose-en">{c.text}</p>
                {viData?.cautionsVi[idx] && (
                  <p className="bunpro-prose-vi">🇻🇳 {viData.cautionsVi[idx]}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Confusable Grammar Comparisons */}
      {rich.comparisons.length > 0 && (
        <div className="bunpro-section bunpro-compare-box">
          <div className="bunpro-section-kicker compare-kicker">
            <GitCompare size={13} />
            <span>{isVi ? 'So sánh sắc thái dễ nhầm (Nuance Compare)' : 'Nuance Comparison'}</span>
          </div>
          <div className="bunpro-prose-list">
            {rich.comparisons.slice(0, 3).map((cmp, idx) => (
              <div key={idx} className="bunpro-prose-item">
                <p className="bunpro-prose-en">{cmp.text}</p>
                {viData?.comparisonsVi[idx] && (
                  <p className="bunpro-prose-vi">🇻🇳 {viData.comparisonsVi[idx]}</p>
                )}
                <span className="bunpro-source-micro">{cmp.source}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Bunpro Example Sentences with Furigana + Audio + 1-Tap Mining */}
      {rich.examples.length > 0 && (
        <div className="bunpro-section">
          <div className="bunpro-section-kicker">
            <Sparkles size={13} />
            <span>
              {isVi
                ? `Câu ví dụ thực tế (${Math.min(rich.examples.length, 6)})`
                : `Example Sentences (${Math.min(rich.examples.length, 6)})`}
            </span>
          </div>
          <div className="bunpro-examples-list">
            {rich.examples.slice(0, 6).map((ex, idx) => {
              const rubyHtml = showFurigana ? furiganaMap[ex.jp] : '';
              return (
                <div key={idx} className="bunpro-example-card">
                  <div className="bunpro-ex-top">
                    {rubyHtml ? (
                      <div
                        className="bunpro-ex-jp"
                        dangerouslySetInnerHTML={{ __html: rubyHtml }}
                      />
                    ) : (
                      <div className="bunpro-ex-jp">
                        {highlightPatternInSentence(ex.jp, ex.highlight, detail.headword)}
                      </div>
                    )}
                    <div className="bunpro-ex-actions">
                      <SpeakButton
                        text={ex.jp}
                        size={13}
                        title={isVi ? 'Nghe phát âm câu' : 'Listen to sentence'}
                      />
                      {onMineExample && (
                        <>
                          <button
                            type="button"
                            className="mini-deck-btn"
                            title={isVi ? 'Lưu câu ví dụ này vào SRS Deck' : 'Mine sentence to SRS Deck'}
                            onClick={() => handleMineSingleExample(ex, idx, 'local')}
                          >
                            <PlusCircle size={12} />
                            <span>Deck</span>
                          </button>
                          {ankiEnabled && (
                            <button
                              type="button"
                              className={`mini-deck-btn mini-anki-btn ${isAnkiAdded ? 'anki-added' : ''}`}
                              disabled={isAnkiPending}
                              title={isVi ? 'Đẩy câu ví dụ này sang Anki' : 'Push this example to Anki'}
                              onClick={() => handleMineSingleExample(ex, idx, 'anki')}
                            >
                              {isAnkiPending ? (
                                <Loader2 size={11} className="spin" />
                              ) : isAnkiAdded ? (
                                <Check size={11} />
                              ) : (
                                <Send size={11} />
                              )}
                              <span>{isAnkiAdded ? 'Đã add' : 'Anki'}</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {showTranslations && (
                    <div className="bunpro-ex-trans">
                      {viData?.examplesVi[idx] && (
                        <div className="bunpro-ex-vi">🇻🇳 {viData.examplesVi[idx]}</div>
                      )}
                      {ex.en && <div className="bunpro-ex-en">🇬🇧 {ex.en}</div>}
                    </div>
                  )}
                  <div className="bunpro-source-micro">{ex.source}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Related Grammar Quick Links */}
      {rich.relatedLinks.length > 0 && (
        <div className="bunpro-section">
          <div className="bunpro-section-kicker">
            <GitCompare size={13} />
            <span>{isVi ? 'Ngữ pháp liên quan (bấm để xem)' : 'Related Grammar'}</span>
          </div>
          <div className="bunpro-related-chips">
            {rich.relatedLinks.map((rel) => (
              <button
                key={rel.query}
                type="button"
                className="bunpro-related-chip"
                onClick={() => onNavigateQuery(rel.query)}
              >
                {rel.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Full Original 17-Source Yomitan Reference Accordion */}
      <details className="bunpro-raw-sources">
        <summary>
          <ChevronDown size={14} />
          <span>
            {isVi
              ? `Xem toàn văn ${rich.sourceNames.length} nguồn từ điển gốc (Bunpro, DoJG, IMABI, NINJAL...)`
              : `View all ${rich.sourceNames.length} original reference sources (Bunpro, DoJG, IMABI...)`}
          </span>
        </summary>
        <div className="bunpro-raw-body">
          <YomitanRenderer detail={detail} onNavigateQuery={onNavigateQuery} />
        </div>
      </details>
    </div>
  );
};
