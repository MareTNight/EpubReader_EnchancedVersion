export function isElectronRuntime(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /electron/i.test(navigator.userAgent);
}

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

export function isMobileMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (isCapacitorNative()) return true;
  return window.innerWidth <= 900;
}

export function getBundledHibikiUrl(): string {
  return isElectronRuntime()
    ? 'ttsu-asset://bundled-l2d/hibiki/hibiki.model3.json'
    : './live2d/hibiki/hibiki.model3.json';
}
