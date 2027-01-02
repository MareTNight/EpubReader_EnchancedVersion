import React, { useState } from 'react';
import {
  BookMarked,
  BookOpen,
  BookOpenCheck,
  BookPlus,
  Brain,
  CheckCircle2,
  Clapperboard,
  Gamepad2,
  History,
  Languages,
  MonitorPlay,
  Play,
  Settings,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, BookMeta, DictionaryInfo, StudyStatus } from '../types';
import { useT } from '../i18n';

interface LibraryViewProps {
  books: BookMeta[];
  settings: AppSettings;
  studyStatuses: Record<string, StudyStatus>;
  dictInfo: DictionaryInfo | null;
  dueCardsCount: number;
  appVersion?: string;
  hasUpdate?: boolean;
  latestVersion?: string;
  animeResumeActive?: boolean;
  animeResumeTitle?: string;
  onOpenBook: (book: BookMeta) => void;
  onOpenDictionary: () => void;
  onOpenVideoStudio: () => void;
  onOpenVnTexthooker: () => void;
  onOpenSrs: () => void;
  onOpenMiniGames: () => void;
  onOpenJlptLibrary: () => void;
  onAddEpubDialog: () => Promise<void>;
  onAddEpubFiles: (files: FileList | File[]) => Promise<void>;
  onImportSample: () => Promise<void>;
  onDeleteBook: (bookId: string) => Promise<void>;
  onOpenSettings: () => void;
  onOpenChangelog: () => void;
  onToggleLanguage: () => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  books,
  settings,
  studyStatuses,
  dictInfo,
  dueCardsCount,
  appVersion,
  hasUpdate,
  latestVersion,
  animeResumeActive,
  animeResumeTitle,
  onOpenBook,
  onOpenDictionary,
  onOpenVideoStudio,
  onOpenVnTexthooker,
  onOpenSrs,
  onOpenMiniGames,
  onOpenJlptLibrary,
  onAddEpubDialog,
  onAddEpubFiles,
  onImportSample,
  onDeleteBook,
  onOpenSettings,
  onOpenChangelog,
  onToggleLanguage,
}) => {
  const t = useT(settings.language);
  const isVi = settings.language === 'vi';
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);

  const knownCount = Object.values(studyStatuses).filter((s) => s === 'known').length;
  const learningCount = Object.values(studyStatuses).filter((s) => s === 'learning').length;
  const displayVersion = appVersion ? `v${appVersion}` : 'v1.7.4';
  const cleanAnimeTitle =
    animeResumeTitle && animeResumeTitle !== 'AnikotoTV' ? animeResumeTitle : '';

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const epubs = Array.from(e.dataTransfer.files).filter((f) =>
      f.name.toLowerCase().endsWith('.epub')
    );
    if (epubs.length === 0) return;
    setImporting(true);
    try {
      await onAddEpubFiles(epubs);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="library-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      <header className="library-header">
        <div className="library-brand">
          <div className="brand-mark">文</div>
          <div className="brand-copy">
            <div className="brand-title-row">
              <h1 className="brand-title">{t('appName')}</h1>
              <button
                type="button"
                className={`version-changelog-pill ${hasUpdate ? 'has-update' : ''}`}
                onClick={onOpenChangelog}
                title={
                  hasUpdate && latestVersion
                    ? isVi
                      ? `Có bản mới v${latestVersion}! Bấm xem nhật ký cập nhật`
                      : `New v${latestVersion} available! View Update Logs`
                    : isVi
                      ? 'Xem nhật ký cập nhật & các tính năng mới'
                      : "View Update Logs & What's New"
                }
              >
                <History size={12} />
                <span>{displayVersion}</span>
                {hasUpdate && <span className="version-update-dot" aria-hidden="true" />}
              </button>
            </div>
            <p className="brand-subtitle">{t('appSubtitle')}</p>
          </div>
        </div>

        <div className="library-header-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenChangelog}
            title={isVi ? 'Xem lịch sử các phiên bản mới' : 'View version changelog'}
          >
            <Sparkles size={15} />
            <span>{isVi ? 'Có gì mới?' : "What's New"}</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onToggleLanguage}
            title={t('languageLabel')}
          >
            <Languages size={15} />
            <span>{isVi ? 'VI' : 'EN'}</span>
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenSettings}>
            <Settings size={15} />
            <span>{t('settings')}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onAddEpubDialog}
            disabled={importing}
          >
            <BookPlus size={16} />
            <span>{t('addEpub')}</span>
          </button>
        </div>
      </header>

      <div className="library-stats-bar">
        <div className="stat-pill">
          <BookOpen size={14} />
          <strong>{books.length}</strong> {t('booksCount')}
        </div>
        <div className="stat-pill stat-pill-known">
          <CheckCircle2 size={14} />
          <strong>{knownCount}</strong> {t('knownGrammarStat')}
        </div>
        <div className="stat-pill stat-pill-learning">
          <Star size={14} />
          <strong>{learningCount}</strong> {t('learningGrammarStat')}
        </div>
        <div className="stat-pill stat-pill-dict">
          <Sparkles size={14} />
          {dictInfo?.loaded ? (
            <span>
              {dictInfo.title} ({dictInfo.entryCount.toLocaleString()} {t('entriesLabel')})
            </span>
          ) : (
            <span>{t('dictLoading')}</span>
          )}
        </div>
      </div>

      <main className="library-main">
        {dragging && (
          <div className="drop-overlay">
            <Upload size={44} />
            <p>{t('dropHint')}</p>
          </div>
        )}

        {/* Immersion Studio Quick-Launch Hub */}
        <section className="studio-hub-grid" aria-label={isVi ? 'Công cụ Immersion' : 'Immersion Studios'}>
          <button
            type="button"
            className={`studio-hub-card accent-rose asb-launch-btn ${animeResumeActive ? 'is-live' : ''}`}
            onClick={onOpenVideoStudio}
            title={
              cleanAnimeTitle
                ? isVi
                  ? `Quay lại tập đang mở: ${cleanAnimeTitle}`
                  : `Resume active session: ${cleanAnimeTitle}`
                : isVi
                  ? 'Xem Anime (AnikotoTV / Tệp máy) kèm phụ đề Kitsunekko, tra từ và tạo thẻ Anki'
                  : 'Watch Anime (AnikotoTV / Local Video) with Kitsunekko subtitles, lookup & Anki mining'
            }
          >
            <div className="studio-hub-icon">
              <Clapperboard size={18} />
            </div>
            <div className="studio-hub-copy">
              <div className="studio-hub-head">
                <strong>{isVi ? 'Xem Anime' : 'Anime Studio'}</strong>
                {animeResumeActive && (
                  <span className="studio-live-chip">
                    <Play size={9} />
                    <span>{isVi ? 'Đang mở' : 'Resume'}</span>
                  </span>
                )}
              </div>
              <span className="studio-hub-desc">
                {cleanAnimeTitle || (isVi ? 'AnikotoTV • Phụ đề • Anki' : 'AnikotoTV • Subs • Anki')}
              </span>
            </div>
          </button>

          <button
            type="button"
            className="studio-hub-card accent-teal jisho-launch-btn"
            onClick={onOpenDictionary}
            title={
              isVi
                ? 'Tra từ điển Jisho Pro Offline (Kanji #kanji, Bộ thủ, Hán Việt, Pitch Accent) — Ctrl+K'
                : 'Offline Jisho Pro Dictionary (#kanji, Radicals, Pitch Accent) — Ctrl+K'
            }
          >
            <div className="studio-hub-icon">
              <BookMarked size={18} />
            </div>
            <div className="studio-hub-copy">
              <div className="studio-hub-head">
                <strong>{isVi ? 'Từ điển Jisho' : 'Dictionary'}</strong>
                <span className="studio-kbd-chip">Ctrl+K</span>
              </div>
              <span className="studio-hub-desc">
                {isVi ? '219k từ • KanjiVG • Bộ thủ' : '219k words • KanjiVG • Radicals'}
              </span>
            </div>
          </button>

          <button
            type="button"
            className="studio-hub-card accent-violet vn-launch-btn"
            onClick={onOpenVnTexthooker}
            title={
              isVi
                ? 'Kết nối trực tiếp Visual Novel (Textractor / WebSocket 6677 / Clipboard)'
                : 'Live Visual Novel Texthooker (Textractor / WebSocket 6677 / Clipboard)'
            }
          >
            <div className="studio-hub-icon">
              <MonitorPlay size={18} />
            </div>
            <div className="studio-hub-copy">
              <div className="studio-hub-head">
                <strong>{isVi ? 'Visual Novel' : 'VN Texthooker'}</strong>
              </div>
              <span className="studio-hub-desc">
                {isVi ? 'Textractor • WebSocket • Anki' : 'Textractor • WebSocket • Anki'}
              </span>
            </div>
          </button>

          <button
            type="button"
            className="studio-hub-card accent-amber"
            onClick={onOpenJlptLibrary}
          >
            <div className="studio-hub-icon">
              <BookOpenCheck size={18} />
            </div>
            <div className="studio-hub-copy">
              <div className="studio-hub-head">
                <strong>{isVi ? 'Ngữ pháp JLPT' : 'JLPT Grammar'}</strong>
              </div>
              <span className="studio-hub-desc">
                {isVi ? 'Công thức Bunpro • N5–N1' : 'Bunpro Formulas • N5–N1'}
              </span>
            </div>
          </button>

          <button
            type="button"
            className="studio-hub-card accent-emerald"
            onClick={onOpenSrs}
          >
            <div className="studio-hub-icon">
              <Brain size={18} />
            </div>
            <div className="studio-hub-copy">
              <div className="studio-hub-head">
                <strong>{isVi ? 'Thẻ SRS' : 'SRS Deck'}</strong>
                {dueCardsCount > 0 && <span className="due-badge-pill">{dueCardsCount}</span>}
              </div>
              <span className="studio-hub-desc">
                {isVi ? 'FSRS-6 • Đồng bộ Anki' : 'FSRS-6 • Anki Sync'}
              </span>
            </div>
          </button>

          <button
            type="button"
            className="studio-hub-card accent-sky"
            onClick={onOpenMiniGames}
          >
            <div className="studio-hub-icon">
              <Gamepad2 size={18} />
            </div>
            <div className="studio-hub-copy">
              <div className="studio-hub-head">
                <strong>{isVi ? 'Trò chơi' : 'Mini-Games'}</strong>
              </div>
              <span className="studio-hub-desc">
                {isVi ? 'Cloze • Chia thể • Pitch' : 'Cloze • Conjugation • Pitch'}
              </span>
            </div>
          </button>
        </section>

        {books.length === 0 ? (
          <div className="library-empty">
            <div className="empty-icon">
              <BookOpen size={42} />
            </div>
            <h2>{t('emptyLibraryTitle')}</h2>
            <p>{t('emptyLibraryDesc')}</p>
            <div className="empty-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={onAddEpubDialog}>
                <BookPlus size={18} />
                <span>{t('addEpub')}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={async () => {
                  setImporting(true);
                  try {
                    await onImportSample();
                  } finally {
                    setImporting(false);
                  }
                }}
                disabled={importing}
              >
                <Sparkles size={18} />
                <span>{t('loadSample')}</span>
              </button>
            </div>
            <p className="drop-subhint">{t('dropHint')}</p>
          </div>
        ) : (
          <>
            <div className="library-toolbar">
              <h2 className="section-heading">{t('libraryTitle')}</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onImportSample}
              >
                <Sparkles size={14} />
                <span>{t('loadSample')}</span>
              </button>
            </div>

            <div className="book-grid">
              {books.map((book) => (
                <article
                  key={book.id}
                  className="book-card"
                  onClick={() => onOpenBook(book)}
                >
                  <div className="book-cover-wrap">
                    {book.coverDataUrl ? (
                      <img src={book.coverDataUrl} alt={book.title} className="book-cover" />
                    ) : (
                      <div className="book-cover-placeholder">
                        <span className="book-cover-placeholder-title">{book.title}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      className="book-delete-btn"
                      title={t('deleteBook')}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(t('confirmDeleteBook'))) {
                          onDeleteBook(book.id);
                        }
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                    {book.progressPercent > 0 && (
                      <span className="book-progress-badge">{book.progressPercent}%</span>
                    )}
                  </div>

                  <div className="book-card-body">
                    <h3 className="book-card-title" title={book.title}>
                      {book.title}
                    </h3>
                    {book.author && <p className="book-card-author">{book.author}</p>}
                    <div className="book-progress-track">
                      <div
                        className="book-progress-fill"
                        style={{ width: `${book.progressPercent}%` }}
                      />
                    </div>
                    <div className="book-card-footer">
                      <span>
                        {t('chapterShort')} {book.chapterIndex + 1}/{Math.max(1, book.totalChapters)}
                      </span>
                      <span className="book-open-cta">
                        {book.progressPercent > 0 ? t('continueReading') : t('startReading')} →
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
};
