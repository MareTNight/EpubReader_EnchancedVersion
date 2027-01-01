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
  Languages,
  MonitorPlay,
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
  onToggleLanguage: () => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  books,
  settings,
  studyStatuses,
  dictInfo,
  dueCardsCount,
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
  onToggleLanguage,
}) => {
  const t = useT(settings.language);
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);

  const knownCount = Object.values(studyStatuses).filter((s) => s === 'known').length;
  const learningCount = Object.values(studyStatuses).filter((s) => s === 'learning').length;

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
          <div>
            <h1 className="brand-title">{t('appName')}</h1>
            <p className="brand-subtitle">{t('appSubtitle')}</p>
          </div>
        </div>

        <div className="library-header-actions">
          <button
            type="button"
            className="btn btn-secondary jisho-launch-btn"
            onClick={onOpenDictionary}
            title={
              settings.language === 'vi'
                ? 'Tra từ điển Jisho Pro Offline (Kanji #kanji, Bộ thủ, Hán Việt, Pitch Accent, Ví dụ) — Phím tắt Ctrl+K'
                : 'Offline Jisho Pro Dictionary (#kanji, Radicals, Pitch Accent, Examples) — Shortcut Ctrl+K'
            }
          >
            <BookMarked size={16} />
            <span>{settings.language === 'vi' ? 'Từ điển' : 'Dictionary'}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary asb-launch-btn"
            onClick={onOpenVideoStudio}
            title={
              settings.language === 'vi'
                ? 'Xem Anime (AnikotoTV / Tệp máy) kèm phụ đề Kitsunekko, tra từ và tạo thẻ Anki'
                : 'Watch Anime (AnikotoTV / Local Video) with Kitsunekko subtitles, instant lookup & Anki mining'
            }
          >
            <Clapperboard size={16} />
            <span>{settings.language === 'vi' ? 'Xem Anime' : 'Anime Studio'}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary vn-launch-btn"
            onClick={onOpenVnTexthooker}
            title={
              settings.language === 'vi'
                ? 'Kết nối trực tiếp Visual Novel (Textractor / WebSocket 6677 / Clipboard)'
                : 'Live Visual Novel Texthooker (Textractor / WebSocket 6677 / Clipboard)'
            }
          >
            <MonitorPlay size={16} />
            <span>{settings.language === 'vi' ? 'Visual Novel' : 'VN Texthooker'}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={onOpenJlptLibrary}>
            <BookOpenCheck size={16} />
            <span>{settings.language === 'vi' ? 'Ngữ pháp JLPT' : 'JLPT Grammar'}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={onOpenMiniGames}>
            <Gamepad2 size={16} />
            <span>{settings.language === 'vi' ? 'Trò chơi' : 'Mini-Games'}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={onOpenSrs}>
            <Brain size={16} />
            <span>{settings.language === 'vi' ? 'Thẻ SRS' : 'SRS Deck'}</span>
            {dueCardsCount > 0 && <span className="due-badge-pill">{dueCardsCount}</span>}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onToggleLanguage}
            title={t('languageLabel')}
          >
            <Languages size={16} />
            <span>{settings.language === 'vi' ? 'VI' : 'EN'}</span>
          </button>
          <button type="button" className="btn btn-ghost" onClick={onOpenSettings}>
            <Settings size={16} />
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
