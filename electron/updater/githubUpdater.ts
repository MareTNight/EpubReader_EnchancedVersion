import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const GITHUB_REPO_OWNER = 'MareTNight';
export const GITHUB_REPO_NAME = 'EpubReader_EnchancedVersion';
export const GITHUB_RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const GITHUB_RELEASES_LIST_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases?per_page=12`;
export const GITHUB_RELEASES_WEB_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const ALLOWED_DOWNLOAD_PREFIX = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/download/`;

export type ChangelogLanguage = 'vi' | 'en';

export interface ReleaseLogEntry {
  version: string;
  tag: string;
  name: string;
  publishedAt: string;
  body: string;
  url: string;
  isPrerelease: boolean;
}

export interface LocalizedBundledReleaseEntry {
  version: string;
  tag: string;
  nameVi: string;
  nameEn: string;
  publishedAt: string;
  bodyVi: string;
  bodyEn: string;
  url: string;
  isPrerelease: boolean;
}

export interface ChangelogFetchResult {
  currentVersion: string;
  entries: ReleaseLogEntry[];
  source: 'github' | 'bundled';
  error?: string;
}

const VI_DIACRITIC_RE =
  /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵÀÁẢÃẠẰẮẲẴẶẦẤẨẪẬÈÉẺẼẸỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌỒỐỔỖỘỜỚỞỠỢÙÚỦŨỤỪỨỬỮỰỲÝỶỸỴ]/;

export const BUNDLED_LOCALIZED_CHANGELOG: LocalizedBundledReleaseEntry[] = [
  {
    version: '1.7.5',
    tag: 'v1.7.5',
    nameVi: 'v1.7.5 — Chuẩn hóa 100% song ngữ Việt / Anh toàn ứng dụng',
    nameEn: 'v1.7.5 — Complete English & Vietnamese Localization Polish',
    publishedAt: '2027-01-02T16:40:00Z',
    url: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/tag/v1.7.5`,
    isPrerelease: false,
    bodyVi: [
      '### 🌐 Chuẩn hóa 100% ngôn ngữ Tiếng Việt & Tiếng Anh',
      '- **Nhật ký cập nhật song ngữ chuẩn**: Tự động hiển thị 100% tiếng Anh khi chọn giao diện English và 100% tiếng Việt khi chọn Tiếng Việt cho cả bản ghi đồng bộ từ GitHub Releases lẫn bản ghi offline tích hợp.',
      '- **Loại bỏ toàn bộ lỗi chồng chữ Anh–Việt**: Sửa dứt điểm các chuỗi cứng trộn lẫn ở nút đọc phát âm, Mini-Games, thanh kéo bảng phân tích đọc sách, SRS Deck, hộp thoại chọn tệp và thông báo lỗi Kitsunekko / Jimaku / AnkiConnect / Dịch thuật.',
    ].join('\n'),
    bodyEn: [
      '### 🌐 Complete English & Vietnamese Localization Polish',
      '- **Fully Localized Update Logs**: Release titles and notes now strictly match your selected interface language (100% English in English mode, 100% Vietnamese in Vietnamese mode) for both live GitHub Releases and bundled offline logs.',
      '- **Eliminated Mixed VI/EN String Overlaps**: Fixed all remaining hardcoded or mixed-language strings across Pronunciation Controls, Mini-Games, Reader split handle, SRS Deck controls, native file dialogs, and Kitsunekko / Jimaku / AnkiConnect / Translator errors.',
    ].join('\n'),
  },
  {
    version: '1.7.4',
    tag: 'v1.7.4',
    nameVi: 'v1.7.4 — Nhật ký cập nhật, Lưu phiên AnikotoTV & Tinh chỉnh giao diện',
    nameEn: 'v1.7.4 — In-App Update Logs, Persistent AnikotoTV Session & UI Polish',
    publishedAt: '2027-01-02T15:30:00Z',
    url: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/tag/v1.7.4`,
    isPrerelease: false,
    bodyVi: [
      '### ✨ Tính năng mới',
      '- **Nhật ký cập nhật trong app**: Xem chi tiết các tính năng & bản vá của từng phiên bản trực tiếp ngay trong ứng dụng (tự đồng bộ GitHub Releases + hỗ trợ xem Offline).',
      '- **Lưu phiên AnikotoTV tự động**: Khi bấm quay lại Thư viện rồi trở vào Xem Anime, trang AnikotoTV, tập phim đang xem, phụ đề và độ lệch giờ được giữ nguyên tức thì (`0ms`) và tự tạm dừng phát để không bị lọt tiếng. Cũng tự khôi phục tập gần nhất sau khi tắt mở lại app.',
      '### 🎨 Giao diện & Tối ưu',
      '- **Giao diện sắc nét & hiện đại hơn**: Tinh chỉnh thanh điều hướng Thư viện với Studio Hub 6 thẻ màu, thẻ sách, huy hiệu phiên bản và bố cục Anime Studio trên cả 3 chủ đề Sáng / Giấy cũ / Tối.',
      '- **Dọn dẹp tệp thừa**: Xóa tài nguyên không còn dùng và đồng bộ lối tắt Taskbar / Desktop.',
    ].join('\n'),
    bodyEn: [
      '### ✨ New Features',
      '- **In-App Update Logs**: View detailed release notes for every version directly inside the app (synced with GitHub Releases + offline fallback).',
      '- **Persistent AnikotoTV Session**: Returning to the Library and coming back to Anime Studio preserves your active AnikotoTV tab, episode, loaded subtitles, and timing offset instantly (`0ms`) while auto-pausing playback. Your last episode and subtitles also restore across full app restarts.',
      '### 🎨 UI Polish & Cleanup',
      '- **Refreshed Library & Studio Hub**: Upgraded the Library header with a clickable version badge, a 6-card color-coded Immersion Studio Hub, smoother book card hover effects, and sharper contrast across Light, Sepia, and Dark themes.',
      '- **Workspace Cleanup**: Removed unused assets and duplicate builds, and synced Taskbar & Desktop shortcuts.',
    ].join('\n'),
  },
  {
    version: '1.7.3',
    tag: 'v1.7.3',
    nameVi: 'v1.7.3 — Sửa lỗi Kitsunekko HTTP 503 & Tích hợp Jimaku.cc API',
    nameEn: 'v1.7.3 — Kitsunekko HTTP 503 Auto-Retry & Official Jimaku.cc API',
    publishedAt: '2027-01-02T11:15:00Z',
    url: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/tag/v1.7.3`,
    isPrerelease: false,
    bodyVi: [
      '### 🛠️ Khắc phục & Mở rộng nguồn phụ đề',
      '- **Sửa lỗi `Kitsunekko folder HTTP 503`**: Tự động thử lại tối đa 4 lần với giãn cách thông minh, lưu bộ nhớ đệm thư mục 30 phút và tự dùng cache dự phòng khi máy chủ quá tải.',
      '- **Thêm nguồn chính thức `Jimaku.cc` (REST API v1)**: Chuyển nguồn 1 chạm ngay trong khung tìm phụ đề khi cần tìm bản phụ đề mới hoặc thay thế Kitsunekko.',
    ].join('\n'),
    bodyEn: [
      '### 🛠️ Subtitle Reliability & New Source',
      '- **Fixed `Kitsunekko folder HTTP 503` Errors**: Added 4-attempt automatic retry with jittered exponential backoff, 30-minute folder caching, and stale-cache fallback during server spikes.',
      '- **Added Official `Jimaku.cc` REST API v1**: Switch sources in 1 click inside the subtitle explorer whenever Kitsunekko is slow or unavailable.',
    ].join('\n'),
  },
  {
    version: '1.7.2',
    tag: 'v1.7.2',
    nameVi: 'v1.7.2 — Tối ưu hiệu năng tối đa & Khởi động siêu nhanh',
    nameEn: 'v1.7.2 — Maximum Performance & Instant Cold-Start Optimization',
    publishedAt: '2027-01-01T16:40:00Z',
    url: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/tag/v1.7.2`,
    isPrerelease: false,
    bodyVi: [
      '### ⚡ Hiệu năng & Độ mượt',
      '- **Giảm 77.3% dung lượng khởi động ban đầu**: Tải lười (`React.lazy`) cho toàn bộ 8 Studio nặng giúp mở app nhanh hơn rõ rệt.',
      '- **Tự tạm dừng GPU/CPU nền**: Tự động ngắt vòng render Live2D & hình nền động khi đang xem Anime hoặc khi thu nhỏ cửa sổ.',
      '- **Tối ưu danh sách phụ đề & bộ đệm âm thanh 35s**: Memo hóa danh sách câu thoại, chống gửi IPC lặp và cắt giảm cấp phát bộ nhớ thừa.',
    ].join('\n'),
    bodyEn: [
      '### ⚡ Performance & Fluidity',
      '- **77.3% Smaller Cold-Start Bundle**: Route-level `React.lazy` splitting across all 8 studios significantly speeds up app launch.',
      '- **Zero Background GPU/CPU Waste**: Automatically pauses Live2D rendering and animated wallpapers while watching Anime or when minimized.',
      '- **Optimized Subtitle List & 35s Audio Buffer**: Memoized dialogue rendering, IPC deduplication, and zero-allocation audio buffering.',
    ].join('\n'),
  },
  {
    version: '1.7.1',
    tag: 'v1.7.1',
    nameVi: 'v1.7.1 — Hoàn thiện Anime Studio, Cinema Mode & Ngôn ngữ VI/EN',
    nameEn: 'v1.7.1 — Anime Studio Hardening, Safe Cinema Mode & VI/EN Sync',
    publishedAt: '2027-01-01T14:30:00Z',
    url: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/tag/v1.7.1`,
    isPrerelease: false,
    bodyVi: [
      '### 🛠️ Cải thiện trải nghiệm xem Anime',
      '- **Phụ đề khóa chặt trong khung video & hiện chuẩn khi phóng to**: Chế độ Cinema Mode thoát gọn bằng phím `Esc`, không bị kẹt toàn màn hình Windows.',
      '- **Tự dọn phụ đề khi đổi tập anime**: Kèm nút hoàn tác *Giữ lại* trong 6 giây và nút gỡ phụ đề trực tiếp.',
      '- **Đồng bộ 100% tiếng Việt / Tiếng Anh** cho toàn bộ nút bấm và bảng điều khiển.',
    ].join('\n'),
    bodyEn: [
      '### 🛠️ Anime Viewing Improvements',
      '- **Video-Locked Subtitles & Safe Cinema Mode**: Subtitles stay cleanly anchored inside the video frame even when enlarged, and `Esc` always exits Cinema Mode without trapping Windows fullscreen.',
      '- **Auto-Clear Stale Episode Subtitles**: Automatically clears old subtitles when switching anime/episodes, with a 6-second *Keep* undo button and 1-click unload.',
      '- **100% VI / EN Parity** across Anime Studio controls.',
    ].join('\n'),
  },
  {
    version: '1.7.0',
    tag: 'v1.7.0',
    nameVi: 'v1.7.0 — Anime & Video Immersion Studio (chuẩn asbplayer)',
    nameEn: 'v1.7.0 — Anime & Video Immersion Studio (asbplayer-grade)',
    publishedAt: '2027-01-01T12:00:00Z',
    url: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/tag/v1.7.0`,
    isPrerelease: false,
    bodyVi: [
      '### 🎬 Anime & Video Immersion Studio',
      '- **Xem AnikotoTV / Video máy tính** kèm phụ đề Nhật tương tác + Furigana Kuromoji.',
      '- **Tạo thẻ Anki chuẩn immersion (`M`)**: Tự chụp khung hình video + cắt giọng anime gốc qua bộ đệm 35 giây.',
      '- **Luyện nghe nâng cao**: Tự dừng mỗi câu, bỏ khoảng lặng, lặp câu (`R`) và tra từ tức thì trên phụ đề.',
    ].join('\n'),
    bodyEn: [
      '### 🎬 Anime & Video Immersion Studio',
      '- **Watch AnikotoTV / Local Videos** with interactive Japanese subtitles and Kuromoji Furigana.',
      '- **1-Key Anki Card Mining (`M`)**: Captures clean video frame screenshots and slices native anime dialogue audio from a 35-second rolling audio buffer.',
      '- **Active Immersion Tools**: Auto-Pause, Condensed Mode, line looping (`R`), and instant subtitle lookup.',
    ].join('\n'),
  },
  {
    version: '1.6.0',
    tag: 'v1.6.0',
    nameVi: 'v1.6.0 — Từ điển Jisho Pro Offline & Visual Novel Texthooker',
    nameEn: 'v1.6.0 — Offline Jisho Pro Dictionary & Visual Novel Texthooker',
    publishedAt: '2026-12-30T16:30:00Z',
    url: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/tag/v1.6.0`,
    isPrerelease: false,
    bodyVi: [
      '### 📖 Jisho Pro Offline & VN Texthooker',
      '- **Từ điển Jisho Pro (`Ctrl+K`)**: Tra 219.000+ từ vựng, tra Kanji theo bộ thủ, Hán Việt, thứ tự nét KanjiVG và câu ví dụ thực tế.',
      '- **Visual Novel Texthooker Studio**: Kết nối Textractor / WebSocket 6677 / Clipboard để tra từ và tạo thẻ Anki trực tiếp khi chơi Visual Novel.',
    ].join('\n'),
    bodyEn: [
      '### 📖 Offline Jisho Pro & VN Texthooker',
      '- **Offline Jisho Pro (`Ctrl+K`)**: Search 219,000+ entries, multi-radical Kanji lookup, KanjiVG stroke animations, Pitch Accent, and real Tatoeba examples.',
      '- **Visual Novel Texthooker Studio**: Connect Textractor / WebSocket 6677 / Clipboard for instant lookup and screenshot-backed Anki mining while playing visual novels.',
    ].join('\n'),
  },
];

export function resolveBundledChangelog(language: ChangelogLanguage = 'vi'): ReleaseLogEntry[] {
  const isEn = language === 'en';
  return BUNDLED_LOCALIZED_CHANGELOG.map((item) => ({
    version: item.version,
    tag: item.tag,
    name: isEn ? item.nameEn : item.nameVi,
    publishedAt: item.publishedAt,
    body: isEn ? item.bodyEn : item.bodyVi,
    url: item.url,
    isPrerelease: item.isPrerelease,
  }));
}

export const BUNDLED_CHANGELOG: ReleaseLogEntry[] = resolveBundledChangelog('vi');

export interface UpdateAssetInfo {
  name: string;
  url: string;
  size: number;
}

export interface AppUpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseName: string;
  releaseNotes: string;
  publishedAt?: string;
  setupAsset?: UpdateAssetInfo;
  portableAsset?: UpdateAssetInfo;
  isPortableRuntime: boolean;
  error?: string;
}

export interface UpdateDownloadProgress {
  phase: 'downloading' | 'launching' | 'completed' | 'error';
  receivedBytes: number;
  totalBytes: number;
  percent: number;
  filePath?: string;
  error?: string;
}

export interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  html_url?: string;
  body?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: Array<{
    name?: string;
    browser_download_url?: string;
    size?: number;
  }>;
}

/**
 * Normalizes a semver string ("v1.4.2" -> [1, 4, 2]).
 */
export function parseSemver(raw: string): [number, number, number] {
  const clean = String(raw || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0]
    .split('+')[0];
  const parts = clean.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

/**
 * Returns >0 if a > b, <0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export function isAllowedReleaseDownloadUrl(url: string): boolean {
  return typeof url === 'string' && url.startsWith(ALLOWED_DOWNLOAD_PREFIX);
}

export function isAllowedReleaseAssetName(name: string): boolean {
  const base = path.basename(String(name || ''));
  return /^Ttsu-Grammar-Reader-(Setup|Portable)-[\w.-]+\.exe$/i.test(base);
}

export function parseGitHubReleaseResponse(
  currentVersion: string,
  payload: GitHubReleasePayload,
  isPortableRuntime: boolean
): AppUpdateCheckResult {
  const rawTag = String(payload.tag_name || '').trim();
  const latestVersion = rawTag.replace(/^v/i, '') || currentVersion;
  const assets = Array.isArray(payload.assets) ? payload.assets : [];

  let setupAsset: UpdateAssetInfo | undefined;
  let portableAsset: UpdateAssetInfo | undefined;

  for (const a of assets) {
    const name = String(a?.name || '');
    const url = String(a?.browser_download_url || '');
    const size = Number(a?.size || 0);
    if (!isAllowedReleaseDownloadUrl(url) || !isAllowedReleaseAssetName(name)) continue;
    if (/setup/i.test(name)) {
      setupAsset = { name, url, size };
    } else if (/portable/i.test(name)) {
      portableAsset = { name, url, size };
    }
  }

  const hasUpdate = Boolean(rawTag && compareSemver(latestVersion, currentVersion) > 0);
  const releaseUrl =
    typeof payload.html_url === 'string' &&
    payload.html_url.startsWith(`https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/`)
      ? payload.html_url
      : GITHUB_RELEASES_WEB_URL;

  return {
    currentVersion,
    latestVersion,
    hasUpdate,
    releaseUrl,
    releaseName: String(payload.name || `Ttsu Grammar Reader v${latestVersion}`),
    releaseNotes: String(payload.body || '').trim(),
    publishedAt: payload.published_at,
    setupAsset,
    portableAsset,
    isPortableRuntime,
  };
}

export async function checkForGitHubUpdate(
  currentVersion: string,
  fetchFn: typeof fetch
): Promise<AppUpdateCheckResult> {
  const isPortableRuntime = Boolean(process.env.PORTABLE_EXECUTABLE_DIR);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetchFn(GITHUB_RELEASES_API_URL, {
      headers: {
        'User-Agent': `TtsuGrammarReader/${currentVersion}`,
        Accept: 'application/vnd.github+json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`GitHub API HTTP ${res.status}`);
    }
    const json = (await res.json()) as GitHubReleasePayload;
    return parseGitHubReleaseResponse(currentVersion, json, isPortableRuntime);
  } catch (err) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      releaseUrl: GITHUB_RELEASES_WEB_URL,
      releaseName: '',
      releaseNotes: '',
      isPortableRuntime,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Strips generic 1-Click installer boilerplate and auto-generated Full Changelog footers
 * from GitHub release bodies so the in-app Update Logs modal highlights actual feature changes.
 * Returns '' if a release only contained boilerplate (allowing bundled rich notes to take over).
 */
export function cleanReleaseNotesBody(rawBody: string): string {
  const normalized = String(rawBody || '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!normalized) return '';

  const cleaned = normalized
    // Remove Windows 1-Click install instructions block (up to next section or Full Changelog or end)
    .replace(
      /###\s*⚡?\s*Cài đặt nhanh 1-Click cho Windows[\s\S]*?(?=\n###\s|\n##\s|\n\*\*Full Changelog\*\*:|$)/gi,
      ''
    )
    // Remove trailing GitHub auto-generated compare link and empty separator lines
    .replace(/^\s*\*\*Full Changelog\*\*:.*$/gim, '')
    .replace(/^\s*##\s*What's Changed\s*$/gim, '')
    .replace(/^\s*---\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return cleaned;
}

/**
 * Extracts a single localized section when a GitHub Release body contains explicit
 * `<!-- lang:en -->...<!-- /lang:en -->` and `<!-- lang:vi -->...<!-- /lang:vi -->` blocks.
 */
export function extractLocalizedReleaseNotes(
  rawBody: string,
  language: ChangelogLanguage = 'vi'
): { text: string; matchedExplicitLang: boolean } {
  const normalized = String(rawBody || '').replace(/\r\n/g, '\n');
  const tagRe = new RegExp(
    `<!--\\s*lang:${language}\\s*-->([\\s\\S]*?)<!--\\s*/lang:${language}\\s*-->`,
    'i'
  );
  const match = normalized.match(tagRe);
  if (match && match[1].trim()) {
    return { text: cleanReleaseNotesBody(match[1]), matchedExplicitLang: true };
  }
  // Strip any HTML lang comment wrappers if only another language block exists
  const stripped = normalized.replace(/<!--\s*\/?lang:[a-z]+\s*-->/gi, '');
  return { text: cleanReleaseNotesBody(stripped), matchedExplicitLang: false };
}

export function parseGitHubReleaseList(
  payloads: GitHubReleasePayload[],
  language: ChangelogLanguage = 'vi',
  bundledFallback: ReleaseLogEntry[] = resolveBundledChangelog(language)
): ReleaseLogEntry[] {
  const bundledByVersion = new Map<string, ReleaseLogEntry>();
  for (const b of bundledFallback) {
    bundledByVersion.set(b.version, b);
  }

  const merged = new Map<string, ReleaseLogEntry>();

  for (const p of Array.isArray(payloads) ? payloads : []) {
    if (!p || p.draft) continue;
    const rawTag = String(p.tag_name || '').trim();
    if (!rawTag) continue;
    const version = rawTag.replace(/^v/i, '');
    const { text: cleanedBody, matchedExplicitLang } = extractLocalizedReleaseNotes(
      String(p.body || ''),
      language
    );
    const bundled = bundledByVersion.get(version);

    const isGenericAutoOnly =
      !cleanedBody ||
      /^(\*\*Full Changelog\*\*:|What's Changed\s*$)/i.test(cleanedBody) ||
      cleanedBody.length < 30;

    // For legacy releases published without explicit `<!-- lang:xx -->` blocks, prefer our curated
    // single-language bundled notes when available so neither EN nor VI shows mixed-language headings!
    const useCuratedBundledBody = !matchedExplicitLang && Boolean(bundled);

    const defaultFallbackBody =
      language === 'en'
        ? 'Stability improvements and performance optimizations.'
        : 'Cập nhật cải tiến độ ổn định và hiệu năng.';

    const finalBody =
      !isGenericAutoOnly && !useCuratedBundledBody
        ? cleanedBody
        : bundled?.body || cleanedBody || defaultFallbackBody;

    const safeUrl =
      typeof p.html_url === 'string' &&
      p.html_url.startsWith(`https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/`)
        ? p.html_url
        : `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/tag/${encodeURIComponent(rawTag)}`;

    const rawName = String(p.name || '').trim();
    const useBundledName =
      Boolean(bundled?.name) &&
      (!rawName ||
        rawName.includes('(Windows Desktop)') ||
        (language === 'en' && VI_DIACRITIC_RE.test(rawName)));

    merged.set(version, {
      version,
      tag: rawTag,
      name: useBundledName ? bundled!.name : rawName || `Ttsu Grammar Reader v${version}`,
      publishedAt: String(p.published_at || bundled?.publishedAt || ''),
      body: finalBody,
      url: safeUrl,
      isPrerelease: Boolean(p.prerelease),
    });
  }

  for (const b of bundledFallback) {
    if (!merged.has(b.version)) {
      merged.set(b.version, b);
    }
  }

  return Array.from(merged.values()).sort((a, b) => compareSemver(b.version, a.version));
}

export async function fetchGitHubChangelog(
  currentVersion: string,
  fetchFn: typeof fetch,
  language: ChangelogLanguage = 'vi'
): Promise<ChangelogFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetchFn(GITHUB_RELEASES_LIST_API_URL, {
      headers: {
        'User-Agent': `TtsuGrammarReader/${currentVersion}`,
        Accept: 'application/vnd.github+json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`GitHub API HTTP ${res.status}`);
    }
    const json = (await res.json()) as GitHubReleasePayload[];
    const entries = parseGitHubReleaseList(Array.isArray(json) ? json : [], language);
    return {
      currentVersion,
      entries,
      source: 'github',
    };
  } catch (err) {
    return {
      currentVersion,
      entries: resolveBundledChangelog(language).sort((a, b) =>
        compareSemver(b.version, a.version)
      ),
      source: 'bundled',
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function downloadUpdateBinary(opts: {
  url: string;
  fileName: string;
  destDir: string;
  currentVersion: string;
  fetchFn: typeof fetch;
  onProgress?: (p: UpdateDownloadProgress) => void;
}): Promise<string> {
  const safeName = path.basename(opts.fileName);
  if (!isAllowedReleaseDownloadUrl(opts.url)) {
    throw new Error('Blocked download URL outside official GitHub Releases repository');
  }
  if (!isAllowedReleaseAssetName(safeName)) {
    throw new Error(`Invalid installer file name: ${safeName}`);
  }

  fs.mkdirSync(opts.destDir, { recursive: true });
  const destPath = path.join(opts.destDir, safeName);
  const partPath = `${destPath}.part`;

  const res = await opts.fetchFn(opts.url, {
    headers: {
      'User-Agent': `TtsuGrammarReader/${opts.currentVersion}`,
    },
    redirect: 'follow',
  });
  if (!res.ok || !res.body) {
    throw new Error(`Download failed (HTTP ${res.status})`);
  }

  const totalBytes = Number(res.headers.get('content-length') || 0);
  const reader = res.body.getReader();
  const out = fs.createWriteStream(partPath);
  let receivedBytes = 0;
  let lastEmit = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        if (!out.write(Buffer.from(value))) {
          await new Promise<void>((resolve) => out.once('drain', resolve));
        }
        receivedBytes += value.byteLength;
        const now = Date.now();
        if (now - lastEmit >= 120 || (totalBytes > 0 && receivedBytes >= totalBytes)) {
          lastEmit = now;
          const percent =
            totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : 0;
          opts.onProgress?.({
            phase: 'downloading',
            receivedBytes,
            totalBytes,
            percent,
          });
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      out.end(() => resolve());
      out.on('error', reject);
    });
  } catch (err) {
    out.destroy();
    fs.rmSync(partPath, { force: true });
    throw err;
  }

  const stat = fs.statSync(partPath);
  if (stat.size < 5 * 1024 * 1024) {
    fs.rmSync(partPath, { force: true });
    throw new Error('Downloaded installer appears incomplete or corrupted');
  }

  fs.rmSync(destPath, { force: true });
  fs.renameSync(partPath, destPath);
  return destPath;
}

export function launchDetachedInstaller(installerPath: string): void {
  const child = spawn(installerPath, [], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
}
