/**
 * Subframe Preload Script for Embedded Anime Streaming Webview (`persist:anime-player`)
 *
 * Registered via `session.fromPartition('persist:anime-player').registerPreloadScript({ type: 'frame' })`
 * so it runs inside BOTH the top page (e.g. anikototv.bz) AND every cross-origin nested <iframe>.
 *
 * Capabilities:
 * 1. Hooks the active HTML5 <video> element and streams real-time playback heartbeats to Main Process.
 * 2. Tracks the exact bounding rectangle (`playerRect`) of the player <iframe> (or top-frame <video>)
 *    on scroll/resize so subtitles ALWAYS stay locked inside the video frame (never drifting outside!).
 * 3. Intercepts `requestFullscreen` in the page's main world (via `webFrame.executeJavaScript`) so
 *    clicking the video player's fullscreen button activates our In-App Cinema Mode (keeping subtitles
 *    & Yomitan lookup 100% visible and NEVER trapping the Electron window in OS fullscreen!).
 * 4. Emits `{ hasVideo: false }` immediately on unload/video removal so stale subtitles disappear
 *    instantly when switching pages/tabs.
 * 5. Renders a fallback mirrored subtitle pill inside `document.fullscreenElement` if any player
 *    ever enters native HTML fullscreen directly.
 */

import { ipcRenderer, webFrame } from 'electron';

interface VideoRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SimpleDomEl {
  tagName?: string;
  id?: string;
  src?: string;
  className?: string;
  parentElement?: SimpleDomEl | null;
  style: Record<string, string>;
  classList: { add: (c: string) => void; remove: (c: string) => void };
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number; right: number; bottom: number };
  setAttribute?: (k: string, v: string) => void;
  remove?: () => void;
  appendChild?: (c: unknown) => void;
  innerHTML?: string;
  textContent?: string | null;
  shadowRoot?: SimpleRoot;
}

interface SimpleVideoEl extends SimpleDomEl {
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
  currentSrc?: string;
  play: () => Promise<void> | void;
  pause: () => void;
  addEventListener: (ev: string, fn: () => void, opts?: unknown) => void;
  removeEventListener: (ev: string, fn: () => void) => void;
}

interface SimpleRoot {
  querySelectorAll: (sel: string) => Iterable<unknown>;
  querySelector?: (sel: string) => unknown;
}

interface SimpleWindow {
  top: unknown;
  innerWidth: number;
  innerHeight: number;
  location?: { href?: string };
  addEventListener: (ev: string, fn: (e: unknown) => void, opts?: unknown) => void;
  removeEventListener: (ev: string, fn: (e: unknown) => void) => void;
  document?: SimpleRoot & {
    readyState?: string;
    documentElement?: SimpleDomEl;
    head?: SimpleDomEl;
    body?: SimpleDomEl;
    fullscreenElement?: SimpleDomEl | null;
    contains?: (el: unknown) => boolean;
    createElement: (tag: string) => SimpleDomEl;
    getElementById: (id: string) => SimpleDomEl | null;
    exitFullscreen?: () => Promise<void>;
    addEventListener: (ev: string, fn: () => void) => void;
  };
  MutationObserver?: new (cb: () => void) => {
    observe: (target: unknown, opts: Record<string, boolean>) => void;
  };
}

const g = globalThis as unknown as SimpleWindow;
const isTopFrame = g.top === g;

let trackedVideo: SimpleVideoEl | null = null;
let lastSentAt = 0;
let lastPaused: boolean | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let lastHadVideo = false;
let cinemaActive = false;
let cinemaTargetEl: SimpleDomEl | null = null;
let cinemaAncestors: SimpleDomEl[] = [];
let lastRectKey = '';
let mirrorSubState = { primaryHtml: '', primaryText: '', secondaryText: '', visible: false };

let lastShadowScanAt = 0;

function collectVideosDeep(
  root: SimpleRoot | undefined,
  allowShadowWalk: boolean,
  out: SimpleVideoEl[] = []
): SimpleVideoEl[] {
  if (!root || typeof root.querySelectorAll !== 'function') return out;
  try {
    for (const node of root.querySelectorAll('video')) {
      out.push(node as SimpleVideoEl);
    }
    // Fast path: skip expensive querySelectorAll('*') shadow-root crawl whenever direct <video> exists
    if (out.length === 0 && allowShadowWalk) {
      for (const el of root.querySelectorAll('*')) {
        const sr = (el as SimpleDomEl).shadowRoot;
        if (sr) collectVideosDeep(sr, true, out);
      }
    }
  } catch {
    // ignore cross-realm edge cases
  }
  return out;
}

function scoreVideo(v: SimpleVideoEl): number {
  const rect = v.getBoundingClientRect();
  const area = Math.max(0, rect.width) * Math.max(0, rect.height);
  const dur = Number.isFinite(v.duration) ? v.duration : 0;
  let score = 0;
  if (!v.paused && !v.ended && v.readyState >= 2) score += 10_000_000;
  if (dur > 30) score += 1_000_000;
  else if (dur > 5) score += 100_000;
  if (v.videoWidth >= 320 && v.videoHeight >= 180) score += 500_000;
  score += Math.min(area, 2_000_000);
  if (v.readyState >= 1) score += 10_000;
  return score;
}

function pickBestVideo(): SimpleVideoEl | null {
  const now = Date.now();
  const allowShadow = now - lastShadowScanAt >= 1800;
  if (allowShadow) lastShadowScanAt = now;
  const videos = collectVideosDeep(g.document, allowShadow);
  if (videos.length === 0) return null;
  let best: SimpleVideoEl | null = null;
  let bestScore = -1;
  for (const v of videos) {
    const sc = scoreVideo(v);
    if (sc > bestScore) {
      bestScore = sc;
      best = v;
    }
  }
  if (best) {
    const r = best.getBoundingClientRect();
    const dur = Number.isFinite(best.duration) ? best.duration : 0;
    if (best.readyState === 0 && dur === 0 && r.width < 60 && r.height < 60) {
      return null;
    }
  }
  return best;
}

function pickBestPlayerIframe(): SimpleDomEl | null {
  if (!isTopFrame || !g.document) return null;
  let best: SimpleDomEl | null = null;
  let bestScore = -1;
  try {
    for (const node of g.document.querySelectorAll('iframe')) {
      const iframe = node as SimpleDomEl;
      const r = iframe.getBoundingClientRect();
      if (r.width < 260 || r.height < 140) continue;
      const src = String(iframe.src || '').toLowerCase();
      if (
        src.includes('disqus') ||
        src.includes('recaptcha') ||
        src.includes('hcaptcha') ||
        src.includes('turnstile') ||
        src.includes('doubleclick') ||
        src.includes('facebook') ||
        src.includes('twitter') ||
        src.includes('chat')
      ) {
        continue;
      }
      const area = r.width * r.height;
      const ratio = r.width / Math.max(1, r.height);
      let score = area;
      // Strongly prefer landscape video aspect ratios (1.3 to 2.5)
      if (ratio >= 1.3 && ratio <= 2.5) score += 1_500_000;
      if (
        src.includes('embed') ||
        src.includes('player') ||
        src.includes('stream') ||
        src.includes('vid') ||
        src.includes('megacloud') ||
        src.includes('bunny') ||
        src.includes('youtube')
      ) {
        score += 1_000_000;
      }
      // Prefer iframes visible inside viewport
      const inView = r.bottom > 40 && r.top < g.innerHeight - 40 && r.right > 40 && r.left < g.innerWidth - 40;
      if (inView) score += 500_000;

      if (score > bestScore) {
        bestScore = score;
        best = iframe;
      }
    }
  } catch {
    // ignore
  }
  return best;
}

function emitTopPlayerRect(force = false): void {
  if (!isTopFrame) return;
  const target = trackedVideo || pickBestPlayerIframe();
  if (!target) {
    if (force || lastRectKey !== 'none') {
      lastRectKey = 'none';
      ipcRenderer.send('asb:playerRect', {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        visible: false,
      });
    }
    return;
  }

  try {
    const r = target.getBoundingClientRect();
    const visible =
      r.width >= 140 &&
      r.height >= 90 &&
      r.bottom > 30 &&
      r.top < g.innerHeight - 30 &&
      r.right > 30 &&
      r.left < g.innerWidth - 30;
    const rect = {
      x: Math.round(r.left),
      y: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
      visible,
    };
    const key = `${rect.x},${rect.y},${rect.width},${rect.height},${rect.visible ? 1 : 0}`;
    if (!force && key === lastRectKey) return;
    lastRectKey = key;
    ipcRenderer.send('asb:playerRect', rect);
  } catch {
    // ignore
  }
}

function emitNoVideo(): void {
  if (!lastHadVideo) return;
  lastHadVideo = false;
  ipcRenderer.send('asb:videoHeartbeat', {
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
    frameUrl: g.location?.href || '',
    isTopFrame,
    rect: { x: 0, y: 0, width: 0, height: 0 },
    ts: Date.now(),
  });
}

function emitHeartbeat(force = false): void {
  const now = Date.now();
  const v = trackedVideo;
  if (!v) {
    emitNoVideo();
    return;
  }
  if (!force && lastPaused === v.paused && now - lastSentAt < 110) return;

  lastSentAt = now;
  lastPaused = v.paused;
  lastHadVideo = true;

  let rect: VideoRect = { x: 0, y: 0, width: 0, height: 0 };
  try {
    const r = v.getBoundingClientRect();
    rect = {
      x: Math.round(r.left),
      y: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
    };
  } catch {
    // ignore
  }

  const dur = Number.isFinite(v.duration) ? v.duration : 0;
  const cur = Number.isFinite(v.currentTime) ? v.currentTime : 0;

  ipcRenderer.send('asb:videoHeartbeat', {
    hasVideo: true,
    currentTime: cur,
    duration: dur,
    paused: Boolean(v.paused),
    ended: Boolean(v.ended),
    playbackRate: Number.isFinite(v.playbackRate) ? v.playbackRate : 1,
    muted: Boolean(v.muted),
    volume: Number.isFinite(v.volume) ? v.volume : 1,
    readyState: v.readyState || 0,
    videoWidth: v.videoWidth || 0,
    videoHeight: v.videoHeight || 0,
    frameUrl: g.location?.href || '',
    isTopFrame,
    rect,
    ts: now,
  });

  if (isTopFrame) {
    emitTopPlayerRect(false);
  }
}

const VIDEO_EVENTS = [
  'play',
  'playing',
  'pause',
  'seeking',
  'seeked',
  'ratechange',
  'loadedmetadata',
  'durationchange',
  'ended',
  'volumechange',
];

const onImmediateEvent = () => emitHeartbeat(true);
const onTimeUpdate = () => emitHeartbeat(false);

function attachVideo(v: SimpleVideoEl | null): void {
  if (trackedVideo === v) return;
  if (trackedVideo) {
    for (const ev of VIDEO_EVENTS) trackedVideo.removeEventListener(ev, onImmediateEvent);
    trackedVideo.removeEventListener('timeupdate', onTimeUpdate);
  }
  trackedVideo = v;
  if (trackedVideo) {
    for (const ev of VIDEO_EVENTS) trackedVideo.addEventListener(ev, onImmediateEvent);
    trackedVideo.addEventListener('timeupdate', onTimeUpdate);
    emitHeartbeat(true);
  } else {
    emitNoVideo();
  }
}

function scanAndTrack(): void {
  if (trackedVideo && g.document?.contains && !g.document.contains(trackedVideo)) {
    attachVideo(null);
  }
  const best = pickBestVideo();
  if (best && best !== trackedVideo) {
    attachVideo(best);
  } else if (!best && trackedVideo) {
    attachVideo(null);
  } else if (trackedVideo && !trackedVideo.paused) {
    emitHeartbeat(false);
  }
  if (isTopFrame) {
    emitTopPlayerRect(false);
  }
}

/**
 * Inject a lightweight Main-World Fullscreen interceptor so clicking a video player's native
 * fullscreen button ([⤢] in Vidstream/JWPlayer/YouTube) cleanly triggers our In-App Cinema Mode
 * instead of Chromium's OS Top Layer (which hides React subtitles & traps Electron fullscreen!).
 */
function installMainWorldFullscreenHook(): void {
  const script = `(() => {
    if (window.__ttsuFsHooked) return;
    window.__ttsuFsHooked = true;
    const isMediaTarget = (el) => {
      if (!el || el.nodeType !== 1) return false;
      const tag = (el.tagName || '').toUpperCase();
      if (tag === 'VIDEO' || tag === 'IFRAME') return true;
      if (window.top !== window) return true;
      try {
        if (el.querySelector && (el.querySelector('video') || el.querySelector('iframe'))) return true;
      } catch {}
      const cls = String(el.className || '').toLowerCase();
      return /player|video|jwplayer|plyr|vjs|artplayer|embed/.test(cls);
    };
    const origReq = Element.prototype.requestFullscreen;
    const origWebkitReq = Element.prototype.webkitRequestFullscreen;
    const origExit = Document.prototype.exitFullscreen;
    const origWebkitExit = Document.prototype.webkitExitFullscreen;

    const interceptReq = function(origFn, args) {
      if (isMediaTarget(this)) {
        window.postMessage({ __ttsuCinemaEvent: 'toggle' }, '*');
        return Promise.resolve();
      }
      return origFn ? origFn.apply(this, args) : Promise.resolve();
    };
    if (origReq) {
      Element.prototype.requestFullscreen = function(...args) { return interceptReq.call(this, origReq, args); };
    }
    if (origWebkitReq) {
      Element.prototype.webkitRequestFullscreen = function(...args) { return interceptReq.call(this, origWebkitReq, args); };
    }
    if (typeof HTMLVideoElement !== 'undefined' && HTMLVideoElement.prototype.webkitEnterFullscreen) {
      HTMLVideoElement.prototype.webkitEnterFullscreen = function() {
        window.postMessage({ __ttsuCinemaEvent: 'toggle' }, '*');
      };
    }
    if (origExit) {
      Document.prototype.exitFullscreen = function(...args) {
        if (window.__ttsuCinemaActive) {
          window.postMessage({ __ttsuCinemaEvent: 'exit' }, '*');
          return Promise.resolve();
        }
        return origExit.apply(this, args);
      };
    }
    if (origWebkitExit) {
      Document.prototype.webkitExitFullscreen = function(...args) {
        if (window.__ttsuCinemaActive) {
          window.postMessage({ __ttsuCinemaEvent: 'exit' }, '*');
          return Promise.resolve();
        }
        return origWebkitExit.apply(this, args);
      };
    }
  })();`;
  webFrame.executeJavaScript(script).catch(() => {});
}

function applyCinemaCss(enabled: boolean): void {
  cinemaActive = enabled;
  webFrame.executeJavaScript(`window.__ttsuCinemaActive = ${enabled ? 'true' : 'false'};`).catch(() => {});
  const doc = g.document;
  if (!doc) return;

  const STYLE_ID = '__ttsu_cinema_style';
  const existing = doc.getElementById(STYLE_ID);

  // Clean up previous classes
  if (cinemaTargetEl) {
    cinemaTargetEl.classList.remove('__ttsu-cinema-target');
    cinemaTargetEl = null;
  }
  for (const anc of cinemaAncestors) {
    anc.classList.remove('__ttsu-cinema-ancestor');
  }
  cinemaAncestors = [];

  if (!enabled) {
    existing?.remove?.();
    if (isTopFrame) {
      setTimeout(() => emitTopPlayerRect(true), 80);
    }
    return;
  }

  // Only expand the player iframe/video inside the Top Frame (subframe already fills the iframe 100%)
  if (!isTopFrame) return;

  const target = trackedVideo || pickBestPlayerIframe();
  if (!target) return;

  cinemaTargetEl = target;
  target.classList.add('__ttsu-cinema-target');

  let cur = target.parentElement;
  while (cur && cur !== doc.documentElement) {
    cur.classList.add('__ttsu-cinema-ancestor');
    cinemaAncestors.push(cur);
    cur = cur.parentElement;
  }

  if (!existing) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      html, body {
        overflow: hidden !important;
      }
      .__ttsu-cinema-ancestor {
        transform: none !important;
        filter: none !important;
        perspective: none !important;
        contain: none !important;
        clip-path: none !important;
        overflow: visible !important;
        z-index: 2147483640 !important;
      }
      .__ttsu-cinema-target {
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        right: 0 !important;
        bottom: 0 !important;
        width: 100vw !important;
        height: 100vh !important;
        max-width: 100vw !important;
        max-height: 100vh !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        z-index: 2147483647 !important;
        background: #000 !important;
      }
    `;
    (doc.head || doc.documentElement)?.appendChild?.(style);
  }

  setTimeout(() => emitTopPlayerRect(true), 60);
}

/**
 * Safety net: if any player still enters native `document.fullscreenElement`, mirror the active
 * subtitle text inside that fullscreen element so subtitles NEVER disappear.
 */
function syncNativeFullscreenMirror(): void {
  const doc = g.document;
  if (!doc) return;
  const fsEl = doc.fullscreenElement;
  const MIRROR_ID = '__ttsu_fs_sub_mirror';
  const existing = doc.getElementById(MIRROR_ID);

  if (!fsEl || !mirrorSubState.visible || (!mirrorSubState.primaryText && !mirrorSubState.secondaryText)) {
    existing?.remove?.();
    return;
  }

  let box = existing;
  if (!box) {
    box = doc.createElement('div');
    box.id = MIRROR_ID;
    box.style.position = 'fixed';
    box.style.left = '5%';
    box.style.right = '5%';
    box.style.bottom = '9%';
    box.style.zIndex = '2147483647';
    box.style.pointerEvents = 'none';
    box.style.display = 'flex';
    box.style.flexDirection = 'column';
    box.style.alignItems = 'center';
    box.style.gap = '6px';
    fsEl.appendChild?.(box);
  }

  const parts: string[] = [];
  if (mirrorSubState.primaryHtml || mirrorSubState.primaryText) {
    const safeBody =
      mirrorSubState.primaryHtml ||
      mirrorSubState.primaryText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    parts.push(
      `<div style="max-width:92%;padding:8px 18px;border-radius:12px;background:rgba(10,12,16,0.78);color:#fff;font-size:30px;line-height:1.5;text-align:center;white-space:pre-wrap;text-shadow:0 2px 6px rgba(0,0,0,0.95);">${safeBody}</div>`
    );
  }
  if (mirrorSubState.secondaryText) {
    const safeSec = mirrorSubState.secondaryText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    parts.push(
      `<div style="max-width:88%;padding:5px 14px;border-radius:10px;background:rgba(10,12,16,0.75);color:#fde68a;font-size:20px;line-height:1.38;text-align:center;white-space:pre-wrap;">${safeSec}</div>`
    );
  }
  box.innerHTML = parts.join('');
}

// Listen for Main-World Cinema toggle messages
g.addEventListener('message', (rawEv) => {
  const data = (rawEv as { data?: { __ttsuCinemaEvent?: 'toggle' | 'exit' } })?.data;
  if (!data || !data.__ttsuCinemaEvent) return;
  if (data.__ttsuCinemaEvent === 'toggle') {
    ipcRenderer.send('asb:cinemaRequest', { mode: 'toggle' });
  } else if (data.__ttsuCinemaEvent === 'exit') {
    ipcRenderer.send('asb:cinemaRequest', { mode: 'exit' });
  }
});

// Listen for commands from Electron Main Process
ipcRenderer.on(
  'asb:cmd',
  (
    _event,
    cmd: {
      action:
        | 'play'
        | 'pause'
        | 'togglePlay'
        | 'seek'
        | 'seekDelta'
        | 'setRate'
        | 'setMuted'
        | 'probe';
      value?: number | boolean;
    }
  ) => {
    if (cmd.action === 'probe') {
      scanAndTrack();
      if (isTopFrame) emitTopPlayerRect(true);
      if (trackedVideo) emitHeartbeat(true);
      return;
    }
    if (!trackedVideo) {
      scanAndTrack();
    }
    const v = trackedVideo;
    if (!v) return;

    try {
      switch (cmd.action) {
        case 'play': {
          const p = v.play();
          if (p && typeof (p as Promise<void>).catch === 'function') {
            (p as Promise<void>).catch(() => {});
          }
          break;
        }
        case 'pause':
          v.pause();
          break;
        case 'togglePlay':
          if (v.paused) {
            const p = v.play();
            if (p && typeof (p as Promise<void>).catch === 'function') {
              (p as Promise<void>).catch(() => {});
            }
          } else {
            v.pause();
          }
          break;
        case 'seek':
          if (typeof cmd.value === 'number' && Number.isFinite(cmd.value)) {
            const maxDur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1e9;
            v.currentTime = Math.max(0, Math.min(maxDur, cmd.value));
          }
          break;
        case 'seekDelta':
          if (typeof cmd.value === 'number' && Number.isFinite(cmd.value)) {
            const maxDur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1e9;
            v.currentTime = Math.max(0, Math.min(maxDur, (v.currentTime || 0) + cmd.value));
          }
          break;
        case 'setRate':
          if (typeof cmd.value === 'number' && cmd.value >= 0.25 && cmd.value <= 4) {
            v.playbackRate = cmd.value;
          }
          break;
        case 'setMuted':
          v.muted = Boolean(cmd.value);
          break;
      }
      emitHeartbeat(true);
    } catch {
      // ignore player state errors
    }
  }
);

ipcRenderer.on('asb:setCinemaCss', (_event, payload: { enabled: boolean }) => {
  applyCinemaCss(Boolean(payload?.enabled));
});

ipcRenderer.on(
  'asb:mirrorSubtitle',
  (
    _event,
    payload: { primaryHtml: string; primaryText: string; secondaryText: string; visible: boolean }
  ) => {
    mirrorSubState = payload || { primaryHtml: '', primaryText: '', secondaryText: '', visible: false };
    syncNativeFullscreenMirror();
  }
);

function startObserver(): void {
  installMainWorldFullscreenHook();
  scanAndTrack();

  if (isTopFrame) {
    let rectRaf = false;
    const scheduleRect = () => {
      if (rectRaf) return;
      rectRaf = true;
      setTimeout(() => {
        rectRaf = false;
        emitTopPlayerRect(false);
      }, 60);
    };
    g.addEventListener('scroll', scheduleRect, { passive: true });
    g.addEventListener('resize', scheduleRect, { passive: true });
  }

  g.document?.addEventListener('fullscreenchange', () => {
    syncNativeFullscreenMirror();
  });

  g.addEventListener('pagehide', () => {
    emitNoVideo();
  });
  g.addEventListener('beforeunload', () => {
    emitNoVideo();
  });

  if (g.MutationObserver && g.document?.documentElement) {
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const obs = new g.MutationObserver(() => {
      if (debounce) return;
      debounce = setTimeout(() => {
        debounce = null;
        scanAndTrack();
      }, 350);
    });
    try {
      obs.observe(g.document.documentElement, { childList: true, subtree: true });
    } catch {
      // ignore
    }
  }

  if (!pollTimer) {
    let idleTicks = 0;
    pollTimer = setInterval(() => {
      idleTicks++;
      if (!trackedVideo) {
        // When no video exists on the page, only scan every ~720ms instead of burning CPU every 120ms
        if (idleTicks % 4 === 0) {
          scanAndTrack();
        }
      } else if (!trackedVideo.paused) {
        emitHeartbeat(false);
      } else if (isTopFrame && !cinemaActive && idleTicks % 3 === 0) {
        emitTopPlayerRect(false);
      }
    }, 180);
  }
}

if (g.document) {
  if (g.document.readyState === 'loading') {
    g.document.addEventListener('DOMContentLoaded', startObserver);
  } else {
    startObserver();
  }
}
