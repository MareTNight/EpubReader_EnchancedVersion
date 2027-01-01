import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Download,
  ExternalLink,
  FileText,
  Folder,
  Loader2,
  RefreshCw,
  Search,
  Subtitles,
  X,
} from 'lucide-react';
import type {
  KitsunekkoAnimeEntry,
  KitsunekkoFileEntry,
  KitsunekkoZipEntryInfo,
  ParsedSubtitleTrack,
  UiLanguage,
} from '../types';

interface KitsunekkoSubModalProps {
  language: UiLanguage;
  initialTargetSlot?: 'primary' | 'secondary';
  onLoadedTrack: (track: ParsedSubtitleTrack, slot: 'primary' | 'secondary') => void;
  onClose: () => void;
}

export const KitsunekkoSubModal: React.FC<KitsunekkoSubModalProps> = ({
  language,
  initialTargetSlot = 'primary',
  onLoadedTrack,
  onClose,
}) => {
  const isVi = language === 'vi';
  const [targetSlot, setTargetSlot] = useState<'primary' | 'secondary'>(initialTargetSlot);
  const [entries, setEntries] = useState<KitsunekkoAnimeEntry[]>([]);
  const [loadingIndex, setLoadingIndex] = useState(true);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [query, setQuery] = useState('');

  // Folder drill-down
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

  const loadIndex = async (forceRefresh = false) => {
    setLoadingIndex(true);
    setIndexError(null);
    try {
      const res = await window.desktopApi.asbKitsunekkoIndex(forceRefresh);
      setEntries(res.entries || []);
      setFromCache(res.fromCache);
    } catch (err) {
      setIndexError(err instanceof Error ? err.message : String(err));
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
    setActiveZip(null);
    setLoadingFolder(true);
    setFolderError(null);
    setStatusNote(null);
    try {
      const files = await window.desktopApi.asbKitsunekkoListFolder(folder.dirParam);
      setFolderFiles(files);
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : String(err));
      setFolderFiles([]);
    } finally {
      setLoadingFolder(false);
    }
  };

  const handleGoBack = () => {
    if (activeZip) {
      setActiveZip(null);
      setZipFilter('');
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
            ? `File "${res.fileName}" là định dạng .${res.ext}. Hãy bấm mở link tải ngoài, giải nén rồi kéo thả file .srt/.ass vào màn hình video.`
            : `"${res.fileName}" is a .${res.ext} archive. Download it externally, extract, and drag-drop the .srt/.ass file onto the player.`
        );
        window.open(res.sourceUrl, '_blank');
      }
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : String(err));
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
      setFolderError(err instanceof Error ? err.message : String(err));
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
              <h3>{isVi ? 'Kho Phụ Đề Nhật — Kitsunekko.net' : 'Japanese Subtitles — Kitsunekko.net'}</h3>
              <p className="asb-modal-sub">
                {entries.length > 0
                  ? isVi
                    ? `${entries.length.toLocaleString()} bộ anime • Tự nhận UTF-8 / Shift-JIS & giải nén .ZIP`
                    : `${entries.length.toLocaleString()} anime series • Auto UTF-8 / Shift-JIS & .ZIP unpacker`
                  : 'kitsunekko.net/dirlist.php?dir=subtitles/japanese/'}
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
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => loadIndex(true)}
              disabled={loadingIndex}
              title={isVi ? 'Làm mới danh mục Kitsunekko' : 'Refresh Kitsunekko index'}
            >
              <RefreshCw size={14} className={loadingIndex ? 'spin' : ''} />
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Navigation / Search Bar */}
        <div className="asb-kitsu-toolbar">
          {(activeFolder || activeZip) && (
            <button type="button" className="btn btn-subtle btn-xs" onClick={handleGoBack}>
              <ArrowLeft size={14} />
              <span>{isVi ? 'Quay lại' : 'Back'}</span>
            </button>
          )}

          {!activeFolder && !activeZip ? (
            <div className="asb-search-input-wrap">
              <Search size={15} />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  isVi
                    ? 'Tìm tên anime (vd: Frieren, 3-gatsu, Kimetsu, Monogatari, Chainsaw...)'
                    : 'Search anime title (e.g. Frieren, 3-gatsu, Kimetsu, Monogatari...)'
                }
              />
              {query && (
                <button type="button" className="icon-btn" onClick={() => setQuery('')}>
                  <X size={14} />
                </button>
              )}
            </div>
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
              <strong>{activeFolder?.name}</strong>
              <span className="asb-kitsu-count">
                ({folderFiles.length} {isVi ? 'tệp' : 'items'})
              </span>
            </div>
          )}
        </div>

        {(indexError || folderError) && (
          <div className="asb-alert-error">
            <span>{indexError || folderError}</span>
          </div>
        )}
        {statusNote && <div className="asb-alert-info">{statusNote}</div>}

        {/* Content List */}
        <div className="asb-kitsu-body">
          {!activeFolder && !activeZip ? (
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
              <p>{isVi ? 'Đang mở thư mục phụ đề...' : 'Loading subtitle folder...'}</p>
            </div>
          ) : folderFiles.length === 0 ? (
            <div className="asb-kitsu-empty">
              <p>{isVi ? 'Thư mục này chưa có file phụ đề nào.' : 'This folder is empty.'}</p>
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
            {fromCache
              ? isVi
                ? 'Đã lưu bộ nhớ đệm danh mục 24h để tìm kiếm tức thì.'
                : 'Cached index (24h TTL) for instant search.'
              : isVi
                ? 'Danh mục mới tải trực tiếp từ kitsunekko.net.'
                : 'Freshly synced from kitsunekko.net.'}
          </span>
          <a
            href="https://kitsunekko.net/dirlist.php?dir=subtitles%2Fjapanese%2F"
            target="_blank"
            rel="noreferrer"
            className="asb-kitsu-ext-link"
          >
            <ExternalLink size={13} /> kitsunekko.net
          </a>
        </div>
      </div>
    </div>
  );
};
