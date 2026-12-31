import React, { useEffect, useState } from 'react';
import { CheckCircle2, Languages, Loader2, Sparkles } from 'lucide-react';
import type {
  AppSettings,
  TranslatedParagraphResult,
  TranslationTargetLang,
} from '../types';
import { useT } from '../i18n';
import { SpeakButton } from './SpeakButton';

interface TranslationTabProps {
  settings: AppSettings;
  paragraphs: string[];
  requestedPassage: string | null;
  onClearRequestedPassage: () => void;
  onChangeTargetLang: (lang: TranslationTargetLang) => void;
}

export const TranslationTab: React.FC<TranslationTabProps> = ({
  settings,
  paragraphs,
  requestedPassage,
  onClearRequestedPassage,
  onChangeTargetLang,
}) => {
  const t = useT(settings.language);
  const isVi = settings.language === 'vi';
  const targetLang: TranslationTargetLang = settings.translationTargetLang || 'vi';

  // Key translations by `${targetLang}:${cleanText}` so switching VI / EN / Both caches cleanly!
  const [translations, setTranslations] = useState<Record<string, TranslatedParagraphResult>>({});
  const [busyKeys, setBusyKeys] = useState<Set<string>>(new Set());
  const [busyAll, setBusyAll] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cacheKey = (lang: TranslationTargetLang, text: string) => `${lang}:${text.trim()}`;

  const translateOne = async (text: string, lang: TranslationTargetLang = targetLang) => {
    const clean = text.trim();
    if (!clean) return;
    const ck = cacheKey(lang, clean);
    setErrorMsg(null);
    setBusyKeys((prev) => new Set(prev).add(ck));
    try {
      const res = await window.desktopApi.translateParagraph(clean, lang);
      setTranslations((prev) => ({ ...prev, [ck]: res }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKeys((prev) => {
        const next = new Set(prev);
        next.delete(ck);
        return next;
      });
    }
  };

  useEffect(() => {
    setErrorMsg(null);
  }, [paragraphs, targetLang]);

  useEffect(() => {
    if (requestedPassage && requestedPassage.trim()) {
      translateOne(requestedPassage, targetLang);
    }
  }, [requestedPassage, targetLang]);

  const handleTranslateAll = async () => {
    const targets = paragraphs.map((p) => p.trim()).filter(Boolean);
    if (targets.length === 0) return;
    setErrorMsg(null);
    setBusyAll(true);
    try {
      const results = await window.desktopApi.translateMany(targets, targetLang);
      setTranslations((prev) => {
        const next = { ...prev };
        for (const r of results) {
          next[cacheKey(targetLang, r.sourceText)] = r;
        }
        return next;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAll(false);
    }
  };

  const renderTranslationOutput = (tr: TranslatedParagraphResult) => (
    <div className="translate-en-wrap">
      {tr.targetLang === 'both' ? (
        <>
          {tr.translatedVi && (
            <div className="translate-lang-block">
              <span className="translate-lang-tag tag-vi">VI</span>
              <span className="translate-en">{tr.translatedVi}</span>
            </div>
          )}
          {tr.translatedEn && (
            <div className="translate-lang-block">
              <span className="translate-lang-tag tag-en">EN</span>
              <span className="translate-en">{tr.translatedEn}</span>
            </div>
          )}
        </>
      ) : (
        <div className="translate-lang-block">
          <span className={`translate-lang-tag ${tr.targetLang === 'vi' ? 'tag-vi' : 'tag-en'}`}>
            {tr.targetLang.toUpperCase()}
          </span>
          <span className="translate-en">{tr.translatedText}</span>
        </div>
      )}
      {tr.cached && (
        <span className="cached-badge">
          <CheckCircle2 size={11} />
          <span>{t('translatedCached')}</span>
        </span>
      )}
    </div>
  );

  const targetLabel =
    targetLang === 'vi'
      ? isVi
        ? 'Tiếng Việt'
        : 'Vietnamese'
      : targetLang === 'en'
        ? isVi
          ? 'Tiếng Anh'
          : 'English'
        : isVi
          ? 'Song ngữ VI + EN'
          : 'Bilingual VI + EN';

  return (
    <div className="sidebar-tab-body">
      <div className="sidebar-header">
        <div className="sidebar-title-row">
          <div className="sidebar-title">
            <Languages size={16} />
            <h2>{isVi ? 'Dịch đoạn văn (VI / EN)' : 'Passage Translation (VI / EN)'}</h2>
          </div>
          <span className="analysis-speed">{settings.translationProvider.toUpperCase()}</span>
        </div>

        {/* Instant Target Language Switcher: VI | EN | VI + EN */}
        <div className="segmented translate-lang-switcher">
          <button
            type="button"
            className={targetLang === 'vi' ? 'active' : ''}
            onClick={() => onChangeTargetLang('vi')}
          >
            🇻🇳 Tiếng Việt
          </button>
          <button
            type="button"
            className={targetLang === 'en' ? 'active' : ''}
            onClick={() => onChangeTargetLang('en')}
          >
            🇬🇧 English
          </button>
          <button
            type="button"
            className={targetLang === 'both' ? 'active' : ''}
            onClick={() => onChangeTargetLang('both')}
          >
            VI + EN
          </button>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          style={{ width: '100%', justifyContent: 'center' }}
          onClick={handleTranslateAll}
          disabled={busyAll || paragraphs.length === 0}
        >
          {busyAll ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
          <span>
            {busyAll
              ? isVi
                ? `Đang dịch sang ${targetLabel}...`
                : `Translating to ${targetLabel}...`
              : isVi
                ? `Dịch cả trang (${targetLabel})`
                : `Translate Page (${targetLabel})`}
          </span>
        </button>

        {errorMsg && (
          <div className="translate-error-box">
            <div>
              {t('translationErrorPrefix')}
              {errorMsg}
            </div>
            <button
              type="button"
              className="btn btn-subtle btn-xs"
              style={{ marginTop: 6 }}
              onClick={handleTranslateAll}
              disabled={busyAll}
            >
              {isVi ? 'Thử lại' : 'Retry'}
            </button>
          </div>
        )}
      </div>

      <div className="sidebar-list">
        {requestedPassage && requestedPassage.trim() && (
          <div className="translate-card translate-card-selected">
            <div className="translate-card-top">
              <span className="selected-badge">{t('selectedTextLabel')}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onClearRequestedPassage}
              >
                ×
              </button>
            </div>
            <div className="translate-jp">
              {requestedPassage}
              <SpeakButton text={requestedPassage} size={12} style={{ marginLeft: 6 }} />
            </div>
            {busyKeys.has(cacheKey(targetLang, requestedPassage)) ? (
              <div className="translate-busy-row">
                <Loader2 size={14} className="spin" />
                <span>{t('translating')}</span>
              </div>
            ) : translations[cacheKey(targetLang, requestedPassage)] ? (
              renderTranslationOutput(translations[cacheKey(targetLang, requestedPassage)])
            ) : null}
          </div>
        )}

        {paragraphs.length === 0 ? (
          <div className="sidebar-empty">{t('noParagraphsOnPage')}</div>
        ) : (
          paragraphs.map((p, idx) => {
            const clean = p.trim();
            const ck = cacheKey(targetLang, clean);
            const tr = translations[ck];
            const isBusy = busyKeys.has(ck) || (busyAll && !tr);

            return (
              <div key={`${idx}-${clean.slice(0, 16)}`} className="translate-card">
                <div className="translate-jp">
                  {clean}
                  <SpeakButton
                    text={clean}
                    size={12}
                    style={{ marginLeft: 6 }}
                    title={isVi ? 'Đọc / Dừng đoạn này' : 'Read / Stop'}
                  />
                </div>

                {isBusy ? (
                  <div className="translate-busy-row">
                    <Loader2 size={14} className="spin" />
                    <span>{t('translating')}</span>
                  </div>
                ) : tr ? (
                  renderTranslationOutput(tr)
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm translate-one-btn"
                    onClick={() => translateOne(clean)}
                  >
                    <Languages size={13} />
                    <span>
                      {isVi
                        ? `Dịch sang ${targetLabel}`
                        : `Translate (${targetLang.toUpperCase()})`}
                    </span>
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
