import { createMobileDesktopApi } from './mobileDesktopApi';

/**
 * Ensures `window.desktopApi` is always populated:
 * - On Windows Electron: provided natively by `electron/preload.ts`.
 * - On Android Capacitor / Web: attaches the IndexedDB + Web Worker + CapacitorHttp engine.
 */
export function initPlatformBridge(): void {
  if (typeof window === 'undefined') return;
  if (!window.desktopApi) {
    window.desktopApi = createMobileDesktopApi();
  }
}
