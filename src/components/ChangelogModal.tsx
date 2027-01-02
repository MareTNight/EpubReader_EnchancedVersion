import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  RefreshCw,
  Sparkles,
  Tag,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AppUpdateCheckResult,
  ChangelogFetchResult,
  ReleaseLogEntry,
  UiLanguage,
  UpdateDownloadProgress,
} from '../types';

interface ChangelogModalProps {
  language: UiLanguage;
  appVersion: string;
  updateInfo: AppUpdateCheckResult | null;
  updateChecking: boolean;
  updateInstalling: boolean;
  updateProgress: UpdateDownloadProgress | null;
  onCheckForUpdate: () => Promise<void> | void;
  onInstallUpdate: () => Promise<void> | void;
  onClose: () => void;
}

function compareSemverClient(a: string, b: string): number {
  const pa = String(a || '')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

function formatReleaseDate(iso: string, language: UiLanguage): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleDateString(language === 'vi' ? 'vi-VN' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function renderCodeSegments(text: string, keyPrefix: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) =>
    part.startsWith('`') && part.endsWith('`') && part.length > 2 ? (
      <code key={`${keyPrefix}-c-${idx}`} className="changelog-inline-code">
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    )
  );
}

/**
 * Safely renders inline Markdown (**bold**, `code`, *italic*) as React nodes without innerHTML.
 */
function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      const inner = token.slice(2, -2);
      const k = `b-${keyIdx++}`;
      nodes.push(<strong key={k}>{renderCodeSegments(inner, k)}</strong>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={`c-${keyIdx++}`} className="changelog-inline-code">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      const k = `i-${keyIdx++}`;
      nodes.push(<em key={k}>{renderCodeSegments(token.slice(1, -1), k)}</em>);
    } else {
      nodes.push(token);
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

const ReleaseBodyMarkdown: React.FC<{ body: string }> = ({ body }) => {
  const lines = String(body || '')
    .replace(/\r\n/g, '\n')
    .split('\n');

  const elements: React.ReactNode[] = [];
  let bulletBuffer: string[] = [];

  const flushBullets = (keyPrefix: string) => {
    if (bulletBuffer.length === 0) return;
    elements.push(
      <ul key={`ul-${keyPrefix}`} className="changelog-list">
        {bulletBuffer.map((item, idx) => (
          <li key={idx}>{renderInlineMarkdown(item)}</li>
        ))}
      </ul>
    );
    bulletBuffer = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line || line === '---' || line === '***') {
      flushBullets(`sep-${idx}`);
      return;
    }

    if (/^#{1,4}\s+/.test(line)) {
      flushBullets(`h-${idx}`);
      const heading = line.replace(/^#{1,4}\s+/, '');
      elements.push(
        <h4 key={`h-${idx}`} className="changelog-section-title">
          {renderInlineMarkdown(heading)}
        </h4>
      );
      return;
    }

    if (/^[-*•]\s+/.test(line)) {
      bulletBuffer.push(line.replace(/^[-*•]\s+/, ''));
      return;
    }

    flushBullets(`p-${idx}`);
    elements.push(
      <p key={`p-${idx}`} className="changelog-para">
        {renderInlineMarkdown(line)}
      </p>
    );
  });

  flushBullets('end');
  return <div className="changelog-body-md">{elements}</div>;
};

export const ChangelogModal: React.FC<ChangelogModalProps> = ({
  language,
  appVersion,
  updateInfo,
  updateChecking,
  updateInstalling,
  updateProgress,
  onCheckForUpdate,
  onInstallUpdate,
  onClose,
}) => {
  const isVi = language === 'vi';
  const [data, setData] = useState<ChangelogFetchResult | null>(null);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.desktopApi.getChangelog?.(language);
      if (res) setData(res);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [language]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const currentVer = appVersion || data?.currentVersion || updateInfo?.currentVersion || '';
  const entries: ReleaseLogEntry[] = data?.entries || [];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card changelog-modal"
        role="dialog"
        aria-modal="true"
        aria-label={isVi ? 'Nhật ký cập nhật' : 'Update Logs'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="changelog-header">
          <div className="changelog-header-left">
            <div className="changelog-icon-badge">
              <Sparkles size={19} />
            </div>
            <div>
              <h2 className="changelog-title">
                {isVi ? 'Nhật ký cập nhật — Có gì mới?' : "Update Logs — What's New"}
              </h2>
              <div className="changelog-subtitle-row">
                {currentVer && (
                  <span className="changelog-current-pill">
                    <Tag size={11} />
                    <span>
                      {isVi ? `Phiên bản đang cài: v${currentVer}` : `Installed: v${currentVer}`}
                    </span>
                  </span>
                )}
                {!loading && data && (
                  <span
                    className={`changelog-source-pill ${data.source === 'github' ? 'is-online' : 'is-offline'}`}
                  >
                    {data.source === 'github' ? (
                      <>
                        <CheckCircle2 size={11} />
                        <span>{isVi ? 'Đồng bộ từ GitHub Releases' : 'Synced with GitHub Releases'}</span>
                      </>
                    ) : (
                      <>
                        <WifiOff size={11} />
                        <span>{isVi ? 'Bản ghi tích hợp (Offline)' : 'Bundled Offline Logs'}</span>
                      </>
                    )}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="changelog-header-actions">
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              disabled={loading || updateChecking}
              onClick={() => {
                loadLogs();
                onCheckForUpdate();
              }}
              title={isVi ? 'Làm mới danh sách cập nhật từ GitHub' : 'Refresh releases from GitHub'}
            >
              <RefreshCw size={13} className={loading || updateChecking ? 'spin' : ''} />
              <span>{isVi ? 'Kiểm tra mới' : 'Refresh'}</span>
            </button>
            <button type="button" className="icon-btn" onClick={onClose} title={isVi ? 'Đóng' : 'Close'}>
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Highlight Banner when a newer version is ready to install */}
        {updateInfo?.hasUpdate && (
          <div className="changelog-update-callout">
            <div className="changelog-callout-info">
              <div className="changelog-callout-title">
                <span className="app-update-badge">NEW v{updateInfo.latestVersion}</span>
                <strong>
                  {isVi
                    ? `Có bản cập nhật mới! (v${updateInfo.currentVersion} → v${updateInfo.latestVersion})`
                    : `New update available! (v${updateInfo.currentVersion} → v${updateInfo.latestVersion})`}
                </strong>
              </div>
              <p>
                {isVi
                  ? 'Bấm cập nhật 1-Click để nâng cấp tự động — toàn bộ sách EPUB, thẻ SRS và tiến độ học của bạn được giữ nguyên 100%.'
                  : 'Click 1-Click Update to upgrade in place — all EPUB books, SRS decks & study history stay 100% intact.'}
              </p>
              {updateInstalling && updateProgress && (
                <div className="changelog-progress-row">
                  <div className="app-update-progress-track">
                    <div
                      className="app-update-progress-fill"
                      style={{ width: `${Math.max(4, updateProgress.percent)}%` }}
                    />
                  </div>
                  <span>
                    {updateProgress.phase === 'launching'
                      ? isVi
                        ? 'Đang mở trình cài đặt...'
                        : 'Launching installer...'
                      : `${updateProgress.percent}%`}
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={updateInstalling}
              onClick={() => onInstallUpdate()}
            >
              <Download size={14} />
              <span>
                {updateInstalling
                  ? isVi
                    ? 'Đang tải...'
                    : 'Downloading...'
                  : updateInfo.isPortableRuntime
                    ? isVi
                      ? `Tải Portable v${updateInfo.latestVersion}`
                      : `Download Portable v${updateInfo.latestVersion}`
                    : isVi
                      ? `Cập nhật 1-Click v${updateInfo.latestVersion}`
                      : `1-Click Update v${updateInfo.latestVersion}`}
              </span>
            </button>
          </div>
        )}

        <div className="changelog-timeline">
          {loading && entries.length === 0 ? (
            <div className="changelog-loading">
              <History size={28} className="spin" />
              <p>{isVi ? 'Đang tải nhật ký phiên bản...' : 'Loading release history...'}</p>
            </div>
          ) : (
            entries.map((entry, idx) => {
              const cmp = currentVer ? compareSemverClient(entry.version, currentVer) : 0;
              const isInstalled = Boolean(currentVer) && cmp === 0;
              const isNewer = Boolean(currentVer) && cmp > 0;
              const isLatest = idx === 0;
              const dateText = formatReleaseDate(entry.publishedAt, language);

              return (
                <article
                  key={entry.version}
                  className={`changelog-card ${isNewer ? 'is-newer' : ''} ${isInstalled ? 'is-installed' : ''}`}
                >
                  <div className="changelog-card-head">
                    <div className="changelog-card-title-group">
                      <span className="changelog-ver-badge">v{entry.version}</span>
                      {isNewer && (
                        <span className="changelog-status-tag tag-new">
                          {isVi ? 'Bản mới' : 'Update'}
                        </span>
                      )}
                      {isInstalled && (
                        <span className="changelog-status-tag tag-installed">
                          {isVi ? 'Đang dùng' : 'Current'}
                        </span>
                      )}
                      {isLatest && !isNewer && !isInstalled && (
                        <span className="changelog-status-tag tag-latest">
                          {isVi ? 'Mới nhất' : 'Latest'}
                        </span>
                      )}
                      <h3 className="changelog-entry-name">{entry.name}</h3>
                    </div>

                    <div className="changelog-card-meta">
                      {dateText && <span className="changelog-date">{dateText}</span>}
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => window.desktopApi.openReleasePage?.(entry.url)}
                        title={isVi ? 'Mở trên GitHub' : 'Open on GitHub'}
                      >
                        <ExternalLink size={12} />
                        <span>GitHub</span>
                      </button>
                    </div>
                  </div>

                  <ReleaseBodyMarkdown body={entry.body} />
                </article>
              );
            })
          )}
        </div>

        <div className="changelog-footer">
          <span className="changelog-footer-hint">
            {isVi
              ? 'Mẹo: Ứng dụng tự kiểm tra bản mới trên GitHub Releases mỗi khi khởi động.'
              : 'Tip: The app automatically checks GitHub Releases on launch.'}
          </span>
          <div className="changelog-footer-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => window.desktopApi.openReleasePage?.()}
            >
              <ExternalLink size={13} />
              <span>{isVi ? 'Xem tất cả trên GitHub' : 'All GitHub Releases'}</span>
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
              {isVi ? 'Đã hiểu' : 'Got it'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
