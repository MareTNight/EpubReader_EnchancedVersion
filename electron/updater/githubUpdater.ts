import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const GITHUB_REPO_OWNER = 'MareTNight';
export const GITHUB_REPO_NAME = 'EpubReader_EnchancedVersion';
export const GITHUB_RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const GITHUB_RELEASES_WEB_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const ALLOWED_DOWNLOAD_PREFIX = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/download/`;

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
