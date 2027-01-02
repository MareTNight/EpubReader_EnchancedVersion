import type { ParsedSubtitleTrack } from '../types';
import { getEpisodeRouteKey } from '../../electron/media/subtitleParser';

export const ANIME_SESSION_STORAGE_KEY = 'ttsu_anime_last_session_v1';
const MAX_SERIALIZED_BYTES = 450_000;

export interface PersistedAnimeSession {
  url: string;
  title: string;
  routeKey: string;
  offsetMs: number;
  primaryTrack: ParsedSubtitleTrack | null;
  secondaryTrack: ParsedSubtitleTrack | null;
  savedAt: number;
}

const IGNORED_HOST_FRAGMENTS = [
  'accounts.google.com',
  'login.live.com',
  'appleid.apple.com',
];

export function isPersistableAnimeUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (IGNORED_HOST_FRAGMENTS.some((h) => host === h || host.endsWith(`.${h}`))) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isAnimeEpisodeUrl(rawUrl: string, homeUrl = 'https://anikototv.bz/'): boolean {
  if (!isPersistableAnimeUrl(rawUrl)) return false;
  try {
    const u = new URL(rawUrl);
    const h = new URL(homeUrl);
    if (u.hostname === h.hostname) {
      const cleanPath = u.pathname.replace(/\/+$/, '');
      return cleanPath.length > 0 && cleanPath !== '/home';
    }
    return true;
  } catch {
    return false;
  }
}

const IGNORED_TITLE_PATTERNS = [
  /^error$/i,
  /^404\b/i,
  /^403\b/i,
  /^503\b/i,
  /^just a moment/i,
  /^attention required/i,
  /^about:blank$/i,
];

export function sanitizeAnimeTitle(rawTitle: string | undefined, fallbackUrl?: string): string {
  const cleaned = String(rawTitle || '').trim().slice(0, 180);
  if (cleaned && !IGNORED_TITLE_PATTERNS.some((re) => re.test(cleaned))) {
    return cleaned;
  }
  if (fallbackUrl) {
    try {
      const u = new URL(fallbackUrl);
      const parts = u.pathname.split('/').filter(Boolean);
      const watchIdx = parts.findIndex((p) => p.toLowerCase() === 'watch');
      if (watchIdx >= 0 && parts[watchIdx + 1]) {
        const slug = decodeURIComponent(parts[watchIdx + 1]).replace(/[-_]+/g, ' ').trim();
        const ep = parts[watchIdx + 2] ? ` (${decodeURIComponent(parts[watchIdx + 2])})` : '';
        if (slug) return `${slug}${ep}`;
      }
    } catch {
      // ignore
    }
  }
  return 'AnikotoTV';
}

export function serializeAnimeSession(input: {
  url: string;
  title?: string;
  offsetMs?: number;
  primaryTrack?: ParsedSubtitleTrack | null;
  secondaryTrack?: ParsedSubtitleTrack | null;
  savedAt?: number;
}): string | null {
  if (!isPersistableAnimeUrl(input.url)) return null;

  const base: PersistedAnimeSession = {
    url: input.url.trim(),
    title: sanitizeAnimeTitle(input.title, input.url),
    routeKey: getEpisodeRouteKey(input.url),
    offsetMs: Number.isFinite(input.offsetMs) ? Math.round(input.offsetMs!) : 0,
    primaryTrack: input.primaryTrack ?? null,
    secondaryTrack: input.secondaryTrack ?? null,
    savedAt: input.savedAt ?? Date.now(),
  };

  let json = JSON.stringify(base);
  if (json.length <= MAX_SERIALIZED_BYTES) return json;

  // Drop secondary track first if payload is oversized
  const withoutSecondary: PersistedAnimeSession = { ...base, secondaryTrack: null };
  json = JSON.stringify(withoutSecondary);
  if (json.length <= MAX_SERIALIZED_BYTES) return json;

  // Keep URL, title, and offset even if subtitle file is exceptionally huge
  const metadataOnly: PersistedAnimeSession = {
    ...withoutSecondary,
    primaryTrack: null,
  };
  return JSON.stringify(metadataOnly);
}

function isValidTrack(value: unknown): value is ParsedSubtitleTrack {
  if (!value || typeof value !== 'object') return false;
  const t = value as Record<string, unknown>;
  return (
    typeof t.fileName === 'string' &&
    Array.isArray(t.cues) &&
    Array.isArray(t.styles) &&
    typeof t.encoding === 'string'
  );
}

export function parseAnimeSession(raw: string | null | undefined): PersistedAnimeSession | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const url = typeof parsed.url === 'string' ? parsed.url.trim() : '';
    if (!isPersistableAnimeUrl(url)) return null;
    return {
      url,
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'AnikotoTV',
      routeKey:
        typeof parsed.routeKey === 'string' && parsed.routeKey
          ? parsed.routeKey
          : getEpisodeRouteKey(url),
      offsetMs: typeof parsed.offsetMs === 'number' && Number.isFinite(parsed.offsetMs) ? parsed.offsetMs : 0,
      primaryTrack: isValidTrack(parsed.primaryTrack) ? parsed.primaryTrack : null,
      secondaryTrack: isValidTrack(parsed.secondaryTrack) ? parsed.secondaryTrack : null,
      savedAt: typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt) ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function loadPersistedAnimeSession(): PersistedAnimeSession | null {
  try {
    return parseAnimeSession(localStorage.getItem(ANIME_SESSION_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function savePersistedAnimeSession(input: {
  url: string;
  title?: string;
  offsetMs?: number;
  primaryTrack?: ParsedSubtitleTrack | null;
  secondaryTrack?: ParsedSubtitleTrack | null;
}): boolean {
  try {
    const serialized = serializeAnimeSession(input);
    if (!serialized) return false;
    localStorage.setItem(ANIME_SESSION_STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

export function clearPersistedAnimeSession(): void {
  try {
    localStorage.removeItem(ANIME_SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}
