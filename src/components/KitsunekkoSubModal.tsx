import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Download,
  ExternalLink,
  FileText,
  Folder,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Subtitles,
  X,
} from 'lucide-react';
import type {
  JimakuAnimeEntry,
  KitsunekkoAnimeEntry,
  KitsunekkoFileEntry,
  KitsunekkoZipEntryInfo,
  ParsedSubtitleTrack,
  UiLanguage,
} from '../types';

interface KitsunekkoSubModalProps {
  language: UiLanguage;
  initialTargetSlot?: 'primary' | 'secondary';
  jimakuApiKey?: string;
  onSaveJimakuApiKey?: (apiKey: string) => void;
  onLoadedTrack: (track: ParsedSubtitleTrack, slot: 'primary' | 'secondary') => void;
  onClose: () => void;
}

function cleanIpcError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim();
}

export const KitsunekkoSubModal: React.FC<KitsunekkoSubModalProps> = ({
  language,
  initialTargetSlot = 'primary',
  jimakuApiKey = '',
  onSaveJimakuApiKey,
  onLoadedTrack,
  onClose,
}) => {
  const isVi = language === 'vi';
  const [source, setSource] = useState<'kitsunekko' | 'jimaku'>('kitsunekko');
  const [targetSlot, setTargetSlot] = useState<'primary' | 'secondary'>(initialTargetSlot);

  // Kitsunekko state
  const [entries, setEntries] = useState<KitsunekkoAnimeEntry[]>([]);
  const [loadingIndex, setLoadingIndex] = useState(true);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [query, setQuery] = useState('');

  // Jimaku.cc Official API state
  const [apiKeyDraft, setApiKeyDraft] = useState(jimakuApiKey);
  const [savedApiKey, setSavedApiKey] = useState(jimakuApiKey);
  const [jimakuQuery, setJimakuQuery] = useState('');
  const [jimakuEntries, setJimakuEntries] = useState<JimakuAnimeEntry[]>([]);
  const [jimakuLoading, setJimakuLoading] = useState(false);
  const [jimakuError, setJimakuError] = useState<string | null>(null);
  const [activeJimakuEntry, setActiveJimakuEntry] = useState<JimakuAnimeEntry | null>(null);

  // Shared Folder drill-down
  const [activeFolder, setActiveFolder] = useState<{ name: string; dirParam: string } | null>(null);
  const [folderHistory, setFolderHistory] = useState<Array<{ name: string; dirParam: string }>>([]);
  const [folderFiles, setFolderFiles] = useState<KitsunekkoFileEntry[]>([]);
  const [loadingFolder, setLoadingFolder] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

  // Zip episode picker
  const [activeZip, setActiveZip] = useState<{
    zipCacheKey: string;
    fileName: string;
    entries: KitsunekkoZipEntryInfo[];
  } | null>(null);
  const [zipFilter, setZipFilter] = useState('');

  // Download status
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    setApiKeyDraft(jimakuApiKey);
    setSavedApiKey(jimakuApiKey);
  }, [jimakuApiKey]);

  const loadIndex = async (forceRefresh = false) => {
    setLoadingIndex(true);
    setIndexError(null);
    try {
      const res = await window.desktopApi.asbKitsunekkoIndex(forceRefresh);
      setEntries(res.entries || []);
      setFromCache(res.fromCache);
    } catch (err) {
      setIndexError(cleanIpcError(err));
    } finally {
      setLoadingIndex(false);
    }
  };

  useEffect(() => {
    loadIndex(false);
  }, []);

  const filteredAnime = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 120);
    const tokens = q.split(/\s+/).filter(Boolean);
    const matched = entries.filter((item) => {
      const hay = item.name.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
    return matched.slice(0, 150);
  }, [entries, query]);

  const openFolder = async (folder: { name: string; dirParam: string }, pushHistory = true) => {
    if (pushHistory && activeFolder) {
      setFolderHistory((prev) => [...prev, activeFolder]);
    }
    setActiveFolder(folder);
    setActiveJimakuEntry(null);
    setActiveZip(null);
    setLoadingFolder(true);
    setFolderError(null);
    setStatusNote(null);
    try {
      const files = await window.desktopApi.asbKitsunekkoListFolder(folder.dirParam);
      setFolderFiles(files);
    } catch (err) {
      setFolderError(cleanIpcError(err));
      setFolderFiles([]);
    } finally {
      setLoadingFolder(false);
    }
  };

  const runJimakuSearch = async (searchText: string, keyOverride?: string) => {
    const keyToUse = (keyOverride ?? savedApiKey).trim();
    if (!keyToUse) return;
    setJimakuLoading(true);
    setJimakuError(null);
    try {
      const list = await window.desktopApi.asbJimakuSearch(searchText.trim(), keyToUse);
      setJimakuEntries(list);
    } catch (err) {
      setJimakuError(cleanIpcError(err));
      setJimakuEntries([]);
    } finally {
      setJimakuLoading(false);
    }
  };

  const openJimakuEntry = async (entry: JimakuAnimeEntry) => {
    setActiveJimakuEntry(entry);
    setActiveFolder(null);
    setActiveZip(null);
    setLoadingFolder(true);
    setFolderError(null);
    setStatusNote(null);
    try {
      const files = await window.desktopApi.asbJimakuListFiles(entry.id, savedApiKey);
      setFolderFiles(files);
    } catch (err) {
      setFolderError(cleanIpcError(err));
      setFolderFiles([]);
    } finally {
      setLoadingFolder(false);
    }
  };

  const handleSaveJimakuKey = () => {
    const clean = apiKeyDraft.trim();
    setSavedApiKey(clean);
    onSaveJimakuApiKey?.(clean);
    if (clean) {
      runJimakuSearch(jimakuQuery || query, clean);
    }
  };

  const handleSwitchSource = (next: 'kitsunekko' | 'jimaku', seedQuery?: string) => {
    setSource(next);
    setActiveFolder(null);
    setActiveJimakuEntry(null);
    setFolderHistory([]);
    setFolderFiles([]);
    setFolderError(null);
    setActiveZip(null);
    setStatusNote(null);
    if (next === 'jimaku') {
      const nextQ = (seedQuery ?? jimakuQuery) || query;
      if (nextQ) setJimakuQuery(nextQ);
      if (savedApiKey.trim()) {
        runJimakuSearch(nextQ, savedApiKey);
      }
    }
  };

  const openOnJimaku = (animeTitle?: string) => {
    const q = (animeTitle || activeFolder?.name || query || '').trim();
    if (savedApiKey.trim()) {
      handleSwitchSource('jimaku', q);
      return;
    }
    const url = q
      ? `https://jimaku.cc/?query=${encodeURIComponent(q)}`
      : 'https://jimaku.cc/';
    window.open(url, '_blank');
  };

  const handleGoBack = () => {
    if (activeZip) {
      setActiveZip(null);
      setZipFilter('');
      return;
    }
    if (activeJimakuEntry) {
      setActiveJimakuEntry(null);
      setFolderFiles([]);
      setFolderError(null);
      return;
    }
    if (folderHistory.length > 0) {
      const prev = folderHistory[folderHistory.length - 1];
      setFolderHistory((h) => h.slice(0, -1));
      openFolder(prev, false);
      return;
    }
    setActiveFolder(null);
    setFolderFiles([]);
    setFolderError(null);
  };

  const handleRetryCurrent = () => {
    if (source === 'jimaku') {
      if (activeJimakuEntry) {
        openJimakuEntry(activeJimakuEntry);
      } else {
        runJimakuSearch(jimakuQuery);
      }
      return;
    }
    if (activeFolder) {
      openFolder(activeFolder, false);
    } else {
      loadIndex(true);
    }
  };

  const handleClickFile = async (file: KitsunekkoFileEntry) => {
    if (file.isDir && file.dirParam) {
      openFolder({ name: file.name, dirParam: file.dirParam }, true);
      return;
    }
    setBusyItem(file.name);
    setFolderError(null);
    setStatusNote(null);
    try {
      const res = await window.desktopApi.asbKitsunekkoDownload(file.url, file.name);
      if (res.kind === 'track') {
        onLoadedTrack(res.track, targetSlot);
        onClose();
      } else if (res.kind === 'zip') {
        setActiveZip({
          zipCacheKey: res.zipCacheKey,
          fileName: res.fileName,
          entries: res.entries,
        });
        setZipFilter('');
      } else {
        setStatusNote(
          isVi
            ? `File "${res.fileName}" là định dạng .${res.ext}. Bạn có thể giải nén rồi kéo thả .srt/.ass vào màn hình video, hoặc bấm "Tìm trên Jimaku.cc" để tải bản .ass/.srt rời từng tập.`
            : `"${res.fileName}" is a .${res.ext} archive. Extract and drag-drop the .srt/.ass onto the player, or open Jimaku.cc for individual .ass/.srt episodes.`
        );
        window.open(res.sourceUrl, '_blank');
      }
    } catch (err) {
      setFolderError(cleanIpcError(err));
    } finally {
      setBusyItem(null);
    }
  };

  const handlePickZipEntry = async (entry: KitsunekkoZipEntryInfo) => {
    if (!activeZip) return;
    setBusyItem(entry.entryPath);
    setFolderError(null);
    try {
      const track = await window.desktopApi.asbExtractZipSubtitle(
        activeZip.zipCacheKey,
        entry.entryPath
      );
      onLoadedTrack(track, targetSlot);
      onClose();
    } catch (err) {
      setFolderError(cleanIpcError(err));
    } finally {
      setBusyItem(null);
    }
  };

  const filteredZipEntries = useMemo(() => {
    if (!activeZip) return [];
    const q = zipFilter.trim().toLowerCase();
    if (!q) return activeZip.entries;
    return activeZip.entries.filter((e) => e.name.toLowerCase().includes(q));
  }, [activeZip, zipFilter]);

  const inFolderView = Boolean(activeFolder || activeJimakuEntry);
  const currentError =
    source === 'jimaku'
      ? folderError || jimakuError
      : folderError || indexError;
  const onlyUnsupportedArchives =
    source === 'kitsunekko' &&
    Boolean(activeFolder) &&
    !loadingFolder &&
    folderFiles.length > 0 &&
    folderFiles.every((f) => !f.isDir && (f.ext === 'rar' || f.ext === '7z'));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card asb-modal-card asb-kitsu-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="asb-modal-title-group">
            <Subtitles size={18} />
            <div>
              <h3>
                {isVi
                  ? 'Kho Phụ Đề Nhật — Kitsunekko & Jimaku'
                  : 'Japanese Subtitles — Kitsunekko & Jimaku'}
              </h3>
              <p className="asb-modal-sub">
                {source === 'kitsunekko'
                  ? entries.length > 0
                    ? isVi
                      ? `${entries.length.toLocaleString()} bộ anime • Tự động thử lại khi 503 • Tự nhận UTF-8 / Shift-JIS & .ZIP`
                      : `${entries.length.toLocaleString()} anime series • Auto 503 retry • UTF-8 / Shift-JIS & .ZIP`
                    : 'kitsunekko.net/dirlist.php?dir=subtitles/japanese/'
                  : isVi
                    ? 'Jimaku.cc Official API • 10.000+ anime & J-Drama • Tải thẳng tập .ASS / .SRT rời'
                    : 'Jimaku.cc Official API • 10,000+ anime & J-Drama • Direct .ASS / .SRT episodes'}
              </p>
            </div>
          </div>

          <div className="asb-modal-header-actions">
            <div className="asb-slot-switch">
              <button
                type="button"
                className={targetSlot === 'primary' ? 'active' : ''}
                onClick={() => setTargetSlot('primary')}
              >
                {isVi ? 'Phụ đề chính (JP)' : 'Primary (JP)'}
              </button>
              <button
                type="button"
                className={targetSlot === 'secondary' ? 'active' : ''}
                onClick={() => setTargetSlot('secondary')}
              >
                {isVi ? 'Phụ đề phụ' : 'Secondary'}
              </button>
            </div>
            {source === 'kitsunekko' && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => loadIndex(true)}
                disabled={loadingIndex}
                title={isVi ? 'Làm mới danh mục Kitsunekko' : 'Refresh Kitsunekko index'}
              >
                <RefreshCw size={14} className={loadingIndex ? 'spin' : ''} />
              </button>
            )}
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Source Switcher + Navigation / Search Bar */}
        <div className="asb-kitsu-toolbar">
          <div className="asb-kitsu-source-tabs">
            <button
              type="button"
              className={source === 'kitsunekko' ? 'active' : ''}
              onClick={() => handleSwitchSource('kitsunekko')}
            >
              Kitsunekko.net
            </button>
            <button
              type="button"
              className={source === 'jimaku' ? 'active' : ''}
              onClick={() => handleSwitchSource('jimaku')}
            >
              Jimaku.cc {savedApiKey.trim() ? '✓' : ''}
            </button>
          </div>

          {(inFolderView || activeZip) && (
            <button type="button" className="btn btn-subtle btn-xs" onClick={handleGoBack}>
              <ArrowLeft size={14} />
              <span>{isVi ? 'Quay lại' : 'Back'}</span>
            </button>
          )}

          {!inFolderView && !activeZip ? (
            source === 'kitsunekko' ? (
              <div className="asb-search-input-wrap">
                <Search size={15} />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={
                    isVi
                      ? 'Tìm tên anime (vd: Frieren, 3-gatsu, Kimetsu, Monogatari, 07-Ghost...)'
                      : 'Search anime title (e.g. Frieren, 3-gatsu, Kimetsu, Monogatari...)'
                  }
                />
                {query && (
                  <button type="button" className="icon-btn" onClick={() => setQuery('')}>
                    <X size={14} />
                  </button>
                )}
              </div>
            ) : (
              <form
                className="asb-search-input-wrap"
                onSubmit={(e) => {
                  e.preventDefault();
                  runJimakuSearch(jimakuQuery);
                }}
              >
                <Search size={15} />
                <input
                  autoFocus
                  value={jimakuQuery}
                  onChange={(e) => setJimakuQuery(e.target.value)}
                  placeholder={
                    isVi
                      ? 'Nhập tên anime (Anh / Romaji / Nhật) rồi nhấn Enter...'
                      : 'Enter anime title (EN / Romaji / JP) and press Enter...'
                  }
                />
                <button
                  type="submit"
                  className="btn btn-primary btn-xs"
                  disabled={!savedApiKey.trim() || jimakuLoading}
                >
                  {isVi ? 'Tìm' : 'Search'}
                </button>
              </form>
            )
          ) : activeZip ? (
            <div className="asb-search-input-wrap">
              <Archive size={15} />
              <input
                autoFocus
                value={zipFilter}
                onChange={(e) => setZipFilter(e.target.value)}
                placeholder={
                  isVi
                    ? `Lọc tập trong ${activeZip.fileName} (${activeZip.entries.length} file)...`
                    : `Filter episodes in ${activeZip.fileName} (${activeZip.entries.length} files)...`
                }
              />
            </div>
          ) : (
            <div className="asb-kitsu-breadcrumb">
              <Folder size={15} />
              <strong>{activeFolder?.name || activeJimakuEntry?.name}</strong>
              <span className="asb-kitsu-count">
                ({folderFiles.length} {isVi ? 'tệp' : 'items'})
              </span>
            </div>
          )}
        </div>

        {/* Clean Error Banner with 1-Click Retry + Jimaku Fallback */}
        {currentError && (
          <div className="asb-alert-error asb-alert-error-row">
            <span>{currentError}</span>
            <div className="asb-alert-actions">
              <button
                type="button"
                className="btn btn-subtle btn-xs"
                onClick={handleRetryCurrent}
                disabled={loadingFolder || loadingIndex || jimakuLoading}
              >
                <RefreshCw size={12} />
                <span>{isVi ? 'Thử lại' : 'Retry'}</span>
              </button>
              {source === 'kitsunekko' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => openOnJimaku(activeFolder?.name || query)}
                >
                  <ExternalLink size={12} />
                  <span>{isVi ? 'Tìm trên Jimaku.cc' : 'Search Jimaku.cc'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {onlyUnsupportedArchives && (
          <div className="asb-alert-info asb-kitsu-rar-tip">
            <span>
              {isVi
                ? 'Bộ này trên Kitsunekko chỉ có tệp nén .RAR/.7Z — bạn có thể tìm bản .ASS/.SRT rời từng tập trên Jimaku.cc:'
                : 'This series only has .RAR/.7Z packs on Kitsunekko — grab individual .ASS/.SRT files on Jimaku.cc:'}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => openOnJimaku(activeFolder?.name)}
            >
              <ExternalLink size={12} />
              <span>{isVi ? 'Tìm trên Jimaku.cc' : 'Open on Jimaku.cc'}</span>
            </button>
          </div>
        )}

        {statusNote && <div className="asb-alert-info">{statusNote}</div>}

        {/* Content List */}
        <div className="asb-kitsu-body">
          {source === 'jimaku' && !savedApiKey.trim() && !activeZip ? (
            <div className="asb-jimaku-key-box">
              <KeyRound size={26} />
              <h4>
                {isVi
                  ? 'Kết nối Jimaku.cc API (Miễn phí, 10.000+ Anime, Không lỗi 503)'
                  : 'Connect Jimaku.cc Official API (Free, 10,000+ Anime, No 503s)'}
              </h4>
              <p>
                {isVi
                  ? 'Jimaku.cc yêu cầu API Key cá nhân miễn phí để tìm kiếm trong app. Tạo tài khoản tại jimaku.cc/account → copy API Key và dán vào đây 1 lần duy nhất:'
                  : 'Jimaku.cc requires a free personal API Key for in-app search. Sign in at jimaku.cc/account → copy your API Key and paste it once below:'}
              </p>
              <div className="asb-jimaku-key-row">
                <input
                  type="password"
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder={isVi ? 'Dán Jimaku API Key vào đây...' : 'Paste Jimaku API Key here...'}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveJimakuKey();
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!apiKeyDraft.trim()}
                  onClick={handleSaveJimakuKey}
                >
                  {isVi ? 'Lưu & Tìm kiếm' : 'Save & Search'}
                </button>
              </div>
              <div className="asb-jimaku-key-links">
                <a href="https://jimaku.cc/account" target="_blank" rel="noreferrer">
                  <ExternalLink size={12} /> {isVi ? 'Lấy API Key miễn phí tại jimaku.cc/account' : 'Get free API Key at jimaku.cc/account'}
                </a>
                <a
                  href={
                    (jimakuQuery || query).trim()
                      ? `https://jimaku.cc/?query=${encodeURIComponent((jimakuQuery || query).trim())}`
                      : 'https://jimaku.cc/'
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={12} /> {isVi ? 'Hoặc mở trực tiếp web jimaku.cc' : 'Or browse jimaku.cc in browser'}
                </a>
              </div>
            </div>
          ) : !inFolderView && !activeZip ? (
            source === 'kitsunekko' ? (
              loadingIndex ? (
                <div className="asb-kitsu-empty">
                  <Loader2 size={24} className="spin" />
                  <p>
                    {isVi
                      ? 'Đang tải danh sách ~2.600 bộ anime từ Kitsunekko...'
                      : 'Loading ~2,600 anime series from Kitsunekko...'}
                  </p>
                </div>
              ) : filteredAnime.length === 0 ? (
                <div className="asb-kitsu-empty">
                  <p>{isVi ? 'Không tìm thấy bộ anime phù hợp.' : 'No matching anime series found.'}</p>
                </div>
              ) : (
                <div className="asb-kitsu-grid">
                  {filteredAnime.map((anime) => (
                    <button
                      key={anime.dirParam}
                      type="button"
                      className="asb-kitsu-folder-item"
                      onClick={() => openFolder({ name: anime.name, dirParam: anime.dirParam }, false)}
                    >
                      <Folder size={15} className="asb-kitsu-folder-icon" />
                      <span className="asb-kitsu-folder-name">{anime.name}</span>
                    </button>
                  ))}
                </div>
              )
            ) : jimakuLoading ? (
              <div className="asb-kitsu-empty">
                <Loader2 size={24} className="spin" />
                <p>{isVi ? 'Đang tìm kiếm trên Jimaku.cc...' : 'Searching Jimaku.cc...'}</p>
              </div>
            ) : jimakuEntries.length === 0 ? (
              <div className="asb-kitsu-empty">
                <p>
                  {isVi
                    ? 'Nhập tên bộ anime vào ô tìm kiếm phía trên và nhấn Enter (vd: 07-Ghost, Frieren, Madoka...).'
                    : 'Type an anime title above and press Enter (e.g. 07-Ghost, Frieren, Madoka...).'}
                </p>
              </div>
            ) : (
              <div className="asb-kitsu-grid">
                {jimakuEntries.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="asb-kitsu-folder-item"
                    onClick={() => openJimakuEntry(entry)}
                    title={
                      [entry.japaneseName, entry.englishName].filter(Boolean).join(' • ') ||
                      entry.name
                    }
                  >
                    <Folder size={15} className="asb-kitsu-folder-icon" />
                    <span className="asb-kitsu-folder-name">
                      {entry.name}
                      {entry.japaneseName ? ` (${entry.japaneseName})` : ''}
                    </span>
                  </button>
                ))}
              </div>
            )
          ) : activeZip ? (
            <div className="asb-kitsu-file-list">
              {filteredZipEntries.map((entry) => (
                <button
                  key={entry.entryPath}
                  type="button"
                  className="asb-kitsu-file-row"
                  disabled={Boolean(busyItem)}
                  onClick={() => handlePickZipEntry(entry)}
                >
                  <FileText size={15} />
                  <span className="asb-kitsu-file-name">{entry.name}</span>
                  <span className={`asb-ext-badge ext-${entry.ext}`}>{entry.ext.toUpperCase()}</span>
                  {busyItem === entry.entryPath ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <span className="asb-load-pill">{isVi ? 'Nạp ngay' : 'Load'}</span>
                  )}
                </button>
              ))}
            </div>
          ) : loadingFolder ? (
            <div className="asb-kitsu-empty">
              <Loader2 size={22} className="spin" />
              <p>
                {isVi
                  ? 'Đang mở thư mục phụ đề (tự động thử lại nếu server bận)...'
                  : 'Loading subtitle folder (auto-retrying if server is busy)...'}
              </p>
            </div>
          ) : folderFiles.length === 0 ? (
            <div className="asb-kitsu-empty">
              <p>
                {currentError
                  ? isVi
                    ? 'Không tải được thư mục lúc này — hãy bấm "Thử lại" hoặc "Tìm trên Jimaku.cc" ở thanh báo đỏ phía trên.'
                    : 'Could not load folder right now — click "Retry" or "Search Jimaku.cc" above.'
                  : isVi
                    ? 'Thư mục này chưa có file phụ đề nào.'
                    : 'This folder is empty.'}
              </p>
            </div>
          ) : (
            <div className="asb-kitsu-file-list">
              {folderFiles.map((file) => {
                const isDirectSub =
                  file.ext === 'srt' || file.ext === 'ass' || file.ext === 'ssa' || file.ext === 'vtt';
                const isZip = file.ext === 'zip';
                const isUnsupportedArchive = file.ext === 'rar' || file.ext === '7z';
                return (
                  <button
                    key={file.href}
                    type="button"
                    className="asb-kitsu-file-row"
                    disabled={Boolean(busyItem)}
                    onClick={() => handleClickFile(file)}
                  >
                    {file.isDir ? (
                      <Folder size={15} className="asb-kitsu-folder-icon" />
                    ) : isZip || isUnsupportedArchive ? (
                      <Archive size={15} />
                    ) : (
                      <FileText size={15} />
                    )}
                    <span className="asb-kitsu-file-name">{file.name}</span>
                    {file.sizeText && <span className="asb-kitsu-meta">{file.sizeText}</span>}
                    {!file.isDir && (
                      <span className={`asb-ext-badge ext-${file.ext}`}>
                        {file.ext.toUpperCase()}
                      </span>
                    )}
                    {busyItem === file.name ? (
                      <Loader2 size={14} className="spin" />
                    ) : file.isDir ? (
                      <span className="asb-load-pill">{isVi ? 'Mở' : 'Open'}</span>
                    ) : isDirectSub ? (
                      <span className="asb-load-pill">
                        <Download size={12} /> {isVi ? 'Nạp' : 'Load'}
                      </span>
                    ) : isZip ? (
                      <span className="asb-load-pill">
                        <Archive size={12} /> {isVi ? 'Chọn tập' : 'Pick Ep'}
                      </span>
                    ) : (
                      <span className="asb-load-pill is-ext">
                        <ExternalLink size={12} /> {isVi ? 'Tải ngoài' : 'External'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="asb-kitsu-footer">
          <span>
            {source === 'jimaku'
              ? savedApiKey.trim()
                ? isVi
                  ? 'Đang kết nối Jimaku.cc Official API (ổn định, 10.000+ bộ anime).'
                  : 'Connected to Jimaku.cc Official API (10,000+ series).'
                : isVi
                  ? 'Jimaku.cc là kho phụ đề thay thế hiện đại cho Kitsunekko.'
                  : 'Jimaku.cc is the modern successor to Kitsunekko.'
              : fromCache
                ? isVi
                  ? 'Đã lưu bộ nhớ đệm danh mục 24h & thư mục 30 phút để tránh lỗi 503.'
                  : 'Cached index (24h) & folders (30m) with automatic 503 retry.'
                : isVi
                  ? 'Danh mục mới đồng bộ từ kitsunekko.net.'
                  : 'Freshly synced from kitsunekko.net.'}
          </span>
          <div className="asb-kitsu-footer-links">
            {source === 'jimaku' && savedApiKey.trim() && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  setSavedApiKey('');
                  setApiKeyDraft('');
                  onSaveJimakuApiKey?.('');
                  setJimakuEntries([]);
                  setActiveJimakuEntry(null);
                }}
              >
                {isVi ? 'Đổi API Key' : 'Change Key'}
              </button>
            )}
            <a
              href={
                source === 'jimaku'
                  ? 'https://jimaku.cc/'
                  : 'https://kitsunekko.net/dirlist.php?dir=subtitles%2Fjapanese%2F'
              }
              target="_blank"
              rel="noreferrer"
              className="asb-kitsu-ext-link"
            >
              <ExternalLink size={13} /> {source === 'jimaku' ? 'jimaku.cc' : 'kitsunekko.net'}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
