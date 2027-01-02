/**
 * Electron Main Process Media & Anime Streaming Manager
 *
 * Responsibilities:
 * 1. Tokenized `ttsu-media://stream/<token>` local video/audio Range streaming (HTTP 206)
 *    + auto-discovery of sibling subtitle files (.srt/.ass/.ssa/.vtt) in the same folder.
 * 2. Embedded Anime Webview (`persist:anime-player`) orchestration:
 *    - Ad-popup blocker (`setWindowOpenHandler`) & optional lightweight ad-network filter.
 *    - Cross-origin iframe `<video>` heartbeat arbitration & direct `WebFrameMain.send('asb:cmd')`.
 *    - Pure video-frame screenshot capture via `guestWebContents.capturePage()` (zero UI/subtitle overlay!).
 *    - Native Electron 35 per-tab audio loopback target (`getGuestMainFrame()` for `setDisplayMediaRequestHandler`).
 * 3. Optional FFmpeg auto-detection & fast frame-accurate MP3 audio clipping for local files.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { spawn, execFile } from 'node:child_process';
import { webContents, type WebContents, type WebFrameMain, type Session } from 'electron';

export interface LocalMediaRegistration {
  token: string;
  streamUrl: string;
  fileName: string;
  filePath: string;
  size: number;
  mimeType: string;
  nearbySubtitles: Array<{ fileName: string; filePath: string; ext: string }>;
}

export interface WebVideoHeartbeat {
  hasVideo: boolean;
  currentTime: number;
  duration: number;
  paused: boolean;
  ended: boolean;
  playbackRate: number;
  muted: boolean;
  volume: number;
  readyState: number;
  videoWidth: number;
  videoHeight: number;
  frameUrl: string;
  isTopFrame: boolean;
  rect: { x: number; y: number; width: number; height: number };
  playerRect?: { x: number; y: number; width: number; height: number; visible: boolean } | null;
  ts: number;
}

export interface FfmpegDetectResult {
  found: boolean;
  ffmpegPath: string;
  version?: string;
}

interface ActiveFrameRecord {
  webContentsId: number;
  frame: WebFrameMain;
  state: WebVideoHeartbeat;
  updatedAt: number;
}

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.flac': 'audio/flac',
};

const SUB_EXTS = new Set(['.srt', '.ass', '.ssa', '.vtt']);

// Lightweight list of well-known ad/popunder hosts (never touches anime video CDNs!)
const AD_BLOCK_HOST_PATTERNS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'popads.net',
  'popcash.net',
  'propellerads.com',
  'exoclick.com',
  'juicyads.com',
  'adsterra.com',
  'highperformanceformat.com',
  'topcreativeformat.com',
  'mgid.com',
  'taboola.com',
  'outbrain.com',
  'histats.com',
  'dtscout.com',
  'acscdn.com',
  'onclkds.com',
  'onclickperformance.com',
  'pushame.com',
  'alwingulla.com',
  'syndication.realsrv.com',
];

function isAdHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return AD_BLOCK_HOST_PATTERNS.some((p) => h === p || h.endsWith(`.${p}`));
}

export class MediaManager {
  private localFiles = new Map<string, string>();
  private guestWebContentsId: number | null = null;
  private activeFrame: ActiveFrameRecord | null = null;
  private topPlayerRect: { x: number; y: number; width: number; height: number; visible: boolean } | null = null;
  private cinemaMode = false;
  private adPopupGuard = true;
  private blockedPopupsCount = 0;
  private lastBlockedPopupUrl = '';
  private boundWebContentsSet = new WeakSet<WebContents>();
  private adFilterInstalled = false;
  private ffmpegCache = new Map<string, FfmpegDetectResult>();
  private language: 'vi' | 'en' = 'vi';

  setLanguage(lang: 'vi' | 'en'): void {
    this.language = lang === 'en' ? 'en' : 'vi';
  }

  private msg(vi: string, en: string): string {
    return this.language === 'en' ? en : vi;
  }

  private callbacks: {
    onVideoState: (state: WebVideoHeartbeat) => void;
    onPopupBlocked: (info: { url: string; count: number }) => void;
    onCinemaChanged: (enabled: boolean) => void;
    onGuestLeaveFullscreen: () => void;
  };

  constructor(callbacks: {
    onVideoState: (state: WebVideoHeartbeat) => void;
    onPopupBlocked: (info: { url: string; count: number }) => void;
    onCinemaChanged: (enabled: boolean) => void;
    onGuestLeaveFullscreen: () => void;
  }) {
    this.callbacks = callbacks;
  }

  private emitResetVideoState(): void {
    this.callbacks.onVideoState({
      hasVideo: false,
      currentTime: 0,
      duration: 0,
      paused: true,
      ended: false,
      playbackRate: 1,
      muted: false,
      volume: 1,
      readyState: 0,
      videoWidth: 0,
      videoHeight: 0,
      frameUrl: '',
      isTopFrame: true,
      rect: { x: 0, y: 0, width: 0, height: 0 },
      playerRect: null,
      ts: Date.now(),
    });
  }

  installSessionFilters(animeSession: Session): void {
    if (this.adFilterInstalled) return;
    this.adFilterInstalled = true;

    animeSession.webRequest.onBeforeRequest((details, callback) => {
      if (!this.adPopupGuard) {
        callback({});
        return;
      }
      try {
        const u = new URL(details.url);
        if (isAdHostname(u.hostname)) {
          callback({ cancel: true });
          return;
        }
      } catch {
        // ignore invalid URLs
      }
      callback({});
    });
  }

  registerLocalMedia(filePath: string): LocalMediaRegistration {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(
        this.msg(`Không tìm thấy file media: ${resolved}`, `Media file not found: ${resolved}`)
      );
    }
    const stat = fs.statSync(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
    const token = crypto.randomUUID();
    this.localFiles.set(token, resolved);

    // Keep map bounded to recent 32 registered files
    if (this.localFiles.size > 32) {
      const oldestKey = this.localFiles.keys().next().value;
      if (oldestKey) this.localFiles.delete(oldestKey);
    }

    // Discover sibling subtitle files in the same directory
    const dir = path.dirname(resolved);
    const stem = path.basename(resolved, ext).toLowerCase();
    const nearbySubtitles: Array<{ fileName: string; filePath: string; ext: string }> = [];
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const e of entries) {
        if (!e.isFile()) continue;
        const sExt = path.extname(e.name).toLowerCase();
        if (!SUB_EXTS.has(sExt)) continue;
        const full = path.join(dir, e.name);
        nearbySubtitles.push({ fileName: e.name, filePath: full, ext: sExt.slice(1) });
      }
      // Put exact stem matches first
      nearbySubtitles.sort((a, b) => {
        const aMatch = a.fileName.toLowerCase().startsWith(stem) ? 0 : 1;
        const bMatch = b.fileName.toLowerCase().startsWith(stem) ? 0 : 1;
        return aMatch - bMatch || a.fileName.localeCompare(b.fileName, 'en', { numeric: true });
      });
    } catch {
      // ignore unreadable dirs
    }

    return {
      token,
      streamUrl: `ttsu-media://stream/${token}`,
      fileName: path.basename(resolved),
      filePath: resolved,
      size: stat.size,
      mimeType,
      nearbySubtitles: nearbySubtitles.slice(0, 24),
    };
  }

  getLocalMediaPath(token: string): string | null {
    return this.localFiles.get(token) || null;
  }

  handleMediaProtocolRequest(request: Request): Response {
    try {
      const url = new URL(request.url);
      if (url.hostname !== 'stream') {
        return new Response('Forbidden', { status: 403 });
      }
      const token = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const filePath = this.localFiles.get(token);
      if (!filePath || !fs.existsSync(filePath)) {
        return new Response('Media Not Found', { status: 404 });
      }

      const stat = fs.statSync(filePath);
      const fileSize = stat.size;
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
        if (!match) {
          return new Response('Invalid Range', { status: 416 });
        }
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
        if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
          return new Response('Range Not Satisfiable', {
            status: 416,
            headers: { 'Content-Range': `bytes */${fileSize}` },
          });
        }
        const chunkSize = end - start + 1;
        const nodeStream = fs.createReadStream(filePath, { start, end });
        request.signal?.addEventListener(
          'abort',
          () => {
            if (!nodeStream.destroyed) nodeStream.destroy();
          },
          { once: true }
        );
        const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream;
        return new Response(webStream, {
          status: 206,
          headers: {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Content-Type': contentType,
          },
        });
      }

      const nodeStream = fs.createReadStream(filePath);
      request.signal?.addEventListener(
        'abort',
        () => {
          if (!nodeStream.destroyed) nodeStream.destroy();
        },
        { once: true }
      );
      const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream;
      return new Response(webStream, {
        status: 200,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(fileSize),
          'Content-Type': contentType,
        },
      });
    } catch (err) {
      return new Response(err instanceof Error ? err.message : 'Media Stream Error', {
        status: 500,
      });
    }
  }

  setAdPopupGuard(enabled: boolean): boolean {
    this.adPopupGuard = Boolean(enabled);
    return this.adPopupGuard;
  }

  getLastBlockedPopup(): { url: string; count: number } {
    return { url: this.lastBlockedPopupUrl, count: this.blockedPopupsCount };
  }

  bindGuestWebContents(wcId: number): boolean {
    const wc = webContents.fromId(wcId);
    if (!wc || wc.isDestroyed()) return false;

    this.guestWebContentsId = wcId;
    this.activeFrame = null;

    if (!this.boundWebContentsSet.has(wc)) {
      this.boundWebContentsSet.add(wc);

      wc.setWindowOpenHandler(({ url }) => {
        if (this.adPopupGuard) {
          this.blockedPopupsCount++;
          this.lastBlockedPopupUrl = url;
          this.callbacks.onPopupBlocked({ url, count: this.blockedPopupsCount });
          return { action: 'deny' };
        }
        // Even if guard is off, navigate inside the same webview instead of spawning rogue Electron windows
        if (url.startsWith('http://') || url.startsWith('https://')) {
          wc.loadURL(url).catch(() => {});
        }
        return { action: 'deny' };
      });

      wc.on('did-start-navigation', (_e, _url, isInPlace, isMainFrame) => {
        if (isMainFrame && !isInPlace) {
          this.activeFrame = null;
          this.topPlayerRect = null;
          if (this.cinemaMode) {
            this.setCinemaMode(false);
          }
          this.emitResetVideoState();
        }
      });

      wc.on('leave-html-full-screen', () => {
        this.callbacks.onGuestLeaveFullscreen();
      });

      // Guarantee Escape exits Cinema Mode / native fullscreen even when focus is inside the video iframe!
      wc.on('before-input-event', (_e, input) => {
        if (input.type === 'keyDown' && input.key === 'Escape') {
          if (this.cinemaMode) {
            this.setCinemaMode(false);
          }
          this.callbacks.onGuestLeaveFullscreen();
        }
      });

      wc.on('destroyed', () => {
        if (this.guestWebContentsId === wcId) {
          this.guestWebContentsId = null;
          this.activeFrame = null;
          this.topPlayerRect = null;
          this.cinemaMode = false;
        }
      });
    }

    return true;
  }

  unbindGuestWebContents(): void {
    if (this.cinemaMode) {
      this.setCinemaMode(false);
    }
    this.guestWebContentsId = null;
    this.activeFrame = null;
    this.topPlayerRect = null;
  }

  getGuestWebContents(): WebContents | null {
    if (this.guestWebContentsId === null) return null;
    const wc = webContents.fromId(this.guestWebContentsId);
    if (!wc || wc.isDestroyed()) {
      this.guestWebContentsId = null;
      this.activeFrame = null;
      return null;
    }
    return wc;
  }

  getGuestMainFrame(): WebFrameMain | null {
    const wc = this.getGuestWebContents();
    if (!wc) return null;
    return wc.mainFrame || null;
  }

  handlePlayerRect(
    senderWcId: number,
    rect: { x: number; y: number; width: number; height: number; visible: boolean }
  ): void {
    if (this.guestWebContentsId !== null && senderWcId !== this.guestWebContentsId) {
      return;
    }
    this.topPlayerRect = rect;
    if (this.activeFrame && !this.activeFrame.frame.isDestroyed()) {
      this.callbacks.onVideoState({
        ...this.activeFrame.state,
        playerRect: this.resolveEffectivePlayerRect(this.activeFrame.state),
      });
    }
  }

  private resolveEffectivePlayerRect(
    state: WebVideoHeartbeat
  ): { x: number; y: number; width: number; height: number; visible: boolean } | null {
    if (!state.hasVideo) return null;
    if (state.isTopFrame && state.rect && state.rect.width >= 140 && state.rect.height >= 90) {
      return {
        x: state.rect.x,
        y: state.rect.y,
        width: state.rect.width,
        height: state.rect.height,
        visible: true,
      };
    }
    return this.topPlayerRect;
  }

  handleVideoHeartbeat(
    senderWcId: number,
    senderFrame: WebFrameMain | null,
    state: WebVideoHeartbeat
  ): void {
    if (this.guestWebContentsId !== null && senderWcId !== this.guestWebContentsId) {
      return;
    }
    if (!senderFrame || senderFrame.isDestroyed()) return;

    // Immediate reset when the active video frame unloads or removes its <video>
    if (!state.hasVideo) {
      if (this.activeFrame && this.activeFrame.frame === senderFrame) {
        this.activeFrame = null;
        this.emitResetVideoState();
      }
      return;
    }

    const now = Date.now();
    // Arbitrate if multiple frames send heartbeats: prefer playing video or longer duration
    if (this.activeFrame && this.activeFrame.frame !== senderFrame) {
      const stale = now - this.activeFrame.updatedAt > 2500 || this.activeFrame.frame.isDestroyed();
      const prev = this.activeFrame.state;
      const prevPlaying = !prev.paused && prev.duration > 10;
      const nextPlaying = !state.paused && state.duration > 10;
      if (!stale && prevPlaying && !nextPlaying) {
        return;
      }
      if (!stale && !nextPlaying && !prevPlaying && prev.duration > state.duration + 15) {
        return;
      }
    }

    const enriched: WebVideoHeartbeat = {
      ...state,
      playerRect: this.resolveEffectivePlayerRect(state),
    };

    this.activeFrame = {
      webContentsId: senderWcId,
      frame: senderFrame,
      state: enriched,
      updatedAt: now,
    };
    this.callbacks.onVideoState(enriched);
  }

  handleCinemaRequest(senderWcId: number, mode: 'toggle' | 'exit'): boolean {
    if (this.guestWebContentsId !== null && senderWcId !== this.guestWebContentsId) {
      return this.cinemaMode;
    }
    const next = mode === 'exit' ? false : !this.cinemaMode;
    return this.setCinemaMode(next);
  }

  setCinemaMode(enabled: boolean): boolean {
    this.cinemaMode = Boolean(enabled);
    const wc = this.getGuestWebContents();
    if (wc && wc.mainFrame) {
      try {
        for (const frame of wc.mainFrame.framesInSubtree) {
          if (!frame.isDestroyed()) {
            frame.send('asb:setCinemaCss', { enabled: this.cinemaMode });
          }
        }
      } catch {
        // ignore
      }
    }
    this.callbacks.onCinemaChanged(this.cinemaMode);
    return this.cinemaMode;
  }

  mirrorSubtitle(payload: {
    primaryHtml: string;
    primaryText: string;
    secondaryText: string;
    visible: boolean;
  }): void {
    if (this.activeFrame && !this.activeFrame.frame.isDestroyed()) {
      try {
        this.activeFrame.frame.send('asb:mirrorSubtitle', payload);
      } catch {
        // ignore
      }
    }
  }

  sendVideoCommand(cmd: {
    action: 'play' | 'pause' | 'togglePlay' | 'seek' | 'seekDelta' | 'setRate' | 'setMuted' | 'probe';
    value?: number | boolean;
  }): boolean {
    if (this.activeFrame && !this.activeFrame.frame.isDestroyed()) {
      try {
        this.activeFrame.frame.send('asb:cmd', cmd);
        return true;
      } catch {
        this.activeFrame = null;
      }
    }

    // Fallback: broadcast to every frame in the guest webview subtree (handles nested cross-origin iframes!)
    const wc = this.getGuestWebContents();
    if (!wc || !wc.mainFrame) return false;
    let sent = false;
    try {
      for (const frame of wc.mainFrame.framesInSubtree) {
        if (!frame.isDestroyed()) {
          frame.send('asb:cmd', cmd);
          sent = true;
        }
      }
    } catch {
      // ignore
    }
    return sent;
  }

  async captureGuestVideoFrame(clipRect?: {
    x: number;
    y: number;
    width: number;
    height: number;
  }): Promise<string | null> {
    const wc = this.getGuestWebContents();
    if (!wc) return null;

    try {
      const rectArg =
        clipRect && clipRect.width >= 60 && clipRect.height >= 40
          ? {
              x: Math.max(0, Math.round(clipRect.x)),
              y: Math.max(0, Math.round(clipRect.y)),
              width: Math.round(clipRect.width),
              height: Math.round(clipRect.height),
            }
          : undefined;

      let img = rectArg ? await wc.capturePage(rectArg) : await wc.capturePage();
      if (img.isEmpty()) return null;

      const sz = img.getSize();
      if (sz.width > 1280) {
        img = img.resize({ width: 1280, quality: 'good' });
      }
      const jpeg = img.toJPEG(85);
      return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    } catch {
      return null;
    }
  }

  async detectFfmpeg(preferredPath?: string): Promise<FfmpegDetectResult> {
    const cacheKey = (preferredPath || '').trim().toLowerCase();
    const cached = this.ffmpegCache.get(cacheKey);
    if (cached) return cached;

    const candidates: string[] = [];
    if (preferredPath && preferredPath.trim()) candidates.push(preferredPath.trim());
    candidates.push('ffmpeg');

    const localAppData = process.env.LOCALAPPDATA || '';
    const userProfile = process.env.USERPROFILE || '';
    candidates.push(
      'C:\\ffmpeg\\bin\\ffmpeg.exe',
      'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
      path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'),
      path.join(userProfile, 'scoop', 'shims', 'ffmpeg.exe'),
      'C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe'
    );

    const probeCandidate = (cand: string): Promise<string | null> =>
      new Promise((resolve) => {
        execFile(
          cand,
          ['-version'],
          { encoding: 'utf8', timeout: 3000, windowsHide: true },
          (err, stdout) => {
            if (err || !stdout) {
              resolve(null);
              return;
            }
            const firstLine = stdout.split(/\r?\n/)[0]?.trim() || '';
            resolve(firstLine || 'ffmpeg');
          }
        );
      });

    for (const cand of candidates) {
      if (!cand) continue;
      if (cand !== 'ffmpeg' && !fs.existsSync(cand)) continue;
      const version = await probeCandidate(cand);
      if (version) {
        const result: FfmpegDetectResult = { found: true, ffmpegPath: cand, version };
        this.ffmpegCache.set(cacheKey, result);
        return result;
      }
    }
    const notFound: FfmpegDetectResult = { found: false, ffmpegPath: '' };
    this.ffmpegCache.set(cacheKey, notFound);
    return notFound;
  }

  async clipLocalAudioFfmpeg(req: {
    token: string;
    startSec: number;
    endSec: number;
    ffmpegPath?: string;
  }): Promise<{ base64: string; ext: 'mp3' }> {
    const filePath = this.localFiles.get(req.token);
    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error(
        this.msg(
          'Không tìm thấy file media local để cắt audio.',
          'Local media file not found for audio clipping.'
        )
      );
    }
    const det = await this.detectFfmpeg(req.ffmpegPath);
    if (!det.found) {
      throw new Error(
        this.msg('Chưa cài đặt FFmpeg trên máy.', 'FFmpeg is not installed or configured.')
      );
    }
    const start = Math.max(0, req.startSec);
    const duration = Math.max(0.25, Math.min(35, req.endSec - start));

    return new Promise((resolve, reject) => {
      const args = [
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        start.toFixed(3),
        '-i',
        filePath,
        '-t',
        duration.toFixed(3),
        '-vn',
        '-ac',
        '1',
        '-ar',
        '44100',
        '-b:a',
        '128k',
        '-f',
        'mp3',
        'pipe:1',
      ];
      const proc = spawn(det.ffmpegPath, args, { windowsHide: true });
      const chunks: Buffer[] = [];
      const errChunks: Buffer[] = [];

      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {
          // ignore
        }
        reject(
          new Error(
            this.msg('FFmpeg cắt audio quá thời gian (15s).', 'FFmpeg audio clipping timed out (15s).')
          )
        );
      }, 15_000);

      proc.stdout.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      proc.stderr.on('data', (c) => errChunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      proc.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 || chunks.length === 0) {
          const stderr = Buffer.concat(errChunks).toString('utf8').trim();
          reject(new Error(stderr || `FFmpeg exited with code ${code}`));
          return;
        }
        const buf = Buffer.concat(chunks);
        resolve({ base64: buf.toString('base64'), ext: 'mp3' });
      });
    });
  }
}
